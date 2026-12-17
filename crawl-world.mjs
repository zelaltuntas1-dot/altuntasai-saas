// =====================================================================================================
// AltuntasAI Growth OS — DÜNYA lead veri tabanı tarayıcısı (Türkiye dışındaki ülkeler)
// Kaynak: OpenStreetMap (Nominatim + Overpass) → firma adı, web sitesi, e-posta, telefon, adres etiketleri
//         + firmanın KENDİ web sitesinden e-posta/telefon kazıma (uygulamadaki kazıma kodunun birebir kopyası)
// Çıktı : data/world/<ülke>/<şehir>.json  +  data/world/<ülke>/meta.json   (uygulama bunları okur)
// Çalıştırma: GitHub Actions (.github/workflows/world-db.yml). Elle: node crawl-world.mjs
// Ortam değişkenleri: COUNTRIES (all | "Almanya,Fransa"), SHARD/SHARDS, BUDGET_MIN, WORKERS, ONLY_CITIES, OUT_DIR ...
// Çıkış kodu: 0 = hepsi bitti, 10 = devam edecek iş var (workflow bir sonraki turu çalıştırır)
// =====================================================================================================
import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
import { spawn } from "node:child_process";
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
        let cleaned = rawP.trim().replace(/^[^\d+]+|[^\d]+$/g, "");
        if (/^(\+|00)/.test(cleaned)) cleaned = "+" + cleaned.replace(/\D/g, "").replace(/^00/, "");   // "+971) 56 680 8509" → "+971566808509"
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

      // Açık adres ayıklama: önce JSON-LD (yalnız değer), yoksa script/style temizlenmiş metinden satır
      let address = "";
      const ldAddr = /"streetAddress"\s*:\s*"([^"]{6,160})"/i.exec(text);
      if (ldAddr) {
        const loc = /"addressLocality"\s*:\s*"([^"]{2,60})"/i.exec(text);
        address = (ldAddr[1] + (loc && !ldAddr[1].toLowerCase().includes(loc[1].toLowerCase()) ? ", " + loc[1] : ""))
          .replace(/\\\//g, "/").replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
      }
      if (!address) {
        const cleanText = text.replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
        const plainLines = cleanText.replace(/<[^>]+>/g, "\n").split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim());
        const addrLine = plainLines.find(l =>
          l.length >= 18 && l.length <= 160 && l.split(" ").length <= 22 &&
          /(?:\bmah\.|mahallesi|\bcad\.|caddesi|\bsok\.|sokağı|\bosb\b|organize sanayi|bulvarı|\bblv\.|\bno:|\bkat:|\bdistrict\b|\bstreet\b|\broad\b|\bave\.|industrial zone|\bzip\b|posta kodu)/i.test(l) &&
          !/http|www\.|function|var |const |[{}\[\]=<>;]|"\s*:|formData|\bnull\b/i.test(l)
        );
        if (addrLine) address = addrLine.replace(/^(?:adres|address|merkez|fabrika)\s*[:\-–]\s*/i, "").trim();
      }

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
const BASE = "https://world.invalid"; // yalnızca test (MOCK_HOST) için: DNS/MX yoklaması bu adrese gider
const OUT = E.OUT_DIR || "data/world";
const CACHE_DIR = E.CACHE_DIR || ".cache";
const WORKERS = Math.max(1, Number(E.WORKERS || 48));
const BUDGET_MS = Math.max(0.5, Number(E.BUDGET_MIN || 40)) * 60000;
const SHARDS = Math.max(1, Number(E.SHARDS || 1)), SHARD = Math.max(0, Number(E.SHARD || 0));
const MAX_PER_CITY = Number(E.MAX_PER_CITY || 6000);
const REFRESH_DAYS = Number(E.REFRESH_DAYS || 45);
const REJECT_DAYS = Number(E.REJECT_DAYS || 30);
const OSM_CACHE_DAYS = Number(E.OSM_CACHE_DAYS || 5);
const MOCK = E.MOCK_HOST || "";
// Aday kaynağı: osm = yalnız OpenStreetMap, overture = yalnız Overture Maps, both = ikisi birden (varsayılan)
const SOURCE = (["osm", "overture", "both"].includes(String(E.SOURCE || "both").toLowerCase()) ? String(E.SOURCE || "both").toLowerCase() : "both");
const OV_PY = E.OVERTURE_PY || "overture.py";
const OV_CACHE_DAYS = Number(E.OV_CACHE_DAYS || 10);
const OV_TIMEOUT_MS = Number(E.OV_TIMEOUT_MS || 330000);
const OV_KEEP = Number(E.OV_KEEP || 5000);
const OV_SOFT_MAX = Number(E.OV_SOFT_MAX === undefined ? 1500 : E.OV_SOFT_MAX);   // adı/kategorisi B2B kanıtı vermeyen ama web sitesi olan Overture adayları (şehir başına üst sınır): yalnızca site İÇERİĞİ (başlık/açıklama/başlıklar) üretici-toptan-ihracat diyorsa alınır; 0 = kapalı
const RECLASS = String(E.RECLASS === undefined ? "1" : E.RECLASS) !== "0";          // mevcut "genel" firmaların ana sayfasını bir kez okuyup sektörünü bulur
const RC_VER = 1, SOFT_VER = 1;                                                    // sürüm artarsa şehirler bir kez daha geçilir           // Overture'dan şehir başına en çok kaç aday işlensin (süzgeçlerden sonra)
const NOMINATIM = E.NOMINATIM_URL || "https://nominatim.openstreetmap.org/search";
const OVERPASS = (E.OVERPASS_URLS || "https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter").split(",").map(s => s.trim()).filter(Boolean);
const OSM_UA = "AltuntasAI-GrowthOS/1.0 (B2B lead research; https://github.com/zelaltuntas1-dot/altuntasai-saas)";
const ONLY_C = (E.COUNTRIES || "all").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const ONLY_CITIES = (E.ONLY_CITIES || "").split(",").map(s => L.normalizeForMatch(s)).filter(Boolean);

const T0 = Date.now();
const timeLeft = () => BUDGET_MS - (Date.now() - T0);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
const dayNum = () => Math.floor(Date.now() / 86400000);
const log = (...a) => console.log(`[${String(Math.round((Date.now() - T0) / 1000)).padStart(5)}s]`, ...a);
const clip = (s, n) => L.safeStr(s).replace(/\s+/g, " ").trim().slice(0, n);
const slug = s => L.dirSlug(s);

