"""Run against the real local server. Set SHIFT_URL and SHIFT_CHROMIUM as needed."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("SHIFT_URL", "http://127.0.0.1:8000/")
output = Path(os.getenv("SHIFT_SCREENSHOTS", "/tmp/shift-screenshots"))
output.mkdir(parents=True, exist_ok=True)
widths = [
    ("desktop", 1440, 900),
    ("laptop", 1280, 800),
    ("tablet", 820, 1180),
    ("mobile", 390, 844),
]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.getenv("SHIFT_CHROMIUM"), args=["--disable-webgl"]
    )
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(error.stack))
    page.on(
        "console", lambda message: errors.append(message.text) if message.type == "error" else None
    )
    external = []

    def offline(route):
        external.append(route.request.url)
        route.abort()

    page.route(lambda candidate: not candidate.startswith(url), offline)
    page.goto(url)
    page.wait_for_function("window.SHIFT_READY === true")
    ready_ms = round(page.evaluate("performance.now()"))
    stats = page.locator("#fieldstats")
    value = stats.locator("strong")
    expect(stats).to_contain_text("70.24%")
    expect(value).to_have_text("21.90%")
    expect(stats).to_contain_text("92 of 420 sites switch hotspot status vs A1")
    expect(page.locator("#offsetField")).to_be_visible()
    expect(page.locator("#offsetLandscape")).to_be_hidden()
    expect(page.locator(".conv-stop")).to_have_count(5)
    page.locator('#offsetField rect[data-sample="0"]').hover()
    expect(page.locator("#markDetails")).to_have_text(
        "0.0 m east, 0.0 m north · 0.00%", timeout=500
    )
    page.keyboard.press("Escape")
    expect(page.locator("#markDetails")).to_be_hidden()
    # The verdict is the default layer; its coach links to the evidence (every grid).
    expect(page.locator("#robust")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#legend")).to_contain_text("Story site")
    page.locator("#coach .coach-link").click()
    expect(page.locator("#ensemble")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#cloud")).to_be_visible()
    expect(page.locator("#legend")).to_contain_text("no threshold")
    page.locator(".conv-stop").nth(1).hover()
    expect(page.locator("#markDetails")).to_contain_text("4 \u00d7 4 set of offsets", timeout=500)
    page.locator("#ensemble").hover()
    expect(page.locator("#markDetails")).to_contain_text("there is no threshold", timeout=500)
    expect(page.locator("#traceStat")).to_have_text("1,024 grids: 70% of sites flip")
    page.locator(".conv-stop").first.click()
    expect(page.locator("#traceStat")).to_have_text("8 grids: 47% of sites flip")
    expect(page.locator("#coach")).to_contain_text("8 of 1,024 grids")
    page.locator(".conv-stop").last.click()
    page.click("#counts")
    map_mark = page.locator("#map .map-cell").first
    detail = map_mark.get_attribute("data-detail")
    map_mark.hover()
    expect(page.locator("#markDetails")).to_have_text(detail, timeout=500)
    expect(map_mark).to_have_css("stroke", "rgb(236, 246, 242)")
    east = page.locator("#eastOffset")
    north = page.locator("#northOffset")
    for distance in ("421.9", "468.8", "515.6", "562.5", "609.4"):
        east.press("ArrowRight")
        expect(east).to_have_attribute("aria-valuetext", f"{distance} meters east")
        expect(north).to_have_attribute("aria-valuetext", "375.0 meters north")
    expect(value).to_have_text("26.43%")
    east.press("ArrowLeft")
    expect(value).to_have_text("26.90%")
    page.click("#reset")
    north.press("ArrowUp")
    expect(north).to_have_attribute("aria-valuetext", "421.9 meters north")
    expect(east).to_have_attribute("aria-valuetext", "375.0 meters east")
    page.click("#reset")
    page.get_by_role("button", name="A1", exact=True).click()
    expect(page.locator("#bN")).to_have_text("886")
    page.get_by_role("button", name="A2", exact=True).click()
    for key, expected in {
        "aN": "886",
        "bN": "4,621",
        "shared": "206",
        "leave": "680",
        "enter": "4,415",
    }.items():
        expect(page.locator(f"#{key}")).to_have_text(expected)
    expect(page.locator("#placeSummary")).to_contain_text("outside the 420")
    page.locator("#flow path[aria-label^='206 shared']").focus()
    expect(page.locator("#overlap")).to_be_visible()
    expect(page.locator("#flowDetail")).to_contain_text("206 shared reports")
    page.screenshot(path=output / "membership-overlap.png")
    map_view = page.locator("#map")
    map_zoom = page.locator("#mapZoom")
    overview = map_view.get_attribute("viewBox")
    map_zoom.press("Enter")
    expect(map_zoom).to_have_text("Zoom out")
    expect(map_zoom).to_be_focused()
    expect(page.locator("#mapZoomState")).to_have_text("Comparison close-up")
    selected_zoom = map_view.get_attribute("viewBox")
    assert float(selected_zoom.split()[2]) < float(overview.split()[2]) / 2
    expect(page.locator("#overlap")).to_be_visible()
    assert page.evaluate("""() => {
      const view = document.querySelector('#map').viewBox.baseVal;
      return [cellBounds(0, highlight.slice(0, 2)), cellBounds(k, highlight.slice(2, 4))]
        .every(([west, south, east, north]) => {
          const [left, top] = xy(west, north), [right, bottom] = xy(east, south);
          return left > view.x && right < view.x + view.width &&
            top > view.y && bottom < view.y + view.height;
        });
    }""")
    page.screenshot(path=output / "zoomed-membership.png")
    page.locator("#flow path[aria-label^='877 shared']").focus()
    assert map_view.get_attribute("viewBox") != selected_zoom
    expect(page.locator("#flowDetail")).to_contain_text("877 shared reports")
    map_zoom.click()
    expect(map_view).to_have_attribute("viewBox", overview)
    map_zoom.click()
    page.locator("#map").press("ArrowRight")
    expect(page.locator("#placeSummary")).to_contain_text("587,050 E")
    expect(map_zoom).to_have_text("Zoom out")
    page.click("#reset")
    expect(map_view).to_have_attribute("viewBox", overview)
    expect(page.locator("#map")).to_be_visible()
    expect(map_zoom).to_have_text("Zoom in")
    # Removed for simplicity: field reference, metric dropdown, 3D cell pair, weighting select.
    for removed in ("#setRef46", "#mode43", "#openCompare48", "select#weighting"):
        expect(page.locator(removed)).to_have_count(0)
    settings = page.locator("#experimentSettings")
    expect(page.locator("#gridSize")).to_be_hidden()
    settings.locator("summary").press("Enter")
    expect(page.locator("#gridSize")).to_be_visible()
    page.select_option("#cutoffPolicy", "fixed")
    expect(stats).to_contain_text("65.24%")
    page.select_option("#hotspotShare", "30")
    page.select_option("#gridSize", "1000")
    expect(page.locator("#configLabel")).to_contain_text("1 km grid, top 30%")
    settings.locator("summary").press("Enter")
    expect(page.locator("#gridSize")).to_be_hidden()
    page.click("#matrixMode")
    expect(page.locator("#exchangeMatrix button").first).to_be_visible()
    page.click("#fieldView")
    expect(page.locator("#offsetField")).to_be_visible()
    page.click("#landscapeView")
    expect(page.locator("#offsetLandscape .landscape-top")).to_have_count(1024)
    page.click("#reset")
    expect(page.locator("#offsetField")).to_be_visible()
    expect(page.locator("#offsetLandscape")).to_be_hidden()
    expect(page.locator("#flow")).to_be_visible()
    expect(value).to_have_text("21.90%")

    page.locator('#offsetField rect[data-sample="0"]').click()
    expect(value).to_have_text("0.00%")
    field = page.locator("#offsetField")
    field.press("ArrowLeft")
    expect(page.locator("#eastOffset")).to_have_value("31")
    field.press("ArrowDown")
    expect(page.locator("#northOffset")).to_have_value("31")
    field.press("ArrowRight")
    field.press("ArrowUp")
    expect(value).to_have_text("0.00%")
    page.click("#scopeLocal")
    page.locator("#map").click(position={"x": 16, "y": 16})
    expect(value).to_have_text("Ineligible")
    expect(page.locator("#placeSummary")).to_contain_text("outside the 420")

    cases = page.locator("#stories button")
    cases.nth(1).click()
    expect(page.locator("#placeSummary")).to_contain_text("1,024 of 1,024 grids")
    cases.nth(2).click()
    expect(page.locator("#placeSummary")).to_contain_text("516 of 1,024 grids")
    expect(page.locator("#entropy")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#aN")).to_have_text("2,107")
    expect(page.locator("#bN")).to_have_text("688")
    page.click("#scopeLocal")
    expect(page.locator("#offsetField [data-sample]")).to_have_count(1024)
    expect(value).to_have_text("Below cutoff")
    page.screenshot(path=output / "local-fingerprint.png")
    page.click("#findReversal")
    expect(value).to_have_text("Hotspot")
    expect(page.locator("#reversalNote")).to_contain_text("A2: 688 at cutoff 2,026.2")
    expect(page.locator("#reversalNote")).to_contain_text("Sample 340: 1,987 at cutoff 1,987")
    expect(page.locator("#membershipPair")).to_have_text("Where the reports went, A1 → Sample 340")
    page.click("#scopeBrooklyn")
    expect(page.locator("#offsetField")).to_be_visible()
    cases.nth(1).click()
    page.click("#scopeLocal")
    expect(page.locator("#findReversal")).to_be_disabled()
    expect(page.locator("#reversalNote")).to_contain_text("No eligible offset")
    cases.nth(2).click()
    page.locator("#map [data-site='593000,4501500']").click()
    expect(page.locator("#placeSummary")).to_contain_text("Brownsville")
    cases.nth(0).click()
    expect(page.locator("#fixedCutoffNote")).to_contain_text("also reverses")
    page.get_by_text("Exact membership table", exact=False).click()
    expect(page.locator("#table tr").first).to_be_visible()
    page.get_by_text("Exact membership table", exact=False).click()
    page.click("#experimentSettings summary")
    page.get_by_role(
        "button", name="Unique coordinates · 1 km grid · top 20%: 41.43% unstable"
    ).click()
    expect(stats).to_contain_text("41.43%")
    expect(page.locator("#configLabel")).to_contain_text("unique coordinates")
    page.keyboard.press("Escape")
    expect(page.locator("#gridSize")).to_be_hidden()
    page.click("#reset")
    expect(page.locator("#configLabel")).not_to_contain_text("unique coordinates")
    # Dragging the map slides the grid.
    page.click("#counts")
    before = page.evaluate("k")
    box = page.locator("#map").bounding_box()
    page.mouse.move(box["x"] + box["width"] * 0.62, box["y"] + box["height"] * 0.55)
    page.mouse.down()
    page.mouse.move(
        box["x"] + box["width"] * 0.62 + 90, box["y"] + box["height"] * 0.55 - 30, steps=6
    )
    page.mouse.up()
    page.wait_for_function(f"k !== {before}")
    page.click("#robust")
    expect(page.locator("#legend")).to_contain_text("Contested")
    page.click("#reset")
    # Change vs A1 at the default grid (A2): 41 sites gained, 51 lost, 92 in all.
    page.click("#flips")
    expect(page.locator("#legend")).to_contain_text("Became a hotspot (41)")
    expect(page.locator("#legend")).to_contain_text("No longer a hotspot (51)")
    page.click("#reset")
    # A1 to A8 explain their offsets on hover.
    page.locator("#steps button").nth(1).hover()
    expect(page.locator("#markDetails")).to_contain_text("375 m east, 375 m north", timeout=500)
    # The guided path: five steps, ending on what to do with the result.
    page.click("#tourStart")
    expect(page.locator("#tourPanel")).to_be_visible()
    expect(page.locator("#tourText")).to_contain_text("63 are hotspots under almost every grid")
    for _ in range(3):
        page.click("#tourNext")
    expect(page.locator("#tourText")).to_contain_text("makes 41 sites hotspots")
    page.click("#tourNext")
    expect(page.locator("#tourText")).to_contain_text("Send inspectors first")
    page.keyboard.press("Escape")
    expect(page.locator("#tourPanel")).to_be_hidden()
    page.click("#reset")

    # With WebGL disabled, the 3D waterline explains itself and the 2D map still works.
    page.click("#waterline3d")
    expect(page.locator("#waterline")).to_contain_text("needs WebGL")
    expect(page.locator("#map")).to_be_hidden()
    page.click("#flatCity")
    expect(page.locator("#map")).to_be_visible()
    expect(page.locator("#waterline")).to_be_hidden()

    for name, width, height in widths:
        page.set_viewport_size({"width": width, "height": height})
        page.evaluate("window.scrollTo(0, 0)")
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth"), name
        page.screenshot(path=output / f"{name}.png", full_page=name != "desktop")
    # Use real keyboard navigation from the alignment shortcuts to the result.
    a1 = page.get_by_role("button", name="A1", exact=True)
    a2 = page.get_by_role("button", name="A2", exact=True)
    a1.focus()
    page.keyboard.press("Enter")
    page.keyboard.press("Tab")
    expect(a2).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.locator("#bN")).to_have_text("4,621")
    page.locator("#flow path[aria-label^='206 shared']").focus()
    page.keyboard.press("Enter")
    expect(page.locator("#flowDetail")).to_contain_text("206 shared reports")
    page.locator(".fieldpanel .compact-view-nav a[href='#headline']").click()
    expect(page.locator("#headline")).to_be_in_viewport()
    page.get_by_role("link", name="Back to map", exact=True).click()
    mobile_overview = map_view.get_attribute("viewBox")
    map_zoom.press("Enter")
    expect(map_zoom).to_be_focused()
    assert map_view.get_attribute("viewBox") != mobile_overview
    expect(page.locator("#mapNavigation")).to_match_aria_snapshot("""
      - button "Zoom out"
      - status: Comparison close-up
    """)
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    map_zoom.press("Enter")
    expect(map_view).to_have_attribute("viewBox", mobile_overview)
    assert not external, external
    assert not errors, errors
    print(
        f"Chromium {browser.version}: linked views passed offline,",
        "no console errors or external requests",
    )
    print("Readiness (ms):", ready_ms)
    browser.close()
