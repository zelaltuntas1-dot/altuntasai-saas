// =====================================================================================================
// AltuntasAI Growth OS — VERİ HAZIRLAMA (arama anında iş yapılmasın diye her şey ÖNCEDEN hazırlanır)
//
//  node data-build.mjs split    → data/world/<ülke>/<şehir>.json dosyalarını kategoriye böler:
//                                  data/world/<ülke>/<şehir>/<kategori>.json  (+ _c2-<kategori>.json, _split.json)
//                                  Uygulama 4-5 MB'lık şehir dosyası yerine yalnızca gereken küçük dosyayı indirir.
//  node data-build.mjs enrich   → gıda/tarım firmalarının SİTESİNİ bir kez açar, hangi ürünlerin geçtiğini bulur ve
//                                  data/pt/<yol>.json yan dosyasına yazar (firma kimliği → ürün etiketleri).
//                                  Uygulama aramada site AÇMAZ; bu etiketlere bakar (hızlı + doğru).
//  node data-build.mjs all      → split + enrich
//
// Ortam değişkenleri: DATA_DIR (data), INDEX_HTML (index.html), BUDGET_MIN (enrich süre sınırı, dk; 300), WORKERS (80),
//                     REFRESH_DAYS (120), ERR_RETRY_DAYS (14), ONLY (virgülle: istanbul,world/almanya), FETCH_BASE (yalnızca test)
// Çıkış kodu: 0 = bitti, 10 = yapılacak iş kaldı (workflow yeni tur başlatır)
// =====================================================================================================
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import https from "node:https";
import zlib from "node:zlib";
import { monitorEventLoopDelay } from "node:perf_hooks";

const DATA = process.env.DATA_DIR || "data";
const INDEX_HTML = process.env.INDEX_HTML || "index.html";
const BUDGET_MS = Number(process.env.BUDGET_MIN || 300) * 60 * 1000;
const TS = Number(process.env.TIME_SCALE || 1);   // yalnızca test: süreleri küçültür
process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || "128";   // çok sayıda eşzamanlı alan adı çözümü için (varsayılan 4: sıra bekleyen istekler zaman aşımına uğrar)
const W_START = Number(process.env.WORKERS_START || 40), W_MIN = 8, W_MAX = Math.min(Number(process.env.WORKERS_MAX || 120), 300);   // yml'deki WORKERS değişkeni bilerek yok sayılır
const WORKERS = W_MAX;   // eşzamanlı iş sayısı başarı oranına göre W_MIN..W_MAX arasında kendiliğinden ayarlanır
const REFRESH_MS = Number(process.env.REFRESH_DAYS || 120) * 86400000;
const ERR_RETRY_MS = Number(process.env.ERR_RETRY_DAYS || 3) * 86400000;
const ONLY = (process.env.ONLY || "").split(",").map(x => x.trim()).filter(Boolean);
const PT_FOOD = ["zc-gida", "cm-tarim-hayvancilik"];
const PT_ALL = process.env.PT_ALL !== "0";   // varsayılan: HER kategorideki firma etiketlenir (0: yalnız gıda/tarım)
const SC_VER = 2;                            // yan dosya sürümü: v1 (hatalı tarayıcı kimliği yüzünden hemen hemen hepsi "açılamadı") bir kez sıfırlanır
const foodRel = rel => { const c = rel.split("/").pop(); return PT_FOOD.includes(c) || c === "genel"; };
const PER_FIRM_HS = 12;                      // bir firmaya en çok bu kadar GTİP etiketi
function catsIn(dir) {
  if (!PT_ALL) return PT_FOOD;
  try { return fs.readdirSync(dir).filter(f => f.endsWith(".json") && !/^(meta\.json|state[.a-z0-9]*\.json|_)/.test(f)).map(f => f.slice(0, -5)).filter(safeName); } catch (_) { return []; }
}
const T_START = Date.now();
const today = () => new Date().toISOString().slice(0, 10);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------------------------------------------------------------- yardımcılar
const sha1 = buf => crypto.createHash("sha1").update(buf).digest("hex");
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (_) { return null; } }
function writeIfChanged(p, text) {
  try { if (fs.existsSync(p) && fs.readFileSync(p, "utf8") === text) return false; } catch (_) {}
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + ".tmp"; fs.writeFileSync(tmp, text); fs.renameSync(tmp, p);
  return true;
}
const safeName = s => /^[a-z0-9._-]+$/i.test(s);

