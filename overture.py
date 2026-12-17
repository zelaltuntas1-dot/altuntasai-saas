#!/usr/bin/env python3
"""
Overture Maps "Places" -> sehir kutusu icindeki aday firmalar (NDJSON).

Kullanim:
  python3 overture.py --box GUNEY,BATI,KUZEY,DOGU --iso AE --out cikti.ndjson [--release 2026-12-16.0]
  python3 overture.py --probe            # duckdb kurulu mu? (kurulu degilse cikis kodu 3)

Ne yapar:
  1) Overture'un son surumunu bulur (STAC katalogu; olmazsa yedek surum).
  2) Sehir kutusundaki, web sitesi veya e-postasi olan, mevcut (kapali olmayan) yerleri DuckDB ile S3'ten okur.
  3) Okul, hastane, ibadethane, devlet kurumu, otel, restoran, banka gibi firma olmayan / ilgisiz yerleri eler.
  4) Kalanlari NDJSON olarak yazar; son satirda (stdout) elenen/kalan kategori ozetini JSON olarak basar.

Cikis kodlari: 0 tamam, 3 duckdb yok, 4 sorgu hatasi (stderr'de ayrinti).
"""
import argparse, hashlib, json, os, re, sys, time, urllib.request
from collections import Counter

FALLBACK_RELEASE = "2026-12-16.0"
S3_BUCKET = "overturemaps-us-west-2"
STAC_URL = "https://stac.overturemaps.org/catalog.json"

# ---------------------------------------------------------------- ilgililik suzgeci
# En ust duzey (L0) kategoriler: bunlar B2B firma degildir -> komple elenir
HARD_DROP_L0 = {
    "education", "food_and_drink", "lodging", "arts_and_entertainment", "cultural_and_historic",
    "community_and_government", "sports_and_recreation", "geographic_entities",
    # eski (categories) sema adlari
    "eat_and_drink", "accommodation", "attractions_and_activities", "active_life", "arts_and_entertainment",
    "public_service_and_government", "religious_organization", "structure_and_geography", "pets", "mass_media",
}
# Bu L0'lar yalnizca B2B/sanayi/ticaret ifadesi iceriyorsa kalir
CONDITIONAL_L0 = {
    "shopping", "travel_and_transportation", "lifestyle_services", "health_care", "uncategorized", "",
    "retail", "travel", "health_and_medical", "beauty_and_spa", "private_establishments_and_corporates",
}

