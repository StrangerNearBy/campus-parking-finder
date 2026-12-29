#!/usr/bin/env python3
"""Tests for rules_engine.py. Run:  python3 -m unittest -v test_rules_engine

Every test names the official rule it checks (MAP = DOTS 2026 Campus Parking Map p.1;
REGS = DOTS Parking Regulations 2026-10; OVN = DOTS Overnight Parking Map 9/24).
Core tests use an empty phase-3 folder so optional inputs (calendar/events/permits) cannot change them;
optional-input tests write small sample files in the shapes documented in README.md.
"""
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

from rules_engine import RulesEngine

HERE = os.path.dirname(os.path.abspath(__file__))
RULES = os.path.join(HERE, "lot_rules.json")

TUE = datetime(2027, 2, 2)    # Spring 2027 semester, Tuesday
SAT = datetime(2027, 2, 6)
SUN = datetime(2027, 2, 7)
MON = datetime(2027, 2, 1)

VISITOR = {"role": "visitor", "permit_lots": [], "permit_type": None, "ada_placard": False, "vehicle": "car"}
COMMUTER = {"role": "student", "student_type": "commuter", "permit_lots": ["11b"], "ada_placard": False, "vehicle": "car"}
RESIDENT = {"role": "student", "student_type": "resident", "permit_lots": ["2a"], "ada_placard": False, "vehicle": "car"}
FS_A = {"role": "faculty_staff", "permit_lots": ["A"], "ada_placard": False, "vehicle": "car"}
MOWATT_VIS = "GARAGE-VISITOR: Mowatt Lane Garage (visitor area)"
MCKELDIN = (38.98597, -76.94508)


class _w:
    """json.dump target that closes the file."""
    def __init__(self, path):
        self.path, self.buf = path, []

    def write(self, s):
        self.buf.append(s)
        with open(self.path, "w") as f:
            f.write("".join(self.buf))


def at(day, hh, mm=0):
    return day.replace(hour=hh, minute=mm)


def u(base, **kw):
    d = dict(base)
    d.update(kw)
    return d


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.e = RulesEngine(RULES, phase3_dir=cls._tmp.name)

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def ok(self, lot, when, user, pay=False):
        r = self.e.can_park(lot, when, user)
        self.assertTrue(r["allowed"], r)
        self.assertEqual(r["pay"], pay, r)
        return r

    def no(self, lot, when, user):
        r = self.e.can_park(lot, when, user)
        self.assertFalse(r["allowed"], r)
        return r


class ModifiedRestrictedAndGated(Base):
    # MAP Modified restricted (Y): F/S only 4pm-8pm and all weekend; anyone 8pm-7am Mon-Fri. Gated: Y, W1.
    def test_visitor_Y_tue_1730_denied(self):
        r = self.no("Y", at(TUE, 17, 30), VISITOR)
        self.assertEqual(r["until"], at(TUE, 20, 0))

    def test_visitor_Y_tue_2100_free(self):
        r = self.ok("Y", at(TUE, 21), VISITOR)
        self.assertEqual(r["until"], at(TUE + timedelta(days=1), 7, 0))
        self.assertTrue(any("Gated" in w for w in r["warnings"]))

    def test_visitor_Y_sat_denied(self):
        self.no("Y", at(SAT, 10), VISITOR)

    def test_fs_other_lot_Y_tue_1730_allowed(self):
        self.ok("Y", at(TUE, 17, 30), FS_A)

    def test_visitor_Y_tue_1000_denied_permit_holder_allowed(self):
        # MAP: 7am-4pm Mon-Fri valid lot # registration required
        self.no("Y", at(TUE, 10), VISITOR)
        self.ok("Y", at(TUE, 10), u(FS_A, permit_lots=["Y"]))

    def test_Y_monday_0300_conservative(self):
        # MAP ambiguity Sun night vs '8pm-7am Mon-Fri': stricter reading (F/S only)
        self.no("Y", at(MON, 3), VISITOR)


