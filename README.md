# Campus Parking Finder

Find the closest place to park at the University of Maryland, College Park, based on your permit, your location and how long you are staying.

**[Open the app](https://strangernearby.github.io/campus-parking-finder/)**

<p>
  <img src="docs/list-light.png" width="230" alt="Parking results in light mode">
  <img src="docs/list-dark.png" width="230" alt="Parking results in dark mode">
  <img src="docs/lot.png" width="230" alt="A parking lot page">
</p>

## Features

- Closest free and paid parking for your permit and time
- Car, motorcycle and bike parking
- Holidays, breaks and game days included
- No login, works offline, light and dark mode

## Run it

```sh
cd webapp
python3 -m http.server 8765
```

Open <http://localhost:8765>.

## Test it

Needs Python 3 and Node.js.

```sh
python3 data/phase3/rules_engine/test_rules_engine.py
python3 webapp/test/test_parity.py
```

## Update it

Edit the files in `data/`, run `python3 webapp/build_data.py`, test, commit, then run `./deploy.sh`.

## Credits

Parking information comes from UMD, the City of College Park and other official sources, all linked in the app. Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), shown with [Leaflet](https://leafletjs.com).

Not affiliated with the University of Maryland. Always follow the posted sign.
