// Vercel Serverless Function  →  /api/search?q=makine+ithalatçı+istanbul&s=0
// ÜCRETSİZ web araması: Bing RSS + Bing + Brave + Yahoo + DuckDuckGo + Mojeek (anahtar gerekmez) + opsiyonel Bright Data/Serper/Tavily.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HDR = { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" };
// Gerçek tarayıcı başlıkları (bot koruması "bu bir sunucu" demesin diye)
const HDR_BROWSER = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
  "Upgrade-Insecure-Requests": "1",
  "Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none", "Sec-Fetch-User": "?1",
  "Sec-CH-UA": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"', "Sec-CH-UA-Mobile": "?0", "Sec-CH-UA-Platform": '"Windows"'
};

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

// Bing RSS: aynı arama, sade XML (başlık + doğrudan bağlantı). Bot sayfası göstermeye en az meyilli uç.
const xmlText = h => String(h || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
function parseBingRss(xml) {
  const out = [];
  const rx = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = rx.exec(xml))) {
    const t = /<title>([\s\S]*?)<\/title>/i.exec(m[1]);
    const l = /<link>([\s\S]*?)<\/link>/i.exec(m[1]);
    const d = /<description>([\s\S]*?)<\/description>/i.exec(m[1]);
    const url = xmlText(l && l[1]);
    if (!/^https?:\/\//i.test(url)) continue;
    let host = "";
    try { host = new URL(url).hostname; } catch (_) { continue; }
    if (/(^|\.)(bing|microsoft|msn|live)\.com$/i.test(host)) continue;
    out.push({ title: xmlText(t && t[1]), url, snippet: xmlText(d && d[1]).slice(0, 200) });
  }
  return out;
}

// Brave Search (HTML): sadece data-type="web" blokları
function parseBrave(html) {
  const out = [];
  const parts = html.split(/data-type="web"/i).slice(1);
  for (const part of parts) {
    const chunk = part.slice(0, 2500);
    const a = /<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
    if (!a || /brave\.com\//i.test(a[1])) continue;
    const tt = /class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk);
    const title = clean(tt ? tt[1] : a[2]);
    if (!title) continue;
    out.push({ title, url: a[1].replace(/&amp;/g, "&"), snippet: "" });
  }
  return out;
}

async function runEngine(name, fetcher, parser, dbg) {
  try {
    const r = await fetcher();
    if (!r.ok && r.status !== 202) { dbg[name] = "HTTP " + r.status; return []; }
    const html = await r.text();
    const list = parser(html);
    const firstHosts = list.slice(0, 3).map(x => { try { return new URL(x.url).hostname.replace(/^www\./, ""); } catch (_) { return ""; } }).filter(Boolean).join(", ");
    dbg[name] = `HTTP ${r.status}, ${list.length} sonuç` + (list.length ? ` → ${firstHosts}` : (/captcha|anomaly|unusual traffic|robot|rate limit|too many requests/i.test(html) ? " (bot koruması)" : ` (sayfa ${html.length} krk, algo:${(html.match(/b_algo/g) || []).length}, item:${(html.match(/<item>/g) || []).length}, web:${(html.match(/data-type="web"/g) || []).length})`));
    return list;
  } catch (e) {
    dbg[name] = "hata: " + String((e && e.message) || e).slice(0, 60);
    return [];
  }
}

// Pazar eşlemesi: gl=tr → Türkiye modu (eski davranış, değişmedi). Diğer ülkeler → o ülkenin pazarı; "site:com.tr" / "language:tr" zorlaması YOK.
const MKT = { de: "de-DE", at: "de-AT", ch: "de-CH", fr: "fr-FR", es: "es-ES", mx: "es-MX", ar: "es-AR", cl: "es-CL", it: "it-IT", nl: "nl-NL", pt: "pt-PT", br: "pt-BR", pl: "pl-PL", ru: "ru-RU", cz: "cs-CZ", ro: "ro-RO", bg: "bg-BG", gr: "el-GR", hu: "hu-HU", se: "sv-SE", no: "nb-NO", dk: "da-DK", fi: "fi-FI", jp: "ja-JP", kr: "ko-KR", cn: "zh-CN", th: "th-TH", ua: "uk-UA", gb: "en-GB", ie: "en-IE", us: "en-US", ca: "en-CA", au: "en-AU", nz: "en-NZ", in: "en-IN", sg: "en-SG", my: "en-MY", za: "en-ZA", tr: "tr-TR" };
const HL = { tr: "tr", de: "de", at: "de", ch: "de", fr: "fr", es: "es", mx: "es", ar: "es", cl: "es", co: "es", it: "it", nl: "nl", pt: "pt", br: "pt", pl: "pl", ru: "ru", cz: "cs", ro: "ro", bg: "bg", gr: "el", hu: "hu", se: "sv", no: "no", dk: "da", fi: "fi", jp: "ja", kr: "ko", cn: "zh-cn", th: "th", ua: "uk" };
const DDG_KL = { de: "de-de", at: "at-de", ch: "ch-de", fr: "fr-fr", es: "es-es", mx: "mx-es", it: "it-it", nl: "nl-nl", pt: "pt-pt", br: "br-pt", pl: "pl-pl", ru: "ru-ru", jp: "jp-jp", kr: "kr-kr", cn: "cn-zh", gb: "uk-en", ie: "ie-en", us: "us-en", ca: "ca-en", au: "au-en", in: "in-en", tr: "tr-tr" };
const hdrFor = mkt => { if (mkt === "tr-TR") return HDR_BROWSER; const lg = mkt.split("-")[0]; return { ...HDR_BROWSER, "Accept-Language": lg === "en" ? `${mkt},en;q=0.9` : `${mkt},${lg};q=0.9,en;q=0.8` }; };

