const EXP = window.SHIFT_DATA.experiment;
let activeSet,
  quantileIndex = 1,
  referenceIndex = 0,
  packedFlags;
// Packed hotspot flags: one row of 53 bytes (420 sites, most significant bit first) per grid.
const FLAG_STRIDE = 53;
const siteHot = (alignment, site) =>
  (packedFlags[alignment * FLAG_STRIDE + (site >> 3)] >> (7 - (site & 7))) & 1;
function disagreementValues() {
  return Array.from({ length: 1024 }, (_, i) => {
    let n = 0;
    for (let j = 0; j < 53; j++) {
      let x = packedFlags[i * 53 + j] ^ packedFlags[referenceIndex * 53 + j];
      while (x) {
        n++;
        x &= x - 1;
      }
    }
    return (n / 420) * 100;
  });
}

const disagreementBins = [5, 10, 20, 30, 40];
const disagreementColor = (value) =>
  fieldPalette[disagreementBins.filter((edge) => value >= edge).length];
// Same lightness ramp as the map, so "lighter = more" reads the same everywhere.
const fieldPalette = THEME.ramp;
function applyConfiguration() {
  S = +$("gridSize").value;
  quantileIndex = [10, 20, 30].indexOf(+$("hotspotShare").value);
  activeSet = EXP.sets[S + "-" + $("weighting").value];
  D.size = S;
  D.origin = activeSet.origin;
  D.states = activeSet.states;
  D.transitions = activeSet.edges;
  let policy = $("cutoffPolicy").value;
  let sci =
    SHIFT_DATA.science[
      S + "-" + $("weighting").value + "-" + quantileIndex + "-" + policy
    ];
  for (let st of D.states)
    st.threshold =
      policy === "fixed"
        ? D.states[0].thresholds[quantileIndex]
        : st.thresholds[quantileIndex];
  activeSet = {
    ...activeSet,
    field: activeSet.field.map((r, i) =>
      r.map((x, j) => (j === quantileIndex ? sci.field[i] : x)),
    ),
    unstable: activeSet.unstable.map((x, j) =>
      j === quantileIndex ? sci.unstable : x,
    ),
    atlas: activeSet.atlas.map((x, j) => (j === quantileIndex ? sci.atlas : x)),
  };
  let extra =
    SHIFT_DATA.flags[
      S + "-" + $("weighting").value + "-" + quantileIndex + "-" + policy
    ];
  packedFlags = Uint8Array.from(atob(extra.bits), (c) => c.charCodeAt(0));
  drawSettingsChart();
  D.maxCount = D.states.reduce(
    (max, st) => st.cells.reduce((peak, c) => Math.max(peak, c[2]), max),
    0,
  );
  A = activeSet.atlas[quantileIndex].map(([x, y, f]) => [
    (x - 250 - D.origin[0]) / 500,
    (y - 250 - D.origin[1]) / 500,
    f > 0 && f < 1 ? 1 : 0,
    0,
    1,
    f,
  ]);
  $("configLabel").textContent =
    `${S / 1000} km grid, top ${$("hotspotShare").value}%, ${policy === "fixed" ? "fixed cutoff" : "relative cutoff"}${$("weighting").value === "1" ? ", unique coordinates" : ""}`;
  setConvergence(sci.convergence);
  render();
}
function pickOffset(i, j) {
  k = EXP.lookup[j * EXP.n + i];
  render();
}
let localScope = false;
let landscapeView = false; // 2D field first; the 3D landscape is optional.

function localClassification(index) {
  const count = cell(index);
  return count[2] < 20
    ? "Ineligible"
    : hot(index, count)
      ? "Hotspot"
      : "Below cutoff";
}

