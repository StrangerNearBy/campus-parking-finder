#!/usr/bin/env python3
"""Build data.js for the static web app from the verified files in ../data.   Run: python3 build_data.py

Events, closures, holidays, breaks and permit types are taken from the Python rules engine after it has
parsed them, so engine.js only has to port the decision logic. Nothing here invents a value: unknown = null.
"""
import json, os, re, sys, urllib.request
from datetime import date, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
sys.path.insert(0, os.path.join(DATA, "phase3", "rules_engine"))
import wording  # noqa: E402
from rules_engine import RulesEngine, UNCLEAR_ADA_LOTS, NOT_A_VISITOR_GARAGE, NOT_ON_VISITOR_MAP  # noqa: E402

J = lambda p: json.load(open(os.path.join(DATA, p)))
ms = lambda dt: None if dt is None else int((dt - datetime(1970, 1, 1)).total_seconds() * 1000)
day = lambda d: ms(datetime.combine(d, datetime.min.time()))
eng = RulesEngine()
today = date.today()
RULES_CHECKED = "2026-12-28"  # change only after re-reading the official parking rules; the app warns 45 days later

sources = []
def src(s):
    s = re.sub(r"\s*\((?:Campus-parking-map\.pdf|official_pdfs/)[^)]*\)", "", s)  # file paths mean nothing to app users
    s = s.replace(", official_pdfs/map_overnight.pdf", "")
    if s not in sources:
        sources.append(s)
    return sources.index(s)

# ---- lots
lots_info = {x["lot"]: x for x in J("parking_lots.json")}
ZONES = {"GARAGE-VISITOR: Mowatt Lane Garage (visitor area)": "6103", "Mowatt Visitor Lot": "6103",
         "GARAGE-VISITOR: Regents Drive Garage (roof)": "6104", "GARAGE-VISITOR: Stadium Drive Garage (visitor)": "6105",
         "GARAGE-VISITOR: Union Lane Garage (visitor)": "6102", "Xfinity Center Visitor Lot": "6101",
         "PAY-02": "6116", "PAY-03": "6116", "PAY-18": "6116", "PAY-19": "6115", "PAY-20": "6115", "PAY-21": "6115"}
high = {z["zone"] for z in J("phase3/parkmobile_ada_heights/parkmobile_zones.json")["zones"] if z["confidence"] == "high"}
assert set(ZONES.values()) <= high, "a ParkMobile zone is no longer high confidence"
# EV sites (DOTS EV map + GIS) that name a lot or garage in our list
EV = {"B": 20, "GARAGE-VISITOR: Regents Drive Garage (roof)": 20, "RR": 20, "GARAGE-VISITOR: Union Lane Garage (visitor)": 10,
      "SDG": 6, "GARAGE-VISITOR: Stadium Drive Garage (visitor)": 6, "Mowatt Visitor Lot": 6, "VISITOR CENTER LOT": 4,
      "6": 2, "NN": 2}
# Published totals here cover the whole garage, or conflict (Union Lane: 16 / 109 / 134), so they are not shown.
NO_COUNT = {"GARAGE-VISITOR: Stadium Drive Garage (visitor)", "GARAGE-VISITOR: Union Lane Garage (visitor)"}
TYPES = {"Pay Station": "Pay station", "30 Min Meter": "30-minute meter", "2 Hour Meter": "2-hour meter", "3 Hour Meter": "3-hour meter", "8 Hour Meter": "8-hour meter"}


def label(r):
    """('McKeldin Library', '30-minute meter') from 'PAY-15: McKeldin Library (30 Min Meter)'."""
    if r["kind"] == "garage_visitor":
        return r["name"].split(" (")[0], "Visitor parking"
    m = re.match(r"PAY-\d+: (.+) \((.+)\)$", r["id"])
    if not m:
        return (r["id"].title() + " lot" if r["id"].endswith(" HALL") else r["name"]), None  # "SHOEMAKER HALL" is a place, not a lot code
    name = m[1].replace("Severn Bulding", "Severn Building").replace("Center/ Pool", "Center / Pool").replace("Lane-North", "Lane North")
    return ("Lot " + name if name in {x["id"] for x in eng.doc["lots"]} else name), TYPES[m[2]]


