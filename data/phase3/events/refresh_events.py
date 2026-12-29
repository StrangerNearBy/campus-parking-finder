#!/usr/bin/env python3
"""Rebuild event_schedule.json from official UMD Athletics iCal feeds, and watch
DOTS game-day parking sources for changes. Python 3.9+ standard library only.

Run:  python3 refresh_events.py
Feeds (official, umterps.com = UMD Athletics, Sidearm platform):
  https://umterps.com/calendar.ashx/calendar.ics?sport_id=3   football
  https://umterps.com/calendar.ashx/calendar.ics?sport_id=5   men's basketball
  https://umterps.com/calendar.ashx/calendar.ics?sport_id=11  women's basketball
DOTS change watch (no structured game-day feed exists; this detects edits):
  https://transportation.umd.edu/taxonomy/term/6/feed  (DOTS "Parking" news RSS)
  DOTS athletics pages + linked PDFs (hashed; a change means re-check events_rules.json)
"""
import datetime as dt, hashlib, html as htmlmod, json, os, re, sys, urllib.request
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
ET = ZoneInfo("America/New_York")
UA = {"User-Agent": "Mozilla/5.0"}
SPORTS = {  # event_type: (sport_id, default home venue, how venue is known)
    "football": (3, "SECU Stadium", "feed LOCATION"),
    "mens_basketball": (5, "XFINITY Center", "derived: feed LOCATION only says 'College Park, MD'; DOTS says MBB home games are at Xfinity Center"),
    "womens_basketball": (11, "XFINITY Center", "feed LOCATION"),
}
DOTS_RSS = "https://transportation.umd.edu/taxonomy/term/6/feed"
DOTS_WATCH = [
    "https://transportation.umd.edu/parking/athletics-parking",
    "https://transportation.umd.edu/parking/athletics-parking/football",
    "https://transportation.umd.edu/parking/athletics-parking/football-vehicle-relocation",
    "https://transportation.umd.edu/parking/athletics-parking/non-attendee",
    "https://transportation.umd.edu/parking/athletics-parking/basketball",
]


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()


def parse_ics(text):
    text = text.replace("\r\n", "\n").replace("\n ", "").replace("\n\t", "")
    for block in re.findall(r"BEGIN:VEVENT\n(.*?)END:VEVENT", text, re.S):
        ev = {}
        for line in block.split("\n"):
            m = re.match(r"([A-Z-]+)(;[^:]*)?:(.*)", line)
            if m:
                ev[m.group(1)] = m.group(3).replace("\\,", ",").replace("\\n", "\n").replace("&amp;", "&")
        yield ev


def to_local(v):
    if re.fullmatch(r"\d{8}", v):  # all-day, no time published
        return dt.date(int(v[:4]), int(v[4:6]), int(v[6:])).isoformat(), None
    t = dt.datetime.strptime(v.rstrip("Z"), "%Y%m%dT%H%M%S")
    t = t.replace(tzinfo=dt.timezone.utc).astimezone(ET) if v.endswith("Z") else t.replace(tzinfo=ET)
    return t.date().isoformat(), t.strftime("%H:%M")


def build_schedule(today):
    events, problems = [], []
    for etype, (sid, venue, venue_how) in SPORTS.items():
        url = f"https://umterps.com/calendar.ashx/calendar.ics?sport_id={sid}"
        try:
            text = get(url).decode("utf-8", "replace")
        except Exception as e:
            problems.append(f"{etype}: feed failed {url}: {e}")
            continue
        rows = list(parse_ics(text))
        if not all(re.search(rf"sport_id={sid}\b", ev.get("URL", "")) for ev in rows):  # a bad link returns every sport's calendar
            problems.append(f"{etype}: feed failed {url}: it holds other sports")
            continue
        for ev in rows:
            loc, summ = ev.get("LOCATION", ""), ev.get("SUMMARY", "")
            if "College Park" not in loc and "SECU Stadium" not in loc and "XFINITY" not in loc.upper():
                continue  # away / neutral site
            m = re.search(r"\bvs\.?\s+(.*)", summ)
            opp = m.group(1) if m else summ
            opp = re.sub(r"^#\d+\s+", "", opp)
            promo = None
            if " - " in opp:
                opp, promo = opp.split(" - ", 1)
            date, start = to_local(ev.get("DTSTART", ""))
            result = re.match(r"\[([WLTN])\]", summ)
            events.append({
                "event_type": etype, "date": date, "start_time": start,
                "opponent": opp.strip(), "exhibition": "(Exh.)" in opp, "promotion": promo,
                "venue": venue, "venue_source": venue_how, "feed_location": loc,
                "result": result.group(1) if result else None,
                "past": date < today.isoformat(), "game_url": ev.get("URL"),
                "source_url": url,
            })
    events.sort(key=lambda e: (e["date"], e["start_time"] or ""))
    return events, problems


