// TerpPark interface. Rules come from engine.js, facts from data.js. Nothing is sent anywhere, except a problem report or feedback that someone chooses to send.
const { DAY, MIN, DAYS, distance, norm } = ENGINE, E = ENGINE.create(DATA), $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const store = { get(k) { try { return JSON.parse(localStorage.getItem("terppark." + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("terppark." + k, JSON.stringify(v)); } catch { /* private mode: setup lasts for this visit */ } } };
const iso = t => new Date(t).toISOString().slice(0, 10);
const LOTS = Object.fromEntries(DATA.lots.map(l => [l.id, l]));
const LAST_DAY = iso(Math.max(...DATA.periods.map(p => p.e))); // the official calendar ends here
const wide = matchMedia("(min-width:900px)");
const placeKey = p => p.n + "|" + p.lat;
const McK = DATA.places.find(p => p.n === "McKeldin Library");

const lastPlace = [].concat(store.get("recent") || [])[0]; // open where they left off
const S = { mode: "car", dest: DATA.places.find(p => placeKey(p) === lastPlace) || McK, time: null, filter: "all", ev: false, cat: null, limit: 30, view: "list",
  setup: { permit: "", lot: "", ada: false, stay: 120, ...store.get("setup") } };
if (!Number.isFinite(S.setup.stay)) S.setup.stay = 120;
let R = { rows: [] }, live = {}, map, layer, lastPins = "";

// Where problem reports and feedback go: the /exec address of the Google Sheet script. Empty: the form opens but says it cannot send yet.
let REPORT_URL = "https://script.google.com/macros/s/AKfycby8cI4yTTYQKNFSkY58aAmJnyMcLb389_2cw46wVXAvyRXqVwPebGdNCC0Fzrp2Zh4/exec";
const reportLink = page => `<a class="report" href="#report/${page.split("/").map(encodeURIComponent).join("/")}">Report a problem</a>`;

/* ---------- words ---------- */
const at = () => S.time ?? ENGINE.nowInCollegePark();
const clock = m => { m %= 1440; return m === 0 ? "midnight" : m === 720 ? "noon" : (Math.floor(m / 60) % 12 || 12) + (m % 60 ? ":" + String(m % 60).padStart(2, "0") : "") + (m < 720 ? " AM" : " PM"); };
const minutes = t => (t % DAY) / MIN;
function moment(t, ref) {
  const days = Math.floor(t / DAY) - Math.floor(ref / DAY), m = minutes(t);
  if (days === 0 || (days === 1 && m === 0)) return clock(m);
  const d = m === 0 ? t - MIN : t; // "Fri midnight" means the end of Friday
  return (days < 7 ? DAYS[new Date(d).getUTCDay()] : dateText(d) + ",") + " " + clock(m);
}
const dateText = t => new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
// 73 meters a minute (2.7 mph), the pace Google Maps used on eight campus walks
const walk = d => Math.max(1, Math.round(d / 73));
const far = d => d < 160 ? Math.max(10, Math.round(d * .328084) * 10) + " ft" : (d / 1609.344).toFixed(1) + " mi";
const dist = d => far(d) + " · " + walk(d) + " min";
const spaces = n => n.toLocaleString("en-US") + (n === 1 ? " space" : " spaces");
const isOpen = l => l.restriction === "Unrestricted after 4PM";
const codeOf = l => l.kind === "lot" || l.kind === "garage_lot" ? l.id : null;
const badge = l => `<span class="badge${isOpen(l) ? " open" : ""}">${esc(l.id)}</span>`;
const title = l => l.kind === "garage_lot" ? badge(l) + " " + esc(l.garage) : l.kind === "lot" && !/ HALL$/.test(l.id) ? "Lot " + badge(l) : esc(l.name);
const fullName = l => codeOf(l) && !/ HALL$/.test(l.id) ? "Lot " + l.id : l.name + (l.type ? ", " + l.type.toLowerCase() : "");
const state = st => st.allowed ? (st.pay ? "pay" : "free") : "no";

function statusWords(l, st, t) {
  const w = l.windows.find(w => w.d.includes(DAYS[new Date(t).getUTCDay()]) && w.s <= minutes(t) && minutes(t) < w.e);
  const pill = st.allowed
    ? st.pay ? (st.why === "ada" ? "Paid, ADA spaces only" : "Paid") : st.why === "permit" ? "Your permit works" : "Free"
    : { event: "Closed for a game", closed: "Closed", ada: "ADA only", commuter: "No commuters 3–5 AM" }[st.why]
      || (l.unknown ? "No published rule" : w?.a.includes("faculty_staff") ? "Faculty and staff only" : w?.a.includes("any_registration") ? "UMD permit only" : "Permit only");
  let when = "";
  if (st.until === null) when = l.unknown && !st.allowed ? "" : "all week";
  else if (st.allowed) when = "until " + moment(st.until, t) + (st.next.why === "event" ? ", then closed for a game" : "");
  else when = (st.next.pay ? "pay from " : st.next.why === "permit" ? "your permit works from " : "free from ") + moment(st.until, t);
  return { pill, when };
}
const hours = m => m / 60 + (m === 60 ? " hour" : " hours");
function statusHtml(l, st, t, short) {
  const s = statusWords(l, st, t), c = state(st), stay = S.setup.stay, end = t + stay * MIN; let note = "", price = "";
  if (st.allowed) {
    if (st.maxStay < stay && st.leaveBy === t + st.maxStay * MIN) s.when = "", note = `Only ${st.maxStay < 60 ? st.maxStay + " minutes" : hours(st.maxStay)} allowed`;
    else if (st.leaveBy !== null && st.leaveBy < end) note = `Leave by ${moment(st.leaveBy, t)}, before your ${hours(stay)} are up`.replace("1 hour are", "1 hour is");
    if (!note) { const n = E.cost(l, t, stay, user()); if (n) price = `<span class="cost">About $${n}${short ? "" : " for " + hours(stay)}</span>`; }
  }
  return `<p class="st"><span class="pill ${c}"><i class="dot ${c}"></i>${s.pill}</span>${s.when}${price}${note ? `<span class="lastc">${note}</span>` : ""}</p>`;
}

/* ---------- the user's permit ---------- */
// Student lots by permit type: Parking Regulations 2026-27 Sec.8.8 p.14
const STUDENT_LOTS = { commuter: ["1", "3", "6", "9", "11", "SDG"], resident: ["2", "3", "6", "15", "16", "18", "19"], overnight: ["11", "19"] };
const FS_LOTS = DATA.lots.filter(l => codeOf(l) && !/^\d/.test(l.id)).map(l => l.id).sort();
const expand = lot => /^\d+$/.test(lot) ? DATA.lots.filter(l => codeOf(l) && l.id.match(/^\d+/)?.[0] === lot).map(l => l.id) : [lot];
const lotChoices = () => STUDENT_LOTS[S.setup.permit] || (S.setup.permit === "fs" ? FS_LOTS : null);
function user() {
  const { permit, lot, ada } = S.setup, u = { role: "visitor", ada_placard: ada };
  if (STUDENT_LOTS[permit]) return { ...u, role: "student", student_type: permit, permit_lots: lot ? expand(lot) : [] };
  if (permit === "fs") return { ...u, role: "faculty_staff", permit_lots: lot ? [lot] : [] };
  if (permit) return { ...u, role: permit.startsWith("fs_") ? "faculty_staff" : "student", permit_type: permit };
  return u;
}
function drawSetup() {
  const choices = lotChoices();
  if (!choices?.includes(S.setup.lot)) S.setup.lot = "";
  $("permit").value = S.setup.permit; $("ada").setAttribute("aria-pressed", S.setup.ada);
  $("stay").value = S.setup.stay; $("mylot-box").hidden = !choices;
  if (choices) { $("mylot").innerHTML = `<option value="">Choose your lot</option>` + choices.map(c => `<option value="${esc(c)}">Lot ${esc(c)}</option>`).join(""); $("mylot").value = S.setup.lot; }
}

/* ---------- lists ---------- */
const head = t => `<h2 class="sec">${t}</h2>`;
function lotCard(r, cls = "", label = "") {
  const l = r.lot, meta = [];
  if (isFull(l.id)) meta.push(FULL_TAG);
  if (l.type) meta.push(l.type);
  if (l.spaces) meta.push(spaces(l.spaces));
  if (l.who && codeOf(l)) meta.push(l.who);
  if (l.gated) meta.push("Gated");
  if (l.ev) meta.push("EV charging");
  if (l.adaUnclear && !S.setup.ada) meta.push(`<span class="warn">May be ADA only</span>`);
  else if (!l.ok || l.conflict || l.unknown || l.inferred || l.offMap) meta.push(`<span class="warn">Check sign</span>`);
  return `<a class="card ${cls}" href="#lot/${encodeURIComponent(l.id)}">${label && `<p class="label">${label}</p>`}<div class="row"><h3>${title(l)}</h3><span class="dist">${dist(r.dist)}</span></div>${statusHtml(l, r.st, at(), true)}${meta.length ? `<p class="sub">${meta.join(" · ")}</p>` : ""}</a>`;
}
function cityStatus(c) {
  const t = at(), k = c.pay ? "pay" : "free";
  return `<p class="st"><span class="pill ${k}"><i class="dot ${k}"></i>${c.pay ? "Paid" : "Free"}</span>${c.pay ? "until " + moment(c.close, t) : c.freeDay && c.during ? "today" : "until " + moment(c.next, t)}${c.cost ? `<span class="cost">About $${c.cost % 1 ? c.cost.toFixed(2) : c.cost}</span>` : ""}</p>`;
}
function citySub(o, c) {
  const line = isFull(o.id) ? [FULL_TAG, "Off campus"] : ["Off campus"]; if (o.spaces) line.push(spaces(o.spaces));
  if (S.setup.ada && o.city === "garage") line.push("Free all day with a placard");
  if (!c.during) line.push(`<span class="warn">Check sign for overnight rules</span>`);
  else if (c.pay && o.city === "meters") line.push(`<span class="warn">Check sign for time limit</span>`);
  return line.join(" · ");
}
const pickCard = (r, cls, label) => r.off ? offCard(r, cls, label) : lotCard(r, cls, label);
const offCard = (r, cls = "", label = "") => r.city ? `<a class="card ${cls}" href="#off/${encodeURIComponent(r.off.id)}">${label && `<p class="label">${label}</p>`}<div class="row"><h3>${esc(r.off.name)}</h3><span class="dist">${dist(r.dist)}</span></div>${cityStatus(r.city)}<p class="sub">${citySub(r.off, r.city)}</p></a>` : `<a class="card" href="#off/${encodeURIComponent(r.off.id)}"><div class="row"><h3>${esc(r.off.name)}</h3><span class="dist">${dist(r.dist)}</span></div><p class="st"><span class="pill">Off campus</span></p><p class="sub">${esc(r.off.cost || r.off.ev)}</p></a>`;
const byDist = items => items.map(x => ({ x, dist: onFoot(x.lat, x.lon) })).sort((a, b) => a.dist - b.dist);

const KIND = { rack: "Bike rack", escooter: "E-bike and scooter area", share: "Bikeshare station", moto: "Motorcycle area" };
function spotFacts(x) {
  if (x.k === "rack") return [x.loops && x.loops + " loops", x.cov && "Covered"];
  if (x.k === "share") { const l = live[x.sid]; return [l ? `${l.bikes} bikes and ${l.docks} open docks now` : x.docks + " docks"]; }
  if (x.k === "escooter") return [];
  return [x.spaces && spaces(x.spaces), x.lock === "Yes" && "Place to lock"];
}
const spotCard = r => `<a class="card" href="#spot/${r.key}"><div class="row"><h3>${esc(r.x.n)}</h3><span class="dist">${dist(r.dist)}</span></div><p class="st"><span class="pill gold">${KIND[r.x.k]}</span>${spotFacts(r.x).filter(Boolean).join(" · ")}</p></a>`;

const CATS = { ev: "EV chargers", dining: "Dining halls", library: "Libraries", landmark: "Landmarks", athletics: "Athletics", housing: "Residence halls", shuttle: "Shuttle stops", metro: "Metro", zipcar: "Zipcar" };
const FILTERS = {
  car: { all: ["All"], free: ["Free", "free"], pay: ["Pay", "pay"], no: ["Permit", "no"] },
  bike: { all: ["All"], rack: ["Racks"], cov: ["Covered"], escooter: ["Scooter"], share: ["Bikeshare"] }, moto: {} };

// Meters on foot from the chosen place. The routes are worked out once per place.
let walkFrom = null, walkTo = null;
function onFoot(lat, lon) {
  if (typeof WALK === "undefined") return distance(S.dest.lat, S.dest.lon, lat, lon); // path file missing, for example on a weak signal
  if (walkFrom !== S.dest) { walkFrom = S.dest; walkTo = WALK.from(S.dest.lat, S.dest.lon); }
  return walkTo(lat, lon);
}
// Lots the user found full are left out of the picks for two hours, counted from the time shown when they tapped.
const FULL_TAG = `<span class="warn">You marked this full</span>`;
const fullIds = () => { const now = at(); return Object.entries(store.get("full") || {}).filter(([, t]) => t <= now && now - t < 120 * MIN).map(([id]) => id); };
const isFull = id => fullIds().includes(id);
function setFull(id, on) {
  const keep = Object.fromEntries(Object.entries(store.get("full") || {}).filter(([k]) => k !== id && isFull(k)));
  store.set("full", on ? { ...keep, [id]: at() } : keep);
}
const fullButton = (id, usable) => isFull(id) ? `<p class="fine">You marked this full, so it is not suggested for two hours.</p><button type="button" class="park" data-notfull="${esc(id)}">It has space again</button>`
  : usable ? `<button type="button" class="park" data-full="${esc(id)}">It's full, show the next best</button>` : "";
const parkButton = id => store.get("parked")?.id === id ? `<p class="fine">Your car is saved here. The home screen shows it, with a place for a note.</p>` : `<button type="button" class="park" data-park="${esc(id)}">I parked here</button>`;
function compute() {
  const t = at();
  if (S.mode === "car") {
    const off = byDist(DATA.off).map(r => ({ off: r.x, dist: r.dist }));
    const skip = fullIds(), full = id => skip.includes(id);
    const find = stay => E.worthIt(E.addCity(E.nearest(S.dest.lat, S.dest.lon, t, user(), stay, onFoot, full), off, t, stay, full), t, stay, user());
    R = find(S.setup.stay);
    // Nothing lasts the whole stay: still name the closest spot usable now, and say when to leave.
    if (!R.free && !R.paid) R = { ...find(30), short: true };
    R.rows = R.rows.filter(r => !r.lot.noPick); // pay entry UMD does not list for visitors
    R.off = off;
  } else {
    const src = S.mode === "bike" ? DATA.bikes : DATA.moto.map(m => ({ k: "moto", ...m }));
    R = { rows: byDist(src.map((x, i) => ({ ...x, i }))).map(r => ({ ...r, key: S.mode + "/" + r.x.i })) };
  }
}
const matches = (r, f) => f === "all" || (S.mode === "car" ? state(r.st) === f : f === "cov" ? r.x.cov : r.x.k === f);
const evOk = r => !S.ev || r.lot.ev;
const shown = () => R.rows.filter(r => matches(r, S.filter) && (S.mode !== "car" || evOk(r)));

function drawControls() {
  const t = at(), car = S.mode === "car", f = FILTERS[S.mode];
  const kept = saved(), on = kept.includes(placeKey(S.dest));
  $("save").hidden = !S.dest.c; $("save").setAttribute("aria-pressed", on);
  $("saved").innerHTML = kept.map(k => [k, DATA.places.find(p => placeKey(p) === k)]).filter(x => x[1]).map(([k, p]) => `<button type="button" data-saved="${esc(k)}" aria-pressed="${p === S.dest}">${esc(p.n)}</button>`).join("");
  $("saved").hidden = !$("saved").innerHTML;
  $("dest").textContent = S.dest.n; $("locate").setAttribute("aria-pressed", !!S.dest.me);
  document.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === S.mode));
  document.querySelectorAll(".seg [data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === S.view));
  $("who").hidden = $("when").hidden = $("ev").parentNode.hidden = !car;
  if (!car) $("time").hidden = true;
  $("when").setAttribute("aria-expanded", !$("time").hidden);
  $("when-label").textContent = S.time === null ? "Now" : moment(t, ENGINE.nowInCollegePark()).replace(/^\w+, (?=\w+ \d)/, "");
  $("tiles").hidden = !Object.keys(f).length;
  $("tiles").innerHTML = Object.entries(f).map(([k, [name, dot]]) => `<button type="button" data-f="${k}" aria-pressed="${S.filter === k}"><b>${R.rows.filter(r => matches(r, k) && (!car || evOk(r))).length}</b>${dot ? `<i class="dot ${dot}"></i>` : ""}${name}</button>`).join("");
  $("ev").setAttribute("aria-pressed", S.ev);
  const today = Math.floor(ENGINE.nowInCollegePark() / DAY) * DAY, d0 = Math.floor(t / DAY) * DAY;
  $("days").innerHTML = Array.from({ length: 7 }, (_, i) => today + i * DAY).map(d => `<button type="button" data-day="${d}" aria-pressed="${d === d0}" aria-label="${dateText(d)}">${d === today ? "Today" : DAYS[new Date(d).getUTCDay()]}<b>${new Date(d).getUTCDate()}</b></button>`).join("");
  $("clock").value = Math.floor(minutes(t) / 15); $("clock").setAttribute("aria-valuetext", clock(minutes(t)));
  $("date").min = iso(today); $("date").max = LAST_DAY; $("date").value = iso(t);
  $("time-label").textContent = dateText(t) + ", " + clock(minutes(t));
  $("chips").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cat === S.cat));
  $("legend").innerHTML = (car ? [["free", "Free"], ["pay", "Pay"], ["", "Permit"]] : []).concat([["you", S.dest.me ? "You" : "Destination"]]).map(([c, n]) => `<span><i class="dot ${c}"></i>${n}</span>`).join("");
}

