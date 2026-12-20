// Vercel Serverless Function  →  /api/ai
// Yapay zekâ sağlayıcılarına (Cloudflare Workers AI, Mistral, Groq, OpenRouter) isteği SUNUCU tarafında iletir.
// Neden: Cloudflare ve Mistral tarayıcıdan doğrudan çağrılamaz (CORS). Üçüncü taraf proxy yerine kendi sunucunuz kullanılır.
// Anahtarlar bu dosyada SAKLANMAZ ve kaydedilmez; tarayıcı her istekte kendi anahtarını başlıkla gönderir.
const TARGETS = {
  mistral: "https://api.mistral.ai/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions"
};

module.exports = async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const src = req.headers.origin || req.headers.referer || "";
    if (src) {
      let h = "";
      try { h = new URL(src).host; } catch (_) {}
      if (h && h !== req.headers.host) { res.status(403).json({ error: "forbidden" }); return; }
    }
    if (req.method !== "POST") { res.status(405).json({ error: "POST gerekli" }); return; }

    const prov = String(req.headers["x-ai-provider"] || "").toLowerCase();
    const key = String(req.headers["x-ai-key"] || "").trim();
    if (!key || key.length > 600 || /[\r\n\s]/.test(key)) { res.status(400).json({ error: "anahtar yok/geçersiz" }); return; }

    let url = "";
    const headers = { "Content-Type": "application/json", "Authorization": "Bearer " + key };
    if (prov === "cloudflare") {
      const acc = String(req.headers["x-cf-account"] || "").trim();
      const model = String(req.headers["x-cf-model"] || "").trim();
      if (!/^[a-f0-9]{32}$/i.test(acc)) { res.status(400).json({ error: "hesap kimliği geçersiz" }); return; }
      if (!/^@cf\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(model)) { res.status(400).json({ error: "model adı geçersiz" }); return; }
      url = `https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/${model}`;
    } else if (TARGETS[prov]) {
      url = TARGETS[prov];
      if (prov === "openrouter") headers["X-Title"] = "AltuntasAI Growth OS";
    } else {
      res.status(400).json({ error: "bilinmeyen sağlayıcı" }); return;
    }

    let body = req.body;
    if (Buffer.isBuffer(body)) body = body.toString("utf8");
    if (body && typeof body === "object") body = JSON.stringify(body);
    if (typeof body !== "string" || !body || body.length > 400000) { res.status(400).json({ error: "gövde geçersiz" }); return; }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 55000);
    let r, text;
    try {
      r = await fetch(url, { method: "POST", headers, body, signal: ctl.signal });
      text = await r.text();
    } finally { clearTimeout(timer); }

    res.setHeader("x-ai-relay", "1");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.status(r.status).send(text);
  } catch (e) {
    res.setHeader("x-ai-relay", "1");
    res.status(502).json({ error: String((e && e.message) || e).slice(0, 160) });
  }
};
