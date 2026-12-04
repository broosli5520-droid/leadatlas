"""
Builds LeadAtlas's worldwide business-lead files from the free, open
Overture Maps "places" dataset (CDLA-Permissive-2.0 / Apache-2.0).

Runs monthly on GitHub Actions. No account or API key is needed: Overture
publishes its data on a public Amazon S3 bucket.

Output (in site/data/):
  manifest.json          index of every file: country, category group, region, row count
  <CC>/<...>.csv.gz      gzip CSV chunks, each well under Cloudflare Pages' 25 MiB file limit
  LICENSE-DATA.txt       attribution + licences that must travel with the data

Quality / freshness rules applied:
  * operating_status must be 'open' (when the column exists)
  * confidence >= MIN_CONFIDENCE
  * the place must have at least one contact channel (phone, website, email or social)
"""
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data"
WORK = ROOT / "work"
MAX_ROWS = int(os.environ.get("MAX_ROWS_PER_FILE", "60000"))   # ~3-6 MB gzip per file
MIN_REGION_ROWS = 3000                                          # smaller regions are merged into "_misc"
MIN_CONFIDENCE = float(os.environ.get("MIN_CONFIDENCE", "0.55"))
MAX_FILES = 19000                                               # Cloudflare Pages free plan: 20,000 files
BUCKET = "s3://overturemaps-us-west-2/release"


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def latest_release():
    if os.environ.get("OVERTURE_RELEASE"):
        return os.environ["OVERTURE_RELEASE"]
    out = subprocess.check_output(["aws", "s3", "ls", "--no-sign-request", BUCKET + "/"]).decode()
    rels = sorted(re.findall(r"PRE (\d{4}-\d{2}-\d{2}\.\d+)/", out))
    if not rels:
        sys.exit("Could not find an Overture release")
    return rels[-1]


def slug(s):
    raw = (s or "").strip()
    out = re.sub(r"[^A-Za-z0-9]+", "-", raw).strip("-").lower()[:50]
    if not out or out != re.sub(r"[^A-Za-z0-9]+", "-", out):
        out = out or "r"
    if raw and re.search(r"[^\x00-\x7f]", raw):  # non-Latin names: add a stable short hash
        out = (out + "-" if out != "r" else "r-") + hashlib.md5(raw.encode()).hexdigest()[:6]
    return out