const BIKE_NOTE = `Lock bikes to racks only. Students, faculty and staff must register their bikes. <a href="#rules">Bike rules</a>`;
const MOTO_NOTE = `Motorcycles and mopeds must be registered with UMD. Once registered, you can also use a car space in your assigned lot.`;
function dayNotes(t) {
  const notes = [], { hol, open } = E.context(t); let day = "";
  for (const g of DATA.games.filter(g => g.date === iso(t))) {
    const sport = { football: "Football", mens_basketball: "Men's basketball", womens_basketball: "Women's basketball" }[g.type];
    const [h, m] = (g.time || "").split(":");
    notes.push(`<p class="note game"><strong>${sport} vs ${esc(g.opp)}${g.time ? ", " + clock(+h * 60 + +m) : ""}.</strong> ${g.type === "womens_basketball" ? "Lots near Xfinity Center may fill up." : "Some lots close for the game. The list below includes this."}</p>`);
  }
  if (hol && !hol.labor) day = (`<p class="note">It is a university holiday. Anyone can park in any lot, and meters are not enforced. ADA and game-day rules still apply.</p>`);
  else if (open) day = (`<p class="note">UMD is on break. Anyone can park in the numbered student lots.</p>`);
  return { games: notes.join(""), day };
}

function drawList() {
  const list = $("list");
  if (S.cat) {
    const rows = byDist(DATA.places.filter(p => p.c === S.cat));
    list.innerHTML = head(CATS[S.cat] + " near " + esc(S.dest.n)) + rows.slice(0, S.limit).map(r => `<button type="button" class="card" data-place="${DATA.places.indexOf(r.x)}"><span class="row"><h3>${esc(r.x.n)}</h3><span class="dist">${dist(r.dist)}</span></span><span class="sub">${esc(r.x.sub)}</span></button>`).join("") + more(rows.length);
    return;
  }
  const rows = shown();
  let html = "";
  if (S.mode === "car") {
    const t = at(), notes = dayNotes(t);
    html = carCard() + notes.games;
    if (S.filter === "all" && !S.ev) {
      const u = user(), mine = u.permit_lots?.length ? R.rows.filter(r => u.permit_lots.includes(r.lot.id)) : [];
      if (lotChoices() && !S.setup.lot) html += `<p class="note">Each UMD permit is for one lot. Choose yours above to see when you can use it.</p>`;
      if (mine.length) html += head("Your lot") + mine.slice(0, 2).map(r => lotCard(r, "mine", r === R.free ? "Closest free" : "")).join("")
        + mine.slice(0, 2).map(r => [r, r.st.next?.why !== "event" && gameText(r.lot, t)]).filter(x => x[1]).slice(0, 1).map(([r, text]) => `<p class="note game">Lot ${esc(r.lot.id)}: ${text}</p>`).join("");
      html += head(`Best ${S.dest.me ? "near you " : ""}for a ${S.setup.stay / 60}-hour stay`);
      const skipped = fullIds().map(id => esc(LOTS[id] ? fullName(LOTS[id]) : DATA.off.find(o => o.id === id)?.name));
      if (skipped.length) html += `<div class="note full"><p>Skipping ${skipped.join(", ")}. You marked ${skipped.length > 1 ? "them" : "it"} full.</p><button type="button" id="unfull" class="btn-soft">Undo</button></div>`;
      if (R.short) html += `<p class="note game">Nothing here lasts ${hours(S.setup.stay)}. These work for part of your stay.</p>`;
      html += mine.slice(0, 2).includes(R.free) ? "" // already shown under "Your lot"
        : R.free ? pickCard(R.free, "best", R.free.st?.why === "permit" ? "Closest with your permit" : "Closest free") : `<p class="note">No free parking for a stay this long.</p>`;
      if (R.backup && !mine.slice(0, 2).includes(R.backup)) html += pickCard(R.backup, "best", "Closest free with more spaces");
      html += R.paid ? pickCard(R.paid, "best pay", R.capped === R.paid ? "Closest paid, $20 a day at most" : "Closest paid") : R.free ? "" : `<p class="note">No paid parking is open either. Try another time.</p>`;
      if (R.capped && R.capped !== R.paid) html += lotCard(R.capped, "best pay", "Closest with a $20 daily limit");
      const all = rows.concat(R.off).filter(r => ![R.free, R.backup, R.paid, R.capped].includes(r) && !mine.slice(0, 2).includes(r)).sort((a, b) => a.dist - b.dist);
      html += notes.day + head("More parking nearby") + all.slice(0, S.limit).map(r => r.off ? offCard(r) : lotCard(r)).join("") + more(all.length);
    } else html += notes.day + rows.slice(0, S.limit).map(r => lotCard(r)).join("") + more(rows.length);
    if (!rows.length) html += `<p class="note">No lots match. Choose All, or try another time.</p>`;
  } else {
    html = `<p class="note">${S.mode === "bike" ? BIKE_NOTE : MOTO_NOTE}</p>` + rows.slice(0, S.limit).map(spotCard).join("") + more(rows.length);
  }
  list.innerHTML = html + `<p class="fine">Not affiliated with UMD. <a href="#about">About and credits</a>. <a href="#report">Report a problem</a>. <a href="#feedback">Send feedback</a></p><p class="fine">Walks follow mapped footpaths and are estimates. Entrances may add a minute or two. Space counts are totals, not open spaces right now. Data checked ${dateText(Date.parse(DATA.built))}.</p>`;
}
const more = n => n > S.limit ? `<button type="button" class="more" id="more">Show more (${n - S.limit} left)</button>` : "";