function closestReversal(classes) {
  if (classes[k] === "Ineligible") return -1;
  const [east, north] = EXP.offsets[k];
  const distance = (first, second) =>
    Math.min(Math.abs(first - second), 1 - Math.abs(first - second));
  let best = -1,
    bestDistance = Infinity;
  for (let i = 0; i < classes.length; i++) {
    if (classes[i] === classes[k] || classes[i] === "Ineligible") continue;
    const [x, y] = EXP.offsets[i];
    const squared = distance(x, east) ** 2 + distance(y, north) ** 2;
    if (squared < bestDistance) {
      best = i;
      bestDistance = squared;
    }
  }
  return best;
}

function drawAlignmentPanel() {
  if (!activeSet) return;
  const local = localScope;
  const landscape = landscapeView && !local;
  for (const [id, pressed] of [
    ["scopeBrooklyn", !local],
    ["scopeLocal", local],
    ["landscapeView", landscape],
    ["fieldView", !landscape],
  ]) {
    $(id).setAttribute("aria-pressed", String(pressed));
  }
  $("viewSwitch").hidden = local;
  $("offsetField").toggleAttribute("hidden", landscape);
  $("offsetLandscape").toggleAttribute("hidden", !landscape);
  $("landscapeHelp").hidden = !landscape;
  $("findReversal").hidden = !local;
  $("reversalNote").hidden = true;

  const classes = EXP.offsets.map((_, index) => localClassification(index));
  const values = local ? null : disagreementValues();
  const [sx, sy] = EXP.offsets[k];
  const n = EXP.n;
  $("eastOffset").value = sx * n;
  $("northOffset").value = sy * n;
  $("eastOffset").setAttribute(
    "aria-valuetext",
    `${(sx * S).toFixed(1)} meters east`,
  );
  $("northOffset").setAttribute(
    "aria-valuetext",
    `${(sy * S).toFixed(1)} meters north`,
  );
  const eligible = classes.filter((value) => value !== "Ineligible").length;
  const hotspots = classes.filter((value) => value === "Hotspot").length;
  const activeCell = cell(k);
  const activeCutoff = D.states[k].threshold;
  const lines = local
    ? [
        classes[k],
        `${F(activeCell[2])} ${observationUnit()}, cutoff ${F(+activeCutoff.toFixed(1))}`,
        `Hotspot under ${F(hotspots)} of ${F(eligible)} eligible grids`,
      ]
    : [
        `${values[k].toFixed(2)}%`,
        `${F(Math.round((values[k] * EXP.common) / 100))} of ${EXP.common} sites switch hotspot status vs A1`,
        `${activeSet.unstable[quantileIndex].toFixed(2)}% of the ${EXP.common} common sites flip under at least one grid`,
      ];
  lines.push(
    `Grid moved ${(sx * S).toFixed(1)} m east, ${(sy * S).toFixed(1)} m north`,
  );
  $("fieldstats").replaceChildren(
    make("strong", { textContent: lines[0] }),
    ...lines.slice(1).map((text) => make("p", { textContent: text })),
  );
  if (landscape) drawLandscape(values);
  else drawFlatField(values, classes, local);

  if (local) {
    const opposite = closestReversal(classes);
    $("findReversal").disabled = opposite < 0;
    if (opposite < 0) {
      $("reversalNote").textContent =
        classes[k] === "Ineligible"
          ? "Select an eligible offset to find a reversal."
          : "No eligible offset reverses this classification.";
      $("reversalNote").hidden = false;
    }
    $("findReversal").onclick = () => {
      if (opposite < 0) return;
      const previous = `${alignmentName(k)}: ${F(activeCell[2])} at cutoff ${F(+activeCutoff.toFixed(1))} (${classes[k].toLowerCase()})`;
      k = opposite;
      render();
      $("reversalNote").textContent =
        `Nearest reversal · ${previous} → ${alignmentName(k)}: ${F(cell(k)[2])} at cutoff ${F(+D.states[k].threshold.toFixed(1))} (${localClassification(k).toLowerCase()}). Membership still compares A1 → ${alignmentName(k)}.`;
      $("reversalNote").hidden = false;
    };
  }
}

