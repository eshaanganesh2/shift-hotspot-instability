/* The light table: Brooklyn's hotspot map, traced once for every grid position.
   For each alignment, the edge of its hotspot region (the boundary between hotspot
   and non-hotspot cells) is drawn as one faint line on a canvas beneath the SVG map.
   Every grid sits somewhere different, so no two draw the same edge: the lines smear
   into a glow about one cell wide where the hotspot edge wanders. A dark core inside
   the glow is a hotspot under every grid; isolated squares are hotspots only some
   grids find. Lines are added up, so brightness counts the grids drawing an edge there.

   The dock's scrubber chooses how many grids to trace, using the nested sampling
   stages of the convergence study (8 curated, then 4×4, 8×8, 16×16, 32×32), and
   shows the share of common sites that ever flip at each stage. */

const cloud = $("cloud");
const STAGE_COUNTS = [8, 16, 64, 256, 1024];
// Stage at which each alignment first appears (the stages are nested).
const firstStage = EXP.offsets.map(([east, north], index) => {
  const u = Math.round(east * EXP.n);
  const v = Math.round(north * EXP.n);
  if (index < 8) return 0;
  if (u % 8 === 0 && v % 8 === 0) return 1;
  if (u % 4 === 0 && v % 4 === 0) return 2;
  if (u % 2 === 0 && v % 2 === 0) return 3;
  return 4;
});
let traceStage = 4;

/* ---------- Outline geometry per alignment (metres), cached per configuration ---------- */
let outlineKey = "";
let outlines = [];
function configKey() {
  return [S, $("weighting").value, quantileIndex, $("cutoffPolicy").value].join(
    "-",
  );
}
function buildOutlines() {
  const key = configKey();
  if (key === outlineKey) return;
  outlineKey = key;
  outlines = D.states.map((state, alignment) => {
    const hotCells = new Set(
      state.cells
        .filter((c) => hot(alignment, c))
        .map((c) => c[0] + "," + c[1]),
    );
    const [ox, oy] = state.origin;
    const segments = [];
    for (const cellKey of hotCells) {
      const [i, j] = cellKey.split(",").map(Number);
      const x = ox + i * S;
      const y = oy + j * S;
      if (!hotCells.has(i + 1 + "," + j)) segments.push(x + S, y, x + S, y + S);
      if (!hotCells.has(i - 1 + "," + j)) segments.push(x, y, x, y + S);
      if (!hotCells.has(i + "," + (j + 1)))
        segments.push(x, y + S, x + S, y + S);
      if (!hotCells.has(i + "," + (j - 1))) segments.push(x, y, x + S, y);
    }
    return Float64Array.from(segments);
  });
}

