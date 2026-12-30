// Writes the plain pages that search engines read (one folder each) and sitemap.xml. Run it after a rule changes: node webapp/build_pages.mjs
// Every fact here comes from the UMD pages linked at the bottom of each page. Lot lists and counts come from data.js.
import fs from "node:fs"; import vm from "node:vm";
const at = f => new URL(f, import.meta.url), box = {};
vm.runInNewContext(fs.readFileSync(at("data.js"), "utf8") + ";out.D = DATA", { out: box });
const D = box.D, T = "https://transportation.umd.edu/", REGS = [T + "sites/default/files/2026-10/parking_regulations.pdf", "Parking regulations 2026-27"], MAP = [T + "parking/maps/umd-campus-parking-map", "Campus parking map 2026"];
const checked = new Date(D.built + "T12:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const ttg = D.lots.find(l => l.id === "6"), num = n => n.toLocaleString("en-US");
const open = D.lots.filter(l => /lot$/.test(l.kind) && l.restriction === "Unrestricted after 4PM" && !l.special && !l.adaUnclear && !l.conflict && !l.inferred).map(l => l.id).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const rows = list => `<div class="box hours">${list.map(([k, v]) => `<div><span>${k}</span><p>${v}</p></div>`).join("")}</div>`;
const p = (...t) => t.map(x => `<p>${x}</p>`).join(""), h = t => `<h2>${t}</h2>`;
const ul = list => `<ul>${list.map(x => `<li>${x}</li>`).join("")}</ul>`;
const arrow = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`, links = list => `<ul class="links">${list.map(([u, n]) => `<li><a href="${u}">${n}${arrow}</a></li>`).join("")}</ul>`;

const UPDATED = "2026-12-30"; // change this when the text of a page changes
const PAGES = [
  { slug: "terrapin-trail-garage", name: "Terrapin Trail Garage", title: "Terrapin Trail Garage parking at UMD (Lot 6)", app: ["/#lot/6", "See Lot 6 in the app"],
    desc: "Who can park in Terrapin Trail Garage at UMD, when it is free, and what changes on game days.",
    lead: "Terrapin Trail Garage is Lot 6 at the University of Maryland. It is free for anyone after 4 PM on weekdays and all weekend, except during some games.",
    body: h("When you can park") + rows([["Weekdays<small>7 AM to 4 PM</small>", "Lot 6 permit"], ["Weekdays<small>4 PM to 7 AM</small>", "Free for anyone"], ["Weekends<small>All day</small>", "Free for anyone"], ["Holidays<small>And some breaks</small>", "Free for anyone"]]) +
      `<p class="fine">Commuter permits do not work from 3 to 5 AM, Monday to Friday.</p>` +
      h("Can visitors pay to park here?") + p("Do not count on it. UMD's visitor page does not list this garage, although the campus map shows a pay station. On weekdays before 4 PM, use one of the <a href=\"/visitor-parking-umd/\">visitor garages</a>.") +
      h("Game days") + ul(["Men's basketball: from 4 PM or 3 hours before tipoff, whichever is earlier, you need a game-day permit or a faculty or staff ID to enter. This ends 1 hour after tipoff.", "Football: you need a game-day permit from 6 hours before kickoff."]) +
      h("Good to know") + ul([`${num(ttg.spaces)} spaces in total. UMD does not publish how many are open right now.`, `${ttg.ev} EV charging spaces.`, "UMD does not publish the height limit. Check the sign at the entrance."]),
    src: [MAP, REGS, [T + "parking/visitors", "Visitor parking"], [T + "parking/athletics-parking/basketball", "Basketball parking"], [T + "parking/athletics-parking/football", "Football parking"]] },
  { slug: "free-parking-umd", name: "Free parking", title: "Free parking at UMD: when and where", app: ["/", "Find free parking near you"],
    desc: "When parking is free at the University of Maryland, College Park, and the lots anyone can use after 4 PM and on weekends.",
    lead: "Many lots at the University of Maryland are free for anyone after 4 PM on weekdays and all weekend. You do not need a permit.",
    body: h("When it is free") + rows([["Weekdays<small>4 PM to 7 AM</small>", "The lots below"], ["Weekends<small>All day</small>", "The lots below"], ["Every night<small>Midnight to 7 AM</small>", "Meters and pay stations"], ["Holidays<small>Except Labor Day</small>", "Any lot, and meters"]]) +
      h("Lots open to everyone after 4 PM") + `<ul class="lots">${open.map(x => `<li>${x.replace(/ /g, "&nbsp;")}</li>`).join("")}</ul>` +
      `<p class="fine">Signs for these lots use black letters. Red letters mean the lot stays restricted after 4 PM.</p>` +
      h("Before you park") + ul(["Lots near Xfinity Center and SECU Stadium can close for games.", "ADA spaces always need a placard or plate.", "Commuter permits do not work from 3 to 5 AM, Monday to Friday.", "On weekdays from 7 AM to 4 PM, outside holidays and some breaks, you need a permit or must <a href=\"/visitor-parking-umd/\">pay as a visitor</a>."]),
    src: [MAP, REGS, [T + "sites/default/files/2026-08/map_overnight.pdf", "Overnight parking map"]] },
  { slug: "visitor-parking-umd", name: "Visitor parking", title: "Visitor parking at UMD: garages and prices", app: ["/", "Find the closest visitor parking"],
    desc: "Where visitors can park at the University of Maryland, College Park, what it costs, and when it is free.",
    lead: "Visitors pay $4 an hour at the University of Maryland, from 7 AM to midnight every day. It is free overnight.",
    body: h("Visitor garages") + rows([["Union Lane Garage", "Between Stamp Student Union and Cole Field House. The roof is for faculty and staff."], ["Regents Drive Garage", "On Regents Drive. Visitors park on the roof."], ["Stadium Drive Garage", "Next to SECU Stadium and The Clarice."], ["Mowatt Lane Garage", "Near Van Munching Hall and South Campus Commons."]]) +
      h("What it costs") + rows([["Garages and pay stations", "$4 an hour, $20 a day at most"], ["Meters", "$4 an hour, no daily limit. Each meter shows its time limit."], ["How to pay", "Card at the pay station or meter. Many areas also take the ParkMobile app."]]) +
      h("Ways to pay nothing") + p("Payment is not needed from midnight to 7 AM. After 4 PM on weekdays and all day on weekends, <a href=\"/free-parking-umd/\">many permit lots are free</a> for anyone.") +
      h("Before you park") + ul(["At pay stations, 15 minutes or less is free. Still enter your space number.", "Visitor areas can close or change on game days.", "Do not park at a broken meter. UMD does not allow it."]),
    src: [[T + "parking/visitors", "Visitor parking"], REGS, MAP, [T + "parking/maps/parkmobile-number-locator-map", "ParkMobile zone map"]] },
  { slug: "faculty-staff-parking-umd", name: "Faculty and staff parking", title: "UMD faculty and staff parking: lots and hours", app: ["/", "Check your permit in the app"],
    desc: "How faculty and staff parking works at the University of Maryland, College Park: assigned lots, overflow lots, evenings and weekends.",
    lead: "At the University of Maryland, your department assigns your lot. Lettered lots are for faculty and staff. Numbered lots are for students.",
    body: h("After 4 PM and on weekends") + rows([["Unrestricted after 4 PM", "Anyone can park"], ["Restricted after 4 PM", "Any faculty or staff permit"], ["Modified restricted", "Any faculty or staff permit until 8 PM and on weekends. Anyone from 8 PM to 7 AM on weeknights."], ["24-hour restricted", "Only that lot's permit"]]) +
      h("If your lot is full") + p("UMD's campus map lists these overflow lots for faculty and staff with a permit: 1, 3, 4, 6, 9, 11, 15, 16, 18 and 19. The app also shows the lettered overflow lots.") +
      h("If you do not drive every day") + ul(["Daily permits come in packs of 5 for $60. They are for employees who park 4 or more hours a day, once or twice a week.", "There are also permits for 2 or 3 days a week. The price depends on your salary."]),
    src: [[T + "parking/faculty-staff", "Faculty and staff parking"], [T + "parking/faculty-staff/fees-and-permit-types", "Permit types and fees"], MAP, REGS] },
  { slug: "football-parking-umd", name: "Football parking", title: "Maryland football parking at SECU Stadium", app: ["/#rules", "See the next home games"],
    desc: "Game-day parking for Maryland football at SECU Stadium: permits, prices, and when to move your car.",
    lead: "You need a game-day permit for the University of Maryland football lots. They open 6&nbsp;hours before kickoff. These are the 2026 season rules.",
    body: h("Going to the game") + rows([["Buy ahead", "Online until midnight the night before. UMD lists prices from $25 to $50, depending on the game."], ["Buy on the day", "$30 to $60, while space lasts."], ["ADA parking", "Stadium Drive Garage, by the north entrance. You need a placard or plate and a football permit."]]) +
      h("Not going to the game") + p("If there is space, visitors can park free in Mowatt Lane Garage on game day. Commuter permits do not work on game days.") +
      h("Already parked on campus?") + p(`For Saturday home games, some lots must be empty by 11:59 PM on Friday and others by 2 AM on Saturday. Cars left behind can get an $85 ticket and a $100 tow. Check your lot on <a href="${T}parking/athletics-parking/football-vehicle-relocation">UMD's list</a>.`) +
      h("Road closures") + p("Parts of Stadium Drive and Fieldhouse Drive close from 4 hours before kickoff until 2 hours after the game."),
    src: [[T + "parking/athletics-parking/football", "Football parking"], [T + "parking/athletics-parking/football-vehicle-relocation", "Lots to clear before a game"], [T + "parking/athletics-parking/non-attendee", "Parking if you are not going to the game"]] },
];