const ddg = (q, s, dbg, kl = "tr-tr", al) => runEngine("duckduckgo", () => timedFetch("https://html.duckduckgo.com/html/", {
  method: "POST", headers: { ...HDR, ...(al ? { "Accept-Language": al } : {}), "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ q, s: String(s), dc: String(s + 1), kl }).toString()
}, 8000), parseDdg, dbg);

const BING_COOKIE = "SRCHHPGUSR=SRCHLANG=tr&DM=1; _EDGE_S=mkt=tr-TR&ui=tr-TR; _EDGE_V=1";
const bing = (q, s, dbg) => runEngine("bing", () => timedFetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&first=${s + 1}&setlang=tr&cc=TR&mkt=tr-TR&FORM=PERE`, { headers: { ...HDR_BROWSER, "Cookie": BING_COOKIE } }, 8000), parseBing, dbg);

// Bing sunucu IP'sini ABD sanıp sorguyu İngilizce pazarda işleyebiliyor ("makine" -> hesap makinesi/hava durumu çöpü).
// Çözüm: sorguya Türkiye'yi zorlayan operatörler ekleyip her varyantı ayrı çalıştırmak.
const bingRssRaw = (label, q, s, dbg, mkt = "tr-TR") => { const [lg, cc] = mkt.split("-"); return runEngine(label, () => timedFetch(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}&first=${s + 1}&count=30&setlang=${lg}&cc=${cc}&mkt=${mkt}&setmkt=${mkt}`, { headers: { ...hdrFor(mkt), "Accept": "application/rss+xml,application/xml,text/xml,*/*;q=0.8", "Cookie": `SRCHHPGUSR=SRCHLANG=${lg}&DM=1; _EDGE_S=mkt=${mkt}&ui=${mkt}; _EDGE_V=1` } }, 8000), parseBingRss, dbg); };
const bingRss = (q, s, dbg) => bingRssRaw("bing-rss", q, s, dbg);
const bingRssTr = (q, s, dbg) => bingRssRaw("bing-rss(site:com.tr)", q + " site:com.tr", s, dbg);
const bingRssLang = (q, s, dbg) => bingRssRaw("bing-rss(language:tr)", q + " language:tr", s, dbg);

const yahoo = (q, s, dbg, h = HDR_BROWSER) => runEngine("yahoo", () => timedFetch(`https://search.yahoo.com/search?p=${encodeURIComponent(q)}&b=${s + 1}&ei=UTF-8`, { headers: h }, 8000), parseYahoo, dbg);

const brave = (q, s, dbg, h = HDR_BROWSER) => runEngine("brave", () => timedFetch(`https://search.brave.com/search?q=${encodeURIComponent(q)}&offset=${Math.floor(s / 10)}&spellcheck=0`, { headers: h }, 8000), parseBrave, dbg);

const mojeek = (q, s, dbg, h = HDR) => runEngine("mojeek", () => timedFetch(`https://www.mojeek.com/search?q=${encodeURIComponent(q)}&s=${s + 1}`, { headers: h }, 8000), parseMojeek, dbg);

// Serper.dev (Google sonuçları): POST https://google.serper.dev/search — anahtar X-API-KEY
async function serper(q, s, key, gl, dbg) {
  try {
    const body = { q, num: 10, page: Math.floor(s / 10) + 1 };
    if (gl) { body.gl = gl; body.hl = HL[gl] || "en"; }
    const r = await timedFetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }, 9000);
    if (!r.ok) { dbg.serper = "HTTP " + r.status + (r.status === 401 || r.status === 403 ? " (anahtar geçersiz?)" : r.status === 429 ? " (kota/limit)" : ""); return null; }
    const j = await r.json();
    const list = (j.organic || []).map(x => ({ title: clean(x.title), url: x.link, snippet: clean(x.snippet).slice(0, 200) })).filter(x => /^https?:\/\//i.test(x.url || ""));
    dbg.serper = `HTTP ${r.status}, ${list.length} sonuç`;
    return list;
  } catch (e) { dbg.serper = "hata: " + String((e && e.message) || e).slice(0, 60); return null; }
}