DENY_RX = re.compile(
    r"\b(school|schools|universit\w*|college|kindergarten|preschool|nursery|day ?care|child ?care|tutor\w*|driving school|education\w*|academy|"
    r"hospital|clinic|doctor|physician|dentist|dental clinic|medical center|urgent care|nursing home|retirement|veterinar\w*|animal (hospital|shelter)|"
    r"church|mosque|temple|synagogue|religious|place of worship|cathedral|monastery|"
    r"government|public service|police|fire (station|department)|embassy|consulate|courthouse|city hall|town hall|post office|military|prison|jail|"
    r"library|museum|park|garden|cemetery|funeral|crematorium|stadium|sports|gym|fitness|yoga|swimming|golf|bowling|playground|"
    r"hotel|hostel|motel|resort|inn|guest house|bed and breakfast|restaurant|cafe|coffee|bar|pub|bakery|diner|fast food|pizza|nightclub|casino|theat(er|re)|cinema|"
    r"salon|barber|hair|spa|beauty|nail|tattoo|massage|"
    r"bank|atm|credit union|currency|money transfer|insurance|real estate|realtor|lawyer|attorney|legal|notary|accountant|tax service|bail bond|pawn|"
    r"dating|wedding|photograph\w*|event planning|party|florist|gift|toy|jewel\w*|bridal|clothing store|boutique|supermarket|grocery|convenience|liquor|tobacco|vape|"
    r"pharmacy|drugstore|optician|optometr\w*|eyewear|hearing|laundromat|dry clean\w*|car wash|gas station|fuel station|charging station|parking|car rental|taxi|"
    r"airport|train station|bus station|bus stop|subway|ferry terminal|travel agency|tour\w*|campground|rv park|housing|apartment|condominium|dormitory|shelter|"
    r"charity|non ?profit|social service|community center|club|association|political|volunteer|neighborhood|beach|mountain|lake|river|"
    r"travel service\w*|travel agenc\w*|travel agent\w*|visa service\w*|immigration|ticket\w*|holiday|tourism|"
    r"financial|finance|loan|mortgage|accounting|bookkeep\w*|stock broker\w*|mobile phone store|phone store|cell phone|phone repair|"
    r"appliance\w*|repair service\w*|repair shop|repair center|pest control|handyman|maid|housekeep\w*|mover|movers|moving (service|compan)\w*|laundry|tailor\w*|alteration\w*|sewing|locksmith|"
    r"automotive repair|auto repair|car repair|car body|body shop|auto body|car dealer\w*|used car\w*|oil change|window tint\w*|car detailing|towing|"
    r"babysit\w*|nanny|wellness|massage|physiotherap\w*|chiropract\w*|tutoring|nursery)\b"
)
# Kesin B2B / uretim / toptan ifadeleri: DENY'i ezer ("restaurant supply wholesale" vb.)
STRONG_RX = re.compile(r"\b(business to business|manufactur\w*|wholesal\w*|distribut\w*|factory|industrial|machinery|import export|b2b)\b")
# Sanayi / ticaret / hizmet kelimeleri: kosullu L0'larda ve "ilgili firma" isareti icin
ALLOW_RX = re.compile(
    r"\b(business to business|b2b|manufactur\w*|wholesal\w*|distribut\w*|factory|industrial|machinery|equipment|supplier|suppliers|import|export|trading|trade|"
    r"consult\w*|professional service\w*|engineer\w*|architect\w*|contractor|construction|building|cement|concrete|plumb\w*|electric\w*|electronic\w*|hvac|heating|air conditioning|"
    r"software|computer|it service\w*|information technology|telecom\w*|internet|web (design|development)|advertis\w*|marketing|printing|print shop|signage|packag\w*|"
    r"logistic\w*|freight|shipping|courier|cargo|trucking|storage|warehous\w*|transport\w*|"
    r"agricultur\w*|farm\w*|energy|solar|power|chemical\w*|plastic\w*|metal\w*|steel|iron|welding|machine shop|wood\w*|furniture|textile\w*|fabric|garment|apparel manufactur\w*|leather|"
    r"auto parts|car parts|tire|tyre|truck|hardware|tools|paint|glass|stone|marble|ceramic\w*|paper|recycl\w*|waste|cleaning service\w*|security service\w*|laborator\w*|testing|staffing|recruit\w*|"
    r"translation|mining|quarry|marine|boat|shipyard|medical (equipment|suppl\w*)|dental suppl\w*|pharmaceutical\w*|biotech\w*|cosmetic\w* manufactur\w*|food (processing|production|manufactur\w*)|"
    r"office suppl\w*|stationery|building suppl\w*|home improvement|bathroom|lighting|cable|sensor)\b"
)
HEALTH_ALLOW_RX = re.compile(r"\b(medical (equipment|suppl\w*)|dental suppl\w*|pharmaceutical (manufactur\w*|wholesal\w*|distribut\w*|compan\w*)|biotech\w*|surgical (instrument|suppl\w*))\b")

BAD_SITE_RX = re.compile(
    r"(facebook\.|fb\.com|instagram\.|linkedin\.|twitter\.|^x\.com|tiktok\.|youtube\.|youtu\.be|wa\.me|whatsapp\.|linktr\.ee|t\.me|pinterest\.|"
    r"google\.|goo\.gl|booking\.com|tripadvisor\.|yelp\.|wikipedia\.|foursquare\.|yellowpages\.|business\.site|wixsite\.com|wordpress\.com|blogspot\.|maps\.)", re.I)


def norm_text(*parts):
    s = " ".join(str(p) for p in parts if p)
    s = s.lower().replace("_", " ")
    return re.sub(r"\s+", " ", s).strip()


def first_site(websites):
    for w in websites or []:
        w = str(w or "").strip()
        if not w:
            continue
        host = re.sub(r"^https?://", "", w, flags=re.I).split("/")[0].lower()
        if BAD_SITE_RX.search(host):
            continue
        return w
    return ""


def judge(row):
    """row: duz sozluk -> (kalsin_mi, neden, kategori_metni, b2b_isareti)"""
    hier = [h for h in (row.get("hier") or []) if h]
    prim = row.get("tprim") or ""
    alts = [a for a in (row.get("talt") or []) if a]
    bcat = row.get("bcat") or ""
    l0 = (hier[0] if hier else "") or ""
    # eski sema: categories.primary tek basina gelirse L0 = ilk parca
    main = norm_text(" ".join(hier), prim, bcat)
    full = norm_text(main, " ".join(alts))
    if l0 in HARD_DROP_L0 and not STRONG_RX.search(main):
        return False, "L0:" + l0, full, False
    strong = bool(STRONG_RX.search(main))
    if DENY_RX.search(main) and not strong:
        return False, "yasak-kelime", full, False
    allow_text = norm_text(" ".join(hier[1:]), prim, bcat, " ".join(alts))   # en üst (L0) ad hariç: "travel and transportation" hepsini geçirmesin
    b2b = bool(ALLOW_RX.search(allow_text))
    if l0 in CONDITIONAL_L0 or l0 not in ("services_and_business", "business_to_business"):
        if l0 == "health_care":
            if not HEALTH_ALLOW_RX.search(allow_text):
                return False, "L0:health_care", full, False
        elif not b2b:
            return False, "kosullu:" + (l0 or "bilinmeyen"), full, False
    return True, "ok", full, b2b


