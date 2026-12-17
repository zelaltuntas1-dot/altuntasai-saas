#!/usr/bin/env node
// AltuntasAI Growth OS — Hazır Lead Veri Tabanı Tarayıcısı
// GitHub Actions üzerinde (ücretsiz) çalışır; müşteri kurulumu gerekmez.
// Firma rehberini (firmasec.com) şehir + sektör kategorileriyle listeler, her firmanın profilinden telefon/siteyi alır,
// sitesi yoksa firma adından alan adı tahmin edip telefon/ad eşleşmesiyle doğrular, firmanın KENDİ sitesinden e-postayı kazır
// ve sonucu data/<şehir>/<kategori>.json dosyalarına yazar. Uygulama bu dosyalardan saniyeler içinde firma getirir.
//
// Ortam değişkenleri (hepsi isteğe bağlı):
//   CITIES=istanbul            virgülle ayrılmış şehir listesi (rehberdeki adres: istanbul,ankara,izmir ...) ya da all = 81 ilin hepsi (büyükten küçüğe)
//   BUDGET_MIN=40              bu çalıştırmanın süre sınırı (dk). Bitmeyen iş sonraki çalıştırmada kaldığı yerden sürer.
//   WORKERS=24                 aynı anda işlenen firma sayısı
//   DIR_GAP_MS=250             rehbere iki istek arası en az süre (ms) — rehbere nazik davranır, engellenirse otomatik yavaşlar
//   PROXY_URL=                 rehber doğrudan engellerse kullanılacak yedek (örn. https://siteniz.vercel.app/api/scrape)
//   OUT_DIR=data               çıktı klasörü
//   CACHE_DIR=.cache           listeleme önbelleği (işlenecek firmalar); depoya yazılmaz, her turda listeyi baştan çekmemek için
//   SHARD=0 SHARDS=1           paralel tarama: toplam kaç bilgisayar, bu kaçıncı (0'dan başlar); iller bilgisayarlara dengeli dağıtılır
//   LIST_CONC=6                aynı anda kaç kategori listesi okunsun
//   LIST_SHARE=0.5             tur süresinin en çok bu kadarı liste okumaya ayrılır (kalanı firma işlemeye)
//   LIST_DAYS=14               bir şehir tamamlanınca listesi kaç gün sonra yeniden çekilsin
//   ONLY_CATS=kd-makine,...    yalnızca bu kategorileri tara (deneme için)
//   MAX_FIRMS=0                0 = sınırsız; deneme için üst sınır
// Çıkış kodu: 0 = tüm firmalar işlendi, 10 = süre doldu (devam edilecek), 2 = rehber engelledi.

