// Parking rules engine for the browser. Port of data/phase3/rules_engine/rules_engine.py.
// test/test_parity.py checks both give the same answers.
// Times are College Park wall-clock time stored as if they were UTC (use getUTC*), so the phone's own time zone never matters.
var ENGINE = (function () {
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MIN = 60000, DAY = 86400000;
  const CAPPED = ["garage_visitor", "pay_station", "visitor_lot"]; // these publish a $20 daily maximum
  const REGS = "DOTS Parking Regulations 2026-10";
  const norm = c => String(c ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const base = c => norm(c).replace(/\s*\(.*\)$/, "");
  const lotNumber = l => { const m = /^\d+/.exec(l.id); return m ? +m[0] : null; };
  const dayStart = t => t - (t % DAY);
  const minuteOf = t => Math.floor((t % DAY) / MIN);
  const isWeekday = t => { const d = new Date(t).getUTCDay(); return d > 0 && d < 6; };
  // Permit types valid only part of the week (Regulations Sec.10-11, p.18-19)
  const PERMIT_TIMES = {
    after_hours: [false, "After-hours registration is valid only 4pm-7am Mon-Fri and all day Sat-Sun."],
    courier: [true, "Courier permits are valid 7am-4pm Mon-Fri."],
    alumni: [true, "Alumni permit is valid in Lot 4 Mon-Fri 7am-4pm only."] };

  function wallClock(real) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric",
      month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(real).map(x => [x.type, +x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  const nowInCollegePark = () => wallClock(Date.now());
  // The real moment for a College Park wall-clock time: 4 or 5 hours ahead, depending on daylight time.
  const realTime = wall => wall + (wallClock(wall + 4 * 60 * MIN) === wall ? 4 : 5) * 60 * MIN;

  function distance(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(a));
  }

  function create(D) {
    const hasReg = u => !!((u.permit_lots && u.permit_lots.length) || u.permit_type);
    function userLots(u) {
      const mine = new Set((u.permit_lots || []).map(norm));
      for (const c of D.permitLots[norm(u.permit_type)] || []) mine.add(c);
      return mine;
    }
    function permitTime(u, t) {
      const lim = PERMIT_TIMES[norm(u.permit_type)];
      if (!lim) return [true, null];
      const inside = isWeekday(t) && minuteOf(t) >= 420 && minuteOf(t) < 960;
      return [inside === lim[0], lim[1]];
    }
    function holds(l, u, t) {
      const mine = userLots(u);
      if (!mine.size || !permitTime(u, t)[0]) return false;
      return mine.has(norm(l.id)) || mine.has(base(l.id)) || [...mine].some(x => base(x) === norm(l.id));
    }
    function isCommuter(u) {
      if (u.role !== "student" || !hasReg(u)) return false;
      if (u.student_type) return u.student_type.toLowerCase() === "commuter";
      return !String(u.permit_type || "").toLowerCase().includes("resident"); // unknown student: assume commuter (stricter)
    }
    function context(t) {
      const d = dayStart(t); let open = null, finals = false;
      for (const p of D.periods) if (p.s <= d && d <= p.e) { if (p.open && !open) open = p; finals = finals || p.finals; }
      return { hol: D.holidays[new Date(t).toISOString().slice(0, 10)], open, finals };
    }

    // why: event | closed | holiday | break | ada | permit | anyone | pay | commuter | denied
    function status(l, t, u) {
      const role = u.role || "visitor", placard = !!u.ada_placard, reg = hasReg(u), mine = holds(l, u, t), warnings = [];
      const out = (allowed, pay, why, reason, src, extra) => ({ allowed, pay, why, reason, src, warnings, ...extra });
      const [okTime, timeNote] = permitTime(u, t);
      if (!okTime) warnings.push("Your permit does not work at this time. " + timeNote);
      if (l.gated) warnings.push("This lot has a gate, so you may need a gate card.");
      if (!l.ok) warnings.push("This lot is not listed on UMD's 2026 map and may no longer be in use. Check the sign.");

      // 1. games: these apply even on holidays and breaks
      for (const e of D.events) {
        if (!(e.s <= t && t < e.e && (e.lots.includes(norm(l.id)) || e.lots.includes(base(l.id))))) continue;
        if (u.event_permit && e.effect === "event_permit_only") { warnings.push(e.name + ". Your game-day permit is needed here."); continue; }
        if (role === "faculty_staff" && ((e.exempt === "fs_reg" && reg) || (e.exempt === "fs_holder" && mine))) {
          warnings.push(e.name + ". Faculty and staff can stay, but the lot may be crowded."); continue; }
        return out(false, false, "event", e.name + ". " + e.details + (e.derived ? " UMD does not publish an end time, so we show the whole day." : ""), e.src);
      }
      for (const c of D.closures) {
        const num = lotNumber(l);
        if (![norm(l.id), base(l.id), String(num), norm(l.inLot)].some(x => x && c.lots.includes(x))) continue;
        const dated = c.s != null && c.e != null;
        if (dated && !(c.s <= t && t < c.e)) continue;
        if (dated && c.effect === "closed") return out(false, false, "closed", c.text, c.src);
        warnings.push(c.text);
      }

      // 2. university holidays, except Labor Day
      const { hol, open, finals } = context(t), adaOnly = l.windows.some(w => w.req.includes("ada_placard"));
      if (hol && !hol.labor) {
        if (adaOnly && !placard) return out(false, false, "ada", "ADA parking only, even on holidays.", REGS + " Sec.6 p.8");
        return out(true, false, "holiday", "It is a university holiday, so anyone can park here without paying.", REGS + " Sec.6 p.8");
      }
      const day = hol ? "Sun" : DAYS[new Date(t).getUTCDay()], m = minuteOf(t);
      const w = l.windows.find(w => w.d.includes(day) && w.s <= m && m < w.e);
      if (!w) return out(false, false, "denied", "UMD does not publish a rule for this time. Check the sign.", null);
      const has = x => w.a.includes(x), src = w.src, commuter = isCommuter(u);
      if (hol) warnings.push("Labor Day follows Sunday rules, and meters are still enforced.");
      const ban = "Commuter permits do not work here from 3 to 5 AM, Monday to Friday. Try a lot on UMD's overnight parking map.";
      const late = "Commuters can stay overnight during finals week.";

      // 3. breaks and summer open the numbered student lots to everyone
      if (open && open.open.includes(lotNumber(l)) && (l.kind === "lot" || l.kind === "garage_lot")) {
        if (has("anyone_except_commuter") && commuter && !finals) return out(false, false, "commuter", ban, src);
        return out(true, false, "break", "Anyone can park here during the break, with or without a permit.", open.src);
      }
      if (w.req.includes("ada_placard") && !placard) return out(false, false, "ada", "ADA parking only. You need a state ADA placard or plate.", src);
      if (w.cb && commuter) { if (!finals) return out(false, false, "commuter", ban, src); warnings.push(late); }

      // 4. free with a permit, or free for all
      if (has("lot_permit") && mine) return out(true, false, "permit", "Your permit is for this lot.", src);
      if (has("faculty_staff") && role === "faculty_staff" && reg) return out(true, false, "permit", "Any faculty or staff permit works at this time.", src);
      if (has("any_registration") && reg) return out(true, false, "permit", "Any UMD permit works at this time.", src);
      if ((has("overflow_faculty_staff") && role === "faculty_staff" && reg) || (has("overflow_student") && role === "student" && reg)) {
        warnings.push("UMD may ask you to move during construction or events.");
        return out(true, false, "permit", "This is an overflow lot for your permit.", src);
      }
      if (has("anyone")) return out(true, false, "anyone", "No permit needed at this time.", src);
      if (has("anyone_except_commuter")) {
        if (commuter) { if (!finals) return out(false, false, "commuter", ban, src); warnings.push(late); }
        return out(true, false, "anyone", "No permit needed at this time.", src);
      }

      // 5. ADA placard and payment
      if (placard && reg && (!l.gated || mine)) return out(true, false, "ada", "With an ADA placard and a UMD permit, you can park here without paying.", REGS + " Sec.15 A p.23");
      if (has("pay")) {
        if (placard && l.kind === "meter") {
          const free = l.maxStay ? Math.min(2 * l.maxStay, 240) : 240;
          return out(true, false, "ada", "Free for " + (free < 60 ? free + " minutes" : free === 60 ? "1 hour" : free / 60 + " hours") + " with an ADA placard. After that, you pay.", REGS + " Sec.15 B p.23", { price: w.price, maxStay: free });
        }
        return out(true, true, "pay", "Anyone can park here if they pay.", src, { price: w.price, maxStay: l.maxStay || undefined });
      }
      if (placard && !l.gated) {
        warnings.push("UMD does not say how many ADA spaces this lot has.");
        return out(true, true, "ada", "With an ADA placard, you can use a marked ADA space and pay with ParkMobile.", REGS + " Sec.15 B p.23",
          { price: "$4/hr with ParkMobile, using the zone on the sign" });
      }
      return out(false, false, "denied", l.unknown ? "UMD does not publish a rule for this lot, so we treat it as permit only." : "You need a permit to park here at this time.", src);
    }

    function canPark(l, t, u) {
      const st = status(l, t, u), pts = new Set(), end = t + 8 * DAY;
      for (let d = dayStart(t); d <= end; d += DAY) {
        pts.add(d);
        for (const w of l.windows) { pts.add(d + w.s * MIN); if (w.e < 1440) pts.add(d + w.e * MIN); }
      }
      for (const e of D.events) { pts.add(e.s); pts.add(e.e); }
      st.until = st.leaveBy = null; // until = next change; leaveBy = when a car arriving at t must be gone (lot closes, or a time limit runs out)
      let deadline = st.maxStay ? t + st.maxStay * MIN : null;
      for (const p of [...pts].filter(p => p > t && p <= end).sort((a, b) => a - b)) {
        const s2 = status(l, p, u);
        if (st.until === null && (s2.allowed !== st.allowed || s2.pay !== st.pay)) { st.until = p; st.next = s2; }
        if (!st.allowed) { if (st.until !== null) break; } else if (deadline !== null && deadline <= p) { st.leaveBy = deadline; break; }
        else if (!s2.allowed) { st.leaveBy = p; break; }
        else deadline = s2.maxStay ? deadline ?? p + s2.maxStay * MIN : null; // the clock runs only during limited hours
      }
      return st;
    }

    // Every lot, nearest first, plus the product rule: always name the closest free and the closest paid option usable now.
    function nearest(lat, lon, t, u, minStay = 30, meters = (a, b) => distance(lat, lon, a, b), full = () => false) { // full(id): the user found it full
      const rows = D.lots.map(l => ({ lot: l, dist: Math.min(...l.pts.map(p => meters(p[0], p[1]))) }))
        .sort((a, b) => a.dist - b.dist);
      let free = null, big = null, paid = null, capped = null; // capped = pay station or garage with the $20 daily maximum
      for (const r of rows) {
        const st = r.st = canPark(r.lot, t, u);
        const lasts = end => end === null || end - t >= minStay * MIN;
        const longEnough = lasts(st.leaveBy);
        if (!st.allowed || full(r.lot.id) || !r.lot.ok || r.lot.noPick || r.lot.offMap || ((r.lot.gated || (r.lot.adaUnclear && !u.ada_placard)) && !holds(r.lot, u, t)) || !longEnough) continue;
        if (st.pay || !lasts(st.until)) { paid = paid || r; // free now but paid before the stay ends counts as paid
          if (CAPPED.includes(r.lot.kind)) capped = capped || r; } else { free = free || r; if (isBig(r)) big = big || r; }
      }
      return { rows, free, big, paid, capped };
    }
    // City of College Park garage and meters: $2 an hour, Monday to Saturday, 8 AM to 10 PM, free on Sundays and city holidays.
    // pick: only for a stay inside those hours, because the city publishes no overnight rules, and never a meter
    // on a paid day, because its time limit is not published.
    const isFree = d => new Date(d).getUTCDay() === 0 || D.cityFree.includes(new Date(d).toISOString().slice(0, 10));
    function city(o, t, stay) {
      const d = dayStart(t), open = d + 480 * MIN, close = d + 1320 * MIN, during = t >= open && t < close;
      const freeDay = isFree(d), free = freeDay || !during, fits = during && t + stay * MIN <= close;
      let next = null; // when payment starts
      if (free) { next = t < open ? open : open + DAY; while (isFree(dayStart(next))) next += DAY; }
      return { pay: !free, during, freeDay, next, close, cost: free ? 0 : Math.ceil((Math.min(close, t + stay * MIN) - t) / MIN / 15) * .5,
        pick: !fits ? null : freeDay ? "free" : o.city === "garage" ? "paid" : null };
    }
    // Let a closer city place take over as the closest free or closest paid.
    function addCity(found, places, t, stay, full = () => false) {
      for (const r of places) if (r.off.city) {
        r.city = city(r.off, t, stay);
        if (full(r.off.id)) continue;
        if (r.city.pick === "free" && isBig(r) && (!found.big || r.dist < found.big.dist)) found.big = r;
        const k = r.city.pick; if (k && (!found[k] || r.dist < found[k].dist)) found[k] = r;
      }
      return found;
    }
    // big: a garage, or a lot with at least 50 spaces, so there is a fair chance of finding one open
    const isBig = r => r.off ? r.off.spaces >= 50 : r.lot.spaces >= 50 || r.lot.kind.startsWith("garage");
    // Nobody pays for the same walk. Keep a paid pick only if it saves at least 2 minutes (146 m) over the closest free one.
    // If that free lot is small, name a bigger free one too.
    // A second paid pick, with the $20 daily limit, shows only when this stay costs less there than at the nearest one.
    function worthIt(found, t, stay, u) {
      const price = r => r.off ? r.city.cost : cost(r.lot, t, stay, u);
      const { free, big } = found, no = r => free && r && r.dist > free.dist - 146;
      if (no(found.capped)) found.capped = null;
      if (no(found.paid)) found.paid = null;
      if (found.paid && found.capped && found.capped !== found.paid && price(found.capped) >= price(found.paid)) found.capped = null;
      found.backup = free && !found.paid && big !== free ? big : null;
      return found;
    }
    // The next game within a week that takes this lot away from someone who could otherwise park here.
    const nextGame = (l, t, u) => D.events.filter(e => e.s > t && e.s < t + 7 * DAY).sort((a, b) => a.s - b.s)
      .find(e => status(l, e.s, u).why === "event" && status(l, e.s - MIN, u).allowed);
    // The day from midnight to midnight as [start minute, end minute, status] blocks.
    function dayBlocks(l, t, u) {
      const d = dayStart(t), blocks = [];
      for (let m = 0; m < 1440; m += 15) {
        const s = status(l, d + m * MIN, u), last = blocks.at(-1);
        if (last && last[2].allowed === s.allowed && last[2].pay === s.pay && (last[2].why === "event") === (s.why === "event")) last[1] = m + 15; else blocks.push([m, m + 15, s]);
      }
      return blocks;
    }

    // Estimate: $4 an hour while payment is enforced, at most $20 a day where a daily maximum is published.
    function cost(l, t, minutes, u) {
      const days = {}, capped = CAPPED.includes(l.kind);
      for (let m = 0; m < minutes; m += 15) if (status(l, t + m * MIN, u).pay) days[dayStart(t + m * MIN)] = (days[dayStart(t + m * MIN)] || 0) + 1;
      return Object.values(days).reduce((sum, n) => sum + (capped ? Math.min(20, n) : n), 0);
    }
    return { canPark, nearest, city, addCity, worthIt, holds, context, dayBlocks, cost, nextGame };
  }
  return { create, distance, nowInCollegePark, realTime, norm, DAYS, DAY, MIN };
})();
if (typeof module !== "undefined") module.exports = ENGINE;
