// Design tokens come from CSS custom properties (css/main.css :root), the single source.
const THEME = (() => {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue("--" + name).trim();
  return {
    a1: v("a1"),
    current: v("current"),
    retained: v("retained"),
    node: v("node"),
    ink: v("ink"),
    muted: v("muted"),
    faint: v("faint"),
    line: v("line"),
    lineStrong: v("line-strong"),
    land: v("land"),
    water: v("water"),
    halo: v("halo"),
    hotEdge: v("hot-edge"),
    ineligible: v("ineligible"),
    gained: v("gained"),
    lost: v("lost"),
    panel: v("panel"),
    ramp: [0, 1, 2, 3, 4, 5].map((i) => v("ramp-" + i)),
  };
})();
/* Linked views register hooks here instead of wrapping each other's functions.
   Hooks run in registration order, which is the script order in bootstrap.js:
   render      after the core inspector redraw: matrix, field and place summary
   map         after the 2D map redraw: ensemble cloud, 3D waterline
   showMap     before the 2D map view is shown: the 3D view hides itself
   reset       after the workspace returns to its defaults
   convergence after new convergence rows arrive: the dock's tracing scrubber */
const hooks = { render: [], map: [], showMap: [], reset: [], convergence: [] };
// Map layers, in button order. The verdict is the default.
const MAP_LAYERS = [
  "ensemble",
  "counts",
  "uncertainty",
  "entropy",
  "robust",
  "flips",
];
const runHooks = (name, ...args) =>
  hooks[name].forEach((hook) => hook(...args));

let D = window.SHIFT_DATA.initial,
  A = [],
  $ = (id) => document.getElementById(id),
  F = (n) => n.toLocaleString("en-US");
let S = D.size;
D.maxCount = 0; // Set from the active configuration in applyConfiguration().
let k = 1,
  site = D.example.reference_xy_m.slice(),
  layer = "robust", // Open on the conclusion; Every grid is the evidence.
  highlight = null,
  timer = null;
const ns = "http://www.w3.org/2000/svg";
function el(tag, attrs, parent, txt) {
  let e = document.createElementNS(ns, tag);
  for (let [a, v] of Object.entries(attrs)) e.setAttribute(a, v);
  if (txt !== undefined) e.textContent = txt;
  parent.append(e);
  return e;
}
const [xmin, ymin, xmax, ymax] = D.bounds,
  scale = Math.min(560 / (xmax - xmin), 490 / (ymax - ymin)),
  dx = (630 - (xmax - xmin) * scale) / 2,
  dy = (545 - (ymax - ymin) * scale) / 2;
const xy = (x, y) => [dx + (x - xmin) * scale, 545 - dy - (y - ymin) * scale];
// Build an HTML element without parsing markup: make("p", { className: "x" }, "text", child).
function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function cell(i, x = site[0], y = site[1]) {
  let s = D.states[i],
    a = Math.floor((x - s.origin[0]) / S),
    b = Math.floor((y - s.origin[1]) / S);
  return s.cells.find((c) => c[0] === a && c[1] === b) || [a, b, 0];
}
const hot = (i, c) => c[2] >= 20 && c[2] >= D.states[i].threshold;
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
function rect(g, i, c, attrs) {
  let o = D.states[i].origin,
    [x, y] = xy(o[0] + c[0] * S, o[1] + (c[1] + 1) * S);
  return el("rect", { x, y, width: S * scale, height: S * scale, ...attrs }, g);
}
function alignmentName(index) {
  return index < 8 ? "A" + (index + 1) : "Sample " + (index + 1);
}
// Status line for one cell under one grid, e.g. "◆ Hotspot, cutoff 41".
function cellStatus(index, c) {
  return (
    (c[2] < 20 ? "Ineligible" : hot(index, c) ? "◆ Hotspot" : "○ Not hotspot") +
    ", cutoff " +
    F(+D.states[index].threshold.toFixed(1))
  );
}

// The A1-versus-current account: counts, statuses and the headline verdict.
function renderCellComparison(a, b, shared) {
  $("aN").textContent = F(a[2]);
  $("bN").textContent = F(b[2]);
  $("bLabel").textContent = "Current grid, " + alignmentName(k);
  $("membershipPair").textContent =
    "Where the reports went, A1 → " + alignmentName(k);
  $("aStatus").textContent = cellStatus(0, a);
  $("bStatus").textContent = cellStatus(k, b);
  $("headline").textContent =
    a[2] < 20 || b[2] < 20
      ? "Insufficient observations in one or both cells"
      : hot(0, a) === hot(k, b)
        ? "Classification holds"
        : hot(k, b)
          ? "A hotspot appears"
          : "A hotspot disappears";
  $("shared").textContent = F(shared);
  $("leave").textContent = F(a[2] - shared);
  $("enter").textContent = F(b[2] - shared);
}

