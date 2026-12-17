/* 3D waterline: every eligible grid cell over Brooklyn is a column whose height is
   its count (linear scale shared by the whole configuration). A translucent sheet
   sits at the active hotspot cutoff, so a hotspot is a column that rises through
   the water. Changing the grid position morphs the columns and moves the sheet.
   The 2D map stays the place for exact reading; this view shows the mechanism.

   Loaded as an ES module after the classic scripts; it reads their globals
   (D, k, site, S, cell, hot, render, map, THEME, ...). three.js is vendored in
   js/vendor (MIT), so the view works offline. Without WebGL it shows a notice. */
import * as THREE from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";

const container = $("waterline");
const button = $("waterline3d");
const UNIT = 100; // metres per scene unit
const MAX_HEIGHT = 70; // scene units for the configuration's largest count
const MAX_CELLS = 2500;
const reduceMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)",
).matches;

const [xmin, ymin, xmax, ymax] = D.bounds;
const cx = (xmin + xmax) / 2;
const cy = (ymin + ymax) / 2;
const toScene = (east, north, height = 0) =>
  new THREE.Vector3((east - cx) / UNIT, height, -(north - cy) / UNIT);

let renderer = null;
let visible = false;
let keepOnCase = false;

/* ---------- Scene ---------- */
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 1, 5000);
const HOME = {
  position: new THREE.Vector3(-118, 190, 205),
  target: new THREE.Vector3(6, 0, -4),
};
camera.position.copy(HOME.position);

scene.add(new THREE.HemisphereLight(0xdfe8ec, 0x1a2125, 1.35));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-120, 260, 90);
scene.add(sun);

// Land from the NYC DCP borough outline (same projected rings as the 2D map).
const landMaterial = new THREE.MeshStandardMaterial({
  color: THEME.land,
  roughness: 1,
});
const shoreMaterial = new THREE.LineBasicMaterial({
  color: THEME.muted,
  transparent: true,
  opacity: 0.55,
});
for (const polygon of geography.projectedRings) {
  const toShape = (ring, shape) => {
    ring.forEach(([x, y], i) => {
      const px = (x - cx) / UNIT;
      const py = (y - cy) / UNIT;
      i ? shape.lineTo(px, py) : shape.moveTo(px, py);
    });
    return shape;
  };
  const shape = toShape(polygon[0], new THREE.Shape());
  for (const hole of polygon.slice(1))
    shape.holes.push(toShape(hole, new THREE.Path()));
  const land = new THREE.Mesh(new THREE.ShapeGeometry(shape), landMaterial);
  land.rotation.x = -Math.PI / 2;
  scene.add(land);
  for (const ring of polygon) {
    const points = ring.map(([x, y]) => toScene(x, y, 0.15));
    scene.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
        shoreMaterial,
      ),
    );
  }
}

// Columns: one instanced box per eligible cell, base on the ground.
const box = new THREE.BoxGeometry(1, 1, 1);
box.translate(0, 0.5, 0);
const columns = new THREE.InstancedMesh(
  box,
  new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0 }),
  MAX_CELLS,
);
columns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
columns.count = 0;
scene.add(columns);
// Status, not magnitude, sets the color here (height already shows magnitude):
// hotspots are the lightest step, cells below the cutoff a mid slate.
const hotColor = new THREE.Color(THEME.ramp[5]);
const belowColor = new THREE.Color(THEME.ramp[1]);

// The waterline: a translucent sheet at the hotspot cutoff, with a bright rim.
const extentX = (xmax - xmin) / UNIT + 30;
const extentZ = (ymax - ymin) / UNIT + 30;
const water = new THREE.Mesh(
  new THREE.PlaneGeometry(extentX, extentZ),
  new THREE.MeshBasicMaterial({
    color: 0x4d86a3,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
);
water.rotation.x = -Math.PI / 2;
water.renderOrder = 2;
const rim = new THREE.LineLoop(
  new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-extentX / 2, 0, -extentZ / 2),
    new THREE.Vector3(extentX / 2, 0, -extentZ / 2),
    new THREE.Vector3(extentX / 2, 0, extentZ / 2),
    new THREE.Vector3(-extentX / 2, 0, extentZ / 2),
  ]),
  new THREE.LineBasicMaterial({
    color: 0xb9d3df,
    transparent: true,
    opacity: 0.8,
  }),
);
const waterGroup = new THREE.Group();
waterGroup.add(water, rim);
scene.add(waterGroup);