// Ülkeler (uygulamadaki Türkçe adlarıyla) → ISO kodu + şehirler [Türkçe ad, aranacak ad]
const GEO = {"BAE": {"iso": "AE", "cities": [["Dubai", "Dubai"], ["Abu Dabi", "Abu Dhabi"], ["Sharjah", "Sharjah"], ["Ajman", "Ajman"], ["Ras Al Khaimah", "Ras Al Khaimah"], ["Fujairah", "Fujairah"], ["Umm Al Quwain", "Umm Al Quwain"], ["Al Ain", "Al Ain"], ["Jebel Ali", "Jebel Ali"], ["Khor Fakkan", "Khor Fakkan"]]}, "Suudi Arabistan": {"iso": "SA", "cities": [["Riyad", "Riyadh"], ["Cidde", "Jeddah"], ["Dammam", "Dammam"], ["Mekke", "Mecca"], ["Medine", "Medina"], ["Al Khobar", "Al Khobar"], ["Jubail", "Jubail"], ["Taif", "Taif"], ["Abha", "Abha"], ["Khamis Mushait", "Khamis Mushait"], ["Tabuk", "Tabuk"], ["Buraidah", "Buraidah"], ["Unaizah", "Unaizah"], ["Hail", "Hail"], ["Najran", "Najran"], ["Jizan", "Jizan"], ["Yanbu", "Yanbu"], ["Hofuf", "Hofuf"], ["Dhahran", "Dhahran"]]}, "Almanya": {"iso": "DE", "cities": [["Berlin", "Berlin"], ["Münih", "Munich"], ["Hamburg", "Hamburg"], ["Frankfurt", "Frankfurt am Main"], ["Köln", "Cologne"], ["Stuttgart", "Stuttgart"], ["Düsseldorf", "Düsseldorf"], ["Dortmund", "Dortmund"], ["Essen", "Essen"], ["Leipzig", "Leipzig"], ["Bremen", "Bremen"], ["Dresden", "Dresden"], ["Hannover", "Hannover"], ["Nürnberg", "Nuremberg"], ["Duisburg", "Duisburg"], ["Bochum", "Bochum"], ["Wuppertal", "Wuppertal"], ["Bielefeld", "Bielefeld"], ["Bonn", "Bonn"], ["Münster", "Münster"], ["Karlsruhe", "Karlsruhe"], ["Mannheim", "Mannheim"], ["Augsburg", "Augsburg"], ["Wiesbaden", "Wiesbaden"]]}, "ABD": {"iso": "US", "cities": [["New York", "New York City"], ["Los Angeles", "Los Angeles"], ["Chicago", "Chicago"], ["Houston", "Houston"], ["Phoenix", "Phoenix"], ["Philadelphia", "Philadelphia"], ["San Antonio", "San Antonio"], ["San Diego", "San Diego"], ["Dallas", "Dallas"], ["San Jose", "San Jose"], ["Austin", "Austin"], ["Jacksonville", "Jacksonville"], ["Fort Worth", "Fort Worth"], ["Columbus", "Columbus"], ["Charlotte", "Charlotte"], ["San Francisco", "San Francisco"], ["Indianapolis", "Indianapolis"], ["Seattle", "Seattle"], ["Denver", "Denver"], ["Washington", "Washington, D.C."], ["Boston", "Boston"], ["Nashville", "Nashville"], ["Detroit", "Detroit"], ["Portland", "Portland"], ["Las Vegas", "Las Vegas"], ["Miami", "Miami"], ["Atlanta", "Atlanta"]]}, "Birleşik Krallık": {"iso": "GB", "cities": [["Londra", "London"], ["Birmingham", "Birmingham"], ["Leeds", "Leeds"], ["Glasgow", "Glasgow"], ["Sheffield", "Sheffield"], ["Manchester", "Manchester"], ["Bradford", "Bradford"], ["Liverpool", "Liverpool"], ["Edinburgh", "Edinburgh"], ["Bristol", "Bristol"], ["Cardiff", "Cardiff"], ["Coventry", "Coventry"], ["Nottingham", "Nottingham"], ["Leicester", "Leicester"], ["Belfast", "Belfast"], ["Brighton", "Brighton"]]}, "Fransa": {"iso": "FR", "cities": [["Paris", "Paris"], ["Marsilya", "Marseille"], ["Lyon", "Lyon"], ["Toulouse", "Toulouse"], ["Nice", "Nice"], ["Nantes", "Nantes"], ["Montpellier", "Montpellier"], ["Strazburg", "Strasbourg"], ["Bordeaux", "Bordeaux"], ["Lille", "Lille"], ["Rennes", "Rennes"], ["Reims", "Reims"], ["Le Havre", "Le Havre"], ["Toulon", "Toulon"], ["Grenoble", "Grenoble"]]}, "İtalya": {"iso": "IT", "cities": [["Roma", "Rome"], ["Milano", "Milan"], ["Napoli", "Naples"], ["Torino", "Turin"], ["Palermo", "Palermo"], ["Genova", "Genoa"], ["Bologna", "Bologna"], ["Firenze", "Florence"], ["Bari", "Bari"], ["Catania", "Catania"], ["Venezia", "Venice"], ["Verona", "Verona"], ["Messina", "Messina"], ["Padova", "Padova"]]}, "İspanya": {"iso": "ES", "cities": [["Madrid", "Madrid"], ["Barselona", "Barcelona"], ["Valensiya", "Valencia"], ["Sevilla", "Seville"], ["Zaragoza", "Zaragoza"], ["Málaga", "Málaga"], ["Murcia", "Murcia"], ["Palma", "Palma de Mallorca"], ["Bilbao", "Bilbao"], ["Alicante", "Alicante"], ["Córdoba", "Córdoba"], ["Valladolid", "Valladolid"], ["Vigo", "Vigo"]]}, "Hollanda": {"iso": "NL", "cities": [["Amsterdam", "Amsterdam"], ["Rotterdam", "Rotterdam"], ["Lahey", "The Hague"], ["Utrecht", "Utrecht"], ["Eindhoven", "Eindhoven"], ["Groningen", "Groningen"], ["Almere", "Almere"], ["Breda", "Breda"], ["Nijmegen", "Nijmegen"], ["Apeldoorn", "Apeldoorn"], ["Haarlem", "Haarlem"], ["Arnhem", "Arnhem"]]}, "Belçika": {"iso": "BE", "cities": [["Brüksel", "Brussels"], ["Anvers", "Antwerp"], ["Gent", "Ghent"], ["Charleroi", "Charleroi"], ["Liège", "Liège"], ["Brugge", "Bruges"], ["Namur", "Namur"], ["Leuven", "Leuven"]]}, "Rusya": {"iso": "RU", "cities": [["Moskova", "Moscow"], ["St. Petersburg", "Saint Petersburg"], ["Novosibirsk", "Novosibirsk"], ["Yekaterinburg", "Yekaterinburg"], ["Kazan", "Kazan"], ["Nizhny Novgorod", "Nizhny Novgorod"], ["Chelyabinsk", "Chelyabinsk"], ["Samara", "Samara"], ["Omsk", "Omsk"], ["Rostov-on-Don", "Rostov-on-Don"], ["Ufa", "Ufa"], ["Krasnoyarsk", "Krasnoyarsk"]]}, "Çin": {"iso": "CN", "cities": [["Şanghay", "Shanghai"], ["Pekin", "Beijing"], ["Guangzhou", "Guangzhou"], ["Shenzhen", "Shenzhen"], ["Chengdu", "Chengdu"], ["Tianjin", "Tianjin"], ["Wuhan", "Wuhan"], ["Dongguan", "Dongguan"], ["Chongqing", "Chongqing"], ["Xi'an", "Xi'an"], ["Hangzhou", "Hangzhou"], ["Foshan", "Foshan"], ["Nanjing", "Nanjing"], ["Shenyang", "Shenyang"], ["Harbin", "Harbin"], ["Suzhou", "Suzhou"], ["Qingdao", "Qingdao"], ["Dalian", "Dalian"]]}, "Japonya": {"iso": "JP", "cities": [["Tokyo", "Tokyo"], ["Yokohama", "Yokohama"], ["Osaka", "Osaka"], ["Nagoya", "Nagoya"], ["Sapporo", "Sapporo"], ["Fukuoka", "Fukuoka"], ["Kobe", "Kobe"], ["Kawasaki", "Kawasaki"], ["Kyoto", "Kyoto"], ["Saitama", "Saitama"], ["Hiroshima", "Hiroshima"], ["Sendai", "Sendai"]]}, "Güney Kore": {"iso": "KR", "cities": [["Seul", "Seoul"], ["Busan", "Busan"], ["Incheon", "Incheon"], ["Daegu", "Daegu"], ["Daejeon", "Daejeon"], ["Gwangju", "Gwangju"], ["Suwon", "Suwon"], ["Ulsan", "Ulsan"], ["Changwon", "Changwon"], ["Goyang", "Goyang"]]}, "Hindistan": {"iso": "IN", "cities": [["Mumbai", "Mumbai"], ["Yeni Delhi", "New Delhi"], ["Bengaluru", "Bengaluru"], ["Haydarabad", "Hyderabad"], ["Ahmedabad", "Ahmedabad"], ["Chennai", "Chennai"], ["Kalküta", "Kolkata"], ["Surat", "Surat"], ["Pune", "Pune"], ["Jaipur", "Jaipur"], ["Lucknow", "Lucknow"], ["Kanpur", "Kanpur"]]}, "Katar": {"iso": "QA", "cities": [["Doha", "Doha"], ["Al Rayyan", "Al Rayyan"], ["Al Wakrah", "Al Wakrah"], ["Al Khor", "Al Khor"], ["Lusail", "Lusail"]]}, "Kuveyt": {"iso": "KW", "cities": [["Kuveyt Şehri", "Kuwait City"], ["Hawalli", "Hawalli"], ["Al Ahmadi", "Al Ahmadi"], ["Al Farwaniyah", "Al Farwaniyah"], ["Salmiya", "Salmiya"]]}, "Umman": {"iso": "OM", "cities": [["Maskat", "Muscat"], ["Sohar", "Sohar"], ["Salalah", "Salalah"], ["Nizwa", "Nizwa"], ["Sur", "Sur"], ["Duqm", "Duqm"]]}, "Bahreyn": {"iso": "BH", "cities": [["Manama", "Manama"], ["Muharraq", "Muharraq"], ["Riffa", "Riffa"], ["Hamad Town", "Hamad Town"], ["Isa Town", "Isa Town"]]}, "Mısır": {"iso": "EG", "cities": [["Kahire", "Cairo"], ["İskenderiye", "Alexandria"], ["Giza", "Giza"], ["Port Said", "Port Said"], ["Süveyş", "Suez"], ["Luksor", "Luxor"], ["Asyut", "Asyut"], ["El-Mansura", "Mansoura"], ["Tanta", "Tanta"]]}, "Ürdün": {"iso": "JO", "cities": [["Amman", "Amman"], ["Zarqa", "Zarqa"], ["Irbid", "Irbid"], ["Aqaba", "Aqaba"], ["As-Salt", "As-Salt"], ["Madaba", "Madaba"]]}, "Irak": {"iso": "IQ", "cities": [["Bağdat", "Baghdad"], ["Musul", "Mosul"], ["Basra", "Basra"], ["Erbil", "Erbil"], ["Necef", "Najaf"], ["Kerbela", "Karbala"], ["Kerkük", "Kirkuk"], ["Süleymaniye", "Sulaymaniyah"]]}, "İran": {"iso": "IR", "cities": [["Tahran", "Tehran"], ["Meşhed", "Mashhad"], ["İsfahan", "Isfahan"], ["Kerec", "Karaj"], ["Şiraz", "Shiraz"], ["Tebriz", "Tabriz"], ["Kum", "Qom"], ["Ahvaz", "Ahvaz"], ["Bender Abbas", "Bandar Abbas"]]}, "Polonya": {"iso": "PL", "cities": [["Varşova", "Warsaw"], ["Kraków", "Krakow"], ["Łódź", "Łódź"], ["Wrocław", "Wrocław"], ["Poznań", "Poznań"], ["Gdańsk", "Gdańsk"], ["Szczecin", "Szczecin"], ["Bydgoszcz", "Bydgoszcz"], ["Lublin", "Lublin"], ["Katowice", "Katowice"]]}, "Romanya": {"iso": "RO", "cities": [["Bükreş", "Bucharest"], ["Kaloşvar", "Cluj-Napoca"], ["Timişoara", "Timişoara"], ["Iași", "Iași"], ["Constanța", "Constanța"], ["Craiova", "Craiova"], ["Brașov", "Brașov"]]}, "Bulgaristan": {"iso": "BG", "cities": [["Sofya", "Sofia"], ["Filibe", "Plovdiv"], ["Varna", "Varna"], ["Burgaz", "Burgas"], ["Ruse", "Ruse"], ["Stara Zagora", "Stara Zagora"]]}, "Yunanistan": {"iso": "GR", "cities": [["Atina", "Athens"], ["Selanik", "Thessaloniki"], ["Patras", "Patras"], ["Kandiye", "Heraklion"], ["Larissa", "Larissa"], ["Volos", "Volos"], ["Rodos", "Rhodes"]]}, "İsviçre": {"iso": "CH", "cities": [["Zürih", "Zurich"], ["Cenevre", "Geneva"], ["Basel", "Basel"], ["Lausanne", "Lausanne"], ["Bern", "Bern"], ["Winterthur", "Winterthur"], ["Luzern", "Luzern"], ["St. Gallen", "St. Gallen"]]}, "Avusturya": {"iso": "AT", "cities": [["Viyana", "Vienna"], ["Graz", "Graz"], ["Linz", "Linz"], ["Salzburg", "Salzburg"], ["Innsbruck", "Innsbruck"], ["Klagenfurt", "Klagenfurt"]]}, "İsveç": {"iso": "SE", "cities": [["Stockholm", "Stockholm"], ["Göteborg", "Gothenburg"], ["Malmö", "Malmö"], ["Uppsala", "Uppsala"], ["Västerås", "Västerås"], ["Örebro", "Örebro"], ["Linköping", "Linköping"]]}, "Norveç": {"iso": "NO", "cities": [["Oslo", "Oslo"], ["Bergen", "Bergen"], ["Trondheim", "Trondheim"], ["Stavanger", "Stavanger"], ["Drammen", "Drammen"], ["Tromsø", "Tromsø"]]}, "Danimarka": {"iso": "DK", "cities": [["Kopenhag", "Copenhagen"], ["Aarhus", "Aarhus"], ["Odense", "Odense"], ["Aalborg", "Aalborg"], ["Esbjerg", "Esbjerg"]]}, "Kanada": {"iso": "CA", "cities": [["Toronto", "Toronto"], ["Montreal", "Montreal"], ["Vancouver", "Vancouver"], ["Calgary", "Calgary"], ["Edmonton", "Edmonton"], ["Ottawa", "Ottawa"], ["Winnipeg", "Winnipeg"], ["Quebec City", "Quebec"], ["Hamilton", "Hamilton"]]}, "Brezilya": {"iso": "BR", "cities": [["São Paulo", "São Paulo"], ["Rio de Janeiro", "Rio de Janeiro"], ["Brasília", "Brasília"], ["Salvador", "Salvador"], ["Fortaleza", "Fortaleza"], ["Belo Horizonte", "Belo Horizonte"], ["Manaus", "Manaus"], ["Curitiba", "Curitiba"], ["Recife", "Recife"]]}, "Meksika": {"iso": "MX", "cities": [["Meksiko", "Mexico City"], ["Guadalajara", "Guadalajara"], ["Monterrey", "Monterrey"], ["Puebla", "Puebla"], ["Tijuana", "Tijuana"], ["León", "León"], ["Mérida", "Mérida"], ["Cancún", "Cancún"]]}, "Fas": {"iso": "MA", "cities": [["Kazablanka", "Casablanca"], ["Rabat", "Rabat"], ["Fes", "Fez"], ["Marakeş", "Marrakesh"], ["Tanca", "Tangier"], ["Meknes", "Meknes"], ["Agadir", "Agadir"]]}, "Tunus": {"iso": "TN", "cities": [["Tunus", "Tunis"], ["Sfax", "Sfax"], ["Sousse", "Sousse"], ["Kairouan", "Kairouan"], ["Bizerte", "Bizerte"]]}, "Cezayir": {"iso": "DZ", "cities": [["Cezayir", "Algiers"], ["Oran", "Oran"], ["Constantine", "Constantine"], ["Annaba", "Annaba"], ["Blida", "Blida"]]}, "Güney Afrika": {"iso": "ZA", "cities": [["Johannesburg", "Johannesburg"], ["Cape Town", "Cape Town"], ["Durban", "Durban"], ["Pretoria", "Pretoria"], ["Port Elizabeth", "Port Elizabeth"], ["Bloemfontein", "Bloemfontein"]]}, "Avustralya": {"iso": "AU", "cities": [["Sidney", "Sydney"], ["Melbourne", "Melbourne"], ["Brisbane", "Brisbane"], ["Perth", "Perth"], ["Adelaide", "Adelaide"], ["Gold Coast", "Gold Coast"], ["Newcastle", "Newcastle"], ["Canberra", "Canberra"]]}, "Azerbaycan": {"iso": "AZ", "cities": [["Bakü", "Baku"], ["Gence", "Ganja"], ["Sumgayıt", "Sumqayit"], ["Mingeçevir", "Mingeçevir"], ["Nahçıvan", "Nakhchivan"], ["Lankaran", "Lankaran"]]}, "Gürcistan": {"iso": "GE", "cities": [["Tiflis", "Tbilisi"], ["Batum", "Batumi"], ["Kutaisi", "Kutaisi"], ["Rustavi", "Rustavi"], ["Gori", "Gori"]]}, "Ukrayna": {"iso": "UA", "cities": [["Kiev", "Kyiv"], ["Kharkiv", "Kharkiv"], ["Odesa", "Odesa"], ["Dnipro", "Dnipro"], ["Zaporizhzhia", "Zaporizhzhia"], ["Lviv", "Lviv"]]}, "Özbekistan": {"iso": "UZ", "cities": [["Taşkent", "Tashkent"], ["Semerkant", "Samarkand"], ["Namangan", "Namangan"], ["Andican", "Andijan"], ["Buhara", "Bukhara"]]}, "Kazakistan": {"iso": "KZ", "cities": [["Astana", "Astana"], ["Almatı", "Almaty"], ["Çimkent", "Shymkent"], ["Karaganda", "Karaganda"], ["Aktöbe", "Aktöbe"], ["Aktau", "Aktau"]]}, "Tayland": {"iso": "TH", "cities": [["Bangkok", "Bangkok"], ["Nonthaburi", "Nonthaburi"], ["Hat Yai", "Hat Yai"], ["Surat Thani", "Surat Thani"], ["Chiang Mai", "Chiang Mai"], ["Pattaya", "Pattaya"], ["Phuket", "Phuket"]]}, "Malezya": {"iso": "MY", "cities": [["Kuala Lumpur", "Kuala Lumpur"], ["George Town", "George Town"], ["Ipoh", "Ipoh"], ["Shah Alam", "Shah Alam"], ["Petaling Jaya", "Petaling Jaya"], ["Johor Bahru", "Johor Bahru"], ["Penang", "Penang"]]}, "Endonezya": {"iso": "ID", "cities": [["Cakarta", "Jakarta"], ["Surabaya", "Surabaya"], ["Bandung", "Bandung"], ["Bekasi", "Bekasi"], ["Medan", "Medan"], ["Semarang", "Semarang"], ["Denpasar", "Denpasar"]]}, "Vietnam": {"iso": "VN", "cities": [["Ho Chi Minh City", "Ho Chi Minh City"], ["Hanoi", "Hanoi"], ["Haiphong", "Hai Phong"], ["Da Nang", "Da Nang"], ["Can Tho", "Can Tho"]]}, "Singapur": {"iso": "SG", "cities": [["Singapur", "Singapore"]]}, "Portekiz": {"iso": "PT", "cities": [["Lizbon", "Lisbon"], ["Porto", "Porto"], ["Vila Nova de Gaia", "Vila Nova de Gaia"], ["Braga", "Braga"], ["Coimbra", "Coimbra"], ["Faro", "Faro"]]}, "İrlanda": {"iso": "IE", "cities": [["Dublin", "Dublin"], ["Cork", "Cork"], ["Limerick", "Limerick"], ["Galway", "Galway"], ["Waterford", "Waterford"]]}, "Macaristan": {"iso": "HU", "cities": [["Budapeşte", "Budapest"], ["Debrecen", "Debrecen"], ["Szeged", "Szeged"], ["Miskolc", "Miskolc"], ["Pécs", "Pécs"]]}, "Çekya": {"iso": "CZ", "cities": [["Prag", "Prague"], ["Brno", "Brno"], ["Ostrava", "Ostrava"], ["Plzeň", "Plzeň"], ["Liberec", "Liberec"]]}, "Hırvatistan": {"iso": "HR", "cities": [["Zagreb", "Zagreb"], ["Split", "Split"], ["Rijeka", "Rijeka"], ["Osijek", "Osijek"], ["Zadar", "Zadar"], ["Dubrovnik", "Dubrovnik"]]}, "Sırbistan": {"iso": "RS", "cities": [["Belgrad", "Belgrade"], ["Novi Sad", "Novi Sad"], ["Niş", "Niš"], ["Kragujevac", "Kragujevac"], ["Subotica", "Subotica"]]}, "Bosna-Hersek": {"iso": "BA", "cities": [["Saraybosna", "Sarajevo"], ["Banja Luka", "Banja Luka"], ["Tuzla", "Tuzla"], ["Zenica", "Zenica"], ["Mostar", "Mostar"]]}, "Kıbrıs": {"iso": "CY", "cities": [["Lefkoşa", "Nicosia"], ["Limasol", "Limassol"], ["Larnaka", "Larnaca"], ["Baf", "Paphos"], ["Mağusa", "Famagusta"], ["Girne", "Kyrenia"]]}, "Arjantin": {"iso": "AR", "cities": [["Buenos Aires", "Buenos Aires"], ["Córdoba", "Córdoba"], ["Rosario", "Rosario"], ["Mendoza", "Mendoza"], ["La Plata", "La Plata"]]}, "Şili": {"iso": "CL", "cities": [["Santiago", "Santiago"], ["Valparaíso", "Valparaíso"], ["Concepción", "Concepción"], ["La Serena", "La Serena"], ["Antofagasta", "Antofagasta"]]}, "Kolombiya": {"iso": "CO", "cities": [["Bogotá", "Bogotá"], ["Medellín", "Medellín"], ["Cali", "Cali"], ["Barranquilla", "Barranquilla"], ["Cartagena", "Cartagena"]]}, "Nijerya": {"iso": "NG", "cities": [["Lagos", "Lagos"], ["Kano", "Kano"], ["İbadan", "Ibadan"], ["Benin City", "Benin City"], ["Port Harcourt", "Port Harcourt"], ["Abuja", "Abuja"]]}, "Kenya": {"iso": "KE", "cities": [["Nairobi", "Nairobi"], ["Mombasa", "Mombasa"], ["Nakuru", "Nakuru"], ["Eldoret", "Eldoret"], ["Kisumu", "Kisumu"]]}, "Etiyopya": {"iso": "ET", "cities": [["Addis Ababa", "Addis Ababa"], ["Gondar", "Gondar"], ["Mek'ele", "Mek'ele"], ["Adama", "Adama"], ["Bahir Dar", "Bahir Dar"]]}, "Pakistan": {"iso": "PK", "cities": [["Karaçi", "Karachi"], ["Lahor", "Lahore"], ["Faysalabad", "Faisalabad"], ["Ravalpindi", "Rawalpindi"], ["Multan", "Multan"], ["İslamabad", "Islamabad"]]}, "Bangladeş": {"iso": "BD", "cities": [["Dakka", "Dhaka"], ["Çittagong", "Chittagong"], ["Khulna", "Khulna"], ["Rajshahi", "Rajshahi"], ["Sylhet", "Sylhet"]]}, "Yeni Zelanda": {"iso": "NZ", "cities": [["Auckland", "Auckland"], ["Wellington", "Wellington"], ["Christchurch", "Christchurch"], ["Hamilton", "Hamilton"], ["Tauranga", "Tauranga"]]}, "Finlandiya": {"iso": "FI", "cities": [["Helsinki", "Helsinki"], ["Espoo", "Espoo"], ["Tampere", "Tampere"], ["Vantaa", "Vantaa"], ["Oulu", "Oulu"], ["Turku", "Turku"]]}};

