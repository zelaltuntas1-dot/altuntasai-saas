#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Birleşik Krallık hükümetinin (Defra / data.gov.uk) YAYIMLADIĞI "onaylı işletme" listelerini uygulamanın okuduğu biçime çevirir:
  - List of establishments in non-EU countries approved to export animal products to GB  (AB dışı ülkeler)
  - List of EU and EFTA approved establishments                                         (AB/EFTA ülkeleri)
Yalnızca HAYVANSAL gıda işletmeleri (et, kanatlı, süt/peynir, yumurta, balık, jelatin vb.). Listede e-posta/telefon YOKTUR;
uygulama bu işletmelerin sitesini ad + ülke uzantısıyla bulup e-postayı kazır.

ÇIKTI (data/official/gb/):
  <ülke kodu>.json   {"v":1,"cc":"br","date":"...","srcs":[kaynak adları],"f":[[ad, şehir, adres, onay no, "II;VI", kaynak sırası], ...]}
  index.json         ülke → kayıt sayısı
  _rapor.txt         hangi sayfada hangi sütunlar bulundu, kaç satır alındı/atıldı (ilk çalıştırmada MUTLAKA bakın)

NOT: Dosyanın gerçek sütun adları bu betik yazılırken görülemedi; başlıklar otomatik tanınır. Sonuç beklenenden azsa _rapor.txt'yi inceleyin.
Kullanım:
  python3 import-gb-approved.py                       # data.gov.uk sayfasından iki XLSX'i bulur, indirir, çevirir
  python3 import-gb-approved.py --file dosya.xlsx:"Etiket"   # yerel dosyayla deneme (birden çok --file verilebilir)
