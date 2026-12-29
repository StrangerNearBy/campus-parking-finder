// Checks walk.js on every fifth place and every lot.   Run: node webapp/test/test_walk.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const box = vm.createContext({}), read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/^if \(typeof module.*$/m, "");
const { WALK, DATA } = vm.runInContext(["paths.js", "walk.js", "data.js"].map(read).join("\n") + "\n;({ WALK, DATA })", box);
const E = require("../engine.js"), ratios = [];
for (const p of DATA.places.filter((_, i) => i % 5 === 0)) {
  const go = WALK.from(p.lat, p.lon);
  for (const l of DATA.lots) {
    const [la, lo] = l.pts[0], walk = go(la, lo), line = E.distance(p.lat, p.lon, la, lo);
    assert(Number.isFinite(walk) && walk > line * .995 - 1, `${p.n} to ${l.id}: walk ${walk} is shorter than the straight line ${line}`);
    if (line > 150) ratios.push(walk / line);
  }
}
for (const l of DATA.lots.slice(0, 40)) { // same distance both ways
  const p = DATA.places[7], [la, lo] = l.pts[0], a = WALK.from(p.lat, p.lon)(la, lo), b = WALK.from(la, lo)(p.lat, p.lon);
  assert(Math.abs(a - b) < 1, `${l.id}: ${a} one way, ${b} the other`);
}
assert(WALK.from(39.5, -77.5)(39.51, -77.5) > 1000, "far from any path it must fall back to the straight line");
ratios.sort((a, b) => a - b);
const middle = ratios[ratios.length >> 1]; assert(middle > 1.1 && middle < 1.5, "typical walk is " + middle + " times the straight line");
console.log(`${ratios.length} walks checked, typically ${middle.toFixed(2)} times the straight line`);