// ---------------------------------------------------------------- ağ katmanı (crawl-leads.mjs ile aynı)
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
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" }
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
async function sitePage(url, ms = 7000) {
  await siteSem.acquire();
  try {
    let r = await rawGet(url, ms);
    if (r.status === 0 && /^https:/i.test(url) && /CERT|SSL|TLS|EPROTO|HOSTNAME|ALTNAME|SELF_SIGNED|UNABLE_TO/i.test(r.err || "")) r = await rawGet(url.replace(/^https:/i, "http:"), ms);
    if (r.status >= 200 && r.status < 300 && r.buf.length > 0) {
      const text = decodeBody(r.buf, r.ct);
      if (text.trim()) return { text, kind: "html" };
    }
    return null;
  } finally { siteSem.release(); }
}
L.setFetcher(sitePage);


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



// ---------------------------------------------------------------- OSM istemcileri (Nominatim + Overpass)
async function httpText(url, opts, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    return { status: res.status, text: await res.text() };
  } catch (e) {
    return { status: 0, text: "", err: String((e && e.cause && (e.cause.code || e.cause.message)) || e.code || e.name || e.message || "err") };
  } finally { clearTimeout(timer); }
}
const gates = { nom: 0, op: 0 };
async function gate(key, gap) {
  const now = Date.now();
  const at = Math.max(now, gates[key]);
  gates[key] = at + gap;
  if (at > now) await sleep(at - now);
}
const OP_GAP = Number(E.OVERPASS_GAP_MS || 3000);
const NOM_GAP = Number(E.NOMINATIM_GAP_MS || 1100);

// Şehir → merkez + sorgu kutusu. null = bulunamadı (kesin), "err" = ağ hatası (sonra tekrar denenir)
async function geocode(u) {
  const tries = [u.search, u.city].filter((v, i, a) => v && a.indexOf(v) === i);
  let hadErr = false;
  for (const q of tries) {
    for (let k = 0; k < 3; k++) {
      await gate("nom", NOM_GAP);
      const r = await httpText(`${NOMINATIM}?format=jsonv2&limit=1&accept-language=en&countrycodes=${u.iso.toLowerCase()}&q=${encodeURIComponent(q)}`, { headers: { "user-agent": OSM_UA } }, 20000);
      if (r.status === 200) {
        let j = null; try { j = JSON.parse(r.text); } catch (_) {}
        if (Array.isArray(j) && j[0] && j[0].lat) {
          const lat = Number(j[0].lat), lon = Number(j[0].lon);
          const bb = (j[0].boundingbox || []).map(Number); // [güney, kuzey, batı, doğu]
          const halfLat = Math.min(0.28, Math.max(0.10, bb.length === 4 ? (bb[1] - bb[0]) / 2 : 0.1));
          const halfLon = halfLat / Math.max(0.2, Math.cos(lat * Math.PI / 180));
          return { lat, lon, box: [lat - halfLat, lon - halfLon, lat + halfLat, lon + halfLon].map(v => Math.round(v * 1e4) / 1e4) };
        }
        break; // bu ad bulunamadı → sıradaki ad
      }
      hadErr = true;
      await sleep(r.status === 429 ? 20000 : 4000);
    }
  }
  return hadErr ? "err" : null;
}

