// Vercel Serverless Function  →  /api/ulke
//   ?src=uk&code=080550&flow=imports   İngiltere (HMRC UK Trade Info): o ürün kodunda ithalat/ihracat yapan firmalar
//   ?src=fr&naf=46.31Z&dep=94&page=1   Fransa resmî şirket kaydı (Recherche d'Entreprises / Sirene): faaliyet koduna göre firmalar
//   ?src=no&nace=46.31&kom=0301&page=1 Norveç resmî şirket kaydı (Brønnøysund Enhetsregisteret): faaliyet koduna göre firmalar
//   ?mode=ping
// Yalnızca üç RESMÎ kamu API'sine gider; anahtar/hesap gerekmez. Başka adrese istek atmaz.
// Veri lisansları: HMRC = Open Government Licence v3.0 • Sirene = Licence Ouverte 2.0 • Brreg = NLOD 2.0 (kaynak göstermek gerekir).
const VERSION = "16.21";
const UA = "AltuntasAI-GrowthOS/1.0 (B2B lead research)";
const HOSTS = new Set(["api.uktradeinfo.com", "recherche-entreprises.api.gouv.fr", "data.brreg.no"]);
const UK_TOP = 3000;      // bir sorguda en fazla bu kadar kayıt okunur (API sınırı 40.000, dakikada 60 istek)
const MAX_ROWS = 500;     // istemciye en fazla bu kadar firma döner
const cfg = { wait: 1500, budget: 20000 }; // HMRC reddederse bekleme (ms) ve bir çağrının toplam süre bütçesi (ms)
const UK_LAST = new Map(); // son başarılı İngiltere sonuçları (sunucu sıcak kaldıkça yaşar)
const UK_LAST_MAX = 40, UK_LAST_TTL = 24 * 3600 * 1000;
const NO_SIZE = 50;       // Norveç: sayfa başına kayıt
const NO_MAX_PAGES = 200; // Norveç API'si bir sorguda en fazla 10.000 kayıt verir (50 x 200)
// Norveç: yalnızca şirket türleri (şahıs işletmeleri "ENK" kişi adı taşıdığı için alınmaz)
const NO_FORMS = "AS,ASA,NUF,ANS,DA,SA,KS";

async function getJson(url, ms) {
  const u = new URL(url);
  if (!HOSTS.has(u.hostname)) throw new Error("host not allowed");
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(u.toString(), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: c.signal });
    const txt = await r.text();
    let json = null;
    try { json = JSON.parse(txt); } catch (_) {}
    return { ok: r.ok, status: r.status, json, text: txt.slice(0, 300) };
  } finally { clearTimeout(t); }
}

const monthId = d => d.getUTCFullYear() * 100 + (d.getUTCMonth() + 1);
function ukWindow() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 13, 1));
  return [monthId(from), monthId(now)];
}

function pickStr(o, re) {
  for (const k of Object.keys(o || {})) {
    if (re.test(k) && typeof o[k] === "string" && o[k].trim()) return o[k].trim();
  }
  return "";
}

// HMRC kayıtlarından firmaları tekilleştirir (isim + posta kodu), kaç ayda işlem yaptığını sayar.
function aggregateUk(records) {
  const map = new Map();
  for (const rec of records) {
    const tr = rec && (rec.Trader || rec.trader);
    if (!tr || typeof tr !== "object") continue;
    const name = pickStr(tr, /^(trader)?name$/i) || pickStr(tr, /name/i);
    if (!name) continue;
    const post = pickStr(tr, /post/i);
    const addr = Object.keys(tr)
      .filter(k => /^(trader)?address|town|city|county/i.test(k) && typeof tr[k] === "string" && tr[k].trim())
      .map(k => tr[k].trim()).join(", ");
    const id = tr.TraderId != null ? "id" + tr.TraderId : name.toLowerCase() + "|" + post.toLowerCase();
    let row = map.get(id);
    if (!row) { row = { name, postcode: post, address: addr, _m: new Set(), _c: new Set() }; map.set(id, row); }
    if (rec.MonthId != null) row._m.add(rec.MonthId);
    if (rec.CommodityId != null) row._c.add(String(rec.CommodityId));
  }
  const rows = [...map.values()].map(r => ({
    name: r.name, postcode: r.postcode, address: r.address,
    months: r._m.size, codes: [...r._c].slice(0, 4)
  }));
  rows.sort((a, b) => b.months - a.months || a.name.localeCompare(b.name));
  return rows;
}