// A1 cell: dashed gold frame plus a faint gold ghost of its column.
// Current cell: solid teal frame. Both draw on top so they are never hidden.
const edges = new THREE.EdgesGeometry(box);
const a1Frame = new THREE.LineSegments(
  edges,
  new THREE.LineDashedMaterial({
    color: THEME.a1,
    dashSize: 1.6,
    gapSize: 1,
    depthTest: false,
  }),
);
const a1Ghost = new THREE.Mesh(
  box,
  new THREE.MeshBasicMaterial({
    color: THEME.a1,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  }),
);
const currentFrame = new THREE.LineSegments(
  edges,
  new THREE.LineBasicMaterial({ color: THEME.current, depthTest: false }),
);
// Square rings capping the A1 and current columns: visible from any angle.
function squareRing(color) {
  const outer = new THREE.Shape([
    new THREE.Vector2(-0.5, -0.5),
    new THREE.Vector2(0.5, -0.5),
    new THREE.Vector2(0.5, 0.5),
    new THREE.Vector2(-0.5, 0.5),
  ]);
  const inner = 0.34;
  outer.holes.push(
    new THREE.Path([
      new THREE.Vector2(-inner, -inner),
      new THREE.Vector2(-inner, inner),
      new THREE.Vector2(inner, inner),
      new THREE.Vector2(inner, -inner),
    ]),
  );
  const ring = new THREE.Mesh(
    new THREE.ShapeGeometry(outer),
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      depthTest: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  return ring;
}
// Water marks: a pale ring where each column breaks through the waterline.
const markGeometry = squareRing(0xffffff).geometry;
const waterMarks = new THREE.InstancedMesh(
  markGeometry,
  new THREE.MeshBasicMaterial({ color: 0xbfe0ee, side: THREE.DoubleSide }),
  MAX_CELLS,
);
waterMarks.count = 0;
scene.add(waterMarks);
const a1Cap = squareRing(THEME.a1);
const currentCap = squareRing(THEME.current);
for (const mark of [a1Frame, a1Ghost, currentFrame, a1Cap, currentCap]) {
  mark.renderOrder = 5;
  scene.add(mark);
}
const pin = new THREE.Group();
pin.add(
  new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0),
    ]),
    new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false }),
  ),
);
const pinHead = new THREE.Mesh(
  new THREE.SphereGeometry(1.1, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }),
);
pin.add(pinHead);
pin.renderOrder = 6;
scene.add(pin);

/* ---------- DOM overlay: labels, readout, controls ---------- */
const labelLayer = document.createElement("div");
labelLayer.className = "wl-labels";
const placeLabels = geography.labels.map((label) => {
  const node = document.createElement("span");
  node.className = "wl-label";
  node.textContent = label.name;
  labelLayer.append(node);
  return { node, xy: label.xy };
});
const cutoffLabel = document.createElement("span");
cutoffLabel.className = "wl-label cutoff";
labelLayer.append(cutoffLabel);

const overlay = document.createElement("div");
overlay.className = "wl-overlay";
const readout = document.createElement("div");
readout.className = "wl-readout";
readout.setAttribute("role", "status");
readout.setAttribute("aria-live", "polite");
const homeButton = document.createElement("button");
homeButton.type = "button";
homeButton.textContent = "Reset view";
const fullButton = document.createElement("button");
fullButton.type = "button";
fullButton.textContent = "Full screen";
fullButton.onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : container.requestFullscreen?.();
document.addEventListener("fullscreenchange", () => {
  fullButton.textContent = document.fullscreenElement
    ? "Exit full screen"
    : "Full screen";
});
const viewButtons = document.createElement("div");
viewButtons.className = "wl-buttons";
viewButtons.append(homeButton, fullButton);
overlay.append(readout, viewButtons);

/* ---------- State and animation ---------- */
let shown = []; // [{key, x, y, height, count}] currently drawn
let animation = null;
let waterHeight = 0;

function layout() {
  // Target columns for the current alignment and configuration.
  const state = D.states[k];
  const scale = MAX_HEIGHT / D.maxCount;
  return state.cells
    .filter((c) => c[2] >= 20)
    .map((c) => ({
      i: c[0],
      j: c[1],
      count: c[2],
      x: state.origin[0] + (c[0] + 0.5) * S,
      y: state.origin[1] + (c[1] + 0.5) * S,
      height: c[2] * scale,
      color: hot(k, c) ? hotColor : belowColor,
      hotspot: hot(k, c),
    }));
}

