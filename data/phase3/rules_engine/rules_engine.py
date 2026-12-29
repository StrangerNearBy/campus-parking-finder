#!/usr/bin/env python3
"""UMD parking rules engine (python3 standard library only).

    from rules_engine import can_park, nearest_parkable
    can_park("Y", datetime(2027, 2, 2, 21, 0), {"role": "visitor"})
    nearest_parkable(38.9869, -76.9426, datetime.now(), {"role": "visitor"}, n=5)

Inputs (paths relative to this file):
    lot_rules.json                          required (built by build_lot_rules.py)
    ../permits/permits.json                 optional: permit type -> valid lots
    ../calendar/calendar.json               optional: holidays, breaks, finals
    ../events/events_rules.json             optional: per-event lot effects
    ../events/event_schedule.json           optional: dated events
All optional loaders are tolerant: each one documents the shape it expects.
Times are local College Park time (America/New_York). Naive datetimes are taken as local.
"""
import json
import math
import os
import re
from datetime import date, datetime, timedelta

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/New_York")
except Exception:  # pragma: no cover
    TZ = None

HERE = os.path.dirname(os.path.abspath(__file__))
PHASE3 = os.path.dirname(HERE)
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

REGS = "DOTS Parking Regulations 2026-10 (official_pdfs/parking_regulations.pdf)"
# Lots opened to anyone during breaks / summer (Regulations Sec.5, p.8). Matched on the lot's leading number.
OPEN_LOT_NUMBERS = {1, 2, 3, 4, 5, 6, 9, 11, 15, 16, 18, 19}

# Built-in academic periods, copied from Parking Regulations 2026-10 Sec.5 p.8.
# type: "open" = break/intersemester (student lots open), "summer" = Summer Term (open),
#       "finals" = study days + finals (listed with breaks -> open, and overnight commuter rule not enforced),
#       "semester" = normal rules.
BUILTIN_PERIODS = [
    ("Summer-Fall Intersemester", "2026-08-22", "2026-08-30", "open"),
    ("Fall Semester", "2026-08-31", "2026-12-11", "semester"),
    ("Fall Break", "2026-10-12", "2026-10-13", "open"),
    ("Thanksgiving Break", "2026-11-25", "2026-11-29", "open"),
    ("Fall Study Days and Final Exams", "2026-12-12", "2026-12-21", "finals"),
    ("Winter Break", "2026-12-22", "2027-01-03", "open"),
    ("Winter Term", "2027-01-04", "2027-01-22", "open"),
    ("Spring Semester", "2027-01-27", "2027-05-11", "semester"),
    ("Spring Break", "2027-03-14", "2027-03-21", "open"),
    ("Spring Study Days, Final Exams and Commencement", "2027-05-12", "2027-05-24", "finals"),
    ("Spring-Summer Intersemester", "2027-05-25", "2027-05-31", "open"),
    ("Summer Term", "2027-06-01", "2027-08-20", "summer"),
]
CAL_OPEN_KINDS = {"break_open_lots", "break", "winter_term", "intersemester", "summer_term"}
# permits.json types that do not grant lot rights by themselves (pay, ADA, game-day, gate card, waitlist...)
PERMIT_TYPES_NOT_LOT_RIGHTS = {"visitor_pay", "validation_pin", "ada_placard_with_campus_permit", "ada_placard_visitor",
                               "football_game_day", "basketball_game_day", "terrapin_club_football", "gate_card",
                               "student_waitlist", "gsg_game_day_permit", "graduate_student_access",
                               "special_event_permit", "prepaid_surface_lot", "prepaid_meter", "time_materials"}
# Permit types valid only part of the week (Parking Regulations 2026-10 Sec.10-11, p.18-19). Mon-Fri windows.
PERMIT_TIME_LIMITS = {
    "after_hours": ("outside", "07:00", "16:00", "After-hours registration is valid only 4pm-7am Mon-Fri and all day Sat-Sun (Regs Sec.10 p.18)."),
    "courier": ("inside", "07:00", "16:00", "Courier permits are valid 7am-4pm Mon-Fri (Regs Sec.10 p.18)."),
    "alumni": ("inside", "07:00", "16:00", "Alumni permit is valid in Lot 4 Mon-Fri 7am-4pm only (Regs Sec.11 p.19)."),
}


# The map's "BB, D, E, GG2, and HP (ADA Parking only)" may mean all five are ADA-only, and the GIS rule text for the
# first four does not mention payment. Until DOTS confirms, never offer them as the guaranteed option (error log).
UNCLEAR_ADA_LOTS = {"bb", "d", "e", "gg2"}
# UMD's campus map data shows a pay station here, but UMD's visitor page names four visitor garages and this is not one. Listed, never recommended.
NOT_A_VISITOR_GARAGE = "PAY-40"
# In UMD's campus map data, but not within 35 m of any mark on UMD's visitor parking map (updated 9/24). Listed with "Check sign", never recommended.
# The College of Education page also leaves out PAY-14, the pay station at its own building.
NOT_ON_VISITOR_MAP = {"PAY-%02d" % n for n in (8, 9, 10, 11, 12, 13, 14, 15, 17, 23, 26, 31, 35, 37)}