import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
// ---------------------------------------------------------------- UYGULAMADAKİ KAZIMA KODU (index.html ile birebir aynı fonksiyonlar)
const L = (() => {
// OTOMATİK ÜRETİLDİ: index.html içindeki aynı kazıma/ayrıştırma fonksiyonlarının birebir kopyası (v16.4).
// Elle düzenlemeyin; uygulamadaki mantık ile tarayıcı (crawler) aynı kodu kullanır.
const state = { stopRequested: false };
const WORLD_COUNTRIES_CITIES = {};
let fetchPageSmart = async () => null;
const proxyFetchOnce = async () => null;
const SCRAPE_PROXIES = [];
const getCoreSectorKeywords = () => [];
function setFetcher(fn) { fetchPageSmart = fn; }
    function safeStr(v, fallback = "") {
      if (v === null || v === undefined) return fallback;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
      try { return JSON.stringify(v); } catch (_) { return fallback; }
    }
    function normalizeForMatch(s) {
      return safeStr(s).toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/ı/g, "i").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/ł/g, "l")
        .replace(/đ/g, "d").replace(/æ/g, "ae").replace(/œ/g, "oe")
        .replace(/[^a-z0-9]+/g, " ").trim();
    }
    function htmlToPlainText(s) {
      return safeStr(s)
        .replace(/<(script|style|svg|noscript|template)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
        .replace(/\s+/g, " ").trim();
    }
    function dirSlug(str) { return normalizeForMatch(str).replace(/\s+/g, "-"); }
    const DIR_BASE = "https://www.firmasec.com";
    const DIR_CATEGORIES = [
      [/ (makin|cnc|torna|freze|hidrolik|pnomatik|otomasyon|kaynak|pres |kalip|robot)/, "kd-makine"],
      [/ (tekstil|konfeksiyon|giyim|kumas|iplik|dokuma|orme|nakis|denim)/, "cy-tekstil-giyim"],
      [/ (gida|bakliyat|kuruyemis|sekerleme|konserve|icecek|zeytin|baharat|un |sut |et urun)/, "zc-gida"],
      [/ (plastik|enjeksiyon|ekstruzyon|pvc|kimya|boya|yapistirici|deterjan|gubre|polietilen)/, "tt-kimya-plastik"],
      [/ (metal|celik|aluminyum|dokum|sac |paslanmaz|vida|civata|profil)/, "kr-metal"],
      [/ (ambalaj|karton|koli|etiket|poset)/, "mr-ambalaj"],
      [/ (mobilya|koltuk|yatak|mutfak dolab)/, "kk-mobilya"],
      [/ (otomotiv|yedek parca|fren|filtre|conta|egzoz|lastik|oto )/, "kb-otomotiv"],
      [/ (insaat|yapi |beton|izolasyon|seramik|yapi malzeme)/, "bk-yapi-insaat"],
      [/ (elektrik|elektronik|kablo|aydinlatma|pano |trafo)/, "rk-elektrik-elektronik"],
      [/ (hirdavat)/, "tm-hirdavat"],
      [/ (isitma|sogutma|klima|kazan )/, "tz-isitma-sogutma"],
      [/ (enerji|gunes|solar|jenerator)/, "zf-enerji"],
      [/ (tarim|hayvancilik|tohum)/, "cm-tarim-hayvancilik"],
      [/ (lojistik|nakliyat|tasimacilik)/, "cz-tasima-lojistik"],
      [/ (temizlik|hijyen)/, "bm-temizlik-hijyen"],
      [/ (deri|ayakkabi)/, "fy-dericilik-ayakkabi"],
      [/ (matbaa|basim|baski|yayin)/, "mk-basim-yayin"],
      [/ (kozmetik|guzellik)/, "zb-guzellik-kozmetik"],
      [/ (tesisat)/, "bf-tesisat"],
      [/ (dekorasyon)/, "fr-dekorasyon"],
      [/ (denizcilik|gemi|tersane)/, "fz-denizcilik"],
      [/ (maden|sondaj)/, "ty-madencilik-sondaj"],
      [/ (medikal|tibbi|saglik)/, "yt-saglik"],
      [/ (bilgisayar|yazilim|bilisim)/, "mb-bilgisayar-bilisim"]
    ];
    const DIR_PROVINCES = ["adana","adiyaman","afyonkarahisar","agri","amasya","ankara","antalya","artvin","aydin","balikesir","bilecik","bingol","bitlis","bolu","burdur","bursa","canakkale","cankiri","corum","denizli","diyarbakir","edirne","elazig","erzincan","erzurum","eskisehir","gaziantep","giresun","gumushane","hakkari","hatay","isparta","mersin","istanbul","izmir","kastamonu","kayseri","kirklareli","kirsehir","kocaeli","konya","kutahya","malatya","manisa","kahramanmaras","mardin","mugla","nevsehir","nigde","rize","sakarya","samsun","siirt","sinop","sivas","tekirdag","tokat","trabzon","tunceli","sanliurfa","usak","yozgat","zonguldak","bayburt","karaman","kirikkale","batman","sirnak","bartin","ardahan","igdir","yalova","karabuk","kilis","osmaniye","duzce"];
    const DIR_BAD_HOST_RX = /(^|\.)(firmasec\.com|google\.[a-z.]+|gstatic\.com|googleapis\.com|googletagmanager\.com|google-analytics\.com|doubleclick\.net|facebook\.com|fb\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|youtu\.be|whatsapp\.com|wa\.me|t\.me|telegram\.me|pinterest\.[a-z.]+|tiktok\.com|apple\.com|microsoft\.com|cloudflare\.com|cdnjs\.[a-z.]+|jsdelivr\.net|unpkg\.com|jquery\.com|bootstrapcdn\.com|fontawesome\.com|w3\.org|schema\.org|gravatar\.com|wp\.com|wordpress\.org|yandex\.[a-z.]+|bing\.com|sahibinden\.com|hepsiburada\.com|trendyol\.com|jina\.ai|r\.jina\.ai)$/i;
    const NONCOMPANY_NAME_RX = / (club|kulup|kulubu|bar|pub|cafe|kafe|kahve|restoran|restaurant|lokanta|otel|hotel|pansiyon|kuafor|berber|gazino|disko|lounge|spor salonu|fitness|dernegi|vakfi|camii|kilisesi|kurs|kursu|okul|okulu|lise|lisesi|universite|universitesi|anaokulu|kres|hastane|poliklinik|eczane|belediye|muhtarlik) /;
    const DIR_SLUG_STOP = new Set(["makina","makine","sanayi","ticaret","limited","sirketi","anonim","san","tic","ltd","sti","imalat","imalati","insaat","fabrikasi","fabrika","grup","group","holding","turizm","otomotiv","endustri","gida","tekstil","plastik","metal","pazarlama","dis","ithalat","ihracat","taahhut","muhendislik","mühendislik","ve","ile","a","s"]);
    function dirTitleFromSlug(slug) {
      return safeStr(slug).split("-").filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    }
    function parseDirList(text) {
      const src = safeStr(text);
      const re = /(?:href\s*=\s*["']|\]\()\s*(?:https?:)?(?:\/\/(?:www\.)?firmasec\.com)?(\/firma\/([a-z0-9]{3,10})-([a-z0-9-]{3,140}))\/?(?=["')\s#?>])/gi;
      const hits = [];
      let m;
      while ((m = re.exec(src))) {
        if (/^(ara|ekle|giris|kayit|iletisim|hakkimizda)$/i.test(m[2])) continue;
        hits.push({ idx: m.index, end: re.lastIndex, path: m[1], code: m[2].toLowerCase(), slug: m[3].toLowerCase() });
      }
      const byCode = new Map();
      hits.forEach((h, i) => {
        let nextIdx = src.length;
        for (let j = i + 1; j < hits.length; j++) { if (hits[j].code !== h.code) { nextIdx = hits[j].idx; break; } }
        let anchorText = "";
        const after = src.slice(h.end, h.end + 400);
        const am = after.match(/^[^>]*>([\s\S]{0,300}?)<\/a>/i);
        // pencere = bağlantıdan SONRAKİ metin (bağlantı adresi ve firma adı hariç: slug/ad içindeki "ankara" gibi sözcükler şehir sanılmasın)
        const winStart = h.end + (am ? am[0].length : 1);
        const cutAt = Math.max(src.lastIndexOf("[", nextIdx), src.lastIndexOf("<a", nextIdx));
        const winEnd = (cutAt > winStart && nextIdx - cutAt < 200) ? cutAt : nextIdx; // sonraki kartın adını pencereye alma
        const winRaw = winStart < winEnd ? src.slice(winStart, Math.min(winEnd, winStart + 500)) : "";
        if (am) anchorText = htmlToPlainText(am[1]);
        else {
          const before = src.slice(Math.max(0, h.idx - 160), h.idx);
          const mm = before.match(/\[([^\]]{3,120})\]\($/);
          if (mm) anchorText = mm[1];
        }
        const rec = byCode.get(h.code) || { code: h.code, slug: h.slug, url: DIR_BASE + h.path, name: "", win: "" };
        if (!rec.name && anchorText && anchorText.length >= 3 && anchorText.length <= 120 && !/^(detay|incele|devam|tıkla|tikla|telefon|firma sayfasi|firma sayfası|daha fazla|iletisim|iletişim)/i.test(anchorText) && !/^(\d|\+|tel)/i.test(anchorText)) rec.name = anchorText;
        if (winRaw.length > rec.win.length) rec.win = winRaw;
        byCode.set(h.code, rec);
      });
      return Array.from(byCode.values()).map(r => ({ ...r, name: r.name || dirTitleFromSlug(r.slug), winNorm: normalizeForMatch(htmlToPlainText(r.win)) }));
    }
    function parseDirProfile(text) {
      const src = safeStr(text);
      let name = "";
      const h1 = src.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (h1) name = htmlToPlainText(h1[1]);
      if (!name) { const md = src.match(/^#\s+(.{3,120})$/m); if (md) name = md[1].trim(); }
      if (!name) { const ti = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i); if (ti) name = htmlToPlainText(ti[1]).split(/\s[-|–—]\s/)[0]; }
      name = safeStr(name).replace(/\s+/g, " ").trim();
      if (name.length > 120 || /firmasec/i.test(name)) name = "";

      let phone = "";
      const tel = src.match(/tel:\s*([+\d][\d\s().+-]{6,22}\d)/i);
      if (tel) phone = sanitizePhone(tel[1].replace(/\s+/g, " ").trim());
      if (!phone) {
        const pm = htmlToPlainText(src).match(/(?:\+?90[\s.-]?)?\(?0?([2-5]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{2})[\s.-]?(\d{2})\b/);
        if (pm) phone = sanitizePhone(`+90 ${pm[1]} ${pm[2]} ${pm[3]} ${pm[4]}`);
      }

      let website = "";
      const okHost = h => { const host = safeStr(h).toLowerCase().replace(/^www\./, ""); return host && host.includes(".") && !DIR_BAD_HOST_RX.test(host) && !/\.(png|jpe?g|gif|svg|webp|css|js|ico|pdf)$/i.test(host); };
      const tryUrl = u => { try { const x = new URL(/^https?:/i.test(u) ? u : "http://" + u); return okHost(x.hostname) ? x.origin : ""; } catch (_) { return ""; } };
      const anchors = [];
      for (const a of src.matchAll(/<a\s[^>]*?href\s*=\s*["'](https?:\/\/[^"'#\s]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) anchors.push({ href: a[1], text: htmlToPlainText(a[2]) });
      for (const a of src.matchAll(/\[([^\]]{0,120})\]\((https?:\/\/[^)\s]+)\)/g)) anchors.push({ href: a[2], text: a[1] });
      // 1) görünen metni alan adı olan bağlantı (www.firma.com)
      for (const a of anchors) {
        if (/^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\/?$/i.test(a.text.trim())) { const w = tryUrl(a.href); if (w) { website = w; break; } }
      }
      // 2) "web", "website", "site" etiketli bağlantı
      if (!website) for (const a of anchors) { if (/^(web|website|web sitesi|internet sitesi|site)\b/i.test(a.text.trim())) { const w = tryUrl(a.href); if (w) { website = w; break; } } }
      // 3) ilk dış bağlantı
      if (!website) for (const a of anchors) { const w = tryUrl(a.href); if (w) { website = w; break; } }
      // 4) düz metin www.firma.com
      if (!website) {
        for (const mm of htmlToPlainText(src).matchAll(/\b((?:https?:\/\/)?www\.[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/gi)) { const w = tryUrl(mm[1]); if (w) { website = w; break; } }
      }
      return { name, phone, website };
    }
    function dirHostMatchesName(web, name) {
      let host = "";
      try { host = new URL(/^https?:/i.test(web) ? web : "http://" + web).hostname.replace(/^www\./, "").toLowerCase(); } catch (_) { return false; }
      const hostN = normalizeForMatch(host).replace(/\s+/g, "");
      const toks = normalizeForMatch(name).split(" ").filter(t => t.length >= 4 && !DIR_SLUG_STOP.has(t));
      return toks.some(t => hostN.includes(t) || (t.length >= 6 && hostN.includes(t.slice(0, 5))));
    }
    const GUESS_LEGAL = new Set(["ltd","sti","limited","sirketi","anonim","as","a","s","san","tic","ve","sanayi","sanayii","ticaret","ticareti","ithalat","ihracat","dis","pazarlama","paz","koll","kollektif","ortakligi"]);
    const GUESS_GENERIC = new Set([...DIR_SLUG_STOP, ...GUESS_LEGAL, "tekstil","konfeksiyon","giyim","orme","triko","iplik","dokuma","kumas","mensucat","boya","apre","nakis","baski","hazir","urunleri","urun","toptan","perakende","magazasi","atolyesi","atolye","uretim","hizmetleri","hizmet","mobilya","ambalaj","kimya","elektrik","elektronik","yapi","gida","metal","plastik","makine","makina","otomotiv","insaat","bilisim","yazilim"]);
    function dirGuessDomains(name) {
      const toks = normalizeForMatch(name).split(" ").filter(t => /^[a-z0-9]+$/.test(t) && t.length >= 2 && !GUESS_LEGAL.has(t));
      const core = toks.filter(t => !GUESS_GENERIC.has(t));
      if (!core.length) return [];
      const v = [];
      const add = x => { if (x && x.length >= 5 && x.length <= 28 && !v.includes(x)) v.push(x); };
      add(core.join(""));
      add(toks.join(""));
      if (core.length > 1) add(core[0]);
      if (toks.length === 2) add(toks.join("-"));
      const out = [];
      for (const tld of [".com", ".com.tr", ".net"]) for (const x of v.slice(0, 3)) out.push(x + tld);
      if (v[3]) out.push(v[3] + ".com");
      return Array.from(new Set(out)).slice(0, 8);
    }
    function dirNameCoreTokens(name) {
      return normalizeForMatch(name).split(" ").filter(t => /^[a-z0-9]+$/.test(t) && t.length >= 3 && !GUESS_GENERIC.has(t)).slice(0, 2);
    }
    function sanitizePhone(val) {
      const s = safeStr(val).trim();
      if (!s) return "";
      const compact = s.replace(/[\s().-]/g, "");
      if (/55501|000000|123456|987654|05000000000|2120000000|212752000|212265000/.test(compact)) return "";
      if (/(\d)\1{5,}/.test(compact)) return "";
      const digits = s.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 16) return "";
      return s;
    }
    function sanitizeEmail(val) {
      const s = safeStr(val).trim();
      if (!s || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return "";
      if (isExampleDomain(s) || /info@company|sales@company|admin@test|user@|name@/i.test(s)) return "";
      return s;
    }
    function sanitizeWebsite(val) {
      const s = safeStr(val).trim();
      if (!s || isExampleDomain(s)) return "";
      const cleaned = s.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0];
      if (!cleaned.includes(".") || /\s/.test(cleaned)) return "";
      return cleaned;
    }
    function isExampleDomain(str) {
      return /(^|[@\/.\s])(example\.(com|org|net)|test\.com|domain\.com|company\.com|firma\.com)(?![a-z0-9-])|\b(dummy|placeholder|mock)\b/i.test(safeStr(str));
    }
    function extractRootDomain(input) {
      let raw = safeStr(input).trim().toLowerCase();
      if (!raw || raw === "-") return "";
      if (raw.includes("@")) raw = raw.split("@").pop();
      raw = raw.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].split("?")[0].trim();
      if (!raw || !raw.includes(".") || isExampleDomain(raw)) return "";
      return raw;
    }
    function baseDomain(d) {
      const labels = safeStr(d).toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
      if (labels.length <= 2) return labels.join(".");
      const sld = labels[labels.length - 2];
      const tld = labels[labels.length - 1];
      if (tld.length === 2 && /^(com|co|org|net|gov|edu|ac|gen|biz|info)$/.test(sld)) return labels.slice(-3).join(".");
      return labels.slice(-2).join(".");
    }
    const FREE_EMAIL_PROVIDERS = new Set([
      "gmail.com", "googlemail.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
      "yahoo.com", "yahoo.co.uk", "yandex.com", "yandex.ru", "icloud.com", "me.com",
      "aol.com", "proton.me", "protonmail.com", "zoho.com", "mail.ru", "gmx.com", "gmx.de"
    ]);
    const COUNTRY_PHONE_RULES = {
      "Türkiye": { code: "+90", min: 10, max: 12, regex: /^(\+90|0090|0)?5\d{9}$|^(\+90|0090|0)?[234]\d{9}$|^444\d{4}$/ },
      "Almanya": { code: "+49", min: 10, max: 15, regex: /^(\+49|0049|0)[1-9]\d{6,13}$/ },
      "ABD": { code: "+1", min: 11, max: 11, regex: /^(\+1|001)?[2-9]\d{2}[2-9]\d{6}$/ },
      "Birleşik Krallık": { code: "+44", min: 11, max: 13, regex: /^(\+44|0044|0)[1-9]\d{8,10}$/ },
      "Fransa": { code: "+33", min: 11, max: 12, regex: /^(\+33|0033|0)[1-9]\d{8}$/ },
      "İtalya": { code: "+39", min: 10, max: 13, regex: /^(\+39|0039)0?\d{6,11}$/ },
      "İspanya": { code: "+34", min: 11, max: 11, regex: /^(\+34|0034)[6789]\d{8}$/ },
      "Hollanda": { code: "+31", min: 11, max: 11, regex: /^(\+31|0031|0)[1-9]\d{8}$/ },
      "BAE": { code: "+971", min: 11, max: 12, regex: /^(\+971|00971|0)[2-9]\d{7,8}$/ },
      "Suudi Arabistan": { code: "+966", min: 12, max: 12, regex: /^(\+966|00966|0)[15]\d{8}$/ },
      "Rusya": { code: "+7", min: 11, max: 11, regex: /^(\+7|007|8)[3489]\d{9}$/ },
      "Çin": { code: "+86", min: 12, max: 13, regex: /^(\+86|0086)1[3-9]\d{9}$|^(\+86|0086)[2-9]\d{8,10}$/ }
    };
    function evaluateCorporatePhone(phone, country = "") {
      const raw = safeStr(phone).trim();
      if (!raw || raw === "-" || raw === "Sitede belirtilmemiş") return { valid: false, corporate: false, label: "Telefon Yok", normalized: "" };
      const cleaned = raw.replace(/[\s().-]/g, "");
      if (!/^\+?\d{7,16}$/.test(cleaned)) {
        return { valid: false, corporate: false, label: "Geçersiz Format", normalized: raw };
      }
      if (/(\d)\1{5,}/.test(cleaned) || /123456|55501|000000/.test(cleaned)) {
        return { valid: false, corporate: false, label: "Sahte/Desen Numara", normalized: raw };
      }
      const rule = COUNTRY_PHONE_RULES[country];
      if (rule) {
        const matchesCountry = rule.regex.test(cleaned);
        return {
          valid: matchesCountry,
          corporate: matchesCountry,
          label: matchesCountry ? `Doğrulandı (${country} ${rule.code})` : `Ülke Kodu Uyumsuz (${rule.code} beklenir)`,
          normalized: cleaned
        };
      }
      const hasIntlPrefix = cleaned.startsWith("+") || cleaned.startsWith("00");
      return {
        valid: true,
        corporate: hasIntlPrefix,
        label: hasIntlPrefix ? "E.164 Uluslararası Format" : "Yerel Format (Ülke Kodu Eksik)",
        normalized: cleaned
      };
    }
    function extractContactsFromRawContent(rawText, cleanDomain, country = "") {
      if (!rawText || rawText.length < 50) return null;
      const text = deobfuscateContactText(rawText);

      const mailtoMatches = Array.from(text.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)).map(m => m[1]);
      const jsonLdEmails = Array.from(text.matchAll(/"email"\s*:\s*"([^"@]+@[^"]+)"/gi)).map(m => m[1]);
      const regexEmails = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      const validEmails = Array.from(new Set([...mailtoMatches, ...jsonLdEmails, ...regexEmails].map(fixEmailTail)))
        .map(e => e.toLowerCase().trim().replace(/^[._-]+/, "").replace(/[.,;:]+$/, ""))
        .filter(e =>
          !isExampleDomain(e) &&
          !/\.(png|jpg|jpeg|gif|svg|webp|css|js|woff2?|ttf|ico|pdf)$/i.test(e) &&
          !/@\d+x/.test(e) &&
          !/sentry|wixpress|schema\.org|u003e|noreply|no-reply|donotreply|your-?email|youremail|email@email|name@|user@|@domain\./i.test(e)
        );

      const siteBase = baseDomain(cleanDomain);
      const emailDom = e => e.split("@")[1] || "";
      const domainEmails = validEmails.filter(e => baseDomain(emailDom(e)) === siteBase);
      const freeEmails = validEmails.filter(e => FREE_EMAIL_PROVIDERS.has(emailDom(e)));
      const preferred = /^(export|ihracat|dis-?ticaret|sales|satis|info|contact|iletisim|bilgi|office|trade|musteri)@/i;
      const sortedDomainEmails = [
        ...domainEmails.filter(e => preferred.test(e)),
        ...domainEmails.filter(e => !preferred.test(e))
      ];
      const allOrderedEmails = Array.from(new Set([...sortedDomainEmails, ...freeEmails, ...validEmails])).slice(0, 8);

      let bestEmail = sortedDomainEmails[0] || "";
      let emailKind = bestEmail ? "domain" : "";
      if (!bestEmail && freeEmails.length) { bestEmail = freeEmails[0]; emailKind = "free"; }
      if (!bestEmail && allOrderedEmails.length) { bestEmail = allOrderedEmails[0]; emailKind = "other"; }

      const phoneText = text
        .replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/https?:\/\/\S+/g, " ");
      const telMatches = Array.from(text.matchAll(/tel:\s*([+\d\s().-]{7,24})/gi)).map(m => m[1]);
      const jsonLdPhones = Array.from(text.matchAll(/"telephone"\s*:\s*"([^"]+)"/gi)).map(m => m[1]);
      const regexPhones = phoneText.match(/(?:\+|00)[1-9]\d{0,2}[\s().-]*(?:\(?\d{2,4}\)?[\s().-]*){2,4}\d{2,4}|\b0?\(?[2-5]\d{2}\)?[\s().-]?\d{3}[\s().-]?\d{2}[\s().-]?\d{2}\b|\b444[\s.-]?\d{1}[\s.-]?\d{3}\b/g) || [];
      const phoneOk = p => {
        const digits = p.replace(/\D/g, "");
        if (/^444\d{4}$/.test(digits)) return true;
        return digits.length >= 10 && digits.length <= 15 && !/^(19|20)\d{6,}/.test(digits) && !/(\d)\1{5,}/.test(digits);
      };

      const seenPhoneDigits = new Set();
      const validPhones = [];
      for (const rawP of [...telMatches, ...jsonLdPhones, ...regexPhones]) {
        const cleaned = rawP.trim().replace(/^[^\d+]+|[^\d]+$/g, "");
        if (!phoneOk(cleaned)) continue;
        const normD = cleaned.replace(/\D/g, "").slice(-10);
        if (seenPhoneDigits.has(normD)) continue;
        seenPhoneDigits.add(normD);
        validPhones.push(cleaned);
      }

      let bestPhone = "";
      let phoneCountryOk = null;
      if (validPhones.length) {
        if (COUNTRY_PHONE_RULES[country]) {
          const match = validPhones.find(p => evaluateCorporatePhone(p, country).valid);
          bestPhone = match || validPhones[0];
          phoneCountryOk = Boolean(match);
        } else {
          bestPhone = validPhones[0];
        }
      }

      // WhatsApp linkleri / numaraları
      const waMatches = Array.from(text.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=)(\d{10,15})/gi)).map(m => "+" + m[1]);
      const whatsapp = waMatches[0] || "";

      // Açık adres ayıklama
      let address = "";
      const plainLines = text.replace(/<[^>]+>/g, "\n").split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim());
      const addrLine = plainLines.find(l =>
        l.length >= 18 && l.length <= 220 &&
        /(?:mah\.|mahallesi|cad\.|caddesi|sok\.|sokağı|osb|organize sanayi|bulvarı|blv\.|no:|kat:|district|street|road|ave\.|industrial zone|zip|posta kodu)/i.test(l) &&
        !/http|www\.|function|var |const |\{|\}/i.test(l)
      );
      if (addrLine) address = addrLine.replace(/^(?:adres|address|merkez|fabrika)\s*[:\-–]\s*/i, "").trim();

      // Sosyal medya hesapları
      const liMatch = text.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/[a-zA-Z0-9._%-]+/i);
      const igMatch = text.match(/https?:\/\/(?:www\.)?instagram\.com\/[a-zA-Z0-9._]+/i);
      const bestLinkedin = liMatch ? liMatch[0] : "";
      const bestInstagram = igMatch && !/instagram\.com\/(p|reel|explore|accounts)\b/i.test(igMatch[0]) ? igMatch[0] : "";

      let bestDecisionMaker = "";
      const dmRegex = /(?:Genel Müdür|İhracat Müdürü|Dış Ticaret Müdürü|Yönetim Kurulu Başkanı|Satış Müdürü|Export Manager|Sales Director|Managing Director|CEO|Founder)\s*[:\-–]\s*([A-ZÇĞİÖŞÜ][a-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][a-zçğıöşü]+){1,2})/g;
      const dmMatch = dmRegex.exec(text);
      if (dmMatch && dmMatch[1]) bestDecisionMaker = dmMatch[0].trim();

      if (!bestEmail && !bestPhone && !whatsapp && !address && !bestLinkedin && !bestInstagram && !bestDecisionMaker) return null;

      return {
        domain: cleanDomain,
        email: sanitizeEmail(bestEmail),
        allEmails: allOrderedEmails.map(sanitizeEmail).filter(Boolean),
        emailKind,
        phone: sanitizePhone(bestPhone),
        allPhones: validPhones.slice(0, 6),
        whatsapp,
        address,
        phoneCountryOk,
        decisionMaker: bestDecisionMaker,
        linkedin: bestLinkedin,
        instagram: bestInstagram
      };
    }
    function deobfuscateContactText(raw) {
      let t = safeStr(raw);
      t = t.replace(/data-cfemail=["']([0-9a-f]{6,})["']/gi, (_, h) => " " + decodeCfEmail(h) + " ");
      t = t.replace(/\/cdn-cgi\/l\/email-protection#([0-9a-f]{6,})/gi, (_, h) => " mailto:" + decodeCfEmail(h) + " ");
      t = t.replace(/&#x([0-9a-f]+);?/gi, (_, h) => { try { return String.fromCharCode(parseInt(h, 16)); } catch (_) { return ""; } });
      t = t.replace(/&#(\d+);?/g, (_, d) => { try { return String.fromCharCode(Number(d)); } catch (_) { return ""; } });
      t = t.replace(/&commat;/gi, "@").replace(/&period;/gi, ".");
      t = t.replace(/\s*(?:<[^>]*>\s*)+@\s*(?:<[^>]*>\s*)*/g, "@");   // info<span>@</span>firma.com
      t = t.replace(/([A-Za-z0-9._-])\s*(?:<[^>]*>\s*)*@(?:\s*<[^>]*>)*\s*(?=[A-Za-z0-9-]+\.)/g, "$1@");
      t = t.replace(/%40/g, "@").replace(/%2e/gi, ".").replace(/\\u0040/gi, "@").replace(/\\x40/gi, "@");
      t = t.replace(/\s*[\[({]\s*(?:at|et|ät|@)\s*[\])}]\s*/gi, "@");
      t = t.replace(/\s*[\[({]\s*(?:dot|nokta|punkt)\s*[\])}]\s*/gi, ".");
      return t;
    }
    function decodeCfEmail(hex) {
      try {
        const r = parseInt(hex.substr(0, 2), 16);
        let out = "";
        for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.substr(i, 2), 16) ^ r);
        return out;
      } catch (_) { return ""; }
    }
    function fixEmailTail(e) {
      return safeStr(e).replace(/\.([a-z]{2,3})([A-Z][A-Za-z]+)$/, ".$1");
    }
    const LEGAL_NAME_NOISE = new Set([
      "as","a","s","ltd","sti","san","tic","sanayi","ticaret","anonim","sirketi","limited","ve","ile",
      "gmbh","ag","inc","llc","co","corp","company","sa","srl","bv","nv","spa","sas","plc","kg","ug",
      "the","and","group","grup","holding","turkey","turkiye","pvt","pte","fze","fzco","llp","oy","ab"
    ]);
    const GENERIC_SECTOR_WORDS = new Set([
      "gida","insaat","tekstil","makine","makina","otomotiv","plastik","ambalaj","metal","kimya","enerji",
      "mobilya","turizm","tarim","urunleri","urun","dis","ihracat","ithalat","export","import","trading",
      "trade","international","global","industry","industrial","food","foods","textile","machinery",
      "logistics","lojistik","nakliyat","pazarlama","hayvancilik","madencilik","mining","energy",
      "construction","automotive","packaging","chemicals","electronics","elektronik","yazilim","software"
    ]);
    function companyNameTokens(name) {
      const all = normalizeForMatch(name).split(" ").filter(t => t.length >= 3 && !LEGAL_NAME_NOISE.has(t));
      const distinctive = all.filter(t => !GENERIC_SECTOR_WORDS.has(t));
      return distinctive.length ? distinctive : [];
    }
    function looksLikeParkedPage(t) {
      const s = safeStr(t).slice(0, 6000);
      if (s.length > 2500) return false;
      return /domain (name )?(is )?(for sale|available)|buy this domain|this domain (may be|is) for sale|alan ad[ıi] sat[ıi]l[ıi]k|sat[ıi]l[ıi]k alan ad[ıi]|parked (domain|free)|hugedomains|sedo\.com|account suspended|hesap ask[ıi]ya|under construction|coming soon/i.test(s);
    }
    function looksLikeFetchError(t) {
      const head = safeStr(t).slice(0, 600);
      return /Target URL returned error\s*[45]\d\d|404 Not Found|Access Denied|Attention Required! \| Cloudflare|Just a moment\.\.\.|Error 1020|403 Forbidden/i.test(head);
    }
    function checkCompanyIdentity(companyName, pageText) {
      const tokens = companyNameTokens(companyName);
      if (!tokens.length) return null;
      const raw = safeStr(pageText);
      if (looksLikeParkedPage(raw)) return false;
      if (raw.length < 80) return null;
      const hay = " " + normalizeForMatch(raw.slice(0, 45000)) + " ";
      if (hay.length < 80) return null;
      const hits = tokens.filter(t => hay.includes(" " + t)).length;
      const required = tokens.length <= 2 ? 1 : Math.ceil(tokens.length / 2);
      return hits >= required;
    }
    function checkLocationMatchOnSite(pageText, targetCountry, targetCity) {
      if (!targetCity || targetCity === "Merkez" || targetCity === "Tüm Şehirler") return null;
      const raw = safeStr(pageText);
      if (raw.length < 100) return null;

      const normHay = " " + normalizeForMatch(raw.slice(0, 50000)) + " ";
      const normTargetCity = normalizeForMatch(targetCity);
      if (!normTargetCity || normTargetCity.length < 3) return null;

      const cityAliases = [normTargetCity];
      if (normTargetCity === "istanbul") {
        cityAliases.push("ikitelli", "tuzla", "hadimkoy", "beylikduzu", "esenyurt", "umraniye", "pendik", "kartal", "bagcilar", "zeytinburnu", "maslak", "levent", "kadikoy", "besiktas", "sisli", "basaksehir", "arnavutkoy", "sancaktepe", "gebze");
      }

      const hasTargetCity = cityAliases.some(alias => normHay.includes(" " + alias + " "));
      if (hasTargetCity) return true;

      if (targetCountry === "Türkiye") {
        const majorTrCities = ["ankara", "izmir", "bursa", "konya", "gaziantep", "adana", "kocaeli", "kayseri", "mersin", "eskisehir", "denizli", "manisa", "tekirdag", "sakarya", "samsun", "trabzon", "antalya", "malatya", "kahramanmaras", "sanliurfa", "hatay", "corum", "balikesir", "kutahya", "afyonkarahisar"];
        const otherCities = majorTrCities.filter(c => c !== normTargetCity);
        const foundOtherCity = otherCities.find(oc => {
          const rx = new RegExp(`(?:adres|address|merkez|fabrika|osb|mah|cad|sok|no:|\\b\\d{5}\\b)[^.]{0,80}\\b${oc}\\b|\\b${oc}\\s*(?:/|-)\\s*turkiye`, "i");
          return rx.test(normHay);
        });
        if (foundOtherCity) return false;
      } else {
        const countryCities = (WORLD_COUNTRIES_CITIES[targetCountry] || [])
          .map(c => normalizeForMatch(c))
          .filter(c => c && c !== normTargetCity && c.length >= 4);
        const foundOther = countryCities.find(oc => normHay.includes(" " + oc + " "));
        if (foundOther) return false;
      }

      return null;
    }
    const CONTACT_LINK_RX = /(iletisim|iletişim|contact|kontakt|bize-?ulas|ulasim|impressum|hakk[ıi]m[ıi]zda|about|kurumsal|corporate|unternehmen|nous-contacter|contacto|contatt|sat[ıi]s|sales|export|ihracat|bayi|dealer|subeler|şubeler|ofis|office|locations|where-to-buy|support|destek)/i;
    function discoverContactLinks(text, cleanDomain) {
      const site = baseDomain(cleanDomain);
      const found = new Map();
      const add = (href, label) => {
        const h = safeStr(href).trim();
        if (!h || /^(mailto:|tel:|javascript:|#|data:)/i.test(h)) return;
        let abs;
        try { abs = new URL(h, `https://${cleanDomain}/`); } catch (_) { return; }
        if (!/^https?:$/.test(abs.protocol)) return;
        if (baseDomain(abs.hostname) !== site) return;
        if (/\.(pdf|jpe?g|png|gif|svg|webp|zip|rar|docx?|xlsx?|mp4|css|js)$/i.test(abs.pathname)) return;
        const hay = abs.pathname + " " + safeStr(label);
        if (!CONTACT_LINK_RX.test(hay)) return;
        let score = 3;
        if (/(iletisim|iletişim|contact|kontakt|bize-?ulas)/i.test(hay)) score = 10;
        else if (/(impressum|ulasim)/i.test(hay)) score = 8;
        else if (/(hakk|about|kurumsal|corporate)/i.test(hay)) score = 5;
        score -= Math.min(4, Math.max(0, (abs.pathname.match(/\//g) || []).length - 1)) * 0.5;
        const key = abs.origin + abs.pathname.replace(/\/+$/, "");
        const prev = found.get(key);
        if (!prev || prev.score < score) found.set(key, { url: abs.origin + abs.pathname + (abs.search || ""), score });
      };
      for (const m of safeStr(text).matchAll(/<a\s[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) add(m[1], m[2].replace(/<[^>]+>/g, " "));
      for (const m of safeStr(text).matchAll(/\[([^\]]{0,80})\]\(([^)\s]+)\)/g)) add(m[2], m[1]);
      return Array.from(found.values()).sort((a, b) => b.score - a.score).map(x => x.url).slice(0, 6);
    }
    const DEFAULT_CONTACT_PATHS = [
      "/iletisim", "/contact", "/contact-us", "/bize-ulasin",
      "/en/contact", "/tr/iletisim", "/iletisim.html", "/contact.html",
      "/kontakt", "/impressum", "/hakkimizda", "/about", "/about-us", "/kurumsal",
      "/iletisim-bilgileri", "/iletisim.php", "/contact.php", "/bize-ulasin.html", "/tr/contact", "/en/contact-us",
      "/kurumsal/iletisim", "/sayfa/iletisim", "/hakkimizda.html", "/contact-us.html", "/tr/iletisim.html",
      "/index.php/iletisim", "/index.php/contact", "/bilgi/iletisim", "/iletisim/"
    ];
    async function fetchSiteEvidenceInner(cleanDomain) {
      const rawParts = [];
      const plainParts = [];
      const pages = [];
      const fetchedUrls = new Set();
      let contactUrl = "";
      const take = (label, r) => {
        rawParts.push(r.text.slice(0, 80000));
        plainParts.push(htmlToPlainText(r.text).slice(0, 30000));
        pages.push(label);
      };

      // 1) Ana sayfa: https -> www
      let home = null, homeUrl = "";
      for (const u of [`https://${cleanDomain}/`, `https://www.${cleanDomain}/`]) {
        if (state.stopRequested) break;
        home = await fetchPageSmart(u, 7000);
        if (home) { homeUrl = u; break; }
      }
      if (!home) return { fetched: false, pages: [], text: "", plain: "", contactUrl: "" };
      take("/", home);
      fetchedUrls.add(homeUrl.replace(/\/$/, ""));
      const origin = homeUrl.replace(/\/$/, "");

      // 2) İletişim sayfalarını ana sayfadaki linklerden keşfet + varsayılan yollar
      const discovered = discoverContactLinks(home.text, cleanDomain);
      const queue = [];
      const pushQ = u => { const k = u.replace(/\/$/, ""); if (!fetchedUrls.has(k) && !queue.includes(u)) queue.push(u); };
      discovered.forEach(pushQ);
      DEFAULT_CONTACT_PATHS.forEach(p => pushQ(origin + p));

      const runWave = async urls => {
        const res = await Promise.all(urls.map(u => fetchPageSmart(u, 6000)));
        res.forEach((r, i) => {
          fetchedUrls.add(urls[i].replace(/\/$/, ""));
          if (!r) return;
          take(urls[i], r);
          if (!contactUrl && /(iletisim|iletişim|contact|kontakt|bize|impressum)/i.test(urls[i])) contactUrl = urls[i];
        });
      };

      await runWave(queue.splice(0, 5));

      let ex = extractContactsFromRawContent(rawParts.join("\n"), cleanDomain);

      // HIZ: ana sayfa dolu + ayrı bir iletişim sayfası (adres/telefon içeren) açıldı ama '@' yok → site yalnızca iletişim formu kullanıyor;
      // 20+ boş istek atmadan bırak. (Tüm sayfalar ana sayfanın aynısıysa — JS sitesi — veya 404 ise bu kural işlemez, derin arama sürer.)
      const sigOf = t => htmlToPlainText(t).slice(0, 500).replace(/\s+/g, " ");
      const homeSig = sigOf(rawParts[0] || "");
      let realContactPages = 0;
      for (let i = 1; i < rawParts.length; i++) {
        const pl = plainParts[i] || "";
        if (pl.length > 200 && sigOf(rawParts[i]) !== homeSig && /(adres|address|telefon|phone|\btel\b|gsm|faks|fax)/i.test(pl) && !/(404|bulunamad|not found|sayfa mevcut değil)/i.test(pl.slice(0, 300))) realContactPages++;
      }
      const formOnly = (!ex || !ex.email) && (plainParts[0] || "").length > 1200 && realContactPages >= 1;

      // 3) E-posta hâlâ yoksa: ikinci dalga + sayfanın "diğer türde" (render / ham HTML) kopyası
      if ((!ex || !ex.email) && !formOnly && !state.stopRequested) {
        const altId = home.kind === "html" ? "jina" : "allorigins";
        const altProxy = SCRAPE_PROXIES.find(p => p.id === altId);
        const altPromise = proxyFetchOnce(altProxy, homeUrl, 9000);
        await runWave(queue.splice(0, 3));
        const alt = await altPromise;
        if (alt && alt.text) take("/ (alt)", alt);
        ex = extractContactsFromRawContent(rawParts.join("\n"), cleanDomain);
      }

      // 4) Hâlâ e-posta yoksa: site haritasından (sitemap.xml) iletişim sayfalarını bul + kalan yolları dene
      if ((!ex || !ex.email) && !formOnly && !state.stopRequested) {
        const sm = await fetchPageSmart(origin + "/sitemap.xml", 6000);
        const smUrls = [];
        if (sm && sm.text) {
          for (const m of String(sm.text).matchAll(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi)) {
            try {
              const u = new URL(m[1]);
              if (baseDomain(u.hostname) === baseDomain(cleanDomain) && CONTACT_LINK_RX.test(u.pathname) && !/\.(pdf|jpe?g|png|gif|webp|xml)$/i.test(u.pathname)) smUrls.push(u.origin + u.pathname);
            } catch (_) {}
          }
        }
        const more = [...smUrls.slice(0, 4), ...queue.splice(0, 5)].filter(u => !fetchedUrls.has(u.replace(/\/$/, "")));
        if (more.length) { await runWave(more.slice(0, 10)); ex = extractContactsFromRawContent(rawParts.join("\n"), cleanDomain); }
      }
      if (!contactUrl && discovered.length) contactUrl = discovered[0];

      return {
        fetched: true,
        pages,
        text: rawParts.join("\n").slice(0, 260000),
        plain: plainParts.join("\n").slice(0, 120000),
        contactUrl
      };
    }
    const NONCOMPANY_TLD_RX = /(^|\.)(k12|edu|gov|bel|pol|mil|tsk|av|dr|org)\.tr\.?$|(^|\.)(edu|gov|ac)\.[a-z]{2}\.?$|\.(edu|gov|mil)\.?$/i;
    const NONCOMPANY_HOST_RX = /(lisesi|liseleri|okulu|okullari|universitesi|yuksekokul|meslekliseleri|meslekiegitim|egitimkurum|kolej|dershane|belediye|valilik|kaymakamlik|muftuluk)/i;
    const NONCOMPANY_TEXT_RX = /\b(meslek(i)?( ve teknik)?( anadolu)? lise(si|leri)?|lisesi|liseleri|universite(si|leri)?|fakulte(si)?|yuksekokul(u)?|myo|okulu|okullari|egitim (merkezi|kurumu|kurslari|kursu)|kurs(u|lari)?|belediye(si)?|mudurlugu|valiligi|kaymakamligi|bakanligi|is ilani|is ilanlari|kariyer|staj|ders notlari|ogrenci|ogretmen|nedir|ne demek|wikipedia|haberleri|son dakika|vocational school|high school|university)\b/;
    const EDU_BODY_RX = /\b(okul(u|lar|lari)?|lise(si|leri)?|ogrenci(ler|lere)?|ogretmen(ler)?|mufredat|mezun(lar)?|sinif(lar)?|universite(si)?|fakulte(si)?|yuksekokul|dersler?|ogretim|students?|teachers?|curriculum|campus)\b/g;
    const LEGAL_FORM_RX = /\b(ltd|ltd sti|limited sirketi|anonim sirketi|a s|san ve tic|sanayi ve ticaret|sanayi ticaret|gmbh|llc|inc|co ltd|s r l|sdn bhd)\b/;
    const COMMERCE_WORDS = ["urunlerimiz", "urunler", "hizmetlerimiz", "teklif", "katalog", "siparis", "bayi", "distributor", "ihracat", "ithalat", "uretim", "imalat", "fabrika", "referanslar", "kalite belge", "iso 9001", "ce belgesi", "satis", "fiyat", "musteri", "products", "quote", "catalog", "manufactur", "supplier", "export", "import", "factory", "dealer", "wholesale", "toptan"];
    const JUNK_SUBSTR_RX = /haber(?!les)|news|gazete|dergi|magazin|sozluk|dictionary|forum|emlak|wiki|blog|converter|calculator|horoskop|download/i;
    const JUNK_WORD_RX = /\b(what is|nedir|ne demek|hesapla|hesap makinesi|haberleri|son dakika|forum|ilan|ilanlari|film|dizi|spor|rehber|rehberi|dizin|katalog|directory|domain|hosting|sozluk|anlami)\b/i;
    function countOccurrences(hay, k) {
      let c = 0, i = 0;
      while ((i = hay.indexOf(k, i)) !== -1) { c++; i += k.length; if (c > 60) break; }
      return c;
    }
    function assessSectorRelevance(base, companyName, domain, sector, country) {
      const raw = safeStr(base && (base.text || ""));
      const plain = safeStr(base && (base.plain || base.text));
      const hay = " " + normalizeForMatch(plain.slice(0, 80000)) + " ";
      const core = getCoreSectorKeywords(sector, country).map(normalizeForMatch).filter(k => k.length >= 3);
      const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw) || [])[1] || "";
      const desc = (/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(raw) || /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(raw) || [])[1] || "";
      const headNorm = " " + normalizeForMatch(title + " " + desc + " " + companyName + " " + safeStr(domain).replace(/\./g, " ")) + " ";
      const domNorm = normalizeForMatch(safeStr(domain));
      const junk = JUNK_SUBSTR_RX.test(domNorm.replace(/ /g, "")) || JUNK_WORD_RX.test(normalizeForMatch(title + " " + companyName));
      let hits = 0;
      core.forEach(k => { hits += countOccurrences(hay, k.length >= 5 ? k : " " + k); });
      const headHit = core.some(k => headNorm.includes(k));
      const sectorPts = (headHit ? 2 : 0) + (hits >= 10 ? 3 : hits >= 5 ? 2 : hits >= 2 ? 1 : 0);

      // Bu bir FİRMA sitesi mi? (yasal ünvan + ürün/hizmet/teklif/üretim dili) — okul/kamu/dernek sitelerini eler
      const bodyForCommerce = hay.slice(0, 60000);
      const legal = LEGAL_FORM_RX.test(headNorm) || LEGAL_FORM_RX.test(bodyForCommerce);
      let distinct = 0;
      COMMERCE_WORDS.forEach(w => { if (bodyForCommerce.includes(w)) distinct++; });
      const commercialPts = (legal ? 2 : 0) + (distinct >= 6 ? 2 : distinct >= 3 ? 1 : 0);
      const eduHits = (hay.slice(0, 40000).match(EDU_BODY_RX) || []).length;
      const nonCompany = NONCOMPANY_TLD_RX.test(safeStr(domain).toLowerCase()) || NONCOMPANY_HOST_RX.test(safeStr(domain).toLowerCase().replace(/[-.]/g, "")) || NONCOMPANY_TEXT_RX.test(normalizeForMatch(title + " " + desc + " " + companyName)) || eduHits >= 6 || (eduHits >= 3 && commercialPts < 3);
      return { pass: !junk && !nonCompany && sectorPts >= 3 && commercialPts >= 2, junk, nonCompany, hits, headHit, sectorPts, commercialPts, eduHits };
    }
return { setFetcher, safeStr, normalizeForMatch, htmlToPlainText, dirSlug, DIR_BASE, DIR_CATEGORIES, DIR_PROVINCES, DIR_BAD_HOST_RX, NONCOMPANY_NAME_RX, DIR_SLUG_STOP, dirTitleFromSlug, parseDirList, parseDirProfile, dirHostMatchesName, GUESS_LEGAL, GUESS_GENERIC, dirGuessDomains, dirNameCoreTokens, sanitizePhone, sanitizeEmail, sanitizeWebsite, isExampleDomain, extractRootDomain, baseDomain, FREE_EMAIL_PROVIDERS, COUNTRY_PHONE_RULES, evaluateCorporatePhone, extractContactsFromRawContent, deobfuscateContactText, decodeCfEmail, fixEmailTail, LEGAL_NAME_NOISE, GENERIC_SECTOR_WORDS, companyNameTokens, looksLikeParkedPage, looksLikeFetchError, checkCompanyIdentity, checkLocationMatchOnSite, CONTACT_LINK_RX, discoverContactLinks, DEFAULT_CONTACT_PATHS, fetchSiteEvidenceInner, NONCOMPANY_TLD_RX, NONCOMPANY_HOST_RX, NONCOMPANY_TEXT_RX, EDU_BODY_RX, LEGAL_FORM_RX, COMMERCE_WORDS, JUNK_SUBSTR_RX, JUNK_WORD_RX, countOccurrences, assessSectorRelevance };
})();


const E = process.env;
const BASE = (E.DIR_BASE || "https://www.firmasec.com").replace(/\/$/, "");
const PROVINCES = [ // [rehber adresi, görünen ad, alan kodu(ları)] — büyük sanayi/ticaret illerinden küçüğe doğru sıralı
  ["istanbul","İstanbul",["212","216"]],["kocaeli","Kocaeli",["262"]],["bursa","Bursa",["224"]],["izmir","İzmir",["232"]],["ankara","Ankara",["312"]],["gaziantep","Gaziantep",["342"]],["konya","Konya",["332"]],["adana","Adana",["322"]],["kayseri","Kayseri",["352"]],["tekirdag","Tekirdağ",["282"]],["sakarya","Sakarya",["264"]],["denizli","Denizli",["258"]],["manisa","Manisa",["236"]],["mersin","Mersin",["324"]],["antalya","Antalya",["242"]],["eskisehir","Eskişehir",["222"]],["balikesir","Balıkesir",["266"]],["hatay","Hatay",["326"]],["samsun","Samsun",["362"]],["trabzon","Trabzon",["462"]],["diyarbakir","Diyarbakır",["412"]],["sanliurfa","Şanlıurfa",["414"]],["malatya","Malatya",["422"]],["kahramanmaras","Kahramanmaraş",["344"]],["aydin","Aydın",["256"]],["mugla","Muğla",["252"]],["corum","Çorum",["364"]],["duzce","Düzce",["380"]],["yalova","Yalova",["226"]],["bilecik","Bilecik",["228"]],["usak","Uşak",["276"]],["kirklareli","Kırklareli",["288"]],["edirne","Edirne",["284"]],["canakkale","Çanakkale",["286"]],["zonguldak","Zonguldak",["372"]],["karabuk","Karabük",["370"]],["bolu","Bolu",["374"]],["afyonkarahisar","Afyonkarahisar",["272"]],["kutahya","Kütahya",["274"]],["isparta","Isparta",["246"]],["burdur","Burdur",["248"]],["nigde","Niğde",["388"]],["aksaray","Aksaray",["382"]],["karaman","Karaman",["338"]],["kirikkale","Kırıkkale",["318"]],["kirsehir","Kırşehir",["386"]],["nevsehir","Nevşehir",["384"]],["yozgat","Yozgat",["354"]],["sivas","Sivas",["346"]],["tokat","Tokat",["356"]],["amasya","Amasya",["358"]],["ordu","Ordu",["452"]],["giresun","Giresun",["454"]],["rize","Rize",["464"]],["artvin","Artvin",["466"]],["erzurum","Erzurum",["442"]],["erzincan","Erzincan",["446"]],["elazig","Elazığ",["424"]],["van","Van",["432"]],["batman","Batman",["488"]],["mardin","Mardin",["482"]],["osmaniye","Osmaniye",["328"]],["adiyaman","Adıyaman",["416"]],["kilis","Kilis",["348"]],["siirt","Siirt",["484"]],["bitlis","Bitlis",["434"]],["mus","Muş",["436"]],["bingol","Bingöl",["426"]],["tunceli","Tunceli",["428"]],["agri","Ağrı",["472"]],["kars","Kars",["474"]],["ardahan","Ardahan",["478"]],["igdir","Iğdır",["476"]],["hakkari","Hakkari",["438"]],["sirnak","Şırnak",["486"]],["gumushane","Gümüşhane",["456"]],["bayburt","Bayburt",["458"]],["kastamonu","Kastamonu",["366"]],["sinop","Sinop",["368"]],["bartin","Bartın",["378"]],["cankiri","Çankırı",["376"]]
];
const ALL_CITIES = PROVINCES.map(x => x[0]);
const CITIES = (() => {
  const raw = (E.CITIES || "istanbul").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (raw.includes("all") || raw.includes("hepsi")) return Array.from(new Set([...raw.filter(x => x !== "all" && x !== "hepsi"), ...ALL_CITIES]));
  return raw;
})();
const CACHE_DIR = E.CACHE_DIR || ".cache";
const SHARDS = Math.max(1, Number(E.SHARDS || 1)), SHARD = Math.max(0, Number(E.SHARD || 0));

// ---- İş birimleri: küçük il = 1 birim; çok büyük iller kategori gruplarına bölünür (her grup ayrı bilgisayarda taranabilir)
const GROUPS = {
  istanbul: [
    ["a", ["kd-makine", "kb-otomotiv", "kk-mobilya", "tt-kimya-plastik", "kr-metal", "zc-gida", "fy-dericilik-ayakkabi", "mr-ambalaj"], false],
    ["b", ["cy-tekstil-giyim", "bk-yapi-insaat", "rk-elektrik-elektronik", "tm-hirdavat", "tz-isitma-sogutma", "zf-enerji", "bf-tesisat", "fr-dekorasyon"], false],
    ["c", ["yt-saglik", "mb-bilgisayar-bilisim", "cz-tasima-lojistik", "bm-temizlik-hijyen", "mk-basim-yayin", "zb-guzellik-kozmetik", "cm-tarim-hayvancilik", "fz-denizcilik", "ty-madencilik-sondaj"], true]
  ],
  ankara: [
    ["a", ["kd-makine", "kb-otomotiv", "kk-mobilya", "tt-kimya-plastik", "kr-metal", "zc-gida", "fy-dericilik-ayakkabi", "mr-ambalaj", "cy-tekstil-giyim", "bk-yapi-insaat", "rk-elektrik-elektronik", "tm-hirdavat"], false],
    ["b", ["tz-isitma-sogutma", "zf-enerji", "bf-tesisat", "fr-dekorasyon", "yt-saglik", "mb-bilgisayar-bilisim", "cz-tasima-lojistik", "bm-temizlik-hijyen", "mk-basim-yayin", "zb-guzellik-kozmetik", "cm-tarim-hayvancilik", "fz-denizcilik", "ty-madencilik-sondaj"], true]
  ]
};
// yaklaşık firma sayısı (bin): işi bilgisayarlara dengeli dağıtmak için
const WEIGHT = { istanbul: 100, ankara: 64, izmir: 45, bursa: 30, antalya: 22, kocaeli: 20, konya: 18, gaziantep: 15, adana: 15, kayseri: 10.5, mersin: 9.4, tekirdag: 8, denizli: 7, hatay: 6.6, eskisehir: 6.2, sakarya: 6, manisa: 6, balikesir: 6, samsun: 6, diyarbakir: 5, sanliurfa: 3.7 };
function buildUnits(cities) {
  const units = [];
  for (const city of cities) {
    const w = WEIGHT[city] || 2;
    const g = GROUPS[city];
    if (g && !ONLY_CATS.length) for (const [tag, cats, genel] of g) units.push({ city, tag, cats, genel, w: w / g.length });
    else units.push({ city, tag: "", cats: null, genel: true, w });
  }
  units.forEach((u, i) => { u.order = i; u.id = u.city + (u.tag ? "." + u.tag : ""); });
  return units;
}
function assignUnits(units, n) { // en ağır birim en az yüklü bilgisayara (LPT)
  const load = Array(n).fill(0);
  for (const u of units.slice().sort((x, y) => y.w - x.w || x.order - y.order)) {
    let k = 0; for (let i = 1; i < n; i++) if (load[i] < load[k]) k = i;
    u.shard = k; load[k] += u.w;
  }
  return load;
}
const LIST_DAYS = Number(E.LIST_DAYS || 14);
const BUDGET_MS = Math.max(0.5, Number(E.BUDGET_MIN || 40)) * 60000;
const OUT = E.OUT_DIR || "data";
const WORKERS = Math.max(1, Number(E.WORKERS || 48));
const DIR_GAP = Math.max(20, Number(E.DIR_GAP_MS || 300)); // ≈ 3 istek/sn (rehber yavaşlarsa otomatik yavaşlar, düzelince hızlanır)
const MAX_FIRMS = Number(E.MAX_FIRMS || 0);
const MAX_LIST_PAGES = Number(E.MAX_LIST_PAGES || 450);
const REFRESH_DAYS = Number(E.REFRESH_DAYS || 45);
const REJECT_DAYS = Number(E.REJECT_DAYS || 30);
const PROXY_URL = E.PROXY_URL || "";
const ONLY_CATS = (E.ONLY_CATS || "").split(",").map(s => s.trim()).filter(Boolean);
const MOCK = E.MOCK_HOST || ""; // yalnızca test: tüm istekleri yerel sahte sunucuya yönlendirir

const T0 = Date.now();
const timeLeft = () => BUDGET_MS - (Date.now() - T0);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
const dayNum = () => Math.floor(Date.now() / 86400000);
const log = (...a) => console.log(`[${String(Math.round((Date.now() - T0) / 1000)).padStart(5)}s]`, ...a);

const CITY_NAMES = Object.fromEntries(PROVINCES.map(x => [x[0], x[1]]));
const cityName = c => CITY_NAMES[c] || (c.charAt(0).toUpperCase() + c.slice(1));
const areaRxCache = {};
function areaRx(c) { // şehrin telefon alan kodu (örn. Ankara 312) — site doğrulamasında şehir adı yoksa telefon alan kodu yeterli kanıt
  if (areaRxCache[c] !== undefined) return areaRxCache[c];
  const p = PROVINCES.find(x => x[0] === c);
  return (areaRxCache[c] = p ? new RegExp("(?:^|\\D)(?:\\+?90)?[\\s-]*0?\\(?(" + p[2].join("|") + ")\\)?[\\s)-]*\\d{3}") : null);
}
const CATS = Array.from(new Set(L.DIR_CATEGORIES.map(x => x[1]))).filter(c => !ONLY_CATS.length || ONLY_CATS.includes(c));

// ---------------------------------------------------------------- ağ katmanı
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
class Sem {
  constructor(n) { this.n = n; this.a = 0; this.q = []; }
  async acquire() { if (this.a < this.n) { this.a++; return; } await new Promise(r => this.q.push(r)); }
  release() { const nx = this.q.shift(); if (nx) nx(); else this.a--; }
}
const siteSem = new Sem(Number(E.SITE_CONC || 96));

function mockUrl(url) {
  const u = new URL(url);
  if (u.origin === new URL(BASE).origin) return `http://${MOCK}${u.pathname}${u.search}`;
  return `http://${MOCK}/__site/${u.host}${u.pathname}${u.search}`;
}

async function rawGet(url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(MOCK ? mockUrl(url) : url, {
      signal: ctl.signal, redirect: "follow",
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": "tr-TR,tr;q=0.9,en;q=0.7" }
    });
    const chunks = []; let total = 0;
    if (res.body) {
      const rd = res.body.getReader();
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        chunks.push(Buffer.from(value)); total += value.length;
        if (total > 700000) { try { await rd.cancel(); } catch (_) {} break; }
      }
    }
    return { status: res.status, buf: Buffer.concat(chunks), ct: res.headers.get("content-type") || "" };
  } catch (e) {
    const c = e && e.cause && (e.cause.code || e.cause.message);
    return { status: 0, err: String(c || e.code || e.name || e.message || "err") };
  } finally { clearTimeout(timer); }
}

function decodeBody(buf, ct) {
  let cs = (/charset=["']?([\w-]+)/i.exec(ct || "") || [])[1];
  if (!cs) cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4000).toString("latin1")) || [])[1];
  try { return new TextDecoder((cs || "utf-8").toLowerCase()).decode(buf); } catch (_) { return buf.toString("utf8"); }
}

// Firma sitelerinden sayfa (lib.mjs içindeki kazıma kodu bunu kullanır)
const siteStat = {};
const siteStatTxt = () => Object.entries(siteStat).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ":" + v).join(" ");
async function sitePage(url, ms = 7000) {
  await siteSem.acquire();
  try {
    let r = await rawGet(url, ms);
    { const k = r.status || (r.err ? "hata" : 0); siteStat[k] = (siteStat[k] || 0) + 1; }
    if (r.status === 0 && /^https:/i.test(url) && /CERT|SSL|TLS|EPROTO|HOSTNAME|ALTNAME|SELF_SIGNED|UNABLE_TO/i.test(r.err || "")) r = await rawGet(url.replace(/^https:/i, "http:"), ms);
    if (r.status >= 200 && r.status < 300 && r.buf.length > 0) {
      const text = decodeBody(r.buf, r.ct);
      if (text.trim()) return { text, kind: "html" };
    }
    return null;
  } finally { siteSem.release(); }
}
L.setFetcher(sitePage);

// Rehber istekleri: tek kapıdan, uyarlanır hızla (engellenirse yavaşlar, düzelince hızlanır)
const dir = { gap: DIR_GAP, next: 0, pauseUntil: 0, okStreak: 0, fails: 0, okTotal: 0, lastOk: Date.now(), viaProxy: false, blockedLogged: 0, lastSlow: 0, blocked: false };
async function dirGate() {
  const now = Date.now();
  const at = Math.max(now, dir.next, dir.pauseUntil);
  dir.next = at + dir.gap;
  if (at > now) await sleep(at - now);
}
async function dirFetch(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (timeLeft() < 5000 || dir.blocked) return { status: 0, text: "" };
    await dirGate();
    let r;
    if (dir.viaProxy && PROXY_URL) {
      r = await rawGet(`${PROXY_URL}?url=${encodeURIComponent(url)}`, 20000);
      if (r.status === 422) {
        const body = r.buf.toString("utf8");
        if (/target_error (404|410)/.test(body)) return { status: 404, text: "" };
        r = { status: 502 };
      }
    } else r = await rawGet(url, 15000);
    if (r.status >= 200 && r.status < 300 && r.buf && r.buf.length) {
      dir.okStreak++; dir.okTotal++; dir.fails = 0; dir.lastOk = Date.now();
      if (dir.okStreak >= 12 && dir.gap > DIR_GAP) { dir.gap = Math.max(DIR_GAP, Math.round(dir.gap * 0.8)); dir.okStreak = 0; }
      return { status: 200, text: decodeBody(r.buf, r.ct) };
    }
    if (r.status === 404 || r.status === 410) return { status: 404, text: "" };
    // 403/429/5xx/zaman aşımı: yavaşla, bekle, yeniden dene
    dir.okStreak = 0; dir.fails++;
    { // aynı anda uçuştaki isteklerin hepsi zaman aşımına uğrarsa hızı tek sefer yavaşlat (4 sn'de bir en çok)
      const t = Date.now();
      if (t - dir.lastSlow > 4000) {
        dir.lastSlow = t;
        dir.gap = Math.min(2500, Math.round(dir.gap * 1.6));
        dir.pauseUntil = Math.max(dir.pauseUntil, t + Math.min(20000, 2000 * (attempt + 1)));
      }
    }
    if (dir.blockedLogged++ < 12) log(`rehber yanıtı ${r.status || r.err} (${url.replace(BASE, "")}) — hız ${dir.gap} ms/istek, bekleniyor`);
    if (!dir.viaProxy && PROXY_URL && dir.okTotal === 0 && dir.fails >= 6) { dir.viaProxy = true; dir.fails = 0; dir.gap = Math.max(dir.gap, 400); log("rehber doğrudan engelliyor → PROXY_URL üzerinden denenecek"); }
    const limit = dir.okTotal === 0 ? 6 : 40; // hiç yanıt alınamıyorsa çabuk vazgeç; arada engellenirse sonraki tura bırak
    const stale = dir.okTotal === 0 || Date.now() - dir.lastOk > 90000; // kısa takılmalarda (çok işçi aynı anda zaman aşımına uğrar) turu bırakma; 90 sn hiç yanıt yoksa bırak
    if (dir.fails >= limit && stale && !dir.blocked) { dir.blocked = true; log(`rehber art arda ${dir.fails} istekte yanıt vermedi → bu tur durduruluyor`); }
  }
  return { status: 0, text: "" };
}