const TAGS_Q = {
  office: "company|logistics|engineer|construction_company|it|energy_supplier|telecommunication|architect",
  craft: "carpenter|joiner|furniture|cabinet_maker|woodworker|sawmill|upholsterer|metal_construction|blacksmith|welder|tinsmith|toolmaker|metalworker|locksmith|electrician|plumber|hvac|heating_engineer|builder|roofer|tiler|plasterer|bricklayer|stonemason|glaziery|paver|insulation|scaffolder|floorer|painter|tailor|sewing|embroiderer|shoemaker|leather|saddler|printer|bookbinder|brewery|winery|distillery|oil_mill|cheese|grain_mill|confectionery|sugar|car_repair|car_painter|boatbuilder|sailmaker|machine_builder|machinery|stonecutter|electronics|pottery|glassblower|plastic|rubber|paper|packaging",
  shop: "wholesale|trade|hardware|doityourself|agrarian|car_parts|tyres|fabric|electrical|electronics|computer|paint|bathroom_furnishing|farm"
};
function overpassQuery(box) {
  const bb = `(${box.join(",")})`;
  const c = `[~"^(contact:)?(website|email)$"~"."]`;
  // Seçici (kategori) filtre ilk sırada: Overpass ilk etiket süzgecini dizin olarak kullanır → hızlı
  const parts = [
    `nwr["office"~"^(${TAGS_Q.office})$"]["name"]${c}${bb};`,
    `nwr["craft"~"^(${TAGS_Q.craft})$"]["name"]${c}${bb};`,
    `nwr["industrial"]["name"]${c}${bb};`,
    `nwr["man_made"="works"]["name"]${c}${bb};`,
    `nwr["shop"~"^(${TAGS_Q.shop})$"]["name"]${c}${bb};`,
    `nwr["wholesale"]["name"]${c}${bb};`,
    `nwr["landuse"="industrial"]["name"]${c}${bb};`,
    `nwr["building"~"^(industrial|factory|warehouse)$"]["name"]${c}${bb};`
  ];
  return `[out:json][timeout:180][maxsize:536870912];(${parts.join("")});out tags center ${MAX_PER_CITY};`;
}
let opStart = Math.floor(Math.random() * OVERPASS.length);
// null = olmadı (ağ/süre), dizi = sonuç
async function overpass(q, maxAttempts = 8) {
  for (let attempt = 0; attempt < maxAttempts && timeLeft() > 90000; attempt++) {
    const ep = OVERPASS[(opStart + attempt) % OVERPASS.length];
    await gate("op", OP_GAP);
    const r = await httpText(ep, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": OSM_UA }, body: "data=" + encodeURIComponent(q) }, 220000);
    if (r.status === 200) {
      let j = null; try { j = JSON.parse(r.text); } catch (_) {}
      if (j && Array.isArray(j.elements)) {
        if (!j.elements.length && j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) { await sleep(5000); continue; }
        opStart = (opStart + attempt) % OVERPASS.length; // çalışan sunucuya yapış
        return j.elements;
      }
    }
    log(`   overpass ${ep.replace(/^https?:\/\//, "").split("/")[0]} → ${r.status || r.err}`);
    await sleep(r.status === 429 ? 20000 + Math.random() * 15000 : r.status === 504 || r.status === 0 ? 6000 : 3000);
  }
  return null;
}

// Tüm kutu tek sorguda alınamazsa (çok büyük şehir) 4 parçaya bölünür; hepsi gelirse birleştirilir
async function overpassBox(box, split) {
  if (!split) { const r = await overpass(overpassQuery(box), 5); if (r !== null) return { els: r, split: false }; }
  const [s0, w0, n0, e0] = box, ms = (s0 + n0) / 2, mw = (w0 + e0) / 2;
  const parts = [[s0, w0, ms, mw], [s0, mw, ms, e0], [ms, w0, n0, mw], [ms, mw, n0, e0]].map(b => b.map(v => Math.round(v * 1e4) / 1e4));
  const all = [];
  for (const b of parts) {
    const r = await overpass(overpassQuery(b), 4);
    if (r === null) return null;
    all.push(...r);
  }
  return { els: all, split: true };
}

// ---------------------------------------------------------------- sınıflandırma (25 kategori — Türkiye veri tabanıyla aynı kodlar)
const CAT_BY_VALUE = {
  craft: {
    carpenter: "kk-mobilya", joiner: "kk-mobilya", furniture: "kk-mobilya", cabinet_maker: "kk-mobilya", woodworker: "kk-mobilya", sawmill: "kk-mobilya", upholsterer: "kk-mobilya",
    metal_construction: "kr-metal", blacksmith: "kr-metal", welder: "kr-metal", tinsmith: "kr-metal", toolmaker: "kd-makine", metalworker: "kr-metal", locksmith: "kr-metal",
    machine_builder: "kd-makine", machinery: "kd-makine", electrician: "rk-elektrik-elektronik", electronics: "rk-elektrik-elektronik", plumber: "bf-tesisat",
    hvac: "tz-isitma-sogutma", heating_engineer: "tz-isitma-sogutma", builder: "bk-yapi-insaat", roofer: "bk-yapi-insaat", tiler: "bk-yapi-insaat", plasterer: "bk-yapi-insaat",
    bricklayer: "bk-yapi-insaat", stonemason: "bk-yapi-insaat", stonecutter: "bk-yapi-insaat", glaziery: "bk-yapi-insaat", paver: "bk-yapi-insaat", insulation: "bk-yapi-insaat",
    scaffolder: "bk-yapi-insaat", floorer: "fr-dekorasyon", painter: "fr-dekorasyon", tailor: "cy-tekstil-giyim", sewing: "cy-tekstil-giyim", embroiderer: "cy-tekstil-giyim",
    shoemaker: "fy-dericilik-ayakkabi", leather: "fy-dericilik-ayakkabi", saddler: "fy-dericilik-ayakkabi", printer: "mk-basim-yayin", bookbinder: "mk-basim-yayin",
    brewery: "zc-gida", winery: "zc-gida", distillery: "zc-gida", oil_mill: "zc-gida", cheese: "zc-gida", grain_mill: "zc-gida", confectionery: "zc-gida", sugar: "zc-gida",
    car_repair: "kb-otomotiv", car_painter: "kb-otomotiv", boatbuilder: "fz-denizcilik", sailmaker: "fz-denizcilik", plastic: "tt-kimya-plastik", rubber: "tt-kimya-plastik",
    paper: "mr-ambalaj", packaging: "mr-ambalaj", pottery: "bk-yapi-insaat", glassblower: "bk-yapi-insaat"
  },
  industrial: {
    machine_shop: "kd-makine", machinery: "kd-makine", chemical: "tt-kimya-plastik", plastics: "tt-kimya-plastik", oil: "zf-enerji", gas: "zf-enerji", electrical: "rk-elektrik-elektronik",
    power: "zf-enerji", shipyard: "fz-denizcilik", port: "fz-denizcilik", mine: "ty-madencilik-sondaj", quarry: "ty-madencilik-sondaj", brewery: "zc-gida", bakery: "zc-gida",
    distillery: "zc-gida", slaughterhouse: "zc-gida", food: "zc-gida", dairy: "zc-gida", sawmill: "kk-mobilya", furniture: "kk-mobilya", concrete_plant: "bk-yapi-insaat",
    cement: "bk-yapi-insaat", construction: "bk-yapi-insaat", steel: "kr-metal", metal: "kr-metal", foundry: "kr-metal", textile: "cy-tekstil-giyim", clothing: "cy-tekstil-giyim",
    automotive_industry: "kb-otomotiv", automotive: "kb-otomotiv", logistics: "cz-tasima-lojistik", warehouse: "cz-tasima-lojistik", depot: "cz-tasima-lojistik", distribution: "cz-tasima-lojistik",
    agricultural: "cm-tarim-hayvancilik", farming: "cm-tarim-hayvancilik", leather: "fy-dericilik-ayakkabi", printing: "mk-basim-yayin", packaging: "mr-ambalaj", paper: "mr-ambalaj",
    cosmetics: "zb-guzellik-kozmetik", pharmaceutical: "yt-saglik", medical: "yt-saglik", electronics: "rk-elektrik-elektronik", it: "mb-bilgisayar-bilisim", solar: "zf-enerji", wind: "zf-enerji"
  },
  office: { logistics: "cz-tasima-lojistik", construction_company: "bk-yapi-insaat", architect: "bk-yapi-insaat", it: "mb-bilgisayar-bilisim", telecommunication: "mb-bilgisayar-bilisim", energy_supplier: "zf-enerji" },
  shop: { hardware: "tm-hirdavat", doityourself: "tm-hirdavat", agrarian: "cm-tarim-hayvancilik", farm: "cm-tarim-hayvancilik", car_parts: "kb-otomotiv", tyres: "kb-otomotiv", fabric: "cy-tekstil-giyim", electrical: "rk-elektrik-elektronik", electronics: "rk-elektrik-elektronik", computer: "mb-bilgisayar-bilisim", paint: "tt-kimya-plastik", bathroom_furnishing: "bf-tesisat" }
};
// Metin tabanlı sınıflandırma (çok dilli kök sözcükler; normalizeForMatch edilmiş metinde " " + kök ile aranır). İlk eşleşen kazanır.
const TEXT_CATS = [
  ["zf-enerji", /\b(solar|photovolt|fotovolt|wind power|windkraft|energy|energie|energia|energie|generator|battery|batterie|petrol|oil gas|power plant)/],
  ["tz-isitma-sogutma", /\b(heating|heizung|cooling|kuhl|kuehl|refriger|air condition|klima|hvac|boiler|chauffage|calefaccion|riscaldamento|ventilation|luftung|lueftung|froid)/],
  ["bf-tesisat", /\b(plumb|sanitar|installat|piping|rohr|fontaner|idraul|plomberie|tubaci)/],
  ["kd-makine", /\b(machin|maschin|cnc|lathe|milling|hydraulic|hydraulik|pneumat|automation|automatisier|robot|tooling|werkzeug|outillage|maquinaria|macchin|mechanical|mechanik|engineering works|apparatebau|anlagenbau)/],
  ["cy-tekstil-giyim", /\b(textile|textil|tessil|tejid|garment|apparel|clothing|knit|fabrics?\b|weav|spinning|konfektion|bekleidung|vetement|ropa|abbigliamento|denim|embroider|stoff)/],
  ["fy-dericilik-ayakkabi", /\b(leather|leder|cuir|cuero|pelle|shoe|schuh|chaussure|zapato|footwear|tannery|scarpe)/],
  ["zc-gida", /\b(food|lebensmittel|aliment|alimentari|comida|bakery|backerei|brewery|brauerei|winery|weingut|dairy|molkerei|meat|fleisch|beverage|getrank|drink|oil mill|olive|spice|conserve|canning|confection|chocolate|juice|flour|mill\b|fromage|vino|seafoods?|fisher|poultry|snacks?|biscuit|sweets|frozen food)/],
  ["tt-kimya-plastik", /\b(chemi|kemi|plastic|kunststoff|polymer|paint|farbe|lack|coating|adhesive|resin|rubber|gummi|fertiliz|detergent|peinture|vernici|pintura)/],
  ["kr-metal", /\b(metal|steel|stahl|acier|acero|acciaio|alumin|foundry|giesserei|casting|forging|sheet metal|stainless|wire|fastener|schraub|galvani|iron|eisen|fonderie|fundicion|fonderia)/],
  ["mr-ambalaj", /\b(packag|verpack|emballage|embalaje|imballaggio|carton|karton|label|etikett)/],
  ["kk-mobilya", /\b(furniture|mobel|moebel|meuble|mueble|mobili|carpent|joiner|tischler|schreiner|menuis|carpinter|falegnam|woodwork|timber|sawmill|holz|wood)/],
  ["kb-otomotiv", /\b(automotive|auto parts|autoteile|car parts|vehicle|fahrzeug|automobil|tyre|tire|reifen|brake|truck|trailer|kfz|piezas|garage|motor)/],
  ["bk-yapi-insaat", /\b(construction|bau\b|bauunternehmen|building|builder|contractor|concrete|beton|cement|brick|ziegel|roof|dach|insulation|tile|fliesen|plaster|stone|stein|glazing|glass|windows|fenster|architect|civil|batiment|costruzioni|construccion|edilizia|ingenier)/],
  ["rk-elektrik-elektronik", /\b(electric|elektr|electron|elect|cable|kabel|lighting|licht|transformer|switchgear|circuit|sensor|\bled\b)/],
  ["tm-hirdavat", /\b(hardware|baumarkt|quincaill|ferreter|ferrament|tools)/],
  ["cm-tarim-hayvancilik", /\b(agri|landwirt|farm|seed|saatgut|livestock|feed|futter|horticul|greenhouse|gewachs|irrigation|tractor|traktor)/],
  ["cz-tasima-lojistik", /\b(logistic|logistik|transport|spedition|freight|cargo|shipping|forwarding|haulage|trucking|courier|warehouse|lager|trasporti|transporte|fret)/],
  ["bm-temizlik-hijyen", /\b(cleaning|reinigung|hygiene|nettoyage|limpieza|pulizie|laundry|sanitary)/],
  ["mk-basim-yayin", /\b(print|druck|imprim|imprenta|stampa|publish|verlag|signage)/],
  ["zb-guzellik-kozmetik", /\b(cosmetic|kosmetik|beauty|perfum|parfum|skincare|personal care)/],
  ["fr-dekorasyon", /\b(decor|interior|innenausbau|furnishing|curtain|carpet|teppich|flooring|boden)/],
  ["fz-denizcilik", /\b(marine|maritime|shipyard|boat|yacht|vessel|schiff|naval|offshore)/],
  ["ty-madencilik-sondaj", /\b(mining|quarry|drilling|bergbau|minerals|excavat)/],
  ["yt-saglik", /\b(medical|medizin|surgical|pharma|dental|laborat|orthop|diagnos)/],
  ["mb-bilgisayar-bilisim", /\b(software|computer|it services|information technology|informatik|digital|telecom|network|informatique|informatica)/]
];
function classifyText(s) {
  const n = " " + L.normalizeForMatch(s) + " ";
  for (const [cat, rx] of TEXT_CATS) if (rx.test(n)) return cat;
  return "";
}
function classifyTags(t) {
  for (const k of ["craft", "industrial", "office", "shop"]) {
    const v = t[k]; if (!v) continue;
    for (const one of String(v).split(";")) { const c = CAT_BY_VALUE[k][one.trim()]; if (c) return c; }
  }
  const prod = [t.product, t.wholesale, t.trade, t.description, t["description:en"], t.industrial, t.craft, t.shop, t.office, t.man_made].filter(Boolean).join(" ");
  return classifyText(prod);
}

// ---------------------------------------------------------------- site içeriğinden sektör puanı
// Başlık / açıklama / anahtar sözcükler / h1-h3 başlıkları / menü bağlantıları = güçlü sinyal; ana sayfa gövdesi = zayıf sinyal.
// "ABC General Trading LLC" gibi adı sektör söylemeyen firmalar böylece "genel" yerine gerçek sektörüne düşer; ikinci/üçüncü sektörler c2'ye yazılır.
const CAT_MIN = 6;
const TEXT_CATS_G = TEXT_CATS.map(([cat, rx]) => [cat, new RegExp(rx.source, "g")]);
function countRx(rx, s) { rx.lastIndex = 0; let n = 0; while (rx.exec(s)) { if (++n >= 12) break; } return n; }
function scoreCats(sig, body) {
  const a = " " + L.normalizeForMatch(sig) + " ", b = " " + L.normalizeForMatch(body) + " ";
  const out = [];
  TEXT_CATS_G.forEach(([cat, rx], k) => {
    const sc = Math.min(countRx(rx, a), 4) * 3 + Math.min(countRx(rx, b), 6);
    if (sc >= CAT_MIN) out.push({ cat, sc, k });
  });
  out.sort((x, y) => y.sc - x.sc || x.k - y.k);
  return out;
}
function pageSignals(raw) {
  const h = String(raw || "").slice(0, 90000);
  const title = L.htmlToPlainText((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h) || [])[1] || "");
  const metas = [];
  for (const mm of h.matchAll(/<meta\b[^>]*>/gi)) {
    const nm = (/(?:name|property)=["']([^"']+)["']/i.exec(mm[0]) || [])[1] || "";
    if (/^(description|keywords|og:title|og:description|twitter:title|twitter:description)$/i.test(nm)) {
      const ct = (/content=["']([^"']*)["']/i.exec(mm[0]) || [])[1] || "";
      if (ct) metas.push(L.htmlToPlainText(ct));
    }
    if (metas.length >= 8) break;
  }
  const heads = [];
  for (const mm of h.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)) { const t = L.htmlToPlainText(mm[1]); if (t && t.length <= 140) heads.push(t); if (heads.length >= 16) break; }
  const anchors = new Set();
  for (const mm of h.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) { const t = L.htmlToPlainText(mm[1]); if (t && t.length >= 3 && t.length <= 40) anchors.add(t); if (anchors.size >= 80) break; }
  return { title, desc: metas.join(" "), heads: heads.join(" "), anchors: Array.from(anchors).join(" "), body: L.htmlToPlainText(h).slice(0, 4000) };
}
// Sitenin kendi başlık/açıklama/başlıklarında üretici-toptan-ihracat-ekipman gibi B2B ifadesi var mı
const siteB2b = sg => { const t = [sg.title, sg.desc, sg.heads].join(" "); return b2bEvidence("", "", t, false) || b2bUnicode(t); };
function classifyFromSite(name, tags, host, sg) {
  const sc = scoreCats([name, tags, sg.title, sg.desc, sg.heads, String(host || "").replace(/[.-]+/g, " "), sg.anchors].join(" "), sg.body);
  return sc.map(x => x.cat);
}