function ukWindowLight() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  return [monthId(from), monthId(now)];
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isLimit = s => s === 403 || s === 429;

async function ukTraders(code, flow) {
  const fields = { 2: "Hs2Code", 4: "Hs4Code", 6: "Hs6Code", 8: "Cn8Code" };
  const field = fields[code.length];
  const [from, to] = ukWindow();
  const [lFrom] = ukWindowLight();
  const nav = flow === "exports" ? "Exports" : "Imports";
  const ent = flow === "exports" ? "Export" : "Import";
  const base = "https://api.uktradeinfo.com";
  const urlA = (f, top) => `${base}/Commodity?$filter=${field} eq '${code}'&$expand=${nav}($filter=MonthId ge ${f} and MonthId le ${to}; $top=${top}; $expand=Trader)`;
  const urlB = (f, top) => `${base}/${ent}?$filter=Commodity/${field} eq '${code}' and MonthId ge ${f} and MonthId le ${to}&$expand=Trader&$top=${top}`;
  // Sırayla: A (13 ay) -> A hafif (son 6 ay, daha az kayıt) -> B. Reddedilirse (403/429) bir sonrakinden önce bekler.
  const plan = [
    { via: "A", label: "A", url: urlA(from, UK_TOP), top: UK_TOP, win: [from, to], cap: 8000 },
    { via: "A", label: "A-hafif", url: urlA(lFrom, 1500), top: 1500, win: [lFrom, to], cap: 6000 },
    { via: "B", label: "B", url: urlB(lFrom, 1500), top: 1500, win: [lFrom, to], cap: 6000 }
  ];
  const t0 = Date.now();
  const errs = [];
  let limited = false, lastLimit = false, shapeErr = false;
  for (const a of plan) {
    if (a.label === "A-hafif" && shapeErr) continue; // A sorgu biçimi yüzünden 400/404 verdiyse hafif A'nın anlamı yok, B'ye geç
    if (lastLimit) {
      const left = cfg.budget - (Date.now() - t0);
      if (left > cfg.wait + 2500) await sleep(cfg.wait);
    }
    const ms = Math.min(a.cap, cfg.budget - (Date.now() - t0) - 300);
    if (ms < 1500) { errs.push(`${a.label}: süre bütçesi bitti`); continue; }
    let r;
    try { r = await getJson(a.url, ms); } catch (e) { lastLimit = false; errs.push(`${a.label}: ${e.name === "AbortError" ? "zaman aşımı" : e.message}`); continue; }
    if (!r.ok || !r.json) {
      lastLimit = isLimit(r.status);
      if (lastLimit) limited = true;
      if (a.label === "A" && (r.status === 400 || r.status === 404)) shapeErr = true;
      errs.push(`${a.label}: HTTP ${r.status} ${r.text.replace(/\s+/g, " ").slice(0, 160)}`);
      continue;
    }
    lastLimit = false;
    let records = [];
    const val = Array.isArray(r.json.value) ? r.json.value : [];
    if (a.via === "A") val.forEach(c => { if (Array.isArray(c[nav])) records = records.concat(c[nav]); });
    else records = val;
    const rows = aggregateUk(records);
    const out = { ok: true, via: a.via, window: a.win, read: records.length, total: rows.length, truncated: rows.length > MAX_ROWS || records.length >= a.top, rows: rows.slice(0, MAX_ROWS) };
    if (a.label === "A-hafif" || a.label === "B") out.light = true;
    if (rows.length) {
      UK_LAST.set(code + "|" + flow, { t: Date.now(), out });
      if (UK_LAST.size > UK_LAST_MAX) UK_LAST.delete(UK_LAST.keys().next().value);
    }
    return out;
  }
  // Canlı kaynak yanıt vermedi: sunucuda taze bir önceki sonuç varsa onu ver (önbelleğe alınmaz, stale:true)
  const old = UK_LAST.get(code + "|" + flow);
  if (old && Date.now() - old.t < UK_LAST_TTL) return Object.assign({}, old.out, { stale: true, staleAt: old.t, liveError: errs.join(" || ").slice(0, 300) });
  return {
    ok: false,
    error: limited ? "HMRC şu an istek sınırı verdi (403/429); 1-2 dakika bekleyip tekrar deneyin" : "HMRC API beklenen yanıtı vermedi; biraz sonra tekrar deneyin",
    limited, retryable: true, detail: errs.join(" || ")
  };
}

