// Shared helper: does a domain accept email? (DNS MX lookup over HTTPS, free, via Cloudflare DNS)
export async function domainAcceptsMail(domain) {
  try {
    const q = async (type) => {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`, {
        headers: { accept: "application/dns-json" },
      });
      if (!r.ok) return null;
      return r.json();
    };
    const mx = await q("MX");
    if (!mx) return null; // unknown
    if (mx.Status === 3) return false; // domain does not exist
    if ((mx.Answer || []).some((a) => a.type === 15 && !/\s\.$/.test(a.data))) return true;
    // No MX: mail can still go to the A record (RFC 5321), check it exists.
    const a = await q("A");
    return !!(a && (a.Answer || []).length);
  } catch {
    return null;
  }
}
