// GET /api/mx?emails=a@x.com,b@y.com  ->  { "a@x.com": true|false|null, ... }
import { domainAcceptsMail } from "./_mx.js";

export async function onRequestGet({ request }) {
  const list = (new URL(request.url).searchParams.get("emails") || "")
    .split(",").map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e)).slice(0, 10);
  const byDomain = {};
  for (const e of list) byDomain[e.split("@")[1]] ??= null;
  await Promise.all(Object.keys(byDomain).map(async (d) => { byDomain[d] = await domainAcceptsMail(d); }));
  const out = Object.fromEntries(list.map((e) => [e, byDomain[e.split("@")[1]]]));
  return new Response(JSON.stringify(out), {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=604800" },
  });
}
