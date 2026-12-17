/* "Start here": a five-step guided path for first-time viewers.
   Each step puts the workspace into a known state, outlines the panel it talks
   about and says one thing. It opens by itself on a first visit (not inside the
   rehearsal player or under automation) and from the Start here button. */
const TOUR_SEEN_KEY = "shift-tour-seen";

function tallyVerdicts() {
  const tally = { always: 0, contested: 0, never: 0 };
  for (const t of A) tally[verdictClass(t[5])]++;
  return tally;
}

function tallyChanges() {
  const tally = { gained: 0, lost: 0, both: 0, neither: 0 };
  A.forEach((t, index) => tally[changeClass(index)]++);
  return tally;
}

function showLayer(name) {
  if (!$("waterline").hidden) $("flatCity").click();
  setMapLayer(name);
  map();
}

const TOUR_STEPS = [
  {
    title: "The answer first",
    focus: ["stage"],
    enter() {
      resetWorkspace();
      applyConfiguration();
      showLayer("robust");
    },
    text() {
      const t = tallyVerdicts();
      return `Each tile is one of ${F(A.length)} test sites. ${t.always} are hotspots under almost every grid, ${t.contested} depend on where the grid falls, and ${t.never} almost never are.`;
    },
  },
  {
    title: "The evidence",
    focus: ["stage", "traceDock"],
    enter() {
      showLayer("ensemble");
    },
    text() {
      const last = convergenceRows.at(-1);
      return `All ${F(last[0])} grid positions at once. Each faint line is one grid's hotspot edge; the glow is where the edges disagree. The curve below: ${last[1].toFixed(0)}% of sites flip under at least one grid.`;
    },
  },
  {
    title: "One place up close",
    focus: ["railRight"],
    enter() {
      $("stories").children[0].click();
    },
    text: () =>
      "Moving the grid 375 m takes Fort Greene's cell from 886 reports, less than half the 1,806 cutoff, to 4,621, a clear hotspot. The ribbons show which reports stayed, left and arrived.",
  },
  {
    title: "Which way sites flip",
    focus: ["stage"],
    enter() {
      showLayer("flips");
    },
    text() {
      const t = tallyChanges();
      return `Against A1, this grid makes ${t.gained} sites hotspots (blue) and drops ${t.lost} (magenta, striped). Drag the map to slide the grid and watch them change.`;
    },
  },
  {
    title: "What to do with it",
    focus: ["stage"],
    enter() {
      showLayer("robust");
    },
    text: () =>
      "Send inspectors first to sites that are hot under almost every grid. Treat contested sites as unconfirmed until they are checked address by address. Publish persistence alongside any hotspot map.",
  },
];

const tourPanel = make(
  "section",
  {
    id: "tourPanel",
    className: "tour",
    hidden: true,
  },
  make("p", { className: "tour-count", id: "tourCount" }),
  make("h2", { id: "tourTitle", tabIndex: -1 }),
  make("p", { id: "tourText", className: "tour-text" }),
  make(
    "div",
    { className: "tour-actions" },
    make("button", { type: "button", id: "tourBack", textContent: "Back" }),
    make("button", {
      type: "button",
      id: "tourNext",
      className: "primary",
      textContent: "Next",
    }),
    make("button", { type: "button", id: "tourClose", textContent: "Close" }),
  ),
);
tourPanel.setAttribute("role", "dialog");
tourPanel.setAttribute("aria-labelledby", "tourTitle");
tourPanel.setAttribute("aria-describedby", "tourText");
document.body.append(tourPanel);
document.querySelector(".rail-right").id ||= "railRight";

let tourStep = -1;

function clearTourFocus() {
  for (const node of document.querySelectorAll(".tour-focus"))
    node.classList.remove("tour-focus");
}

function showTourStep(index) {
  tourStep = index;
  const step = TOUR_STEPS[index];
  step.enter();
  clearTourFocus();
  for (const id of step.focus) $(id).classList.add("tour-focus");
  $("tourCount").textContent = `Step ${index + 1} of ${TOUR_STEPS.length}`;
  $("tourTitle").textContent = step.title;
  $("tourText").textContent = step.text();
  $("tourBack").disabled = index === 0;
  $("tourNext").textContent =
    index === TOUR_STEPS.length - 1 ? "Explore on your own" : "Next";
  tourPanel.hidden = false;
  $("tourTitle").focus();
}

function closeTour() {
  tourStep = -1;
  tourPanel.hidden = true;
  clearTourFocus();
  try {
    localStorage.setItem(TOUR_SEEN_KEY, "1");
  } catch {
    // Storage can be unavailable (private windows, sandboxed frames).
  }
  $("tourStart").focus();
}

$("tourStart").addEventListener("click", () => showTourStep(0));
$("tourBack").addEventListener("click", () => showTourStep(tourStep - 1));
$("tourNext").addEventListener("click", () =>
  tourStep === TOUR_STEPS.length - 1 ? closeTour() : showTourStep(tourStep + 1),
);
$("tourClose").addEventListener("click", closeTour);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && tourStep >= 0) closeTour();
});

// First visit only, and never under automation or inside the rehearsal player.
(() => {
  if (navigator.webdriver || window.top !== window) return;
  let seen = false;
  try {
    seen = localStorage.getItem(TOUR_SEEN_KEY) === "1";
  } catch {
    seen = true;
  }
  if (!seen) showTourStep(0);
})();
