// stdin: [[origin|lotId, ms, user, expected]...] made by test_parity.py
const D = require("../data.js"), E = require("../engine.js").create(D), byId = Object.fromEntries(D.lots.map(l => [l.id, l]));
let n = 0, bad = 0;
for (const [q, t, u, want, stay] of JSON.parse(require("fs").readFileSync(0))) {
  let got;
  if (typeof q === "string") { const s = E.canPark(byId[q], t, u); got = [s.allowed, s.pay, s.until, s.maxStay ?? null, s.leaveBy]; }
  else { const r = E.nearest(q[0], q[1], t, u, stay); got = [r.free?.lot.id ?? null, r.paid?.lot.id ?? null, r.capped?.lot.id ?? null, r.rows.length]; }
  n++;
  if (JSON.stringify(got) !== JSON.stringify(want) && bad++ < 10) console.log("DIFF", q, new Date(t).toISOString(), JSON.stringify(u), "want", JSON.stringify(want), "got", JSON.stringify(got));
}
// cost: Tue Feb 2 2027. Pay station 10 AM for 2 h, 9 h (daily max), and 10 PM for 4 h (free after midnight); meter has no max
const V = { role: "visitor" }, H = h => Date.UTC(2027, 1, 2, h), station = D.lots.find(l => l.id.startsWith("PAY-14")), meter = D.lots.find(l => l.id.startsWith("PAY-07"));
const costs = [E.cost(station, H(10), 120, V), E.cost(station, H(10), 540, V), E.cost(station, H(22), 240, V), E.cost(meter, H(10), 480, V)];
if (costs.join() !== "8,20,8,32") { bad++; console.log("COST", costs); }
// Walk each recommended stay in 15-minute steps: always allowed, never over a posted limit, and "free" never needs payment.
let walked = 0;
for (let i = 0; i < 1500; i++) {
  const p = D.places[(i * 37) % D.places.length], t = Date.UTC(2027, 1, 1 + i % 14, (i * 7) % 24, (i % 4) * 15), stay = [60, 120, 240, 480, 720][i % 5];
  const r = E.nearest(p.lat, p.lon, t, V, stay);
  for (const [kind, x] of [["free", r.free], ["paid", r.paid], ["capped", r.capped]]) {
    if (!x) continue;
    walked++;
    let run = 0, fail = "";
    for (let m = 0; m < stay; m += 15) {
      const s = E.canPark(x.lot, t + m * 60000, V);
      run = s.maxStay ? run + 15 : 0;
      if (!s.allowed) fail = "not allowed"; else if (run > s.maxStay) fail = "over the limit"; else if (kind === "free" && s.pay) fail = "needs payment";
    }
    if (fail) { bad++; console.log("STAY", kind, x.lot.id, new Date(t).toISOString(), stay, fail); }
  }
}
console.log(walked + " recommended stays walked");
console.log(n + " cases, " + bad + " different"); process.exit(bad ? 1 : 0);