// Geçici hata (429, 5xx, zaman aşımı, ağ hatası) olursa bir kez daha dener; sonuç yine hata ise onu döndürür.
async function getJsonRetry(url, ms) {
  let r = null;
  try { r = await getJson(url, ms); } catch (e) { r = { ok: false, status: 0, json: null, text: e.name === "AbortError" ? "zaman aşımı" : String(e.message || e) }; }
  if (r.ok && r.json) return r;
  if (r.status === 400 || r.status === 404) return r;
  await sleep(Math.min(cfg.wait, 1200));
  try { return await getJson(url, ms); } catch (e) { return { ok: false, status: 0, json: null, text: e.name === "AbortError" ? "zaman aşımı" : String(e.message || e) }; }
}

async function frCompanies(naf, dep, page) {
  let url = `https://recherche-entreprises.api.gouv.fr/search?q=&activite_principale=${encodeURIComponent(naf)}&etat_administratif=A&per_page=25&page=${page}`;
  if (dep) url += `&departement=${encodeURIComponent(dep)}`;
  const r = await getJsonRetry(url, 8000);
  if (!r.ok || !r.json) return { ok: false, error: "Fransa kayıt API'si hata verdi", detail: `HTTP ${r.status} ${r.text.replace(/\s+/g, " ").slice(0, 200)}` };
  const list = Array.isArray(r.json.results) ? r.json.results : [];
  const rows = list.map(x => {
    const s = x.siege || {};
    return {
      name: x.nom_complet || x.nom_raison_sociale || "",
      siren: x.siren || "",
      naf: x.activite_principale || "",
      address: s.adresse || s.geo_adresse || "",
      postcode: s.code_postal || "",
      city: s.libelle_commune || "",
      size: x.tranche_effectif_salarie || "",
      created: x.date_creation || ""
    };
  }).filter(x => x.name);
  return { ok: true, page, total: Number(r.json.total_results) || rows.length, totalPages: Number(r.json.total_pages) || 1, rows };
}

// Norveç faaliyet kodu (SN2007 = NACE Rev.2, 5 hane: 46.311). Kullanıcı 46.31 veya 46.3 yazarsa eksik haneleri tüm
// olasılıklarla tamamlar ve tek istekte virgülle ayrılmış liste olarak gönderir. En fazla 100 kod.
function naceExpand(input) {
  const s = String(input || "").trim().replace(/\s+/g, "");
  let a, b;
  if (s.includes(".")) { const p = s.split("."); if (p.length !== 2) return { error: "Faaliyet kodu 46.31 gibi olmalı (en az 3 hane, örn. 46.3)." }; a = p[0]; b = p[1]; }
  else if (/^\d{3,5}$/.test(s)) { a = s.slice(0, 2); b = s.slice(2); }
  else return { error: "Faaliyet kodu 46.31 gibi olmalı (en az 3 hane, örn. 46.3)." };
  if (!/^\d{2}$/.test(a) || !/^\d{1,3}$/.test(b)) return { error: "Faaliyet kodu 46.31 gibi olmalı (en az 3 hane, örn. 46.3)." };
  if (b.length === 3) return { codes: [a + "." + b] };
  const extra = 3 - b.length;
  const total = Math.pow(10, extra);
  const codes = [];
  for (let i = 0; i < total; i++) codes.push(a + "." + b + String(i).padStart(extra, "0"));
  return { codes };
}

