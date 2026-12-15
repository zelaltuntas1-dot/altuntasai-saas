// Vercel Serverless Function  →  /api/search?q=makine+ithalatçı+istanbul&s=0
// ÜCRETSİZ web araması: Tavily anahtarı varsa onu, yoksa DuckDuckGo → Bing HTML sonuçlarını kullanır. Anahtar gerekmez.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const clean = h => String(h || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

async function timedFetch(url, opts, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

function parseDdg(html) {
  const out = [];
  const rx = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    let href = m[1].replace(/&amp;/g, "&");
    try {
      const u = new URL(href.startsWith("//") ? "https:" + href : href, "https://duckduckgo.com");
      const real = u.searchParams.get("uddg");
      if (real) href = real; else href = u.toString();
    } catch (_) { continue; }
    if (!/^https?:\/\//i.test(href) || /duckduckgo\.com/i.test(href)) continue;
    out.push({ title: clean(m[2]), url: href, snippet: "" });
  }
  return out;
}

function parseBing(html) {
  const out = [];
  const rx = /<li[^>]+class="[^"]*b_algo[^"]*"[\s\S]*?<h2[^>]*><a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    const href = m[1].replace(/&amp;/g, "&");
    if (/bing\.com|microsoft\.com/i.test(href)) continue;
    out.push({ title: clean(m[2]), url: href, snippet: "" });
  }
  return out;
}

async function ddg(q, s) {
  const body = new URLSearchParams({ q, s: String(s), dc: String(s + 1), kl: "tr-tr" }).toString();
  const r = await timedFetch("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
    body
  }, 8000);
  if (!r.ok) return [];
  return parseDdg(await r.text());
}

async function bing(q, s) {
  const r = await timedFetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&first=${s + 1}&setlang=tr&cc=tr&count=30`, {
    headers: { "User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" }
  }, 8000);
  if (!r.ok) return [];
  return parseBing(await r.text());
}

async function tavily(q, key) {
  const r = await timedFetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
    body: JSON.stringify({ query: q, max_results: 20, search_depth: "basic" })
  }, 9000);
  if (!r.ok) return [];
  const j = await r.json();
  return (j.results || []).map(x => ({ title: clean(x.title), url: x.url, snippet: clean(x.content).slice(0, 200) }));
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
    const jobs = [];
    if (key && s === 0) jobs.push(tavily(q, key).then(r => ({ e: "tavily", r })).catch(() => ({ e: "tavily", r: [] })));
    jobs.push(ddg(q, s).then(r => ({ e: "duckduckgo", r })).catch(() => ({ e: "duckduckgo", r: [] })));
    jobs.push(bing(q, s).then(r => ({ e: "bing", r })).catch(() => ({ e: "bing", r: [] })));
    const all = await Promise.all(jobs);
    const seen = new Set();
    const results = [];
    const engines = [];
    for (const { e, r } of all) {
      if (r.length) engines.push(e + ":" + r.length);
      for (const it of r) {
        const k = it.url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k); results.push(it);
      }
    }
    const engine = engines.join(",");

    res.setHeader("Cache-Control", "s-maxage=1800");
    res.status(200).json({ engine, results });
  } catch (e) {
    res.status(502).json({ error: String((e && e.message) || e).slice(0, 120), results: [] });
  }
};
module.exports.parseDdg = parseDdg;
module.exports.parseBing = parseBing;