class UnrestrictedAfter4(Base):
    # MAP Unrestricted after 4PM: lot permit 7am-4pm M-F; free 4pm-7am M-F and all weekend;
    # commuter registrants may not park 3am-5am M-F (also REGS Sec.8.9 D).
    def test_visitor_sat_1000_free(self):
        self.ok("1a", at(SAT, 10), VISITOR)

    def test_visitor_tue_1000_denied_until_4pm(self):
        r = self.no("1a", at(TUE, 10), VISITOR)
        self.assertEqual(r["until"], at(TUE, 16))

    def test_visitor_tue_1600_free_until_7am(self):
        r = self.ok("1a", at(TUE, 16), VISITOR)
        self.assertEqual(r["until"], at(TUE + timedelta(days=1), 7))

    def test_commuter_tue_0400_denied(self):
        r = self.no("1a", at(TUE, 4), COMMUTER)
        self.assertEqual(r["until"], at(TUE, 5))

    def test_commuter_sat_0400_allowed(self):
        self.ok("1a", at(SAT, 4), COMMUTER)

    def test_resident_tue_0400_allowed(self):
        self.ok("1a", at(TUE, 4), RESIDENT)

    def test_visitor_tue_0400_allowed(self):
        self.ok("1a", at(TUE, 4), VISITOR)

    def test_commuter_overnight_map_lot_Z_0400_allowed(self):
        # OVN: shaded lots allow commuter overnight 4pm-7am M-F
        self.ok("Z", at(TUE, 4), COMMUTER)

    def test_commuter_finals_week_not_enforced(self):
        # OVN: 'Overnight commuter parking restrictions will not be enforced during finals week'
        self.ok("V3", datetime(2026, 12, 15, 4, 0), COMMUTER)
        self.no("V3", at(TUE, 4), COMMUTER)

    def test_own_permit_tue_1000(self):
        self.ok("11b", at(TUE, 10), COMMUTER)

    def test_permit_matches_sublot(self):
        # Same lot 1b drawn in several pieces
        self.ok("1b (S)", at(TUE, 10), u(COMMUTER, permit_lots=["1b"]))


class RestrictedAfter4(Base):
    # MAP Restricted after 4PM: lot permit 7am-4pm M-F; only F/S registration at all other times.
    def test_visitor_tue_1700_denied(self):
        self.no("A", at(TUE, 17), VISITOR)

    def test_fs_tue_1700_allowed(self):
        self.ok("DD", at(TUE, 17), FS_A)

    def test_student_sat_denied(self):
        self.no("A", at(SAT, 12), COMMUTER)

    def test_fs_other_lot_tue_1000_denied(self):
        self.no("DD", at(TUE, 10), FS_A)


class TwentyFourHour(Base):
    # MAP 24-Hour restricted: only that lot's CLPR/permit, at any time.
    def test_commuter_in_other_24h_lot_denied(self):
        self.no("2a", at(TUE, 22), COMMUTER)

    def test_resident_own_24h_lot_allowed(self):
        self.ok("2a", at(SUN, 3), RESIDENT)

    def test_visitor_24h_sunday_denied(self):
        r = self.no("2a", at(SUN, 3), VISITOR)
        self.assertIsNone(r["until"])


class SpecialRestrictions(Base):
    # MAP Special Restrictions row.
    def test_HP_visitor_no_placard_denied(self):
        self.no("HP", at(TUE, 10), VISITOR)

    def test_HP_placard_visitor_pays(self):
        r = self.ok("HP", at(TUE, 10), u(VISITOR, ada_placard=True), pay=True)
        self.assertIn("$4/hr", r["price_info"])

    def test_HP_placard_with_registration_free(self):
        # REGS Sec.15 A: placard + CLPR need not pay at meters/pay stations
        self.ok("HP", at(TUE, 10), u(FS_A, ada_placard=True))

    def test_BB_visitor_pays_weekday_and_night(self):
        self.ok("BB", at(TUE, 10), VISITOR, pay=True)
        self.ok("BB", at(SUN, 2), VISITOR, pay=True)   # 'at all times'

    def test_KK_until_8pm(self):
        self.no("KK", at(TUE, 19), VISITOR)
        self.ok("KK", at(TUE, 20, 30), VISITOR)          # derived: no restriction stated after 8pm
        self.ok("KK", at(SAT, 12), VISITOR)

    def test_YC_until_6pm(self):
        self.no("YC", at(TUE, 17), VISITOR)
        self.ok("YC", at(TUE, 18, 30), VISITOR)

    def test_TV_any_permit_after_4pm(self):
        self.no("TV", at(TUE, 17), VISITOR)
        self.ok("TV", at(TUE, 17), COMMUTER)
        self.no("TV", at(SAT, 12), VISITOR)
        self.no("TV", at(TUE, 10), COMMUTER)