// ================================================================ 1) BÖLME
function splitWorld() {
  const base = path.join(DATA, "world");
  if (!fs.existsSync(base)) { log("data/world yok — bölünecek bir şey yok"); return { cities: 0, written: 0 }; }
  let cities = 0, written = 0, skipped = 0;
  for (const cs of fs.readdirSync(base)) {
    if (!safeName(cs)) continue;
    const cdir = path.join(base, cs);
    if (!fs.statSync(cdir).isDirectory()) continue;
    if (ONLY.length && !ONLY.includes("world/" + cs) && !ONLY.includes("world")) continue;
    for (const f of fs.readdirSync(cdir)) {
      if (!f.endsWith(".json") || f === "meta.json" || f.startsWith("_")) continue;
      const ct = f.slice(0, -5);
      if (!safeName(ct)) continue;
      const srcPath = path.join(cdir, f);
      const raw = fs.readFileSync(srcPath);
      const h = sha1(raw);
      const outDir = path.join(cdir, ct);
      const markerPath = path.join(outDir, "_split.json");
      const old = readJson(markerPath);
      if (old && old.srcHash === h) { skipped++; continue; }
      let j; try { j = JSON.parse(raw.toString("utf8")); } catch (_) { log("okunamadı:", srcPath); continue; }
      const leads = Array.isArray(j && j.leads) ? j.leads : [];
      const byCat = {}, c2 = {};
      for (const l of leads) {
        if (!l || !l.id) continue;
        const cat = l.cat || "genel";
        (byCat[cat] = byCat[cat] || []).push(l);
        if (Array.isArray(l.c2) && cat !== "genel") for (const x of l.c2) if (x && x !== cat && safeName(x)) (c2[x] = c2[x] || []).push(l);
      }
      const cats = {}, keep = new Set(["_split.json"]);
      for (const [cat, list] of Object.entries(byCat)) {
        if (!safeName(cat)) continue;
        cats[cat] = list.length; keep.add(cat + ".json");
        if (writeIfChanged(path.join(outDir, cat + ".json"), JSON.stringify({ leads: list }))) written++;
      }
      for (const [cat, list] of Object.entries(c2)) {
        cats["_c2-" + cat] = list.length; keep.add("_c2-" + cat + ".json");
        if (writeIfChanged(path.join(outDir, "_c2-" + cat + ".json"), JSON.stringify({ leads: list }))) written++;
      }
      // eski (artık olmayan) kategori dosyalarını sil
      if (fs.existsSync(outDir)) for (const x of fs.readdirSync(outDir)) if (x.endsWith(".json") && !keep.has(x)) { try { fs.unlinkSync(path.join(outDir, x)); } catch (_) {} }
      writeIfChanged(markerPath, JSON.stringify({ v: 1, at: today(), srcHash: h, total: leads.length, cats }));
      cities++;
    }
  }
  log(`bölme: ${cities} şehir yeniden bölündü, ${skipped} şehir değişmemişti, ${written} dosya yazıldı`);
  return { cities, written };
}

// ================================================================ 2) ÜRÜN ETİKETLERİ
// Sözlük: index.html içindeki GTIP_LOCAL_RAW (tek kaynak; uygulama ile aynı sözcükler)
function loadLexicon() {
  const html = fs.readFileSync(INDEX_HTML, "utf8");
  const m = /const GTIP_LOCAL_LANGS = (\[[^\]]*\]);/.exec(html);
  const i = html.indexOf("const GTIP_LOCAL_RAW = [");
  if (!m || i < 0) throw new Error("sözlük index.html içinde bulunamadı");
  const j = html.indexOf("\n    ];", i);
  const langs = JSON.parse(m[1]);
  const rawLines = new Function("return " + html.slice(i + "const GTIP_LOCAL_RAW = ".length, j + 6))();
  const entries = [];   // { tag: "cheese", words: [{w, strict}] }
  for (const line of rawLines) {
    const p = line.split("|"); const tag = p[0].trim(); const words = new Map();
    const add = (w, strict) => { const n = normalizeForMatch(w); if (n.length >= (strict ? 3 : 4) && !words.has(n)) words.set(n, strict); };
    // İngilizce anahtarlar yalnızca BÜTÜN SÖZCÜK olarak aranır (çoğul "s" serbest): "olive" ≠ "Oliver", "nut" ≠ "nutrition"; "turkey" (ülke) ve "date" (tarih) sözcükleri etiketlenmez
    p[0].split(",").forEach(k => { const t = k.trim(); if (t.length >= 3 && t !== "turkey" && t !== "date") words.set("\u0001" + normalizeForMatch(t), false); });
    langs.forEach((lg, k) => (p[k + 1] || "").split(",").forEach(w => { if (w.trim()) add(w, lg === "tr"); }));
    entries.push({ tag, words: Array.from(words.entries()).map(([w, strict]) => ({ w, strict })) });
  }
  return entries;
}
// --- index.html ile AYNI normalleştirme/eşleştirme
function normalizeForMatch(s) {
  return String(s == null ? "" : s).toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/ł/g, "l")
    .replace(/đ/g, "d").replace(/æ/g, "ae").replace(/œ/g, "oe")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