def _to_min(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _local(dt):
    if dt.tzinfo is not None and TZ is not None:
        return dt.astimezone(TZ).replace(tzinfo=None)
    return dt.replace(tzinfo=None)


def _norm(code):
    return re.sub(r"\s+", " ", str(code or "")).strip().lower()


def _base_code(code):
    return re.sub(r"\s*\(.*\)$", "", _norm(code))


def _haversine_m(lat1, lon1, lat2, lon2):
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _parse_dt(v):
    if v is None:
        return None
    if isinstance(v, datetime):
        return _local(v)
    s = str(v).strip().replace("Z", "+00:00")
    try:
        return _local(datetime.fromisoformat(s))
    except ValueError:
        return None


def _parse_date(v):
    if v is None:
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def _load_json(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _walk(obj, ctx=""):
    """Yield every dict inside a JSON value."""
    for d, _ in _walk_ctx(obj, ctx):
        yield d


def _walk_ctx(obj, ctx=""):
    """Yield (dict, ctx) for every dict; ctx = the JSON keys on the path (lower case)."""
    if isinstance(obj, dict):
        yield obj, ctx
        for k, v in obj.items():
            yield from _walk_ctx(v, ctx + "/" + str(k).lower())
    elif isinstance(obj, list):
        for v in obj:
            yield from _walk_ctx(v, ctx)


def _first(d, keys):
    for k in keys:
        if k in d and d[k] not in (None, "", []):
            return d[k]
    return None


class RulesEngine:
    def __init__(self, rules_path=None, phase3_dir=None):
        self.phase3 = phase3_dir or PHASE3
        doc = _load_json(rules_path or os.path.join(HERE, "lot_rules.json"))
        if not doc:
            raise FileNotFoundError("lot_rules.json missing; run build_lot_rules.py")
        self.doc = doc
        self.lots = {}
        for rec in doc["lots"]:
            for w in rec["windows"]:
                w["_s"], w["_e"] = _to_min(w["start"]), _to_min(w["end"])
            self.lots[_norm(rec["id"])] = rec
        self.loaded = {"permits": False, "calendar": False, "events": False, "closures": False}
        self._load_permits()
        self._load_calendar()
        self._load_events()
        self._load_closures()

    # ------------------------------------------------------------ optional inputs
    def _load_permits(self):
        """permits/permits.json. Shape used: {"permit_types":[{"id", "valid_lots":
        {"explicit":[...], "patterns":[...]}, "excluded_lots":[...]}], "pattern_lot_codes":{pattern:[codes]}}.
        Falls back to any record with an id key and a list of lots."""
        self.permit_lots = {}
        self.permit_rules = {}
        doc = _load_json(os.path.join(self.phase3, "permits", "permits.json"))
        if doc is None:
            return
        if isinstance(doc, dict) and isinstance(doc.get("permit_types"), list):
            patterns = doc.get("pattern_lot_codes") or {}
            for t in doc["permit_types"]:
                pid = t.get("id")
                if not pid or pid in PERMIT_TYPES_NOT_LOT_RIGHTS:
                    continue
                vl = t.get("valid_lots")
                codes = set()
                if isinstance(vl, dict):
                    codes.update(vl.get("explicit") or [])
                    for p in vl.get("patterns") or []:
                        codes.update(patterns.get(p) or [])
                elif isinstance(vl, list):
                    codes.update(x for x in vl if isinstance(x, str))
                codes -= set(t.get("excluded_lots") or [])
                self.permit_lots[_norm(pid)] = {_norm(c) for c in codes}
                self.permit_rules[_norm(pid)] = t
        else:
            for d in _walk(doc):
                pid = _first(d, ["permit_type", "permit_id", "id", "code"])
                lots = _first(d, ["valid_lots", "lots", "allowed_lots", "lot_codes"])
                if pid is not None and isinstance(lots, list):
                    codes = [x if isinstance(x, str) else _first(x, ["lot", "code", "id"]) for x in lots]
                    self.permit_lots.setdefault(_norm(pid), set()).update(_norm(c) for c in codes if c)
        self.loaded["permits"] = bool(self.permit_lots)

    def _load_calendar(self):
        """calendar/calendar.json. Shape used: {"days":[{"date","kind","name"}],
        "ranges":[{"start","end","kind","name","parking_effect"}]}. kind 'umd_holiday' = university holiday
        (city_holiday / not_a_umd_holiday ignored). Range kinds break_open_lots, break, winter_term, intersemester,
        summer_term = student lots open; 'finals' = overnight commuter rule off. Falls back to the built-in
        Regulations dates when the file is missing."""
        self.holidays = {}
        self.periods = []
        for n, s, e, t in BUILTIN_PERIODS:
            self.periods.append({"name": n, "start": date.fromisoformat(s), "end": date.fromisoformat(e),
                                 "open_lots": set(OPEN_LOT_NUMBERS) if t in ("open", "finals", "summer") else None,
                                 "finals": n.startswith("Fall Study Days"),
                                 "source": REGS + " Sec.5 p.8 (built-in copy)"})
        doc = _load_json(os.path.join(self.phase3, "calendar", "calendar.json"))
        if doc is None:
            return
        added = False
        if isinstance(doc, dict) and ("days" in doc or "ranges" in doc):
            for d in doc.get("days") or []:
                ds = _parse_date(d.get("date"))
                kind = str(d.get("kind") or "").lower()
                if ds and kind in ("umd_holiday", "university_holiday"):
                    nm = d.get("name") or "University holiday"
                    self.holidays[ds] = {"name": nm, "labor_day": "labor" in nm.lower(),
                                         "source": d.get("source_url") or "calendar.json"}
                    added = True
            new_periods = []
            for r in doc.get("ranges") or []:
                st, en = _parse_date(r.get("start")), _parse_date(r.get("end"))
                kind = str(r.get("kind") or "").lower()
                if not st or not en:
                    continue
                if kind in CAL_OPEN_KINDS:
                    nums = set()
                    m = re.search(r"Lots?\s+([\d,\sand]+)", r.get("parking_effect") or "")
                    if m:
                        nums = {int(x) for x in re.findall(r"\d+", m.group(1))}
                    new_periods.append({"name": r.get("name") or kind, "start": st, "end": en,
                                        "open_lots": nums or set(OPEN_LOT_NUMBERS), "finals": False,
                                        "source": r.get("source_url") or "calendar.json"})
                elif kind == "finals":
                    new_periods.append({"name": r.get("name") or "Finals", "start": st, "end": en,
                                        "open_lots": None, "finals": True,
                                        "source": r.get("source_url") or "calendar.json"})
            if new_periods:
                self.periods = new_periods   # calendar.json is newer (includes the DOTS winter update)
                added = True
        else:
            for d, ctx in _walk_ctx(doc):
                name = str(_first(d, ["name", "title", "holiday", "label"]) or "")
                kind = str(_first(d, ["type", "kind", "category"]) or "").lower()
                ds = _parse_date(_first(d, ["date", "observed_date"]))
                low = (name + " " + kind).lower()
                if "city" in low or "not_a" in low or "not a" in low:
                    continue
                if ds and ("holiday" in low or "holiday" in ctx.rsplit("/", 1)[-1]):
                    self.holidays[ds] = {"name": name or "University holiday", "labor_day": "labor" in low,
                                         "source": "calendar.json"}
                    added = True
        self.loaded["calendar"] = added

    def _load_events(self):
        """events/events_rules.json + events/event_schedule.json (shapes below):
        rules: {"event_types":[{"event_type","rules":[{"lots","effect","when","applies_to","dates","details","source_url"}]}]}
        schedule: {"events":[{"event_type","date","start_time","opponent", ...}]}.
        Effects used: closed, vacate_by (deny), event_permit_only (deny unless user["event_permit"]).
        Fallback: any record with start/end datetimes and a 'closed_lots' list."""
        self.events = []
        rules = _load_json(os.path.join(self.phase3, "events", "events_rules.json"))
        sched = _load_json(os.path.join(self.phase3, "events", "event_schedule.json"))
        if isinstance(rules, dict) and isinstance(rules.get("event_types"), list) and isinstance(sched, dict):
            types = {t.get("event_type"): t for t in rules["event_types"]}
            for ev in sched.get("events") or []:
                t = types.get(ev.get("event_type"))
                d = _parse_date(ev.get("date"))
                if not t or not d:
                    continue
                try:
                    start = datetime.combine(d, datetime.strptime(ev.get("start_time") or "", "%H:%M").time())
                except ValueError:
                    start = None
                for ru in t.get("rules") or []:
                    eff = ru.get("effect")
                    if eff not in ("closed", "vacate_by", "event_permit_only") or not ru.get("lots"):
                        continue
                    win = self._event_window(ru, d, start)
                    if win is None:
                        continue
                    applies = str(ru.get("applies_to") or "").lower()
                    details = ru.get("details") or ""
                    if eff == "closed" or "everyone" in applies:
                        exempt = None
                    elif eff == "vacate_by" and "non-faculty" in applies:
                        exempt = "fs_holder"
                    elif eff == "vacate_by":
                        exempt = "fs_reg"
                    else:
                        exempt = "fs_reg" if "Faculty/Staff UID" in details else None
                    self.events.append({
                        "name": "%s vs %s" % (ev.get("event_type", "event").replace("_", " "), ev.get("opponent") or "?"),
                        "effect": eff, "start": win[0], "end": win[1], "derived_end": win[2],
                        "lots": self._expand_event_lots(ru["lots"]), "exempt": exempt,
                        "details": details, "source": ru.get("source_url") or "events_rules.json"})
            self.loaded["events"] = True
            return
        for doc, fn in ((sched, "event_schedule.json"), (rules, "events_rules.json")):
            if doc is None:
                continue
            for d in _walk(doc):
                st = _parse_dt(_first(d, ["closure_start", "start"]))
                en = _parse_dt(_first(d, ["closure_end", "end"]))
                closed = _first(d, ["closed_lots", "lots_closed", "affected_lots"])
                if not st or not en or not isinstance(closed, list):
                    continue
                self.events.append({"name": _first(d, ["name", "title", "opponent"]) or "Special event",
                                    "effect": "closed", "start": st, "end": en, "derived_end": False,
                                    "lots": self._expand_event_lots(closed), "exempt": None, "details": "",
                                    "source": _first(d, ["source", "source_url"]) or fn})
            self.loaded["events"] = self.loaded["events"] or bool(self.events)

    def _load_closures(self):
        """calendar/closures.json {"closures":[{"lots","start","end","effect","status","facility","source_url"}]}.
        Dated 'closed' entries deny parking; everything else becomes a warning on the lot."""
        self.closures = []
        doc = _load_json(os.path.join(self.phase3, "calendar", "closures.json"))
        if not isinstance(doc, dict):
            return
        for c in doc.get("closures") or []:
            lots = {_norm(x) for x in c.get("lots") or []}
            self.closures.append({"lots": lots, "start": _parse_dt(c.get("start")), "end": _parse_dt(c.get("end")),
                                  "effect": c.get("effect"), "status": c.get("status"),
                                  "text": c.get("facility") or c.get("id"), "window": c.get("time_window"),
                                  "source": c.get("source_url") or "closures.json"})
        self.loaded["closures"] = bool(self.closures)

    def _closure_matches(self, c, rec):
        num = self._lot_number(rec)
        return (_norm(rec["id"]) in c["lots"] or _base_code(rec["id"]) in c["lots"]
                or (num is not None and str(num) in c["lots"]) or _norm(rec.get("in_lot")) in c["lots"])

    @staticmethod
    def _event_window(ru, d, start):
        """(from, to, to_is_derived) for one rule on one event date, or None."""
        when = ru.get("when") or {}
        dates = ru.get("dates")
        per_date = None
        if isinstance(dates, list) and dates and isinstance(dates[0], dict):
            per_date = next((x for x in dates if x.get("date") == d.isoformat()), None)
            if per_date is None and ru.get("effect") == "vacate_by":
                return None   # relocation only on the listed games
        day0 = datetime.combine(d, datetime.min.time())
        rel = when.get("relative_to")
        frm = None
        if per_date and per_date.get("vacate_by"):
            frm = datetime.combine(d, datetime.strptime(per_date["vacate_by"], "%H:%M").time())
        elif per_date and per_date.get("no_lot_entry_from"):
            frm = datetime.combine(d, datetime.strptime(per_date["no_lot_entry_from"], "%H:%M").time())
        elif rel == "event_date":
            frm = day0 - timedelta(days=when.get("days_before") or 0)
            if when.get("time"):
                frm = datetime.combine(frm.date(), datetime.strptime(when["time"], "%H:%M").time())
        elif rel == "start":
            if start is None:
                return None
            frm = start - timedelta(hours=when.get("hours_before") or 0)
            if when.get("or_clock"):
                frm = min(frm, datetime.combine(d, datetime.strptime(when["or_clock"], "%H:%M").time()))
        if frm is None:
            return None
        until = when.get("until")
        if isinstance(until, dict) and until.get("relative_to") == "start" and start is not None:
            return frm, start + timedelta(hours=until.get("hours_after") or 0), False
        # No published end time: hold the restriction to the end of the event day (derived, stricter).
        return frm, day0 + timedelta(days=1), True

    def _expand_event_lots(self, lots):
        codes = {_norm(x if isinstance(x, str) else _first(x, ["lot", "code", "id"])) for x in lots}
        extra = set()
        for rec in self.lots.values():
            if rec.get("in_lot") and _norm(rec["in_lot"]) in codes:
                extra.add(_norm(rec["id"]))
            if rec["kind"] == "garage_visitor" and _norm(rec.get("event_alias")) in codes:
                extra.add(_norm(rec["id"]))
        return codes | extra

    # ------------------------------------------------------------ helpers
    def lot(self, lot):
        if isinstance(lot, dict):
            return lot
        rec = self.lots.get(_norm(lot))
        if rec is None:
            rec = self.lots.get("lot " + _norm(lot)) or next(
                (r for r in self.lots.values() if _norm(r.get("name")) == _norm(lot)), None)
        if rec is None:
            raise KeyError("unknown lot: %r" % (lot,))
        return rec

    def _day_context(self, d):
        hol = self.holidays.get(d)
        open_p = None
        finals = False
        for p in self.periods:
            if p["start"] <= d <= p["end"]:
                if p["open_lots"] and open_p is None:
                    open_p = p
                finals = finals or p["finals"]
        return hol, open_p, finals

    def _user_lots(self, user):
        lots = {_norm(x) for x in (user.get("permit_lots") or [])}
        pt = user.get("permit_type")
        if pt and _norm(pt) in self.permit_lots:
            lots |= self.permit_lots[_norm(pt)]
        return lots

    @staticmethod
    def _has_reg(user):
        return bool(user.get("permit_lots") or user.get("permit_type"))

    @staticmethod
    def _is_commuter(user):
        if user.get("role") != "student" or not RulesEngine._has_reg(user):
            return False
        st = (user.get("student_type") or "").lower()
        if st:
            return st == "commuter"
        pt = str(user.get("permit_type") or "").lower()
        if "resident" in pt:
            return False
        return True  # unknown student registration: assume commuter (stricter)

    def _permit_time_ok(self, user, dt):
        """(ok, note) for permit types that are valid only part of the week."""
        lim = PERMIT_TIME_LIMITS.get(_norm(user.get("permit_type")))
        if not lim or dt is None:
            return True, None
        mode, a, b, note = lim
        m = dt.hour * 60 + dt.minute
        inside = dt.weekday() < 5 and _to_min(a) <= m < _to_min(b)
        return (inside if mode == "inside" else not inside), note

    def _holds(self, rec, user, dt=None):
        mine = self._user_lots(user)
        if not mine:
            return False
        if not self._permit_time_ok(user, dt)[0]:
            return False
        ids = {_norm(rec["id"]), _base_code(rec["id"])}
        return bool(ids & mine) or bool({_base_code(x) for x in mine} & {_norm(rec["id"])})

    @staticmethod
    def _lot_number(rec):
        m = re.match(r"^(\d+)", str(rec["id"]))
        return int(m.group(1)) if m else None

    @staticmethod
    def _window(rec, day, minute):
        for w in rec["windows"]:
            if day in w["days"] and w["_s"] <= minute < w["_e"]:
                return w
        return None

    # ------------------------------------------------------------ core evaluation
    def _status(self, rec, dt, user):
        role = user.get("role", "visitor")
        placard = bool(user.get("ada_placard"))
        reg = self._has_reg(user)
        holds = self._holds(rec, user, dt)
        gated = bool(rec.get("gated"))
        warnings = []
        ok_t, t_note = self._permit_time_ok(user, dt)
        if not ok_t:
            warnings.append("Your permit is not valid at this time: " + t_note)
        if gated:
            warnings.append("Gated lot: a gate card may be needed when the gate is down (DOTS does not publish gate hours).")
        if user.get("vehicle") == "motorcycle":
            warnings.append("Motorcycles must be registered with DOTS and display a CLPR; designated motorcycle areas are listed in motorcycle_scooter_parking.json (Regulations Sec.22 p.32).")
        if not rec.get("verified_on_2026_map", True):
            warnings.append("This lot is not in the 2026 DOTS map directory; it may be retired. Check the posted sign.")

        def out(allowed, pay, reason, source, price=None, extra=None):
            r = {"allowed": allowed, "pay": pay, "price_info": price, "reason": reason,
                 "source": source, "warnings": list(warnings)}
            if rec.get("max_stay_minutes") and allowed and pay:
                r["max_stay_minutes"] = rec["max_stay_minutes"]
            if extra:
                r.update(extra)
            return r

        # 1. special events (football / men's basketball) - apply even on holidays and breaks
        for ev in self.events:
            if not (ev["start"] <= dt < ev["end"] and (_norm(rec["id"]) in ev["lots"] or _base_code(rec["id"]) in ev["lots"])):
                continue
            ex = ev["exempt"]
            if user.get("event_permit") and ev["effect"] == "event_permit_only":
                warnings.append("Event: %s - your game-day permit is required here now." % ev["name"])
                continue
            if (ex == "fs_reg" and role == "faculty_staff" and reg) or (ex == "fs_holder" and role == "faculty_staff" and holds):
                warnings.append("Event: %s - faculty/staff exemption applies; expect crowding. %s" % (ev["name"], ev["details"][:160]))
                continue
            what = {"closed": "Lot closed for event operations",
                    "vacate_by": "Vehicles must relocate for the event",
                    "event_permit_only": "Game-day permit required (no entry without one)"}[ev["effect"]]
            end_txt = ev["end"].strftime("%a %b %d %H:%M") + (" (end time not published; assumed end of day)" if ev["derived_end"] else "")
            return out(False, False, "%s: %s, %s until %s. %s" % (what, ev["name"], ev["start"].strftime("from %a %b %d %H:%M"),
                                                                end_txt, ev["details"][:200]), ev["source"])

        # 1b. construction / temporary closures (calendar/closures.json)
        for c in self.closures:
            if not self._closure_matches(c, rec):
                continue
            dated = c["start"] is not None and c["end"] is not None
            if dated and not (c["start"] <= dt < c["end"]):
                continue
            if dated and c["effect"] == "closed" and not c["window"]:
                return out(False, False, "Closed: %s until %s." % (c["text"], c["end"].strftime("%a %b %d %H:%M")), c["source"])
            warnings.append("Closure notice (%s, status %s): %s%s. Check signs." % (
                c["effect"], c["status"], c["text"], (" - " + c["window"]) if c["window"] else ""))

        hol, open_p, finals = self._day_context(dt.date())
        needs_placard = any("ada_placard" in (w.get("requires") or []) for w in rec["windows"])

        # 2. university holiday (not Labor Day): any vehicle, any lot, meters not enforced
        if hol and not hol["labor_day"]:
            if needs_placard and not placard:
                return out(False, False, "ADA-only lot: ADA spaces are still enforced on holidays (%s)." % hol["name"],
                           REGS + " Sec.6 p.8")
            return out(True, False, "University holiday (%s): any vehicle may park in any lot and meters are not enforced. Event restrictions still apply." % hol["name"],
                       REGS + " Sec.6 p.8")

        day = "Sun" if (hol and hol["labor_day"]) else DAYS[dt.weekday()]
        minute = dt.hour * 60 + dt.minute
        w = self._window(rec, day, minute)
        if w is None:
            return out(False, False, "No rule covers this time (data error).", "lot_rules.json")
        toks = set(w["allowed"])
        src = w["source"]
        if w.get("derived"):
            warnings.append("Derived rule: " + (w.get("note") or "inferred from the official text."))
        elif w.get("note"):
            warnings.append(w["note"])
        if hol and hol["labor_day"]:
            warnings.append("Labor Day: lots follow Sunday rules and meters ARE enforced (Regulations Sec.6).")
        commuter = self._is_commuter(user)

        # 3. break / summer: numbered student lots open to any vehicle
        if open_p and self._lot_number(rec) in open_p["open_lots"] and rec["kind"] in ("lot", "garage_lot"):
            if "anyone_except_commuter" in toks and commuter and not finals:
                return out(False, False, "Commuter registrants may not park here 3am-5am Mon-Fri (overnight ban).", src)
            return out(True, False, "%s: any vehicle with or without a permit may park in Lots %s. Faculty/staff lots and meters are enforced as usual." % (
                open_p["name"], ", ".join(str(x) for x in sorted(open_p["open_lots"]))), open_p["source"])

        # 4. placard requirement (HP)
        if "ada_placard" in (w.get("requires") or []) and not placard:
            return out(False, False, "ADA parking only: a state ADA placard/plate is required at all times.", src)

        # 4b. commuter 3am-5am ban in commuter lots (Regulations Sec.8.9 D p.15), not enforced in finals week
        if w.get("commuter_banned") and commuter and not finals:
            return out(False, False, "Commuter registrants may not park in commuter lots 3am-5am Mon-Fri (Regulations Sec.8.9 D). Use a lot on the Overnight Parking map.", src)
        if w.get("commuter_banned") and commuter and finals:
            warnings.append("Finals week: overnight commuter restriction not enforced (Overnight map).")

        # 5. free admissions
        if "lot_permit" in toks and holds:
            return out(True, False, "You hold a permit for this lot.", src)
        if "faculty_staff" in toks and role == "faculty_staff" and reg:
            return out(True, False, "Any faculty/staff CLPR/permit may park now.", src)
        if "any_registration" in toks and reg:
            return out(True, False, "Any valid UMD CLPR/permit may park now.", src)
        if "overflow_faculty_staff" in toks and role == "faculty_staff" and reg:
            warnings.append("Overflow lot: allowed per the map's overflow list; DOTS may ask you to relocate during construction/events.")
            return out(True, False, "Faculty/staff overflow lot (2026 map p.1 overflow list).",
                       src + "; 2026 map p.1 'Overflow Parking Lots for Registered Parkers'")
        if "overflow_student" in toks and role == "student" and reg:
            warnings.append("Overflow lot: allowed per the map's overflow list; DOTS may ask you to relocate during events.")
            return out(True, False, "Student overflow lot (2026 map p.1: 'Students: Lot 4').",
                       src + "; 2026 map p.1 'Overflow Parking Lots for Registered Parkers'")
        if "anyone" in toks:
            return out(True, False, "Free for anyone at this time.", src)
        if "anyone_except_commuter" in toks:
            if commuter and not finals:
                return out(False, False, "Commuter registrants may not park overnight 3am-5am Mon-Fri in this lot. Use a lot on the Overnight Parking map.", src)
            if commuter and finals:
                warnings.append("Finals week: overnight commuter restriction not enforced (Overnight map).")
            return out(True, False, "Free for anyone at this time.", src)

        # 6. ADA placard + registration: any ungated lot, no payment (Regs Sec.15 A)
        if placard and reg and (not gated or holds):
            return out(True, False, "ADA placard + campus registration: may park in any ungated lot and do not pay at meters/pay stations.",
                       REGS + " Sec.15 A p.23")

        # 7. payment
        if "pay" in toks:
            price = w.get("price_info")
            if placard and rec["kind"] == "meter":
                lim = rec.get("max_stay_minutes")
                free_min = min(2 * lim, 240) if lim else 240
                return out(True, False, "ADA placard at a single meter: free for %d minutes (2x posted time or 4 h, whichever is shorter), then pay." % free_min,
                           REGS + " Sec.15 B p.23", price=price, extra={"max_stay_minutes": free_min})
            return out(True, True, "Pay to park now.", src, price=price)

        # 8. ADA placard visitor: any ADA space, pay via ParkMobile (Regs Sec.15 B)
        if placard and (not gated):
            warnings.append("Only in a marked ADA space. DOTS does not publish per-lot ADA space counts here or the hours ParkMobile charges for ADA spaces; pay to be safe.")
            return out(True, True, "ADA placard without a campus registration: ADA spaces only, pay the visitor rate via ParkMobile (zone on the sign).",
                       REGS + " Sec.15 B p.23",
                       price="$4/hr visitor rate via ParkMobile using the zone number on the ADA space sign",
                       extra={"space_type": "ada_space_only"})

        # 9. denied: explain who may park
        who = []
        if "lot_permit" in toks:
            who.append("holders of a Lot %s permit" % rec["id"])
        if "faculty_staff" in toks:
            who.append("any faculty/staff registration")
        if "any_registration" in toks:
            who.append("any UMD registration")
        if "overflow_faculty_staff" in toks:
            who.append("faculty/staff (overflow)")
        if "overflow_student" in toks:
            who.append("registered students (overflow)")
        msg = "Not allowed now. Only " + (", ".join(who) if who else "permit holders") + " may park here at this time."
        if gated and not holds:
            msg += " Lot is gated."
        return out(False, False, msg, src)

    def _candidates(self, rec, dt, horizon_days=8):
        pts = set()
        start_day = dt.date()
        for k in range(horizon_days + 1):
            d = start_day + timedelta(days=k)
            base = datetime.combine(d, datetime.min.time())
            pts.add(base)
            for w in rec["windows"]:
                pts.add(base + timedelta(minutes=w["_s"]))
                if w["_e"] < 1440:
                    pts.add(base + timedelta(minutes=w["_e"]))
        for ev in self.events:
            pts.add(ev["start"]); pts.add(ev["end"])
        end = dt + timedelta(days=horizon_days)
        return sorted(p for p in pts if dt < p <= end)

    def can_park(self, lot, when, user):
        rec = self.lot(lot)
        dt = _local(when)
        user = dict(user or {})
        st = self._status(rec, dt, user)
        # until = next change; leave_by = when a car that arrives at dt must be gone (lot closes, or a posted time limit runs out)
        until = leave_by = None
        limit = lambda s, start: start + timedelta(minutes=s["max_stay_minutes"]) if s.get("max_stay_minutes") else None
        deadline = limit(st, dt)
        for t in self._candidates(rec, dt):
            s2 = self._status(rec, t, user)
            if until is None and (s2["allowed"], s2["pay"]) != (st["allowed"], st["pay"]):
                until = t
            if not st["allowed"]:
                if until:
                    break
            elif deadline and deadline <= t:
                leave_by = deadline
                break
            elif not s2["allowed"]:
                leave_by = t
                break
            else:   # the limit clock starts when limited hours start and stops when they end
                deadline = (deadline or limit(s2, t)) if s2.get("max_stay_minutes") else None
        st["until"] = until
        st["leave_by"] = leave_by
        st["lot"] = rec["id"]
        return st

    # ------------------------------------------------------------ nearest
    def distance_m(self, rec, lat, lon):
        pts = rec.get("part_points") or ([[rec["lat"], rec["lon"]]] if rec.get("lat") is not None else [])
        if not pts:
            return None
        return min(_haversine_m(lat, lon, p[0], p[1]) for p in pts)

    def nearest_parkable(self, lat, lon, when, user, n=5, only_allowed=False, min_stay_minutes=30):
        """n nearest lots by distance (with their status), plus the nearest allowed FREE lot and the
        nearest allowed PAID option, each guaranteed to be in the result (flagged in 'guarantee')."""
        dt = _local(when)
        rows = []
        for rec in self.lots.values():
            if rec["kind"] == "alias":
                continue
            d = self.distance_m(rec, lat, lon)
            if d is None:
                continue
            rows.append((d, rec))
        rows.sort(key=lambda x: x[0])

        def row(d, rec, st, tag=None):
            return {"lot": rec["id"], "name": rec.get("name"), "kind": rec["kind"], "distance_m": round(d),
                    "lat": rec.get("lat"), "lon": rec.get("lon"), "allowed": st["allowed"], "pay": st["pay"],
                    "price_info": st["price_info"], "reason": st["reason"], "until": st["until"],
                    "warnings": st["warnings"], "source": st["source"], "guarantee": tag,
                    "max_stay_minutes": st.get("max_stay_minutes")}

        def lasts(end):
            return end is None or (end - dt).total_seconds() / 60.0 >= min_stay_minutes

        def long_enough(st):
            return lasts(st["leave_by"])

        results, seen = [], set()
        nearest_free = nearest_paid = nearest_capped = None
        CAPPED = ("garage_visitor", "pay_station", "visitor_lot")
        for d, rec in rows:
            need_more = len(results) < n
            if not need_more and nearest_free and nearest_paid and nearest_capped:
                break
            st = self.can_park(rec, dt, user)
            if need_more and (st["allowed"] or not only_allowed):
                results.append(row(d, rec, st)); seen.add(rec["id"])
            verified = rec.get("verified_on_2026_map", False)
            gate_ok = not rec.get("gated") or self._holds(rec, user, dt)
            gate_ok = gate_ok and (_norm(rec["id"]) not in UNCLEAR_ADA_LOTS or bool(user.get("ada_placard")) or self._holds(rec, user, dt))
            gate_ok = gate_ok and not rec["id"].startswith(NOT_A_VISITOR_GARAGE) and rec["id"][:6] not in NOT_ON_VISITOR_MAP
            if st["allowed"] and verified and gate_ok and long_enough(st):
                pays = st["pay"] or not lasts(st["until"])   # free now but paid before the stay ends counts as paid
                if not pays and nearest_free is None:
                    nearest_free = (d, rec, st)
                if pays and nearest_paid is None:
                    nearest_paid = (d, rec, st)
                if pays and nearest_capped is None and rec["kind"] in CAPPED:
                    nearest_capped = (d, rec, st)
        notes = []
        for tag, pick in (("nearest_free", nearest_free), ("nearest_paid", nearest_paid),
                          ("nearest_paid_capped", nearest_capped)):
            if pick is None:
                notes.append("No %s option found that stays allowed for %d+ minutes." % (tag[len("nearest_"):], min_stay_minutes))
                continue
            d, rec, st = pick
            if rec["id"] in seen:
                for r in results:
                    if r["lot"] == rec["id"]:
                        r["guarantee"] = (r["guarantee"] + "," + tag) if r["guarantee"] else tag
            else:
                results.append(row(d, rec, st, tag)); seen.add(rec["id"])
        if not any(r["allowed"] for r in results):
            notes.append("WARNING: no parkable lot found; product rule violated.")
        return {"when": dt, "origin": [lat, lon], "results": results,
                "nearest_free": nearest_free[1]["id"] if nearest_free else None,
                "nearest_paid": nearest_paid[1]["id"] if nearest_paid else None,
                "nearest_paid_capped": nearest_capped[1]["id"] if nearest_capped else None,
                "inputs_loaded": dict(self.loaded), "notes": notes,
                "disclaimer": "Posted lot signs override this app (Parking Regulations Sec.4). Event and holiday data only apply if loaded."}


_ENGINE = None


def _engine():
    global _ENGINE
    if _ENGINE is None:
        _ENGINE = RulesEngine()
    return _ENGINE


def can_park(lot, when, user):
    return _engine().can_park(lot, when, user)


def nearest_parkable(lat, lon, when, user, n=5, **kw):
    return _engine().nearest_parkable(lat, lon, when, user, n=n, **kw)


if __name__ == "__main__":
    import sys
    e = _engine()
    now = datetime.now(TZ).replace(tzinfo=None) if TZ else datetime.now()
    res = e.nearest_parkable(38.9869, -76.9426, now, {"role": "visitor"}, n=5)
    for r in res["results"]:
        print("%-45s %5dm allowed=%s pay=%s guarantee=%s until=%s" % (r["lot"], r["distance_m"], r["allowed"], r["pay"], r["guarantee"], r["until"]))
    print("loaded:", res["inputs_loaded"], file=sys.stderr)