// One column of flow nodes (A1 cells on the left, current cells on the right).
// Returns each node's top y so the ribbons can stack inside it.
function drawFlowNodes(g, totals, x, selected, accent, unit) {
  let y = 28,
    labelY = -Infinity,
    out = new Map();
  for (let [id, n] of [...totals].sort(
    (a, b) =>
      Number(b[0].split(",")[1]) - Number(a[0].split(",")[1]) ||
      Number(a[0].split(",")[0]) - Number(b[0].split(",")[0]),
  )) {
    out.set(id, y);
    el(
      "rect",
      {
        x,
        y,
        width: 12,
        height: n * unit,
        fill: id === selected ? accent : THEME.node,
      },
      g,
    );
    el(
      "text",
      {
        x: x === 90 ? x - 5 : x + 17,
        // Keep labels of thin neighboring nodes from overlapping.
        y: (labelY = Math.max(y + Math.max(8, (n * unit) / 2), labelY + 15)),
        fill: THEME.ink,
        "font-size": 15,
        "text-anchor": x === 90 ? "end" : "start",
      },
      g,
      F(n),
    );
    y += n * unit + 8;
  }
  return out;
}

function drawFlowHeading(g, x, text) {
  el(
    "text",
    { x, y: 17, fill: THEME.muted, "font-size": 14, "text-anchor": "middle" },
    g,
    text,
  );
}

// One ribbon per A1-to-current transition, plus its row in the hidden data table.
function drawFlowRibbons(g, edges, a, b, left, right, unit) {
  $("table").replaceChildren();
  for (let e of edges) {
    let li = e.slice(0, 2).join(","),
      ri = e.slice(2, 4).join(","),
      y = left.get(li),
      z = right.get(ri),
      h = e[4] * unit;
    left.set(li, y + h);
    right.set(ri, z + h);
    // Same colors as the account above: retained, original only, shifted only.
    let c =
      same(e, a) && same(e.slice(2), b)
        ? THEME.retained
        : same(e, a)
          ? THEME.a1
          : THEME.current;
    let path = el(
      "path",
      {
        d: `M102 ${y} C205 ${y} 275 ${z} 378 ${z} L378 ${z + h} C275 ${z + h} 205 ${y + h} 102 ${y + h} Z`,
        fill: c,
        opacity: 0.76,
        tabindex: 0,
        role: "button",
        "aria-label": `${F(e[4])} shared observations from ${li} to ${ri}`,
      },
      g,
    );
    path.dataset.detail = `${F(e[4])} shared ${observationUnit()}`;
    let act = () => selectMembership(e);
    path.onmouseenter = path.onfocus = path.onclick = act;
    path.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        act();
      }
    };
    let tr = $("table").insertRow();
    for (let v of [li, ri, F(e[4])]) tr.insertCell().textContent = v;
  }
}

// Sankey of where the selected A1 cell's reports land under the current grid.
function drawFlow(a, b, edges) {
  let g = $("flow");
  g.replaceChildren();
  let left = new Map(),
    right = new Map();
  for (let e of edges) {
    for (let [m, id] of [
      [left, e.slice(0, 2).join(",")],
      [right, e.slice(2, 4).join(",")],
    ])
      m.set(id, (m.get(id) || 0) + e[4]);
  }
  let total = edges.reduce((n, e) => n + e[4], 0),
    unit = total
      ? Math.min(
          (250 - 8 * (left.size - 1)) / total,
          (250 - 8 * (right.size - 1)) / total,
        )
      : 0;
  let l = drawFlowNodes(g, left, 90, a.slice(0, 2).join(","), THEME.a1, unit),
    r = drawFlowNodes(
      g,
      right,
      378,
      b.slice(0, 2).join(","),
      THEME.current,
      unit,
    );
  drawFlowHeading(g, 96, "A1 CELLS");
  drawFlowHeading(g, 384, "CURRENT CELLS");
  drawFlowRibbons(g, edges, a, b, l, r, unit);
  if (!edges.length)
    el(
      "text",
      { x: 240, y: 150, fill: THEME.muted, "text-anchor": "middle" },
      g,
      "No observations in this selection",
    );
  $("flowDetail").textContent = "Hover a ribbon to see where it lands.";
}

