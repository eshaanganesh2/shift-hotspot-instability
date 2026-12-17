// Isometric projection of the 32 x 32 offset field. Elevation is the share of
// sites that switch hotspot status, scaled so `ceiling` reaches the top of the axis.
function landscapeProjection(values) {
  const peak = Math.max(...values);
  // Round up to a labelled 10-point interval. Elevation and axis share this scale.
  const ceiling = Math.max(10, Math.ceil(peak / 10) * 10);
  const project = (east, north, value = 0) => [
    200 + (east - north) * 4.9,
    252 - (east + north) * 2.35 - (value * 91) / ceiling,
  ];
  const points = (vertices) =>
    vertices.map((coords) => project(...coords).join(",")).join(" ");
  return { ceiling, project, points };
}

function landscapeLine(from, to, attrs, parent) {
  return el(
    "line",
    { x1: from[0], y1: from[1], x2: to[0], y2: to[1], ...attrs },
    parent,
  );
}

// Floor of the field plus the dashed elevation ticks on its back edge.
function drawLandscapeFrame(root, { ceiling, project, points }) {
  const n = EXP.n;
  const grid = el("g", { class: "landscape-frame" }, root);
  el(
    "polygon",
    {
      points: points([
        [0, 0],
        [n, 0],
        [n, n],
        [0, n],
      ]),
      fill: THEME.land,
      stroke: THEME.lineStrong,
    },
    grid,
  );
  for (let tick = 0; tick <= ceiling; tick += ceiling / 2) {
    const start = project(0, n, tick);
    landscapeLine(
      start,
      project(n, n, tick),
      { stroke: THEME.lineStrong, "stroke-dasharray": "3 4" },
      grid,
    );
    el(
      "text",
      { x: start[0] - 5, y: start[1] + 4, "text-anchor": "end" },
      grid,
      tick + "%",
    );
  }
  landscapeLine(
    project(0, n),
    project(0, n, ceiling),
    { stroke: THEME.faint },
    grid,
  );
}

// One column of the field: two shaded sides (when raised) and a clickable top.
function drawLandscapeTile(tiles, { points }, values, east, north) {
  const n = EXP.n;
  const sample = EXP.lookup[north * n + east];
  const value = values[sample];
  const x = east + 0.06,
    y = north + 0.06,
    xx = east + 0.94,
    yy = north + 0.94;
  const color = disagreementColor(value);
  const tile = el(
    "g",
    { class: "landscape-tile", "data-sample": sample },
    tiles,
  );
  if (value > 0) {
    el(
      "polygon",
      {
        points: points([
          [x, y],
          [xx, y],
          [xx, y, value],
          [x, y, value],
        ]),
        fill: color,
        "fill-opacity": 0.45,
        class: "landscape-side",
      },
      tile,
    );
    el(
      "polygon",
      {
        points: points([
          [x, y],
          [x, yy],
          [x, yy, value],
          [x, y, value],
        ]),
        fill: color,
        "fill-opacity": 0.27,
        class: "landscape-side",
      },
      tile,
    );
  }
  el(
    "polygon",
    {
      points: points([
        [x, y, value],
        [xx, y, value],
        [xx, yy, value],
        [x, yy, value],
      ]),
      fill: color,
      class: "landscape-top",
    },
    tile,
  );
  tile.dataset.detail = `${((east * S) / n).toFixed(1)} m east, ${((north * S) / n).toFixed(1)} m north · ${value.toFixed(2)}%`;
}

function drawLandscapeTiles(root, projection, values) {
  const n = EXP.n;
  const tiles = el("g", {}, root);
  // Painter order prioritizes nearby columns. Every top is one discrete sample.
  for (let depth = 2 * (n - 1); depth >= 0; depth--) {
    for (
      let east = Math.max(0, depth - n + 1);
      east <= Math.min(n - 1, depth);
      east++
    ) {
      drawLandscapeTile(tiles, projection, values, east, depth - east);
    }
  }
}

// Pin standing on one sample's column (A1 in gold, the current grid in teal).
function drawLandscapeMarker(root, { project }, values, sample, label, accent) {
  const n = EXP.n;
  const [east, north] = EXP.offsets[sample].map((v) => v * n + 0.5);
  const [x, y] = project(east, north, values[sample]);
  const g = el(
    "g",
    { class: "landscape-marker", "pointer-events": "none" },
    root,
  );
  landscapeLine(
    [x, y],
    [x, y - 15],
    { stroke: accent, "stroke-width": 1.5 },
    g,
  );
  el(
    "circle",
    {
      cx: x,
      cy: y,
      r: 4,
      fill: accent,
      stroke: THEME.halo,
      "stroke-width": 1.5,
    },
    g,
  );
  el("text", { x, y: y - 19, "text-anchor": "middle", fill: accent }, g, label);
}

function drawLandscapeAxes(root, { project }) {
  const n = EXP.n;
  for (const [east, north, label] of [
    [n, 0, "East offset"],
    [0, n, "North offset"],
  ]) {
    const [x, y] = project(east, north);
    el(
      "text",
      { x, y: y + 22, class: "landscape-label", "text-anchor": "middle" },
      root,
      label,
    );
    el(
      "text",
      { x, y: y + 36, class: "landscape-label", "text-anchor": "middle" },
      root,
      "< " + F(S) + " m",
    );
  }
  const [originX, originY] = project(0, 0);
  el(
    "text",
    {
      x: originX,
      y: originY + 18,
      class: "landscape-label",
      "text-anchor": "middle",
    },
    root,
    "0 m",
  );
}

function drawLandscape(values) {
  const root = $("offsetLandscape");
  root.replaceChildren();
  const projection = landscapeProjection(values);
  drawLandscapeFrame(root, projection);
  drawLandscapeTiles(root, projection, values);
  // Gold marks A1 (the original grid); teal marks the current alignment.
  if (k !== 0) drawLandscapeMarker(root, projection, values, 0, "A1", THEME.a1);
  drawLandscapeMarker(
    root,
    projection,
    values,
    k,
    k < 8 ? "A" + (k + 1) : "Current",
    THEME.current,
  );
  drawLandscapeAxes(root, projection);
}

$("offsetLandscape").onclick = (event) => {
  const tile = event.target.closest("[data-sample]");
  if (!tile) return;
  k = Number(tile.dataset.sample);
  render();
};
