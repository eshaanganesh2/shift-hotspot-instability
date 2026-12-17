const geography = SHIFT_DATA.geography;
// Sequential blue ramp: lightness alone encodes magnitude (OKLCH L 0.40 to 0.91).
// Gold and teal are reserved for A1 and the current grid, hatching for hotspots.
const mapPalette = THEME.ramp;
const mapOutline = geography.projectedRings
  .flatMap((polygon) =>
    polygon.map(
      (ring) =>
        "M" +
        ring
          .map((point) =>
            xy(...point)
              .map((v) => v.toFixed(2))
              .join(","),
          )
          .join("L") +
        "Z",
    ),
  )
  .join("");

function setMapLayer(next) {
  layer = next;
  for (const id of MAP_LAYERS) {
    $(id).setAttribute("aria-pressed", String(id === layer));
  }
}

// The default view fits Brooklyn's outline plus a small margin, not the data's square extent,
// so the borough fills as much of the map area as its shape allows.
const boroughViewport = (() => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const point of geography.projectedRings.flat(2)) {
    const [x, y] = xy(...point);
    [x0, y0, x1, y1] = [
      Math.min(x0, x),
      Math.min(y0, y),
      Math.max(x1, x),
      Math.max(y1, y),
    ];
  }
  const pad = 12;
  return {
    left: x0 - pad,
    top: y0 - pad,
    width: x1 - x0 + 2 * pad,
    height: y1 - y0 + 2 * pad,
  };
})();
let mapZoomed = false;

function comparisonViewport() {
  if (!mapZoomed) return boroughViewport;
  const original = cellBounds(0, highlight ? highlight.slice(0, 2) : cell(0));
  const current = cellBounds(k, highlight ? highlight.slice(2, 4) : cell(k));
  const [left, top] = xy(
    Math.min(original[0], current[0]),
    Math.max(original[3], current[3]),
  );
  const [right, bottom] = xy(
    Math.max(original[2], current[2]),
    Math.min(original[1], current[1]),
  );
  const ratio = boroughViewport.width / boroughViewport.height;
  const padding = S * scale * 0.43;
  const width = Math.max(
    right - left + 2 * padding,
    (bottom - top + 2 * padding) * ratio,
  );
  const height = width / ratio;
  return {
    left: (left + right - width) / 2,
    top: (top + bottom - height) / 2,
    width,
    height,
  };
}

// North arrow and scale bar sit on the right, clear of the coach and legend.
function renderMapScale(g, viewport, zoom) {
  const right = viewport.left + viewport.width - 18 * zoom;
  const bottom = viewport.top + viewport.height - 40 * zoom;
  const style = `font-size:${12.5 * zoom}px;stroke-width:${3.5 * zoom}px;pointer-events:none;font-style:normal`;
  const meters = mapZoomed ? 500 : 2000;
  el(
    "text",
    {
      x: right,
      y: viewport.top + 24 * zoom,
      class: "place-label",
      style,
      "text-anchor": "end",
    },
    g,
    "↑ Grid north",
  );
  el(
    "line",
    {
      x1: right - meters * scale,
      y1: bottom,
      x2: right,
      y2: bottom,
      stroke: THEME.ink,
      "stroke-width": 2 * zoom,
      "pointer-events": "none",
    },
    g,
  );
  el(
    "text",
    {
      x: right,
      y: bottom - 7 * zoom,
      class: "place-label",
      style,
      "text-anchor": "end",
    },
    g,
    mapZoomed ? "500 m" : "2 km",
  );
}

$("mapZoom").onclick = () => {
  mapZoomed = !mapZoomed;
  map();
  $("mapZoomState").textContent = mapZoomed
    ? "Comparison close-up"
    : "Brooklyn overview";
};

