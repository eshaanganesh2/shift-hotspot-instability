# SHIFT — The Geography of Illusion

Code repository: <https://github.com/eshaanganesh2/shift-hotspot-instability>

This is a copy of `SHIFT/README.md`. Run the commands below from inside the `SHIFT` folder.

SHIFT is an interactive visualization of how moving a grid changes hotspot labels in the same Brooklyn 311 residential noise complaint sample.

## Run

Requires Python 3.10+ and a modern browser. From the project folder:

```sh
python3 launch.py --open
```

Use the printed local URL. The launcher reuses this copy's server and tries ports 8000–8004. The server keeps running in the background after the launcher exits; to stop it, end its `run.py` process (or close the terminal session). For a foreground server that stops with Ctrl+C, use `python3 run.py --port 8000`. On Windows, use `python` or `py` in place of `python3`. The app and both 3D views run offline. The precomputed data are bundled, and the app launch needs only Python's standard library.

## Dependencies

| To do this | You need | Install |
| --- | --- | --- |
| Run the app | Python 3.10+ (standard library only) and a modern browser; WebGL for the optional 3D views | nothing to install |
| Rebuild the data | numpy, pandas, pyproj, requests | `python -m pip install -r requirements.txt` |
| Rebuild the borough outline, run the tests, format the code | shapely, playwright (with Chromium), black, ruff | `python -m pip install -r requirements-dev.txt` then `python -m playwright install chromium` |

The front end is plain HTML, CSS and JavaScript with no build step and no npm packages. Its one library, three.js r170 (MIT license), is vendored in `app/js/vendor`, so the app needs no network connection.

## Try the analysis

The app is one screen. The left rail asks which grid positions change the map, the center is the map stage, the right rail explains why the selected place changed, and the dock at the bottom moves the grid. On a first visit, **Start here** walks through five steps (the verdict, the evidence, Fort Greene, which way sites flip, and what to do with the result); the button in the top bar reopens it.

1. The stage opens on **Verdict**, the conclusion: 63 sites hot under almost every grid, 171 contested and 186 almost never hot. **Where this comes from: Every grid** switches to the evidence.
2. **Every grid** shows Brooklyn's hotspot outline traced once for each of the 1,024 grid positions. The edges smear into a glow about one cell wide where the hotspot's edge depends on the grid; the dark core inside the glow is a hotspot under every grid, and isolated squares are hotspots only some grids find. Gold dashes are A1, the map you would normally publish; teal is the current grid.
3. In the dock, click the **Grids traced** stops (8, 16, 64, 256, 1,024; hover a stop to see which offsets it holds). The cloud widens as more grids are traced, and the share of sites that ever flip rises from 47% to 70%.
4. **Drag the map** to slide the grid; hotspots switch on and off as you move. A1 to A8 and **Play** step through the curated positions.
5. Open the **Fort Greene** story (top bar or the ring on the map): its cell goes from 886 to 4,621 reports and becomes a hotspot. Hover the ribbon for the **206 shared reports** to see the two cells and their overlap.
6. **Brownsville** shows a near coin flip (hotspot under 516 of 1,024 grids). Choose **This location** and **Find nearest reversal**.
7. **Change** shows which sites the current grid gained (blue) and lost (magenta, striped) against A1. **3D waterline** shows counts as columns rising through the hotspot cutoff.
8. **Settings** changes grid size, hotspot share and cutoff, and compares all configurations in one chart.

## Problem and data

Suppose a city analyst is using a 311 hotspot map to decide which areas merit follow-up. SHIFT lets the analyst check whether a flagged place stays hot when the grid moves, then inspect which reports changed membership in the cells being compared. A reversal is evidence that the classification depends on boundary placement. It gives the analyst a reason to investigate further before treating the map label as a stable priority.