"""
import argparse, json, os, re, sys, tempfile, unicodedata, urllib.request, datetime, collections

PAGE = "https://www.data.gov.uk/dataset/595901f1-b613-475e-a32b-c02c0085675d/establishments-approved-to-export-gb"
S3RX = re.compile(r"https://s3\.eu-west-1\.amazonaws\.com/data\.defra\.gov\.uk/[^\"'<>\s]+?\.xlsx", re.I)

# ---- ülke adı -> ISO2 ----
_C = """AF Afghanistan|AL Albania|DZ Algeria|AD Andorra|AO Angola|AR Argentina|AM Armenia|AU Australia|AT Austria|AZ Azerbaijan|BS Bahamas|BH Bahrain|BD Bangladesh|BB Barbados|BY Belarus|BE Belgium|BZ Belize|BJ Benin|BT Bhutan|BO Bolivia|BA Bosnia and Herzegovina|BA Bosnia-Herzegovina|BW Botswana|BR Brazil|BN Brunei|BG Bulgaria|BF Burkina Faso|BI Burundi|KH Cambodia|CM Cameroon|CA Canada|CV Cape Verde|CF Central African Republic|TD Chad|CL Chile|CN China|CO Colombia|KM Comoros|CG Congo|CD Democratic Republic of the Congo|CR Costa Rica|CI Cote d'Ivoire|CI Ivory Coast|HR Croatia|CU Cuba|CY Cyprus|CZ Czech Republic|CZ Czechia|DK Denmark|DJ Djibouti|DO Dominican Republic|EC Ecuador|EG Egypt|SV El Salvador|GQ Equatorial Guinea|ER Eritrea|EE Estonia|SZ Eswatini|SZ Swaziland|ET Ethiopia|FK Falkland Islands|FO Faroe Islands|FJ Fiji|FI Finland|FR France|GA Gabon|GM Gambia|GE Georgia|DE Germany|GH Ghana|GI Gibraltar|GR Greece|GL Greenland|GD Grenada|GT Guatemala|GN Guinea|GW Guinea-Bissau|GY Guyana|HT Haiti|HN Honduras|HK Hong Kong|HU Hungary|IS Iceland|IN India|ID Indonesia|IR Iran|IQ Iraq|IE Ireland|IL Israel|IT Italy|JM Jamaica|JP Japan|JO Jordan|KZ Kazakhstan|KE Kenya|KI Kiribati|KR South Korea|KR Korea, Republic of|KR Republic of Korea|KW Kuwait|KG Kyrgyzstan|LA Laos|LV Latvia|LB Lebanon|LS Lesotho|LR Liberia|LY Libya|LI Liechtenstein|LT Lithuania|LU Luxembourg|MO Macao|MG Madagascar|MW Malawi|MY Malaysia|MV Maldives|ML Mali|MT Malta|MR Mauritania|MU Mauritius|MX Mexico|MD Moldova|MC Monaco|MN Mongolia|ME Montenegro|MA Morocco|MZ Mozambique|MM Myanmar|NA Namibia|NP Nepal|NL Netherlands|NL The Netherlands|NZ New Zealand|NI Nicaragua|NE Niger|NG Nigeria|MK North Macedonia|MK Macedonia|NO Norway|OM Oman|PK Pakistan|PA Panama|PG Papua New Guinea|PY Paraguay|PE Peru|PH Philippines|PL Poland|PT Portugal|QA Qatar|RO Romania|RU Russia|RU Russian Federation|RW Rwanda|SM San Marino|SA Saudi Arabia|SN Senegal|RS Serbia|SC Seychelles|SL Sierra Leone|SG Singapore|SK Slovakia|SI Slovenia|SB Solomon Islands|SO Somalia|ZA South Africa|ES Spain|LK Sri Lanka|SD Sudan|SR Suriname|SE Sweden|CH Switzerland|SY Syria|TW Taiwan|TJ Tajikistan|TZ Tanzania|TH Thailand|TG Togo|TO Tonga|TT Trinidad and Tobago|TN Tunisia|TR Turkey|TR Turkiye|TR Türkiye|TM Turkmenistan|UG Uganda|UA Ukraine|AE United Arab Emirates|AE UAE|GB United Kingdom|GB UK|GB Great Britain|US United States|US United States of America|US USA|UY Uruguay|UZ Uzbekistan|VU Vanuatu|VA Vatican|VE Venezuela|VN Vietnam|VN Viet Nam|YE Yemen|ZM Zambia|ZW Zimbabwe|PS Palestine|XK Kosovo|NC New Caledonia|PF French Polynesia|GG Guernsey|JE Jersey|IM Isle of Man|AW Aruba|BM Bermuda|KY Cayman Islands|CW Curacao|LC Saint Lucia|VC Saint Vincent and the Grenadines|KN Saint Kitts and Nevis|AG Antigua and Barbuda|DM Dominica|WS Samoa|TL Timor-Leste|BQ Bonaire|MQ Martinique|GP Guadeloupe|RE Reunion|GF French Guiana|PM Saint Pierre and Miquelon"""
def _norm(t):
    t = unicodedata.normalize("NFKD", str(t or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", t).strip()
NAME2ISO = {}
for part in _C.split("|"):
    iso, name = part.split(" ", 1)
    NAME2ISO[_norm(name)] = iso.lower()
ISOSET = set(NAME2ISO.values())

ISO3 = dict(p.split(":") for p in "ARG:AR AUS:AU AUT:AT BEL:BE BRA:BR CAN:CA CHL:CL CHN:CN COL:CO CRI:CR CZE:CZ DNK:DK ECU:EC EGY:EG FIN:FI FRA:FR DEU:DE GRC:GR HKG:HK HUN:HU IND:IN IDN:ID IRL:IE ISR:IL ITA:IT JPN:JP KEN:KE KOR:KR MYS:MY MEX:MX NLD:NL NZL:NZ NOR:NO PAK:PK PAN:PA PER:PE PHL:PH POL:PL PRT:PT ROU:RO RUS:RU SAU:SA SGP:SG ZAF:ZA ESP:ES SWE:SE CHE:CH TWN:TW THA:TH TUR:TR UKR:UA ARE:AE GBR:GB USA:US URY:UY VNM:VN BLR:BY BIH:BA BWA:BW CIV:CI GHA:GH GTM:GT GRL:GL JAM:JM MDG:MG MAR:MA MKD:MK MMR:MM MUS:MU NGA:NG NIC:NI".split())
def country_iso(v):
    t = str(v or "").strip()
    if not t:
        return ""
    m = re.fullmatch(r"([A-Za-z]{2,3})\s*[_:]\s*(.+)", t)          # Defra: "US_United States of America", "CN_China"
    if m:
        nm = _norm(m.group(2))
        if nm in NAME2ISO:
            return NAME2ISO[nm]
        code = m.group(1).upper()
        if len(code) == 3 and code in ISO3:
            return ISO3[code].lower()
        if len(code) == 2:
            return code.lower()
    if re.fullmatch(r"[A-Za-z]{3}", t) and t.upper() in ISO3:
        return ISO3[t.upper()].lower()
    n = _norm(t)
    if n in NAME2ISO:
        return NAME2ISO[n]
    if re.fullmatch(r"[A-Za-z]{2}", t) and t.lower() in ISOSET:
        return t.lower()
    n2 = re.sub(r"\(.*?\)", "", t)
    n2 = _norm(n2)
    if n2 in NAME2ISO:
        return NAME2ISO[n2]
    return ""

# ---- kategori (Tarım Bakanlığı listesindeki kategori kodlarıyla aynı: II kırmızı et … XVI kolajen) ----
CAT_RX = [
    ("II",   r"ungulate|red meat|bovine|beef|cattle|pig ?meat|pork|porcine|swine|ovine|caprine|sheep|lamb|mutton|equid|horse ?meat|buffalo"),
    ("III",  r"poultry|lagomorph|rabbit|chicken|turkey|duck|goose|geese|fowl|ratite"),
    ("IV",   r"farmed game"),
    ("V",    r"wild game|game meat|game handling"),
    ("VI",   r"minced|mechanically separated|meat preparation"),
    ("VII",  r"meat product|processed meat|cured|sausage|bacon|canned meat|heat[- ]treated meat|cooked meat"),
    ("VIII", r"bivalve|mollus|shellfish|oyster|mussel|clam|scallop"),
    ("IX",   r"fishery|fish|seafood|aquaculture|crustacea|shrimp|prawn|surimi|cephalopod|squid"),
    ("X",    r"dairy|milk|cheese|butter|whey|cream|colostrum|yogh?urt|casein|lactose"),
    ("XI",   r"\begg"),
    ("XII",  r"\bfrog|snail"),
    ("XIII", r"rendered|animal fat|tallow|lard|greaves"),
    ("XIV",  r"stomach|bladder|intestine|casings?\b|treated gut"),
    ("XV",   r"gelatin"),
    ("XVI",  r"collagen"),
]
CAT_RX = [(c, re.compile(r, re.I)) for c, r in CAT_RX]
# AB mevzuatı (853/2004 Ek III) bölüm numaraları: I..XV  → Tarım Bakanlığı kodları II..XVI
ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"]
SECTION_RX = re.compile(r"\bsection\s+(XV|XIV|XIII|XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)\b", re.I)

def classify(text):
    cats = []
    for c, rx in CAT_RX:
        if rx.search(text):
            cats.append(c)
    if not cats:
        for m in SECTION_RX.finditer(text):
            i = ROMAN.index(m.group(1).upper())
            if i + 1 < 16:
                cats.append(["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI"][i])
    if not cats and re.search(r"\bmeat\b", text, re.I):
        cats = ["II", "VI", "VII"]            # tür belirtilmemiş genel "et"
    return list(dict.fromkeys(cats))

# ---- başlık tanıma ----
FIELD_RX = [
    ("approval", re.compile(r"approval|appr\.? ?n|vet(erinary)? ?(control|approval|reg)|registration|reg\.? ?(no|num)|\bno\.?$|^id$|number|^code$", re.I)),
    ("country", re.compile(r"^country|country ?(name|code)|^iso|^nation", re.I)),
    ("name", re.compile(r"(establishment|operator|business|company|plant|firm|trading|legal|vessel)?[\s_]*name|^establishment$|^operator$|^business$|^company$|^plant$|^firm$", re.I)),
    ("address", re.compile(r"address|street|location|^addr", re.I)),
    ("city", re.compile(r"^city|town|municipal|locality|^place|^region", re.I)),
    ("cat", re.compile(r"section|categor|product|commodit|activit|species|scope|approved for|^type|class", re.I)),
]

def detect_header(rows):
    best = None
    for ri, row in enumerate(rows[:40]):
        cells = [str(c).strip() if c is not None else "" for c in row]
        if sum(1 for c in cells if c) < 2:
            continue
        mp = {}
        for ci, h in enumerate(cells):
            if not h or len(h) > 60:
                continue
            for f, rx in FIELD_RX:
                if f in mp:
                    continue
                if rx.search(h):
                    # 'country name' sütunu name sanılmasın; address 'name' sanılmasın
                    if f == "name" and re.search(r"country|address|street|city|town", h, re.I):
                        continue
                    mp[f] = ci
                    break
        score = len(mp) + (2 if "name" in mp else 0)
        if "name" in mp and (best is None or score > best[0]):
            best = (score, ri, mp, cells)
            if score >= 5:
                break
    return best

def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (altuntasai-importer)"})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        total = 0
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            total += len(b)
            if total > 150 << 20:
                raise RuntimeError("dosya çok büyük")
            f.write(b)
    return dest

def find_urls(page_html):
    urls = list(dict.fromkeys(S3RX.findall(page_html)))
    out = []
    for u in urls:
        low = urllib.request.unquote(u).replace("+", " ").lower()
        if "clm" in low or "certification logistics" in low:
            continue
        if "non-eu" in low or "non eu" in low:
            out.append((u, "AB dışı ülkelerin GB'ye hayvansal ürün ihracatına onaylı işletme listesi (Birleşik Krallık Defra)"))
        elif "eu and efta" in low:
            out.append((u, "AB ve EFTA onaylı işletme listesi (Birleşik Krallık Defra)"))
    return out

SKIP_SHEET_RX = re.compile(r"delist|removed|withdrawn|suspend|former|expired|cancel", re.I)
LOOKUP_SHEET_RX = re.compile(r"look-?up|codes?\b|legend|key\b|notes?\b|readme", re.I)

def read_lookups(wb):
    """'Country Look-up', 'Sector Section Look-up' gibi sayfalardan kod → ad sözlüğü (kod hücresi, yanındaki ilk metin)"""
    lk = {"country": {}, "section": {}}
    for ws in wb.worksheets:
        if not LOOKUP_SHEET_RX.search(ws.title):
            continue
        kind = "country" if re.search(r"countr", ws.title, re.I) else "section" if re.search(r"section|sector|categor", ws.title, re.I) else None
        if not kind:
            continue
        for r in ws.iter_rows(values_only=True):
            cells = [str(c).strip() for c in r if c is not None and str(c).strip()]
            if len(cells) >= 2:
                lk[kind][_norm(cells[0])] = cells[1]
                if len(cells) >= 3:
                    lk[kind].setdefault(_norm(cells[1]), cells[2])
    return lk

def parse_xlsx(path, label, rep):
    from openpyxl import load_workbook
    wb = load_workbook(path, read_only=True, data_only=True)
    out = []
    lk = read_lookups(wb)
    if lk["country"] or lk["section"]:
        rep.append(f"  [{label[:24]}] arama tabloları: ülke kodu {len(lk['country'])}, sektör kodu {len(lk['section'])}")
    for ws in wb.worksheets:
        if SKIP_SHEET_RX.search(ws.title):
            rep.append(f"  [{label[:24]}] sayfa '{ws.title}': LİSTEDEN ÇIKARILMIŞ/İPTAL kayıtları — kullanılmadı")
            continue
        if LOOKUP_SHEET_RX.search(ws.title):
            continue
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        if not rows:
            continue
        hd = detect_header(rows)
        if not hd:
            if any("traces" in str(c).lower() for r in rows[:60] for c in r if c):
                rep.append(f"  [{label[:24]}] sayfa '{ws.title}': yalnızca AB TRACES sistemine BAĞLANTILAR var ({len(rows)} satır), işletme listesi yok — atlandı")
                continue
            rep.append(f"  [{label[:24]}] sayfa '{ws.title}': başlık satırı bulunamadı ({len(rows)} satır) — atlandı")
            for ex in rows[:4]:
                rep.append("        örnek satır: " + " | ".join(str(c)[:28] for c in ex[:9]))
            continue
        _, hi, mp, cells = hd
        title_txt = " ".join(str(c) for r in rows[:hi] for c in r if c)[:300]
        rep.append(f"  [{label[:24]}] sayfa '{ws.title}': başlık satırı {hi + 1}, sütunlar: " + ", ".join(f"{k}='{cells[v]}'" for k, v in mp.items()) + f" • {len(rows) - hi - 1} veri satırı")
        sheet_iso = country_iso(ws.title)
        catcols = [ci for ci, h in enumerate(cells) if h and ci not in (mp.get("name"), mp.get("address"), mp.get("city"), mp.get("country"), mp.get("approval")) and re.search(r"section|categor|product|commodit|activit|species|scope|approved|type|class|meat|milk|fish|egg|dairy|poultry|gelatin|collagen", h, re.I)]
        prof = [collections.Counter() for _ in cells]
        for row in rows[hi + 1:]:
            for ci in range(min(len(cells), len(row))):
                v = row[ci]
                if v is None or not str(v).strip():
                    continue
                k = str(v).strip()[:45]
                if k in prof[ci] or len(prof[ci]) < 120:
                    prof[ci][k] += 1
        skip_prof = {mp.get("name"), mp.get("approval"), mp.get("city"), mp.get("address")}
        for ci, h in enumerate(cells):
            if not h or ci in skip_prof or not prof[ci]:
                continue
            pc = prof[ci]
            if len(pc) <= 60:
                rep.append(f"        sütun '{h[:30]}' değerleri: " + "; ".join(f"{k}×{n}" for k, n in pc.most_common(40)))
            else:
                rep.append(f"        sütun '{h[:30]}': çok değişik değer; örnek: " + "; ".join(list(pc)[:4]))
        kept = skipped = 0
        why = collections.Counter(); bad_c = collections.Counter(); bad_s = collections.Counter()
        for row in rows[hi + 1:]:
            def g(f):
                ci = mp.get(f)
                return str(row[ci]).strip() if ci is not None and ci < len(row) and row[ci] is not None else ""
            name = g("name")
            if not name or len(name) < 3 or re.fullmatch(r"[\d\W]+", name):
                skipped += 1; why["ad yok"] += 1
                continue
            craw = g("country")
            iso = country_iso(craw) or country_iso(lk["country"].get(_norm(craw), "")) or sheet_iso
            if not iso:
                skipped += 1; why["ülke tanınmadı"] += 1; bad_c[craw[:30]] += 1
                continue
            raw_cat = " ".join([str(row[ci]) for ci in catcols if ci < len(row) and row[ci] is not None] + [g("cat")])
            # kod hücreleri arama tablosuyla ada çevrilir ("FP" → "Fishery products" gibi)
            looked = " ".join(lk["section"].get(_norm(str(row[ci])), "") for ci in catcols if ci < len(row) and row[ci] is not None) + " " + lk["section"].get(_norm(g("cat")), "")
            ctx = " ".join([ws.title, title_txt, raw_cat, looked])
            # 'X' / 'Yes' işaretli sütunlar (ör. sütun başlığı "Dairy", hücre "X") da bağlama eklenir
            for ci in catcols:
                if ci < len(row) and row[ci] is not None and str(row[ci]).strip().lower() in ("x", "yes", "y", "1", "true"):
                    ctx += " " + cells[ci]
            cats = classify(ctx)
            if not cats:
                skipped += 1; why["kategori tanınmadı"] += 1; bad_s[(raw_cat + " | " + looked)[:60]] += 1
                continue
            out.append((name, iso, g("city"), g("address"), g("approval"), cats))
            kept += 1
        rep.append(f"      → alınan {kept}, atılan {skipped}" + (f"  (neden: {dict(why)})" if why else ""))
        if bad_c:
            rep.append("        tanınmayan ülke değerleri: " + "; ".join(f"'{k}'×{n}" for k, n in bad_c.most_common(20)))
        if bad_s:
            rep.append("        tanınmayan kategori değerleri: " + "; ".join(f"'{k}'×{n}" for k, n in bad_s.most_common(30)))
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/official/gb")
    ap.add_argument("--file", action="append", default=[], help="yerel xlsx[:etiket]")
    ap.add_argument("--page", default=PAGE)
    ap.add_argument("--min-rows", type=int, default=300)
    ap.add_argument("--min-countries", type=int, default=5)
    a = ap.parse_args()
    rep = [f"Resmî liste içe aktarma raporu — {datetime.datetime.now(datetime.timezone.utc):%Y-%m-%d %H:%M} UTC"]
    srcs = []
    tmp = tempfile.mkdtemp(prefix="gbimp_")
    if a.file:
        for spec in a.file:
            path, _, label = spec.partition(":")
            srcs.append((path, label or os.path.basename(path)))
    else:
        req = urllib.request.Request(a.page, headers={"User-Agent": "Mozilla/5.0 (altuntasai-importer)"})
        html = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")
        found = find_urls(html)
        rep.append(f"Sayfa: {a.page} → {len(found)} uygun XLSX bulundu")
        for i, (u, label) in enumerate(found):
            dest = os.path.join(tmp, f"s{i}.xlsx")
            try:
                download(u, dest)
                srcs.append((dest, label))
                rep.append(f"  indirildi: {urllib.request.unquote(u).replace('+', ' ')[-110:]}")
            except Exception as e:
                rep.append(f"  İNDİRİLEMEDİ: {u[-90:]} → {e}")
    allrows = []
    for si, (path, label) in enumerate(srcs):
        try:
            for r in parse_xlsx(path, label, rep):
                allrows.append(r + (si,))
        except Exception as e:
            rep.append(f"  AYRIŞTIRILAMADI: {label[:40]} → {type(e).__name__}: {e}")
    # birleştir: aynı ad + ülke + şehir + onay no → kategoriler birleşir
    merged = collections.OrderedDict()
    for name, iso, city, addr, appr, cats, si in allrows:
        if iso == "tr":
            continue                                   # Türkiye için Bakanlık listesi kullanılır
        k = (_norm(name), iso, _norm(city), _norm(appr))
        if k in merged:
            m = merged[k]
            m[4] = sorted(set(m[4]) | set(cats), key=lambda c: ["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI"].index(c))
            if not m[3] and addr:
                m[3] = addr
        else:
            merged[k] = [name, city, addr, appr, cats, si, iso]
    bycc = collections.defaultdict(list)
    for name, city, addr, appr, cats, si, iso in merged.values():
        bycc[iso].append([name, city, addr[:160], appr, ";".join(cats), si])
    total = sum(len(v) for v in bycc.values())
    rep.append(f"\nBirleştirilmiş toplam: {total} işletme, {len(bycc)} ülke")
    for iso, v in sorted(bycc.items(), key=lambda kv: -len(kv[1]))[:25]:
        cc = collections.Counter(c for r in v for c in r[4].split(";"))
        rep.append(f"  {iso}: {len(v)}  " + " ".join(f"{c}:{n}" for c, n in cc.most_common(6)))
    os.makedirs(a.out, exist_ok=True)
    ok = total >= a.min_rows and len(bycc) >= a.min_countries
    if ok:
        today = datetime.date.today().isoformat()
        names = [lbl for _, lbl in srcs]
        for f in os.listdir(a.out):
            if re.fullmatch(r"[a-z]{2}\.json", f):
                os.remove(os.path.join(a.out, f))
        for iso, v in bycc.items():
            with open(os.path.join(a.out, iso + ".json"), "w", encoding="utf-8") as fh:
                json.dump({"v": 2, "cc": iso, "date": today, "srcs": names, "f": v}, fh, ensure_ascii=False, separators=(",", ":"))
        with open(os.path.join(a.out, "index.json"), "w", encoding="utf-8") as fh:
            json.dump({"v": 1, "date": today, "srcs": names, "n": {k: len(v) for k, v in bycc.items()}}, fh, ensure_ascii=False, separators=(",", ":"))
        rep.append("\nSONUÇ: yazıldı (" + a.out + ")")
    else:
        rep.append(f"\nSONUÇ: YAZILMADI — beklenenden az veri (en az {a.min_rows} işletme ve {a.min_countries} ülke gerekli). Sütun/sayfa satırlarına bakın; dosya biçimi değişmiş olabilir.")
    if not ok:
        # önceki sürüm (v1) "listeden çıkarılan" kayıtları da içeriyordu → güvenilmez; yeni içe aktarma başarısızsa bu eski dosyalar kaldırılır
        for f in os.listdir(a.out):
            fp = os.path.join(a.out, f)
            if re.fullmatch(r"[a-z]{2}\.json", f):
                try:
                    if json.load(open(fp, encoding="utf-8")).get("v", 1) < 2:
                        os.remove(fp); rep.append(f"  eski (v1) dosya kaldırıldı: {f}")
                except Exception:
                    pass
    with open(os.path.join(a.out, "_rapor.txt"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(rep) + "\n")
    print("\n".join(rep))
    sys.exit(0 if ok else 2)

if __name__ == "__main__":
    main()