// DNS
const resolver = new dns.Resolver({ timeout: 3000, tries: 2 });
if (!MOCK) { try { resolver.setServers(["1.1.1.1", "8.8.8.8", "9.9.9.9"]); } catch (_) {} }
const dnsCache = new Map();
const dnsSem = new Sem(64);
async function dnsTry(fn) {
  try { const r = await fn(); return Array.isArray(r) ? r.length > 0 : Boolean(r); }
  catch (e) { return (e && (e.code === "ENOTFOUND" || e.code === "ENODATA" || e.code === "NXDOMAIN")) ? false : null; }
}
async function hostExists(host) {
  if (dnsCache.has(host)) return dnsCache.get(host);
  await dnsSem.acquire();
  let res;
  try {
    if (MOCK) {
      const r = await rawGet(`${BASE}/__dns/${host}`, 4000);
      res = r.status === 200;
    } else {
      res = await dnsTry(() => resolver.resolve4(host));
      if (res === false) { const v6 = await dnsTry(() => resolver.resolve6(host)); if (v6 === true) res = true; else { const cn = await dnsTry(() => resolver.resolveCname(host)); if (cn === true) res = true; } }
      if (res === null) { await sleep(400); res = await dnsTry(() => resolver.resolve4(host)); }
    }
  } finally { dnsSem.release(); }
  dnsCache.set(host, res);
  return res;
}
const mxCache = new Map();
async function mailDomainOk(d) {
  if (mxCache.has(d)) return mxCache.get(d);
  await dnsSem.acquire();
  let ok = true;
  try {
    if (MOCK) { const r = await rawGet(`${BASE}/__mx/${d}`, 4000); ok = r.status === 200; }
    else {
      const mx = await dnsTry(() => resolver.resolveMx(d));
      if (mx === true) ok = true;
      else if (mx === false) { const a = await dnsTry(() => resolver.resolve4(d)); ok = a !== false; } // MX yoksa A kaydına düşer (RFC 5321)
      else ok = true; // bilinmiyor → eleme
    }
  } finally { dnsSem.release(); }
  mxCache.set(d, ok);
  return ok;
}