// Outline of the union of hotspot cells for one alignment, as an SVG path.
function hotspotOutline(alignment) {
  const state = D.states[alignment];
  const hotCells = new Set(
    state.cells.filter((c) => hot(alignment, c)).map((c) => c[0] + "," + c[1]),
  );
  const [ox, oy] = state.origin;
  let d = "";
  const line = (x1, y1, x2, y2) => {
    const [a, b] = xy(x1, y1);
    const [c, e] = xy(x2, y2);
    d += `M${a.toFixed(1)} ${b.toFixed(1)}L${c.toFixed(1)} ${e.toFixed(1)}`;
  };
  for (const key of hotCells) {
    const [i, j] = key.split(",").map(Number);
    const x = ox + i * S;
    const y = oy + j * S;
    if (!hotCells.has(i + 1 + "," + j)) line(x + S, y, x + S, y + S);
    if (!hotCells.has(i - 1 + "," + j)) line(x, y, x, y + S);
    if (!hotCells.has(i + "," + (j + 1))) line(x, y + S, x + S, y + S);
    if (!hotCells.has(i + "," + (j - 1))) line(x, y, x + S, y);
  }
  return d;
}

// Plain-language classes of persistence across the 1,024 grids.
const verdictClass = (p) =>
  p >= 0.9 ? "always" : p <= 0.1 ? "never" : "contested";
const VERDICT = {
  always: { label: "Hot under almost every grid", fill: THEME.ramp[5] },
  contested: {
    label: "Contested: depends on the grid",
    fill: "url(#contested)",
  },
  never: { label: "Almost never hot", fill: THEME.ramp[0] },
};

const COACH = {
  ensemble: [
    "One city, 1,024 grids.",
    "Each faint line is where one grid draws the edge of its hotspots.",
  ],
  counts: [
    "Reports per cell under the current grid.",
    "Hatched cells are hotspots. Drag the map to slide the grid.",
  ],
  uncertainty: ["How often each site is a hotspot", "across all 1,024 grids."],
  entropy: ["How undecided each site is.", "Light sites flip with the grid"],
  robust: ["What an analyst can safely say,", "wherever the grid falls."],
  flips: ["What this grid changed,", "compared with the A1 map."],
};

// One sentence per layer for its button's hover readout.
const LAYER_DETAILS = {
  ensemble:
    "Every grid: one faint line per grid marks the edge of its hotspots. Lines add up, so the glow is where grids disagree; there is no threshold.",
  counts:
    "Counts: reports in each cell of the current grid. Hatched cells are hotspots.",
  uncertainty:
    "Persistence: the share of the 1,024 grids under which each site is a hotspot.",
  entropy:
    "Entropy: how undecided each site is, from 0 bits (settled) to 1 bit (a coin flip).",
  robust:
    "Verdict: sites hot under at least 90% of grids, at most 10%, or contested in between.",
  flips:
    "Change: compared with A1, which sites the current grid turns into hotspots, and which it stops calling hotspots.",
};
for (const id of MAP_LAYERS) $(id).dataset.detail = LAYER_DETAILS[id];

// Redraw the 2D map, then every view that follows it (see hooks in workspace.js).
function map() {
  drawMap();
  runHooks("map");
}

function drawMap() {
  const g = $("map");
  const viewport = comparisonViewport();
  const zoom = viewport.width / boroughViewport.width;
  const ensemble = layer === "ensemble";
  g.setAttribute(
    "viewBox",
    [viewport.left, viewport.top, viewport.width, viewport.height].join(" "),
  );
  // Short labels keep the stage toolbar on one row; the hover readout says more.
  $("mapZoom").textContent = mapZoomed ? "Zoom out" : "Zoom in";
  $("mapZoom").dataset.detail = mapZoomed
    ? "Zoom out: show all of Brooklyn."
    : "Zoom in: frame the selected place's A1 cell and current cell together.";
  $("cloud").hidden = !ensemble || !$("waterline").hidden;
  document.querySelector(".mapframe").classList.toggle("zoomed", mapZoomed);
  g.replaceChildren();
  const defs = drawPatterns(g, zoom);
  // On the light table the canvas underneath draws the land and the tracings.
  if (!ensemble)
    el("path", { d: mapOutline, fill: THEME.land, "fill-rule": "evenodd" }, g);
  if (layer === "counts") drawCountCells(g, zoom);
  else if (!ensemble) drawSiteTiles(g);
  el(
    "path",
    {
      d: mapOutline,
      class: "borough-outline",
      style: `stroke-width:${1.2 * zoom}px`,
      "pointer-events": "none",
    },
    g,
  );
  if (ensemble) drawHotspotOutlines(g, zoom);
  else drawSelectedCells(g, zoom);
  if (highlight) drawExchange(g, defs, zoom);
  drawPlaceLabels(g, zoom);
  drawStoryPins(g, zoom);
  drawSelectedPlace(g, zoom);
  renderMapScale(g, viewport, zoom);
  renderLegend();
  renderCoach();
}