# ---------------------------------------------------------------- surum bulma
def find_release(cache_dir):
    cf = os.path.join(cache_dir, "overture-release.txt")
    try:
        if time.time() - os.path.getmtime(cf) < 86400:
            v = open(cf).read().strip()
            if re.match(r"^\d{4}-\d\d-\d\d(\.\d+)?$", v):
                return v
    except OSError:
        pass
    rel = ""
    try:
        req = urllib.request.Request(STAC_URL, headers={"User-Agent": "AltuntasAI-GrowthOS/1.0"})
        j = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf8"))
        v = j.get("latest")
        if isinstance(v, str) and re.match(r"^\d{4}-\d\d-\d\d(\.\d+)?$", v):
            rel = v
        else:
            cands = []
            for l in j.get("links", []):
                m = re.search(r"(\d{4}-\d\d-\d\d(?:\.\d+)?)", str(l.get("href", "")))
                if m and l.get("rel") in ("child", "item"):
                    cands.append(m.group(1))
            if cands:
                rel = sorted(cands)[-1]
    except Exception as e:  # ag/bicim hatasi -> yedek surum
        sys.stderr.write("STAC okunamadi: %s\n" % str(e)[:120])
    if rel:
        try:
            os.makedirs(cache_dir, exist_ok=True)
            open(cf, "w").write(rel)
        except OSError:
            pass
    return rel


# ---------------------------------------------------------------- DuckDB sorgusu
def duck_rows(box, release, min_conf, limit):
    import duckdb  # noqa
    con = duckdb.connect()
    try:
        con.execute("INSTALL httpfs")
    except Exception:
        pass
    con.execute("LOAD httpfs")
    con.execute("SET s3_region='us-west-2'")
    try:
        con.execute("SET threads=4")
        con.execute("SET memory_limit='3GB'")
    except Exception:
        pass
    path = "s3://%s/release/%s/theme=places/type=place/*" % (S3_BUCKET, release)
    desc = con.execute("DESCRIBE SELECT * FROM read_parquet('%s') LIMIT 0" % path).fetchall()
    cols = {r[0]: str(r[1]) for r in desc}
    sel = ["id", "names.primary AS name"]
    sel.append("websites AS websites" if "websites" in cols else "NULL AS websites")
    sel.append("emails AS emails" if "emails" in cols else "NULL AS emails")
    sel.append("phones AS phones" if "phones" in cols else "NULL AS phones")
    sel.append("addresses[1].freeform AS a_free, addresses[1].locality AS a_loc, addresses[1].postcode AS a_zip" if "addresses" in cols else "NULL AS a_free, NULL AS a_loc, NULL AS a_zip")
    sel.append("confidence AS conf" if "confidence" in cols else "NULL AS conf")
    if "taxonomy" in cols:
        sel.append("taxonomy.hierarchy AS hier, taxonomy.primary AS tprim, taxonomy.alternates AS talt")
    elif "categories" in cols:
        sel.append("NULL AS hier, categories.primary AS tprim, categories.alternate AS talt")
    else:
        sel.append("NULL AS hier, NULL AS tprim, NULL AS talt")
    sel.append("basic_category AS bcat" if "basic_category" in cols else "NULL AS bcat")
    where = [
        "bbox.xmin BETWEEN %f AND %f" % (box[1], box[3]),
        "bbox.ymin BETWEEN %f AND %f" % (box[0], box[2]),
        "names.primary IS NOT NULL",
    ]
    web = []
    if "websites" in cols:
        web.append("(websites IS NOT NULL AND len(websites) > 0)")
    if "emails" in cols:
        web.append("(emails IS NOT NULL AND len(emails) > 0)")
    where.append("(" + " OR ".join(web or ["FALSE"]) + ")")
    if "confidence" in cols:
        where.append("(confidence IS NULL OR confidence >= %f)" % min_conf)
    if "operating_status" in cols:
        where.append("(operating_status IS NULL OR operating_status = 'open')")
    # ust duzey kategoriyle SQL'de erken eleme (veri indirmeyi azaltir)
    if "taxonomy" in cols:
        drop = ",".join("'%s'" % x for x in sorted(HARD_DROP_L0))
        where.append("(taxonomy IS NULL OR taxonomy.hierarchy IS NULL OR len(taxonomy.hierarchy) = 0 OR list_extract(taxonomy.hierarchy, 1) NOT IN (%s))" % drop)
    sql = "SELECT %s FROM read_parquet('%s') WHERE %s" % (", ".join(sel), path, " AND ".join(where))
    cur = con.execute(sql)
    names = [d[0] for d in cur.description]
    n = 0
    while True:
        batch = cur.fetchmany(5000)
        if not batch:
            break
        for t in batch:
            n += 1
            yield dict(zip(names, t))
    con.close()