/* ---------- the parked car: kept on this device, always judged by the real time ---------- */
function carCard() {
  const car = store.get("parked"), l = LOTS[car?.id], o = DATA.off.find(o => o.id === car?.id); if (!(l || o) || !Number.isFinite(car.t)) return "";
  const t = ENGINE.nowInCollegePark(), stayEnds = car.t + car.stay * MIN; // NaN for a car saved before stays were kept
  if (o) {
    const c = o.city && E.city(o, t, 60), placard = o.city === "garage" && S.setup.ada;
    const line = !c ? "Check the sign for the rules here." : placard ? "Free all day with a placard, but not overnight." : (c.pay ? `You need to pay until ${moment(c.close, t)}.` : `Payment starts ${moment(c.next, t)}.`) + (o.city === "meters" ? " Check the sign for the time limit." : " Check the sign for overnight rules.");
    return carHtml(car, o.name, "#off/", `<p>${line}</p>`, !c || placard ? [] : c.pay ? [["Your parking time ends", stayEnds]] : [["Parking payment starts", c.next]]);
  }
  const st = E.canPark(l, t, user()), leave = E.canPark(l, car.t, user()).leaveBy; // limits count from when they parked
  const line = !st.allowed ? `<p class="late">Your car may need to move. ${esc(st.reason)}</p>`
    : leave !== null && leave <= t ? `<p class="late">Your time ended ${moment(leave, t)}. Check the sign.</p>`
    : `<p>${leave === null ? "You can stay for at least a week." : "Leave by " + moment(leave, t) + (E.canPark(l, leave, user()).why === "event" ? ", when the lot closes for a game." : ".")}${st.pay ? " You need to pay now." : st.next?.pay ? " Payment starts " + moment(st.until, t) + "." : ""}</p>`;
  return carHtml(car, fullName(l), "#lot/", line, !st.allowed ? [] : [["Move your car", leave], st.pay ? ["Your parking time ends", stayEnds] : ["Parking payment starts", st.next?.pay ? st.until : null]]);
}
// dates: [what, when] pairs. The next one can go in the phone's own calendar, which does the reminding.
function carHtml(car, name, page, line, dates) {
  const t = ENGINE.nowInCollegePark(), next = dates.filter(d => d[1] > t).sort((a, b) => a[1] - b[1])[0];
  return `<div class="car"><strong>Your car: ${esc(name)}</strong>${line}<input id="carnote" maxlength="80" autocomplete="off" aria-label="Note about where your car is" placeholder="Add a note, like Level 3" value="${esc(car.note)}">
  <div class="row"><a href="${page}${encodeURIComponent(car.id)}">Find my car</a><button type="button" id="left">Remove</button></div>${next ? `<a class="cal" download="parking.ics" href="data:text/calendar;charset=utf-8,${encodeURIComponent(calendar(next[0], name, next[1], t))}">Add to calendar: ${next[0].toLowerCase()}, ${moment(next[1], t)}</a>` : ""}</div>`;
}
function calendar(what, name, when, now) {
  const utc = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, ""), text = s => s.replace(/[\\,;]/g, "\\$&"), start = ENGINE.realTime(when);
  const early = Math.min(30, Math.floor((when - now) / MIN / 2)); // remind 30 minutes before, or halfway if it is sooner
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TerpPark//EN", "BEGIN:VEVENT", `UID:${start}@terppark`, "DTSTAMP:" + utc(Date.now()), "DTSTART:" + utc(start), "DTEND:" + utc(start + 15 * MIN),
    "SUMMARY:" + text(what + ": " + name), "DESCRIPTION:Check the posted sign.", "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + text(what), `TRIGGER:-PT${early}M`, "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}

/* ---------- map ---------- */
function initMap() {
  if (!window.L) { $("map").innerHTML = `<p style="padding:80px 24px">The map could not load. Check your connection; the list still works.</p>`; return; }
  map = L.map("map", { zoomControl: false, attributionControl: true }).setView([S.dest.lat, S.dest.lon], wide.matches ? 17 : 16);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  if (wide.matches) L.control.zoom({ position: "bottomright" }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on("zoomend moveend", drawMap);
  map.on("contextmenu", e => setDest({ n: "Dropped pin", lat: e.latlng.lat, lon: e.latlng.lng }));
  new ResizeObserver(() => map.invalidateSize()).observe($("map"));
}
// Nearest lots get a full label; any that would overlap one already placed shrink to a dot.
function drawMap() {
  if (!map || !$("map").offsetWidth) return;
  const sel = decodeURIComponent(location.hash.slice(1)), box = map.getBounds().pad(.1), used = [], pins = [];
  const list = S.cat ? byDist(DATA.places.filter(p => p.c === S.cat)).map(r => ({ x: r.x, place: DATA.places.indexOf(r.x) }))
    : S.mode === "car" && S.filter === "all" && !S.ev ? shown().concat(R.off) : shown();
  const c = map.latLngToContainerPoint([S.dest.lat, S.dest.lon]);
  used.push([c.x - 70, c.y - 50, c.x + 70, c.y + 8]);
  const items = list.map(r => {
    if (r.lot) { const l = r.lot, code = codeOf(l); return { ll: [l.lat, l.lon], href: "lot/" + l.id, name: fullName(l) + ", " + statusWords(l, r.st, at()).pill, cls: state(r.st) + (code ? isOpen(l) ? " open" : "" : " white"), text: `<i></i>${esc(code || "P $")}${code && l.spaces ? ` <em>${l.spaces}</em>` : ""}`, long: code?.length > 6, w: 40 + String(code || "P $").length * 9 + (code && l.spaces ? 26 : 0) }; }
    if (r.off) return { ll: [r.off.lat, r.off.lon], href: "off/" + r.off.id, name: r.off.name, cls: "white", text: "<i></i>Off campus", w: 104 };
    if (r.place !== undefined) return { ll: [r.x.lat, r.x.lon], place: r.place, name: r.x.n, cls: "gold", text: "<i hidden></i>" + esc(r.x.n), w: 24 + r.x.n.length * 7.5 };
    const label = { rack: "Rack " + (r.x.loops || ""), escooter: "Scooter", share: "Bikeshare", moto: "Moto " + (r.x.spaces || "") }[r.x.k];
    return { ll: [r.x.lat, r.x.lon], href: "spot/" + r.key, name: r.x.n, cls: "gold", text: "<i hidden></i>" + label, w: 26 + label.length * 8 };
  }).filter(m => box.contains(m.ll));
  items.sort((a, b) => (b.href === sel) - (a.href === sel));
  for (const m of items) {
    const p = map.latLngToContainerPoint(m.ll), b = [p.x - m.w / 2, p.y - 15, p.x + m.w / 2, p.y + 15], on = m.href === sel;
    const big = on || (map.getZoom() > 14 && !(m.long) && !used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]));
    if (big) used.push(b);
    pins.push({ ...m, html: `<span class="${big ? "pin" : "pt"} ${m.cls}${on ? " sel" : ""}">${big ? m.text : "<i></i>"}</span>`, z: on ? 900 : big ? 300 : 0 });
  }
  const key = JSON.stringify([pins, S.dest.lat, S.dest.lon, S.dest.n]);
  if (key === lastPins) return; // redrawing would drop keyboard focus and cancel a tap in progress
  lastPins = key; layer.clearLayers();
  const poly = sel.startsWith("lot/") && DATA.outlines[sel.slice(4)];
  if (poly) L.polygon(poly, { color: "#1A73E8", weight: 2, fillOpacity: .12, interactive: false }).addTo(layer);
  for (const m of pins) L.marker(m.ll, { title: m.name, alt: m.name, zIndexOffset: m.z, icon: L.divIcon({ className: "mk", html: m.html, iconSize: [0, 0] }) })
    .on("click", () => m.href ? location.hash = m.href.split("/").map(encodeURIComponent).join("/") : setDest(DATA.places[m.place])).addTo(layer);
  L.marker([S.dest.lat, S.dest.lon], { interactive: false, keyboard: false, zIndexOffset: 800, icon: L.divIcon({ className: "mk", html: `<span class="me">${esc(S.dest.me ? "You" : S.dest.n)}</span>`, iconSize: [0, 0] }) }).addTo(layer);
}