// Hatching for hotspot cells and the stripes of the "contested" verdict.
function drawPatterns(g, zoom) {
  const defs = el("defs", {}, g);
  const pattern = el(
    "pattern",
    {
      id: "hatch",
      width: 6,
      height: 6,
      patternTransform: `scale(${zoom})`,
      patternUnits: "userSpaceOnUse",
    },
    defs,
  );
  el(
    "path",
    { d: "M0 6L6 0", stroke: THEME.halo, "stroke-width": 1.6, opacity: 0.85 },
    pattern,
  );
  const contested = el(
    "pattern",
    {
      id: "contested",
      width: 5,
      height: 5,
      patternTransform: `scale(${zoom}) rotate(45)`,
      patternUnits: "userSpaceOnUse",
    },
    defs,
  );
  el("rect", { width: 5, height: 5, fill: THEME.ramp[0] }, contested);
  el("rect", { width: 2.2, height: 5, fill: THEME.ramp[3] }, contested);
  const lost = el(
    "pattern",
    {
      id: "lost",
      width: 4.5,
      height: 4.5,
      patternTransform: `scale(${zoom}) rotate(45)`,
      patternUnits: "userSpaceOnUse",
    },
    defs,
  );
  el("rect", { width: 4.5, height: 4.5, fill: THEME.lost }, lost);
  el("rect", { width: 1.5, height: 4.5, fill: THEME.halo }, lost);
  return defs;
}

// Counts layer: every eligible cell of the current grid, hotspots hatched with a light edge.
function drawCountCells(g, zoom) {
  for (const c of D.states[k].cells) {
    if (c[2] < 20) continue;
    const index = Math.min(5, Math.floor(Math.sqrt(c[2] / D.maxCount) * 6));
    const mark = rect(g, k, c, {
      class: "map-cell",
      fill: mapPalette[index],
      "fill-opacity": 0.9,
      stroke: THEME.halo,
      "stroke-width": zoom,
    });
    mark.dataset.detail = `${F(c[2])} ${observationUnit()}, ${hot(k, c) ? "hotspot" : "below the cutoff"}`;
    if (hot(k, c)) {
      rect(g, k, c, {
        fill: "url(#hatch)",
        opacity: 0.75,
        "pointer-events": "none",
      });
      // Second, shape-independent hotspot cue: a light edge around the cell.
      rect(g, k, c, {
        fill: "none",
        stroke: THEME.hotEdge,
        "stroke-width": 1.4 * zoom,
        "pointer-events": "none",
      });
    }
  }
}

// Persistence, entropy and verdict layers: one tile per common site.
// Change-vs-A1 classes for one site: its label under A1 against the current grid.
const CHANGE = {
  gained: { label: "Became a hotspot", fill: () => THEME.gained },
  lost: { label: "No longer a hotspot", fill: () => "url(#lost)" },
  both: { label: "Hotspot under both", fill: () => THEME.ramp[4] },
  neither: { label: "Not a hotspot under either", fill: () => THEME.ramp[0] },
};
function changeClass(index) {
  const before = siteHot(0, index);
  const now = siteHot(k, index);
  if (before === now) return now ? "both" : "neither";
  return now ? "gained" : "lost";
}