// ---------------------------------------------------------------- depolama
const dataDir = c => path.join(OUT, c);
const loadJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { return d; } };
function writeJson(f, obj) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(obj)); fs.renameSync(tmp, f); }

class Store {
  constructor(unit) {
    this.unit = unit; this.city = unit.city;
    const d = dataDir(unit.city);
    this.stateFile = path.join(d, unit.tag ? `state.${unit.tag}.json` : "state.json");
    this.state = loadJson(this.stateFile, { v: 1, firms: {} });
    // diğer birimlerin (aynı şehrin başka kategori grupları) durum dosyaları: yalnızca okunur
    this.peer = {};
    for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) {
      if (!/^state(\.[a-z0-9]+)?\.json$/.test(f) || path.join(d, f) === this.stateFile) continue;
      const pj = loadJson(path.join(d, f), null);
      if (!pj || !pj.firms) continue;
      for (const [code, e] of Object.entries(pj.firms)) { const o = this.peer[code]; if (!o || e[0] > o[0]) this.peer[code] = e; }
    }
    this.shards = new Map(); // cat -> Map(code -> lead)  (yalnızca bu birimin kategorileri)
    this.dirty = new Set();
    for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) {
      if (!f.endsWith(".json") || /^(state|meta)(\.|$)/.test(f)) continue;
      const cat = f.replace(/\.json$/, "");
      if (unit.cats && !unit.cats.includes(cat) && !(unit.genel && cat === "genel")) continue;
      const j = loadJson(path.join(d, f), null);
      if (!j || !Array.isArray(j.leads)) continue;
      const m = new Map(); j.leads.forEach(x => m.set(x.id, x));
      this.shards.set(cat, m);
    }
    this.stats = { listed: 0, ok: 0, rej: {}, failed: 0, processed: 0 };
  }
  entry(code) {
    const a = this.state.firms[code], b = this.peer[code];
    return !a ? b : !b ? a : (b[0] > a[0] ? b : a);
  }
  needs(code) {
    const e = this.entry(code);
    if (!e) return true;
    const age = dayNum() - e[0];
    if (e[1] === "ok") return age >= REFRESH_DAYS;
    if (e[1] === "gone" || e[1] === "noncompany") return age >= 180;
    if ((e[1] === "nosite" || e[1] === "nolink") && (e[2] || 0) < GUESS_VER) return true; // eşleştirme kuralı iyileşti: eski "site yok" kararlarını yeniden dene
    return age >= REJECT_DAYS;
  }
  mark(code, status) { this.state.firms[code] = (status === "nosite" || status === "nolink") ? [dayNum(), status, GUESS_VER] : [dayNum(), status]; }
  putLead(cat, lead) {
    // aynı firma başka kategoride kayıtlıysa temizle
    for (const [c, m] of this.shards) if (c !== cat && m.delete(lead.id)) this.dirty.add(c);
    if (!this.shards.has(cat)) this.shards.set(cat, new Map());
    this.shards.get(cat).set(lead.id, lead); this.dirty.add(cat);
  }
  dropLead(code) { for (const [c, m] of this.shards) if (m.delete(code)) this.dirty.add(c); }
  flush(extra = {}) {
    const d = dataDir(this.city);
    for (const cat of this.dirty) {
      const m = this.shards.get(cat);
      if (!m || !m.size) { try { fs.unlinkSync(path.join(d, cat + ".json")); } catch (_) {} continue; }
      const leads = Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name, "tr"));
      writeJson(path.join(d, cat + ".json"), { city: this.city, cat, updatedAt: new Date().toISOString(), count: leads.length, leads });
    }
    this.dirty.clear();
    writeJson(this.stateFile, this.state);
    // meta.json: diskteki tüm kategori dosyalarından (başka bilgisayarların yazdıkları dahil) yeniden hesaplanır
    const cats = {}; let total = 0;
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith(".json") || /^(state|meta)(\.|$)/.test(f)) continue;
      const mine = this.shards.get(f.replace(/\.json$/, ""));
      let n;
      if (mine) n = mine.size; else { const j = loadJson(path.join(d, f), null); n = j && Array.isArray(j.leads) ? j.leads.length : 0; }
      if (n) { cats[f.replace(/\.json$/, "")] = n; total += n; }
    }
    writeJson(path.join(d, "meta.json"), { city: this.city, cityName: cityName(this.city), updatedAt: new Date().toISOString(), total, cats, firmsSeen: Object.keys(this.state.firms).length, ...extra });
  }
}

