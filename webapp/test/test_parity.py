#!/usr/bin/env python3
"""Ask the tested Python rules engine and engine.js the same questions.   Run: python3 test/test_parity.py"""
import json, os, random, subprocess, sys
from datetime import date, datetime, timedelta
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "data", "phase3", "rules_engine"))
from rules_engine import RulesEngine
e = RulesEngine(); random.seed(7)
ms = lambda d: None if d is None else int((d - datetime(1970, 1, 1)).total_seconds() * 1000)
recs = [r for r in e.lots.values() if r["kind"] != "alias" and r.get("lat") is not None]
U = [{"role": "visitor"}, {"role": "visitor", "ada_placard": True}, {"role": "student"}, {"role": "visitor", "event_permit": True},
     {"role": "student", "permit_type": "student_golden_id"}, {"role": "student", "permit_type": "umgc_student_lot4"},
     {"role": "student", "permit_type": "student_bundle_pack"}, {"role": "faculty_staff", "permit_type": "fs_daily_5pack"},
     {"role": "faculty_staff", "permit_type": "after_hours", "permit_lots": ["A"]}, {"role": "faculty_staff", "permit_type": "courier"},
     {"role": "faculty_staff", "permit_lots": ["Y"], "ada_placard": True}, {"role": "faculty_staff", "permit_lots": ["Z"]}]
U += [{"role": "student", "student_type": t, "permit_lots": [l]} for t in ("commuter", "resident", "overnight") for l in ("1a", "3", "11b", "SDG", "19", "2a")]
start = datetime.combine(date.today(), datetime.min.time())
ahead = [x for x in e.events if x["end"] >= start]
def when():
    if ahead and random.random() < .25:  # lean on game days, where most rules meet
        g = random.choice(ahead)
        return (g["start"] + timedelta(minutes=random.randrange(-600, 900))).replace(second=0)
    return start + timedelta(minutes=random.randrange(330 * 1440))
cases = []
for _ in range(8000):
    r, t, u = random.choice(recs), when(), random.choice(U)
    if t < start: continue
    s = e.can_park(r, t, u); cases.append([r["id"], ms(t), u, [s["allowed"], s["pay"], ms(s["until"]), s.get("max_stay_minutes"), ms(s["leave_by"])]])
for _ in range(400):
    q, t, u = [random.uniform(38.977, 38.999), random.uniform(-76.957, -76.930)], when(), random.choice(U)
    if t < start: continue
    stay = random.choice([30, 60, 240, 480, 720]); s = e.nearest_parkable(q[0], q[1], t, u, min_stay_minutes=stay); cases.append([q, ms(t), u, [s["nearest_free"], s["nearest_paid"], s["nearest_paid_capped"], len(recs)], stay])
sys.exit(subprocess.run(["node", os.path.join(HERE, "check.js")], input=json.dumps(cases), text=True).returncode)