/* ---------- details ---------- */
const go = (lat, lon, mode = "driving") => `<div class="go"><a href="https://maps.apple.com/?daddr=${lat},${lon}${mode === "driving" ? "&dirflg=d" : ""}" target="_blank" rel="noopener">Apple Maps</a><a href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=${mode}" target="_blank" rel="noopener">Google Maps</a></div>`;
const facts = f => `<dl class="facts">${f.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
// What 2, 4 and 8 hours cost from the time shown. Only while this person would have to pay.
function costs(st, price, t) {
  const list = [2, 4, 8].map(h => [hours(h * 60), st.leaveBy !== null && t + h * 60 * MIN > st.leaveBy ? "Too long" : price(h * 60)]);
  return st.allowed && list.some(([, n]) => n > 0) ? facts(list.map(([h, n]) => [h, n === "Too long" ? n : n ? "About $" + n : "Free"])) + `<p class="fine after">If you park ${S.time === null ? "now" : "at " + clock(minutes(t))}.</p>` : "";
}
const from = d => `<p class="sub">${dist(d)} from ${esc(S.dest.n)}</p>`;
const linkify = s => esc(s).replace(/https:\/\/[^\s;&]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u.replace("https://", "")}</a>`);

const PLAIN = {
  "Unrestricted after 4PM": "You need this lot's permit from 7 AM to 4 PM on weekdays. Anyone can park the rest of the time.",
  "Restricted after 4PM": "You need this lot's permit from 7 AM to 4 PM on weekdays. The rest of the time, any faculty or staff permit works.",
  "Modified restricted": "You need this lot's permit from 7 AM to 4 PM on weekdays. Any faculty or staff permit works from 4 PM to 8 PM and on weekends. Anyone can park from 8 PM to 7 AM, Monday to Friday.",
  "24-Hour restricted": "You need this lot's permit at all times.",
  "Special restrictions": "Each lot has its own rule." };
function whoText(l, w) {
  if (l.unknown) return "No rule published";
  if (w.a.some(a => a.startsWith("anyone"))) return "Anyone";
  const has = a => w.a.includes(a), parts = [];
  if (has("lot_permit")) parts.push("Lot " + l.id + " permit");
  if (has("faculty_staff")) parts.push("any faculty or staff permit");
  if (has("any_registration")) parts.push("any UMD permit");
  if (has("overflow_faculty_staff")) parts.push("faculty and staff permits (overflow)");
  if (has("overflow_student")) parts.push("student permits (overflow)");
  if (has("pay")) parts.push(parts.length ? "anyone who pays" : "Anyone who pays");
  const s = parts.length > 1 ? parts.slice(0, -1).join(", ") + " or " + parts.at(-1) : parts[0];
  return (w.req.includes("ada_placard") ? "ADA placard required, plus " : "") + s[0].toUpperCase() + s.slice(1);
}
const dayText = d => { const k = d.join(); return { "Mon,Tue,Wed,Thu,Fri": "Mon–Fri", "Sat,Sun": "Sat and Sun", "Mon,Tue,Wed,Thu,Fri,Sat,Sun": "Every day" }[k] || (d.length > 2 && DAYS.indexOf(d.at(-1)) - DAYS.indexOf(d[0]) === d.length - 1 ? d[0] + "–" + d.at(-1) : d.join(", ")); };
// Join neighbouring windows that say the same thing, including across midnight (4 PM to 7 AM).
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function hourRows(l) {
  const groups = {};
  for (const w of [...l.windows].sort((a, b) => a.s - b.s)) {
    const g = groups[w.d.join()] ||= [], last = g.at(-1), text = whoText(l, w);
    if (last && last.e === w.s && last.text === text) { last.e = w.e; last.ws.push(w); } else g.push({ d: w.d, s: w.s, e: w.e, text, ws: [w] });
  }
  return Object.values(groups).flatMap(g => {
    const a = g[0], z = g.at(-1);
    if (g.length > 1 && a.s === 0 && z.e === 1440 && a.text === z.text) { g.shift(); z.e = a.e; z.ws.push(...a.ws); }
    return g;
  }).sort((a, b) => WEEK.indexOf(a.d[0]) - WEEK.indexOf(b.d[0]));
}