// ---------------------------------------------------------------- rehber listeleme
// Liste önbelleği: şehrin tüm firma kartları + her kaynağın (kategori) hangi sayfaya kadar okunduğu.
// Tur süresi dolarsa kaldığı sayfadan sonraki turda devam eder (listeyi baştan okumaz).
const packCard = c => [c.code, c.slug, c.name, c.cat, L.safeStr(c.winNorm).slice(0, 160)];
const unpackCard = a => ({ code: a[0], slug: a[1], name: a[2], cat: a[3], winNorm: a[4], url: `${BASE}/firma/${a[0]}-${a[1]}` });
const listCacheFile = unit => path.join(CACHE_DIR, unit.id + ".list.json");
const LIST_CONC = Math.max(1, Number(E.LIST_CONC || 6));
const LIST_SHARE = Math.min(0.9, Math.max(0.1, Number(E.LIST_SHARE || 0.5))); // turun en çok bu kadarı liste okumaya

function loadListCache(unit, persist) {
  const c = persist ? loadJson(listCacheFile(unit), null) : null;
  if (c && c.sources && Array.isArray(c.cards) && dayNum() - c.listedAt < LIST_DAYS) {
    const cards = new Map(); for (const a of c.cards) cards.set(a[0], unpackCard(a));
    return { listedAt: c.listedAt, sources: c.sources, cards, fromCache: true };
  }
  return { listedAt: dayNum(), sources: {}, cards: new Map(), fromCache: false };
}
function saveListCache(unit, cache) {
  try { writeJson(listCacheFile(unit), { listedAt: cache.listedAt, sources: cache.sources, cards: Array.from(cache.cards.values()).map(packCard) }); } catch (_) {}
}