function drawSiteTiles(g) {
  A.forEach((t, index) => {
    const [x, y] = xy(D.origin[0] + t[0] * 500, D.origin[1] + (t[1] + 1) * 500);
    const p = t[5];
    const value = layer === "entropy" ? entropyBits(p) : p;
    const change = layer === "flips" ? changeClass(index) : null;
    const fill =
      layer === "robust"
        ? VERDICT[verdictClass(p)].fill
        : change
          ? CHANGE[change].fill()
          : mapPalette[Math.min(5, Math.floor(value * 6))];
    const mark = el(
      "rect",
      {
        class: "map-cell",
        x,
        y,
        width: 500 * scale,
        height: 500 * scale,
        fill,
        "data-site": [
          D.origin[0] + t[0] * 500 + 250,
          D.origin[1] + t[1] * 500 + 250,
        ].join(","),
      },
      g,
    );
    mark.dataset.detail = change
      ? `${CHANGE[change].label} (hotspot in ${(100 * p).toFixed(1)}% of all grids)`
      : layer === "entropy"
        ? `${value.toFixed(3)} bits`
        : layer === "robust"
          ? `${VERDICT[verdictClass(p)].label} (${(100 * p).toFixed(1)}% of grids)`
          : `Hotspot in ${(100 * p).toFixed(1)}% of grids`;
  });
}

// Every-grid layer: the selected cells tinted, A1 and current hotspot regions outlined.
function drawHotspotOutlines(g, zoom) {
  // The selected place: tinted A1 and current cells under the hotspot outlines.
  rect(g, 0, cell(0), {
    fill: THEME.a1,
    "fill-opacity": 0.22,
    "pointer-events": "none",
  });
  rect(g, k, cell(k), {
    fill: THEME.current,
    "fill-opacity": 0.26,
    "pointer-events": "none",
  });
  for (const [alignment, color, dash] of [
    [0, THEME.a1, `${6 * zoom} ${4 * zoom}`],
    [k, THEME.current, null],
  ]) {
    const d = hotspotOutline(alignment);
    el(
      "path",
      {
        d,
        fill: "none",
        stroke: THEME.halo,
        "stroke-width": 3.6 * zoom,
        "stroke-linecap": "square",
        "pointer-events": "none",
      },
      g,
    );
    el(
      "path",
      {
        d,
        fill: "none",
        stroke: color,
        "stroke-width": 1.7 * zoom,
        "stroke-linecap": "square",
        ...(dash ? { "stroke-dasharray": dash } : {}),
        "pointer-events": "none",
      },
      g,
    );
  }
}

// Other layers: the A1 and current cells containing the selected place.
function drawSelectedCells(g, zoom) {
  // Dark halos keep both cell outlines legible over light and dark cells.
  for (const [alignment, color, dash] of [
    [k, THEME.current, null],
    [0, THEME.a1, `${7 * zoom} ${4 * zoom}`],
  ]) {
    rect(g, alignment, cell(alignment), {
      fill: "none",
      stroke: THEME.halo,
      "stroke-width": 5.5 * zoom,
      "pointer-events": "none",
    });
    rect(g, alignment, cell(alignment), {
      fill: "none",
      stroke: color,
      "stroke-width": 3 * zoom,
      ...(dash ? { "stroke-dasharray": dash } : {}),
      "pointer-events": "none",
    });
  }
}

// A highlighted ribbon or matrix entry: both cells and their shared area.
function drawExchange(g, defs, zoom) {
  const pattern = el(
    "pattern",
    {
      id: "overlapHatch",
      width: 6,
      height: 6,
      patternTransform: `scale(${zoom})`,
      patternUnits: "userSpaceOnUse",
    },
    defs,
  );
  el(
    "path",
    { d: "M0 3H6M3 0V6", stroke: THEME.ink, "stroke-width": 1.2 },
    pattern,
  );
  const halo = {
    fill: "none",
    stroke: THEME.halo,
    "stroke-width": 5.5 * zoom,
    "pointer-events": "none",
  };
  rect(g, 0, highlight.slice(0, 2), {
    ...halo,
    "stroke-dasharray": `${7 * zoom} ${4 * zoom}`,
  });
  rect(g, k, highlight.slice(2, 4), halo);
  rect(g, 0, highlight.slice(0, 2), {
    fill: THEME.a1,
    "fill-opacity": 0.18,
    stroke: THEME.a1,
    "stroke-width": 3 * zoom,
    "stroke-dasharray": `${7 * zoom} ${4 * zoom}`,
    "pointer-events": "none",
  });
  rect(g, k, highlight.slice(2, 4), {
    fill: THEME.current,
    "fill-opacity": 0.18,
    stroke: THEME.current,
    "stroke-width": 3 * zoom,
    "pointer-events": "none",
  });
  const [left, bottom, right, top] = exchangeBounds(highlight);
  const [x, y] = xy(left, top);
  el(
    "rect",
    {
      id: "overlap",
      x,
      y,
      width: (right - left) * scale,
      height: (top - bottom) * scale,
      fill: "url(#overlapHatch)",
      stroke: THEME.ink,
      "stroke-width": 1.5 * zoom,
      "pointer-events": "none",
    },
    g,
  );
}