function dayBar(l, t) {
  const blocks = E.dayBlocks(l, t, user()), words = { free: "Free", pay: "Pay", no: "Permit" }, c = b => state(b[2]);
  const word = b => b[2].why === "event" ? "Game" : words[c(b)];
  return `<div class="daybar" role="img" aria-label="${dateText(t)}: ${blocks.map(b => word(b) + " " + clock(b[0]) + " to " + clock(b[1])).join(", ")}"><div>${blocks.map(b => `<b class="${c(b)}" style="flex:${b[1] - b[0]} 0 0">${b[1] - b[0] >= 150 ? word(b) : ""}</b>`).join("")}</div><i style="left:${minutes(t) / 14.4}%"></i><p><span>12 AM</span><span>6 AM</span><span>Noon</span><span>6 PM</span><span>12 AM</span></p></div>`;
}
function cite(s) {
  if (s.startsWith("http")) return s;
  if (s.startsWith("No official")) return "UMD does not publish a rule for this lot";
  const sec = s.match(/Sec\.(\d+)/), out = [];
  if (s.includes("Campus Parking Map")) out.push("UMD Campus Parking Map, 2026");
  if (s.includes("Regulations")) out.push("UMD Parking Regulations, 2026–27" + (sec ? ", section " + sec[1] : ""));
  if (s.includes("Overnight")) out.push("UMD Overnight Parking Map");
  if (s.includes("GIS")) out.push("UMD campus map data");
  return out.join("\n") || s;
}
function payText(l, price) {
  if (price.includes("$20 daily max;")) return "$4 an hour, $20 a day at most, 7 AM to midnight every day. Pay at the pay station or with ParkMobile. 15 minutes or less is free, but still enter your space number.";
  if (l.kind === "meter") return `$4 an hour, 7 AM to midnight every day, with no daily limit. You can stay up to ${l.maxStay < 60 ? l.maxStay + " minutes" : hours(l.maxStay)}. Pay by card at the meter.`;
  if (l.special) return "$4 an hour. Pay with ParkMobile, using the zone number on the sign. UMD does not say if the $20 daily limit applies here.";
  return "$4 an hour with ParkMobile. The zone number is on the sign.";
}
const gameText = (l, t) => { const g = E.nextGame(l, t, user()); return g && `Closes ${moment(g.s, t)} for a game: ${esc(g.name)}.`; };
// "When can I park here?": the next 7 days for the user's permit, with days that read the same joined together.
const dayName = d => Math.floor(d / DAY) === Math.floor(ENGINE.nowInCollegePark() / DAY) ? "Today" : DAYS[new Date(d).getUTCDay()];
function weekRows(l, t) {
  const from = b => b[0] === 0 && b[1] === 1440 ? "all day" : b[0] === 0 ? "until " + clock(b[1]) : b[1] === 1440 ? "from " + clock(b[0]) : clock(b[0]) + " to " + clock(b[1]);
  const first = t - t % DAY, rows = [];
  for (let i = 0; i < 7; i++) {
    const d = first + i * DAY; if (iso(d) > LAST_DAY) break; // no official calendar after that
    const blocks = E.dayBlocks(l, d, user()), parts = blocks.filter(b => b[2].allowed).map(b => `<i class="dot ${state(b[2])}"></i>${b[2].pay ? "Paid" : "Free"} ${from(b)}`);
    const html = (parts.join("<br>") || `<i class="dot no"></i>` + ({ ada: "ADA placard only", closed: "Closed", event: "Closed for a game" }[blocks[0][2].why] || (S.setup.permit ? "Not with your permit" : "Permit only"))) + (parts.length && blocks.some(b => b[2].why === "event") ? "<small>Closes for a game</small>" : ""), last = rows.at(-1);
    if (last && last.html === html) last.to = d; else rows.push({ d, to: d, html });
  }
  return rows.map(r => ({ day: r.d === r.to ? dayName(r.d) : r.to - r.d === 6 * DAY ? "Every day" : dayName(r.d) + (r.to - r.d === DAY ? " and " : " to ") + dayName(r.to), html: r.html }));
}
function whenHtml(l, st, t) {
  const opens = !st.allowed && st.until !== null && st.next.allowed && st.until < t + 7 * DAY && iso(st.until) <= LAST_DAY;
  return `<h2>When can I park here?</h2><div class="box hours when">${opens ? `<p class="opens"><span>${st.next.pay ? "Next open to you, paid" : "Next free for you"}<b>${st.until - st.until % DAY === t - t % DAY ? dayName(t) + ", " : ""}${moment(st.until, t)}</b></span><button type="button" data-at="${st.until}">Plan for then</button></p>` : ""}${weekRows(l, t).map(r => `<div><span>${r.day}</span><p>${r.html}</p></div>`).join("")}</div>`;
}
function lotSheet(l) {
  const t = at(), st = E.canPark(l, t, user()), d = Math.min(...l.pts.map(p => onFoot(p[0], p[1])));
  if (l.noPick) return `<h1>${title(l)}</h1>${from(d)}<div class="box"><p class="warn">UMD's visitor page does not list this garage for visitor parking. Do not park here as a visitor unless a sign says you can.</p><p>With a Lot 6 permit, see <a href="#lot/6">Lot 6</a>.</p></div>${go(l.lat, l.lon)}`;
  const code = codeOf(l), open = isOpen(l), cur = l.windows.find(w => w.d.includes(DAYS[new Date(t).getUTCDay()]) && w.s <= minutes(t) && minutes(t) < w.e);
  const override = ["event", "closed", "holiday", "break"].includes(st.why);
  const price = st.price || l.windows.find(w => w.price)?.price;
  const commuter = l.windows.some(w => w.cb || w.a.includes("anyone_except_commuter"));
  const warnings = [...new Set(st.warnings)], notes = l.kind === "garage_visitor" || l.offMap ? l.notes : [];
  if (l.inferred) warnings.unshift("UMD does not say who can park here outside those permit hours. We treat it as open, so check the sign.");
  if (l.conflict) warnings.unshift("UMD's sources disagree about this lot, so we show the stricter rule.");
  const unclear = l.adaUnclear && !S.setup.ada && `<p class="warn">This lot may be for ADA placards only. UMD's sources are not clear, so read the sign before you park.</p>`;
  const game = st.next?.why !== "event" && gameText(l, t);
  const strip = l.special ? "Special restrictions" : l.restriction;
  const next = st.until !== null && st.next.why === "event" ? `<p>${esc(st.next.reason)}</p>` : "";
  return `<h1>${title(l)}</h1>${from(d) + (S.time === null ? "" : `<p class="sub">Showing ${dateText(t)}, ${clock(minutes(t))}</p>`)}
  <div class="box">${statusHtml(l, st, t)}${unclear || `<p>${esc(st.reason)}</p>`}${next}${game ? `<p class="warn">${game}</p>` : ""}${dayBar(l, t)}</div>
  ${code && PLAIN[strip] ? `<div class="box sign"><div><b class="${open ? "" : "red"}${l.id.length > 5 ? " long" : ""}">${esc(l.id)}</b><small>${esc(strip)}</small></div><p>${l.special ? esc(l.special) : PLAIN[strip]}</p></div>` : ""}
  ${facts([["Spaces", l.spaces ? l.spaces.toLocaleString("en-US") : "Not published"], ["Lot type", esc(l.who && code ? l.who : l.type || "Visitor pay").replace("/", "/<wbr>")], ["Walk", "~" + walk(d) + " min"]])}
  ${go(l.lat, l.lon)}
  ${parkButton(l.id)}${fullButton(l.id, true)}
  ${price ? `<h2>Paying</h2>${costs(st, m => E.cost(l, t, m, user()), t)}<div class="box"><p>${payText(l, price)}</p>${l.zone ? `<p>ParkMobile zone ${l.zone}. Check that it matches the sign.</p>` : ""}</div>` : ""}
  ${whenHtml(l, st, t)}
  <h2>Who can park here</h2>${override ? `<p class="note game">${{ event: "A game", closed: "A closure", holiday: "A university holiday", break: "The break" }[st.why]} replaces these hours at the time you picked.</p>` : ""}
  <div class="box hours">${hourRows(l).map(r => { const on = !override && r.ws.includes(cur); return `<div class="${on ? "on " + state(st) : ""}"><span>${dayText(r.d)}<br>${r.s % 1440 === r.e % 1440 ? "All day" : (clock(r.s) + " – " + clock(r.e)).replace(/ (?=[AP]M)/g, "&nbsp;")}</span><p>${esc(r.text)}${on ? "<small>At this time</small>" : ""}</p></div>`; }).join("")}</div>
  ${commuter ? `<p class="fine">Commuter permits do not work from 3 to 5 AM, Monday to Friday.</p>` : ""}
  ${warnings.length || notes.length ? `<h2>Good to know</h2><div class="box"><ul>${warnings.concat(notes).map(w => `<li>${linkify(w)}</li>`).join("")}</ul></div>` : ""}
  ${l.ev ? `<div class="box">${l.ev} Level 2 EV charging spaces ${l.garage ? "in this garage" : "here"}. They are for EVs only, and you still need a permit or must pay.</div>` : ""}
  <details class="box"><summary>Official sources</summary>${[...new Set([st.src, ...l.windows.map(w => w.src)].filter(x => x != null).flatMap(x => cite(typeof x === "number" ? DATA.sources[x] : x).split(/\n| ; /)))].map(x => `<p>${linkify(x)}</p>`).join("")}</details>${reportLink("lot/" + l.id)}`;
}
function offSheet(o) {
  const row = (k, v) => v ? `<div><span>${k}</span><p>${esc(v)}</p></div>` : "";
  return `<h1>${esc(o.name)}</h1>${from(onFoot(o.lat, o.lon))}
  <div class="box"><p>Off campus. UMD permits do not work here.</p></div>
  ${go(o.lat, o.lon)}
  ${parkButton(o.id)}${fullButton(o.id, o.city)}
  ${o.city === "garage" && !S.setup.ada ? costs({ allowed: true, leaveBy: null }, m => E.city(o, at(), m).cost, at()) : ""}
  <div class="box hours">${row("Cost", o.cost)}${row("Hours", o.when)}${row("Time limit", o.limit)}${row("Who", o.who)}${row("Pay with", o.pay)}${row("Spaces", o.spaces?.toLocaleString("en-US"))}${row("ADA", o.ada)}${row("EV charging", o.ev)}${row("Address", o.address)}${row("Note", o.note)}</div>
  ${o.url ? `<p class="fine">Source: <a href="${esc(o.url.split(" ")[0])}" target="_blank" rel="noopener">${esc(new URL(o.url.split(" ")[0]).hostname.replace("www.", ""))}</a></p>` : ""}${reportLink("off/" + o.id)}`;
}
function spotSheet(x) {
  const bike = x.k !== "moto";
  return `<h1>${esc(x.n)}</h1>${from(onFoot(x.lat, x.lon))}
  <div class="box"><p class="st"><span class="pill gold">${KIND[x.k]}</span>${spotFacts(x).filter(Boolean).join(" · ")}</p>${x.id ? `<p>UMD rack number ${esc(x.id)}</p>` : ""}${x.note ? `<p>${esc(x.note)}</p>` : ""}</div>
  ${go(x.lat, x.lon, bike ? "bicycling" : "driving")}<h2>Rules</h2><div class="box"><p>${x.k === "share" ? "Return classic bikes to a station. You can lock an e-bike at a station for free, or at any bike rack in the service area for a fee." : x.k === "escooter" ? "You can park e-scooters and e-bikes here, at a bike rack or in covered bike parking. If you own yours, register it with UMD." : bike ? BIKE_NOTE : MOTO_NOTE}</p></div>`;
}
function rulesSheet() {
  const now = iso(at()), zones = {}; DATA.lots.forEach(l => { if (l.zone) (zones[l.zone] ||= new Set()).add(l.name); });
  const when = d => dateText(Date.parse(d));
  const table = (h, rows, foot) => `<h2>${h}</h2><div class="box hours">${rows.map(([k, v]) => `<div><span>${k}</span><p>${v}</p></div>`).join("")}</div>${foot ? `<p class="fine">${foot}</p>` : ""}`;
  return `<h1>Parking rules</h1>
  <div class="box"><p>TerpPark is not run by UMD. Rules change and temporary signs go up, so always follow the posted sign.</p>
  <p>Last checked ${when(DATA.built)}. See the <a href="https://transportation.umd.edu/parking" target="_blank" rel="noopener">official UMD parking page</a>.</p></div>
  ${table("Visitors", [["Cost", "$4 an hour, 7 AM to midnight, every day"], ["Pay stations", "$20 a day at most. 15 minutes or less is free, but still enter your space number."], ["Meters", "No daily limit. Each meter has its own time limit."]])}
  ${table("Permits", [["Commuters", "Choose Lot 6, 9 or 11. With 30 credits, you can also choose Lot 1, 3 or SDG."], ["Residents", "Your lot depends on where you live."], ["Faculty and staff", "Your department assigns your lot."], ["If your lot is full", "Students can use Lot 4. Overflow lots for faculty and staff show up in the list."]], "A permit is for one lot, not for every lot of that type.")}
  <h2>Lot types</h2><div class="box types">${Object.entries(PLAIN).map(([k, text]) => `<p><b><i class="sw" style="background:${DATA.colours[k]}"></i>${esc(k)}</b><br>${text}</p>`).join("")}</div>
  <p class="fine">Colors match the UMD parking map. In this app, black labels are lots open to everyone after 4 PM. Red labels stay restricted.</p>
  ${table("Lots with their own rule", DATA.lots.filter(l => l.special).map(l => ["Lot " + esc(l.id), esc(l.special)]))}
  ${table("ParkMobile zones", Object.entries(zones).map(([z, n]) => [z, esc([...n].join(", "))]))}
  ${table("University holidays", Object.entries(DATA.holidays).filter(([d, h]) => d >= now && !h.labor).map(([d, h]) => [when(d), esc(h.name)]), "Anyone can park in any lot, and meters are not enforced. ADA and game-day rules still apply. During breaks, anyone can also use Lots 1, 2, 3, 4, 6, 9, 11, 15, 16, 18 and 19.")}
  ${table("Next home games", DATA.games.filter(g => g.date >= now).slice(0, 8).map(g => [when(g.date), `${{ football: "Football", mens_basketball: "Men's basketball", womens_basketball: "Women's basketball" }[g.type]} vs ${esc(g.opp)}`]), "Some lots near Xfinity Center and SECU Stadium close for games. Schedule checked " + when(DATA.gamesChecked) + ".")}
  ${table("Bikes and motorcycles", [["Bikes", "Lock to racks only. Students, faculty and staff must register them. It is free for regular bikes. Do not leave a bike or scooter at the racks during the winter or summer session unless you are on campus and using it."], ["E-bikes and e-scooters", "Must be registered. Use scooter areas, bike racks or covered bike parking. Do not take them into campus buildings or charge them there. Students living on campus cannot bring their own."], ["Motorcycles and mopeds", "Must be registered with UMD."]])}
  <div class="go about"><a href="#about">About, sources and credits</a></div>${reportLink("rules")}`;
}