const NAME_JUNK_STEM_RX = / (school|schule|ecole|escuela|scuola|escola|universit|college|kindergarten|church|kirche|eglise|iglesia|chiesa|mosque|moschee|masjid|temple|hospital|krankenhaus|clinic|klinik|pharmac|apotheke|farmacia|restaurant|cafe|hotel|pizz|friseur|barber|dentist|zahnarzt|lawyer|anwalt|avocat|abogado|avvocat|notar|sparkasse|insurance|versicherung|assurance|seguros|municipal|gemeinde|mairie|ayuntamiento|ministry|council|polizei|library|bibliothek|museum|stiftung|foundation|theat|cinema|boulangerie|panaderia|metzgerei|florist|blumen|tattoo|kebab|bistro)/;
const NAME_JUNK_TOK_RX = / (kita|cami|pub|gym|fitness|salon|praxis|bank|ngo|verein|association|associazione|asociacion|kino|bar|grill|spa|police|comune) /;
const nameJunk = nn => NAME_JUNK_STEM_RX.test(nn) || NAME_JUNK_TOK_RX.test(nn);

// ---------------------------------------------------------------- depolama
const countryDir = c => path.join(OUT, c.slug);
const cityFile = (c, cs) => path.join(countryDir(c), cs + ".json");
const loadJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { return d; } };
function writeJson(f, obj) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(obj)); fs.renameSync(tmp, f); }

function rebuildMeta(c) {
  const dir = countryDir(c);
  const cities = {};
  let total = 0, phones = 0;
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith(".json") && f !== "meta.json"); } catch (_) {}
  for (const f of files) {
    const d = loadJson(path.join(dir, f), null);
    if (!d || !Array.isArray(d.leads)) continue;
    const cats = {};
    let ph = 0;
    for (const l of d.leads) { cats[l.cat || "genel"] = (cats[l.cat || "genel"] || 0) + 1; if (l.phone) ph++; }
    cities[f.replace(/\.json$/, "")] = { name: d.city, total: d.leads.length, withPhone: ph, cats, osm: d.osmTotal || 0, ov: Boolean(d.ov), done: Boolean(d.doneAt), updatedAt: d.updatedAt || "" };
    total += d.leads.length; phones += ph;
  }
  writeJson(path.join(dir, "meta.json"), { country: c.name, iso: c.iso, total, withPhone: phones, updatedAt: new Date().toISOString(), cities });
}

// ülke içinde aynı firmanın (OSM kimliği) iki şehirde tekrar yer almaması için
const seenIdx = {};
function seenFor(c, exceptCity) {
  if (!seenIdx[c.iso]) {
    const m = new Map();
    let files = [];
    try { files = fs.readdirSync(countryDir(c)).filter(f => f.endsWith(".json") && f !== "meta.json"); } catch (_) {}
    for (const f of files) {
      const d = loadJson(path.join(countryDir(c), f), null);
      if (d && Array.isArray(d.leads)) d.leads.forEach(l => m.set(l.id, f.replace(/\.json$/, "")));
    }
    seenIdx[c.iso] = m;
  }
  return seenIdx[c.iso];
}

// ---------------------------------------------------------------- Overture Maps (DuckDB yardımcısı: overture.py)
const OV = { off: SOURCE === "osm", reason: "", release: "", fails: 0 };
function runPy(args, timeoutMs, env) {
  return new Promise(resolve => {
    let out = "", err = "", done = false;
    let ch;
    try { ch = spawn(E.PYTHON || "python3", [OV_PY, ...args], { env: { ...process.env, ...(env || {}) } }); }
    catch (e) { return resolve({ code: -1, out: "", err: String(e && e.message || e) }); }
    const fin = r => { if (!done) { done = true; clearTimeout(tm); resolve(r); } };
    const tm = setTimeout(() => { try { ch.kill("SIGKILL"); } catch (_) {} fin({ code: -2, out, err: err + " (zaman aşımı)" }); }, timeoutMs);
    ch.stdout.on("data", d => { out += d; if (out.length > 4e6) out = out.slice(-2e6); });
    ch.stderr.on("data", d => { err += d; if (err.length > 2e5) err = err.slice(-1e5); });
    ch.on("error", e => fin({ code: -1, out, err: String(e && e.message || e) }));
    ch.on("close", code => fin({ code, out, err }));
  });
}
async function ovProbe() {
  if (SOURCE === "osm") return;
  const r = await runPy(["--probe"], 60000);
  if (r.code === 0) { log(`Overture Maps: DuckDB hazır (${r.out.trim().slice(0, 80)})`); return; }
  OV.off = true; OV.reason = (r.err || r.out || "").trim().split("\n").pop().slice(0, 160);
  log(`⚠ Overture Maps kullanılamıyor (kod ${r.code}): ${OV.reason}`);
  if (SOURCE === "overture") { log("HATA: SOURCE=overture seçildi ama DuckDB/Python bulunamadı"); process.exit(1); }
  log("Yalnızca OpenStreetMap ile devam ediliyor.");
}
// null = olmadı (ağ/süre/sorgu), dizi = sonuç (aday kayıtlar + ilgisiz elenenler sayısı)
async function overtureBox(box, iso, tag) {
  const outFile = path.join(CACHE_DIR, `ov-${iso}-${Date.now()}.ndjson`);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const ms = Math.max(60000, Math.min(OV_TIMEOUT_MS, timeLeft() - 30000));
  const r = await runPy(["--box", box.join(","), "--iso", iso, "--out", outFile, "--cache", CACHE_DIR], ms);
  if (r.code === 3) { OV.off = true; OV.reason = "duckdb yok"; log(`${tag}: Overture için DuckDB yok — OpenStreetMap ile devam`); return null; }
  if (r.code !== 0) {
    OV.fails++;
    log(`${tag}: Overture sorgusu olmadı (kod ${r.code}): ${(r.err || "").trim().split("\n").slice(-3).join(" | ").slice(0, 400)}`);
    try { fs.unlinkSync(outFile); } catch (_) {}
    if (OV.fails >= 4) {
      OV.off = true; OV.reason = "art arda 4 sorgu hatası";
      log("⚠ Overture art arda 4 kez hata verdi — bu turda kapatıldı.");
      if (SOURCE === "overture") { log("HATA: SOURCE=overture ile Overture çalışmıyor; yukarıdaki hata satırlarına bakın."); process.exit(1); }
    }
    return null;
  }
  OV.fails = 0;
  let info = {};
  try { info = JSON.parse(r.out.trim().split("\n").pop()); } catch (_) {}
  const rows = [];
  try { for (const line of fs.readFileSync(outFile, "utf8").split("\n")) { if (line) { try { rows.push(JSON.parse(line)); } catch (_) {} } } } catch (_) {}
  try { fs.unlinkSync(outFile); } catch (_) {}
  const fmt = a => (a || []).slice(0, 16).map(x => `${x[0]}×${x[1]}`).join(", ");
  log(`${tag}: Overture ${info.release || "?"}: okunan ${info.read || 0}, ilgili kalan ${info.kept || 0} (${info.sec || "?"} sn)`);
  if (info.topKept && info.topKept.length) log(`   kalan kategoriler: ${fmt(info.topKept)}`);
  if (info.topDropped && info.topDropped.length) log(`   elenen kategoriler: ${fmt(info.topDropped)}`);
  if (info.dropReason && info.dropReason.length) log(`   eleme nedenleri: ${fmt(info.dropReason)}`);
  if (info.release) OV.release = info.release;
  return rows;
}
// Overture satırı → işlenecek sade kayıt (OSM biçimiyle aynı). Sektörü/B2B işareti olmayanlar ve ad olarak ilgisiz olanlar elenir.
function ovToEl(r, st) {
  const name = clip(r.n, 120);
  if (!name || (!r.w && !r.e)) return null;
  const nn = " " + L.normalizeForMatch(name) + " ";
  if (name.length < 3 || nameJunk(nn) || L.NONCOMPANY_NAME_RX.test(nn) || /(schule|schulen|krankenhaus|kirche|moschee|kindergarten|universitat|universitaet)\b/.test(nn)) { st.name++; return null; }
  const t = clip(r.t, 160);
  const c = classifyText(r.tp || "") || classifyText(t);   // önce firmanın kendi (özel) kategorisi, sonra üst kategoriler
  const ev = c || (B2B_STRICT ? b2bEvidence(name, t, "", false) : r.b);
  if (!ev) {
    // Adı/kategorisi B2B kanıtı vermiyor ama web sitesi var: "soft" aday — firma sitesi okununca BAŞLIK/AÇIKLAMA/BAŞLIKLAR üretici-toptan-ihracat diyorsa alınır (processEl)
    if (OV_SOFT_MAX > 0 && r.w) { st.soft = (st.soft || 0) + 1; return { id: r.id, n: name, w: r.w, e: r.e || "", p: r.p || "", a: clip(r.a, 200), t, c: "", ov: 1, soft: 1, cf: r.cf || 0 }; }
    st.sector++; const k = (r.tp || "?").slice(0, 40); st.secCats[k] = (st.secCats[k] || 0) + 1; return null;
  }
  return { id: r.id, n: name, w: r.w || "", e: r.e || "", p: r.p || "", a: clip(r.a, 200), t, c, ov: 1, cf: r.cf || 0 };
}
const digitsTail = p => String(p || "").replace(/\D/g, "").slice(-8);
const hostKey = w => { const x = L.sanitizeWebsite(w || ""); return x ? (L.extractRootDomain(x) || "") : ""; };
// İki kaynağı birleştir: aynı site / aynı ad+telefon olan Overture kaydı atılır, eksik e-posta/telefon OSM kaydına eklenir
function mergeSources(osmEls, ovEls) {
  const byHost = new Map(), byName = new Map();
  for (const x of osmEls) {
    const h = hostKey(x.w); if (h) byHost.set(h, x);
    const k = L.normalizeForMatch(x.n); if (k) { if (!byName.has(k)) byName.set(k, []); byName.get(k).push(x); }
  }
  const out = [...osmEls]; let dup = 0;
  for (const y of ovEls) {
    const h = hostKey(y.w);
    let m = h ? byHost.get(h) : null;
    if (!m) {
      const cand = byName.get(L.normalizeForMatch(y.n)) || [];
      m = cand.find(x => !digitsTail(x.p) || !digitsTail(y.p) || digitsTail(x.p) === digitsTail(y.p)) || null;
    }
    if (m) { dup++; if (!m.e && y.e) m.e = y.e; if (!m.p && y.p) m.p = y.p; if (!m.w && y.w) m.w = y.w; if (!m.c && y.c) m.c = y.c; continue; }
    out.push(y);
  }
  return { els: out, dup };
}

// ---------------------------------------------------------------- OSM öğesi → sade kayıt
const first = v => String(v || "").split(/[;,]/).map(s => s.trim()).filter(Boolean)[0] || "";
function compactEl(e) {
  const t = e.tags || {};
  const name = clip(t.name || t["name:en"] || "", 120);
  if (!name) return null;
  const w = t.website || t["contact:website"] || t.url || "";
  const em = t.email || t["contact:email"] || "";
  if (!w && !em) return null;
  const ph = t.phone || t["contact:phone"] || t.mobile || t["contact:mobile"] || "";
  const adr = [t["addr:street"], t["addr:housenumber"], t["addr:postcode"], t["addr:city"]].filter(Boolean).join(" ").trim();
  const tags = clip([t.craft, t.industrial, t.shop, t.office, t.man_made, t.wholesale, t.trade, t.product, t.description].filter(Boolean).join(" ").replace(/_/g, " "), 160);
  return { id: (e.type || "n")[0] + e.id, n: name, w: first(w), e: String(em).split(/[;,\s]+/).filter(x => x.includes("@")).slice(0, 3).join(" "), p: first(ph), a: clip(adr, 200), t: tags, c: classifyTags(t) };
}

// ---------------------------------------------------------------- firma işleme
async function scrapeSite(host) {
  const base = await Promise.race([
    L.fetchSiteEvidenceInner(host),
    new Promise(r => setTimeout(() => r({ fetched: false, text: "", plain: "", pages: [] }), 45000))
  ]);
  return base && base.fetched ? base : null;
}
const emailKindOf = (email, host) => {
  const d = (email.split("@")[1] || "").toLowerCase();
  if (host && L.baseDomain(d) === L.baseDomain(host)) return "domain";
  return L.FREE_EMAIL_PROVIDERS.has(d) ? "free" : "other";
};
const KIND_RANK = { domain: 0, other: 1, free: 2 };

