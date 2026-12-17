function drawMatrix() {
  let a = cell(0),
    b = cell(k),
    edges = D.transitions[k].filter((e) => same(e, a) || same(e.slice(2), b)),
    order = (a, b) => b[1] - a[1] || a[0] - b[0],
    keys = (start) =>
      [
        ...new Map(
          edges.map((e) => [
            e.slice(start, start + 2).join(","),
            e.slice(start, start + 2),
          ]),
        ).values(),
      ].sort(order),
    left = keys(0),
    right = keys(2),
    t = $("exchangeMatrix");
  t.replaceChildren();
  let head = t.createTHead().insertRow();
  function th(row, txt, scope) {
    let e = document.createElement("th");
    e.scope = scope;
    e.textContent = txt;
    row.append(e);
  }
  th(head, "A / B", "col");
  right.forEach((v) => th(head, v.join(","), "col"));
  let body = t.createTBody(),
    max = Math.max(1, ...edges.map((e) => e[4]));
  for (let l of left) {
    let row = body.insertRow();
    th(row, l.join(","), "row");
    for (let r of right) {
      let td = row.insertCell(),
        e = edges.find((e) => same(e, l) && same(e.slice(2), r));
      if (!e) {
        td.textContent = "—";
        td.setAttribute("aria-label", "No displayed exchange");
        continue;
      }
      let btn = document.createElement("button");
      btn.textContent = F(e[4]);
      btn.style.background = `color-mix(in srgb, ${THEME.retained} ${Math.round(8 + (50 * e[4]) / max)}%, transparent)`;
      if (e[4] / max > 0.45) btn.style.color = THEME.halo;
      btn.setAttribute(
        "aria-label",
        `${F(e[4])} observations: original ${l.join(",")} to shifted ${r.join(",")}`,
      );
      let act = () => selectMembership(e);
      btn.onfocus = btn.onmouseenter = btn.onclick = act;
      td.append(btn);
    }
  }
}
hooks.render.push(drawMatrix);
for (let id of ["ribbons", "matrixMode"])
  $(id).onclick = () => {
    let m = id === "matrixMode";
    $("matrixWrap").hidden = !m;
    $("flow").setAttribute("aria-hidden", m);
    $("flow").toggleAttribute("hidden", m);
    $("ribbons").setAttribute("aria-pressed", !m);
    $("matrixMode").setAttribute("aria-pressed", m);
    $("flowDetail").textContent = m
      ? "Rows: A1 cells. Columns: current cells. Values: shared reports (a dash is a pair outside this exchange). Select one to see it on the map."
      : "Focus a ribbon to highlight its source and destination.";
  };
