// Vercel Serverless Function  →  /api/scrape?url=https://firma.com/iletisim
// Siteyi SUNUCU tarafında çeker (CORS yok, üçüncü parti proxy limiti yok) ve ham HTML'i döndürür.
// Node'un yerleşik http/https modülü kullanılır: süresi dolmuş SSL sertifikalı küçük firma siteleri de okunur,
// gzip/brotli açılır, özel ağlara (SSRF) bağlantı bağlantı anında engellenir.
const http = require("http");
const https = require("https");
const dns = require("dns");
const net = require("net");
const zlib = require("zlib");

// Beklenmeyen bir hata fonksiyonu çökertmesin
process.on("unhandledRejection", () => {});
process.on("uncaughtException", () => {});

const MAX_BYTES = 1500000;
const HOP_TIMEOUT = 7000;
const MAX_HOPS = 5;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function isPrivateIp(ip) {
  const v = String(ip || "").toLowerCase().replace(/^::ffff:/, "");
  if (net.isIPv4(v)) {
    const [a, b] = v.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb");
}

// Bağlantı kurulurken çözülen IP'yi de kontrol eder (DNS rebinding'e karşı)
function safeLookup(hostname, options, cb) {
  if (typeof options === "function") { cb = options; options = {}; }
  const wantAll = !!(options && options.all);
  dns.lookup(hostname, Object.assign({}, options, { all: true }), (err, addrs) => {
    if (err) return cb(err);
    if (!addrs || !addrs.length || addrs.some(a => isPrivateIp(a.address))) return cb(new Error("blocked ip"));
    if (wantAll) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}
let LOOKUP = safeLookup;

function decodeBody(buf, contentType) {
  let charset = (/charset=([\w-]+)/i.exec(contentType || "") || [])[1];
  if (!charset) {
    const head = Buffer.from(buf.subarray(0, 4096)).toString("latin1");
    charset = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
  }
  try { return new TextDecoder((charset || "utf-8").toLowerCase()).decode(buf); }
  catch (_) { return new TextDecoder("utf-8").decode(buf); }
}

function requestOnce(u) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let req = null;
    const timer = setTimeout(() => { try { req && req.destroy(); } catch (_) {} settle(reject, new Error("timeout")); }, HOP_TIMEOUT + 1500);
    function settle(fn, val) { if (settled) return; settled = true; clearTimeout(timer); fn(val); }

    const isHttps = u.protocol === "https:";
    const lib = isHttps ? https : http;
    try {
      req = lib.request({
        protocol: u.protocol,
        hostname: u.hostname.replace(/^\[|\]$/g, ""),
        port: u.port || (isHttps ? 443 : 80),
        path: (u.pathname || "/") + (u.search || ""),
        method: "GET",
        lookup: LOOKUP,
        rejectUnauthorized: false,
        timeout: HOP_TIMEOUT,
        headers: {
          "User-Agent": UA,
          "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
          "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8,de;q=0.6",
          "Accept-Encoding": "gzip, br",
          "Connection": "close"
        }
      }, res => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return settle(resolve, { status, location: res.headers.location });
        }
        let stream = res;
        const enc = String(res.headers["content-encoding"] || "").toLowerCase();
        try {
          if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
          else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
          else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
        } catch (_) { stream = res; }

        const chunks = [];
        let total = 0;
        const finish = () => {
          settle(resolve, { status, headers: res.headers, buf: Buffer.concat(chunks) });
          try { res.destroy(); } catch (_) {}
        };
        stream.on("data", c => {
          chunks.push(c); total += c.length;
          if (total >= MAX_BYTES) finish();
        });
        stream.on("end", finish);
        stream.on("error", e => { if (total > 0) finish(); else settle(reject, e); });
        res.on("error", e => { if (total > 0) finish(); else settle(reject, e); });
        // Sıkıştırılmış veri kapanıştan sonra da akabilir; kısa bir süre bekle
        res.on("close", () => { setTimeout(() => { if (!settled) { if (total > 0) finish(); else settle(reject, new Error("closed")); } }, 300); });
      });
      req.on("timeout", () => { try { req.destroy(new Error("timeout")); } catch (_) {} });
      req.on("error", e => settle(reject, e));
      req.end();
    } catch (e) { settle(reject, e); }
  });
}

async function fetchPage(startUrl) {
  let current = startUrl;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const host = current.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("blocked host");
    if (net.isIP(host) && isPrivateIp(host)) throw new Error("blocked ip");
    const r = await requestOnce(current);
    if (r.location) {
      current = new URL(r.location, current);
      if (!/^https?:$/.test(current.protocol)) throw new Error("bad redirect");
      continue;
    }
    return { status: r.status, headers: r.headers, buf: r.buf, finalUrl: current.toString() };
  }
  throw new Error("too many redirects");
}

async function handler(req, res) {
  try {
    const q = req.query || {};
    if (q.ping) { res.status(200).send("ok node " + process.version); return; }

    // Başkasının sitesinden açık proxy olarak kullanılmasını engelle
    const src = req.headers.origin || req.headers.referer || "";
    if (src) {
      let srcHost = "";
      try { srcHost = new URL(src).host; } catch (_) {}
      if (srcHost && srcHost !== req.headers.host) { res.status(403).send("forbidden"); return; }
    }

    let url;
    try { url = new URL(String(q.url || "")); } catch (_) { res.status(400).send("bad url"); return; }
    if (!/^https?:$/.test(url.protocol)) { res.status(400).send("bad protocol"); return; }

    const r = await fetchPage(url);
    if (r.status < 200 || r.status >= 300) { res.status(422).send("target_error " + r.status); return; }

    const text = decodeBody(r.buf, r.headers["content-type"]);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=3600");
    res.setHeader("X-Final-Url", encodeURI(r.finalUrl).slice(0, 500));
    res.status(200).send(text);
  } catch (e) {
    try { res.status(422).send("target_error " + String((e && e.message) || e).slice(0, 120)); } catch (_) {}
  }
}

module.exports = handler;
module.exports._test = { fetchPage, isPrivateIp, setLookup: fn => { LOOKUP = fn; } };