const KW_COMPOUND_END = new Set(["kase", "kaese", "milch", "fleisch", "wurst", "brot", "honig", "obst", "gemuse", "kaas", "melk", "vlees", "worst"]);
function kwHitStem(hay, stem) {
  const needle = " " + stem; let i = hay.indexOf(needle);
  while (i >= 0) {
    const start = i + needle.length; let j = start;
    while (j < hay.length && hay.charCodeAt(j) !== 32) j++;
    const extra = hay.slice(start, j);
    if (j - start <= 5 && !/^l[iu]/.test(extra)) return true;
    i = hay.indexOf(needle, i + 1);
  }
  return false;
}
function kwHit(hay, k, strict) {
  if (!strict) return hay.includes(" " + k) || (KW_COMPOUND_END.has(k) && hay.includes(k + " "));
  const L = k.length;
  if (L >= 7 && /[aeiou]$/.test(k) && kwHitStem(hay, k.slice(0, -1))) return true;
  const maxExtra = L >= 7 ? 5 : L >= 5 ? 4 : 3;
  const needle = " " + k; let i = hay.indexOf(needle);
  while (i >= 0) {
    const start = i + needle.length; let j = start;
    while (j < hay.length && hay.charCodeAt(j) !== 32) j++;
    if (j - start <= maxExtra) return true;
    i = hay.indexOf(needle, i + 1);
  }
  return false;
}
function tagsFor(text, lex) {
  const hay = " " + normalizeForMatch(text) + " ";
  const out = [];
  for (const e of lex) {
    let hit = false;
    for (const { w, strict } of e.words) {
      if (w.charCodeAt(0) === 1) { const k = w.slice(1); if (hay.includes(" " + k + " ") || hay.includes(" " + k + "s ")) { hit = true; break; } continue; }   // kısa İngilizce anahtarlar: yalnızca bütün sözcük
      if (kwHit(hay, w, strict)) { hit = true; break; }
    }
    if (hit) out.push(e.tag);
  }
  return out;
}


// --- GTİP (HS) etiketleri: index.html içindeki GTIP_RAW (kod|türkçe sözcükler|ingilizce sözcükler|kategoriler) → "hs6109" gibi etiketler
function loadHsLexicon() {
  const html = fs.readFileSync(INDEX_HTML, "utf8");
  const mark = 'const GTIP_RAW = "';
  const i = html.indexOf(mark);
  if (i < 0) { log("uyarı: GTIP_RAW index.html içinde bulunamadı — GTİP etiketleri atlandı"); return []; }
  const a = i + mark.length; let j = a;
  while (j < html.length) { if (html[j] === "\\") { j += 2; continue; } if (html[j] === '"') break; j++; }
  const lines = JSON.parse('"' + html.slice(a, j) + '"').split("\n");
  const wm = /const GTIP_WEAK_WORDS = new Set\((\[[^\]]*\])\)/.exec(html);
  const weak = new Set(wm ? JSON.parse(wm[1]) : []);
  const GENERIC_EN = new Set(["parts", "other", "others", "articles", "products", "goods", "machinery", "machines", "equipment", "materials", "items", "accessories", "apparatus", "appliances", "preparations", "sets", "units", "turkey", "date"]);
  const out = [];
  for (const line of lines) {
    const p = line.split("|"); const code = String(p[0] || "").replace(/\./g, "").trim();
    if (!/^\d{4}(\d{2})?$/.test(code)) continue;     // 2 haneli fasıl satırları çok genel: etiketlenmez
    const words = new Map();
    String(p[1] || "").split(",").forEach(w => { const n = normalizeForMatch(w); if (n.length < 4) return; const toks = n.split(" "); if (toks.every(t => weak.has(t))) return; words.set(n, true); });
    String(p[2] || "").split(",").forEach(w => { const n = normalizeForMatch(w); if (n.length < 3 || GENERIC_EN.has(n)) return; words.set("\u0001" + n, false); });
    if (words.size) out.push({ tag: "hs" + code, words: Array.from(words.entries()).map(([w, strict]) => ({ w, strict })) });
  }
  return out;
}
function tagsForHs(text, lexHs, max) {
  if (!lexHs || !lexHs.length) return [];
  const hay = " " + normalizeForMatch(text) + " ";
  const found = [];
  for (const e of lexHs) {
    let n = 0;
    for (const { w, strict } of e.words) {
      if (w.charCodeAt(0) === 1) { const k = w.slice(1); if (hay.includes(" " + k + " ") || hay.includes(" " + k + "s ")) n++; continue; }
      if (kwHit(hay, w, strict)) n++;
    }
    if (n) found.push({ tag: e.tag, n });
  }
  found.sort((x, y) => y.n - x.n || y.tag.length - x.tag.length || (x.tag < y.tag ? -1 : 1));
  return found.slice(0, max).map(x => x.tag);
}

