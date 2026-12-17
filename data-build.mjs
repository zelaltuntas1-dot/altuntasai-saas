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

const DATA = process.env.DATA_DIR || "data";
const INDEX_HTML = process.env.INDEX_HTML || "index.html";
const BUDGET_MS = Number(process.env.BUDGET_MIN || 300) * 60 * 1000;
const WORKERS = Number(process.env.WORKERS || 80);
const REFRESH_MS = Number(process.env.REFRESH_DAYS || 120) * 86400000;
const ERR_RETRY_MS = Number(process.env.ERR_RETRY_DAYS || 14) * 86400000;
const ONLY = (process.env.ONLY || "").split(",").map(x => x.trim()).filter(Boolean);
const PT_CATS = ["zc-gida", "cm-tarim-hayvancilik"];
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

// --- sayfa çekme + site tanıtım metni
const UA = "Mozilla/5.0 (compatible; AltuntasAI-DataBot/1.0; +https://altuntasai-saas.vercel.app)";
function decodeEntities(s) {
  return String(s || "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch (_) { return " "; } })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (_) { return " "; } })
    .replace(/&([a-z]{2,8});/gi, (m, n) => ({ auml: "ä", ouml: "ö", uuml: "ü", szlig: "ß", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ntilde: "ñ", iacute: "í", oacute: "ó", aacute: "á", uacute: "ú" }[n] || m));
}
const toPlain = h => decodeEntities(String(h || "").replace(/<(script|style|svg|noscript|template)[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
function introText(html) {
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
  return [decodeEntities(title), decodeEntities(metas.join(" ")), heads, links, decodeEntities(alts), body].join(" ");
}
const PRODUCT_LINK_RX = /(produkt|product|sortiment|angebot|leistung|katalog|catalog|ürün|urun|produit|prodott|producto|assortiment|ürünler|urunler|nasze-produkty|oferta|shop|speziali|kase|käse|cheese|peynir)/i;
async function fetchText(url, timeoutMs = 9000) {
  const target = process.env.FETCH_BASE ? `${process.env.FETCH_BASE}/?u=${encodeURIComponent(url)}` : url;
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(target, { signal: ac.signal, redirect: "follow", headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "de,en;q=0.8,tr;q=0.7,fr;q=0.6" } });
    if (!r.ok) return null;
    const ct = String(r.headers.get("content-type") || "");
    if (ct && !/html|text|xml/i.test(ct)) return null;
    const buf = Buffer.from(await r.arrayBuffer()).subarray(0, 700000);
    let txt = buf.toString("utf8");
    const cs = /charset=["']?([a-z0-9_-]+)/i.exec(ct) || /<meta[^>]+charset=["']?([a-z0-9_-]+)/i.exec(txt.slice(0, 3000));
    if (cs && /^(iso-8859-\d+|windows-125\d|latin1)$/i.test(cs[1])) { try { txt = new TextDecoder(cs[1]).decode(buf); } catch (_) {} }
    return { html: txt, url: r.url || url };
  } catch (_) { return null; } finally { clearTimeout(to); }
}
async function inspectSite(domain, lex) {
  let page = await fetchText("https://" + domain + "/");
  if (!page) page = await fetchText("http://" + domain + "/", 7000);
  if (!page) return { err: true, tags: [] };
  let text = introText(page.html);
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
    for (const u of subs) { const sp = await fetchText(u, 8000); if (sp) text += " " + introText(sp.html); }
  } catch (_) {}
  return { err: false, tags: tagsFor(text, lex) };
}

function rootDomain(site) {
  let w = String(site || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(w)) return "";
  return w;
}

function* ptShardFiles() {
  // Türkiye: data/<il>/<kat>.json  |  Dünya: data/world/<ülke>/<şehir>/<kat>.json
  for (const d of fs.readdirSync(DATA)) {
    const dir = path.join(DATA, d);
    if (!safeName(d) || !fs.statSync(dir).isDirectory() || d === "world" || d === "official" || d === "pt") continue;
    if (ONLY.length && !ONLY.includes(d)) continue;
    for (const cat of PT_CATS) { const f = path.join(dir, cat + ".json"); if (fs.existsSync(f)) yield { rel: d + "/" + cat, file: f }; }
  }
  const wb = path.join(DATA, "world");
  if (fs.existsSync(wb)) for (const cs of fs.readdirSync(wb)) {
    const cdir = path.join(wb, cs);
    if (!safeName(cs) || !fs.statSync(cdir).isDirectory()) continue;
    if (ONLY.length && !ONLY.includes("world/" + cs) && !ONLY.includes("world")) continue;
    for (const ct of fs.readdirSync(cdir)) {
      const sd = path.join(cdir, ct);
      if (!safeName(ct) || !fs.statSync(sd).isDirectory() || !fs.existsSync(path.join(sd, "_split.json"))) continue;
      for (const cat of PT_CATS) { const f = path.join(sd, cat + ".json"); if (fs.existsSync(f)) yield { rel: `world/${cs}/${ct}/${cat}`, file: f }; }
    }
  }
}

async function enrich() {
  const lex = loadLexicon();
  log(`sözlük: ${lex.length} ürün etiketi, ${lex.reduce((a, e) => a + e.words.length, 0)} sözcük`);
  // iş listesi
  const work = []; const sidecars = {};
  const now = Date.now();
  for (const { rel, file } of ptShardFiles()) {
    const j = readJson(file); const leads = Array.isArray(j && j.leads) ? j.leads : [];
    const sp = path.join(DATA, "pt", rel + ".json");
    const sc = readJson(sp) || { v: 1, t: {}, a: {}, e: {} };
    sc.t = sc.t || {}; sc.a = sc.a || {}; sc.e = sc.e || {};
    sidecars[rel] = { sc, path: sp, dirty: false };
    const ids = new Set();
    for (const l of leads) {
      if (!l || !l.id) continue; ids.add(l.id);
      const dom = rootDomain(l.website); if (!dom) continue;
      const at = sc.a[l.id] ? Date.parse(sc.a[l.id]) : 0;
      const limit = sc.e[l.id] ? ERR_RETRY_MS : REFRESH_MS;
      if (at && now - at < limit) continue;
      work.push({ rel, id: l.id, dom });
    }
    for (const id of Object.keys(sc.t)) if (!ids.has(id)) { delete sc.t[id]; delete sc.a[id]; delete sc.e[id]; sidecars[rel].dirty = true; }   // firma artık yok
  }
  // aynı alan adı bir kez açılsın
  const byDom = new Map();
  for (const w of work) { if (!byDom.has(w.dom)) byDom.set(w.dom, []); byDom.get(w.dom).push(w); }
  const doms = Array.from(byDom.keys());
  // karıştır: tek bir ülke/ile takılmasın
  for (let i = doms.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [doms[i], doms[k]] = [doms[k], doms[i]]; }
  log(`site incelenecek: ${doms.length} alan adı (${work.length} kayıt)`);
  let done = 0, ok = 0, errs = 0, withTags = 0, idx = 0, lastSave = Date.now();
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
    lastSave = Date.now();
    if (n) log(`kaydedildi: ${n} yan dosya • ${done}/${doms.length} site (${ok} açıldı, ${errs} açılamadı, ${withTags} ürün etiketi buldu)`);
  };
  let stop = false;
  const worker = async () => {
    while (!stop) {
      const i = idx++; if (i >= doms.length) return;
      if (Date.now() - T_START > BUDGET_MS) { stop = true; return; }
      const dom = doms[i];
      let r; try { r = await inspectSite(dom, lex); } catch (_) { r = { err: true, tags: [] }; }
      done++; if (r.err) errs++; else ok++; if (r.tags.length) withTags++;
      for (const w of byDom.get(dom)) {
        const o = sidecars[w.rel]; o.sc.t[w.id] = r.tags; o.sc.a[w.id] = today(); if (r.err) o.sc.e[w.id] = 1; else delete o.sc.e[w.id]; o.dirty = true;
      }
      if (Date.now() - lastSave > 120000) save();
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