function heightAt(list, x, y) {
  // Height of the drawn column containing (x, y): where each new column grows from.
  const half = (list.size || S) / 2;
  for (const c of list) {
    if (Math.abs(c.x - x) <= half && Math.abs(c.y - y) <= half) return c.height;
  }
  return 0;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
function drawColumns(target, from, t) {
  const width = (S / UNIT) * 0.92;
  columns.count = target.length;
  target.forEach((c, index) => {
    const height = Math.max(0.05, from[index] + (c.height - from[index]) * t);
    matrix.compose(
      toScene(c.x, c.y),
      quaternion,
      new THREE.Vector3(width, height, width),
    );
    columns.setMatrixAt(index, matrix);
    columns.setColorAt(index, c.color);
  });
  columns.instanceMatrix.needsUpdate = true;
  drawWaterMarks(target, from, t);
  if (columns.instanceColor) columns.instanceColor.needsUpdate = true;
  columns.computeBoundingSphere();
}

const flat = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-Math.PI / 2, 0, 0),
);
function drawWaterMarks(target, from, t) {
  const width = (S / UNIT) * 0.92 * 1.06;
  let n = 0;
  target.forEach((c, index) => {
    const height = from[index] + (c.height - from[index]) * t;
    if (height <= waterHeight) return;
    matrix.compose(
      toScene(c.x, c.y, waterHeight + 0.05),
      flat,
      new THREE.Vector3(width, width, 1),
    );
    waterMarks.setMatrixAt(n++, matrix);
  });
  waterMarks.count = n;
  waterMarks.instanceMatrix.needsUpdate = true;
}

function placeFrame(frame, alignment, [i, j, count], cap) {
  const state = D.states[alignment];
  const x = state.origin[0] + (i + 0.5) * S;
  const y = state.origin[1] + (j + 0.5) * S;
  const height = Math.max(0.4, count * (MAX_HEIGHT / D.maxCount));
  const width = (S / UNIT) * 0.985;
  frame.position.copy(toScene(x, y));
  frame.scale.set(width, height, width);
  if (cap) {
    cap.position.copy(toScene(x, y, height + 0.05));
    cap.scale.set(width * 1.04, width * 1.04, 1);
  }
}

function update() {
  if (!renderer || !visible) return;
  const target = layout();
  target.size = S;
  const previous = shown;
  previous.size = shown.size;
  const from = target.map((c) => heightAt(previous, c.x, c.y));
  const cutoff = D.states[k].threshold * (MAX_HEIGHT / D.maxCount);
  const startWater = waterHeight;
  shown = target;

  placeFrame(a1Frame, 0, cell(0), a1Cap);
  a1Frame.computeLineDistances();
  placeFrame(a1Ghost, 0, cell(0));
  placeFrame(currentFrame, k, cell(k), currentCap);
  const top = Math.max(cell(0)[2], cell(k)[2]) * (MAX_HEIGHT / D.maxCount);
  pin.position.copy(toScene(site[0], site[1]));
  pin.children[0].scale.set(1, top + 12, 1);
  pinHead.position.set(0, top + 12, 0);

  const duration = reduceMotion || !previous.length ? 0 : 650;
  const start = performance.now();
  animation = (now) => {
    const raw = duration ? Math.min(1, (now - start) / duration) : 1;
    const t = raw < 0.5 ? 4 * raw ** 3 : 1 - (-2 * raw + 2) ** 3 / 2;
    waterHeight = startWater + (cutoff - startWater) * t;
    waterGroup.position.y = waterHeight;
    drawColumns(target, from, t);
    if (raw >= 1) animation = null;
  };
  writeReadout(target);
}

function writeReadout(target) {
  const unit = observationUnit();
  const [east, north] = EXP.offsets[k].map((v) => Math.round(v * S));
  const hotspots = target.filter((c) => c.hotspot).length;
  const policy =
    $("cutoffPolicy").value === "fixed" ? "fixed A1 cutoff" : "relative cutoff";
  const selected = cell(k);
  const status =
    selected[2] < 20
      ? "too few reports to classify"
      : hot(k, selected)
        ? "rises above the waterline: hotspot"
        : "below the waterline";
  readout.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = `${alignmentName(k)}: grid moved ${F(east)} m east, ${F(north)} m north`;
  const lines = [
    `Waterline at ${F(Math.round(D.states[k].threshold))} ${unit} (${policy}); ${hotspots} of ${target.length} cells are hotspots`,
    `Selected cell: ${F(selected[2])} ${unit}, ${status}`,
  ];
  readout.append(
    title,
    ...lines.map((text) =>
      Object.assign(document.createElement("div"), { textContent: text }),
    ),
  );
  cutoffLabel.textContent = `Hotspot cutoff: ${F(Math.round(D.states[k].threshold))} ${unit}`;
}