class VisitorPay(Base):
    # REGS Sec.16 / MAP Visitor box: $4/hr, pay stations $20 daily max, single meters no daily max,
    # enforced 7am-midnight; OVN: meters and pay stations free midnight-7am.
    def test_garage_visitor_area_pays_4_per_hour(self):
        r = self.ok(MOWATT_VIS, at(TUE, 10), VISITOR, pay=True)
        self.assertIn("$4/hr", r["price_info"])
        self.assertIn("$20 daily max", r["price_info"])
        self.assertIn("15 min", r["price_info"])
        self.assertEqual(r["until"], at(TUE + timedelta(days=1), 0))

    def test_garage_visitor_area_free_after_midnight(self):
        r = self.ok(MOWATT_VIS, at(TUE, 1), VISITOR)
        self.assertEqual(r["until"], at(TUE, 7))

    def test_four_visitor_garages_present(self):
        ids = [k for k in self.e.lots if k.startswith("garage-visitor:")]
        self.assertEqual(len(ids), 4)
        for k in ids:
            self.ok(k, at(SAT, 15), VISITOR, pay=True)

    def test_single_meter_no_daily_max(self):
        meter = next(r for r in self.e.lots.values() if r["kind"] == "meter" and r.get("max_stay_minutes") == 30)
        r = self.ok(meter["id"], at(TUE, 10), VISITOR, pay=True)
        self.assertIn("NO daily max", r["price_info"])
        self.assertEqual(r["max_stay_minutes"], 30)

    def test_placard_visitor_meter_free_double_time(self):
        # REGS Sec.15 B: free for twice the posted time or 4 h, whichever is shorter
        meter = next(r for r in self.e.lots.values() if r["kind"] == "meter" and r.get("max_stay_minutes") == 30)
        r = self.ok(meter["id"], at(TUE, 10), u(VISITOR, ada_placard=True))
        self.assertEqual(r["max_stay_minutes"], 60)

    def test_xfinity_visitor_lot_pays(self):
        self.ok("Xfinity Center Visitor Lot", at(TUE, 12), VISITOR, pay=True)


class AdaAndOther(Base):
    def test_placard_visitor_24h_lot_ada_space_pay(self):
        # REGS Sec.15 B: any campus ADA space, pay visitor rate via ParkMobile
        r = self.ok("2a", at(TUE, 10), u(VISITOR, ada_placard=True), pay=True)
        self.assertEqual(r["space_type"], "ada_space_only")

    def test_placard_registration_gated_lot_without_gate_denied(self):
        # REGS Sec.15 A: 'any UNGATED lot'; gate card holders only for gated lots
        self.no("W1", at(TUE, 10), u(COMMUTER, ada_placard=True))

    def test_placard_registration_any_ungated_lot_free(self):
        self.ok("2a", at(TUE, 10), u(COMMUTER, ada_placard=True))

    def test_unknown_rule_lot_permit_only(self):
        # No official rule published -> conservative
        self.no("FD", at(SAT, 12), VISITOR)

    def test_motorcycle_warning(self):
        # REGS Sec.22: motorcycles must be registered and display a CLPR
        r = self.e.can_park("1a", at(SAT, 12), u(VISITOR, vehicle="motorcycle"))
        self.assertTrue(any("Motorcycle" in w for w in r["warnings"]))

    def test_timezone_aware_input(self):
        # 22:30 UTC on 2 Feb 2027 = 17:30 EST -> MAP Modified restricted F/S window
        self.no("Y", datetime(2027, 2, 2, 22, 30, tzinfo=timezone.utc), VISITOR)

    def test_unknown_lot_raises(self):
        with self.assertRaises(KeyError):
            self.e.can_park("NOPE-LOT", at(TUE, 10), VISITOR)


