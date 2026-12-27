import csv
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter

NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def col_to_idx(cell_ref: str) -> int:
    letters = "".join(ch for ch in cell_ref if ch.isalpha())
    idx = 0
    for ch in letters.upper():
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def read_xlsx_rows(xlsx_path: str):
    with zipfile.ZipFile(xlsx_path, "r") as z:
        # Shared strings
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss_root.findall("main:si", NS):
                parts = [t.text or "" for t in si.findall(".//main:t", NS)]
                shared.append("".join(parts))

        # First worksheet
        sheet_xml = z.read("xl/worksheets/sheet1.xml")
        root = ET.fromstring(sheet_xml)
        rows = []
        for row_el in root.findall(".//main:sheetData/main:row", NS):
            row_vals = {}
            max_col = -1
            for c in row_el.findall("main:c", NS):
                ref = c.attrib.get("r", "A1")
                ci = col_to_idx(ref)
                if ci > max_col:
                    max_col = ci
                t = c.attrib.get("t", "")
                val = ""
                if t == "s":
                    v = c.find("main:v", NS)
                    if v is not None and v.text is not None:
                        val = shared[int(v.text)]
                elif t == "inlineStr":
                    parts = [x.text or "" for x in c.findall(".//main:t", NS)]
                    val = "".join(parts)
                else:
                    v = c.find("main:v", NS)
                    if v is not None and v.text is not None:
                        val = v.text
                row_vals[ci] = val
            if max_col >= 0:
                rows.append([row_vals.get(i, "") for i in range(max_col + 1)])
        return rows


def to_float(raw):
    try:
        s = str(raw).strip()
        if not s or s.lower() in ("nan", "none", "null", "na", "-"):
            return None
        return float(s)
    except ValueError:
        return None


def normalize_serving_unit(raw_unit: str) -> str:
    u = re.sub(r"\s+", " ", (raw_unit or "").strip().lower())
    if not u:
        return "serving"
    if "katori" in u:
        return "katori"
    if "bowl" in u:
        return "bowl"
    if "tea cup" in u or "coffee cup" in u or u in ("cup", "cups"):
        return "cup"
    if "glass" in u:
        return "glass"
    if "tablespoon" in u or u in ("tbsp", "tbs"):
        return "tbsp"
    if "teaspoon" in u or u in ("tsp",):
        return "tsp"
    if "plate" in u:
        return "plate"
    if any(k in u for k in ("piece", "pc", "roti", "chapati", "paratha", "parantha", "pancake", "triangle", "idli", "dosa", "poori", "puri", "slice", "biscuit", "cookie", "egg", "laddu", "laddoo", "vada", "samosa", "pakora", "ball", "cutlet", "tikki", "bun", "roll", "wrap", "sandwich")):
        return "piece"
    if any(k in u for k in ("serving", "portion", "jar", "dish")):
        return "serving"
    if u in ("g", "gm", "gram", "grams"):
        return "g"
    if u in ("ml",):
        return "ml"
    return u


def build_aliases(food_name: str, code: str) -> list[str]:
    aliases = set()
    clean = re.sub(r"\s+", " ", food_name).strip()
    aliases.add(clean.lower())

    # Extract text outside and inside parentheses
    parens = re.findall(r"\(([^)]+)\)", clean)
    base = re.sub(r"\([^)]*\)", "", clean)
    base = re.sub(r"\s+", " ", base).strip(" ,-/")
    if base and len(base) >= 2:
        aliases.add(base.lower())
        for part in re.split(r"[/,]", base):
            p = part.strip().lower()
            if len(p) >= 3:
                aliases.add(p)

    for inside in parens:
        for part in re.split(r"[/,]", inside):
            p = part.strip().lower()
            if len(p) >= 3:
                aliases.add(p)

    # Helpful bilingual aliases ONLY on exact staple dishes (prevents e.g. "palao" matching "Mushroom pulao"!)
    low = base.lower().strip()
    exact_extras = {
        "mixed vegetable pulao": ["pulao", "palao", "pulav", "veg pulao", "vegetable pulao", "పులావ్", "पुलाव"],
        "plain pulao": ["pulao", "palao", "pulav"],
        "chapati/roti": ["roti", "chapati", "phulka", "chappathi", "रोटी", "चपाती", "రొట్టె", "చపాతీ"],
        "plain dal": ["dal", "daal", "pappu", "दाल", "పప్పు"],
        "idli": ["idly", "इडली", "ఇడ్లీ"],
        "plain dosa": ["dosa", "डोसा", "దోశ", "దోస"],
        "masala dosa": ["मसाला डोसा", "మసాలా దోశ"],
        "poha": ["atukulu", "पोहा", "అటుకులు"],
        "upma": ["upittu", "उपमा", "ఉప్మా"],
        "plain curd": ["curd", "dahi", "perugu", "yogurt", "दही", "పెరుగు"],
        "hot tea": ["chai", "tea", "masala chai", "चाय", "చాయ్", "టీ"],
        "instant coffee": ["coffee", "kaapi", "कॉफी", "కాఫీ"],
        "sambar": ["sambhar", "सांभर", "సాంబార్"],
        "moong dal khichdi": ["khichdi", "kichdi", "खिचड़ी", "కిచిడీ"],
        "plain boiled rice": ["rice", "chawal", "annam", "steamed rice", "चावल", "అన్నం"],
        "boiled egg": ["egg", "anda", "guddu", "अंडा", "గుడ్డు"],
        "chicken curry": ["kodi kura", "चिकन करी", "కోడి కూర"],
        "lemon rice": ["chitranna", "pulihora", "నిమ్మకాయ అన్నం", "लेमन राइस"],
    }
    for key, vals in exact_extras.items():
        if low == key:
            for v in vals:
                aliases.add(v.lower())

    return sorted(aliases)[:15]