function render() {
  highlight = null;
  let a = cell(0),
    b = cell(k),
    edges = D.transitions[k].filter((e) => same(e, a) || same(e.slice(2), b)),
    shared = edges
      .filter((e) => same(e, a) && same(e.slice(2), b))
      .reduce((n, e) => n + e[4], 0);
  renderCellComparison(a, b, shared);
  drawFlow(a, b, edges);
  [...$("steps").children].forEach((b, i) => {
    b.setAttribute("aria-pressed", i === k);
    b.dataset.detail = alignmentDetail(i);
  });
  map();
  runHooks("render");
}
// Hover readout for A1 to A8: the offset as quarters of a cell and in metres.
const QUARTERS = ["0", "\u00bc", "\u00bd", "\u00be"];
function alignmentDetail(i) {
  const [east, north] = window.SHIFT_DATA.experiment.offsets[i];
  if (i === 0)
    return "A1: the unshifted grid, the map you would normally publish";
  const quarter = (f) => QUARTERS[Math.round(f * 4)];
  return `A${i + 1}: moved ${F(east * S)} m east, ${F(north * S)} m north (${quarter(east)}, ${quarter(north)} of a cell)`;
}
for (let i = 0; i < 8; i++) {
  let b = document.createElement("button");
  b.textContent = "A" + (i + 1);
  b.onclick = () => {
    k = i;
    render();
  };
  $("steps").append(b);
}
$("map").onclick = (e) => {
  if (suppressMapClick) {
    suppressMapClick = false;
    return;
  }
  const targetSite = e.target.dataset.site;
  if (targetSite) {
    site = targetSite.split(",").map(Number);
    render();
    return;
  }
  let pt = $("map").createSVGPoint();
  pt.x = e.clientX;
  pt.y = e.clientY;
  let p = pt.matrixTransform($("map").getScreenCTM().inverse());
  site = [
    Math.max(xmin, Math.min(xmax, xmin + (p.x - dx) / scale)),
    Math.max(ymin, Math.min(ymax, ymin + (545 - dy - p.y) / scale)),
  ];
  render();
};
$("map").onkeydown = (e) => {
  let d = {
    ArrowLeft: [-500, 0],
    ArrowRight: [500, 0],
    ArrowUp: [0, 500],
    ArrowDown: [0, -500],
  }[e.key];
  if (d) {
    e.preventDefault();
    site = [
      Math.max(xmin, Math.min(xmax, site[0] + d[0])),
      Math.max(ymin, Math.min(ymax, site[1] + d[1])),
    ];
    render();
  }
};
for (let id of MAP_LAYERS)
  $(id).onclick = () => {
    setMapLayer(id);
    map();
  };
function resetWorkspace() {
  mapZoomed = false;
  $("mapZoomState").textContent = "";
  if (timer) {
    clearInterval(timer);
    timer = null;
    $("play").textContent = "Play";
    $("play").setAttribute("aria-pressed", "false");
  }
  site = D.example.reference_xy_m.slice();
  k = 1;
  referenceIndex = 0;
  $("gridSize").value = "1500";
  $("hotspotShare").value = "20";
  $("weighting").value = "0";
  $("cutoffPolicy").value = "relative";
  localScope = false;
  landscapeView = false;
  setMapLayer("robust");
  $("ribbons").click();
  $("flatCity").click();
  runHooks("reset");
}
$("reset").onclick = () => {
  resetWorkspace();
  applyConfiguration();
};
$("play").onclick = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
    $("play").textContent = "Play";
    $("play").setAttribute("aria-pressed", "false");
  } else {
    timer = setInterval(() => {
      k = (k + 1) % 8;
      render();
    }, 1400);
    $("play").textContent = "Pause";
    $("play").setAttribute("aria-pressed", "true");
  }
};

// Top-bar popovers (settings, help) close on Escape or a click elsewhere.
document.addEventListener("click", (event) => {
  for (const pop of document.querySelectorAll("details.pop[open]"))
    if (!pop.contains(event.target)) pop.open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  for (const pop of document.querySelectorAll("details.pop[open]")) {
    pop.open = false;
    pop.querySelector("summary").focus();
  }
});