// Bright Data SERP API (Google): her ay yenilenen 5.000 ücretsiz istek. POST https://api.brightdata.com/request
function parseGoogleHtml(html) {
  const out = [];
  const rx = /<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>\s*(?:<[^>]+>\s*)*<h3[^>]*>([\s\S]*?)<\/h3>/gi;
  let m;
  while ((m = rx.exec(html))) {
    if (/google\.[a-z.]+\//i.test(m[1])) continue;
    out.push({ title: clean(m[2]), url: m[1].replace(/&amp;/g, "&"), snippet: "" });
  }
  return out;
}
async function brightdata(q, s, key, zone, gl, dbg) {
  try {
    const url = `https://www.google.com/search?q=${encodeURIComponent(q)}&start=${s}&hl=${gl ? (HL[gl] || "en") : "tr"}${gl ? "&gl=" + gl : ""}&brd_json=1`;
    const r = await timedFetch("https://api.brightdata.com/request", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify({ zone, url, format: "raw" })
    }, 9000);
    const txt = await r.text();
    if (!r.ok) {
      const why = r.headers.get("x-brd-err-msg") || txt.slice(0, 70).replace(/\s+/g, " ");
      dbg.brightdata = "HTTP " + r.status + (r.status === 401 || r.status === 403 ? " (anahtar/zone geçersiz?)" : r.status === 402 || r.status === 429 ? " (kota/limit)" : "") + (why ? " — " + why : "");
      return null;
    }
    let j = null;
    try { j = JSON.parse(txt); } catch (_) {}
    if (j && typeof j.body === "string") { try { j = JSON.parse(j.body); } catch (_) {} }
    let list = [];
    if (j && Array.isArray(j.organic)) {
      list = j.organic.map(x => ({ title: clean(x.title), url: x.link || x.url || "", snippet: clean(x.description || x.snippet || "").slice(0, 200) })).filter(x => /^https?:\/\//i.test(x.url));
    } else if (!j) {
      list = parseGoogleHtml(txt);
    }
    dbg.brightdata = `HTTP ${r.status}, ${list.length} sonuç`;
    return list;
  } catch (e) { dbg.brightdata = "hata: " + String((e && e.message) || e).slice(0, 60); return null; }
}

async function tavily(q, key, country, dbg) {
  const call = async withCountry => {
    const body = { query: q, max_results: 20, search_depth: "basic" };
    if (withCountry && country) body.country = country;
    return timedFetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify(body)
    }, 9000);
  };
  try {
    let r = await call(true);
    if (r.status === 400 && country) r = await call(false);
    if (!r.ok) { dbg.tavily = "HTTP " + r.status + (r.status === 401 || r.status === 403 ? " (anahtar geçersiz?)" : r.status === 429 || r.status === 432 ? " (kota/limit)" : ""); return null; }
    const j = await r.json();
    const list = (j.results || []).map(x => ({ title: clean(x.title), url: x.url, snippet: clean(x.content).slice(0, 200) }));
    dbg.tavily = `HTTP ${r.status}, ${list.length} sonuç`;
    return list;
  } catch (e) { dbg.tavily = "hata: " + String((e && e.message) || e).slice(0, 60); return null; }
}