/* ---------- Render loop ---------- */
let controls = null;
const projected = new THREE.Vector3();
function placeLabel(node, point) {
  projected.copy(point).project(camera);
  const hidden =
    projected.z > 1 ||
    Math.abs(projected.x) > 1.05 ||
    Math.abs(projected.y) > 1.05;
  node.style.display = hidden ? "none" : "";
  if (hidden) return;
  node.style.left = ((projected.x + 1) / 2) * container.clientWidth + "px";
  node.style.top = ((1 - projected.y) / 2) * container.clientHeight + "px";
}
function frame(now) {
  if (!visible) return;
  requestAnimationFrame(frame);
  if (animation) animation(now);
  controls.update();
  renderer.render(scene, camera);
  for (const label of placeLabels)
    placeLabel(
      label.node,
      toScene(label.xy[0], label.xy[1], waterHeight + 0.5),
    );
  placeLabel(
    cutoffLabel,
    // Anchor the cutoff tag where the current column meets the water.
    new THREE.Vector3(
      currentFrame.position.x + currentFrame.scale.x / 2 + 1,
      waterHeight,
      currentFrame.position.z,
    ),
  );
}

function resize() {
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

/* ---------- Picking: hover readout and click to select ---------- */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
function pick(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(columns)[0];
  return hit ? shown[hit.instanceId] : null;
}

function init() {
  // Probe for WebGL first so a missing context gives a notice, not console errors.
  const probe = document.createElement("canvas");
  const supported = Boolean(
    probe.getContext("webgl2") || probe.getContext("webgl"),
  );
  try {
    renderer = supported
      ? new THREE.WebGLRenderer({ antialias: true, alpha: true })
      : null;
  } catch {
    renderer = null;
  }
  if (!renderer || !renderer.getContext()) {
    renderer = null;
    container.replaceChildren(
      make(
        "div",
        { className: "wl-fallback" },
        make(
          "div",
          {},
          make("p", {
            textContent:
              "The 3D waterline needs WebGL, which this browser isn't providing. The 2D map shows the same counts and hotspots.",
          }),
          make("p", {
            className: "wl-fallback-hint",
            textContent:
              "This usually means hardware acceleration is off. In Chrome, open Settings → System, turn on “Use graphics acceleration when available”, then relaunch Chrome.",
          }),
        ),
      ),
    );
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute(
    "aria-label",
    "3D columns of report counts per grid cell. The translucent sheet is the hotspot cutoff.",
  );
  container.append(renderer.domElement, labelLayer, overlay);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 60;
  controls.maxDistance = 900;
  controls.keys = {
    LEFT: "ArrowLeft",
    UP: "ArrowUp",
    RIGHT: "ArrowRight",
    BOTTOM: "ArrowDown",
  };
  controls.listenToKeyEvents(renderer.domElement);
  new ResizeObserver(resize).observe(container);

  let down = null;
  renderer.domElement.addEventListener(
    "pointerdown",
    (e) => (down = [e.clientX, e.clientY]),
  );
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5)
      return;
    const target = pick(e);
    if (!target) return;
    site = [target.x, target.y];
    render();
  });
  const details = $("markDetails");
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (e.buttons) return;
    const target = pick(e);
    if (!target || !details) {
      if (details) details.hidden = true;
      return;
    }
    details.textContent = `${F(target.count)} ${observationUnit()}: ${target.hotspot ? "Hotspot (above the waterline)" : "Below the cutoff"}`;
    details.hidden = false;
    details.style.left =
      Math.min(e.clientX + 12, window.innerWidth - details.offsetWidth - 12) +
      "px";
    details.style.top = e.clientY + 14 + "px";
  });
  renderer.domElement.addEventListener(
    "pointerleave",
    () => details && (details.hidden = true),
  );
  homeButton.onclick = () => {
    camera.position.copy(HOME.position);
    controls.target.copy(HOME.target);
  };
}

/* ---------- View switching (Map / 3D waterline / 3D cell pair) ---------- */
function show3D() {
  $("flatCity").click();
  $("map").setAttribute("hidden", "");
  for (const id of [
    "legend",
    "maphelp",
    "mapNavigation",
    "layerGroup",
    "cloud",
    "coach",
  ])
    $(id).hidden = true;
  container.hidden = false;
  $("flatCity").setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  if (!renderer && !container.childElementCount) init();
  visible = Boolean(renderer);
  // The key describes the 3D scene, so it stays hidden behind the WebGL notice.
  $("wlKey").hidden = !visible;
  if (visible) {
    resize();
    update();
    requestAnimationFrame(frame);
  }
}
function hide3D() {
  visible = false;
  container.hidden = true;
  $("wlKey").hidden = true;
  $("layerGroup").hidden = false;
  button.setAttribute("aria-pressed", "false");
}
hooks.showMap.push(hide3D);
button.onclick = show3D;

// Every linked change ends in map(); keep the 3D view in step with it.
hooks.map.push(update);
// Guided examples reset the workspace; stay in 3D if that is where the user was.
$("stories").addEventListener("click", () => (keepOnCase = visible), true);
hooks.reset.push(() => {
  if (keepOnCase) {
    keepOnCase = false;
    show3D();
  }
});