const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
// Steps from Apple's iPhone User Guide and Google Chrome Help, read on 2026-12-29.
function installSheet() {
  const steps = (h, src, ...li) => `<h2>${h}</h2><div class="box steps"><ol>${li.map(x => `<li>${x}</li>`).join("")}</ol></div><p class="fine">Source: ${link(...src)}</p>`;
  const iphone = steps("iPhone, in Safari", ["https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios", "Apple"],
      "Open terppark.com in Safari.", "Tap Share. If you do not see it, tap the menu button in the address bar first.", "Scroll down and tap Add to Home Screen.", "Turn on Open as Web App, then tap Add.") +
    steps("iPhone, in Chrome", ["https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DiOS", "Google"],
      "Open terppark.com in Chrome.", "Tap Share, to the right of the address bar.", "Tap Add to Home Screen, then Add.");
  const android = steps("Android, in Chrome", ["https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid", "Google"],
      "Open terppark.com in Chrome.", "Tap More, to the right of the address bar.", "Tap Install and create shortcut, then Install.", "Follow the steps on the screen.");
  return `<h1>Add to Home Screen</h1><div class="box"><p>Open TerpPark from your Home Screen, like any other app.</p><p>If you opened it from a link inside another app, open terppark.com in your browser first.</p></div>
  ${/Android/.test(navigator.userAgent) ? android + iphone : iphone + android}`;
}
function disclaimerSheet() {
  return `<h1>Disclaimer</h1><div class="box"><p>This platform is an independent, student-developed initiative and is not affiliated with or endorsed by the University of Maryland or its Department of Transportation Services (DOTS).</p>
  <p>While we strive to provide accurate and up-to-date parking information, regulations and restrictions may change without notice. Users are responsible for verifying parking eligibility and complying with official parking regulations.</p>
  <p>The platform and its developers assume no responsibility for parking citations, fines, towing, losses, or damages resulting from reliance on the information provided.</p></div>`;
}
function aboutSheet() {
  const box = (h, ...ps) => `<h2>${h}</h2><div class="box">${ps.filter(Boolean).map(p => `<p>${p}</p>`).join("")}</div>`;
  const operators = {}; // some operators list several lots on one page
  DATA.off.filter(o => !/collegeparkmd\.gov|wmata\.com/.test(o.url)).forEach(o => (operators[o.url.split(" ")[0]] ||= []).push(o.name));
  const sources = (h, list) => `<h2>${h}</h2><div class="box"><ul>${list.map(([url, name]) => `<li>${link(esc(url), esc(name))}</li>`).join("")}</ul></div>`;
  return `<h1>About and credits</h1>
  ${box("Not an official app", "This is an independent, free guide. It is not run, approved or sponsored by the University of Maryland or by any other organization named here.")}
  ${box("Check the sign first", "Parking rules, prices and closures change, and this app may be wrong or out of date. It comes as is, with no guarantee. The posted sign and the parking operator always decide.", "This is an unofficial guide made by a UMD student. You are responsible for where you park. We are not responsible for parking tickets, towing or any legal issues.")}
  ${sources("UMD transportation", [
    ["https://transportation.umd.edu/parking", "Parking home page"], ["https://transportation.umd.edu/parking/maps/umd-campus-parking-map", "Campus parking map 2026"], ["https://transportation.umd.edu/sites/default/files/2026-08/map_overnight.pdf", "Overnight parking map"], ["https://transportation.umd.edu/sites/default/files/2026-10/parking_regulations.pdf", "Parking regulations 2026-27"],
    ["https://transportation.umd.edu/parking/visitors", "Visitor parking"], ["https://transportation.umd.edu/parking/students", "Student parking"], ["https://transportation.umd.edu/parking/faculty-staff", "Faculty and staff parking"], ["https://transportation.umd.edu/parking/accessible-parking", "Accessible parking"],
    ["https://transportation.umd.edu/parking/athletics-parking/basketball", "Basketball parking"], ["https://transportation.umd.edu/parking/athletics-parking/football", "Football parking"], ["https://transportation.umd.edu/parking/maps/parkmobile-number-locator-map", "ParkMobile zone map"],
    ["https://transportation.umd.edu/parking/motorized-cycle", "Motorcycles and mopeds"], ["https://transportation.umd.edu/micromobility-regulations", "Bike and scooter rules"], ["https://transportation.umd.edu/winter-parking-and-shuttle-update", "Winter parking update"], ["https://transportation.umd.edu/purpleline-testing", "Purple Line testing notice"]])}
  ${sources("Other UMD pages", [["https://maps.umd.edu/map/", "Campus map and its public data: buildings, lots, racks, chargers, shuttle and Metro stops, Zipcar"],
    ["https://uhr.umd.edu/employee-resources/holiday-calendar", "University holidays"], ["https://academiccatalog.umd.edu/about-university/academic-calendar/semester-calendar/", "Academic calendar"], ["https://admin.umd.edu/initiatives-and-projects/purple-line/campus-construction-notices", "Campus construction notices"], ["https://umterps.com/calendar", "Maryland Athletics game calendar"]])}
  ${sources("Off campus", [["https://www.collegeparkmd.gov/190/Parking", "City of College Park parking"], ["https://www.collegeparkmd.gov/AgendaCenter", "City of College Park council documents (meters and rates)"], ["https://www.wmata.com/ride/guides/parking.html", "WMATA station parking"],
    ...Object.entries(operators).map(([url, names]) => [url, names.join(", ")]),
    ["https://capitalbikeshare.com/data-license-agreement", "Bikeshare public data feed, used under its data license"]])}
  <p class="fine">Last checked ${dateText(Date.parse(DATA.built))}. We put the rules in our own words. The original documents, maps and data belong to the organizations that published them.</p>
  ${box("Map and software",
    `Map data, walking paths and pictures: © ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors")}, available under the Open Database License`,
    `Map software: ${link("https://github.com/Leaflet/Leaflet/blob/main/LICENSE", "Leaflet")}, © 2010-2026 Volodymyr Agafonkin, © 2010-2011 CloudMade, BSD 2-Clause License`)}
  ${box("Names and trademarks", "University, company and product names belong to their owners. They appear here only to say which place or service we mean.")}
  ${box("Privacy", "There is no account. Your permit, saved car, notes, saved places and location stay on this device. If you share a link, it includes the place and time you chose, never your location.", REPORT_URL && "If you report a problem, the page name and what you enter go to a private Google Sheet. Feedback goes there too. Your name, permit and location are not included. Google receives your IP address, as with any website, but it is not in the sheet.", "The map comes from OpenStreetMap, the map software from unpkg, and bike counts from the bikeshare feed. Map pictures load for the area you are viewing. Those services and the site's host receive normal web requests, which include your IP address.")}${reportLink("about")}<a class="report" href="#feedback">Send feedback</a>`;
}

/* ---------- problem reports and feedback ---------- */
const KINDS = ["Wrong rule", "Wrong price", "Wrong location", "Lot is closed", "App is not working", "Something else"]; // the sheet script accepts only these
const reportName = ([kind, ...id]) => (kind === "lot" && LOTS[id.join("/")] && fullName(LOTS[id.join("/")])) || (kind === "off" && DATA.off.find(o => o.id === id.join("/"))?.name) || { rules: "Parking rules", about: "About page" }[kind] || "The app";
function reportSheet(name) {
  return `<h1>Report a problem</h1><p class="sub">About: ${esc(name)}</p>
  ${REPORT_URL ? "" : `<p class="note game">Reports open soon. This form cannot send anything yet.</p>`}
  <form id="report" data-page="${esc(name)}" novalidate><fieldset><legend>What is wrong?</legend><div>${KINDS.map(k => `<label><input type="radio" name="kind" value="${k}">${k}</label>`).join("")}</div></fieldset>
  <label class="ask" for="details">Details <small>optional</small></label><textarea id="details" name="details" maxlength="500" placeholder="What does the sign say?"></textarea>
  <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <p class="fine">Your report is anonymous.</p>
  <p id="oops" role="alert" hidden></p><button class="send"${REPORT_URL ? "" : " disabled"}>${REPORT_URL ? "Send report" : "Not open yet"}</button></form>`;
}
function feedbackSheet() {
  return `<h1>Send feedback</h1>${REPORT_URL ? "" : `<p class="note game">Feedback opens soon. This form cannot send anything yet.</p>`}
  <form id="feedback" novalidate><fieldset><legend class="ask">How is TerpPark so far?</legend><div>${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="stars" value="${n}" aria-label="${n} ${n === 1 ? "star" : "stars"}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-star"/></svg></label>`).join("")}</div></fieldset>
  <label class="ask" for="details">Your feedback <small>optional</small></label><textarea id="details" name="details" maxlength="500" placeholder="What would make TerpPark better?"></textarea>
  <input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <p id="oops" role="alert" hidden></p><button class="send"${REPORT_URL ? "" : " disabled"}>${REPORT_URL ? "Send feedback" : "Not open yet"}</button>
  <p class="fine">Your feedback is anonymous.</p><p class="fine">Is some parking information wrong? <a href="#report">Report a problem</a></p></form>`;
}
async function sendForm(form) {
  const feedback = form.id === "feedback", { kind, stars, details, website } = Object.fromEntries(new FormData(form)), btn = form.querySelector(".send"), oops = $("oops");
  const fail = t => { oops.textContent = t; oops.hidden = false; oops.scrollIntoView({ block: "nearest" }); };
  if (!REPORT_URL || btn.disabled) return;
  if (feedback ? !stars && !details.trim() : !kind) return fail(feedback ? "Tap a star or write something first." : "Choose what is wrong first.");
  oops.hidden = true; btn.disabled = true; btn.textContent = "Sending";
  try {
    // sent as plain text, because Google's script cannot answer the extra check browsers make for JSON
    const res = await fetch(REPORT_URL, { method: "POST", body: JSON.stringify(feedback ? { kind: "Feedback", stars, details, website } : { page: form.dataset.page, kind, details, website }), signal: AbortSignal.timeout(20000) });
    if (!(await res.json()).ok) throw new Error("not saved");
    form.outerHTML = `<div class="sent" role="status"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.500 2.700 2.700L16 9.500"/></svg><h2>${feedback ? "Feedback" : "Report"} sent</h2><p>${feedback ? "Thanks for helping make TerpPark better." : "Thanks. We will check it against the official rules."}</p></div>`;
  } catch { btn.disabled = false; btn.textContent = "Try again"; fail(`Your ${feedback ? "feedback" : "report"} was not sent. Check your connection and try again.`); }
}