lots = []
for r in eng.doc["lots"]:
    if r["kind"] == "alias" or r.get("lat") is None:
        continue
    info = lots_info.get(r["id"], {})
    lots.append({
        "id": r["id"], "name": label(r)[0], "type": label(r)[1], "kind": r["kind"],
        "lat": r["lat"], "lon": r["lon"], "pts": r["part_points"], "ok": bool(r.get("verified_on_2026_map")),
        "restriction": r["restriction"], "special": wording.SPECIAL[r["id"]] if info.get("special_restriction_text") else None, "who": info.get("audience_by_name"),
        "gated": bool(r.get("gated")), "garage": r.get("garage"), "inLot": r.get("in_lot"),
        "spaces": None if r["id"] in NO_COUNT else r.get("total_spaces"), "maxStay": r.get("max_stay_minutes"),
        "zone": ZONES.get(r["id"]) or ZONES.get(r["id"][:6]), "ev": EV.get(r["id"]), "notes": [v for k, v in wording.NOTES.items() if k in r["id"] and (r["kind"] == "garage_visitor" or r["id"].startswith("PAY-40"))] + [wording.VISITOR_MAP_NOTE] * (r["id"][:6] in NOT_ON_VISITOR_MAP),
        "noPick": r["id"].startswith(NOT_A_VISITOR_GARAGE), "offMap": r["id"][:6] in NOT_ON_VISITOR_MAP,
        "adaUnclear": r["id"].lower() in UNCLEAR_ADA_LOTS, "inferred": r["id"] in ("KK", "YC"), "conflict": any("unresolved conflict" in n for n in r["notes"]),
        "unknown": any("Rules unknown" in (w.get("note") or "") for w in r["windows"]),
        "windows": [{"d": w["days"], "s": w["_s"], "e": w["_e"], "a": w["allowed"], "req": w.get("requires") or [],
                     "cb": bool(w.get("commuter_banned")), "price": w.get("price_info"), "derived": bool(w.get("derived")),
                     "note": w.get("note"), "src": src(w["source"])} for w in r["windows"]]})
assert set(EV) <= {x["id"] for x in lots}

events = [{"name": e["name"].replace("mens basketball", "men's basketball").capitalize().replace(e["name"].split(" vs ")[-1].lower(), e["name"].split(" vs ")[-1]), "effect": e["effect"], "s": ms(e["start"]), "e": ms(e["end"]), "derived": e["derived_end"],
           "lots": sorted(e["lots"]), "exempt": e["exempt"], "details": wording.EVENTS[e["effect"]], "src": src(e["source"])}
          for e in eng.events if e["end"].date() >= today]
closures = [{"lots": sorted(c["lots"]), "s": ms(c["start"]), "e": ms(c["end"]), "effect": c["effect"], "status": c["status"],
             "text": next(v for k, v in wording.CLOSURES.items() if k in c["lots"]), "src": src(c["source"])} for c in eng.closures]
holidays = {d.isoformat(): {"name": wording.holiday(h["name"]), "labor": h["labor_day"]} for d, h in eng.holidays.items()}
periods = [{"name": p["name"], "s": day(p["start"]), "e": day(p["end"]), "open": sorted(p["open_lots"]) if p["open_lots"] else None,
            "finals": p["finals"], "src": src(p["source"])} for p in eng.periods]
sched = J("phase3/events/event_schedule.json")
games = [{"type": g["event_type"], "date": g["date"], "time": g["start_time"], "opp": g["opponent"]}
         for g in sched["events"] if g["date"] >= today.isoformat()]

# ---- places
buildings = J("buildings.json")
byname = {b["bldg_num"]: b["name"] for b in buildings}
places, seen = [], set()
def place(name, cat, lat, lon, sub, num=None, code=None):
    if lat is None or not (38.95 < lat < 39.03 and -76.98 < lon < -76.89) or (name.lower(), round(lat, 3), round(lon, 3)) in seen:
        return
    seen.add((name.lower(), round(lat, 3), round(lon, 3)))
    places.append({"n": name, "c": cat, "lat": lat, "lon": lon, "sub": sub, "num": num, "code": code})
for b in buildings:
    n = b["name"]
    cat = ("dining" if "Dining Hall" in n else "library" if "Library" in n else "garage" if b["category"] == "Parking Garage" else
           "housing" if b["category"] == "Residence Halls and Apartments" else
           "athletics" if b["category"] == "Athletic and Recreational Facilities" else "building")
    place(n, cat, b["lat"], b["lon"], "Building " + b["bldg_num"], b["bldg_num"], b["code"])
names = {p["n"].lower() for p in places}
for a in J("areas_of_interest.json"):
    if a["name"].lower() not in names:
        place(a["name"], "library" if "Library" in a["name"] else "landmark", a["lat"], a["lon"], "Library" if "Library" in a["name"] else "Landmark")
for s in J("transit_shuttle_um_stops.json"):
    if s["on_campus"] == "Yes":
        place(s["stop_name"], "shuttle", s["lat"], s["lon"], "Shuttle-UM stop")