/* ---------- Drawing ---------- */
let drawnKey = "";
function drawCloud(force = false) {
  if (cloud.hidden) return;
  const box = cloud.getBoundingClientRect();
  if (!box.width || !box.height) return;
  buildOutlines();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const view = $("map").viewBox.baseVal;
  const key = [
    outlineKey,
    traceStage,
    box.width,
    box.height,
    dpr,
    view.x,
    view.y,
    view.width,
    view.height,
  ].join("|");
  if (!force && key === drawnKey) return;
  drawnKey = key;
  cloud.width = Math.round(box.width * dpr);
  cloud.height = Math.round(box.height * dpr);
  const ctx = cloud.getContext("2d");
  // Match the SVG's viewBox with preserveAspectRatio="xMidYMid meet".
  const fit = Math.min(box.width / view.width, box.height / view.height) * dpr;
  const offsetX = (cloud.width - view.width * fit) / 2 - view.x * fit;
  const offsetY = (cloud.height - view.height * fit) / 2 - view.y * fit;
  const project = (east, north) => {
    const [px, py] = xy(east, north);
    return [px * fit + offsetX, py * fit + offsetY];
  };
  ctx.clearRect(0, 0, cloud.width, cloud.height);

  // Land.
  ctx.beginPath();
  for (const polygon of geography.projectedRings)
    for (const ring of polygon)
      ring.forEach(([east, north], index) => {
        const [px, py] = project(east, north);
        index ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
  ctx.fillStyle = THEME.land;
  ctx.fill("evenodd");

  // Tracings: one stroke per grid so overlapping lines accumulate light.
  const included = [];
  firstStage.forEach(
    (stage, alignment) => stage <= traceStage && included.push(alignment),
  );
  // Bright enough to survive a projector: about 1.5x the original per-line alpha.
  const alpha = Math.min(0.6, 28 / included.length);
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = `rgba(207, 228, 236, ${alpha})`;
  ctx.lineWidth = dpr;
  ctx.lineCap = "square";
  for (const alignment of included) {
    const segments = outlines[alignment];
    ctx.beginPath();
    for (let i = 0; i < segments.length; i += 4) {
      const [x1, y1] = project(segments[i], segments[i + 1]);
      const [x2, y2] = project(segments[i + 2], segments[i + 3]);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
}

/* ---------- Dock: tracing scrubber over the convergence curve ---------- */
// Layout of the "Grids traced" chart in the dock (viewBox 0 0 560 84).
const TRACE = { left: 20, right: 540, top: 10, bottom: 54, lo: 40, hi: 80 };

// Vertical scale for the chart: 40% at the baseline, 80% at the top. Every stop is
// labelled with its value, so the chart needs no y-axis of its own.
function drawTraceAxis(svg) {
  const { left, right, top, bottom, lo, hi } = TRACE;
  el(
    "line",
    { x1: left, x2: right, y1: bottom, y2: bottom, class: "conv-grid" },
    svg,
  );
  return (pct) => bottom - ((pct - lo) / (hi - lo)) * (bottom - top);
}

// What each tracing stage contains, in metres for the current cell size.
function traceStageDetail(count, stage) {
  if (stage === 0)
    return `${count} grids: A1 to A8, the curated positions in the Grid row. Click to draw only these.`;
  const side = Math.round(Math.sqrt(count));
  const step = S / side;
  const metres = (m) => F(Number(m.toFixed(m % 1 ? 1 : 0)));
  return `${F(count)} grids: a ${side} \u00d7 ${side} set of offsets, every ${metres(step)} m east and north (0 to ${metres(S - step)} m). Each set contains the smaller ones; click to draw only these.`;
}

function drawTrace() {
  const rows = convergenceRows;
  if (!rows || !rows.length) return;
  const svg = $("traceChart");
  const desc = $("traceDesc");
  svg.replaceChildren(desc);
  const { left, right, bottom } = TRACE;
  const logs = rows.map(([count]) => Math.log2(count));
  const [lo, hi] = [Math.min(...logs), Math.max(...logs)];
  const x = (count) =>
    left + 14 + ((Math.log2(count) - lo) / (hi - lo)) * (right - left - 28);
  const y = drawTraceAxis(svg);
  const policy = $("cutoffPolicy").value;
  const column = policy === "fixed" ? 2 : 1;
  for (const [col, cls] of [
    [3 - column, "conv-line"],
    [column, "conv-line active"],
  ]) {
    el(
      "polyline",
      {
        points: rows.map((row) => `${x(row[0])},${y(row[col])}`).join(" "),
        class: cls,
        ...(col === 2 ? { "stroke-dasharray": "4 3" } : {}),
      },
      svg,
    );
  }
  rows.forEach((row, stage) => {
    const on = stage === traceStage;
    const stop = el(
      "g",
      {
        class: "conv-stop" + (on ? " on" : ""),
        role: "button",
        tabindex: 0,
        "aria-pressed": String(on),
        // Starts with the visible text (value, then count) so speech and sight agree.
        "aria-label": `${row[column].toFixed(0)}% ${F(row[0])}: tracing ${F(row[0])} grids, ${row[column].toFixed(1)}% of sites ever flip`,
      },
      svg,
    );
    el(
      "rect",
      { x: x(row[0]) - 22, y: 0, width: 44, height: 84, fill: "transparent" },
      stop,
    );
    el(
      "circle",
      { cx: x(row[0]), cy: y(row[column]), r: on ? 5.5 : 4.5 },
      stop,
    );
    // Each stop carries its value, so the climb reads without the axis.
    el(
      "text",
      {
        x: x(row[0]),
        y: y(row[column]) - 10,
        "text-anchor": "middle",
        class: "conv-value",
        "aria-hidden": "true",
      },
      stop,
      row[column].toFixed(0) + "%",
    );
    el(
      "text",
      {
        x: x(row[0]),
        y: bottom + 22,
        "text-anchor": "middle",
        "aria-hidden": "true",
      },
      stop,
      F(row[0]),
    );
    stop.dataset.detail = traceStageDetail(row[0], stage);
    const choose = () => {
      traceStage = stage;
      if (layer !== "ensemble") setMapLayer("ensemble");
      map();
      drawTrace();
    };
    stop.addEventListener("click", choose);
    stop.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choose();
      }
    });
  });
  const current = rows[traceStage];
  $("traceStat").textContent =
    `${F(current[0])} grids: ${current[column].toFixed(0)}% of sites flip`;
  desc.textContent = `Tracing ${F(current[0])} grid positions. With the ${policy === "fixed" ? "fixed A1" : "recomputed"} cutoff, ${rows[0][column].toFixed(1)}% of the 420 common sites flip across ${rows[0][0]} grids and ${rows[rows.length - 1][column].toFixed(1)}% across ${F(rows[rows.length - 1][0])}.`;
  $("traceConfig").textContent = $("configLabel").textContent;
}

/* ---------- Wiring ---------- */
hooks.map.push(() => {
  if (layer === "ensemble") {
    const count = F(STAGE_COUNTS[traceStage]);
    $("coach").querySelector("strong").textContent =
      traceStage === 4
        ? `One city, ${count} grids.`
        : `One city, ${count} of 1,024 grids.`;
  }
  drawCloud();
});
hooks.convergence.push(drawTrace);
new ResizeObserver(() => drawCloud()).observe($("cloud").parentElement);
document.fonts?.ready.then(() => map());
drawTrace();
map();