// --- sayfa çekme + site tanıtım metni
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
function decodeEntities(s) {
  return String(s || "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch (_) { return " "; } })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (_) { return " "; } })
    .replace(/&([a-z]{2,8});/gi, (m, n) => ({ auml: "ä", ouml: "ö", uuml: "ü", szlig: "ß", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ntilde: "ñ", iacute: "í", oacute: "ó", aacute: "á", uacute: "ú" }[n] || m));
}
const toPlain = h => decodeEntities(String(h || "").replace(/<(script|style|svg|noscript|template)[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
function introText(html, strong) {
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || "";
  const metas = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (/(name|property)=["'](description|og:description|og:title|keywords|twitter:description)["']/i.test(tag)) { const c = /content=["']([^"']*)["']/i.exec(tag); if (c) metas.push(c[1]); }
  }
  const heads = (html.match(/<h[1-4][^>]*>[\s\S]*?<\/h[1-4]>/gi) || []).slice(0, 40).map(toPlain).join(" ");
  const links = (html.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || []).slice(0, 300).map(toPlain).filter(t => t && t.split(/\s+/).length <= 6).join(" | ");
  const alts = (html.match(/\balt=["'][^"']{3,80}["']/gi) || []).slice(0, 40).join(" ");
  const body = toPlain((/<body[\s\S]*$/i.exec(html) || [html])[0]).slice(0, 1800);
  const parts = [decodeEntities(title), decodeEntities(metas.join(" ")), heads, links, decodeEntities(alts), body];
  return (strong ? parts.slice(0, 5) : parts).join(" ");
}
const PRODUCT_LINK_RX = /(produkt|product|sortiment|angebot|leistung|katalog|catalog|ürün|urun|produit|prodott|producto|assortiment|ürünler|urunler|nasze-produkty|oferta|shop|speziali|kase|käse|cheese|peynir)/i;
const failStat = {};      // açılamama nedeni → sayı
const failSamples = [];   // örnek alan adları (tanı için)
const noteFail = (dom, why) => {
  failStat[why] = (failStat[why] || 0) + 1;
  if (failSamples.length < 40) failSamples.push({ d: dom, w: why }); else if (Math.random() < 0.02) failSamples[Math.floor(Math.random() * 40)] = { d: dom, w: why };
};
const ACCEPT_LANG = "en-US,en;q=0.9,tr;q=0.8,de;q=0.7,fr;q=0.6";
async function getPage(url, timeoutMs) {
  const target = process.env.FETCH_BASE ? `${process.env.FETCH_BASE}/?u=${encodeURIComponent(url)}` : url;
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(target, { signal: ac.signal, redirect: "follow", headers: { "user-agent": UA, "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": ACCEPT_LANG } });
    if (!r.ok) { try { await r.body.cancel(); } catch (_) {} return { why: "http" + r.status }; }
    const ct = String(r.headers.get("content-type") || "");
    if (ct && !/html|text|xml/i.test(ct)) { try { await r.body.cancel(); } catch (_) {} return { why: "tür:" + ct.split(";")[0].slice(0, 24) }; }
    const chunks = []; let total = 0;
    if (r.body) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(Buffer.from(value)); total += value.length; if (total > 700000) { try { await rd.cancel(); } catch (_) {} break; } } }
    const buf = Buffer.concat(chunks);
    let txt = buf.toString("utf8");
    const cs = /charset=["']?([a-z0-9_-]+)/i.exec(ct) || /<meta[^>]+charset=["']?([a-z0-9_-]+)/i.exec(txt.slice(0, 3000));
    if (cs && /^(iso-8859-\d+|windows-125\d|latin1)$/i.test(cs[1])) { try { txt = new TextDecoder(cs[1]).decode(buf); } catch (_) {} }
    if (!txt.trim()) return { why: "boş" };
    return { html: txt, url: r.url || url };
  } catch (e) {
    if (e && (e.name === "AbortError" || e.name === "TimeoutError")) return { why: "zaman" };
    const c = e && e.cause && (e.cause.code || e.cause.message);
    return { why: String(c || e.code || e.name || "hata").slice(0, 40) };
  } finally { clearTimeout(to); }
}

// Sertifikası eksik/süresi dolmuş siteler: tarayıcı bunları açar, Node (fetch) açmaz. YALNIZ bu durumda, yalnız herkese açık sayfayı
// okumak için doğrulamasız bağlantı kurulur (çerez/şifre gönderilmez). Normal yol (fetch) değişmedi.
const isCertErr = w => /CERT|SELF_SIGNED|VERIFY_LEAF|ISSUER|ALTNAME/i.test(String(w || ""));
function httpsOnce(url, timeoutMs) {
  return new Promise(resolve => {
    let u; try { u = new URL(url); } catch (_) { return resolve({ why: "url" }); }
    let fin = false, req = null;
    const done = v => { if (!fin) { fin = true; clearTimeout(to); resolve(v); } };
    const to = setTimeout(() => { try { req && req.destroy(); } catch (_) {} done({ why: "zaman" }); }, timeoutMs);
    try {
      req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: "GET", rejectUnauthorized: false, servername: u.hostname,
        headers: { "user-agent": UA, "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": ACCEPT_LANG, "accept-encoding": "gzip, deflate" } }, res => {
        const st = res.statusCode || 0;
        if (st >= 300 && st < 400 && res.headers.location) { res.resume(); return done({ status: st, location: res.headers.location }); }
        const ct = String(res.headers["content-type"] || "");
        if (st >= 400) { res.resume(); return done({ why: "http" + st }); }
        if (ct && !/html|text|xml/i.test(ct)) { res.resume(); return done({ why: "tür:" + ct.split(";")[0].slice(0, 24) }); }
        const chunks = []; let total = 0;
        res.on("data", c => { chunks.push(c); total += c.length; if (total > 450000) { try { res.destroy(); } catch (_) {} finish(); } });
        let fd = false;
        const finish = () => {
          if (fd) return; fd = true;
          let buf = Buffer.concat(chunks); const enc = String(res.headers["content-encoding"] || "").toLowerCase();
          try {
            if (enc.includes("gzip")) buf = zlib.gunzipSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
            else if (enc.includes("deflate")) buf = zlib.inflateSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
          } catch (_) { return done({ why: "açma-hatası" }); }
          done({ status: st, buf, ct });
        };
        res.on("end", finish); res.on("error", () => done({ why: "okuma-hatası" })); res.on("close", finish);
      });
      req.on("error", e => done({ why: String((e && (e.code || e.message)) || "hata").slice(0, 40) }));
      req.end();
    } catch (e) { done({ why: "hata" }); }
  });
}
async function getPageInsecure(url, timeoutMs) {
  let cur = url;
  for (let hop = 0; hop < 5; hop++) {
    const r = await httpsOnce(cur, timeoutMs);
    if (r.why) return r;
    if (r.location) { let nx; try { nx = new URL(r.location, cur).href; } catch (_) { return { why: "yönlendirme" }; } if (!/^https:/i.test(nx)) return await getPage(nx, timeoutMs); cur = nx; continue; }
    let txt = r.buf.toString("utf8");
    const cs = /charset=["']?([a-z0-9_-]+)/i.exec(r.ct || "") || /<meta[^>]+charset=["']?([a-z0-9_-]+)/i.exec(txt.slice(0, 3000));
    if (cs && /^(iso-8859-\d+|windows-125\d|latin1)$/i.test(cs[1])) { try { txt = new TextDecoder(cs[1]).decode(r.buf); } catch (_) {} }
    if (!txt.trim()) return { why: "boş" };
    return { html: txt, url: cur };
  }
  return { why: "yönlendirme" };
}
async function inspectSite(domain, lex, lexHs) {
  const tries = [["https://" + domain + "/", 12000 * TS], ["http://" + domain + "/", 8000 * TS]];
  if (!/^www\./.test(domain)) tries.push(["https://www." + domain + "/", 9000 * TS]);
  let page = null, why = "";
  for (let k = 0; k < tries.length; k++) {
    let r = await getPage(tries[k][0], tries[k][1]);
    if (!r.html && isCertErr(r.why) && /^https:/.test(tries[k][0])) { const r2 = await getPageInsecure(tries[k][0], tries[k][1]); if (r2.html) r = r2; else r.why = r2.why || r.why; }
    if (r.html) { page = r; break; }
    why = r.why || why;
    if (k === 0 && (r.why === "ENOTFOUND" || r.why === "zaman")) k++;   // alan adı yok / sunucu yanıt vermiyor: http aynı sunucuya gider, boşuna bekleme; www'yi dene
  }
  if (!page) { noteFail(domain, why || "hata"); return { err: true, tags: [] }; }
  let text = introText(page.html), strongText = introText(page.html, true);
  // ürün/sortiment sayfaları (en çok 2): aynı siteden
  try {
    const base = new URL(page.url); const seen = new Set(); const subs = [];
    for (const m of page.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const label = toPlain(m[2]); if (!label || label.split(/\s+/).length > 4) continue;
      if (!PRODUCT_LINK_RX.test(label) && !PRODUCT_LINK_RX.test(m[1])) continue;
      let u; try { u = new URL(m[1], base); } catch (_) { continue; }
      if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
      if (/\.(pdf|jpe?g|png|gif|zip|docx?)$/i.test(u.pathname)) continue;
      const key = u.pathname; if (seen.has(key) || key === "/" || key === base.pathname) continue;
      seen.add(key); subs.push(u.href); if (subs.length >= 2) break;
    }
    const sps = await Promise.all(subs.map(u => getPage(u, 8000 * TS)));
    for (const sp of sps) if (sp.html) { text += " " + introText(sp.html); strongText += " " + introText(sp.html, true); }
  } catch (_) {}
  return { err: false, tags: tagsFor(text, lex).concat(tagsForHs(strongText, lexHs, PER_FIRM_HS)) };
}

function rootDomain(site) {
  let w = String(site || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(w)) return "";
  return w;
}

function* ptShardFiles() {
  // Türkiye: data/<il>/<kat>.json  |  Türkiye (açık harita): data/ov/<il>/<kat>.json  |  Dünya: data/world/<ülke>/<şehir>/<kat>.json
  for (const d of fs.readdirSync(DATA)) {
    const dir = path.join(DATA, d);
    if (!safeName(d) || !fs.statSync(dir).isDirectory() || d === "world" || d === "official" || d === "pt" || d === "ov") continue;
    if (ONLY.length && !ONLY.includes(d)) continue;
    for (const cat of catsIn(dir)) { const f = path.join(dir, cat + ".json"); if (fs.existsSync(f)) yield { rel: d + "/" + cat, file: f }; }
  }
  // Türkiye, açık harita verisinden (Overture) içe aktarılanlar: data/ov/<il>/<kat>.json
  const ob = path.join(DATA, "ov");
  if (fs.existsSync(ob)) for (const il of fs.readdirSync(ob)) {
    const dir = path.join(ob, il);
    if (!safeName(il) || !fs.statSync(dir).isDirectory()) continue;
    if (ONLY.length && !ONLY.includes("ov/" + il) && !ONLY.includes("ov")) continue;
    for (const cat of catsIn(dir)) { const f = path.join(dir, cat + ".json"); if (fs.existsSync(f)) yield { rel: `ov/${il}/${cat}`, file: f }; }
  }
  const wb = path.join(DATA, "world");
  if (fs.existsSync(wb)) for (const cs of fs.readdirSync(wb)) {
    const cdir = path.join(wb, cs);
    if (!safeName(cs) || !fs.statSync(cdir).isDirectory()) continue;
    if (ONLY.length && !ONLY.includes("world/" + cs) && !ONLY.includes("world")) continue;
    for (const ct of fs.readdirSync(cdir)) {
      const sd = path.join(cdir, ct);
      if (!safeName(ct) || !fs.statSync(sd).isDirectory() || !fs.existsSync(path.join(sd, "_split.json"))) continue;
      for (const cat of catsIn(sd)) { const f = path.join(sd, cat + ".json"); if (fs.existsSync(f)) yield { rel: `world/${cs}/${ct}/${cat}`, file: f }; }
    }
  }
}

async function enrich() {
  const lex = loadLexicon();
  const lexHs = loadHsLexicon();
  log(`GTİP sözlüğü: ${lexHs.length} pozisyon etiketi`);
  log(`sözlük: ${lex.length} ürün etiketi, ${lex.reduce((a, e) => a + e.words.length, 0)} sözcük`);
  // iş listesi
  const work = []; const sidecars = {};
  const now = Date.now();
  for (const { rel, file } of ptShardFiles()) {
    const j = readJson(file); const leads = Array.isArray(j && j.leads) ? j.leads : [];
    const sp = path.join(DATA, "pt", rel + ".json");
    const sc = readJson(sp) || { v: SC_VER, t: {}, a: {}, e: {} };
    sc.t = sc.t || {}; sc.a = sc.a || {}; sc.e = sc.e || {};
    sidecars[rel] = { sc, path: sp, dirty: false };
    if (sc.v !== SC_VER) { sc.t = {}; sc.a = {}; sc.e = {}; sc.v = SC_VER; sidecars[rel].dirty = true; }   // eski sürüm: baştan
    if ((sc.fx || 0) < 2) { const had = Object.keys(sc.e); for (const id of had) { delete sc.e[id]; delete sc.a[id]; } sc.fx = 2; if (had.length) sidecars[rel].dirty = true; }   // sertifika düzeltmesinden önce "açılamadı" diye işaretlenenler bir kez yeniden denensin
    const ids = new Set();
    for (const l of leads) {
      if (!l || !l.id) continue; ids.add(l.id);
      const dom = rootDomain(l.website); if (!dom) continue;
      const at = sc.a[l.id] ? Date.parse(sc.a[l.id]) : 0;
      const limit = sc.e[l.id] ? ERR_RETRY_MS : REFRESH_MS;
      if (at && now - at < limit) continue;
      work.push({ rel, id: l.id, dom });
    }
    for (const id of Object.keys(sc.a)) if (!ids.has(id)) { delete sc.t[id]; delete sc.a[id]; delete sc.e[id]; sidecars[rel].dirty = true; }   // firma artık yok
  }
  // aynı alan adı bir kez açılsın
  const byDom = new Map();
  for (const w of work) { if (!byDom.has(w.dom)) byDom.set(w.dom, []); byDom.get(w.dom).push(w); }
  const doms = Array.from(byDom.keys());
  // karıştır: tek bir ülke/ile takılmasın
  for (let i = doms.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [doms[i], doms[k]] = [doms[k], doms[i]]; }
  const trFirst = d => byDom.get(d).some(w => !w.rel.startsWith("world/")) ? 1 : 0;
  doms.sort((x, y) => trFirst(y) - trFirst(x));   // önce Türkiye, sonra dünya (her grup kendi içinde karışık)
  log(`site incelenecek: ${doms.length} alan adı (${work.length} kayıt)`);
  let done = 0, ok = 0, errs = 0, withTags = 0, idx = 0, lastSave = Date.now(), msSum = 0, tStart = Date.now();
  const save = () => {
    const man = (readJson(path.join(DATA, "pt", "_index.json")) || {}).p || {};
    let n = 0;
    for (const [rel, o] of Object.entries(sidecars)) {
      if (o.dirty) {
        o.sc.at = today();
        if (writeIfChanged(o.path, JSON.stringify(o.sc))) n++;
        o.dirty = false;
      }
      if (Object.keys(o.sc.t).length) man[rel] = Object.keys(o.sc.t).length; else delete man[rel];
    }
    writeIfChanged(path.join(DATA, "pt", "_index.json"), JSON.stringify({ v: 1, at: today(), p: man }));
    const reasons = Object.entries(failStat).sort((x, y) => y[1] - x[1]).slice(0, 25);
    writeIfChanged(path.join(DATA, "pt", "_diag.json"), JSON.stringify({ at: new Date().toISOString(), done, ok, errs, withTags, workers: W_MAX, allowed, maxAllowed: maxSeen, rate: Math.round(lastRate * 100) / 100, lagMs: Math.round(lastLag), avgOkSec: okN ? Math.round(okMs / okN / 100) / 10 : 0, avgFailSec: failN ? Math.round(failMs / failN / 100) / 10 : 0, timeline, avgSiteSec: done ? Math.round(msSum / done / 100) / 10 : 0, sitesPerMin: Math.round(done / Math.max(1, (Date.now() - tStart) / 60000)), total: doms.length, reasons: Object.fromEntries(reasons), samples: failSamples }));
    if (errs) log(`açılamama nedenleri: ${reasons.slice(0, 8).map(([k, v]) => k + ":" + v).join(" ")}`);
    lastSave = Date.now();
    if (n) log(`kaydedildi: ${n} yan dosya • ${done}/${doms.length} site (${ok} açıldı, ${errs} açılamadı, ${withTags} ürün etiketi buldu)`);
  };
  let stop = false;
  // Uyarlanabilir hız: başarı oranı iyiyse yavaş yavaş artar, çökerse (zaman aşımı yağarsa) hızla azalır.
  let ceil = W_MAX, allowed = W_START, active = 0, maxSeen = W_START, sinceAdapt = 0, lastRate = 1, lastLag = 0, okMs = 0, okN = 0, failMs = 0, failN = 0;
  const win = []; const timeline = [];
  const lagH = monitorEventLoopDelay({ resolution: 20 }); lagH.enable();
  const adapt = () => {
    const n = win.length; if (n < 40) return;
    const rate = win.reduce((a, b) => a + b, 0) / n; const lag = lagH.percentile(90) / 1e6; lagH.reset();
    lastRate = rate; lastLag = lag;
    if (rate >= 0.45 && lag < 300) allowed = Math.min(W_MAX, allowed + (allowed < ceil ? 6 : 1));   // tavana kadar hızlı, tavanda yavaş yokla
    else if (rate < 0.25 || lag > 1500) { ceil = Math.max(W_MIN * 2, Math.floor(allowed * 0.7)); allowed = Math.max(W_MIN, Math.floor(allowed * 0.6)); }   // çöküş: sınırı öğren
    if (allowed > maxSeen) maxSeen = allowed;
    timeline.push([Math.round((Date.now() - tStart) / 6000) / 10, done, ok, allowed, Math.round(rate * 100) / 100, Math.round(lag)]);
    if (timeline.length > 120) timeline.splice(1, 1);
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const worker = async () => {
    while (!stop) {
      if (idx >= doms.length) return;
      if (active >= allowed) { await sleep(150 * TS); continue; }
      if (Date.now() - T_START > BUDGET_MS) { stop = true; return; }
      const i = idx++; const dom = doms[i]; active++;
      const t0 = Date.now();
      let r; try { r = await inspectSite(dom, lex, lexHs); } catch (_) { noteFail(dom, "kod-hatası"); r = { err: true, tags: [] }; } finally { active--; }
      const dt = Date.now() - t0; msSum += dt; if (r.err) { failMs += dt; failN++; } else { okMs += dt; okN++; }
      done++; if (r.err) errs++; else ok++; if (r.tags.length) withTags++;
      win.push(r.err ? 0 : 1); if (win.length > 60) win.shift();
      if (++sinceAdapt >= 20) { sinceAdapt = 0; adapt(); }
      for (const w of byDom.get(dom)) {
        const o = sidecars[w.rel]; o.sc.a[w.id] = today(); if (r.err) { o.sc.e[w.id] = 1; delete o.sc.t[w.id]; } else { o.sc.t[w.id] = foodRel(w.rel) ? r.tags : r.tags.filter(x => x.startsWith("hs")); delete o.sc.e[w.id]; } o.dirty = true;
      }
      if (Date.now() - lastSave > 120000 * TS) save();
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, Math.max(1, doms.length)) }, worker));
  save();
  const left = Math.max(0, doms.length - done);
  log(`enrich bitti: ${done} site, ${ok} açıldı, ${errs} açılamadı, ${withTags} sitede ürün etiketi bulundu, kalan ${left}`);
  return left;
}

// ================================================================ ana
const cmd = process.argv[2] || "all";
(async () => {
  let left = 0;
  if (cmd === "split" || cmd === "all") splitWorld();
  if (cmd === "enrich" || cmd === "all") left = await enrich();
  process.exit(left > 0 ? 10 : 0);
})().catch(e => { console.error("HATA:", e && e.stack || e); process.exit(1); });