function drawPlaceLabels(g, zoom) {
  const pins = geography.cases.map((c) => xy(...c.xy));
  for (const label of geography.labels) {
    let [x, y] = xy(...label.xy);
    // A label that would sit on a story pin moves just below it.
    const pin = pins.find(([px, py]) => Math.hypot(px - x, py - y) < 16);
    if (pin) y = pin[1] + 24 * zoom;
    el(
      "text",
      {
        x,
        y,
        class: "place-label",
        "text-anchor": "middle",
        style: `font-size:${11.5 * zoom}px;stroke-width:${3 * zoom}px`,
        "pointer-events": "none",
      },
      g,
      label.name,
    );
  }
}

// Stories live on the map: a ring at each guided example.
function drawStoryPins(g, zoom) {
  geography.cases.forEach((c, index) => {
    const [x, y] = xy(...c.xy);
    const pin = el(
      "g",
      {
        class: "story-pin",
        role: "button",
        tabindex: 0,
        "aria-label": `Story: ${c.kind.toLowerCase()} in ${c.name}`,
      },
      g,
    );
    pin.dataset.detail = `Story: ${c.kind.toLowerCase()} in ${c.name}. Click to open it.`;
    el(
      "circle",
      { cx: x, cy: y, r: 15 * zoom, fill: "transparent", stroke: "none" },
      pin,
    );
    el(
      "circle",
      {
        cx: x,
        cy: y,
        r: 11 * zoom,
        "stroke-width": 1.5 * zoom,
        "stroke-dasharray": `${2 * zoom} ${2.5 * zoom}`,
      },
      pin,
    );
    const open = (event) => {
      event.stopPropagation();
      $("stories").children[index].click();
    };
    pin.addEventListener("click", open);
    pin.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") open(event);
    });
  });
}

function drawSelectedPlace(g, zoom) {
  const [x, y] = xy(...site);
  el(
    "circle",
    {
      cx: x,
      cy: y,
      r: 6 * zoom,
      "pointer-events": "none",
      fill: THEME.halo,
      stroke: "white",
      "stroke-width": 2 * zoom,
    },
    g,
  );
  el(
    "circle",
    { cx: x, cy: y, r: 2 * zoom, "pointer-events": "none", fill: "white" },
    g,
  );
}

function renderCoach() {
  const [title, text] = COACH[layer];
  $("coach").replaceChildren(make("strong", { textContent: title }), text);
  // The verdict is a conclusion; one click shows the evidence behind it.
  if (layer === "robust") {
    const link = make("button", {
      className: "coach-link",
      type: "button",
      textContent: "Where this comes from: Every grid",
    });
    link.addEventListener("click", () => {
      setMapLayer("ensemble");
      map();
    });
    $("coach").append(make("br"), link);
  }
}

// One legend row: a key (swatches or line sample) followed by its label.
const legendRow = (key, text) => make("span", {}, key, text);
const keyMark = (className, background) => {
  const mark = make("i", { className });
  if (background) mark.style.background = background;
  return mark;
};