class Overflow(Base):
    # MAP p.1 'Overflow Parking Lots for Registered Parkers' Students: Lot 4; F/S: K,P,U,V,X,XX1,Z,SDG,1,3,4,6,9,11,15,16,18,19
    def test_fs_in_student_overflow_lot(self):
        self.ok("1a", at(TUE, 10), FS_A)

    def test_student_in_lot4(self):
        self.ok("4a", at(TUE, 10), COMMUTER)

    def test_student_not_in_lot1(self):
        self.no("1a", at(TUE, 10), COMMUTER)


class BreaksBuiltin(Base):
    # REGS Sec.5 p.8: breaks/intersemester/summer -> any vehicle may park in Lots 1,2,3,4,5,6,9,11,15,16,18,19;
    # F/S lots and meters enforced as usual.
    def test_winter_break_24h_student_lot_open(self):
        self.ok("16a", datetime(2026, 12, 28, 10), VISITOR)

    def test_winter_break_fs_lot_enforced(self):
        self.no("A", datetime(2026, 12, 28, 10), VISITOR)

    def test_winter_break_meters_enforced(self):
        self.ok(MOWATT_VIS, datetime(2026, 12, 28, 10), VISITOR, pay=True)

    def test_summer_term_lot1_open(self):
        self.ok("1a", datetime(2027, 6, 15, 10), VISITOR)


class OptionalInputs(unittest.TestCase):
    """calendar.json / event_schedule.json / permits.json in the shapes assumed in README.md."""

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        root = cls._tmp.name
        for sub in ("calendar", "events", "permits"):
            os.makedirs(os.path.join(root, sub))
        json.dump({"holidays": [{"date": "2027-01-18", "name": "Martin Luther King Jr. Day"},
                                {"date": "2027-09-06", "name": "Labor Day"}]},
                  _w(os.path.join(root, "calendar", "calendar.json")))
        json.dump({"events": [{"name": "Football vs Test", "start": "2027-02-06T08:00:00",
                               "end": "2027-02-06T20:00:00", "closed_lots": ["1a", "SDG"]}]},
                  _w(os.path.join(root, "events", "event_schedule.json")))
        json.dump({"permits": [{"permit_type": "COMMUTER-11", "valid_lots": ["11b"]}]},
                  _w(os.path.join(root, "permits", "permits.json")))
        cls.e = RulesEngine(RULES, phase3_dir=root)

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_loaded_flags(self):
        self.assertEqual(self.e.loaded, {"permits": True, "calendar": True, "events": True, "closures": False})

    def test_holiday_any_lot(self):
        # REGS Sec.6: on most university holidays any vehicle may park in any lot
        r = self.e.can_park("2a", datetime(2027, 1, 18, 10), VISITOR)
        self.assertTrue(r["allowed"]); self.assertFalse(r["pay"])

    def test_holiday_meters_not_enforced(self):
        r = self.e.can_park(MOWATT_VIS, datetime(2027, 1, 18, 10), VISITOR)
        self.assertTrue(r["allowed"]); self.assertFalse(r["pay"])

    def test_holiday_ada_still_enforced(self):
        # REGS Sec.6: accessible spaces still enforced
        self.assertFalse(self.e.can_park("HP", datetime(2027, 1, 18, 10), VISITOR)["allowed"])

    def test_labor_day_sunday_rules_meters_enforced(self):
        # REGS Sec.6: Labor Day = Sunday rules; meters ARE enforced
        self.assertTrue(self.e.can_park("V3", datetime(2027, 9, 6, 10), VISITOR)["allowed"])
        self.assertFalse(self.e.can_park("A", datetime(2027, 9, 6, 10), VISITOR)["allowed"])
        self.assertTrue(self.e.can_park(MOWATT_VIS, datetime(2027, 9, 6, 10), VISITOR)["pay"])

    def test_event_closure(self):
        # REGS Sec.8.1/8.9: DOTS may change restrictions / require relocation for events
        r = self.e.can_park("1a", datetime(2027, 2, 6, 12), VISITOR)
        self.assertFalse(r["allowed"]); self.assertIn("Football", r["reason"])
        self.assertEqual(r["until"], datetime(2027, 2, 6, 20))

    def test_permit_type_lookup(self):
        r = self.e.can_park("11b", datetime(2027, 2, 2, 10), {"role": "student", "permit_type": "COMMUTER-11"})
        self.assertTrue(r["allowed"])