async function listCity(unit, store, cache, persist) {
  const city = unit.city, full = persist;
  const sources = CATS.filter(c => !unit.cats || unit.cats.includes(c)).map(c => ({ key: c, cat: c, urlOf: p => `${BASE}/firmalar/${c}/${city}${p > 1 ? "/" + p : ""}` }));
  if (full && unit.genel) sources.push({ key: "genel", cat: "genel", urlOf: p => `${BASE}/firmalar/${city}${p > 1 ? "/" + p : ""}` });
  const todo = sources.filter(src => !(cache.sources[src.key] && cache.sources[src.key].done));
  const listDeadline = Date.now() + Math.max(60000, (timeLeft() - 120000) * LIST_SHARE);
  const add = (list, cat) => {
    let n = 0;
    for (const c of list) {
      const have = cache.cards.get(c.code);
      if (!have) { cache.cards.set(c.code, { ...c, cat }); n++; }
      else if (have.cat === "genel" && cat !== "genel") have.cat = cat; // belirli sektör, kategorisiz listeden önceliklidir
    }
    return n;
  };
  let failed = false, lastSave = Date.now();
  const crawlSource = async src => {
    const prog = cache.sources[src.key] || (cache.sources[src.key] = { page: 0, done: false, prevFirst: "" });
    let added = 0; const p0 = prog.page;
    for (let page = prog.page + 1; ; page++) {
      if (page > MAX_LIST_PAGES) { prog.done = true; break; }
      if (timeLeft() < 30000 || Date.now() > listDeadline || dir.blocked) { failed = true; break; }
      const r = await dirFetch(src.urlOf(page));
      if (r.status === 404) { prog.done = true; break; }
      if (r.status !== 200) { failed = true; log(`  ! ${src.key}: sayfa ${page} alınamadı — sonraki turda buradan devam edilecek`); break; }
      const list = L.parseDirList(r.text);
      if (!list.length) { prog.done = true; break; }
      if (list[0].code === prog.prevFirst) { prog.done = true; break; } // sayfa tekrarı = liste sonu
      prog.prevFirst = list[0].code; prog.page = page;
      added += add(list, src.cat);
      if (Date.now() - lastSave > 60000) { lastSave = Date.now(); if (persist) saveListCache(unit, cache); }
    }
    log(`liste ${src.key}: ${prog.done ? "bitti" : "yarım (sayfa " + prog.page + ")"} • +${added} firma • ${prog.page - p0} sayfa`);
    if (persist) saveListCache(unit, cache);
  };
  const q = todo.slice();
  await Promise.all(Array.from({ length: Math.min(LIST_CONC, q.length) }, async () => { for (let src; (src = q.shift());) await crawlSource(src); }));
  const complete = sources.every(src => cache.sources[src.key] && cache.sources[src.key].done);
  store.stats.listed = cache.cards.size;
  if (persist) saveListCache(unit, cache);
  return { complete, failed };
}