// Layout of the flat offset field: 32 x 32 tiles of 10 px, inset for the axes.
const FIELD = { step: 10, ox: 56, oy: 14 };

function drawFieldMarker(g, index, stroke, width) {
  const n = EXP.n,
    { step, ox, oy } = FIELD;
  const [east, north] = EXP.offsets[index];
  el(
    "rect",
    {
      x: ox + east * n * step,
      y: oy + (n - 1 - north * n) * step,
      width: step,
      height: step,
      fill: "none",
      stroke,
      "stroke-width": width,
      "pointer-events": "none",
    },
    g,
  );
}

// One tile per offset: Brooklyn-wide disagreement, or the selected site's class.
function drawFieldTiles(g, values, classes, local) {
  const n = EXP.n,
    { step, ox, oy } = FIELD;
  const fills = {
    Hotspot: THEME.ramp[5],
    "Below cutoff": THEME.ramp[1],
    Ineligible: THEME.ineligible,
  };
  for (let north = 0; north < n; north++) {
    for (let east = 0; east < n; east++) {
      const index = EXP.lookup[north * n + east];
      const x = ox + east * step,
        y = oy + (n - 1 - north) * step;
      const tile = el(
        "rect",
        {
          x,
          y,
          width: step,
          height: step,
          "data-sample": index,
          fill: local
            ? fills[classes[index]]
            : disagreementColor(values[index]),
          stroke: THEME.halo,
          "stroke-width": 0.45,
        },
        g,
      );
      tile.dataset.detail = `${((east * S) / n).toFixed(1)} m east, ${((north * S) / n).toFixed(1)} m north · ${local ? classes[index] : values[index].toFixed(2) + "%"}`;
      if (local && classes[index] === "Hotspot") {
        el(
          "circle",
          {
            cx: x + 5,
            cy: y + 5,
            r: 1.4,
            fill: THEME.halo,
            "pointer-events": "none",
          },
          g,
        );
      }
    }
  }
}

function drawFieldAxes(g) {
  const { ox, oy } = FIELD;
  for (let i = 0; i <= 4; i++) {
    const label = ((S * i) / 4000).toFixed(2);
    el(
      "text",
      { x: ox + i * 80, y: 350, class: "field-axis", "text-anchor": "middle" },
      g,
      label,
    );
    el(
      "text",
      {
        x: ox - 8,
        y: oy + 320 - i * 80,
        class: "field-axis",
        "text-anchor": "end",
      },
      g,
      label,
    );
  }
  el(
    "text",
    { x: 216, y: 369, class: "field-axis", "text-anchor": "middle" },
    g,
    "East offset (km)",
  );
  el(
    "text",
    {
      transform: "translate(12 174) rotate(-90)",
      class: "field-axis",
      "text-anchor": "middle",
    },
    g,
    "North offset (km)",
  );
}

function drawFieldKey(g, local) {
  if (local) {
    el(
      "text",
      { x: 216, y: 386, class: "field-key", "text-anchor": "middle" },
      g,
      "Light, dotted: hotspot · grey: below cutoff",
    );
    el(
      "text",
      { x: 216, y: 403, class: "field-key", "text-anchor": "middle" },
      g,
      "Dark: ineligible (fewer than 20 observations)",
    );
  } else {
    // Six fixed bins; labels sit on the bin edges (percent of the 420 sites).
    for (let i = 0; i < fieldPalette.length; i++) {
      el(
        "rect",
        { x: 56 + i * 54, y: 375, width: 52, height: 9, fill: fieldPalette[i] },
        g,
      );
    }
    for (const [i, edge] of [0, ...disagreementBins, 100].entries()) {
      el(
        "text",
        {
          x: 56 + i * 54 - (i === 6 ? 2 : 1),
          y: 401,
          class: "field-key",
          "text-anchor": i === 0 ? "start" : i === 6 ? "end" : "middle",
        },
        g,
        edge + (i === 6 ? "%" : ""),
      );
    }
  }
}