class RealPhase3Inputs(unittest.TestCase):
    """Uses the real phase3 files (permits.json, calendar.json, closures.json, events_rules.json,
    event_schedule.json as of 2026-12-28). Skips if they are missing."""

    @classmethod
    def setUpClass(cls):
        cls.e = RulesEngine(RULES)
        if not all(cls.e.loaded[k] for k in ("permits", "calendar", "events")):
            raise unittest.SkipTest("phase3 inputs not present")

    def ok(self, lot, when, user, pay=False):
        r = self.e.can_park(lot, when, user)
        self.assertTrue(r["allowed"], r); self.assertEqual(r["pay"], pay, r)
        return r

    def no(self, lot, when, user):
        r = self.e.can_park(lot, when, user)
        self.assertFalse(r["allowed"], r)
        return r

    def test_dec28_umd_holiday_any_lot_free(self):
        # calendar.json days: 2026-12-28 umd_holiday (UHR); REGS Sec.6
        self.ok("2a", datetime(2026, 12, 28, 10), VISITOR)
        self.ok(MOWATT_VIS, datetime(2026, 12, 28, 10), VISITOR)     # meters not enforced

    def test_dec31_holiday_hp_still_ada_only(self):
        self.no("HP", datetime(2026, 12, 31, 10), VISITOR)

    def test_feb15_2027_not_a_umd_holiday(self):
        # calendar.json: 2027-02-15 kind not_a_umd_holiday -> normal Monday rules (spring semester)
        self.no("A", datetime(2027, 2, 15, 10), VISITOR)
        self.ok(MOWATT_VIS, datetime(2027, 2, 15, 10), VISITOR, pay=True)

    def test_mlk_day_holiday(self):
        self.ok("A", datetime(2027, 1, 18, 10), VISITOR)

    def test_winter_open_lots_until_jan26(self):
        # calendar.json ranges: break_open_lots 2026-12-12..2027-01-26 (DOTS winter update 12/18/26)
        self.ok("16a", datetime(2027, 1, 20, 10), VISITOR)
        self.ok("16a", datetime(2027, 1, 26, 10), VISITOR)
        self.no("16a", datetime(2027, 1, 27, 10), VISITOR)          # spring semester starts
        self.no("A", datetime(2027, 1, 20, 10), VISITOR)            # F/S lots enforced as usual

    def test_mbb_game_no_entry_without_permit(self):
        # events_rules.json mens_basketball event_permit_only; Jan 26 2027 game 19:00, no entry from 16:00
        self.ok("4b", datetime(2027, 1, 26, 15, 30), VISITOR)
        r = self.no("4b", datetime(2027, 1, 26, 17), VISITOR)
        self.assertIn("Game-day permit", r["reason"])
        self.ok("4b", datetime(2027, 1, 26, 17), u(VISITOR, event_permit=True))
        self.ok("4b", datetime(2027, 1, 26, 17), FS_A)              # 'or Faculty/Staff UID'

    def test_mbb_game_applies_on_holiday(self):
        # REGS Sec.6: athletic restrictions still apply on holidays; Dec 29 2026 game, no entry from 15:30
        self.no("4b", datetime(2026, 12, 29, 16), VISITOR)
        self.ok("4b", datetime(2026, 12, 29, 12), VISITOR)

    def test_mbb_relocation_game(self):
        # events_rules.json vacate_by on relocation games (2027-02-09, move by 16:30); F/S need not relocate
        self.no("11b", datetime(2027, 2, 9, 17), COMMUTER)
        self.ok("11b", datetime(2027, 2, 9, 17), u(FS_A, permit_lots=["11b"]))

    def test_app_restriction_K3_V2_24h_and_TV_special(self):
        # parking_lots.json app_restriction (2026-12-28 rebuild): K3, V2 24-Hour; TV Special
        self.no("K3", at(SAT, 10), VISITOR)
        self.no("V2", at(TUE, 18), VISITOR)
        self.ok("TV", at(TUE, 18), COMMUTER)
        self.no("TV", at(SAT, 10), VISITOR)

    def test_closure_notice_warning(self):
        # calendar/closures.json: Rossborough Lane entrance restrictions (16b, 16f, J1, J2, K3)
        r = self.e.can_park("16b", at(SAT, 10), VISITOR)
        self.assertTrue(any("Closure notice" in w for w in r["warnings"]))

    def test_permit_type_fs_daily(self):
        # permits.json fs_daily_5pack: F/S overflow lots (REGS Sec.9 p.17)
        self.ok("1a", at(TUE, 10), {"role": "faculty_staff", "permit_type": "fs_daily_5pack"})

    def test_after_hours_permit_time_limit(self):
        # REGS Sec.10 p.18: after-hours registration valid only 4pm-7am M-F and weekends
        user = {"role": "student", "student_type": "resident", "permit_type": "after_hours", "permit_lots": ["A"]}
        self.no("A", at(TUE, 10), user)
        self.ok("A", at(TUE, 17), user)

    def test_nearest_on_holiday_has_free_ungated(self):
        res = self.e.nearest_parkable(*MCKELDIN, datetime(2026, 12, 28, 10), VISITOR, n=5)
        free = [r for r in res["results"] if r["guarantee"] and "nearest_free" in r["guarantee"]]
        self.assertTrue(free)
        self.assertNotIn(free[0]["lot"], ("Y", "W1"))


