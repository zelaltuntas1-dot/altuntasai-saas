// Vercel Serverless Function  →  /api/search?q=makine+ithalatçı+istanbul&s=0
// ÜCRETSİZ web araması: DuckDuckGo + Bing + Yahoo + Mojeek HTML sonuçları (anahtar gerekmez) + opsiyonel Tavily.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HDR = { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" };

const clean = h => String(h || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const attr = (tag, name) => { const m = new RegExp(name + '="([^"]*)"', "i").exec(tag); return m ? m[1].replace(/&amp;/g, "&") : ""; };

async function timedFetch(url, opts, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

function parseDdg(html) {
  const out = [];
  const rx = /<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    let href = attr(m[0], "href");
    try {
      const u = new URL(href.startsWith("//") ? "https:" + href : href, "https://duckduckgo.com");
      const real = u.searchParams.get("uddg");
      href = real || u.toString();
    } catch (_) { continue; }
    if (!/^https?:\/\//i.test(href) || /duckduckgo\.com/i.test(href)) continue;
    out.push({ title: clean(m[1]), url: href, snippet: "" });
  }
  return out;
}

function bingRealUrl(href) {
  try {
    const u = new URL(href);
    if (/bing\.com$/i.test(u.hostname) && u.pathname.startsWith("/ck/")) {
      const p = u.searchParams.get("u") || "";
      if (p.startsWith("a1")) {
        const b64 = p.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const dec = Buffer.from(b64, "base64").toString("utf8");
        if (/^https?:\/\//i.test(dec)) return dec;
      }
      return "";
    }
    if (/bing\.com$|microsoft\.com$/i.test(u.hostname)) return "";
    return href;
  } catch (_) { return ""; }
}

function parseBing(html) {
  const out = [];
  const rx = /<li\b[^>]*class="[^"]*b_algo[^"]*"[\s\S]*?<h2[^>]*>\s*(<a\b[^>]*>)([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    const real = bingRealUrl(attr(m[1], "href"));
    if (!real) continue;
    out.push({ title: clean(m[2]), url: real, snippet: "" });
  }
  if (out.length) return out;
  // Yedek 1: h2 içindeki herhangi bir bağlantı
  const rx2 = /<h2[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  while ((m = rx2.exec(html))) {
    const real = bingRealUrl(attr("<a " + m[1] + ">", "href"));
    if (real) out.push({ title: clean(m[2]), url: real, snippet: "" });
  }
  if (out.length) return out;
  // Yedek 2: Bing yönlendirme (ck/a) bağlantılarının tamamı
  const rx3 = /<a\b([^>]*href="https?:\/\/www\.bing\.com\/ck\/a[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  while ((m = rx3.exec(html))) {
    const real = bingRealUrl(attr("<a " + m[1] + ">", "href"));
    const title = clean(m[2]);
    if (real && title.length > 3) out.push({ title, url: real, snippet: "" });
  }
  return out;
}

function parseYahoo(html) {
  const out = [];
  const rx = /<a\b[^>]*href="(https?:\/\/r\.search\.yahoo\.com\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    const ru = /\/RU=([^/]+)\/RK=/.exec(m[1]);
    if (!ru) continue;
    let real = "";
    try { real = decodeURIComponent(ru[1]); } catch (_) { continue; }
    const title = clean(m[2]);
    if (!/^https?:\/\//i.test(real) || !title) continue;
    out.push({ title, url: real, snippet: "" });
  }
  return out;
}

function parseMojeek(html) {
  const out = [];
  const rx = /<a\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    const href = attr(m[0], "href");
    if (!/^https?:\/\//i.test(href) || /mojeek\.com/i.test(href)) continue;
    out.push({ title: clean(m[1]), url: href, snippet: "" });
  }
  return out;
}

async function runEngine(name, fetcher, parser, dbg) {
  try {
    const r = await fetcher();
    if (!r.ok && r.status !== 202) { dbg[name] = "HTTP " + r.status; return []; }
    const html = await r.text();
    const list = parser(html);
    dbg[name] = `HTTP ${r.status}, ${list.length} sonuç` + (list.length ? "" : (/captcha|anomaly|unusual traffic|robot/i.test(html) ? " (bot koruması)" : ` (sayfa ${html.length} krk, algo:${(html.match(/b_algo/g) || []).length}, ck:${(html.match(/bing\.com\/ck\/a/g) || []).length})`));
    return list;
  } catch (e) {
    dbg[name] = "hata: " + String((e && e.message) || e).slice(0, 60);
    return [];
  }
}

const ddg = (q, s, dbg) => runEngine("duckduckgo", () => timedFetch("https://html.duckduckgo.com/html/", {
  method: "POST", headers: { ...HDR, "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ q, s: String(s), dc: String(s + 1), kl: "tr-tr" }).toString()
}, 8000), parseDdg, dbg);

const bing = (q, s, dbg) => runEngine("bing", () => timedFetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&first=${s + 1}&setlang=tr&cc=tr&mkt=tr-TR&setmkt=tr-TR&count=30`, { headers: HDR }, 8000), parseBing, dbg);

const yahoo = (q, s, dbg) => runEngine("yahoo", () => timedFetch(`https://search.yahoo.com/search?p=${encodeURIComponent(q)}&b=${s + 1}&pz=30&vl=lang_tr`, { headers: HDR }, 8000), parseYahoo, dbg);

const mojeek = (q, s, dbg) => runEngine("mojeek", () => timedFetch(`https://www.mojeek.com/search?q=${encodeURIComponent(q)}&s=${s + 1}`, { headers: HDR }, 8000), parseMojeek, dbg);

async function tavily(q, key, dbg) {
  try {
    const r = await timedFetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify({ query: q, max_results: 20, search_depth: "basic" })
    }, 9000);
    if (!r.ok) { dbg.tavily = "HTTP " + r.status; return []; }
    const j = await r.json();
    const list = (j.results || []).map(x => ({ title: clean(x.title), url: x.url, snippet: clean(x.content).slice(0, 200) }));
    dbg.tavily = `HTTP ${r.status}, ${list.length} sonuç`;
    return list;
  } catch (e) { dbg.tavily = "hata: " + String((e && e.message) || e).slice(0, 60); return []; }
}

module.exports = async (req, res) => {
  try {
    const src = req.headers.origin || req.headers.referer || "";
    if (src) {
      let h = "";
      try { h = new URL(src).host; } catch (_) {}
      if (h && h !== req.headers.host) { res.status(403).json({ error: "forbidden" }); return; }
    }
    const q = String((req.query && req.query.q) || "").slice(0, 220);
    const s = Math.max(0, parseInt((req.query && req.query.s) || "0", 10) || 0);
    if (!q) { res.status(400).json({ error: "missing q" }); return; }

    const key = String(req.headers["x-tavily-key"] || process.env.TAVILY_API_KEY || "").trim();
    const dbg = {};
    const jobs = [];
    if (key && s === 0) jobs.push(tavily(q, key, dbg));
    jobs.push(ddg(q, s, dbg), bing(q, s, dbg), yahoo(q, s, dbg), mojeek(q, s, dbg));
    const all = await Promise.all(jobs);
    const seen = new Set();
    const results = [];
    for (const list of all) {
      for (const it of list) {
        const k = it.url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k); results.push(it);
      }
    }
    res.setHeader("Cache-Control", "s-maxage=1800");
    res.status(200).json({ engine: Object.keys(dbg).join(","), debug: dbg, results });
  } catch (e) {
    res.status(502).json({ error: String((e && e.message) || e).slice(0, 120), results: [] });
  }
};
module.exports.parseDdg = parseDdg;
module.exports.parseBing = parseBing;
module.exports.parseYahoo = parseYahoo;
module.exports.parseMojeek = parseMojeek;