function drawFlatField(values, classes, local) {
  const g = $("offsetField");
  g.replaceChildren();
  drawFieldTiles(g, values, classes, local);
  // Gold marks A1 (the original grid); teal marks the current alignment.
  drawFieldMarker(g, 0, THEME.a1, 2.5);
  drawFieldMarker(g, k, THEME.halo, 4.5);
  drawFieldMarker(g, k, THEME.current, 2.5);
  drawFieldAxes(g);
  drawFieldKey(g, local);
}

$("offsetField").onclick = (event) => {
  const index = event.target.dataset.sample;
  if (index === undefined) return;
  k = Number(index);
  render();
};
$("scopeBrooklyn").onclick = () => {
  localScope = false;
  drawAlignmentPanel();
};
$("scopeLocal").onclick = () => {
  localScope = true;
  drawAlignmentPanel();
};
$("landscapeView").onclick = () => {
  landscapeView = true;
  drawAlignmentPanel();
};
$("fieldView").onclick = () => {
  landscapeView = false;
  drawAlignmentPanel();
};
hooks.render.push(() => {
  if (activeSet) {
    renderGeographicSelection();
    drawAlignmentPanel();
  }
});
for (let id of ["gridSize", "hotspotShare", "weighting", "cutoffPolicy"])
  $(id).onchange = applyConfiguration;
for (let id of ["eastOffset", "northOffset"])
  $(id).oninput = () =>
    pickOffset(+$("eastOffset").value, +$("northOffset").value);
// Settings comparison: one dot plot instead of 18 cards. Position (y) carries the
// value; fill separates the weightings; lines join hotspot shares within a grid size.
// Layout of the settings dot plot: three grid-size groups, three hotspot shares each.
const SETTINGS = (() => {
  const left = 56,
    right = 668,
    top = 30,
    bottom = 222;
  const groupWidth = (right - left) / 3;
  return {
    left,
    right,
    top,
    bottom,
    groupWidth,
    y: (pct) => bottom - (pct / 100) * (bottom - top),
    x: (gi, qi) => left + gi * groupWidth + 46 + qi * ((groupWidth - 92) / 2),
  };
})();

function drawSettingsAxes(svg) {
  const { left, right, top, bottom, y } = SETTINGS;
  for (const pct of [0, 25, 50, 75, 100]) {
    el(
      "line",
      { x1: left, x2: right, y1: y(pct), y2: y(pct), class: "conv-grid" },
      svg,
    );
    el(
      "text",
      { x: left - 10, y: y(pct) + 5, class: "conv-axis", "text-anchor": "end" },
      svg,
      pct + "%",
    );
  }
  el(
    "text",
    {
      transform: `translate(14 ${(top + bottom) / 2}) rotate(-90)`,
      class: "conv-axis",
      "text-anchor": "middle",
    },
    svg,
    "Sites that ever reverse",
  );
}

// Legend: filled = all reports, hollow = unique coordinates.
function drawSettingsLegend(svg) {
  const { right } = SETTINGS;
  el("circle", { cx: right - 250, cy: 12, r: 5, class: "rob-dot" }, svg);
  el("text", { x: right - 240, y: 16, class: "conv-axis" }, svg, "All reports");
  el("circle", { cx: right - 140, cy: 12, r: 5, class: "rob-dot alt" }, svg);
  el(
    "text",
    { x: right - 130, y: 16, class: "conv-axis" },
    svg,
    "Unique coordinates",
  );
}

// Group separator, grid-size label and hotspot-share ticks for one grid size.
function drawSettingsGroupFrame(svg, size, gi) {
  const { left, top, bottom, groupWidth, x } = SETTINGS;
  if (gi)
    el(
      "line",
      {
        x1: left + gi * groupWidth,
        x2: left + gi * groupWidth,
        y1: top - 6,
        y2: bottom + 40,
        class: "conv-grid",
      },
      svg,
    );
  el(
    "text",
    {
      x: left + gi * groupWidth + groupWidth / 2,
      y: bottom + 52,
      class: "rob-group",
      "text-anchor": "middle",
    },
    svg,
    `${size / 1000} km grid`,
  );
  [10, 20, 30].forEach((share, qi) =>
    el(
      "text",
      {
        x: x(gi, qi),
        y: bottom + 24,
        class: "conv-axis",
        "text-anchor": "middle",
      },
      svg,
      `${share}%`,
    ),
  );
}