// st: ok | j (firma değil) | n (iletişim yok) | s (site açılmadı) | e (uygun e-posta yok)
async function processEl(el, c, cityName) {
  const name = el.n;
  const nn = " " + L.normalizeForMatch(name) + " ";
  if (name.length < 3 || nameJunk(nn) || L.NONCOMPANY_NAME_RX.test(nn)) return { st: "j" };
  if (consumerService(name, el.t, "")) return { st: "j" };
  if (!el.soft && !b2bEvidence(name, el.t, "", !el.ov && el.c)) return { st: "b" };
  let host = "";
  const web = L.sanitizeWebsite(el.w);
  if (web) { host = L.extractRootDomain(web); if (!host || L.DIR_BAD_HOST_RX.test(host)) host = ""; }
  const osmEmails = el.e.split(" ").map(x => L.sanitizeEmail(x)).filter(Boolean);
  if (!host && !osmEmails.length) return { st: "n" };
  if (el.soft && !host) return { st: "n" };

  let site = null;
  if (host) {
    const dead = (await hostExists(host)) === false && (await hostExists("www." + host)) !== true;
    if (!dead) site = await scrapeSite(host);
  }
  if (!site && !osmEmails.length) return { st: "s" };

  let identityOk = null, ex = null, sg = null;
  if (site) {
    const plain = site.plain || site.text;
    identityOk = L.checkCompanyIdentity(name, plain);
    const rel = L.assessSectorRelevance({ text: site.text, plain: site.plain }, name, host, "", c.name);
    if (rel.nonCompany || rel.junk) return { st: "j" };
    sg = pageSignals(site.text);
    if (el.soft && !siteB2b(sg)) return { st: "b" };                  // soft aday: site kendisi üretici/toptan/ihracat... demiyor
    ex = L.extractContactsFromRawContent(site.text, host, c.name);
  }
  if (el.soft && !site) return { st: "s" };
  // Aday e-postalar: sitede bulunanlar + OSM'de bu firmaya ait etiketlenmiş olanlar
  const cand = [];
  const push = (em, fromOsm) => { const e = L.sanitizeEmail(em); if (e && !cand.some(x => x.e === e)) cand.push({ e, osm: fromOsm }); };
  if (ex) (ex.allEmails && ex.allEmails.length ? ex.allEmails : ex.email ? [ex.email] : []).forEach(x => push(x, false));
  osmEmails.forEach(x => push(x, true));
  const good = [];
  for (const x of cand) {
    const d = x.e.split("@")[1] || "";
    if (!d || !(await mailDomainOk(d))) continue;
    const kind = emailKindOf(x.e, host);
    // Doğruluk kuralları (Türkiye ile aynı): site firma adını doğrulamıyorsa yalnızca sitenin kendi alan adındaki e-posta;
    // OSM'de firmanın kendi kaydına yazılmış e-posta zaten firmaya aittir.
    if (!x.osm) {
      if (kind === "other" && identityOk !== true) continue;
      if (kind === "free" && identityOk === false) continue;
    }
    good.push({ ...x, kind });
  }
  if (!good.length) return { st: "e" };
  good.sort((a, b) => (KIND_RANK[a.kind] - KIND_RANK[b.kind]) || (Number(b.osm) - Number(a.osm)));
  const best = good[0];

  // Telefon: ülke kuralına uyuyorsa kabul; ülke kodu YOKSA (yerel yazım: "91 234 56 78") ve uzunluk makulse yine kabul; başka ülke koduyla başlıyorsa ele
  const phoneOk = p => {
    const s = L.sanitizePhone(p); if (!s) return "";
    if (L.evaluateCorporatePhone(s, c.name).valid) return s;
    const cl = s.replace(/[\s().-]/g, "");
    return (!/^(\+|00)/.test(cl) && cl.length >= 8 && cl.length <= 13) ? s : "";
  };
  const phones = [];
  const seenPh = new Set();
  [phoneOk(el.p), phoneOk(ex && ex.phone), ...((ex && ex.allPhones) || []).map(phoneOk)].forEach(p => {
    if (!p) return;
    const d = String(p).replace(/\D/g, ""), k = d.length >= 9 ? d.slice(-9) : d;      // aynı numara +971… ve 971… diye iki kez yazılmasın
    if (seenPh.has(k)) return;
    seenPh.add(k); phones.push(p);
  });

  const raw = site ? site.text : "";
  const title = clip(L.htmlToPlainText((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw) || [])[1] || ""), 120);
  const desc = clip((/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(raw) || /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(raw) || [])[1] || "", 160);
  if (consumerService(name, el.t, title)) return { st: "j" };
  // Sektör: yapısal etiket (OSM/Overture kategorisi) > site içeriği puanı > ad+başlık+açıklama sözcükleri; ikinci/üçüncü sektörler c2
  const scored = sg ? classifyFromSite(name, el.t, host, sg) : [];
  const cat = el.c || scored[0] || classifyText([name, el.t, title, desc, host].join(" ")) || "genel";
  const c2 = scored.filter(x => x !== cat).slice(0, 2);
  return {
    st: "ok",
    lead: {
      id: el.id, name, cat, city: cityName, country: c.name,
      website: host, email: best.e, allEmails: good.map(x => x.e).slice(0, 5), emailKind: best.kind,
      phone: phones[0] || "", dirPhone: phoneOk(el.p), allPhones: phones.slice(0, 4),
      whatsapp: (ex && ex.whatsapp) || "", address: clip((ex && ex.address) || el.a, 220), linkedin: (ex && ex.linkedin) || "", instagram: (ex && ex.instagram) || "",
      decisionMaker: clip(ex && ex.decisionMaker, 90), contactUrl: (site && site.contactUrl) || "", pagesScanned: site ? (site.pages || []).length : 0,
      guessed: false, identityOk, locationOk: true, osm: !el.ov, src: site ? (best.osm ? (el.ov ? "overture+site" : "osm+site") : "site") : (el.ov ? "overture" : "osm"),
      tags: clip([el.t, cat].join(" "), 160), title, desc, verifiedAt: today(),
      ...(c2.length ? { c2 } : {}), ...(el.soft ? { ev: 1 } : {}), rc: RC_VER
    }
  };
}

