// Cloudflare Pages Function: GET /api/enrich?url=https://business-site.com
// Visits a business's OWN public website (home + up to 2 contact/about pages),
// respects robots.txt, and returns public business contact details:
// emails, phone links, and social profile links.

import { domainAcceptsMail } from "./_mx.js";

const UA = "LeadAtlasBot/1.0 (business contact enrichment; respects robots.txt)";
const MAX_HTML = 400_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=86400" },
  });

function isBlockedHost(host) {
  host = host.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return true;
  if (host.startsWith("[")) return true; // raw IPv6
  return false;
}

async function fetchWithTimeout(url, ms, accept = "text/html,application/xhtml+xml") {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { headers: { "user-agent": UA, accept }, redirect: "follow", signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

const robotsCache = new Map();
async function robotsAllows(origin, path) {
  if (!robotsCache.has(origin)) robotsCache.set(origin, loadRobots(origin));
  const rules = await robotsCache.get(origin);
  let best = null;
  for (const r2 of rules) {
    if (!r2.p) continue;
    const re = new RegExp("^" + r2.p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (re.test(path) && (!best || r2.p.length > best.p.length)) best = r2;
  }
  return !best || best.allow;
}

async function loadRobots(origin) {
  try {
    const r = await fetchWithTimeout(origin + "/robots.txt", 4000, "text/plain");
    if (!r.ok) return [];
    const txt = (await r.text()).slice(0, 50_000);
    let applies = false;
    const rules = [];
    for (const raw of txt.split(/\r?\n/)) {
      const line = raw.replace(/#.*/, "").trim();
      if (!line) continue;
      const [k, ...rest] = line.split(":");
      const key = k.trim().toLowerCase();
      const val = rest.join(":").trim();
      if (key === "user-agent") applies = val === "*" || val.toLowerCase().includes("leadatlasbot");
      else if (applies && (key === "disallow" || key === "allow")) rules.push({ allow: key === "allow", p: val });
    }
    return rules;
  } catch {
    return [];
  }
}

async function getHtml(url) {
  try {
    const r = await fetchWithTimeout(url, 8000);
    if (!r.ok) return null;
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("html")) return null;
    return { html: (await r.text()).slice(0, MAX_HTML), finalUrl: r.url || url };
  } catch {
    return null;
  }
}

const BAD_EMAIL = /\.(png|jpe?g|gif|webp|svg|avif|css|js)$|@(2x|3x)|example\.(com|org)|sentry|wixpress|domain\.com|email\.com|yourdomain|godaddy|^(your|my)[._-]?(email|name|mail)@|^(user|test|someone|name|john\.?doe|jane\.?doe)@(gmail|yahoo|hotmail|outlook|example|domain|email)\.|@[0-9.]+$/i;

function decodeCfEmail(hex) {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

const SOCIAL_RULES = [
  ["facebook", /(^|\.)facebook\.com$|(^|\.)fb\.com$/, /\/(sharer|share|plugins|dialog|tr)(\.php)?\b/],
  ["instagram", /(^|\.)instagram\.com$/, /\/(share|p\/|reel\/|explore)/],
  ["twitter", /(^|\.)(twitter|x)\.com$/, /\/(intent|share|home|hashtag|search)\b/],
  ["linkedin", /(^|\.)linkedin\.com$/, /\/(shareArticle|sharing|feed)\b/],
  ["youtube", /(^|\.)youtube\.com$/, /\/(watch|embed|results|shorts)\b/],
  ["tiktok", /(^|\.)tiktok\.com$/, /\/(embed|share)\b/],
  ["whatsapp", /^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)$/, /^$/],
  ["pinterest", /(^|\.)pinterest\.[a-z.]+$/, /\/(pin\/create|share)\b/],
  ["telegram", /^(t\.me|telegram\.me)$/, /\/share\b/],
];

export function extract(html, baseUrl) {
  const emails = new Set();
  const phones = new Set();
  const socials = {};
  const contactLinks = new Set();
  const base = new URL(baseUrl);

  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) emails.add(decodeCfEmail(m[1]));
  for (const m of html.matchAll(/mailto:([^"'?\s>]+)/gi)) {
    try { emails.add(decodeURIComponent(m[1])); } catch { emails.add(m[1]); }
  }
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
  for (const m of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi)) emails.add(m[0]);
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    const p = decodeURIComponent(m[1]).replace(/[^\d+]/g, "");
    if (p.replace(/\D/g, "").length >= 7) phones.add(p);
  }

  for (const m of html.matchAll(/href=["']([^"'#\s]+)["']/gi)) {
    let u;
    try { u = new URL(m[1].replace(/&amp;/g, "&"), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const host = u.hostname.replace(/^www\.|^m\.|^mobile\.|^[a-z]{2}-[a-z]{2}\./, "");
    for (const [name, hostRe, badPath] of SOCIAL_RULES) {
      if (hostRe.test(host) && !socials[name] && u.pathname.length > 1 && !badPath.test(u.pathname + u.search)) {
        socials[name] = u.href.split("?")[0].replace(/\/$/, "") + (name === "whatsapp" && u.search ? u.search : "");
      }
    }
    if (u.hostname === base.hostname && /contact|about|kontakt|contacto|impressum|get-in-touch|reach-us|team|رابطہ/i.test(u.pathname)) {
      contactLinks.add(u.origin + u.pathname);
    }
  }

  const cleanEmails = [...emails]
    .map((e) => e.trim().toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter((e) => e.includes("@") && e.length < 80 && !BAD_EMAIL.test(e));

  const title = (html.match(/<title[^>]*>([^<]{1,200})/i) || [])[1]?.trim() || "";
  const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,300})/i) || [])[1]?.trim() || "";

  return { emails: [...new Set(cleanEmails)], phones: [...phones], socials, contactLinks: [...contactLinks], title, desc };
}

export async function onRequestGet({ request }) {
  const target = new URL(request.url).searchParams.get("url");
  if (!target) return json({ error: "missing url" }, 400);
  let start;
  try {
    start = new URL(/^https?:\/\//i.test(target) ? target : "https://" + target);
  } catch {
    return json({ error: "bad url" }, 400);
  }
  if (!/^https?:$/.test(start.protocol) || isBlockedHost(start.hostname)) return json({ error: "blocked url" }, 400);

  if (!(await robotsAllows(start.origin, start.pathname || "/"))) {
    return json({ ok: false, blockedByRobots: true, emails: [], phones: [], socials: {} });
  }

  const home = await getHtml(start.href);
  if (!home) return json({ ok: false, siteUp: false, emails: [], phones: [], socials: {} });

  const result = extract(home.html, home.finalUrl);
  const pages = result.contactLinks
    .sort((a, b) => (/contact/i.test(b) ? 1 : 0) - (/contact/i.test(a) ? 1 : 0))
    .slice(0, 2);

  for (const p of pages) {
    const u = new URL(p);
    if (!(await robotsAllows(u.origin, u.pathname))) continue;
    const page = await getHtml(p);
    if (!page) continue;
    const r = extract(page.html, page.finalUrl);
    result.emails = [...new Set([...result.emails, ...r.emails])];
    result.phones = [...new Set([...result.phones, ...r.phones])];
    for (const [k, v] of Object.entries(r.socials)) if (!result.socials[k]) result.socials[k] = v;
  }

  // Prefer emails on the business's own domain first.
  const domain = new URL(home.finalUrl).hostname.replace(/^www\./, "");
  result.emails.sort((a, b) => (b.endsWith(domain) ? 1 : 0) - (a.endsWith(domain) ? 1 : 0));

  // Check that each email's domain really accepts mail (max 3 domains).
  const extra = (new URL(request.url).searchParams.get("emails") || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  const allEmails = [...new Set([...result.emails, ...extra])].slice(0, 8);
  const domains = [...new Set(allEmails.map((e) => e.split("@")[1]))].slice(0, 3);
  const ok = {};
  await Promise.all(domains.map(async (d) => { ok[d] = await domainAcceptsMail(d); }));
  result.emailCheck = Object.fromEntries(allEmails.filter((e) => e.split("@")[1] in ok).map((e) => [e, ok[e.split("@")[1]]]));
  result.emails = result.emails.filter((e) => ok[e.split("@")[1]] !== false);

  delete result.contactLinks;
  return json({ ok: true, siteUp: true, ...result });
}