// ---------------------------------------------------------------- firma işleme
async function scrapeSite(host) {
  const base = await Promise.race([
    L.fetchSiteEvidenceInner(host),
    new Promise(r => setTimeout(() => r({ fetched: false, text: "", plain: "", pages: [] }), 45000))
  ]);
  return base && base.fetched ? base : null;
}

// Kural sürümü: eşleştirme kuralları iyileştiğinde eski "siteyok" kararları yeniden denenir
const GUESS_VER = 2;
const GS = { nohost: 0, nodns: 0, nohome: 0, unver: 0, found: 0, foundFull: 0 };
let gsSample = 0, deadSample = 0;
// Uygulamadaki dirGuessDomains + ek adaylar: marka+sektör sözcüğü (akdeniz+isi), ilk iki sözcük, kısa adlar, .org
function guessHosts(name) {
  const base = L.dirGuessDomains(name);
  const toks = L.normalizeForMatch(name).split(" ").filter(t => /^[a-z0-9]+$/.test(t) && t.length >= 2 && !L.GUESS_LEGAL.has(t));
  const core = toks.filter(t => !L.GUESS_GENERIC.has(t));
  if (!core.length) return base;
  const gen = toks.filter(t => L.GUESS_GENERIC.has(t));
  const v = [];
  const add = x => { if (x && x.length >= 4 && x.length <= 30 && !v.includes(x)) v.push(x); };
  add(core.join(""));
  if (core.length > 1) add(core.slice(0, 2).join(""));
  add(core[0]);
  gen.slice(0, 3).forEach(g => add(core[0] + g));
  if (toks.length >= 2 && toks.length <= 4) add(toks.join("-"));
  const out = [...base];
  for (const x of v.slice(0, 6)) for (const tld of [".com", ".com.tr", ".net", ".org"]) { const h = x + tld; if (!out.includes(h)) out.push(h); }
  return out.slice(0, 14);
}