/* ---------- navigation: the address holds what is open, so the phone's back button closes it ---------- */
let scrolledAt = 0, reportFrom = false, tipDue = false, opener = null, inApp = false, shutting, openedAt = 0;
/* ---------- shared links: #lot/ID?to=lat,lon&time=2027-02-02T18:30 (after the #, so it never reaches a server) ---------- */
function shareLink() {
  const q = [];
  if (S.dest.c) q.push("to=" + S.dest.lat + "," + S.dest.lon); // named places only: never the sender's own location or a dropped pin
  if (S.time !== null) q.push("time=" + new Date(S.time).toISOString().slice(0, 16));
  const page = new URL(Math.random() < .5 ? "r/" : "./", location.href.split("#")[0]); // r/ is the same app with the other preview picture
  return page.href + location.hash + (q.length ? "?" + q.join("&") : "");
}
function openShared() {
  const [page, query] = location.hash.split("?"); if (!query) return;
  history.replaceState(history.state, "", page);
  const q = new URLSearchParams(query), to = q.get("to"), time = q.get("time") || "";
  const p = DATA.places.find(p => p.lat + "," + p.lon === to), t = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(time) ? Date.parse(time + "Z") : NaN;
  if (p) { S.dest = p; if (map) map.setView([p.lat, p.lon], 16); }
  const old = t <= ENGINE.nowInCollegePark();
  S.time = !old && iso2(t) <= LAST_DAY ? t : null;
  if (old) say("The time in that link has passed. Showing parking for now.");
  S.mode = "car"; S.cat = null; S.filter = "all"; draw();
}
const iso2 = t => Number.isNaN(t) ? "none" : iso(t); // "none" sorts after every date, so a bad time is ignored
async function share(btn) {
  const url = shareLink(), text = $("sheet").querySelector("h1").textContent.trim() + (S.dest.c ? " near " + S.dest.n : "") + (S.time !== null ? ", " + dateText(S.time) + ", " + clock(minutes(S.time)) : "");
  try {
    if (navigator.share) return await navigator.share({ title: "TerpPark", text, url });
    await navigator.clipboard.writeText(text + "\n" + url); btn.textContent = "Link copied";
  } catch (e) {
    if (e.name === "AbortError") return; // they closed the share menu
    $("link").hidden = false; $("link").value = url; $("link").select();
  }
}
function route() {
  openShared();
  const [kind, ...rest] = location.hash.slice(1).split("/").map(s => { try { return decodeURIComponent(s); } catch { return ""; } }), id = rest.join("/");
  let html = "", item;
  if (kind === "rules") html = rulesSheet();
  else if (kind === "about") html = aboutSheet();
  else if (kind === "disclaimer") html = disclaimerSheet();
  else if (kind === "install") html = installSheet();
  else if (kind === "feedback") html = feedbackSheet();
  else if (kind === "report") html = reportSheet(reportName(rest));
  else if (kind === "lot" && (item = LOTS[id])) html = lotSheet(item);
  else if (kind === "off" && (item = DATA.off.find(o => o.id === id))) html = offSheet(item);
  else if (kind === "spot" && (item = rest[0] === "bike" ? DATA.bikes[rest[1]] : rest[0] === "moto" && DATA.moto[rest[1]])) html = spotSheet({ k: "moto", ...item });
  const sheet = $("sheet"), was = !sheet.hidden;
  $("home").inert = !!html; document.body.classList.toggle("open-sheet", !!html);
  if (html) {
    if (!was) { opener = document.activeElement; openedAt = Date.now(); }
    if (document.body.classList.contains("app-full") && wide.matches) toggleFull();
    html = html.replace(/ (AM|PM)\b/g, "\u00a0$1"); // keep "4 PM" on one line
    const [title] = html.match(/^<h1>.*?<\/h1>(<p class="sub">.*?<\/p>)?/s); // the name and distance stay in the bar while the page scrolls
    sheet.innerHTML = `<div class="bar"><button type="button" id="back" aria-label="Back to results"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-back"/></svg></button><div class="what">${title}</div>${kind === "lot" || kind === "off" ? `<button type="button" id="share" class="btn-soft" aria-live="polite">Share</button>` : ""}</div><input id="link" readonly hidden aria-label="Link to copy">` + html.slice(title.length);
    clearTimeout(shutting); sheet.classList.remove("closing"); sheet.style.transform = ""; sheet.hidden = false; sheet.scrollTop = scrolledAt = 0; sheet.focus({ preventScroll: true });
    if (map && item && wide.matches) map.panTo([item.lat, item.lon]);
  } else if (was) {
    sheet.style.animation = ""; sheet.classList.add("closing"); clearTimeout(shutting); // slides away from wherever the finger left it
    shutting = setTimeout(() => { sheet.hidden = true; sheet.classList.remove("closing"); }, matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : wide.matches ? 150 : 200);
    if (opener?.isConnected) opener.focus({ preventScroll: true }); }
  drawMap();
}
const closeSheet = () => { if (inApp) history.back(); else { history.replaceState(null, "", location.pathname + location.search); route(); } };

function draw() { compute(); drawControls(); drawList(); drawMap(); }
const saved = () => [].concat(store.get("saved") || []);
const recent = () => [].concat(store.get("recent") || []); // some places share a name
function setDest(p) {
  if (p.c) store.set("recent", [placeKey(p), ...recent().filter(k => k !== placeKey(p))].slice(0, 5));
  S.dest = p; S.cat = null; S.limit = 30; $("q").value = ""; hideHits(); say("");
  if (map) map.setView([p.lat, p.lon], Math.max(map.getZoom(), 16));
  draw(); if (S.view === "list" && !wide.matches) scrollTo({ top: 0, behavior: "smooth" }); else $("home").scrollTop = 0;
}
const say = t => { $("msg").textContent = t; $("msg").hidden = !t; };
function toggleFull() { const on = document.body.classList.toggle("app-full"); $("full").setAttribute("aria-pressed", on); }

/* ---------- search ---------- */
const INDEX = DATA.places.filter(p => p.c !== "ev" && p.c !== "zipcar").map(p => ({ p, name: p.n, sub: p.sub + (p.code ? ", code " + p.code : ""), tag: p.num || (p.c === "shuttle" ? "Bus" : ""), keys: [p.num, p.code].filter(Boolean).map(norm) }))
  .concat(DATA.lots.filter(l => !l.noPick).map(l => ({ l, name: fullName(l) + (codeOf(l) && l.garage ? ", " + l.garage : ""), sub: codeOf(l) ? (l.who || "UMD") + " lot" : "Visitor pay parking", tag: codeOf(l) && l.id.length < 5 ? l.id : "P", keys: codeOf(l) ? [norm(l.id), "lot " + norm(l.id), "lot" + norm(l.id)] : [] })),
    DATA.off.map(o => ({ o, name: o.name, sub: "Off-campus parking", tag: "P", keys: [] })));
let hits = [], cursor = -1;
function search() {
  const q = norm($("q").value), words = q.split(" ");
  if (!q) { // recent places
    hits = recent().map(k => INDEX.find(x => x.p && placeKey(x.p) === k)).filter(Boolean).map(x => ({ ...x, sub: "Recent" })); cursor = -1;
    return hits.length ? drawHits() : hideHits();
  }
  hits = INDEX.map(x => { const n = norm(x.name); return { x, s: x.keys.includes(q) ? 0 : n.startsWith(q) ? 1 : words.every(w => n.split(/[^a-z0-9]+/).some(p => p.startsWith(w))) ? 2 : n.includes(q) ? 3 : 9 }; })
    .filter(h => h.s < 9).sort((a, b) => a.s - b.s || !!b.x.p - !!a.x.p || a.x.name.length - b.x.name.length).slice(0, 12).map(h => h.x);
  cursor = hits.length ? 0 : -1; drawHits();
}
function drawHits() {
  $("hits").innerHTML = hits.map((h, i) => `<li role="option" id="hit${i}" data-i="${i}" aria-selected="${i === cursor}"><span class="tag">${esc(h.tag || "·")}</span><span><b>${esc(h.name)}</b><small>${esc(h.sub)}</small></span></li>`).join("")
    || `<li role="option" aria-disabled="true"><span><b>No match on campus</b><small>Try a building number or lot code, or press and hold the map to drop a pin.</small></span></li>`;
  $("hits").hidden = false; $("q").setAttribute("aria-expanded", true);
  $("q").setAttribute("aria-activedescendant", cursor < 0 ? "" : "hit" + cursor); $("hit" + cursor)?.scrollIntoView({ block: "nearest" });
}
function hideHits() { $("hits").hidden = true; $("q").setAttribute("aria-expanded", false); $("q").removeAttribute("aria-activedescendant"); }
function pick(h) {
  if (!h) return;
  $("q").blur();
  if (h.p) return setDest(h.p);
  $("q").value = ""; hideHits(); inApp = true; location.hash = h.l ? "lot/" + encodeURIComponent(h.l.id) : "off/" + encodeURIComponent(h.o.id);
}