// ---------------------------------------------------------------- Overture kayıtlarını sonradan temizleme
// overture.py içindeki DENY_RX / STRONG_RX ile AYNI desen (ikisini birlikte güncelleyin). Daha önce kaydedilmiş Overture
// firmalarının etiket metninde (taksonomi sözcükleri) ilgisiz kategori geçiyorsa bir kez silinir; d.clean sürümü yazılır.
const OV_CLEAN_VER = 5;
const OV_DENY_RX = new RegExp("\\b(school|schools|universit\\w*|college|kindergarten|preschool|nursery|day ?care|child ?care|tutor\\w*|driving school|education\\w*|academy|hospital|clinic|doctor|physician|dentist|dental clinic|medical center|urgent care|nursing home|retirement|veterinar\\w*|animal (hospital|shelter)|church|mosque|temple|synagogue|religious|place of worship|cathedral|monastery|government|public service|police|fire (station|department)|embassy|consulate|courthouse|city hall|town hall|post office|military|prison|jail|library|museum|park|garden|cemetery|funeral|crematorium|stadium|sports|gym|fitness|yoga|swimming|golf|bowling|playground|hotel|hostel|motel|resort|inn|guest house|bed and breakfast|restaurant|cafe|coffee|bar|pub|bakery|diner|fast food|pizza|nightclub|casino|theat(er|re)|cinema|salon|barber|hair|spa|beauty|nail|tattoo|massage|bank|atm|credit union|currency|money transfer|insurance|real estate|realtor|lawyer|attorney|legal|notary|accountant|tax service|bail bond|pawn|dating|wedding|photograph\\w*|event planning|party|florist|gift|toy|jewel\\w*|bridal|clothing store|boutique|supermarket|grocery|convenience|liquor|tobacco|vape|pharmacy|drugstore|optician|optometr\\w*|eyewear|hearing|laundromat|dry clean\\w*|car wash|gas station|fuel station|charging station|parking|car rental|taxi|airport|train station|bus station|bus stop|subway|ferry terminal|travel agency|tour\\w*|campground|rv park|housing|apartment|condominium|dormitory|shelter|charity|non ?profit|social service|community center|club|association|political|volunteer|neighborhood|beach|mountain|lake|river|travel service\\w*|travel agenc\\w*|travel agent\\w*|visa service\\w*|immigration|ticket\\w*|holiday|tourism|financial|finance|loan|mortgage|accounting|bookkeep\\w*|stock broker\\w*|mobile phone store|phone store|cell phone|phone repair|appliance\\w*|repair service\\w*|repair shop|repair center|pest control|handyman|maid|housekeep\\w*|mover|movers|moving (service|compan)\\w*|laundry|tailor\\w*|alteration\\w*|sewing|locksmith|automotive repair|auto repair|car repair|car body|body shop|auto body|car dealer\\w*|used car\\w*|oil change|window tint\\w*|car detailing|towing|babysit\\w*|nanny|wellness|massage|physiotherap\\w*|chiropract\\w*|tutoring|nursery)\\b");
const OV_STRONG_RX = new RegExp("\\b(business to business|manufactur\\w*|wholesal\\w*|distribut\\w*|factory|industrial|machinery|import export|b2b)\\b");
// B2B kanıtı (B2B_STRICT=0 ile kapatılır): üretici / toptan / fabrika / ekipman / dağıtıcı / ihracat... ya da 25 sektör sözcüğünden biri ad+etiket(+site başlığı)nda geçmeli
const B2B_STRICT = String(E.B2B_STRICT === undefined ? "1" : E.B2B_STRICT) !== "0";
const B2B_A_RX = new RegExp("\\b(manufactur\\w*|factory|factories|producers?|production (?:company|co|facility|plant|unit)|wholesal\\w*|distribut\\w*|suppliers?|supplies|exporters?|importers?|export|import|industrial|industry|industries|industrie|industria|industriel|equipment|machiner\\w*|machines?|trading|traders?|fabricat\\w*|processing|processors?|engineering|contracting|contractors?|logistics|freight|cargo|packag\\w*|materials|foundry|mills?|refiner\\w*|b2b|oem|seafoods?|poultry|snacks?|sweets|biscuits?|dates|nuts|spices?|frozen|mineral water|bottled water|dairy|cheese|beverages?|confectioner\\w*|hersteller|produktion|fertigung|grosshandel|grossist\\w*|fabrik\\w*|fabricant\\w*|fabricante\\w*|produttor\\w*|fabbrica|mayorista\\w*|grossiste\\w*|ingrosso|distribuidor\\w*|distributeur\\w*|distributor\\w*|lieferant\\w*|fournisseur\\w*|proveedor\\w*|fornitor\\w*|uretici|imalat\\w*|sanayi|fabrika|toptan\\w*|ihracat\\w*|ithalat\\w*|atacad\\w*|fornecedor\\w*|exportadora|importadora|equipamentos?|maquinas?|producao|fabrica|fabriek|fabrikant\\w*|groothandel|productie|leverancier\\w*|apparatuur|handelsonderneming|fabryk\\w*|producent\\w*|hurtown\\w*|przemysl\\w*|dystrybutor\\w*|dostawc\\w*|maszyn\\w*|urzadzen\\w*|eksport\\w*|tovarn\\w*|tovaren|vyrobc\\w*|vyrobca|velkoobchod\\w*|prumysl\\w*|dodavatel\\w*|zarizeni|tillverkare|grossist|industri\\w*|leverantor\\w*|maskiner|utstyr|udstyr|tehdas|valmistaja|tukku\\w*|teollisuus|toimittaja|koneet|laitteet|vienti|tuonti|gyar\\w*|gyarto\\w*|nagykereskedes\\w*|ipari|forgalmazo|beszallito|berendezes\\w*|producator\\w*|angro|distribuitor\\w*|furnizor\\w*|utilaje|echipamente|tvornic\\w*|proizvodjac\\w*|proizvajalec\\w*|veleprodaj\\w*|veletrgovin\\w*|dobavljac\\w*|dobavitelj\\w*|uvoz|izvoz|gamykl\\w*|gamintoj\\w*|didmen\\w*|pramon\\w*|tiekej\\w*|rupnic\\w*|razotaj\\w*|vairumtirdzniec\\w*|tehas|tootja|hulgimuuk|toostus|tarnija|prodhues\\w*|shumic\\w*|furnizues\\w*|pajisj\\w*|nha may|san xuat|nha san xuat|ban buon|cong nghiep|nha phan phoi|thiet bi|may moc|xuat nhap khau|pabrik|produsen|pengeluar|pengilang|kilang|grosir|borong|pemborong|perindustrian|pengedar|pemasok|pembekal|peralatan|mesin|ekspor|eksport|impor|perdagangan|uretim|makin\\w*|makina|ekipman|ticaret|ambalaj|tekstil|plastik|kimya|insaat|otomotiv|gida|mobilya)\\b", "i");
// Latin olmayan yazılar (Kiril, Yunanca, Arapça, İbranice, Farsça, Çince, Japonca, Korece, Tayca, Hintçe): normalizeForMatch bunları sildiği için ayrı, ham metin üzerinden
const B2B_U1_RX = new RegExp("(?<![\\p{L}\\p{N}])(?:завод\\w*|фабрик\\w*|производител\\w*|производств\\w*|виробник\\w*|виробництв\\w*|оптов\\w*|оптовик\\w*|промышленн\\w*|промислов\\w*|индустри\\w*|поставщик\\w*|постачальник\\w*|дистрибьютор\\w*|дистрибутор\\w*|оборудован\\w*|обладнанн\\w*|станк\\w*|экспорт\\w*|импорт\\w*|експорт\\w*|імпорт\\w*|торговая компания|торговый дом|произвођач\\w*|велепродаја|индустрија|добављач\\w*|опрема|доставчик\\w*|εργοστ[αά]σι\\w*|βιομηχαν\\w*|χονδρικ\\w*|χονδρεμπ[οό]ρ\\w*|παραγωγ\\w*|κατασκευαστ\\w*|προμηθευτ\\w*|εξοπλισμ\\w*|μηχαν[ηή]ματ\\w*|εισαγωγ\\w*|εξαγωγ\\w*)", "u");
const B2B_U2_RX = new RegExp("(?:مصنع|مصانع|تصنيع|صناعه|صناعي|صناعات|بالجمله|جمله|موزع|مورد|معدات|الات|استيراد|تصدير|مقاولات|هندسه|تعبئه|تغليف|تجاره|كارخانه|توليد|عمده|صنعت|تجهيزات|واردات|صادرات|تامين|מפעל|יצרן|ייצור|סיטונא|תעשי|ציוד|יבוא|יצוא|工厂|工廠|制造|製造|生产|生產|批发|批發|工业|工業|设备|設備|机械|機械|供应|供應|贸易|貿易|进出口|進出口|实业|實業|制品|製品|包装|包裝|加工|五金|化工|塑料|塑膠|纺织|紡織|食品|工場|製作所|卸売|商事|部品|産業|製薬|化学|鉄鋼|繊維|공장|제조|생산|도매|산업|공업|유통|장비|기계|수출|수입|무역|식품|화학|철강|โรงงาน|ผู้ผลิต|ขายส่ง|อุตสาหกรรม|ผู้จัดจำหน่าย|อุปกรณ์|เครื่องจักร|นำเข้า|ส่งออก|कारखाना|निर्माता|उत्पादन|थोक|उद्योग|वितरक|उपकरण|मशीन|निर्यात|आयात)", "u");
const normU = s => String(s || "").toLowerCase().replace(/[\u064B-\u065F\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/[ىی]/g, "ي").replace(/ک/g, "ك").replace(/ة/g, "ه");
const b2bUnicode = s => { const u = normU(s); return B2B_U1_RX.test(u) || B2B_U2_RX.test(u); };
function b2bEvidence(name, tags, title, osmStructuredCat) {
  if (!B2B_STRICT || osmStructuredCat) return true;              // OSM: sektör etiketten (industrial/craft/office) geliyorsa yapısal kanıttır
  const norm = x => " " + L.normalizeForMatch(String(x || "").replace(/_/g, " ")) + " ";
  return B2B_A_RX.test(norm([name, tags].join(" ")) + norm(title)) || Boolean(classifyText([name, tags].join(" "))) || b2bUnicode([name, tags, title].join(" "));
}
// Tüketiciye hizmet veren firmalar (fotoğrafçı, düğün, güzellik, spor, kurs, emlak, klinik...): ad + etiket + site başlığına bakılır; adda/etikette güçlü B2B ifadesi varsa elenmez
const CONSUMER_DENY_RX = new RegExp("\\b(photograph\\w*|photo studio|photobooth|videograph\\w*|cinematograph\\w*|wedding\\w*|bridal|bride|honeymoon|salons?|barber\\w*|hair ?(?:dress\\w*|stylist|cut|transplant)|nail (?:bar|salon|studio|art)|make ?up|tattoo\\w*|eyebrow|eyelash|waxing|beauty (?:center|centre|parlou?r|clinic|lounge|studio)|day spa|massage|wellness|aesthetic\\w*|botox|gyms?|fitness|yoga|pilates|crossfit|personal train\\w*|martial art\\w*|dance (?:studio|school|academy)|zumba|tutor\\w*|tuition|coaching|ielts|toefl|academy|training (?:center|centre|institute)|language (?:center|centre|school)|driving (?:school|institute)|music (?:school|lessons)|nurser(?:y|ies)|kindergarten|preschool|day ?care|schools?|college|universit\\w*|montessori|event (?:planner|planning|management|organi[sz]\\w*)|party (?:planner|rental|supplies)|dj|karaoke|night ?club|casino|escape room|amusement|balloon\\w*|real estate|realty|realtor|property (?:management|consult\\w*|broker\\w*|dealer\\w*)|estate agen\\w*|travel agen\\w*|travel (?:and )?tours?|tour operator|tours|vacation rental|visa (?:service\\w*|consult\\w*)|immigration|umrah|hajj|law firm|lawyer|attorney|advocate\\w*|legal consult\\w*|notary|accountan\\w*|auditing|tax consult\\w*|bookkeep\\w*|insurance (?:agen\\w*|broker\\w*)|recruit\\w*|staffing|manpower|translat\\w*|typing (?:center|centre)|pro services|business setup|company formation|clinics?|dentist|dental (?:care|center|centre)|physio\\w*|chiropract\\w*|therapy (?:center|centre|clinic)|therapist|psycholog\\w*|counsel\\w*|hospital|polyclinic|optician|optical (?:center|centre|shop|store)|veterinar\\w*|pet (?:shop|grooming|care|boarding)|ayurved\\w*|homeopath\\w*|astrolog\\w*|psychic|tarot|boutique|florist|flower (?:shop|boutique)|gift shop|car (?:rental|wash|detailing)|rent a car|limousine|taxi|valet|laundry|dry clean\\w*|tailors?|tailoring|alteration|maid|nanny|babysit\\w*|graphic design\\w*|web design\\w*|logo design|freelanc\\w*|artist|art gallery|gallery|calligraph\\w*|illustrat\\w*|animation studio|video production|influencer|content creat\\w*|kuafor|guzellik merkezi|dugun|fotograf\\w*|okul\\w*|kres|dershane|emlak|gayrimenkul|seyahat|klinik|poliklinik|veteriner)\\b", "i");
const CONSUMER_STRONG_RX = new RegExp("\\b(manufactur\\w*|wholesal\\w*|factory|factories|industrial|distribut\\w*|exporter|importer|equipment|machiner\\w*)\\b", "i");
function consumerService(name, tags, title) {
  const norm = x => " " + L.normalizeForMatch(String(x || "").replace(/_/g, " ")) + " ";
  const strongTx = norm([name, tags].join(" "));
  return CONSUMER_DENY_RX.test(strongTx + norm(title)) && !CONSUMER_STRONG_RX.test(strongTx);
}
function cleanOvLeads(d) {
  if (!d || !Array.isArray(d.leads) || d.clean === OV_CLEAN_VER) return 0;
  const before = d.leads.length;
  const isOv = l => l && /^g[0-9a-f]{14}$/.test(String(l.id));
  d.leads = d.leads.filter(l => {
    if (l && consumerService(l.name, l.tags, l.title)) return false;             // tüketici hizmeti (tüm kaynaklar)
    if (l && !l.ev && !b2bEvidence(l.name, l.tags, l.title, l.osm && l.cat && l.cat !== "genel")) return false;   // B2B kanıtı yok
    if (!isOv(l)) return true;                                                  // aşağısı yalnız Overture kayıtları
    const tx = String(l.tags || "").toLowerCase().replace(/_/g, " ");
    return !(OV_DENY_RX.test(tx) && !OV_STRONG_RX.test(tx));
  });
  // Boyut üst sınırı: şehirde Overture kaynaklı firma OV_KEEP'ten fazlaysa, sektörü belli olanlar önce kalacak şekilde kes
  const ovAll = d.leads.filter(isOv);
  if (ovAll.length > OV_KEEP) {
    const ranked = ovAll.map((l, k) => ({ l, k })).sort((a, b) => (Number((b.l.cat || "genel") !== "genel") - Number((a.l.cat || "genel") !== "genel")) || (a.k - b.k));
    const keep = new Set(ranked.slice(0, OV_KEEP).map(o => o.l.id));
    d.leads = d.leads.filter(l => !isOv(l) || keep.has(l.id));
  }
  d.clean = OV_CLEAN_VER;
  return before - d.leads.length;
}

// ---------------------------------------------------------------- mevcut "genel" firmaları yeniden sınıflandırma
// Daha önce yalnız ad/başlık/açıklamaya bakılarak "genel" kalan firmaların ana sayfası (başlık, açıklama, anahtar sözcük, başlıklar, menü, gövde)
// bir kez okunur; sektörü bulunursa cat/c2 güncellenir. l.rc = sürüm işareti (başarısız da olsa tekrar denenmez). Süre biterse kaldığı yerden sürer.
async function siteHome(host) {
  for (const u of [`https://${host}/`, `https://www.${host}/`]) { const r = await sitePage(u, 7000); if (r) return r; }
  return null;
}
async function reclassCity(d, cityName, c, file) {
  const tag = `[${c.iso}] ${cityName}`;
  const todo = d.leads.filter(l => l && l.website && (!l.cat || l.cat === "genel") && l.rc !== RC_VER);
  if (!todo.length) { d.rcV = RC_VER; return { partial: false, changed: 0 }; }
  let i = 0, changed = 0, fail = 0, last = Date.now(), stopped = false;
  const worker = async () => {
    while (i < todo.length) {
      if (timeLeft() < 40000) { stopped = true; return; }
      const l = todo[i++];
      let r = null;
      try { r = await siteHome(l.website); } catch (_) {}
      l.rc = RC_VER;
      if (!r) { fail++; continue; }
      const sg = pageSignals(r.text);
      const cats = classifyFromSite(l.name, String(l.tags || "").replace(/\bgenel\b/g, " "), l.website, sg);
      if (cats.length) {
        l.cat = cats[0];
        const c2 = cats.slice(1, 3); if (c2.length) l.c2 = c2;
        l.tags = clip([String(l.tags || "").replace(/\bgenel\b/g, "").trim(), cats[0]].filter(Boolean).join(" "), 160);
        changed++;
      }
      if (!l.title && sg.title) l.title = clip(sg.title, 120);
      if (!l.desc) { const dm = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(r.text) || /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(r.text); if (dm) l.desc = clip(dm[1], 160); }
      if (Date.now() - last > 60000) { last = Date.now(); d.updatedAt = new Date().toISOString(); writeJson(file, d); log(`${tag}: sektör yeniden sınıflandırma ${Math.min(i, todo.length)}/${todo.length} • taşınan ${changed}`); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, worker));
  if (!stopped) d.rcV = RC_VER;
  d.updatedAt = new Date().toISOString(); writeJson(file, d);
  log(`${tag}: sektör yeniden sınıflandırma ${stopped ? "yarım" : "bitti"} — ${Math.min(i, todo.length)}/${todo.length} firma okundu, ${changed} tanesi gerçek sektörüne taşındı (site açılmadı ${fail})`);
  return { partial: stopped, changed };
}

// ---------------------------------------------------------------- şehir birimi
async function runUnit(u) {
  const c = u.country, cs = slug(u.city);
  const file = cityFile(c, cs);
  let d = loadJson(file, null);
  const wantOv = SOURCE !== "osm" && !OV.off;           // bu şehirde Overture da kullanılacak mı
  const needSoft = OV_SOFT_MAX > 0 && wantOv && Boolean(d) && Boolean(d.ov) && d.softV !== SOFT_VER;   // eskiden soft aday olmadan bitmiş şehir: yalnız Overture ile bir kez daha geçilir (OSM yeniden sorgulanmaz)
  const wantOsm = SOURCE !== "overture" && !needSoft;
  const fresh = d && d.doneAt && dayNum() - Math.floor(Date.parse(d.doneAt) / 86400000) < REFRESH_DAYS && !needSoft;
  const cleaned = d ? cleanOvLeads(d) : 0;
  // Mevcut "genel" firmaların sektörünü site içeriğinden bul (bir kez)
  let rcChanged = 0;
  if (RECLASS && d && Array.isArray(d.leads) && d.leads.length && d.rcV !== RC_VER) {
    const rr = await reclassCity(d, u.city, c, file);
    rcChanged = rr.changed;
    if (rr.partial) return "partial";
  }
  // Eskiden yalnız OSM ile bitmiş şehir: Overture açıksa bir kez daha geçilir (yeni adaylar eklenir, eski firmalar korunur)
  if (fresh && (!wantOv || d.ov)) {
    if (rcChanged && !cleaned) return "done";
    if (cleaned) { d.updatedAt = new Date().toISOString(); writeJson(file, d); log(`[${c.iso}] ${u.city}: eski kayıtlardan ${cleaned} ilgisiz/fazla Overture firması temizlendi (kalan ${d.leads.length})`); return "done"; }
    return "skip";
  }
  if (!d) d = { v: 1, city: u.city, country: c.name, iso: c.iso, leads: [], rej: {}, clean: OV_CLEAN_VER };
  if (cleaned) log(`[${c.iso}] ${u.city}: eski kayıtlardan ${cleaned} ilgisiz/fazla Overture firması temizlendi`);
  if (fresh && wantOv && !d.ov) delete d.doneAt;
  if (needSoft) delete d.doneAt;
  d.leads = d.leads || []; d.rej = d.rej || {};
  const tag = `[${c.iso}] ${u.city}`;

  // 1) şehir konumu
  if (!d.geo) {
    const g = await geocode(u);
    if (g === "err") { log(`${tag}: konum servisi yanıt vermedi — sonraki tura`); return "retry"; }
    if (g === null) { d.geo = null; d.doneAt = today(); d.note = "konum bulunamadı"; d.updatedAt = new Date().toISOString(); writeJson(file, d); log(`${tag}: OpenStreetMap'te bulunamadı`); return "done"; }
    d.geo = g;
  }

  // 2a) OSM adayları (önbellekli: tur arası devam)
  const cacheFile = path.join(CACHE_DIR, `w-${c.iso}-${cs}.osm.json`);
  let osmEls = [];
  if (wantOsm) {
    let got0 = null;
    const cc = loadJson(cacheFile, null);
    if (cc && Array.isArray(cc.els) && Date.now() - cc.at < OSM_CACHE_DAYS * 86400000) got0 = cc.els;
    if (!got0) {
      const got = await overpassBox(d.geo.box, Boolean(d.split));
      if (got === null) {
        d.split = true; d.updatedAt = new Date().toISOString(); writeJson(file, d);
        if (!wantOv) { log(`${tag}: Overpass yanıt vermedi — sonraki tura (kutu 4'e bölünecek)`); return "retry"; }
        log(`${tag}: Overpass yanıt vermedi — bu turda yalnız Overture ile devam`);
        got0 = [];
      } else {
        if (got.split) d.split = true;
        const seen = new Set();
        got0 = [];
        for (const e of got.els) { const x = compactEl(e); if (x && !seen.has(x.id)) { seen.add(x.id); got0.push(x); } }
        writeJson(cacheFile, { at: Date.now(), els: got0 });
      }
    }
    osmEls = got0;
  }
  // 2b) Overture Maps adayları (önbellekli)
  let ovEls = [];
  const ovCacheFile = path.join(CACHE_DIR, `w-${c.iso}-${cs}.ov.json`);
  if (wantOv) {
    let ovGot = null;
    const oc = loadJson(ovCacheFile, null);
    if (oc && Array.isArray(oc.els) && Date.now() - oc.at < OV_CACHE_DAYS * 86400000) ovGot = oc;
    if (!ovGot) {
      const rows = await overtureBox(d.geo.box, c.iso, tag);
      if (rows === null) {
        // geçici hata: iki kez dene; sonra Overture'suz bitir (OSM yeterliyse)
        d.ovTry = (d.ovTry || 0) + 1;
        if (OV.off || SOURCE === "both" && d.ovTry >= 3 && osmEls.length) {
          log(`${tag}: Overture alınamadı — ${OV.off ? "kapalı" : "3 deneme"}, OpenStreetMap ile devam`);
        } else { d.updatedAt = new Date().toISOString(); writeJson(file, d); return "retry"; }
        ovGot = { els: [], failed: true };
      } else {
        const stx = { name: 0, sector: 0, secCats: {} };
        const seen = new Set(); let list = [];
        for (const r of rows) { const x = ovToEl(r, stx); if (x && !seen.has(x.id)) { seen.add(x.id); list.push(x); } }
        const before = list.length;
        // Sektörü belli (kategori kodlu) firmalar önce; sonra sektörü belirsiz "genel" olanlar. Sıralama kararlı: grup içinde e-postalılar/güven puanı sırası korunur
        list = list.map((x, k) => ({ x, k })).sort((a, b) => (Number(!a.x.soft) - Number(!b.x.soft)) * -1 || (Number(Boolean(b.x.c)) - Number(Boolean(a.x.c))) || (a.k - b.k)).map(o => o.x);
        if (OV_SOFT_MAX > 0) { let nsoft = 0; list = list.filter(x => !x.soft || ++nsoft <= OV_SOFT_MAX); }
        if (list.length > OV_KEEP) list = list.slice(0, OV_KEEP);
        log(`${tag}: Overture ${rows.length} ilgili yer → ${list.length} aday (ad ilgisiz ${stx.name}, sektör belirsiz ${stx.sector} elendi${before > list.length ? ", üst sınırdan kesilen " + (before - list.length) : ""})`);
        const sc = Object.entries(stx.secCats).sort((a, b) => b[1] - a[1]).slice(0, 10).map(x => `${x[0]}×${x[1]}`).join(", ");
        if (sc) log(`   sektörü belirsiz diye elenen kategoriler: ${sc}`);
        ovGot = { at: Date.now(), els: list };
        writeJson(ovCacheFile, ovGot);
      }
    }
    ovEls = ovGot.els;
    d.ovFailed = Boolean(ovGot.failed);
  }
  let els = osmEls;
  if (wantOv) {
    const m = mergeSources(osmEls, ovEls);
    els = m.els;
    log(`${tag}: kaynaklar → OSM ${osmEls.length} + Overture ${ovEls.length} (tekrar ${m.dup}) = ${els.length} aday`);
  }
  if (!needSoft) { d.osmTotal = els.length; d.srcCount = { osm: osmEls.length, ov: ovEls.length }; }

  // 3) kuyruk: bu şehirde işlenmemiş, başka şehirde yer almamış olanlar
  const seenIds = seenFor(c);
  const have = new Set(d.leads.map(l => l.id));
  const now = dayNum();
  const haveHosts = new Set(d.leads.map(l => l && l.website).filter(Boolean));       // aynı site zaten kayıtlıysa (ör. OSM'den gelmişse) Overture kopyası alınmaz
  const queue = els.filter(x => !have.has(x.id) && !(seenIds.get(x.id) && seenIds.get(x.id) !== cs) && !(d.rej[x.id] && now - d.rej[x.id] < REJECT_DAYS) && !(x.w && haveHosts.has(hostKey(x.w))));
  queue.sort((a, b) => (Number(Boolean(a.soft)) - Number(Boolean(b.soft))) || (Number(Boolean(b.e)) - Number(Boolean(a.e))) || (Number(Boolean(b.w)) - Number(Boolean(a.w))) || ((b.cf || 0) - (a.cf || 0)));
  log(`${tag}: ${els.length} aday, işlenecek ${queue.length}, hazır ${d.leads.length}`);

  const st = { ok: 0, j: 0, n: 0, s: 0, e: 0 };
  let i = 0, lastFlush = Date.now(), stopped = false;
  const flush = (quiet) => {
    d.updatedAt = new Date().toISOString(); writeJson(file, d); lastFlush = Date.now();
    if (!quiet) log(`${tag}: ilerleme ${Math.min(i, queue.length)}/${queue.length} • hazır ${d.leads.length} firma`);
  };
  const worker = async () => {
    while (i < queue.length) {
      if (timeLeft() < 40000) { stopped = true; return; }
      const el = queue[i++];
      let r;
      try { r = await processEl(el, c, u.city); } catch (e) { r = { st: "s" }; }
      st[r.st] = (st[r.st] || 0) + 1;
      if (r.st === "ok") { d.leads.push(r.lead); seenIds.set(el.id, cs); }
      else if (r.st === "j" || r.st === "s" || r.st === "e" || r.st === "b") d.rej[el.id] = now;
      if (Date.now() - lastFlush > 60000) flush(false);
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, Math.max(1, queue.length)) }, worker));
  const complete = !stopped && i >= queue.length;
  if (complete) { d.doneAt = today(); if (wantOv && !d.ovFailed) { d.ov = true; d.softV = SOFT_VER; } d.rcV = RC_VER; delete d.ovTry; }
  // eski reddedilenleri temizle (dosya şişmesin)
  for (const k of Object.keys(d.rej)) if (now - d.rej[k] >= REJECT_DAYS) delete d.rej[k];
  flush(true);
  const withPh = d.leads.filter(l => l.phone).length;
  log(`${tag}: ${complete ? "BİTTİ" : "yarım"} — ${d.leads.length} firma (e-posta ${d.leads.length}, telefon ${withPh}) • elenen: firma-değil ${st.j}, b2b-kanıtı-yok ${st.b || 0}, site-açılmadı ${st.s}, e-posta-yok ${st.e}`);
  if (complete) { for (const f of [cacheFile, ovCacheFile]) { try { fs.unlinkSync(f); } catch (_) {} } }
  return complete ? "done" : "partial";
}