const str = v => (typeof v === "string" ? v.trim() : "");
async function noCompanies(nace, kom, page) {
  const ex = naceExpand(nace);
  if (ex.error) return { bad: ex.error };
  let url = `https://data.brreg.no/enhetsregisteret/api/enheter?naeringskode=${ex.codes.join(",")}` +
    `&organisasjonsform=${NO_FORMS}&konkurs=false&underAvvikling=false&underTvangsavviklingEllerTvangsopplosning=false` +
    `&size=${NO_SIZE}&page=${Math.max(0, page - 1)}`;
  if (kom) url += `&kommunenummer=${kom}`;
  const r = await getJsonRetry(url, 8000);
  if (!r.ok || !r.json) return { ok: false, error: "Norveç kayıt API'si hata verdi", detail: `HTTP ${r.status} ${r.text.replace(/\s+/g, " ").slice(0, 200)}` };
  const emb = r.json._embedded && Array.isArray(r.json._embedded.enheter) ? r.json._embedded.enheter : [];
  const pg = r.json.page || {};
  const rows = emb.map(e => {
    const fa = e.forretningsadresse || {};
    const adr = Array.isArray(fa.adresse) ? fa.adresse.filter(Boolean).join(", ") : str(fa.adresse);
    const nk = e.naeringskode1 || {};
    return {
      name: str(e.navn),
      orgnr: str(e.organisasjonsnummer),
      form: str(e.organisasjonsform && e.organisasjonsform.beskrivelse),
      nace: str(nk.kode),
      naceDesc: str(nk.beskrivelse),
      address: adr,
      postcode: str(fa.postnummer),
      city: str(fa.poststed),
      employees: Number.isFinite(Number(e.antallAnsatte)) ? Number(e.antallAnsatte) : null,
      website: str(e.hjemmeside),
      email: str(e.epostadresse),
      phone: str(e.telefon) || str(e.mobil)
    };
  }).filter(x => x.name);
  const total = Number(pg.totalElements) || rows.length;
  const totalPages = Math.max(1, Math.min(Number(pg.totalPages) || 1, NO_MAX_PAGES));
  return { ok: true, page, total, totalPages, capped: total > NO_SIZE * NO_MAX_PAGES, codes: ex.codes.length, rows };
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
    if (q.mode === "ping") { res.status(200).json({ ok: true, v: VERSION, src: ["uk", "fr", "no"] }); return; }
    // Varsayılan: hiçbir şey önbelleğe alınmaz. Yalnızca başarılı ve taze cevaplar CDN'de 30 dk saklanır (hata cevabı asla).
    res.setHeader("Cache-Control", "no-store");
    const cacheOk = out => { if (out && out.ok === true && !out.stale) res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=86400"); return out; };

    if (q.src === "uk") {
      const code = String(q.code || "").replace(/[\s.]/g, "");
      if (!/^(\d{2}|\d{4}|\d{6}|\d{8})$/.test(code)) { res.status(400).json({ error: "Ürün kodu 2, 4, 6 veya 8 haneli rakam olmalı (örn. 080550)" }); return; }
      const flow = q.flow === "exports" ? "exports" : "imports";
      res.status(200).json(cacheOk(await ukTraders(code, flow)));
      return;
    }
    if (q.src === "fr") {
      const naf = String(q.naf || "").trim().toUpperCase();
      if (!/^\d{2}\.\d{2}[A-Z]$/.test(naf)) { res.status(400).json({ error: "NAF kodu 46.31Z gibi olmalı" }); return; }
      const dep = String(q.dep || "").trim().toUpperCase();
      if (dep && !/^(\d{2,3}|2A|2B)$/.test(dep)) { res.status(400).json({ error: "Departman kodu 94, 75, 2A gibi olmalı" }); return; }
      const page = Math.max(1, Math.min(400, parseInt(q.page || "1", 10) || 1));
      res.status(200).json(cacheOk(await frCompanies(naf, dep, page)));
      return;
    }
    if (q.src === "no") {
      const kom = String(q.kom || "").trim();
      if (kom && !/^\d{4}$/.test(kom)) { res.status(400).json({ error: "Belediye numarası 4 rakam olmalı (Oslo = 0301); boş bırakabilirsiniz" }); return; }
      const page = Math.max(1, Math.min(NO_MAX_PAGES, parseInt(q.page || "1", 10) || 1));
      const out = await noCompanies(String(q.nace || ""), kom, page);
      if (out.bad) { res.status(400).json({ error: out.bad }); return; }
      res.status(200).json(cacheOk(out));
      return;
    }
    res.status(400).json({ error: "bad params" });
  } catch (e) {
    res.status(502).json({ ok: false, error: "sunucu hatası", detail: String(e && e.message || e).slice(0, 200) });
  }
};
module.exports._test = { naceExpand, cfg, UK_LAST };