for m in J("transit_metrorail.json"):
    if m["name"] == "College Park":
        place("College Park Metro station", "metro", m["lat"], m["lon"], "Metrorail station")
for z in J("zipcar.json"):
    place("Zipcar, " + z["location"], "zipcar", z["lat"], z["lon"], "%s Zipcars" % z["vehicles"] if z["vehicles"] else "Zipcar")
for e in J("ev_charging.json")["sites_dots_map"]:
    place("EV charging, " + e["site"], "ev", e["lat"], e["lon"],
          ("%s Level 2 spaces" % e["level2_spaces"]) + (", " + e["where"] if e["where"] else ""))

# ---- off campus (public places with a location; residential permit zones are left out)
off = [{**{k: f.get(k) for k in ("id", "lat", "lon", "spaces")}, "url": (f["source_urls"] or [None])[0], **wording.OFF[f["id"]],
        **({"city": "garage" if "garage" in f["id"] else "meters"} if f["id"].startswith(("cp-garage", "cp-meters")) else {})}
       for f in J("offcampus/offcampus_parking.json")["facilities"] if f["type"] != "permit_zone" and f["lat"] and "resident parking" not in f["name"]]

# ---- motorcycles and bikes
moto = [{"n": m["location"].strip().replace("Faciity", "Facility"), "lat": m["lat"], "lon": m["lon"], "spaces": m["spaces"], "lock": m["lock_available"]}
        for m in J("motorcycle_scooter_parking.json")]
def rack_name(r):
    m = re.match(r"(\d{3})", r["rackname"] or "")
    return "Rack by " + byname[m.group(1)] if m and m.group(1) in byname else "Bike rack"
bikes = [{"k": "rack", "n": rack_name(r), "id": r["rackname"], "lat": r["lat"], "lon": r["lon"], "loops": r["loops"], "cov": r["covered"] == "Yes"}
         for r in J("bike_racks.json")]
bikes += [{"k": "escooter", "n": e["station"], "lat": e["lat"], "lon": e["lon"], "note": e["comments"]}
          for e in J("escooter_parking_veo.json") if e["status"] != "CLOSED"]
try:  # station ids are needed for live counts; without them the app shows the dock total only
    req = urllib.request.Request("https://gbfs.capitalbikeshare.com/gbfs/en/station_information.json", headers={"User-Agent": "Mozilla/5.0"})
    stations = json.load(urllib.request.urlopen(req, timeout=20))["data"]["stations"]
except OSError as err:
    sys.exit("Stopped, data.js not changed. Bikeshare stations could not be read: %s" % err)
for c in J("capital_bikeshare.json"):
    near = min(stations, key=lambda s: (s["lat"] - c["lat"]) ** 2 + (s["lon"] - c["lon"]) ** 2, default=None)
    close = near and abs(near["lat"] - c["lat"]) < .001 and abs(near["lon"] - c["lon"]) < .001
    bikes.append({"k": "share", "n": c["name"], "lat": c["lat"], "lon": c["lon"], "docks": c["numberofdocks"], "sid": near["station_id"] if close else None})

# ---- lot outlines, for highlighting the open lot
outlines = {}
for f in J("exports/parking_lot_outlines.geojson")["features"]:
    g = f["geometry"]
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    outlines.setdefault(f["properties"]["lot"], []).extend([[[round(y, 5), round(x, 5)] for x, y, *_ in ring] for ring in p] for p in polys)

# days the city does not charge; a half-day closing is left out, because the city does not say if meters are free that morning
city_days = sorted(d["date"] for d in J("phase3/calendar/calendar.json")["days"] if d["kind"] == "city_holiday" and "close at" not in d["name"])

colours = {k: "rgb(%d,%d,%d)" % tuple(v) for k, v in J("pdf_colour_check.json")["reference"].items()}
out = {"built": RULES_CHECKED, "gamesChecked": sched["retrieved"], "lots": lots, "events": events, "closures": closures, "holidays": holidays, "periods": periods,
       "permitLots": {k: sorted(v) for k, v in eng.permit_lots.items()}, "games": games, "places": places, "off": off, "cityFree": city_days, "moto": moto,
       "bikes": bikes, "outlines": outlines, "colours": colours, "sources": sources}
with open(os.path.join(HERE, "data.js"), "w") as f:
    f.write("// Generated by build_data.py. Do not edit.\nvar DATA = " + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\nif (typeof module !== 'undefined') module.exports = DATA;\n")
print({k: len(v) for k, v in out.items() if hasattr(v, "__len__")}, os.path.getsize(os.path.join(HERE, "data.js")) // 1024, "KB")
print("bikeshare ids:", [b["sid"] for b in bikes if b["k"] == "share"])
