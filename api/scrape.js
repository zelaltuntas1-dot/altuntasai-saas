// Vercel Serverless Function  →  /api/scrape?url=https://firma.com/iletisim
// Siteyi SUNUCU tarafında çeker (CORS yok, üçüncü parti proxy limiti yok) ve ham HTML'i döndürür.
const dns = require("dns").promises;
const net = require("net");

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}

async function assertPublicHost(hostname) {
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) throw new Error("blocked host");
  if (net.isIP(hostname)) { if (isPrivateIp(hostname)) throw new Error("blocked ip"); return; }
  const addrs = await dns.lookup(hostname, { all: true });
  if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) throw new Error("blocked ip");
}

function decodeBody(buf, contentType) {
  let charset = (/charset=([\w-]+)/i.exec(contentType || "") || [])[1];
  if (!charset) {
    const head = Buffer.from(buf.slice(0, 4096)).toString("latin1");
    charset = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
  }
  try { return new TextDecoder((charset || "utf-8").toLowerCase()).decode(buf); }
  catch (_) { return new TextDecoder("utf-8").decode(buf); }
}

module.exports = async (req, res) => {
  try {
    // Başkasının sitesinden açık proxy olarak kullanılmasını engelle
    const src = req.headers.origin || req.headers.referer || "";
    if (src) {
      let srcHost = "";
      try { srcHost = new URL(src).host; } catch (_) {}
      if (srcHost && srcHost !== req.headers.host) { res.status(403).send("forbidden"); return; }
    }

    const target = String((req.query && req.query.url) || "");
    let url;
    try { url = new URL(target); } catch (_) { res.status(400).send("bad url"); return; }
    if (!/^https?:$/.test(url.protocol)) { res.status(400).send("bad protocol"); return; }

    let current = url;
    let response = null;
    for (let hop = 0; hop < 5; hop++) {
      await assertPublicHost(current.hostname);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        response = await fetch(current.toString(), {
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
            "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8,de;q=0.6"
          }
        });
      } finally { clearTimeout(timer); }
      if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
        current = new URL(response.headers.get("location"), current);
        if (!/^https?:$/.test(current.protocol)) throw new Error("bad redirect");
        continue;
      }
      break;
    }

    if (!response || response.status < 200 || response.status >= 300) {
      res.status(422).send("target_error " + (response ? response.status : 0));
      return;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < 1500000) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); total += value.length;
    }
    try { reader.cancel(); } catch (_) {}
    const buf = Buffer.concat(chunks.map(c => Buffer.from(c)));
    const text = decodeBody(buf, response.headers.get("content-type"));

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=3600");
    res.setHeader("X-Final-Url", current.toString());
    res.status(200).send(text);
  } catch (e) {
    res.status(422).send("target_error " + String((e && e.message) || e).slice(0, 120));
  }
};