function renderLegend() {
  const ramp = (text) =>
    legendRow(
      make(
        "i",
        { className: "swatches" },
        ...mapPalette.map((color) => keyMark("swatch", color)),
      ),
      text,
    );
  const cells = [
    legendRow(keyMark("key-line a1"), "A1 cell (dashed)"),
    legendRow(keyMark("key-line"), "Current cell (solid)"),
  ];
  let rows;
  if (layer === "ensemble") {
    rows = [
      legendRow(keyMark("key-tracing"), "One line per grid: its hotspot edge"),
      legendRow(
        keyMark("key-tracing bright"),
        "Brighter: more grids' edges (no threshold)",
      ),
      legendRow(keyMark("key-line a1"), "A1 hotspots (dashed), the usual map"),
      legendRow(keyMark("key-line"), "Current grid's hotspots (solid)"),
    ];
  } else if (layer === "flips") {
    const tally = { gained: 0, lost: 0, both: 0, neither: 0 };
    A.forEach((t, index) => tally[changeClass(index)]++);
    rows = [
      legendRow(
        keyMark("swatch", THEME.gained),
        `${CHANGE.gained.label} (${tally.gained})`,
      ),
      legendRow(
        keyMark("swatch lost-key"),
        `${CHANGE.lost.label} (${tally.lost})`,
      ),
      legendRow(
        keyMark("swatch", THEME.ramp[4]),
        `${CHANGE.both.label} (${tally.both})`,
      ),
      legendRow(
        keyMark("swatch", THEME.ramp[0]),
        `${CHANGE.neither.label} (${tally.neither})`,
      ),
      ...cells,
    ];
  } else if (layer === "counts") {
    rows = [
      ramp(`20 to ${F(D.maxCount)} ${observationUnit()} per cell`),
      legendRow(
        keyMark("swatch hatch-key"),
        "Hotspot (at or above the cutoff)",
      ),
      ...cells,
    ];
  } else if (layer === "uncertainty") {
    rows = [
      ramp("Share of grids where the site is a hotspot, 0 to 100%"),
      ...cells,
    ];
  } else if (layer === "entropy") {
    rows = [ramp("Undecidedness, 0 (settled) to 1 bit (coin flip)"), ...cells];
  } else {
    const tally = { always: 0, contested: 0, never: 0 };
    for (const t of A) tally[verdictClass(t[5])]++;
    rows = [
      legendRow(
        keyMark("swatch", THEME.ramp[5]),
        `${VERDICT.always.label} (${tally.always})`,
      ),
      legendRow(
        keyMark("swatch contested-key"),
        `${VERDICT.contested.label} (${tally.contested})`,
      ),
      legendRow(
        keyMark("swatch", THEME.ramp[0]),
        `${VERDICT.never.label} (${tally.never})`,
      ),
      ...cells,
    ];
  }
  if (highlight)
    rows.push(
      make("span", {}, "Crosshatch: area shared by the highlighted cells"),
    );
  rows.push(legendRow(keyMark("key-pin"), "Story site: click to open"));
  $("legend").replaceChildren(...rows);
}

// Drag the map to slide the grid. A click without movement still picks a place.
let mapDrag = null;
let suppressMapClick = false;
let dragFrame = 0;
$("map").addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || event.target.closest(".story-pin")) return;
  const [east, north] = EXP.offsets[k];
  mapDrag = {
    x: event.clientX,
    y: event.clientY,
    u: Math.round(east * EXP.n),
    v: Math.round(north * EXP.n),
    moved: false,
    id: event.pointerId,
  };
});
$("map").addEventListener("pointermove", (event) => {
  if (!mapDrag) return;
  const dx = event.clientX - mapDrag.x;
  const dy = event.clientY - mapDrag.y;
  if (!mapDrag.moved) {
    if (Math.hypot(dx, dy) < 6) return;
    mapDrag.moved = true;
    $("map").classList.add("dragging");
    $("map").setPointerCapture(mapDrag.id);
  }
  const ctm = $("map").getScreenCTM();
  const step = S / EXP.n;
  const n = EXP.n;
  const u =
    (((mapDrag.u + Math.round(dx / (ctm.a * scale) / step)) % n) + n) % n;
  const v =
    (((mapDrag.v + Math.round(-dy / (ctm.d * scale) / step)) % n) + n) % n;
  cancelAnimationFrame(dragFrame);
  dragFrame = requestAnimationFrame(() => {
    const next = EXP.lookup[v * n + u];
    if (next !== k) pickOffset(u, v);
  });
});
const endMapDrag = () => {
  if (mapDrag && mapDrag.moved) suppressMapClick = true;
  mapDrag = null;
  $("map").classList.remove("dragging");
};
$("map").addEventListener("pointerup", endMapDrag);
$("map").addEventListener("pointercancel", endMapDrag);