def main():
    release = latest_release()
    log("Overture release:", release)
    WORK.mkdir(exist_ok=True)
    (WORK / "tmp").mkdir(exist_ok=True)
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    con = duckdb.connect(str(WORK / "work.duckdb"))
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")
    con.execute(f"SET temp_directory='{WORK / 'tmp'}';")
    con.execute("SET preserve_insertion_order=false;")
    con.execute(f"SET memory_limit='{os.environ.get('DUCKDB_MEMORY', '10GB')}';")

    src = f"read_parquet('{BUCKET}/{release}/theme=places/type=place/*', hive_partitioning=1, union_by_name=1)"
    cols = {r[0]: r[1] for r in con.execute(f"DESCRIBE SELECT * FROM {src}").fetchall()}
    log("Columns:", ", ".join(cols))

    def has(c):
        return c in cols

    # Category + top-level group (newer releases use `taxonomy`, older ones `categories`).
    if has("taxonomy"):
        cat = "taxonomy.primary"
        grp = "coalesce(taxonomy.hierarchy[1], taxonomy.primary)"
    elif has("categories"):
        cat = "categories.primary"
        grp = "coalesce(basic_category, categories.primary)" if has("basic_category") else "categories.primary"
    else:
        sys.exit("No category column found")

    lst = lambda c: f"array_to_string({c}, '|')" if has(c) else "NULL"
    first = lambda c: f"{c}[1]" if has(c) else "NULL"
    lat = "(bbox.ymin + bbox.ymax) / 2" if has("bbox") else "NULL"
    lon = "(bbox.xmin + bbox.xmax) / 2" if has("bbox") else "NULL"
    brand = "brand.names.primary" if has("brand") else "NULL"
    srcds = "array_to_string(list_distinct(list_transform(sources, lambda s: s.dataset)), '|')" if has("sources") else "NULL"

    contact = " OR ".join(f"len({c}) > 0" for c in ("phones", "websites", "emails", "socials") if has(c))
    where = [f"({contact})", "names.primary IS NOT NULL", "addresses[1].country IS NOT NULL"]
    if has("operating_status"):
        where.append("coalesce(operating_status, 'open') = 'open'")
    if has("confidence"):
        where.append(f"confidence >= {MIN_CONFIDENCE}")

    log("Extracting places with contact details from S3 (this is the long step)…")
    con.execute(f"""
        CREATE OR REPLACE TABLE p AS
        SELECT
            id,
            names.primary                       AS name,
            {brand}                             AS brand,
            lower(coalesce({cat}, 'other'))     AS cat,
            lower(coalesce({grp}, 'other'))     AS grp,
            {first('phones')}                   AS phone,
            {lst('phones')}                     AS phones,
            {first('emails')}                   AS email,
            {lst('emails')}                     AS emails,
            {first('websites')}                 AS website,
            {lst('socials')}                    AS socials,
            addresses[1].freeform               AS address,
            addresses[1].locality               AS city,
            addresses[1].region                 AS region,
            addresses[1].postcode               AS postcode,
            upper(addresses[1].country)         AS country,
            round({lat}, 6)                     AS lat,
            round({lon}, 6)                     AS lon,
            {"round(confidence, 2)" if has("confidence") else "NULL"} AS conf,
            {srcds}                             AS src
        FROM {src}
        WHERE {" AND ".join(where)}
    """)
    total = con.execute("SELECT count(*) FROM p").fetchone()[0]
    log(f"Rows kept: {total:,}")

    # ---------- plan output files ----------
    counts = con.execute("SELECT country, grp, coalesce(region,''), count(*) FROM p GROUP BY ALL").fetchall()
    tree = defaultdict(lambda: defaultdict(dict))
    for cc, g, r, n in counts:
        tree[cc][g][r] = n

    max_rows = MAX_ROWS
    while True:
        plan = []  # (country, grp, region, key, nparts, regions_in_file)
        for cc, groups in tree.items():
            ctotal = sum(sum(rs.values()) for rs in groups.values())
            if ctotal <= max_rows:
                for g, rs in groups.items():
                    for r in rs:
                        plan.append((cc, g, r, f"{cc}/all", 1, ["*"]))
                continue
            for g, rs in groups.items():
                gtotal = sum(rs.values())
                if gtotal <= max_rows:
                    for r in rs:
                        plan.append((cc, g, r, f"{cc}/{slug(g)}", 1, ["*"]))
                    continue
                misc = [r for r, n in rs.items() if n < MIN_REGION_ROWS or not r]
                misc_rows = sum(rs[r] for r in misc)
                misc_parts = max(1, -(-misc_rows // max_rows))
                for r in misc:
                    plan.append((cc, g, r, f"{cc}/{slug(g)}/_misc", misc_parts, misc))
                for r, n in rs.items():
                    if r in misc:
                        continue
                    parts = max(1, -(-n // max_rows))
                    plan.append((cc, g, r, f"{cc}/{slug(g)}/{slug(r)}", parts, [r]))
        nfiles = len({(k, p) for _, _, _, k, parts, _ in plan for p in range(parts)})
        log(f"Planned {nfiles:,} files at {max_rows:,} rows/file")
        if nfiles <= MAX_FILES:
            break
        max_rows = int(max_rows * 1.5)

    con.execute("CREATE OR REPLACE TABLE plan (country VARCHAR, grp VARCHAR, region VARCHAR, fkey VARCHAR, nparts INTEGER)")
    con.executemany("INSERT INTO plan VALUES (?, ?, ?, ?, ?)", [(c, g, r, k.replace("/", "~"), n) for c, g, r, k, n, _ in plan])

    log("Writing gzip CSV chunks…")
    part_dir = WORK / "parts"
    if part_dir.exists():
        shutil.rmtree(part_dir)
    con.execute(f"""
        COPY (
            SELECT
                pl.fkey || CASE WHEN pl.nparts > 1 THEN '~p' || (hash(p.id) % pl.nparts)::VARCHAR ELSE '' END AS fkey,
                p.* EXCLUDE (id)
            FROM p
            JOIN plan pl ON p.country = pl.country AND p.grp = pl.grp AND coalesce(p.region, '') = pl.region
        ) TO '{part_dir}' (FORMAT CSV, HEADER, COMPRESSION GZIP, PARTITION_BY (fkey), OVERWRITE_OR_IGNORE)
    """)

    # ---------- move partitions to flat, readable paths + build manifest ----------
    meta = {}
    for c, g, _, k, _, regs in plan:
        m = meta.setdefault(k, [c, g, []])
        for r in regs:
            if r not in m[2]:
                m[2].append(r)
    rows_by_file = defaultdict(int)
    for fkey, n in con.execute(f"""
        SELECT pl.fkey || CASE WHEN pl.nparts > 1 THEN '~p' || (hash(p.id) % pl.nparts)::VARCHAR ELSE '' END, count(*)
        FROM p JOIN plan pl ON p.country = pl.country AND p.grp = pl.grp AND coalesce(p.region, '') = pl.region
        GROUP BY 1
    """).fetchall():
        rows_by_file[fkey] = n

    manifest = {
        "release": release,
        "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "total": total,
        "minConfidence": MIN_CONFIDENCE,
        "countries": {},
        "cats": {},
    }
    biggest = 0
    for d in sorted(part_dir.iterdir()):
        fkey = d.name.split("=", 1)[1]
        base_key = re.sub(r"~p\d+$", "", fkey)
        path_key = fkey.replace("~", "/")
        dest = OUT / (path_key + ".csv.gz")
        dest.parent.mkdir(parents=True, exist_ok=True)
        files = sorted(d.glob("*.csv.gz"))
        if len(files) == 1:
            shutil.move(str(files[0]), dest)
        else:  # merge multiple writer outputs, keeping one header
            with gzip.open(dest, "wt", encoding="utf-8", newline="") as out:
                for i, f in enumerate(files):
                    with gzip.open(f, "rt", encoding="utf-8", newline="") as inp:
                        header = inp.readline()
                        if i == 0:
                            out.write(header)
                        shutil.copyfileobj(inp, out)
        size = dest.stat().st_size
        biggest = max(biggest, size)
        cc, g, regs = meta[base_key.replace("~", "/")]
        parts = base_key.split("~")
        entry = {
            "f": path_key + ".csv.gz",
            "grp": "*" if parts[1] == "all" else g,
            "region": "*" if regs == ["*"] else ("_misc" if parts[-1] == "_misc" or len(regs) > 1 else regs[0]),
            "rows": rows_by_file.get(fkey, 0),
        }
        if entry["region"] == "_misc":
            entry["regions"] = [r for r in regs if r]
        c = manifest["countries"].setdefault(cc, {"rows": 0, "files": []})
        c["rows"] += entry["rows"]
        c["files"].append(entry)
    log(f"Largest file: {biggest / 1048576:.1f} MiB")
    if biggest > 24 * 1048576:
        sys.exit("A file is over Cloudflare's 25 MiB limit; lower MAX_ROWS_PER_FILE")

    for cat_name, g, n in con.execute("SELECT cat, grp, count(*) FROM p GROUP BY ALL ORDER BY 3 DESC").fetchall():
        manifest["cats"][cat_name] = [g, n]

    (OUT / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    (OUT / "LICENSE-DATA.txt").write_text(
        f"LeadAtlas data built from Overture Maps Foundation, release {release}.\n"
        "Overture Maps places data is licensed CDLA-Permissive-2.0 (https://cdla.dev/permissive-2-0/);\n"
        "records sourced from Foursquare are licensed Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0);\n"
        "records sourced from AllThePlaces are CC0-1.0.\n"
        "Source data © Overture Maps Foundation and contributors (Meta, Microsoft, Foursquare and others).\n"
        "These licences must be included when the data is shared further.\n"
    )
    nfiles = sum(len(c["files"]) for c in manifest["countries"].values())
    log(f"Done: {total:,} leads in {nfiles:,} files across {len(manifest['countries'])} countries")


if __name__ == "__main__":
    main()
