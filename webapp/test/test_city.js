// Checks when the city garage and meters may be picked.   Run: node webapp/test/test_city.js
const assert = require("assert"), D = require("../data.js"), ENGINE = require("../engine.js"), E = ENGINE.create(D);
const places = () => D.off.map(off => ({ off, dist: 100 })), T = (d, h, m = 0) => Date.UTC(2027, 1, d, h, m); // February 2027
const at = (t, stay, found = {}) => {
  const p = places(), r = E.addCity({ free: null, paid: null, ...found }, p, t, stay), of = kind => p.find(r => r.off.city === kind).city;
  return { ...r, garage: of("garage"), meter: of("meters") };
};
assert.equal(D.off.filter(o => o.city).length, 5);
let r = at(T(2, 14), 120); // Tuesday 2 PM: the garage is the paid pick, a meter never is
assert(r.paid.off.city === "garage" && !r.free && r.garage.cost === 4 && r.garage.close === T(2, 22) && !r.meter.pick);
r = at(T(2, 21), 120); assert(!r.paid && r.garage.cost === 2, "a stay past 10 PM is not picked");
r = at(T(2, 7), 120); assert(!r.paid && !r.free && !r.garage.pay && r.garage.next === T(2, 8), "nor one before 8 AM");
r = at(T(2, 20), 120); assert(r.paid, "a stay ending at 10 PM fits");
r = at(T(7, 12), 120); assert(r.free && !r.paid && r.garage.next === T(8, 8), "Sunday is free");
r = at(T(6, 23), 60); assert(r.garage.next === T(8, 8), "after Saturday night, payment starts on Monday");
r = at(T(15, 12), 120); assert(r.free && !r.paid, "city holiday is free");
r = at(T(14, 12), 120); assert(r.garage.next === T(16, 8), "Sunday then a holiday: payment starts on Tuesday");
r = at(Date.UTC(2026, 11, 31, 10), 60); assert(r.paid && !r.free, "a half-day closing still counts as paid");
const near = { dist: 50 }, far = { dist: 500 };
assert(at(T(2, 14), 120, { paid: near }).paid === near && at(T(2, 14), 120, { paid: far }).paid.off, "only the closer one wins");

// Paid picks must be worth it
const w = (free, big, paid, capped) => E.worthIt({ free, big, paid, capped }, T(2, 9), 120, { role: "visitor" }), F = { dist: 100 }, B = { dist: 400 }, P = { dist: 1100 }, C = { dist: 90 }, G = { dist: 700 };
let x = w(F, B, P, P); assert(!x.paid && !x.capped && x.backup === B, "a far paid pick gives way to a bigger free lot");
x = w(F, F, P, null); assert(!x.paid && !x.backup, "no second card when the closest free lot is already big");
x = w(F, F, C, null); assert(!x.paid, "nobody pays for the same walk");
x = w(G, G, B, P); assert(x.paid === B && !x.capped && !x.backup, "a paid spot that saves 4 minutes stays");
x = w(null, null, P, P); assert(x.paid === P && x.capped === P, "with nothing free, paid always stays");
const holiday = Date.UTC(2026, 11, 29, 14, 41); // every campus lot is free; the city garage used to be the paid pick everywhere
for (const p of D.places) {
  const off = D.off.map(o => ({ off: o, dist: ENGINE.distance(p.lat, p.lon, o.lat, o.lon) }));
  const r = E.worthIt(E.addCity(E.nearest(p.lat, p.lon, holiday, { role: "visitor" }, 60), off, holiday, 60), holiday, 60, { role: "visitor" });
  assert(r.free && !(r.paid && r.paid.dist > r.free.dist - 146), p.n);
}
const meter = D.lots.find(l => l.kind === "meter" && l.maxStay === 480), garage = D.lots.find(l => l.kind === "garage_visitor"), u = { role: "visitor" };
const two = stay => E.worthIt({ free: null, big: null, paid: { lot: meter, dist: 100 }, capped: { lot: garage, dist: 200 } }, T(2, 9), stay, u).capped;
assert(!two(60) && !two(240) && two(480), "the $20 garage shows only for a stay that costs more than $20 at the meter");

// A place marked full is passed over, on campus and in the city
const full = id => ["HC", "cp-garage-downtown"].includes(id), McK = D.places.find(p => p.n === "McKeldin Library");
const pickAt = skip => E.nearest(McK.lat, McK.lon, holiday, u, 60, undefined, skip);
assert(pickAt().free.lot.id === "HC" && pickAt(full).free.lot.id !== "HC" && pickAt(full).rows.length === D.lots.length, "a full lot stays in the list but is not the pick");
assert(E.addCity({ free: null, paid: null }, places(), T(2, 14), 120, full).paid === null, "a full city garage is not the pick");
// College Park time to real time, in winter, in summer, and on both sides of the March 14 clock change
for (const [wall, real] of [["2027-02-02T07:00", "2027-02-02T12:00"], ["2027-07-01T07:00", "2027-07-01T11:00"], ["2027-03-14T01:00", "2027-03-14T06:00"], ["2027-03-14T07:00", "2027-03-14T11:00"]])
  assert.equal(ENGINE.realTime(Date.parse(wall + "Z")), Date.parse(real + "Z"), wall);
// Game warnings: Lot 9b closes for the January 2 game, Lot JJ3 does not, and a lot you could not use anyway says nothing
const lot = id => D.lots.find(l => l.id === id), newYear = Date.UTC(2026, 11, 31, 10), g = E.nextGame(lot("9b"), newYear, u);
assert(g && g.s > newYear && g.s < newYear + 7 * 864e5 && !E.canPark(lot("9b"), g.s, u).allowed && E.canPark(lot("9b"), g.s - 6e4, u).allowed, "9b warns");
assert(!E.nextGame(lot("JJ3"), newYear, u), "JJ3 has no game");
console.log("city parking checks passed");
