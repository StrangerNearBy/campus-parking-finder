// Checks when the city garage and meters may be picked.   Run: node webapp/test/test_city.js
const assert = require("assert"), D = require("../data.js"), E = require("../engine.js").create(D);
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
console.log("city parking checks passed");