// ---------------------------------------------------------------- ana akış
function pickCountries() {
  const all = Object.keys(GEO);
  if (ONLY_C.includes("all") || ONLY_C.includes("hepsi")) return all;
  return all.filter(n => ONLY_C.includes(n.toLowerCase()) || ONLY_C.includes(GEO[n].iso.toLowerCase()) || ONLY_C.includes(slug(n)));
}
const DENSE = new Set(["DE", "FR", "GB", "US", "NL", "IT", "ES", "PL", "CH", "AT", "BE", "CZ", "JP", "CA", "AU", "SE", "NO", "DK", "FI", "PT", "RU", "IN", "CN", "BR"]);
const COUNTRIES = pickCountries().map((n, idx) => ({ name: n, iso: GEO[n].iso, slug: slug(n), idx, cities: GEO[n].cities }));
// Ülkeler bilgisayarlara (SHARD) bölünür; bir ülke hep aynı bilgisayarda (meta.json çakışmasın)
function assignCountries(list, n) {
  const loads = Array.from({ length: n }, () => 0), map = {};
  [...list].sort((a, b) => b.cities.length * (DENSE.has(b.iso) ? 3 : 1) - a.cities.length * (DENSE.has(a.iso) ? 3 : 1)).forEach(c => {
    let k = 0; for (let j = 1; j < n; j++) if (loads[j] < loads[k]) k = j;
    map[c.iso] = k; loads[k] += c.cities.length * (DENSE.has(c.iso) ? 3 : 1);
  });
  return map;
}
const SHARD_OF = assignCountries(COUNTRIES, SHARDS);
const MINE = COUNTRIES.filter(c => SHARDS === 1 || SHARD_OF[c.iso] === SHARD);
// Sıra: önce her ülkenin en büyük şehri, sonra ikincisi ... (her ülkede en az başkent/büyük şehir hızla dolsun)
const UNITS = [];
const maxCities = Math.max(0, ...MINE.map(c => c.cities.length));
for (let i = 0; i < maxCities; i++) for (const c of MINE) {
  const ct = c.cities[i]; if (!ct) continue;
  if (ONLY_CITIES.length && !ONLY_CITIES.includes(L.normalizeForMatch(ct[0])) && !ONLY_CITIES.includes(L.normalizeForMatch(ct[1]))) continue;
  UNITS.push({ country: c, city: ct[0], search: ct[1], iso: c.iso });
}

async function main() {
  // Zorla durdurulan turdan sonra yalnızca özet dosyalarını (meta.json) yeniden kurar
  if (E.META_ONLY) { for (const c of MINE) { try { rebuildMeta(c); } catch (_) {} } console.log("meta.json dosyaları yeniden kuruldu"); process.exit(0); }
  log(`dünya taraması: bilgisayar ${SHARD + 1}/${SHARDS}, ${MINE.length} ülke, ${UNITS.length} şehir, süre ${Math.round(BUDGET_MS / 60000)} dk, ${WORKERS} paralel, kaynak ${SOURCE}`);
  await ovProbe();
  let pending = 0, done = 0, skipped = 0;
  const touched = new Set();
  for (const u of UNITS) {
    if (timeLeft() < 90000) { pending++; continue; }
    let r;
    try { r = await runUnit(u); } catch (e) { log(`[${u.iso}] ${u.city}: HATA ${String(e && e.message || e).slice(0, 120)}`); r = "retry"; }
    if (r === "skip") skipped++;
    else if (r === "done") { done++; touched.add(u.country); }
    else { pending++; touched.add(u.country); }
    if (r !== "skip") rebuildMeta(u.country);
  }
  for (const c of touched) rebuildMeta(c);
  log(`özet: bitti ${done}, atlandı(güncel) ${skipped}, devam edecek ${pending}`);
  process.exit(pending > 0 ? 10 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
