// Delegation keeps the hover readout working when charts replace their SVG marks.
const markDetails = document.createElement("div");
markDetails.id = "markDetails";
markDetails.hidden = true;
markDetails.setAttribute("aria-hidden", "true");
document.body.append(markDetails);

for (const id of [
  "map",
  "offsetField",
  "offsetLandscape",
  "flow",
  "robChart",
  "traceDock",
  "layerGroup",
  "mapNavigation",
  "steps",
]) {
  const chart = $(id);
  chart.addEventListener("pointermove", (event) => {
    const mark = event.target.closest("[data-detail]");
    if (!mark) {
      markDetails.hidden = true;
      return;
    }
    markDetails.textContent = mark.dataset.detail;
    markDetails.hidden = false;
    const gap = 12;
    markDetails.style.left =
      Math.max(
        gap,
        Math.min(
          event.clientX + gap,
          window.innerWidth - markDetails.offsetWidth - gap,
        ),
      ) + "px";
    const below = event.clientY + gap;
    markDetails.style.top =
      (below + markDetails.offsetHeight + gap < window.innerHeight
        ? below
        : Math.max(gap, event.clientY - markDetails.offsetHeight - gap)) + "px";
  });
  for (const type of ["pointerleave", "pointerdown", "keydown"]) {
    chart.addEventListener(type, () => {
      markDetails.hidden = true;
    });
  }
}
window.addEventListener(
  "scroll",
  () => {
    markDetails.hidden = true;
  },
  true,
);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") markDetails.hidden = true;
});