// One clickable dot: loads that configuration into the whole workspace.
function drawSettingsPoint(svg, size, gi, w, qi, value) {
  const { x, y } = SETTINGS;
  const share = [10, 20, 30][qi];
  const active =
    size === S && qi === quantileIndex && w === Number($("weighting").value);
  const label = `${w ? "Unique coordinates" : "All reports"} · ${size / 1000} km grid · top ${share}%: ${value.toFixed(2)}% unstable`;
  const g = el(
    "g",
    {
      role: "button",
      tabindex: 0,
      "aria-label": label,
      "aria-pressed": String(active),
      class: "rob-point",
    },
    svg,
  );
  g.dataset.detail = label;
  if (active)
    el(
      "circle",
      { cx: x(gi, qi), cy: y(value), r: 10, class: "rob-active" },
      g,
    );
  el("circle", { cx: x(gi, qi), cy: y(value), r: 14, fill: "transparent" }, g);
  el(
    "circle",
    {
      cx: x(gi, qi),
      cy: y(value),
      r: 5.5,
      class: "rob-dot" + (w ? " alt" : ""),
    },
    g,
  );
  const load = () => {
    $("gridSize").value = size;
    $("hotspotShare").value = share;
    $("weighting").value = w;
    applyConfiguration();
  };
  g.onclick = load;
  g.onkeydown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      load();
    }
  };
}

// Share of sites that ever reverse, for all 18 settings under the chosen cutoff policy.
function drawSettingsChart() {
  const policy = $("cutoffPolicy").value;
  const svg = $("robChart");
  svg.replaceChildren();
  const { left, right, bottom, x, y } = SETTINGS;
  drawSettingsAxes(svg);
  drawSettingsLegend(svg);
  [1000, 1500, 2000].forEach((size, gi) => {
    drawSettingsGroupFrame(svg, size, gi);
    for (const w of [0, 1]) {
      const values = [0, 1, 2].map(
        (qi) => SHIFT_DATA.science[`${size}-${w}-${qi}-${policy}`].unstable,
      );
      el(
        "polyline",
        {
          points: values.map((v, qi) => `${x(gi, qi)},${y(v)}`).join(" "),
          class: "rob-line" + (w ? " alt" : ""),
        },
        svg,
      );
      values.forEach((value, qi) =>
        drawSettingsPoint(svg, size, gi, w, qi, value),
      );
    }
  });
  el(
    "text",
    {
      x: (left + right) / 2,
      y: bottom + 76,
      class: "conv-axis",
      "text-anchor": "middle",
    },
    svg,
    "Hotspot share (top %) within each grid size",
  );
  $("robPolicy").textContent =
    policy === "fixed" ? "fixed A1 cutoff" : "relative cutoff per alignment";
}
$("offsetLandscape").onkeydown = $("offsetField").onkeydown = (e) => {
  let d = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
  }[e.key];
  if (d) {
    e.preventDefault();
    let [x, y] = EXP.offsets[k].map((v) => Math.round(v * 32));
    pickOffset((x + d[0] + 32) % 32, (y + d[1] + 32) % 32);
  }
};
setupStories();
applyConfiguration();

function entropyBits(f) {
  return f === 0 || f === 1
    ? 0
    : -f * Math.log2(f) - (1 - f) * Math.log2(1 - f);
}

// The convergence rows feed the dock's tracing scrubber (ensemble.js draws it).
// var without an initializer: applyConfiguration() runs before this line on load.
var convergenceRows;
function setConvergence(rows) {
  convergenceRows = rows;
  runHooks("convergence", rows);
}