def main():
    xlsx_path = sys.argv[1] if len(sys.argv) > 1 else r"Initial Recording\Anuvaad_INDB_2024.11.xlsx"
    out_csv = sys.argv[2] if len(sys.argv) > 2 else r"server\data\indb_2024_foods.csv"

    rows = read_xlsx_rows(xlsx_path)
    headers = [h.strip() for h in rows[0]]
    col = {h: i for i, h in enumerate(headers)}

    def get(row, key):
        i = col.get(key)
        if i is None or i >= len(row):
            return ""
        return row[i]

    out_rows = []
    seen_names = set()
    unit_counts = Counter()
    skipped = 0

    for r_idx, row in enumerate(rows[1:], start=2):
        code = str(get(row, "food_code")).strip()
        name = re.sub(r"\s+", " ", str(get(row, "food_name"))).strip()
        primarysource = str(get(row, "primarysource")).strip()
        if not name:
            skipped += 1
            continue

        # Ensure unique name if duplicates occur in Excel
        unique_name = name
        if unique_name.lower() in seen_names:
            unique_name = f"{name} ({code})"
        seen_names.add(unique_name.lower())

        kcal_100 = to_float(get(row, "energy_kcal"))
        carb_100 = to_float(get(row, "carb_g")) or 0.0
        prot_100 = to_float(get(row, "protein_g")) or 0.0
        fat_100 = to_float(get(row, "fat_g")) or 0.0

        u_raw = str(get(row, "servings_unit")).strip()
        kcal_srv = to_float(get(row, "unit_serving_energy_kcal"))
        carb_srv = to_float(get(row, "unit_serving_carb_g"))
        prot_srv = to_float(get(row, "unit_serving_protein_g"))
        fat_srv = to_float(get(row, "unit_serving_fat_g"))

        if kcal_100 is None or kcal_100 < 0 or kcal_100 > 950:
            skipped += 1
            continue

        # Sanity check: skip corrupted source rows where macro energy wildly contradicts kcal
        macro_kcal_100 = prot_100 * 4.0 + carb_100 * 4.0 + fat_100 * 9.0
        if macro_kcal_100 > 0 and abs(macro_kcal_100 - kcal_100) > max(100.0, kcal_100 * 0.45):
            skipped += 1
            continue

        # Compute exact grams per serving unit from INDB ratio
        grams_per_unit = None
        if u_raw and kcal_srv is not None and kcal_srv > 0 and kcal_100 > 0:
            ratio = kcal_srv / kcal_100
            cand_g = ratio * 100.0
            if 2.0 <= cand_g <= 1200.0:
                grams_per_unit = round(cand_g, 1)

        if grams_per_unit is not None and kcal_srv is not None:
            unit = normalize_serving_unit(u_raw)
            cal = round(kcal_srv, 1)
            prot = round(prot_srv if prot_srv is not None else prot_100 * (grams_per_unit / 100.0), 1)
            carb = round(carb_srv if carb_srv is not None else carb_100 * (grams_per_unit / 100.0), 1)
            fat = round(fat_srv if fat_srv is not None else fat_100 * (grams_per_unit / 100.0), 1)
            unit_note = f"serving='{u_raw}' ({grams_per_unit}g)"
        else:
            # Clean fallback to per-100g serving
            unit = "serving"
            grams_per_unit = 100.0
            cal = round(kcal_100, 1)
            prot = round(prot_100, 1)
            carb = round(carb_100, 1)
            fat = round(fat_100, 1)
            unit_note = "per 100g"

        unit_counts[unit] += 1
        aliases = build_aliases(name, code)

        out_rows.append({
            "name": unique_name,
            "aliases": "|".join(aliases),
            "unit": unit,
            "grams_per_unit": grams_per_unit,
            "calories": cal,
            "protein": prot,
            "carbs": carb,
            "fat": fat,
            "source": "indb_verified",
            "source_url": "https://www.anuvaad.org.in/indian-nutrient-databank/",
            "verification_note": f"INDB 2024.11 ({code}, {primarysource}); {unit_note}; {round(kcal_100,1)} kcal, {round(prot_100,1)}g P, {round(carb_100,1)}g C, {round(fat_100,1)}g F per 100g.",
        })

    os.makedirs(os.path.dirname(out_csv), exist_ok=True)
    fieldnames = [
        "name",
        "aliases",
        "unit",
        "grams_per_unit",
        "calories",
        "protein",
        "carbs",
        "fat",
        "source",
        "source_url",
        "verification_note",
    ]
    with open(out_csv, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(out_rows)

    print(f"Converted {len(out_rows)} INDB recipes (skipped {skipped}) -> {out_csv}")
    print("Top serving units:", unit_counts.most_common(12))

    # Spot-check pulao, mutton curry, lemon rice, idli, dal
    for kw in ("pulao", "mutton curry", "lemon rice", "idli", "plain roti", "chapati", "toor dal"):
        hits = [r for r in out_rows if kw in r["name"].lower()][:3]
        if hits:
            print(f"\nSpot-check '{kw}':")
            for h in hits:
                print(f"  - {h['name']} | 1 {h['unit']} ({h['grams_per_unit']}g) = {h['calories']} kcal, P {h['protein']}g, C {h['carbs']}g, F {h['fat']}g")


if __name__ == "__main__":
    main()