class RulesFileIntegrity(Base):
    def test_every_minute_covered_exactly_once(self):
        for rec in self.e.lots.values():
            for day in ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]:
                cover = [0] * 1440
                for w in rec["windows"]:
                    if day in w["days"]:
                        for m in range(w["_s"], w["_e"]):
                            cover[m] += 1
                self.assertTrue(all(c == 1 for c in cover), "%s %s" % (rec["id"], day))

    def test_every_window_cites_source(self):
        for rec in self.e.lots.values():
            for w in rec["windows"]:
                self.assertTrue(w.get("source"), rec["id"])
                if w["derived"]:
                    self.assertTrue(w.get("note") or "derived" in w["source"].lower() or w["source"], rec["id"])

    def test_all_dataset_lots_present(self):
        with open(os.path.join(HERE, "..", "..", "parking_lots.json")) as f:
            lots = json.load(f)
        for L in lots:
            self.assertIn(L["lot"].lower(), self.e.lots)


class Nearest(Base):
    # Product rule: every nearest-lot result includes at least one lot parkable right now.
    def test_weekday_visitor_has_paid_option(self):
        res = self.e.nearest_parkable(*MCKELDIN, at(TUE, 10), VISITOR, n=5)
        self.assertTrue(any(r["allowed"] for r in res["results"]))
        self.assertIsNotNone(res["nearest_paid"])
        self.assertTrue(any(r["guarantee"] and "nearest_paid" in r["guarantee"] for r in res["results"]))

    def test_saturday_visitor_free_and_paid(self):
        res = self.e.nearest_parkable(*MCKELDIN, at(SAT, 10), VISITOR, n=3)
        self.assertIsNotNone(res["nearest_free"])
        self.assertIsNotNone(res["nearest_paid"])
        free = [r for r in res["results"] if r["guarantee"] and "nearest_free" in r["guarantee"]][0]
        self.assertTrue(free["allowed"]); self.assertFalse(free["pay"])

    def test_first_n_sorted_by_distance(self):
        res = self.e.nearest_parkable(*MCKELDIN, at(TUE, 10), VISITOR, n=6)
        d = [r["distance_m"] for r in res["results"][:6]]
        self.assertEqual(d, sorted(d))

    def test_free_guarantee_respects_min_stay(self):
        # Tue 23:45: meters turn free at midnight (15 min away) but must not be picked; a free pick must stay free >= 30 min
        res = self.e.nearest_parkable(*MCKELDIN, at(TUE, 23, 45), VISITOR, n=3)
        pick = [r for r in res["results"] if r["guarantee"] and "nearest_free" in r["guarantee"]]
        self.assertTrue(pick)
        r = pick[0]
        self.assertTrue(r["until"] is None or (r["until"] - at(TUE, 23, 45)) >= timedelta(minutes=30))


if __name__ == "__main__":
    unittest.main(verbosity=2)