def check_against_dots(events, problems):
    """Compare MBB home games with the DOTS tow-notice dates stored in events_rules.json."""
    try:
        rules = json.load(open(os.path.join(HERE, "events_rules.json")))
    except Exception:
        return
    for et in rules.get("event_types", []):
        if et["event_type"] != "mens_basketball":
            continue
        for r in et["rules"]:
            if r["effect"] != "event_permit_only" or not r.get("dates"):
                continue
            dots = {d["date"]: d["no_lot_entry_from"] for d in r["dates"]}
            feed = {e["date"]: e for e in events if e["event_type"] == "mens_basketball"}
            for d in sorted(set(dots) - set(feed)):
                problems.append(f"MBB {d}: on DOTS tow notice but not a home game in the athletics feed")
            for d, e in sorted(feed.items()):
                if d not in dots:
                    problems.append(f"MBB {d} vs {e['opponent']}: home game in feed but not on DOTS tow notice")
                    continue
                e["dots_no_lot_entry_from"] = dots[d]
                if e["start_time"]:
                    h, m = map(int, e["start_time"].split(":"))
                    calc = min(h * 60 + m - 180, 16 * 60)
                    calc_s = f"{calc // 60:02d}:{calc % 60:02d}"
                    if calc_s != dots[d]:
                        problems.append(f"MBB {d}: tipoff {e['start_time']} implies closure {calc_s} but DOTS notice says {dots[d]} (time may have changed; trust posted signs)")


def watch_dots(state_path):
    old = json.load(open(state_path)) if os.path.exists(state_path) else {}
    new, changed = {}, []
    urls = list(DOTS_WATCH)
    for u in DOTS_WATCH:  # also follow linked PDFs
        try:
            html = get(u).decode("utf-8", "replace")
        except Exception as e:
            changed.append(f"FETCH FAILED {u}: {e}")
            continue
        main = re.search(r"<main.*?</main>", html, re.S)
        body = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", main.group(0) if main else html))
        new[u] = hashlib.sha256(body.encode()).hexdigest()
        for p in re.findall(r'href="(/sites/default/files/[^"]+\.pdf)"', html):
            p = "https://transportation.umd.edu" + p
            if p not in urls:
                urls.append(p)
    for p in urls[len(DOTS_WATCH):]:
        try:
            new[p] = hashlib.sha256(get(p)).hexdigest()
        except Exception as e:
            changed.append(f"FETCH FAILED {p}: {e}")
    try:
        rss = get(DOTS_RSS).decode("utf-8", "replace")
        items = re.findall(r"<item>.*?<title>(.*?)</title>.*?<link>(.*?)</link>.*?<pubDate>(.*?)</pubDate>", rss, re.S)
        new["rss_items"] = [{"title": htmlmod.unescape(t), "link": l, "pubDate": d} for t, l, d in items]
    except Exception as e:
        changed.append(f"FETCH FAILED {DOTS_RSS}: {e}")
    for k, v in new.items():
        if k in old and old[k] != v:
            changed.append(f"CHANGED: {k}")
        elif k not in old and old:
            changed.append(f"NEW: {k}")
    for k in old:
        if k not in new and k != "rss_items":
            changed.append(f"GONE (link removed or fetch failed): {k}")
    json.dump(new, open(state_path, "w"), indent=1)
    return changed, new.get("rss_items", [])


def main():
    today = dt.datetime.now(ET).date()
    events, problems = build_schedule(today)
    path = os.path.join(HERE, "event_schedule.json")
    before = {e["event_type"] for e in json.load(open(path))["events"] if e["date"] >= today.isoformat()} if os.path.exists(path) else set()
    lost = before - {e["event_type"] for e in events}  # a sport with games ahead cannot vanish from its own feed
    if lost or any("feed failed" in p for p in problems):
        print("STOPPED, old schedule kept:", *problems, *("no games read for " + s for s in sorted(lost)), sep="\n  ")
        return 1
    check_against_dots(events, problems)
    if not any(e["event_type"] == "football" and not e["past"] for e in events):
        problems.append("No upcoming football home games in feed (next season schedule not yet published).")
    out = {"retrieved": today.isoformat(), "generated_by": "refresh_events.py",
           "timezone": "America/New_York",
           "feeds": [f"https://umterps.com/calendar.ashx/calendar.ics?sport_id={s[0]}" for s in SPORTS.values()],
           "events": events, "refresh_problems": problems}
    json.dump(out, open(path, "w"), indent=1)
    json.load(open(path))
    changed, rss = watch_dots(os.path.join(HERE, "dots_source_state.json"))
    print(f"event_schedule.json: {len(events)} home events ({sum(not e['past'] for e in events)} upcoming)")
    for p in problems:
        print("PROBLEM:", p)
    print("DOTS sources:", "no changes" if not changed else "")
    for c in changed:
        print("  ", c)
    for i in rss:
        print("DOTS RSS:", i["pubDate"], "|", i["title"], "|", i["link"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
