# LeadAtlas: worldwide business lead finder (free and legal)

Search a category in any city or country, then export the leads to Excel. Each lead includes the business name, brand, category, phone, email (with a check that the domain accepts mail), website (with an online/offline check), social links, address and map location.

## Data sources (all openly licensed for commercial use)
| Source | What it gives | Licence |
|---|---|---|
| Overture Maps places (Meta, Microsoft, Foursquare, others) | Tens of millions of businesses worldwide, with phones, websites and socials | CDLA-Permissive-2.0 / Apache-2.0 |
| OpenStreetMap (live, through Overpass) | Extra local businesses | ODbL |
| The business's own website | Emails and social links (follows robots.txt) | Public business contact info |

LeadAtlas never scrapes Google Maps, Manta, Justdial, Yellow Pages, LinkedIn or any other directory.

## Freshness rules
- Only Overture places marked `open` are kept, and only those with confidence ≥ 0.55 that have at least one contact channel.
- The data is rebuilt automatically every month on the 5th.
- At search time, the app checks that each website is online and that each email domain accepts mail.

## My list (one Excel file, only new leads)
- "Download my list" collects leads from many searches into one Excel file.
- Repeat searches skip leads that are already in the current list, so only new leads are added.
- "Start a new list" clears it, and then all businesses show again. "Continue an old Excel file" loads a previous LeadAtlas Excel so new searches skip its leads.

## How it runs for free
- **GitHub Actions** (public repo, so unlimited minutes) downloads Overture from its public S3 bucket, with no account needed. It builds `site/data/*.csv.gz` (each file under 25 MiB) plus `manifest.json`.
- **Cloudflare Pages** (free plan) hosts the website, the data files and the `/api/enrich` and `/api/mx` functions.

## One-time setup
1. In Cloudflare, create an API token with the **Cloudflare Pages: Edit** permission. Also copy your **Account ID**.
2. In GitHub, go to repo → Settings → Secrets and variables → Actions. Add two secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. In GitHub, go to repo → Actions → "Build data & deploy LeadAtlas" → Run workflow. The first build takes 1–3 hours. After that the site is live at `https://leadatlas.pages.dev`.

## Folders
- `site/`: the website (`index.html`, `app.js`, `styles.css`, `categories.js`)
- `functions/api/`: Cloudflare Pages Functions (`enrich.js` reads business websites, `mx.js` checks email domains)
- `pipeline/build_data.py`: the monthly data builder (DuckDB)
- `.github/workflows/build-and-deploy.yml`: the automation