/* ---------- events ---------- */
$("q").addEventListener("input", search);
$("q").addEventListener("focus", search);
$("q").addEventListener("blur", hideHits);
$("q").addEventListener("keydown", e => {
  if (e.key === "Escape") return hideHits();
  if ($("hits").hidden || !hits.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); cursor = (cursor + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; drawHits(); }
  if (e.key === "Enter") { e.preventDefault(); pick(hits[cursor]); }
});
$("hits").addEventListener("mousedown", e => e.preventDefault()); // keep focus until the click lands
$("hits").addEventListener("click", e => pick(hits[e.target.closest("li")?.dataset.i]));
$("save").addEventListener("click", () => {
  const k = placeKey(S.dest), list = saved(); store.set("saved", list.includes(k) ? list.filter(x => x !== k) : [k, ...list].slice(0, 8)); drawControls();
});
$("saved").addEventListener("click", e => { const k = e.target.closest("button")?.dataset.saved, p = k && DATA.places.find(p => placeKey(p) === k); if (p) setDest(p); });
$("locate").addEventListener("click", () => {
  if (!navigator.geolocation) return say("Location is not available in this browser. Search for a building instead.");
  if ($("locate").getAttribute("aria-busy") === "true") return;
  const done = t => { $("locate").setAttribute("aria-busy", false); say(t); };
  $("locate").setAttribute("aria-busy", true); say("Finding your location");
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    if (distance(c.latitude, c.longitude, 38.9869, -76.9426) > 8000) return done("You are more than 5 miles from campus. Search for where you are going instead.");
    setDest({ n: "you", lat: c.latitude, lon: c.longitude, me: true });
    done(c.accuracy > 200 ? "Your location is approximate, so distances may be off." : "");
  }, err => done(err.code === 1 ? "Location is turned off for this site. Allow it in your browser settings, or search for a building." : "Could not get your location. Search for a building instead."), { enableHighAccuracy: true, timeout: 10000 });
});
document.querySelector(".modes").addEventListener("click", e => {
  const m = e.target.closest("button")?.dataset.mode; if (!m) return;
  Object.assign(S, { mode: m, filter: "all", ev: false, cat: null, limit: 30 }); draw();
  if (m === "bike") loadBikes();
});
document.querySelector(".seg").addEventListener("click", e => { const v = e.target.closest("button")?.dataset.view; if (v) setView(v); });
function setView(v) { S.view = v; $("app").dataset.view = v; scrollTo(0, 0); drawControls(); if (map) { map.invalidateSize(); map.setView([S.dest.lat, S.dest.lon], map.getZoom(), { animate: false }); } drawMap(); }
$("tiles").addEventListener("click", e => { const f = e.target.closest("button")?.dataset.f; if (!f) return; S.filter = f; S.cat = null; S.limit = 30; draw(); document.querySelector(`[data-f="${f}"]`).focus(); });
$("ev").addEventListener("click", () => { S.ev = !S.ev; S.cat = null; S.limit = 30; draw(); });
$("permit").addEventListener("change", e => { S.setup.permit = e.target.value; S.setup.lot = ""; saveSetup(); });
$("stay").addEventListener("change", e => { S.setup.stay = +e.target.value; saveSetup(); });
$("mylot").addEventListener("change", e => { S.setup.lot = e.target.value; saveSetup(); });
$("ada").addEventListener("click", () => { S.setup.ada = !S.setup.ada; saveSetup(); });
function saveSetup() { drawSetup(); store.set("setup", S.setup); draw(); }
$("when").addEventListener("click", () => { $("time").hidden = !$("time").hidden; drawControls(); });
$("days").addEventListener("click", e => { const d = e.target.closest("button")?.dataset.day; if (!d) return; S.time = +d + Math.floor(minutes(at()) / 15) * 15 * MIN; draw(); document.querySelector(`[data-day="${d}"]`).focus(); });
$("date").addEventListener("change", e => { const d = Date.parse(e.target.value); if (d && e.target.value >= e.target.min && e.target.value <= e.target.max) { S.time = d + Math.floor(minutes(at()) / 15) * 15 * MIN; draw(); } });
let frame;
$("clock").addEventListener("input", e => { S.time = Math.floor(at() / DAY) * DAY + e.target.value * 15 * MIN; cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); });
$("now").addEventListener("click", () => { S.time = null; draw(); });
$("chips").addEventListener("click", e => { const c = e.target.closest("button")?.dataset.cat; if (!c) return; S.cat = S.cat === c ? null : c; S.limit = 30; draw(); });
$("list").addEventListener("click", e => {
  if (e.target.closest("#unfull")) { store.set("full", null); draw(); }
  if (e.target.closest("#left")) { store.set("parked", null); drawList(); }
  if (e.target.closest("#more")) { const n = S.limit; S.limit += 30; drawList(); $("list").querySelectorAll(".card")[n]?.focus({ preventScroll: true }); }
  const p = e.target.closest("[data-place]"); if (p) setDest(DATA.places[p.dataset.place]);
});
$("list").addEventListener("input", e => { if (e.target.id === "carnote") store.set("parked", { ...store.get("parked"), note: e.target.value }); });
$("full").addEventListener("click", toggleFull);
$("notice-x").addEventListener("click", () => { $("notice").hidden = true; $("tip").hidden = !tipDue; }); // the notice is back on the next load, on purpose
$("scrim").addEventListener("click", closeSheet);
$("sheet").addEventListener("scroll", () => $("sheet").querySelector(".bar")?.classList.toggle("on", $("sheet").scrollTop > 4), { passive: true });
$("sheet").addEventListener("click", e => {
  if (e.target.closest("#back")) { if (reportFrom && /^#(report|feedback)/.test(location.hash)) history.back(); else closeSheet(); } // from the form, back to the page it is about
  if (e.target.closest("#share")) share(e.target.closest("#share"));
  if (e.target.closest("[data-at]")) { S.time = +e.target.closest("[data-at]").dataset.at; draw(); route(); }
  const { park, full, notfull } = e.target.closest("[data-park],[data-full],[data-notfull]")?.dataset || {}, id = park || full;
  if (notfull) { setFull(notfull, false); draw(); route(); }
  if (park) store.set("parked", { id, t: ENGINE.nowInCollegePark(), stay: S.setup.stay });
  if (full) { setFull(id, true); Object.assign(S, { filter: "all", ev: false }); }
  // The scroll waits until the browser has put the old position back.
  if (id) { if (S.mode !== "car" || S.cat) Object.assign(S, { mode: "car", cat: null, filter: "all" }); draw(); closeSheet(); if (!wide.matches) { if (S.view === "map") setView("list"); setTimeout(() => document.querySelector(park ? ".car" : ".note.full")?.scrollIntoView({ block: park ? "center" : "start" }), 100); } }
});
// A double tap on a card would otherwise press whatever appears under the finger, such as "I parked here".
$("sheet").addEventListener("click", e => { if (e.detail && Date.now() - openedAt < 800 && !e.target.closest("#back")) { e.preventDefault(); e.stopPropagation(); } }, true);
// Drag the sheet down to close it: from anywhere if it was not scrolled since it opened. After scrolling, only from the top bar
// once the page rests at the top, so a swipe meant to scroll back up never closes it. A form that is filled in closes only from the bar, so typed text is not lost.
const typed = () => { const f = $("sheet").querySelector("form"); return !!f && [...new FormData(f).values()].some(Boolean); };
let drag = null; // null: no touch, or a touch that is scrolling
$("sheet").addEventListener("scroll", e => { if (e.target.scrollTop > 0) scrolledAt = Date.now(); }, { passive: true });
$("sheet").addEventListener("touchstart", e => {
  const t = e.touches[0], bar = !!e.target.closest(".bar"); if (drag?.on) settle();
  const canClose = $("sheet").scrollTop <= 0 && (bar ? Date.now() - scrolledAt > 500 : !scrolledAt && !typed());
  drag = !canClose || wide.matches || e.touches.length > 1 || $("sheet").classList.contains("closing") ? null : { x: t.clientX, y: t.clientY, on: false, dy: 0, speed: 0, at: e.timeStamp };
}, { passive: true });
$("sheet").addEventListener("touchmove", e => {
  if (!drag) return;
  const sheet = $("sheet"), dx = e.touches[0].clientX - drag.x, dy = e.touches[0].clientY - drag.y;
  if (!drag.on) {
    if (!dx && !dy) return;
    if (dy < 0) scrolledAt = Date.now(); // tried to scroll a page too short to move
    if (dy <= Math.abs(dx) || sheet.scrollTop > 0) { drag = null; return; }
    drag.on = true; sheet.style.animation = sheet.style.transition = "none";
  }
  e.preventDefault(); // Safari would scroll the page instead
  drag.speed = (dy - drag.dy) / Math.max(1, e.timeStamp - drag.at); drag.at = e.timeStamp; drag.dy = dy;
  sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
}, { passive: false });
function settle() { $("sheet").style.transition = "transform .2s var(--ease)"; $("sheet").style.transform = ""; }
$("sheet").addEventListener("touchend", e => {
  const d = drag; drag = null; if (!d?.on) return;
  const flick = d.dy > 30 && d.speed > .35 && e.timeStamp - d.at < 60;
  if (d.dy > 110 || flick) closeSheet(); else settle();
});
// Phones lay the keyboard over the page without resizing it, so the form is moved and shortened to stay above it.
window.visualViewport?.addEventListener("resize", fitKeyboard); window.visualViewport?.addEventListener("scroll", fitKeyboard);
function fitKeyboard() {
  const v = visualViewport, covered = Math.round(innerHeight - v.height - v.offsetTop), open = v.scale === 1 && innerHeight - v.height > 100, s = $("sheet").style;
  if (open) { s.setProperty("--keyboard", Math.max(0, covered) + "px"); s.setProperty("--seen", v.height + "px"); } else { s.removeProperty("--keyboard"); s.removeProperty("--seen"); }
}
$("sheet").addEventListener("touchcancel", () => { if (drag?.on) settle(); drag = null; });
addEventListener("keydown", e => { if (e.key === "Escape" && !$("sheet").hidden) closeSheet(); });
$("sheet").addEventListener("submit", e => { e.preventDefault(); sendForm(e.target); });
$("sheet").addEventListener("input", e => { if (e.target.form && $("oops")) $("oops").hidden = true; });
addEventListener("hashchange", e => { reportFrom = /^#(report|feedback)/.test(location.hash) && !!new URL(e.oldURL).hash; inApp = !!location.hash && !new URL(e.oldURL).hash; route(); });
setInterval(() => { if (S.time === null && !document.hidden && $("sheet").hidden && !$("home").contains(document.activeElement)) draw(); }, 60000); // keep "now" current on an open screen
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.time === null) { draw(); if (!$("sheet").hidden && !/^#(report|feedback)/.test(location.hash)) route(); } });

// Live bikes and docks, straight from the operator's public feed (its data license bars using its name). If it fails, the app shows the dock total.
async function loadBikes() {
  try {
    const { data } = await (await fetch("https://gbfs.capitalbikeshare.com/gbfs/en/station_status.json", { signal: AbortSignal.timeout(8000) })).json();
    const ids = new Set(DATA.bikes.map(b => b.sid));
    live = Object.fromEntries(data.stations.filter(s => ids.has(s.station_id)).map(s => [s.station_id, { bikes: s.num_bikes_available, docks: s.num_docks_available }]));
    if (S.mode === "bike") drawList();
  } catch { live = {}; }
}

// Light or dark. Picking the phone's own setting again goes back to following the phone.
const dark = matchMedia("(prefers-color-scheme:dark)"), root = document.documentElement;
function setTheme(t) { root.dataset.theme = t; $("theme").setAttribute("aria-pressed", t === "dark"); }
$("theme").addEventListener("click", () => {
  const t = root.dataset.theme === "dark" ? "light" : "dark";
  store.set("theme", t === (dark.matches ? "dark" : "light") ? null : t); setTheme(t);
});
dark.addEventListener("change", () => { if (!store.get("theme")) setTheme(dark.matches ? "dark" : "light"); });
setTheme(root.dataset.theme);
try { localStorage.removeItem("terppark.car"); } catch {} // older saves could come from an accidental double tap
try { localStorage.removeItem("terppark.notice"); } catch {} // it used to stay closed
// From the second visit, after the notice is closed and until this is closed too: how to keep the app on the home screen. Not when it already runs from there.
{ const visits = (store.get("visits") || 0) + 1, phone = /iPhone|iPad/.test(navigator.userAgent) ? "Tap Share, then Add to Home Screen, to open TerpPark like an app." : /Android/.test(navigator.userAgent) ? "In Chrome, tap More, then Install and create shortcut, to open TerpPark like an app." : "";
  store.set("visits", visits); $("tip").querySelector("span").textContent = phone;
  tipDue = !!phone && visits > 1 && !store.get("tip") && !matchMedia("(display-mode:standalone)").matches && !navigator.standalone; }
$("tip-x").addEventListener("click", () => { $("tip").hidden = true; tipDue = false; store.set("tip", 1); });
$("chips").innerHTML = Object.entries(CATS).map(([k, n]) => `<button type="button" data-cat="${k}">${n}</button>`).join("");
if (at() - Date.parse(DATA.built) > 45 * DAY) say("This data was last checked on " + dateText(Date.parse(DATA.built)) + ". Rules may have changed. Check the signs.");
history.scrollRestoration = "manual"; // a refresh starts at the top, where the notice is
addEventListener("load", () => setTimeout(() => { history.scrollRestoration = "auto"; }, 300));
drawSetup(); initMap(); draw(); route();
const offline = () => { if (!navigator.onLine) say("You are offline. Rules still work, but the map may be blank."); else if ($("msg").textContent.startsWith("You are offline")) say(""); };
addEventListener("online", offline); addEventListener("offline", offline); offline();
navigator.serviceWorker?.register("sw.js").catch(() => {}); // needs https (or localhost); without it the app works, only not offline