const page = x => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${x.title} | TerpPark</title>
<meta name="description" content="${x.desc}">
<link rel="canonical" href="https://terppark.com/${x.slug}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="TerpPark">
<meta property="og:title" content="${x.title}">
<meta property="og:description" content="${x.desc}">
<meta property="og:url" content="https://terppark.com/${x.slug}/">
<meta property="og:image" content="https://terppark.com/share.png?v=3">
<meta name="theme-color" content="#E21833">
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "TerpPark", item: "https://terppark.com/" }, { "@type": "ListItem", position: 2, name: x.name }] })}</script>
<script>
{ let theme; try { theme = JSON.parse(localStorage.getItem("terppark.theme")); } catch {}
document.documentElement.dataset.theme = theme === "light" || theme === "dark" ? theme : matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light"; }
</script>
<link rel="icon" href="/icon-96.png" type="image/png">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="stylesheet" href="/style.css">
</head>
<body class="guide">
<header><a class="brand" href="/"><img class="mark" src="/icon-96.png" alt="" width="32" height="32">TerpPark</a></header>
<main>
<div class="top"><a class="home" href="/" aria-label="Home"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8M5 9.500V20h5v-6h4v6h5V9.500"/></svg></a><h1>${x.title.replace(/:.*| \(.*/, "")}</h1></div>
<p class="intro">${x.lead}</p>
<a class="open" href="${x.app[0]}">${x.app[1]}</a>
${x.body}
<details class="box"><summary>Official sources</summary>${x.src.map(([u, n]) => `<p><a href="${u}">${n}</a></p>`).join("")}</details>
<p class="fine">Last checked ${checked}. TerpPark is an independent, student-built guide. It is not affiliated with UMD. Always follow the posted signs. <a href="/#disclaimer">Disclaimer</a>. <a href="/#report">Report a problem</a>.</p>
</main>
<nav aria-label="More parking guides"><h2>More parking guides</h2>${links(PAGES.filter(y => y !== x).map(y => ["/" + y.slug + "/", y.name]))}</nav>
</body>
</html>
`;
for (const x of PAGES) { fs.mkdirSync(at(x.slug), { recursive: true }); fs.writeFileSync(at(x.slug + "/index.html"), page(x).replace(/(\d) (AM|PM)\b(?=[^"]*<)/g, "$1&nbsp;$2")); }
fs.writeFileSync(at("sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${["", ...PAGES.map(x => x.slug + "/")].map(u => `  <url><loc>https://terppark.com/${u}</loc><lastmod>${UPDATED}</lastmod></url>`).join("\n")}
</urlset>
`);
console.log(PAGES.length + " pages, " + open.length + " lots open after 4 PM");
