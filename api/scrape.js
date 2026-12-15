// Vercel Sunucusuz İşlev → /api/search?q=makine+ithalatçı+istanbul&s=0
// ÜCRETSİZ web araması: Tavily anahtarı varsa onu, yoksa DuckDuckGo → Bing HTML'si kullanılabilir. Anahtar gerekmez.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko gibi) Chrome/124.0 Safari/537.36";

const clean = h => String(h || "").replace(/<[^>]+>/g, " ").replace(/&/g, "&").replace(/"/g, '"').replace(/'|'/g, "'").replace(/ /g, " ").replace(/\s+/g, " ").trim();

asenkron fonksiyon timedFetch(url, opts, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

parseDdg fonksiyonu (html) {
  sabit çıkış = [];
  const rx = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  m'ye izin ver;
  while ((m = rx.exec(html))) {
    let href = m[1].replace(/&/g, "&");
    deneyin {
      const u = new URL(href.startsWith("//") ? "https:" + href : href, "https://duckduckgo.com");
      const real = u.searchParams.get("uddg");
      if (real) href = real; else href = u.toString();
    } catch (_) { continue; }
    if (!/^https?:\/\//i.test(href) || /duckduckgo\.com/i.test(href)) continue;
    out.push({ title: clean(m[2]), url: href, snippet: "" });
  }
  return out;
}

ayrıştırma işlevi (html) {
  sabit çıkış = [];
  const rx = /<li[^>]+class="[^"]*b_algo[^"]*"[\s\S]*?<h2[^>]*><a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  m'ye izin ver;
  while ((m = rx.exec(html))) {
    const href = m[1].replace(/&/g, "&");
    eğer (/bing\.com|microsoft\.com/i.test(href)) devam et;
    out.push({ title: clean(m[2]), url: href, snippet: "" });
  }
  return out;
}

asenkron fonksiyon ddg(q, s) {
  const body = new URLSearchParams({ q, s: String(s), dc: String(s + 1), kl: "tr-tr" }).toString();
  const r = await timedFetch("https://html.duckduckgo.com/html/", {
    yöntem: "POST",
    başlıklar: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
    gövde
  }, 8000);
  Eğer (!r.ok) ise [] döndür;
  return parseDdg(await r.text());
}

asenkron fonksiyon bing(q, s) {
  const r = await timedFetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&first=${s + 1}&setlang=tr&cc=tr&count=30`, {
    başlıklar: { "User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" }
  }, 8000);
  Eğer (!r.ok) ise [] döndür;
  return parseBing(await r.text());
}

asenkron fonksiyon tavily(q, key) {
  const r = await timedFetch("https://api.tavily.com/search", {
    yöntem: "POST",
    başlıklar: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
    Gövde: JSON.stringify({ query: q, max_results: 20, search_depth: "basic" })
  }, 9000);
  Eğer (!r.ok) ise [] döndür;
  const j = await r.json();
  return (j.results || []).map(x => ({ title: clean(x.title), url: x.url, snippet: clean(x.content).slice(0, 200) }));
}

modül.dışaaklatlar = async (req, res) => {
  deneyin {
    const src = req.headers.origin || req.headers.referer || "";
    eğer (src) {
      h = "" olsun;
      try { h = new URL(src).host; } catch (_) {}
      Eğer h değeri req.headers.host değerine eşit değilse, res.status(403).json({ "forbidden" }); işlemi sonlandırın.
    }
    const q = String((req.query && req.query.q) || "").slice(0, 220);
    const s = Math.max(0, parseInt((req.query && req.query.s) || "0", 10) || 0);
    Eğer q yoksa, res.status(400).json({ "q eksik" }); işlemi sonlandırın.

    const key = String(req.headers["x-tavily-key"] || process.env.TAVILY_API_KEY || "").trim();
    let results = [], engine = "";
    Eğer anahtar (key) 0 ise, try bloğu içinde sonuçları await tavily(q) ile await'e atayın ve motoru "tavily" olarak ayarlayın. Hatayı yakalayın (_)
    Eğer sonuç uzunluğu yeterli değilse, sonuçları ddg ile kontrol edip, ddg motorunu "duckduckgo" ile çalıştırarak hata ayıklamaya çalış.
    Eğer sonuç uzunluğu yeterli değilse, sonuçları bing ile aratıp, bing motorunu çalıştırarak hata ayıklama işlemini gerçekleştirin.

    res.setHeader("Cache-Control", "s-maxage=1800");
    res.status(200).json({ engine, results });
  } yakala (e) {
    res.status(502).json({ error: String((e && e.message) || e).slice(0, 120), results: [] });
  }
};
module.exports.parseDdg = parseDdg;
module.exports.parseBing = parseBing;