module.exports = async (req, res) => {
  try {
    const src = req.headers.origin || req.headers.referer || "";
    if (src) {
      let h = "";
      try { h = new URL(src).host; } catch (_) {}
      if (h && h !== req.headers.host) { res.status(403).json({ error: "forbidden" }); return; }
    }
    if (req.query && req.query.mode === "info") {
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ bright: !!(process.env.BRIGHTDATA_API_KEY && process.env.BRIGHTDATA_ZONE), serper: !!process.env.SERPER_API_KEY, tavily: !!process.env.TAVILY_API_KEY });
      return;
    }
    const q = String((req.query && req.query.q) || "").slice(0, 220);
    const s = Math.max(0, parseInt((req.query && req.query.s) || "0", 10) || 0);
    if (!q) { res.status(400).json({ error: "missing q" }); return; }

    const tavilyKey = String(req.headers["x-tavily-key"] || process.env.TAVILY_API_KEY || "").trim();
    const serperKey = String(req.headers["x-serper-key"] || process.env.SERPER_API_KEY || "").trim();
    const gl = String((req.query && req.query.gl) || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 2);
    const countryName = ({ tr: "turkey", de: "germany", fr: "france", it: "italy", es: "spain", gb: "united kingdom", us: "united states", nl: "netherlands", ae: "united arab emirates", sa: "saudi arabia", qa: "qatar", kw: "kuwait", om: "oman", bh: "bahrain", eg: "egypt", jo: "jordan", iq: "iraq", ir: "iran", in: "india", cn: "china", jp: "japan", kr: "south korea", br: "brazil", mx: "mexico", ca: "canada", au: "australia", ru: "russia", pl: "poland", pt: "portugal", be: "belgium", ch: "switzerland", at: "austria", se: "sweden", no: "norway", dk: "denmark", fi: "finland", ie: "ireland", gr: "greece", ro: "romania", bg: "bulgaria", hu: "hungary", cz: "czech republic", za: "south africa", ng: "nigeria", ke: "kenya", ma: "morocco", tn: "tunisia", dz: "algeria", pk: "pakistan", bd: "bangladesh", id: "indonesia", my: "malaysia", th: "thailand", vn: "vietnam", sg: "singapore", kz: "kazakhstan", uz: "uzbekistan", az: "azerbaijan", ge: "georgia", ua: "ukraine", cy: "cyprus", rs: "serbia", hr: "croatia", ba: "bosnia and herzegovina", ar: "argentina", cl: "chile", co: "colombia", nz: "new zealand", et: "ethiopia" })[gl] || "";
    const brightKey = String(req.headers["x-brightdata-key"] || process.env.BRIGHTDATA_API_KEY || "").trim();
    const brightZone = String(req.headers["x-brightdata-zone"] || process.env.BRIGHTDATA_ZONE || "").trim();
    const dbg = {};
    let lists = null;
    if (brightKey && brightZone) lists = await brightdata(q, s, brightKey, brightZone, gl, dbg);
    if (!lists && serperKey) lists = await serper(q, s, serperKey, gl, dbg);
    if (!lists && tavilyKey && s === 0) lists = await tavily(q, tavilyKey, countryName, dbg);
    const keyed = !!(serperKey || tavilyKey || (brightKey && brightZone));
    // Anahtarlı motor sorunsuz yanıt verdiyse (boş olsa bile) ücretsiz motorlara gerek yok
    let all;
    if (lists) all = [lists];
    else if (keyed && s > 0 && !serperKey && !(brightKey && brightZone)) all = [[]];   // Tavily sayfalama yapmaz
    else if (gl && gl !== "tr") {
      // Uluslararası mod: Türkiye pazarı/"site:com.tr"/"language:tr" ZORLAMASI YOK; ülkenin pazarında + genel İngilizce pazarda ara
      const mkt = MKT[gl] || "en-US";
      const h = hdrFor(mkt);
      all = await Promise.all([bingRssRaw("bing-rss(" + mkt + ")", q, s, dbg, mkt), bingRssRaw("bing-rss(" + (mkt === "en-US" ? "en-GB" : "en-US") + ")", q, s, dbg, mkt === "en-US" ? "en-GB" : "en-US"), brave(q, s, dbg, h), yahoo(q, s, dbg, h), ddg(q, s, dbg, DDG_KL[gl] || "wt-wt", h["Accept-Language"]), mojeek(q, s, dbg, { ...HDR, "Accept-Language": h["Accept-Language"] })]);
    }
    else all = await Promise.all([bingRssTr(q, s, dbg), bingRssLang(q, s, dbg), bingRss(q, s, dbg), brave(q, s, dbg), yahoo(q, s, dbg), ddg(q, s, dbg), mojeek(q, s, dbg)]);
    const seen = new Set();
    const results = [];
    for (const list of all) {
      for (const it of list) {
        const k = it.url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k); results.push(it);
      }
    }
    // Boş/bozuk (bot sayfası) yanıtlar önbelleğe alınmaz
    // Aynı sorgu başka müşteriler için de geçerli: anahtarlı (temiz) sonuçlar 24 saat paylaşılır → kredi harcanmaz
    res.setHeader("Cache-Control", results.length >= 5 ? (keyed ? "s-maxage=86400, stale-while-revalidate=86400" : "s-maxage=900") : "no-store");
    res.status(200).json({ engine: Object.keys(dbg).join(","), keyed, debug: dbg, results });
  } catch (e) {
    res.status(502).json({ error: String((e && e.message) || e).slice(0, 120), results: [] });
  }
};
module.exports.parseDdg = parseDdg;
module.exports.parseBing = parseBing;
module.exports.parseYahoo = parseYahoo;
module.exports.parseMojeek = parseMojeek;
module.exports.parseBingRss = parseBingRss;
module.exports._bingRssTr = bingRssTr;
module.exports.parseBrave = parseBrave;
