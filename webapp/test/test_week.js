// The "When can I park here?" list must match the rules engine at every quarter hour.   Run: node webapp/test/test_week.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), app = read("app.js"), ENGINE = require("../engine.js"), { MIN, DAY, DAYS } = ENGINE;
const DATA = vm.runInNewContext(read("data.js") + "\n;DATA"), E = ENGINE.create(DATA), line = n => app.match(new RegExp(`^const ${n} = .*`, "m"))[0];
let who;
const box = vm.createContext({ DATA, E, ENGINE, MIN, DAY, DAYS, S: { setup: {} }, user: () => who });
const weekRows = vm.runInContext(["iso", "LAST_DAY", "clock", "minutes", "state", "dayName"].map(line).join("\n") + "\n" + app.match(/^function weekRows[^]*?^}/m)[0] + "\nweekRows", box);
const at = s => { if (s === "midnight") return 1440; if (s === "noon") return 720; const [, h, m, x] = s.match(/^(\d+)(?::(\d+))? (AM|PM)$/); return (h % 12 + (x === "PM" ? 12 : 0)) * 60 + +(m || 0); };
const range = s => s === "all day" ? [0, 1440] : s.startsWith("until ") ? [0, at(s.slice(6))] : s.startsWith("from ") ? [at(s.slice(5)), 1440] : s.split(" to ").map(at);
let n = 0;
for (who of [{ role: "visitor" }, { role: "student", student_type: "commuter", permit_lots: ["1a", "1b"] }, { role: "student", student_type: "resident", permit_lots: ["11b"] }, { role: "faculty_staff", permit_lots: ["A"] }, { role: "visitor", ada_placard: true }])
  for (const l of DATA.lots) for (let t = Date.UTC(2027, 0, 24, 14); t < Date.UTC(2027, 7, 1); t += 17 * DAY) {
    let d = t - t % DAY;
    for (const r of weekRows(l, t)) {
      const [a, b] = r.day.split(/ and | to /), days = r.day === "Every day" ? 7 : b ? (DAYS.indexOf(b) - DAYS.indexOf(a) + 7) % 7 + 1 : 1;
      const shown = r.html.split("<small>")[0].split("<br>").map(x => x.replace(/<[^>]+>/g, "")).filter(x => /^(Free|Paid) /.test(x)).map(x => [x.slice(0, 4), ...range(x.slice(5))]);
      for (let i = 0; i < days; i++, d += DAY) for (const [s, e, st] of E.dayBlocks(l, d, who)) for (let m = s; m < e; m += 15, n++)
        assert.equal(shown.find(x => x[1] <= m && m < x[2])?.[0], st.allowed ? st.pay ? "Paid" : "Free" : undefined, `${l.id} ${new Date(d + m * MIN).toISOString()} ${JSON.stringify(who)}`);
    }
    assert.equal(d, t - t % DAY + 7 * DAY, l.id + " must cover 7 days");
  }
assert.equal(weekRows(DATA.lots[0], Date.parse(vm.runInContext("LAST_DAY", box))).length, 1, "nothing is shown after the official calendar ends");
console.log(`week list ok, ${n} times checked`);