The source is a chronological extract of [NYC Open Data 311 service requests](https://data.cityofnewyork.us/d/erm2-nwe9). It contains 100,000 geocoded Brooklyn residential noise reports from January 1 through December 19, 2025. The sample measures reporting activity. It does not measure sound levels or exposure. The app ships precomputed cell counts and transitions rather than individual complaint rows. The 420 common test locations qualify in every tested setup and are the denominator for global disagreement. The Fort Greene case demonstrates a separate local comparison.

### Getting the data

The raw extract ships with this submission at `pipeline/shift_brooklyn_noise_2025.csv` (12.9 MB, 100,000 rows). It is a public query of [NYC Open Data's 311 Service Requests](https://data.cityofnewyork.us/d/erm2-nwe9): borough Brooklyn, complaint type "Noise - Residential", created in 2025, with coordinates, ordered by creation time, first 100,000 rows. It is kept out of git (`.gitignore`) and out of the app, which ships only aggregates. `pipeline/fetch_data.py --out new.csv` downloads the same query again (it never replaces an existing file unless given `--force`, and writes nothing if a page fails); NYC Open Data updates records over time, so a new download can differ from the included file.

See the [validation notes](SHIFT/tests/validation/README.md) for the sampling results behind the convergence and threshold tables.

## Code map and architecture

```text
app/                      the visualization (static files, served by run.py)
  index.html              layout: top bar, left rail, stage, right rail, dock
  css/main.css            design tokens (colors, type) and layout; JS reads the color tokens
  fonts/                  Overpass (SIL OFL)
  data/                   precomputed aggregates, no individual report coordinates
  js/bootstrap.js         loads the data, then the scripts below in order
  js/workspace.js         shared state (selected place, alignment), inspector, hook registry
  js/geography.js         2D map layers, legend, stories on the map, drag-to-slide
  js/membership-matrix.js matrix view of the A1-to-current exchange
  js/landscape.js         3D landscape of the offset field (SVG)
  js/sensitivity.js       settings, offset field, field statistics, settings dot plot
  js/ensemble.js          "Every grid" cloud (canvas) and the dock's tracing scrubber
  js/mark-details.js      hover readouts
  js/tour.js              "Start here" guided path (five steps)
  js/waterline.js         3D waterline (ES module, three.js vendored in js/vendor)
pipeline/                 Python analysis
  shift_pipeline/         config, source, grid, aggregate (stage 1), derive (stage 2),
                          metrics, validation
  build_app_data.py       builds app/data from the raw extract, or stage 2 from aggregates
  validate.py             rebuilds the tests/validation tables from the raw extract
  fetch_data.py           downloads the extract from NYC Open Data
  robustness_extras.py    report controls: bootstrap, time split, rotated and hexagonal grids
  build_geography.py      builds the borough outline and labels from an NTA export
tests/                    check_science.py, test_pipeline.py, smoke.py, waterline_check.py
  validation/             reference tables the tests compare against
```

**How the views stay in sync.** All views share one state: the selected place (`site`), the grid position (`k`) and the configuration (grid size, hotspot share, weighting, cutoff policy). Every change goes through `render()` (selection or alignment) or `applyConfiguration()` (settings), and `render()` ends with `map()`. Views that follow these redraws register a hook in `workspace.js` instead of wrapping each other's functions:

| Hook | Runs after | Registered by |
| --- | --- | --- |
| `render` | the inspector redraw | the matrix; the offset field and place summary |
| `map` | the 2D map redraw | the ensemble cloud; the 3D waterline |
| `showMap` | the Map view is chosen (before it shows) | the 3D waterline hides itself |
| `reset` | Reset or a story restores the defaults | the 3D waterline stays open for stories |
| `convergence` | new convergence rows arrive | the dock's tracing scrubber |

Hooks run in script order (`bootstrap.js`), so the order is fixed and visible in one place.

**Conventions in the front end.** Each drawing function draws one part and is named for it (`drawFlow`, `drawFieldTiles`, `drawSettingsPoint`, `drawLandscapeMarker` and so on); the top-level `draw…` functions only call those parts in paint order. Elements are built with `el()` (SVG) and `make()` (HTML) from text, never from HTML strings, so data never passes through an HTML parser. Chart and map colors come from the CSS tokens through `THEME`; the only color literals in the scripts are the cloud’s line tint (it needs a per-draw alpha) and the loading-error box.

## Rebuild the data

The app ships its data, so nothing needs rebuilding to run it. To regenerate it:

```sh
python -m pip install -r requirements.txt
cd pipeline
# the extract ships as pipeline/shift_brooklyn_noise_2025.csv; to download it again instead:
# python fetch_data.py --out new.csv   (then pass new.csv below)
python build_app_data.py --raw shift_brooklyn_noise_2025.csv   # stage 1 + stage 2 -> app/data
python validate.py shift_brooklyn_noise_2025.csv              # tests/validation tables
python robustness_extras.py shift_brooklyn_noise_2025.csv --out ../tests/validation/extras.json   # report controls E1-E4
python build_app_data.py --from-aggregates --check            # stage 2 only, compare, no raw data
```

Stage 1 turns reports into per-cell counts, cutoffs and A1-to-current transitions for every grid size, weighting and of the 1,024 offsets (`experiment.json`). Stage 2 derives the atlas, fields, convergence and packed flags the app reads (`science.json`, `flags.json`) from those aggregates alone. NYC Open Data changes over time, so a new download can differ from the shipped 2025 extract; compare before replacing the shipped files.

## Verify

```sh
python3 -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt -r requirements-dev.txt
python -m playwright install chromium
python tests/check_science.py          # every shipped classification, partition and edge total
python tests/test_pipeline.py          # pipeline reproduces the shipped data and validation tables
python launch.py                       # then, with the printed URL:
SHIFT_URL=http://127.0.0.1:8000/ python tests/smoke.py            # linked views, offline, WebGL off
SHIFT_URL=http://127.0.0.1:8000/ python tests/waterline_check.py  # 3D waterline, software WebGL
ruff check pipeline tests run.py launch.py && black --check pipeline tests run.py launch.py
```

`playwright install chromium` downloads a browser; where that is blocked, set `SHIFT_CHROMIUM` to an installed Chrome or Chromium for the two browser tests. `launch.py` may pick a port from 8000 to 8004, so use the URL it prints. Checked on a clean copy (Python 3.10, new virtual environment) before submission: every command above passes.

`test_pipeline.py` checks that stage 2 reproduces the shipped `science.json` and `flags.json` byte for byte. When the raw extract is present (it ships in `pipeline/` but is kept out of git), it also checks that stage 1 reproduces `experiment.json` byte for byte and that the validation tables match `tests/validation`: the threshold and convergence tables byte for byte, and the site table to 12 significant digits, because a few entropy values can differ in the last digit between floating-point libraries. `build_app_data.py --raw shift_brooklyn_noise_2025.csv --check` runs the same stage 1 comparison from the command line, `robustness_extras.py` reproduces `tests/validation/extras.json` byte for byte, and `validate.py` rewrites the validation tables (`validation.json` differs only in its recorded run time).

## 3D waterline

Choose **3D waterline** above the map. Every eligible grid cell becomes a column whose height is its count, on a linear scale shared by the whole configuration. A translucent sheet sits at the active hotspot cutoff, so a hotspot is a column that rises through the water (a pale ring marks the crossing). Changing the grid position, playing the alignments or loading a story morphs the columns and moves the waterline. Drag to rotate, scroll to zoom and click a column to select it. The A1 cell has a gold cap and dashed frame and the current cell a teal cap and frame. The 2D map remains the view for exact reading. three.js r170 is vendored in `app/js/vendor` under its MIT license, so the view runs offline; without WebGL it shows a notice and the 2D views keep working.

## Changes after the Professor and TA's review

Changes made in response to the Professor's and TA's review of the demo video:

- A five-step **Start here** guide opens on a first visit and from the top bar.
- The map opens on **Verdict**, with a link to **Every grid** as the evidence behind it.
- A new **Change** layer shows which sites the current grid gained (blue) and lost (magenta, striped) against A1.
- Hover explanations on every layer button, the zoom button, A1 to A8 (their offsets) and the grids-traced stops (which offsets each set holds).
- Legends state dashed (A1) and solid (current grid), so the two never depend on color alone, and name the dotted rings as story sites.
- Text one step larger; tracing lines 1.5 times brighter, checked in grayscale and at reduced contrast.
- Shorter toolbar labels (**Zoom in** / **Zoom out**, **Change**) keep the map toolbar on one row down to 1280 px.
