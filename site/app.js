/* LeadAtlas front-end.
   Sources:
     1. Worldwide lead files built monthly from Overture Maps (/data/…)   — main source
     2. OpenStreetMap live search (Overpass)                              — extra, live
     3. /api/enrich: the business's own website (emails, socials) + email-domain check
   "My list": the leads you are collecting into one Excel file. Repeat searches only show leads that are
   not already in the list, so the file grows with new leads only. Start a new list any time. */
(() => {
  const OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  ];
  const NOMINATIM = "https://nominatim.openstreetmap.org/search";
  const DATA = "/data/";
  const ENRICH_CONCURRENCY = 5;
  const SOCIAL_KEYS = ["facebook", "instagram", "twitter", "linkedin", "youtube", "tiktok", "whatsapp", "pinterest", "telegram"];
  const SOCIAL_LABEL = { facebook: "FB", instagram: "IG", twitter: "X", linkedin: "in", youtube: "YT", tiktok: "TT", whatsapp: "WA", pinterest: "Pin", telegram: "TG" };
  const SOCIAL_HOST = [
    ["facebook", /(^|\.)(facebook|fb)\.com$/], ["instagram", /(^|\.)instagram\.com$/], ["twitter", /(^|\.)(twitter|x)\.com$/],
    ["linkedin", /(^|\.)linkedin\.com$/], ["youtube", /(^|\.)(youtube\.com|youtu\.be)$/], ["tiktok", /(^|\.)tiktok\.com$/],
    ["whatsapp", /^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)$/], ["pinterest", /(^|\.)pinterest\./], ["telegram", /^(t\.me|telegram\.me)$/],
  ];

  const $ = (s) => document.querySelector(s);
  const state = { leads: [], query: null, enriching: false, stopEnrich: false, list: [], listKeys: new Set(), listName: "", manifest: null };

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9&؀-ۿ ]+/g, " ").replace(/\s+/g, " ").trim();
  const domainOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : "https://" + u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
  const digits = (p) => String(p || "").replace(/\D/g, "");
  const BIG_DOMAINS = /(^|\.)(facebook|instagram|google|linktr|wa\.me|bit\.ly|business\.site|wixsite|blogspot|wordpress)\./;

  function status(html, kind = "") {
    const el = $("#status");
    if (!html) return el.classList.add("hidden");
    el.className = "status " + kind;
    el.innerHTML = html;
  }

  function singular(w) { return w.length > 4 ? w.replace(/ies$/, "y").replace(/(ses|xes)$/, (m) => m.slice(0, -2)).replace(/s$/, "") : w; }

  function findCategory(term) {
    const t = norm(term);
    if (!t) return null;
    const s = t.split(" ").map(singular).join(" ");
    let best = null;
    for (const c of window.CATEGORIES) {
      for (const w of [norm(c.label), ...c.kw.map(norm)]) {
        const score = w === t || w === s ? 3 : (w.startsWith(t) || t.startsWith(w)) && w.length > 2 ? 2 : 0;
        if (score && (!best || score > best.score)) best = { cat: c, score };
      }
    }
    return best ? best.cat : null;
  }

  function parseQuery(text) {
    const m = text.match(/^(.*?)\s+(?:in|near|at|around|from)\s+(.+)$/i);
    return m ? { what: m[1].trim(), where: m[2].trim() } : { what: text.trim(), where: "" };
  }

  function classifySocial(url, into) {
    let u; try { u = new URL(/^https?:/i.test(url) ? url : "https://" + url); } catch { return; }
    const host = u.hostname.replace(/^www\.|^m\.|^web\./, "");
    for (const [k, re] of SOCIAL_HOST) if (re.test(host) && !into[k]) { into[k] = u.href; return; }
  }

  // ---------- lead keys & merge ----------
  function leadKeys(l) {
    const keys = [];
    const d = domainOf(l.website);
    if (d && !BIG_DOMAINS.test(d)) keys.push("w:" + d + "|" + norm(l.name).slice(0, 12));
    for (const p of l.phones) { const x = digits(p); if (x.length >= 7) keys.push("p:" + x.slice(-9)); }
    for (const e of l.emails) if (e) keys.push("e:" + e.toLowerCase());
    if (l.lat != null) keys.push("n:" + norm(l.name) + "@" + Number(l.lat).toFixed(3) + "," + Number(l.lon).toFixed(3));
    return keys;
  }

  function mergeInto(a, b) {
    for (const f of ["company", "category", "address", "city", "region", "postcode", "country", "hours", "website", "localName"]) if (!a[f] && b[f]) a[f] = b[f];
    a.phones = [...new Set([...a.phones, ...b.phones])]; a.phone ||= a.phones[0] || "";
    a.emails = [...new Set([...a.emails, ...b.emails])]; a.email ||= a.emails[0] || "";
    for (const [k, v] of Object.entries(b.socials)) a.socials[k] ||= v;
    a.sources = [...new Set([...a.sources, ...b.sources])];
    a.conf = Math.max(a.conf || 0, b.conf || 0) || a.conf;
    if (a.lat == null) { a.lat = b.lat; a.lon = b.lon; }
    if (a.enrich === "none" && a.website) a.enrich = "todo";
  }

  function dedupe(list) {
    const byKey = new Map(); const out = [];
    for (const l of list) {
      l.keys = leadKeys(l);
      const hit = l.keys.map((k) => byKey.get(k)).find(Boolean);
      if (hit) { mergeInto(hit, l); hit.keys = leadKeys(hit); hit.keys.forEach((k) => byKey.set(k, hit)); }
      else { out.push(l); l.keys.forEach((k) => byKey.set(k, l)); }
    }
    return out;
  }

  const inList = (l) => l.keys.some((k) => state.listKeys.has(k));

  // IndexedDB key-value store (keeps "My list" safe across refreshes; can hold tens of thousands of leads)
  const idb = {
    db: null,
    open() {
      return new Promise((res) => {
        try {
          const r = indexedDB.open("leadatlas", 2);
          r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("kv")) r.result.createObjectStore("kv"); };
          r.onsuccess = () => { this.db = r.result; res(); };
          r.onerror = () => res();
        } catch { res(); }
      });
    },
    get(key) {
      return new Promise((res) => {
        if (!this.db) return res(null);
        const q = this.db.transaction("kv").objectStore("kv").get(key);
        q.onsuccess = () => res(q.result ?? null); q.onerror = () => res(null);
      });
    },
    set(key, val) {
      return new Promise((res) => {
        if (!this.db) return res();
        const tx = this.db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(val, key);
        tx.oncomplete = res; tx.onerror = res;
      });
    },
  };

  const STORE_FIELDS = ["name", "localName", "company", "category", "phone", "phones", "email", "emails", "emailOk", "website", "siteUp", "socials", "address", "city", "region", "postcode", "country", "hours", "lat", "lon", "conf", "sources", "addedAt", "search"];
  const slim = (l) => Object.fromEntries(STORE_FIELDS.map((f) => [f, l[f]]));

  async function loadList() {
    await idb.open();
    const saved = await idb.get("list");
    state.list = (saved?.leads || []).map((l) => ({ ...l, keys: leadKeys(l) }));
    state.listName = saved?.name || "";
    rebuildListKeys();
    $("#listName").value = state.listName;
    updateListCount();
  }
  function rebuildListKeys() { state.listKeys = new Set(state.list.flatMap((l) => l.keys)); }
  async function saveList() {
    state.listName = $("#listName").value.trim();
    await idb.set("list", { name: state.listName, saved: new Date().toISOString(), leads: state.list.map(slim) });
    updateListCount();
  }
  function updateListCount() {
    $("#listCount").textContent = state.list.length.toLocaleString();
    $("#listCount2").textContent = state.list.length.toLocaleString();
  }

  async function addToList(leads) {
    let added = 0;
    const search = state.query ? `${state.query.what} — ${state.query.where.split(",")[0]}` : "";
    for (const l of leads) {
      if (inList(l)) continue;
      const copy = { ...slim(l), addedAt: new Date().toISOString(), search, keys: l.keys };
      state.list.push(copy);
      l.keys.forEach((k) => state.listKeys.add(k));
      added++;
    }
    await saveList();
    return added;
  }

  // ---------- geocoding ----------
  async function geocode(place) {
    const url = `${NOMINATIM}?format=jsonv2&limit=1&addressdetails=1&accept-language=en&q=${encodeURIComponent(place)}`;
    const r = await fetch(url, { headers: { accept: "application/json" } });
    if (!r.ok) throw new Error("Location lookup failed (" + r.status + ")");
    const [hit] = await r.json();
    if (!hit) throw new Error(`Could not find the location “${place}”. Try adding the country, e.g. “Multan, Pakistan”.`);
    let areaId = null;
    if (hit.osm_type === "relation") areaId = 3600000000 + Number(hit.osm_id);
    else if (hit.osm_type === "way") areaId = 2400000000 + Number(hit.osm_id);
    const a = hit.address || {};
    const bb = (hit.boundingbox || []).map(Number); // [south, north, west, east]
    return {
      ...hit, areaId, lat: Number(hit.lat), lon: Number(hit.lon),
      cc: (a.country_code || "").toUpperCase(),
      state: a.state || a.province || a.region || a.state_district || "",
      iso: a["ISO3166-2-lvl4"] || a["ISO3166-2-lvl5"] || "",
      city: a.city || a.town || a.village || a.municipality || "",
      isCountry: hit.addresstype === "country" || (hit.place_rank != null && hit.place_rank <= 4),
      isState: hit.addresstype === "state" || hit.addresstype === "province" || (hit.place_rank >= 5 && hit.place_rank <= 8),
      bbox: bb.length === 4 ? bb : null,
    };
  }

  // ---------- source 1: worldwide files (Overture) ----------
  async function manifest() {
    if (state.manifest !== null) return state.manifest;
    try {
      const r = await fetch(DATA + "manifest.json");
      state.manifest = r.ok ? await r.json() : false;
    } catch { state.manifest = false; }
    return state.manifest;
  }

  function catTokens(what) {
    const cat = findCategory(what);
    const words = new Set();
    const add = (s) => { const n = norm(s); if (n) { words.add(n); words.add(n.split(" ").map(singular).join(" ")); } };
    add(what);
    if (cat) { add(cat.label); cat.kw.forEach(add); }
    return { tokens: [...words].filter((w) => w.length > 1), cat };
  }

  function catMatches(c, tokens) {
    const parts = c.split("_");
    return tokens.some((t) => {
      if (t.includes(" ")) return c.includes(t.replace(/ /g, "_"));
      if (t.length <= 2) return parts.includes(t);
      return parts.some((p) => p === t || singular(p) === t || (t.length >= 5 && p.startsWith(t)));
    });
  }

  function regionMatches(r, geo) {
    const n = norm(r);
    const cands = [geo.state, geo.iso, geo.iso.split("-")[1], geo.city].filter(Boolean).map(norm);
    return cands.some((c) => c && (c === n || (c.length > 3 && (c.includes(n) || n.includes(c)))));
  }

  function parseCSV(text) {
    const rows = []; let row = []; let f = ""; let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { row.push(f); f = ""; }
      else if (ch === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
      else if (ch !== "\r") f += ch;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  async function fetchGzCsv(path) {
    const r = await fetch(DATA + path);
    if (!r.ok) throw new Error("Data file missing: " + path);
    const buf = new Uint8Array(await r.arrayBuffer());
    let text;
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
      text = await new Response(stream).text();
    } else text = new TextDecoder().decode(buf);
    const rows = parseCSV(text);
    const head = rows.shift() || [];
    return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }

  async function searchWorldData(what, geo, limit, onProgress) {
    const m = await manifest();
    if (!m) return { leads: [], note: "World data not built yet" };
    const C = m.countries[geo.cc];
    if (!C) return { leads: [], note: "No world data for this country" };
    const { tokens } = catTokens(what);
    const allCats = Object.keys(m.cats);
    let cats = new Set(allCats.filter((c) => catMatches(c, tokens)));
    if (!cats.size) { // try the single important words, e.g. "solar panel installers" -> "solar"
      const GENERIC = /^(the|and|for|best|top|near|shop|store|service|company|business|installer|provider|dealer|agency|center|centre|house|office|panel|expert|specialist)s?$/;
      const words = norm(what).split(" ").map(singular).filter((w) => w.length >= 4 && !GENERIC.test(w));
      cats = new Set(allCats.filter((c) => catMatches(c, words)));
    }
    const nameMode = cats.size === 0; // unknown keyword: match business names instead
    const groups = nameMode ? null : new Set([...cats].map((c) => m.cats[c][0]));

    let files = C.files.filter((f) => f.grp === "*" || !groups || groups.has(f.grp));
    if (!geo.isCountry) {
      const regional = files.filter((f) => f.region !== "*");
      if (regional.length) {
        const matched = files.filter((f) => f.region === "*" || (f.region === "_misc" ? (f.regions || []).some((r) => regionMatches(r, geo)) : regionMatches(f.region, geo)));
        files = matched.some((f) => f.region !== "*") ? matched : files; // fall back to all regions if names don't line up
      }
    }
    const nameTokens = norm(what).split(" ").map(singular).filter((w) => w.length > 2);
    const [s, n, w, e] = geo.bbox || [];
    const pad = 0.02;
    const inArea = (lat, lon) => geo.isCountry || !geo.bbox || (lat >= s - pad && lat <= n + pad && lon >= w - pad && lon <= e + pad);

    const out = [];
    let done = 0;
    for (const f of files) {
      if (out.length >= limit) break;
      const rows = await fetchGzCsv(f.f);
      done++; onProgress?.(done, files.length, out.length);
      for (const r of rows) {
        if (nameMode ? !nameTokens.every((t) => norm(r.name).includes(t)) : !cats.has(r.cat)) continue;
        const lat = r.lat === "" ? null : Number(r.lat), lon = r.lon === "" ? null : Number(r.lon);
        if (lat != null && !inArea(lat, lon)) continue;
        if (lat == null && geo.city && norm(r.city) !== norm(geo.city) && !geo.isCountry) continue;
        out.push(fromWorldRow(r, lat, lon));
        if (out.length >= limit) break;
      }
    }
    return { leads: out, release: m.release };
  }

  function fromWorldRow(r, lat, lon) {
    const socials = {};
    (r.socials || "").split("|").filter(Boolean).forEach((u) => classifySocial(u, socials));
    const phones = (r.phones || r.phone || "").split("|").filter(Boolean);
    const emails = (r.emails || r.email || "").split("|").filter(Boolean).map((e) => e.toLowerCase());
    let website = r.website || "";
    if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
    if (website && /facebook\.com|instagram\.com/i.test(website)) { classifySocial(website, socials); website = ""; }
    return {
      name: r.name, localName: "", company: r.brand && r.brand !== r.name ? r.brand : "",
      category: (r.cat || "").replace(/_/g, " "),
      phone: phones[0] || "", phones, email: emails[0] || "", emails, emailOk: {},
      website, socials, siteUp: null,
      address: r.address, city: r.city, region: r.region, postcode: r.postcode, country: r.country, hours: "",
      lat, lon, conf: r.conf ? Number(r.conf) : null,
      sources: ["Overture Maps" + (r.src ? ` (${r.src.split("|").join(", ")})` : "")],
      enrich: website ? "todo" : emails.length ? "mx" : "none",
    };
  }

  // ---------- source 2: OpenStreetMap live ----------
  function buildFilters(what) {
    const cat = findCategory(what);
    if (cat) return { filters: cat.q, label: cat.label };
    const GENERIC = /^(the|and|of|for|best|top|near|me|shops?|stores?|services?|company|companies|business(es)?|installers?|providers?|dealers?|agency|agencies|center|centre|centers|centres)$/;
    const words = norm(what).replace(/[^a-z0-9 ]/g, "").split(" ").filter((w) => w && !GENERIC.test(w)).map(singular);
    const kw = words.slice(0, 3).join(".*");
    if (!kw) return { filters: ['["office"]', '["shop"]', '["craft"]'], label: "All businesses" };
    const filters = [];
    for (const k of ["shop", "amenity", "office", "craft", "healthcare", "tourism", "leisure"]) {
      filters.push(`["${k}"]["name"~"${kw}",i]`);
      filters.push(`["${k}"~"${kw}",i]`);
    }
    return { filters, label: what };
  }

  function buildOverpass(filters, geo, limit, radius) {
    const scope = geo.areaId ? "(area.a)" : `(around:${radius},${geo.lat},${geo.lon})`;
    const head = `[out:json][timeout:120][maxsize:536870912];` + (geo.areaId ? `area(id:${geo.areaId})->.a;` : "");
    return `${head}(${filters.map((f) => `nwr${f}["name"]${scope};`).join("")});out center tags ${limit};`;
  }

  async function runOverpass(query) {
    let lastErr;
    for (const ep of OVERPASS) {
      try {
        const r = await fetch(ep, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8" }, body: "data=" + encodeURIComponent(query), signal: AbortSignal.timeout(30000) });
        if (r.status === 429 || r.status >= 500) { lastErr = new Error("Map server busy (" + r.status + ")"); continue; }
        if (!r.ok) throw new Error("Map search failed (" + r.status + ")");
        const data = await r.json();
        if (data.remark && /runtime error|timed out/i.test(data.remark) && !data.elements?.length) { lastErr = new Error("Area too big for live map search"); continue; }
        return data.elements || [];
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("Map servers busy");
  }

  const pick = (t, ...keys) => { for (const k of keys) if (t[k]) return String(t[k]).trim(); return ""; };

  function socialUrl(kind, v) {
    v = v.trim();
    if (/^https?:\/\//i.test(v)) return v;
    const h = v.replace(/^@/, "");
    if (kind === "whatsapp") return "https://wa.me/" + digits(v);
    const base = { facebook: "https://facebook.com/", instagram: "https://instagram.com/", twitter: "https://x.com/", linkedin: "https://www.linkedin.com/company/", youtube: "https://youtube.com/@", tiktok: "https://tiktok.com/@", telegram: "https://t.me/", pinterest: "https://pinterest.com/" }[kind];
    return base ? base + h : v;
  }

  function osmCategory(t) {
    for (const k of ["amenity", "shop", "office", "craft", "healthcare", "tourism", "leisure", "industrial"]) if (t[k]) return t[k] === "yes" ? k : t[k].replace(/_/g, " ");
    return "";
  }

  function fromOsm(el, geo, label) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    const a = geo.address || {};
    const socials = {};
    for (const k of SOCIAL_KEYS) { const v = pick(t, "contact:" + k, k, k === "twitter" ? "contact:x" : "_"); if (v) socials[k] = socialUrl(k, v); }
    const phones = pick(t, "phone", "contact:phone", "contact:mobile", "mobile").split(";").map((s) => s.trim()).filter(Boolean);
    const emails = pick(t, "email", "contact:email").split(";").map((s) => s.trim().toLowerCase()).filter(Boolean);
    let website = pick(t, "website", "contact:website", "url");
    if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
    return {
      name: pick(t, "name:en", "name"), localName: t["name:en"] && t.name !== t["name:en"] ? t.name : "",
      company: pick(t, "operator", "brand"), category: osmCategory(t) || label,
      phone: phones[0] || "", phones, email: emails[0] || "", emails, emailOk: {}, website, socials, siteUp: null,
      address: pick(t, "addr:full") || [[pick(t, "addr:housenumber"), pick(t, "addr:street")].filter(Boolean).join(" "), pick(t, "addr:suburb")].filter(Boolean).join(", "),
      city: pick(t, "addr:city", "addr:town") || a.city || a.town || "", region: a.state || "", postcode: pick(t, "addr:postcode"),
      country: (a.country_code || "").toUpperCase(), hours: pick(t, "opening_hours"),
      lat, lon, conf: null, sources: ["OpenStreetMap"],
      enrich: website ? "todo" : emails.length ? "mx" : "none",
    };
  }

  // ---------- search ----------
  async function search(text) {
    if (state.enriching) state.stopEnrich = true;
    const parsed = parseQuery(text);
    const what = $("#cat").value.trim() || parsed.what;
    const where = $("#loc").value.trim() || parsed.where;
    if (!what) return status("Please type what you are looking for, e.g. <b>dentists in Dubai</b>.", "err");
    if (!where) return status("Please add a location, e.g. <b>plumbers in Manchester</b>.", "err");
    const limit = Number($("#limit").value);
    const radius = Number($("#radius").value);
    const onlyNew = $("#onlyNew").checked && state.list.length > 0;

    $("#goBtn").disabled = true;
    $("#empty").classList.add("hidden");
    const notes = [];
    try {
      status(`<div class="spinner"></div> Finding <b>${esc(where)}</b>…`);
      const geo = await geocode(where);
      const { label } = buildFilters(what);
      // Fetch more than needed so that "only new" still fills the list.
      const want = onlyNew ? limit + Math.min(state.list.length, limit * 3) : limit;

      const tasks = [];
      if ($("#srcWorld").checked) {
        tasks.push(searchWorldData(what, geo, want, (d, t, n) =>
          status(`<div class="spinner"></div> Searching world business data for <b>${esc(geo.display_name)}</b>… file ${d}/${t}, ${n.toLocaleString()} matches`))
          .then((r) => { if (r.note) notes.push(r.note); return r.leads; })
          .catch((e) => { notes.push("World data: " + e.message); return []; }));
      }
      if ($("#srcOsm").checked) {
        const { filters } = buildFilters(what);
        tasks.push(Promise.race([runOverpass(buildOverpass(filters, geo, Math.min(want, 3000), radius)), new Promise((_, rej) => setTimeout(() => rej(new Error("no response in 40s")), 40000))])
          .then((els) => els.map((e) => fromOsm(e, geo, label)).filter((l) => l.name))
          .catch((e) => { notes.push("Live map: " + e.message); return []; }));
      }
      const results = (await Promise.all(tasks)).flat();
      let leads = dedupe(results);
      const before = leads.length;
      if (onlyNew) leads = leads.filter((l) => !inList(l));
      const hiddenTaken = before - leads.length;
      leads.sort((a, b) => score(b) - score(a));
      leads = leads.slice(0, limit);

      state.leads = leads;
      state.query = { what: label, where: geo.display_name, at: new Date().toISOString() };
      $("#results").classList.remove("hidden");
      render();
      const extra = (hiddenTaken ? ` ${hiddenTaken.toLocaleString()} leads already in your list were skipped.` : "") + (notes.length ? ` <span class="op">(${esc(notes.join("; "))})</span>` : "");
      if (!leads.length) status(`No new businesses found for <b>${esc(label)}</b> in this area.${extra}`, "err");
      else {
        status(`Found <b>${leads.length.toLocaleString()}</b> ${onlyNew ? "new " : ""}businesses for <b>${esc(label)}</b> in ${esc(geo.display_name)}.${extra}`);
        if ($("#autoEnrich").checked) enrichAll();
      }
    } catch (e) {
      status(esc(e.message || e), "err");
    } finally {
      $("#goBtn").disabled = false;
    }
  }

  const score = (l) => (l.email ? 4 : 0) + (l.phone ? 3 : 0) + (l.website ? 2 : 0) + Object.keys(l.socials).length * 0.5 + (l.conf || 0);

  // ---------- enrichment ----------
  async function enrichOne(l) {
    const was = l.enrich;
    l.enrich = "busy";
    try {
      if (was === "mx") {
        const r = await fetch("/api/mx?emails=" + encodeURIComponent(l.emails.join(",")));
        const d = await r.json();
        Object.assign(l.emailOk, d);
      } else {
        const r = await fetch("/api/enrich?url=" + encodeURIComponent(l.website) + "&emails=" + encodeURIComponent(l.emails.join(",")));
        if (!r.ok) throw new Error();
        const d = await r.json();
        l.siteUp = d.siteUp ?? null;
        Object.assign(l.emailOk, d.emailCheck || {});
        if (d.emails?.length) l.emails = [...new Set([...l.emails, ...d.emails])];
        if (d.phones?.length) l.phones = [...new Set([...l.phones, ...d.phones])];
        for (const [k, v] of Object.entries(d.socials || {})) l.socials[k] ||= v;
        if (d.siteUp) l.sources = [...new Set([...l.sources, "Business website"])];
      }
      // Drop emails whose domain does not accept mail.
      l.emails = l.emails.filter((e) => l.emailOk[e] !== false);
      l.email = l.emails[0] || "";
      l.phone ||= l.phones[0] || "";
      l.keys = leadKeys(l);
      l.enrich = "done";
    } catch {
      l.enrich = "failed";
    }
  }

  async function enrichAll() {
    if (state.enriching) return;
    const queue = state.leads.filter((l) => ["todo", "failed", "mx"].includes(l.enrich));
    if (!queue.length) return status("All leads are already checked.");
    state.enriching = true; state.stopEnrich = false;
    $("#enrichBtn").disabled = true;
    const total = queue.length; let done = 0; let failed = 0;
    const tick = () => status(`<div class="spinner"></div> Checking websites &amp; emails… <b>${done}/${total}</b> <div class="bar"><i style="width:${(done / total) * 100}%"></i></div>`);
    tick();
    let lastRender = 0;
    const worker = async () => {
      while (queue.length && !state.stopEnrich) {
        const l = queue.shift();
        await enrichOne(l);
        if (l.enrich === "failed") failed++;
        done++; tick();
        if (Date.now() - lastRender > 800) { render(); lastRender = Date.now(); }
      }
    };
    await Promise.all(Array.from({ length: ENRICH_CONCURRENCY }, worker));
    state.enriching = false;
    $("#enrichBtn").disabled = false;
    render();
    const withEmail = state.leads.filter((l) => l.email).length;
    status(failed === total && total > 3
      ? "The website checker works only on the live site (Cloudflare). Results above are still valid."
      : `Done. <b>${withEmail}</b> of ${state.leads.length} leads have a checked email.`);
  }

  // ---------- render ----------
  function filtered() {
    const q = norm($("#filterText").value);
    return state.leads.filter((l) =>
      (!$("#fPhone").checked || l.phone) && (!$("#fEmail").checked || l.email) &&
      (!$("#fWeb").checked || l.website) && (!$("#fSocial").checked || Object.keys(l.socials).length) &&
      (!$("#fAlive").checked || l.siteUp !== false) &&
      (!q || norm([l.name, l.company, l.category, l.address, l.city, l.email, l.phone].join(" ")).includes(q)));
  }

  function render() {
    const L = state.leads;
    const count = (f) => L.filter(f).length;
    $("#stats").innerHTML = [
      ["Leads", L.length], ["With phone", count((l) => l.phone)], ["With email", count((l) => l.email)],
      ["With website", count((l) => l.website)], ["With social", count((l) => Object.keys(l.socials).length)],
      ["Already in my list", count((l) => inList(l))],
    ].map(([k, v]) => `<div class="stat"><b>${v.toLocaleString()}</b><span>${k}</span></div>`).join("");

    const rows = filtered();
    const shown = rows.slice(0, 2000);
    $("#table tbody").innerHTML = shown.map((l, i) => {
      const mail = l.email
        ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>${l.emailOk[l.email] === true ? ' <span class="ok" title="Domain accepts email">✓</span>' : ""}${l.emails.length > 1 ? ` <span class="op">+${l.emails.length - 1}</span>` : ""}`
        : ["busy", "todo"].includes(l.enrich) && l.website ? `<span class="pending">checking…</span>` : `<span class="none">—</span>`;
      const soc = Object.entries(l.socials).map(([k, v]) => `<a href="${esc(v)}" target="_blank" rel="noopener">${SOCIAL_LABEL[k] || k}</a>`).join("") || `<span class="none">—</span>`;
      const web = l.website
        ? `<a href="${esc(l.website)}" target="_blank" rel="noopener">${esc(l.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 32))}</a>${l.siteUp === false ? ' <span class="bad" title="Website did not respond">down</span>' : ""}`
        : `<span class="none">—</span>`;
      const map = l.lat != null ? `<a href="https://www.google.com/maps?q=${l.lat},${l.lon}" target="_blank" rel="noopener">View</a>` : "";
      const src = l.sources.map((s) => s.split(" (")[0]).join(", ");
      return `<tr${inList(l) ? ' class="inlist"' : ""}><td>${i + 1}</td>
        <td><div class="name">${esc(l.name)}</div>${l.company ? `<div class="op">${esc(l.company)}</div>` : ""}${l.localName ? `<div class="op">${esc(l.localName)}</div>` : ""}<div class="src">${esc(src)}</div></td>
        <td><span class="tag">${esc(l.category)}</span></td>
        <td>${l.phone ? `<a href="tel:${esc(l.phone)}">${esc(l.phone)}</a>` : `<span class="none">—</span>`}</td>
        <td>${mail}</td><td>${web}</td><td class="soc">${soc}</td>
        <td>${esc([l.address, l.city, l.region, l.postcode].filter(Boolean).join(", "))}</td><td>${map}</td></tr>`;
    }).join("") + (rows.length > shown.length ? `<tr><td colspan="9" class="op">Showing first 2,000 of ${rows.length.toLocaleString()}. Export to get all.</td></tr>` : "");
  }

  // ---------- export ----------
  function exportRows(list) {
    return list.map((l) => ({
      "Business Name": l.name, "Local Name": l.localName, "Brand / Operator": l.company, "Category": l.category,
      "Phone": l.phone, "All Phones": l.phones.join(", "),
      "Email": l.email, "Email Verified (domain accepts mail)": l.email ? (l.emailOk[l.email] === true ? "Yes" : l.emailOk[l.email] === false ? "No" : "Not checked") : "",
      "All Emails": l.emails.join(", "), "Website": l.website,
      "Website Status": l.website ? (l.siteUp === true ? "Online" : l.siteUp === false ? "Not responding" : "Not checked") : "",
      ...Object.fromEntries(SOCIAL_KEYS.map((k) => [k[0].toUpperCase() + k.slice(1), l.socials[k] || ""])),
      "Address": l.address, "City": l.city, "Region": l.region, "Postcode": l.postcode, "Country": l.country,
      "Opening Hours": l.hours, "Latitude": l.lat, "Longitude": l.lon,
      "Map Link": l.lat != null ? `https://www.google.com/maps?q=${l.lat},${l.lon}` : "",
      "Data Confidence": l.conf ?? "", "Sources": l.sources.join("; "),
    }));
  }

  const attribution = () => [
    ["Search", state.query ? `${state.query.what} — ${state.query.where}` : ""],
    ["Generated", new Date().toLocaleString()],
    ["Overture Maps", "Contains Overture Maps Foundation data. Places data licensed CDLA-Permissive-2.0 (https://cdla.dev/permissive-2-0/); Foursquare-sourced records Apache-2.0. Release: " + (state.manifest?.release || "")],
    ["OpenStreetMap", "Contains data © OpenStreetMap contributors, Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright"],
    ["Business websites", "Emails and social links were read from each business's own public website; robots.txt respected."],
    ["Use", "Business contact data. Follow the anti-spam and data-protection laws of each lead's country (e.g. GDPR, CAN-SPAM): identify yourself and offer an opt-out."],
  ];

  function writeFile(list, kind, name) {
    if (!list.length) return;
    const rows = exportRows(list);
    if (kind === "xlsx" && window.XLSX) {
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = Object.keys(rows[0]).map((k) => ({ wch: Math.min(45, Math.max(k.length + 2, ...rows.slice(0, 200).map((r) => String(r[k] ?? "").length + 1))) }));
      ws["!autofilter"] = { ref: ws["!ref"] };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Leads");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(attribution()), "Sources & Licenses");
      XLSX.writeFile(wb, name + ".xlsx");
    } else {
      const head = Object.keys(rows[0]);
      const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = "\uFEFF" + [head.map(cell).join(","), ...rows.map((r) => head.map((h) => cell(r[h])).join(","))].join("\r\n")
        + "\r\n\r\n" + attribution().map((r) => r.map(cell).join(",")).join("\r\n");
      download(new Blob([csv], { type: "text/csv;charset=utf-8" }), name + ".csv");
    }
  }

  const listFileName = () => ((state.listName || "LeadAtlas leads") + " " + new Date().toISOString().slice(0, 10)).replace(/[^\w\- ]+/g, "").replace(/\s+/g, " ").trim();

  async function addResults() {
    const n = await addToList(filtered());
    status(n ? `Added <b>${n.toLocaleString()}</b> new leads to your list. Your list now has <b>${state.list.length.toLocaleString()}</b> leads.` : "All these leads are already in your list.");
    render();
  }

  async function downloadList() {
    const n = await addToList(filtered());
    writeFile(state.list, "xlsx", listFileName());
    status(`Downloaded your list: <b>${state.list.length.toLocaleString()}</b> leads in one Excel file${n ? ` (${n.toLocaleString()} new from this search)` : ""}. Search again to add more — only new leads will be added.`);
    render();
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- "My list" dialog ----------
  async function backupList() {
    await saveList();
    download(new Blob([JSON.stringify({ app: "LeadAtlas", version: 2, name: state.listName, saved: new Date().toISOString(), leads: state.list.map(slim) })], { type: "application/json" }), listFileName() + " backup.json");
  }

  // Continue an existing file: load leads from a LeadAtlas Excel/CSV/backup so new searches skip them.
  async function importFile(file) {
    try {
      let leads = [];
      if (/\.json$/i.test(file.name)) {
        const data = JSON.parse(await file.text());
        leads = data.leads || [];
        if (data.name && !$("#listName").value) $("#listName").value = data.name;
      } else {
        if (!window.XLSX) throw new Error();
        const wb = XLSX.read(await file.arrayBuffer());
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
        const g = (r, ...ks) => { for (const k of ks) if (r[k] !== undefined && r[k] !== "") return String(r[k]); return ""; };
        leads = rows.filter((r) => g(r, "Business Name", "Name")).map((r) => {
          const socials = {};
          SOCIAL_KEYS.forEach((k) => { const v = g(r, k[0].toUpperCase() + k.slice(1)); if (v) socials[k] = v; });
          const phones = g(r, "All Phones", "Phone").split(/[,|]/).map((x) => x.trim()).filter(Boolean);
          const emails = g(r, "All Emails", "Email").split(/[,|]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
          const lat = g(r, "Latitude"), lon = g(r, "Longitude");
          return { name: g(r, "Business Name", "Name"), localName: g(r, "Local Name"), company: g(r, "Brand / Operator", "Company / Operator"), category: g(r, "Category"),
            phone: phones[0] || "", phones, email: emails[0] || "", emails, emailOk: {}, website: g(r, "Website"), siteUp: null, socials,
            address: g(r, "Address"), city: g(r, "City"), region: g(r, "Region"), postcode: g(r, "Postcode"), country: g(r, "Country"), hours: g(r, "Opening Hours"),
            lat: lat === "" ? null : Number(lat), lon: lon === "" ? null : Number(lon), conf: null, sources: g(r, "Sources").split(";").map((x) => x.trim()).filter(Boolean) };
        });
        if (!$("#listName").value) $("#listName").value = file.name.replace(/\.(xlsx|xls|csv)$/i, "").replace(/ \d{4}-\d{2}-\d{2}$/, "");
      }
      let added = 0;
      for (const l of leads) {
        l.keys = leadKeys(l);
        if (inList(l)) continue;
        state.list.push(l); l.keys.forEach((k) => state.listKeys.add(k)); added++;
      }
      await saveList();
      myMsg(`Loaded ${added.toLocaleString()} leads from “${file.name}”. New searches will skip them.`);
    } catch {
      myMsg("Could not read that file. Use an Excel/CSV downloaded from LeadAtlas, or a LeadAtlas backup.");
    }
  }
  function myMsg(msg) { $("#myMsg").textContent = msg; }

  // ---------- wire up ----------
  $("#catList").innerHTML = window.CATEGORIES.map((c) => `<option value="${esc(c.label)}">${esc(c.group)}</option>`).join("");
  const examples = ["dentists in Dubai", "software houses in Lahore", "restaurants in London", "real estate in Toronto", "gyms in Karachi", "lawyers in New York"];
  $("#chips").innerHTML = examples.map((e) => `<button class="chip" type="button">${e}</button>`).join("");
  $("#chips").addEventListener("click", (e) => {
    if (e.target.classList.contains("chip")) { $("#q").value = e.target.textContent; $("#cat").value = ""; $("#loc").value = ""; search(e.target.textContent); }
  });
  $("#searchForm").addEventListener("submit", (e) => { e.preventDefault(); search($("#q").value); });
  $("#enrichBtn").addEventListener("click", enrichAll);
  $("#addBtn").addEventListener("click", addResults);
  $("#xlsxBtn").addEventListener("click", downloadList);
  $("#csvBtn").addEventListener("click", () => writeFile(filtered(), "csv", listFileName() + " (this search)"));
  $("#exportListBtn").addEventListener("click", () => writeFile(state.list, "xlsx", listFileName()));
  $("#backupBtn").addEventListener("click", backupList);
  $("#importFile").addEventListener("change", (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ""; });
  $("#listName").addEventListener("change", saveList);
  $("#newListBtn").addEventListener("click", async () => {
    if (state.list.length && !confirmNew) { confirmNew = true; return myMsg("Click “Start a new list” again to confirm. Download your current list first if you need it."); }
    confirmNew = false;
    state.list = []; state.listKeys.clear(); $("#listName").value = "";
    await saveList();
    myMsg("A new, empty list is ready. All businesses will show again in searches.");
    if (state.leads.length) render();
  });
  let confirmNew = false;
  let ft;
  ["#filterText", "#fPhone", "#fEmail", "#fWeb", "#fSocial", "#fAlive"].forEach((s) => $(s).addEventListener("input", () => { clearTimeout(ft); ft = setTimeout(render, 150); }));
  document.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => $("#" + b.dataset.open).showModal()));
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

  loadList();
  manifest().then((m) => {
    $("#dataInfo").textContent = m
      ? `${Number(m.total).toLocaleString()} businesses · ${Object.keys(m.countries).length} countries · updated ${String(m.built).slice(0, 10)}`
      : "World data is being prepared — live map search is active";
  });

  window.__leadatlas = { parseQuery, findCategory, buildFilters, buildOverpass, catTokens, catMatches, regionMatches, parseCSV, dedupe, fromWorldRow, leadKeys };
})();
