// Vercel Serverless Function  →  /api/osm?place=İstanbul, Türkiye&rx=makine|makina&limit=300
// OpenStreetMap (Nominatim + Overpass) sorgusunu SUNUCU tarafında yapar: tarayıcı engeli / CORS yok.
const UA = "AltuntasAI-GrowthOS/1.0 (B2B lead research)";

async function timed(url, opts, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

module.exports = async (req, res) => {
  try {
    const src = req.headers.origin || req.headers.referer || "";
    if (src) {
      let h = "";
      try { h = new URL(src).host; } catch (_) {}
      if (h && h !== req.headers.host) { res.status(403).json({ error: "forbidden" }); return; }
    }
    const q = req.query || {};
    if (q.mode === "ping") { res.status(200).json({ ok: true }); return; }

    const place = String(q.place || "").slice(0, 120);
    const rx = String(q.rx || "").slice(0, 300);
    const limit = Math.max(50, Math.min(800, parseInt(q.limit || "200", 10) || 200));
    if (!place || !rx || !/^[\p{L}\p{N} |\-]+$/u.test(rx)) { res.status(400).json({ error: "bad params" }); return; }

    const g = await timed(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=${encodeURIComponent(place)}`, { headers: { "User-Agent": UA } }, 3500);
    if (!g.ok) { res.status(502).json({ error: "geocode " + g.status }); return; }
    const geo = await g.json();
    if (!Array.isArray(geo) || !geo[0] || !geo[0].boundingbox) { res.status(404).json({ error: "place not found" }); return; }
    const [s, n, w, e] = geo[0].boundingbox.map(Number);
    const bb = `(${s},${w},${n},${e})`;
    const query = `[out:json][timeout:25];(
      nwr["name"~"${rx}",i]["website"]${bb};
      nwr["name"~"${rx}",i]["contact:website"]${bb};
      nwr["name"~"${rx}",i]["phone"]${bb};
      nwr["name"~"${rx}",i]["email"]${bb};
    );out tags center ${limit};`;

    const endpoints = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
    const elements = await Promise.any(endpoints.map(async ep => {
      const r = await timed(ep, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
        body: "data=" + encodeURIComponent(query)
      }, 6500);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      return Array.isArray(j.elements) ? j.elements : [];
    }));
    res.setHeader("Cache-Control", "s-maxage=3600");
    res.status(200).json({ elements });
  } catch (e) {
    res.status(502).json({ error: String((e && (e.errors?.[0]?.message || e.message)) || e).slice(0, 120) });
  }
};