async function resolveGuess(name, phone, city) {
  const hosts = guessHosts(name);
  if (!hosts.length) { GS.nohost++; return null; }
  const phone10 = L.safeStr(phone).replace(/\D/g, "").slice(-10);
  const coreToks = L.dirNameCoreTokens(name);
  const ex = await Promise.all(hosts.map(h => hostExists(h)));
  const live = hosts.filter((h, i) => ex[i] === true).slice(0, 4);
  const sample = (why) => { if (++gsSample % 120 === 0) log(`   örnek (${why}): "${clip(name, 60)}" → denenen: ${hosts.slice(0, 5).join(", ")}${live.length ? " • var olanlar: " + live.join(", ") : ""}`); };
  if (!live.length) { GS.nodns++; sample("alan adı yok"); return null; }
  const homes = await Promise.all(live.map(h => sitePage("https://" + h + "/", 8000)));
  if (!homes.some(h => h && h.text)) { GS.nohome++; sample("ana sayfa açılmadı"); return null; }
  let sawCandidate = false;
  for (let i = 0; i < live.length; i++) {
    const home = homes[i];
    if (!home || !home.text) continue;
    const raw = home.text, plain = L.htmlToPlainText(raw);
    const phoneMatch = phone10.length === 10 && raw.replace(/\D+/g, "").includes(phone10);
    let head = ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw) || [])[1] || "") + " " + ((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(raw) || [])[1] || "") + " " + ((/property=["']og:site_name["'][^>]*content=["']([^"']*)/i.exec(raw) || [])[1] || "");
    if (!head.trim()) head = plain.slice(0, 300);
    const headJ = L.normalizeForMatch(L.htmlToPlainText(head)).replace(/ /g, "");
    const nameInHead = coreToks.length > 0 && coreToks.every(t => headJ.includes(t));
    const locOk = L.checkLocationMatchOnSite(plain, "Türkiye", cityName(city)) === true;
    const istPhone = Boolean(areaRx(city) && areaRx(city).test(plain)); // şehrin alan kodu (İstanbul 212/216, Ankara 312 ...)
    if (phoneMatch || (nameInHead && (locOk || istPhone))) {
      const site = await scrapeSite(live[i]);
      if (!site) continue;
      const idOk = L.checkCompanyIdentity(name, site.plain || site.text);
      if (idOk !== false || phoneMatch) { GS.found++; return { host: live[i], site, by: phoneMatch ? "telefon" : "ad+şehir" }; }
      continue;
    }
    // Ana sayfada şehir/telefon yok ama başlıkta firma adı VE alan adı firma adına benziyor: tüm siteyi (iletişim sayfası dahil) tarayıp doğrula
    if (nameInHead && L.dirHostMatchesName(live[i], name)) {
      sawCandidate = true;
      const site = await scrapeSite(live[i]);
      if (!site) continue;
      const full = site.plain || site.text;
      const digits = L.safeStr(site.text).replace(/\D+/g, "");
      const ok = (phone10.length === 10 && digits.includes(phone10)) || L.checkLocationMatchOnSite(full, "Türkiye", cityName(city)) === true || Boolean(areaRx(city) && areaRx(city).test(full));
      if (!ok) continue;
      const idOk = L.checkCompanyIdentity(name, full);
      if (idOk !== false) { GS.found++; GS.foundFull++; return { host: live[i], site, by: "ad+site" }; }
    }
  }
  GS.unver++; sample(sawCandidate ? "tüm site tarandı, şehir/telefon doğrulanamadı" : "ad uyuşmadı");
  return null;
}

const clip = (s, n) => L.safeStr(s).replace(/\s+/g, " ").trim().slice(0, n);

async function processCard(card, city, store) {
  const code = card.code;
  const cn = cityName(city);
  const prof = await dirFetch(card.url);
  if (prof.status === 404) return { status: "gone" };
  if (prof.status !== 200) return { status: "retry", why: "profil alınamadı" };
  const info = L.parseDirProfile(prof.text);
  const name = clip(info.name || card.name, 120);
  if (!name) return { status: "noncompany" };
  if (L.NONCOMPANY_NAME_RX.test(" " + L.normalizeForMatch(name) + " ")) return { status: "noncompany" };
  const dirPhone = L.sanitizePhone(info.phone);

  let web = L.sanitizeWebsite(info.website);
  if (web) { const hh = L.extractRootDomain(web); if (!hh || L.DIR_BAD_HOST_RX.test(hh)) web = ""; }

  let site = null, host = "", guessed = false, byPhone = false;
  if (web) {
    host = L.extractRootDomain(web);
    if ((await hostExists(host)) === false && (await hostExists("www." + host)) !== true) { if (++deadSample % 60 === 0) log(`   örnek (rehberdeki site kapalı): "${clip(name, 60)}" → ${host}`); return { status: "deadsite" }; }
    site = await scrapeSite(host);
    if (!site) return { status: "sitefail" }; // rehberde web sitesi yazılı ama sayfa okunamadı (kapalı / bot engeli / zaman aşımı)
  } else {
    const g = await resolveGuess(name, dirPhone, city);
    if (!g) return { status: "nolink" }; // rehberde web sitesi yok ve alan adı tahmini de tutmadı
    host = g.host; site = g.site; guessed = true; byPhone = g.by === "telefon";
  }

  const plain = site.plain || site.text;
  const identityOk = L.checkCompanyIdentity(name, plain);
  const locationOk = L.checkLocationMatchOnSite(plain, "Türkiye", cn);
  const rel = L.assessSectorRelevance({ text: site.text, plain: site.plain }, name, host, "", "Türkiye");
  if (rel.nonCompany || rel.junk) return { status: "noncompany" };
  if (identityOk === false && !byPhone && !L.dirHostMatchesName(host, name)) return { status: "mismatch" };
  if (locationOk === false) return { status: "wrongcity" };

  const ex = L.extractContactsFromRawContent(site.text, host, "Türkiye");
  if (!ex || !ex.email) return { status: "noemail" };
  // Alıcı alan adı posta alabiliyor mu? (MX/A yoksa o e-posta kesin ulaşmaz)
  const goodEmails = [];
  for (const em of (ex.allEmails && ex.allEmails.length ? ex.allEmails : [ex.email])) {
    const d = em.split("@")[1] || "";
    if (d && await mailDomainOk(d)) goodEmails.push(em);
  }
  if (!goodEmails.length) return { status: "noemail" };
  const email = goodEmails.includes(ex.email) ? ex.email : goodEmails[0];
  const emailKind = email === ex.email ? ex.emailKind : (L.baseDomain(email.split("@")[1]) === L.baseDomain(host) ? "domain" : "other");
  // Doğruluk: site firma adını doğrulamıyorsa yalnızca sitenin KENDİ alan adındaki e-posta kabul edilir;
  // sitenin alan adından farklı (ajans/başka firma olabilir) e-posta ancak site firma adıyla doğrulandıysa kabul edilir.
  if (emailKind === "other" && identityOk !== true) return { status: "noemail" };
  if (emailKind === "free" && identityOk === false) return { status: "noemail" };

  const raw = site.text;
  const title = clip(L.htmlToPlainText((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw) || [])[1] || ""), 120);
  const desc = clip((/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(raw) || /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(raw) || [])[1] || "", 200);
  const phones = Array.from(new Set([...(dirPhone ? [dirPhone] : []), ...(ex.allPhones || [])])).slice(0, 5);

  return {
    status: "ok",
    lead: {
      id: code, name, cat: card.cat, city,
      dirUrl: card.url,
      website: host,
      email, allEmails: goodEmails.slice(0, 6), emailKind,
      phone: ex.phone || dirPhone || "", dirPhone, allPhones: phones,
      whatsapp: ex.whatsapp || "", address: clip(ex.address, 220),
      linkedin: ex.linkedin || "", instagram: ex.instagram || "", decisionMaker: clip(ex.decisionMaker, 90),
      contactUrl: site.contactUrl || "", pagesScanned: (site.pages || []).length,
      guessed, identityOk, locationOk,
      tags: clip(card.winNorm, 160), title, desc,
      verifiedAt: today()
    }
  };
}

// ---------------------------------------------------------------- ana akış
async function runCity(unit) {
  const city = unit.city;
  const full = !MAX_FIRMS && !ONLY_CATS.length;
  // Tamamlanmış şehri (listesi yakın zamanda çekilmiş, işlenecek kalmamış) hiç uğraşmadan atla
  const st0 = loadJson(path.join(dataDir(city), unit.tag ? `state.${unit.tag}.json` : "state.json"), null);
  if (full && st0 && st0.doneAt && dayNum() - st0.doneAt < LIST_DAYS) { log(`${cityName(city)}${unit.tag ? " (" + unit.tag + ")" : ""}: tamamlanmış (${dayNum() - st0.doneAt} gün önce) — atlandı`); return { code: 0 }; }

  const store = new Store(unit);
  log(`=== ${cityName(city)}${unit.tag ? " (grup " + unit.tag + ")" : ""} === (kayıtlı: ${Array.from(store.shards.values()).reduce((a, m) => a + m.size, 0)} firma, işlenmiş: ${Object.keys(store.state.firms).length})`);

  const cache = loadListCache(unit, full);
  if (cache.fromCache) log(`liste önbellekten alındı: ${cache.cards.size} firma, ${Object.values(cache.sources).filter(x => x.done).length} kaynak tamam`);
  const t0 = Date.now();
  const { complete } = await listCity(unit, store, cache, full);
  log(`listeleme ${Math.round((Date.now() - t0) / 1000)} sn sürdü: ${cache.cards.size} firma ${complete ? "(liste tamam)" : "(liste yarım, sonraki turda sürecek)"}`);
  if (!cache.cards.size) {
    log("HİÇ firma listelenemedi — " + (dir.okTotal === 0 ? "rehber bu sunucudan erişilemiyor olabilir." : "bu şehirde kayıt yok ya da liste alınamadı."));
    if (dir.okTotal === 0 || dir.blocked) return { code: dir.okTotal === 0 ? 2 : 10 };
    return { code: complete ? 0 : 10 };
  }
  if (dir.blocked) log("uyarı: liste eksik kaldı (rehber yanıt vermedi)");
  const cards = Array.from(cache.cards.values());
  // Kategorileri dengeli işle: her kategoriden sırayla (ilk çalıştırmada bile her sektör kısa sürede sonuç versin)
  const byCat = new Map();
  for (const c of cards) { if (!store.needs(c.code)) continue; c.recheck = Boolean(store.entry(c.code)); if (!byCat.has(c.cat)) byCat.set(c.cat, []); byCat.get(c.cat).push(c); }
  for (const arr of byCat.values()) arr.sort((a, b) => Number(a.recheck) - Number(b.recheck)); // yeni firmalar önce; kural iyileşince yeniden denenen eski kararlar sona
  const queue = [];
  for (let i = 0; ; i++) { let any = false; for (const arr of byCat.values()) if (i < arr.length) { queue.push(arr[i]); any = true; } if (!any) break; }
  const pending = MAX_FIRMS ? queue.slice(0, MAX_FIRMS) : queue;
  log(`listelenen: ${cards.length} firma • işlenecek: ${pending.length}`);

  let idx = 0, done = 0, lastFlush = Date.now(), lastLog = Date.now();
  const stat = { ok: 0, retry: 0 }; const rej = {};
  const worker = async () => {
    while (timeLeft() > 70000 && !dir.blocked) {
      const card = pending[idx++];
      if (!card) return;
      let res;
      try { res = await processCard(card, city, store); }
      catch (e) { res = { status: "retry", why: String(e && e.message || e).slice(0, 80) }; }
      done++;
      if (res.status === "ok") { store.putLead(card.cat, res.lead); store.mark(card.code, "ok"); stat.ok++; }
      else if (res.status === "retry") { stat.retry++; }
      else { store.dropLead(card.code); store.mark(card.code, res.status); rej[res.status] = (rej[res.status] || 0) + 1; }
      if (Date.now() - lastLog > 30000) {
        lastLog = Date.now();
        log(`${cityName(city)}: işlenen ${done}/${pending.length} • bulunan ${stat.ok} • elenen ${Object.entries(rej).map(([k, v]) => k + ":" + v).join(" ")} • tekrar denenecek ${stat.retry} • siteyok ayrıntı[alan adı yok ${GS.nodns}, sayfa açılmadı ${GS.nohome}, doğrulanamadı ${GS.unver}; bulunan ${GS.found} (tüm-site ${GS.foundFull})] • site yanıtları ${siteStatTxt()} • rehber ${dir.gap}ms/istek`);
      }
      if (Date.now() - lastFlush > 120000) { lastFlush = Date.now(); store.flush({ pending: pending.length - done }); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, Math.max(1, pending.length)) }, worker));
  const remaining = Math.max(0, pending.length - Math.min(idx, pending.length)) + stat.retry;
  if (full && complete && remaining === 0 && !dir.blocked) { store.state.doneAt = dayNum(); try { fs.unlinkSync(listCacheFile(unit)); } catch (_) {} } else delete store.state.doneAt;
  store.flush({ pending: remaining, lastRun: { found: stat.ok, rejected: rej, retry: stat.retry } });
  const total = Array.from(store.shards.values()).reduce((a, m) => a + m.size, 0);
  log(`${cityName(city)} bitti: bu turda +${stat.ok} • toplam kayıt ${total} • elenen ${JSON.stringify(rej)} • siteyok ayrıntı[alan adı yok ${GS.nodns}, sayfa açılmadı ${GS.nohome}, doğrulanamadı ${GS.unver}; bulunan ${GS.found} (tüm-site ${GS.foundFull})] • kalan ${remaining}`);
  return { code: dir.blocked && dir.okTotal === 0 ? 2 : (remaining > 0 || !complete || dir.blocked ? 10 : 0) };
}

let worst = 0;
const ALL_UNITS = buildUnits(CITIES);
if (SHARDS > 1) { const load = assignUnits(ALL_UNITS, SHARDS); log(`paralel tarama: ${SHARDS} bilgisayar, bu bilgisayar #${SHARD} (iş yükü ${load.map(x => Math.round(x)).join("/")})`); }
const MY_UNITS = SHARDS > 1 ? ALL_UNITS.filter(u => u.shard === SHARD) : ALL_UNITS;
log(`bu bilgisayarın işleri: ${MY_UNITS.length ? MY_UNITS.map(u => u.id).join(", ") : "(yok)"}`);
for (const unit of MY_UNITS) {
  if (timeLeft() < 120000) { worst = Math.max(worst, 10); break; }
  const r = await runCity(unit);
  if (r.code === 2) { worst = 2; break; }
  if (r.code === 10) worst = Math.max(worst, 10);
  if (dir.blocked) { worst = Math.max(worst, 10); break; }
}
log(worst === 0 ? "TÜM firmalar işlendi." : worst === 2 ? "REHBER ERİŞİMİ ENGELLİ." : "Süre doldu; sonraki turda devam edilecek.");
process.exit(worst);
