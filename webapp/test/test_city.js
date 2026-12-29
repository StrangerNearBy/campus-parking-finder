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
console.log("city parking checks passed");