def mock_rows(path):
    for line in open(path, encoding="utf8"):
        line = line.strip()
        if line:
            yield json.loads(line)


def short_id(raw):
    return "g" + hashlib.blake2b(str(raw).encode("utf8"), digest_size=7).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--box", default="")
    ap.add_argument("--iso", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--release", default="")
    ap.add_argument("--cache", default=".cache")
    ap.add_argument("--minconf", type=float, default=float(os.environ.get("OV_MIN_CONF", "0.5")))
    ap.add_argument("--max", type=int, default=int(os.environ.get("OV_MAX_PER_CITY", "14000")))
    a = ap.parse_args()

    mock = os.environ.get("OV_MOCK_ROWS", "")
    if a.probe:
        if mock:
            print(json.dumps({"ok": True, "mock": True})); return 0
        try:
            import duckdb  # noqa
            print(json.dumps({"ok": True, "duckdb": duckdb.__version__})); return 0
        except Exception as e:
            sys.stderr.write("duckdb yok: %s\n" % e); return 3

    box = [float(x) for x in a.box.split(",")]
    if len(box) != 4 or not a.out:
        sys.stderr.write("--box ve --out gerekli\n"); return 4
    release = a.release or ""
    kept, drop_reason = [], Counter()
    kept_cat, drop_cat = Counter(), Counter()
    total = 0
    t0 = time.time()
    try:
        if mock:
            rows = mock_rows(mock)
            release = "mock"
        else:
            tried = []
            rel_list = []
            r0 = release or find_release(a.cache)
            for r in (r0, FALLBACK_RELEASE):
                if r and r not in rel_list:
                    rel_list.append(r)
            rows = None
            err = None
            for r in rel_list:
                try:
                    rows = list(duck_rows(box, r, a.minconf, a.max))
                    release = r
                    break
                except ImportError as e:
                    sys.stderr.write("duckdb yok: %s\n" % e); return 3
                except Exception as e:
                    err = e
                    tried.append(r)
                    sys.stderr.write("surum %s okunamadi: %s\n" % (r, str(e)[:300]))
            if rows is None:
                sys.stderr.write("SORGU HATASI (%s): %s\n" % (",".join(tried), str(err)[:400])); return 4
            try:  # calisan surumu hatirla (sonraki sehirler tekrar denemesin)
                os.makedirs(a.cache, exist_ok=True)
                open(os.path.join(a.cache, "overture-release.txt"), "w").write(release)
            except OSError:
                pass
        for row in rows:
            total += 1
            ok, why, text, b2b = judge(row)
            cat_key = (row.get("tprim") or row.get("bcat") or "?")
            if not ok:
                drop_reason[why] += 1
                drop_cat[cat_key] += 1
                continue
            site = first_site(row.get("websites"))
            emails = [str(e).strip() for e in (row.get("emails") or []) if e and "@" in str(e)][:3]
            if not site and not emails:
                drop_reason["site/e-posta yok"] += 1
                continue
            phones = [str(p).strip() for p in (row.get("phones") or []) if p]
            addr = " ".join(str(x) for x in (row.get("a_free"), row.get("a_zip"), row.get("a_loc")) if x)
            kept_cat[cat_key] += 1
            kept.append({
                "id": short_id(row.get("id")), "n": str(row.get("name") or "")[:120], "w": site, "e": " ".join(emails),
                "p": phones[0] if phones else "", "a": addr[:200], "t": text[:160], "tp": norm_text(row.get("tprim"), row.get("bcat"))[:80], "b": 1 if b2b else 0,
                "cf": round(float(row.get("conf") or 0), 2)
            })
    except ImportError as e:
        sys.stderr.write("duckdb yok: %s\n" % e); return 3
    except Exception as e:
        sys.stderr.write("SORGU HATASI: %s\n" % str(e)[:400]); return 4
    kept.sort(key=lambda r: (-(1 if r["e"] else 0), -r["cf"]))
    kept = kept[: a.max]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    tmp = a.out + ".tmp"
    with open(tmp, "w", encoding="utf8") as f:
        for r in kept:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(tmp, a.out)
    print(json.dumps({
        "release": release, "read": total, "kept": len(kept), "sec": round(time.time() - t0, 1),
        "dropReason": drop_reason.most_common(12),
        "topDropped": drop_cat.most_common(14),
        "topKept": kept_cat.most_common(14)
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
