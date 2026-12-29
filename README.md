# Campus Parking Finder

A phone-first web app that finds the closest place you can legally park at the University of Maryland, College Park. Search for a building, choose your permit and how long you are staying, and it shows the nearest free and paid options for that time.

**Live site: <https://strangernearby.github.io/campus-parking-finder/>**

It is a static site with no accounts, no server and no build tools. The app currently shows the working name "TerpPark".

> Independent project. Not affiliated with, approved by or sponsored by the University of Maryland. Rules change, so always follow the posted sign.

<p>
  <img src="docs/list-light.png" width="240" alt="Results list in light mode">
  <img src="docs/list-dark.png" width="240" alt="Results list in dark mode">
  <img src="docs/lot.png" width="240" alt="A lot page with its rules and hours">
</p>

## Features

- **Best lots for your stay.** Recommends only spots that last the whole visit, with an estimated cost.
- **Permit aware.** Covers visitor, commuter, resident, overnight, and faculty and staff parking, plus ADA placards.
- **Near me.** Ranks lots from your current location, which is never saved or shared.
- **Any date and time.** Accounts for holidays, breaks, game days and known closures.
- **Cars, motorcycles and bikes.** Includes bike racks, scooter areas and live bikeshare counts.
- **I parked here.** Remembers your lot on your device and shows when to leave.
- **Works offline**, except for the map pictures. Light and dark modes.

## Run it locally

You need Python 3.

```sh
cd webapp
python3 -m http.server 8765
```

Then open <http://localhost:8765>. Use a local server rather than opening `index.html` directly, because the map and offline mode need one.

## Project layout

| Path | What it holds |
|---|---|
| `webapp/` | The site. These are the only files a web host needs, apart from the Python files and `test/` |
| `webapp/engine.js` | Parking rules engine that runs in the browser |
| `webapp/data.js` | Generated data. Do not edit by hand |
| `webapp/build_data.py` | Builds `data.js` from `data/` |
| `webapp/wording.py` | Short wording for lots, events and off-campus places |
| `data/` | Lots, buildings, racks, events and permits, with a source for each record |
| `data/phase3/rules_engine/` | Python version of the rules engine, used to check the browser one |

## Tests

You need Python 3 and Node.js.

```sh
python3 data/phase3/rules_engine/test_rules_engine.py
python3 webapp/test/test_parity.py
```

The second command asks both engines the same 8,400 questions and must report `0 different`. It also walks through every recommended stay in 15-minute steps to confirm that no rule is broken along the way.

## Update the data

1. Edit the files in `data/`, keeping the source with each record. Leave a value empty if no official source gives it.
2. Run `python3 webapp/build_data.py`. It needs an internet connection to match bikeshare stations.
3. Run both tests.

The rules exist in both `rules_engine.py` and `engine.js`, so change them together. The app warns people when its data is more than 45 days old.

To keep the interface consistent, follow the sizes in [docs/design.md](docs/design.md).

## Publish

Commit your changes, then run `./deploy.sh`. It copies the site files to the `gh-pages` branch, which GitHub Pages serves. It needs the [GitHub CLI](https://cli.github.com), signed in.

## Known limits

- Space counts are totals. No live count of open spaces is published.
- Distances are straight lines, so a walk may be longer.
- Official sources disagree or are unclear about Lots BB, D, E, GG2, K3, V and V2. The app uses the stricter rule or shows a warning.
- Hours outside the posted permit times at Lots KK and YC are inferred, and the app says so.

## Sources and credits

Parking information comes from the UMD Department of Transportation Services, UMD campus map data, the City of College Park, WMATA, the Maryland Transit Administration, Prince George's County Parks, and individual parking operators. The app's **About and credits** page links to each source. Original documents, maps and data belong to the organizations that published them.

- Map data and pictures © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. The public map server suits light use only, so a busy site needs its own tile provider.
- Map software: [Leaflet](https://leafletjs.com), BSD 2-Clause License.
- Live bikeshare data is used under the [operator's data license](https://capitalbikeshare.com/data-license-agreement). The project is not affiliated with the operator.
- The layout was inspired by terppark.com. The code and data here were made separately.