function cellBounds(alignment, [i, j]) {
  const origin = D.states[alignment].origin;
  const x = origin[0] + i * S;
  const y = origin[1] + j * S;
  return [x, y, x + S, y + S];
}

function exchangeBounds(edge) {
  const source = cellBounds(0, edge.slice(0, 2));
  const destination = cellBounds(k, edge.slice(2, 4));
  return [
    Math.max(source[0], destination[0]),
    Math.max(source[1], destination[1]),
    Math.min(source[2], destination[2]),
    Math.min(source[3], destination[3]),
  ];
}

function selectMembership(edge) {
  highlight = edge;
  map();
  const [i, j, a, b, count] = edge;
  $("flowDetail").textContent =
    `${F(count)} shared ${observationUnit()}: A1 cell (${i}, ${j}) and current cell (${a}, ${b}).`;
}

function observationUnit() {
  return $("weighting").value === "1" ? "unique coordinates" : "reports";
}

function renderGeographicSelection() {
  const example = geography.cases.find((c) =>
    c.xy.every((v, i) => v === site[i]),
  );
  const common = activeSet.atlas[quantileIndex].find(
    ([x, y]) => x === site[0] && y === site[1],
  );
  $("placeSummary").textContent = [
    example
      ? `${example.name} (NTA ${example.nta})`
      : `${site.map((v) => Math.round(v).toLocaleString("en-US")).join(" E, ")} N (UTM 18N)`,
    common
      ? `common site, hotspot in ${F(Math.round(common[2] * 1024))} of 1,024 grids (${entropyBits(common[2]).toFixed(5).replace(/0+$/, "").replace(/\.$/, "")} bits)`
      : "outside the 420 common sites",
  ].join(": ");
  for (const [i, button] of [...$("stories").children].entries()) {
    const c = geography.cases[i];
    const active =
      c === example &&
      k === c.sample &&
      S === 1500 &&
      $("weighting").value === "0" &&
      quantileIndex === 1 &&
      $("cutoffPolicy").value === "relative";
    button.setAttribute("aria-pressed", String(active));
  }
  const a = cell(0),
    b = cell(k);
  const fixedFlip = hot(0, a) !== (b[2] >= 20 && b[2] >= D.states[0].threshold);
  const eligible = a[2] >= 20 && b[2] >= 20;
  $("fixedCutoffNote").textContent =
    eligible && hot(0, a) !== hot(k, b)
      ? fixedFlip
        ? "The classification also reverses when both counts use the A1 cutoff."
        : "Holding the A1 cutoff constant removes this reversal for the selected pair."
      : "";
  $("retainedLabel").textContent = `Retained ${observationUnit()}`;
}

// "Map" view button: the waterline module adds its own view on top of this.
$("flatCity").onclick = () => {
  runHooks("showMap");
  $("map").removeAttribute("hidden");
  for (const id of ["legend", "maphelp", "mapNavigation", "coach"])
    $(id).hidden = false;
  $("flatCity").setAttribute("aria-pressed", "true");
  map();
};

function setupStories() {
  for (const c of geography.cases) {
    const button = document.createElement("button");
    const name = document.createElement("strong");
    name.textContent = c.name;
    const stat = document.createElement("span");
    stat.className = "case-stat";
    stat.textContent = `${F(c.counts[0])} → ${F(c.counts[1])}`;
    stat.setAttribute(
      "aria-label",
      `A1 ${F(c.counts[0])} reports, A2 ${F(c.counts[1])} reports`,
    );
    button.append(c.kind, name, stat);
    button.title =
      "Load example at 1.5 km, top 20%, all reports, relative cutoff, A2";
    button.onclick = () => {
      resetWorkspace();
      site = c.xy.slice();
      k = c.sample;
      // Each story opens on the layer that tells it best.
      if (c.persistence === null) setMapLayer("counts");
      if (c.entropy > 0.999) setMapLayer("entropy");
      if (c.persistence === 1) setMapLayer("robust");
      applyConfiguration();
    };
    $("stories").append(button);
  }
}
