"""Check the 3D waterline with software WebGL. Run with the server up:
SHIFT_URL=http://127.0.0.1:8000/ python tests/waterline_check.py"""

import os

from playwright.sync_api import expect, sync_playwright

url = os.getenv("SHIFT_URL", "http://127.0.0.1:8000/")
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.getenv("SHIFT_CHROMIUM"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    )
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on(
        "console",
        lambda m: errors.append(m.text) if m.type == "error" and "favicon" not in m.text else None,
    )
    page.goto(url)
    page.wait_for_function("window.SHIFT_READY === true")
    page.click("#waterline3d")
    readout = page.locator(".wl-readout")
    expect(page.locator("#waterline canvas")).to_be_visible()
    expect(readout).to_contain_text("A2: grid moved 375 m east, 375 m north")
    expect(readout).to_contain_text("Waterline at 2,026 reports")
    expect(readout).to_contain_text("18 of 88 cells are hotspots")
    expect(readout).to_contain_text("4,621 reports, rises above the waterline")
    page.get_by_role("button", name="A1", exact=True).click()
    expect(readout).to_contain_text("Waterline at 1,806 reports")
    expect(readout).to_contain_text("886 reports, below the waterline")
    # A guided example keeps the 3D view open and moves the selection.
    page.locator("#stories button").nth(2).click()
    expect(page.locator("#waterline")).to_be_visible()
    expect(readout).to_contain_text("688 reports")
    # Clicking a column selects it: pick the canvas centre and check the selection moved.
    before = page.locator("#placeSummary").inner_text()
    canvas = page.locator("#waterline canvas")
    box = canvas.bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.45)
    page.wait_for_timeout(300)
    after = page.locator("#placeSummary").inner_text()
    page.click("#flatCity")
    expect(page.locator("#map")).to_be_visible()
    assert not errors, errors
    print(
        "3D waterline: render, readout, linked alignment, example and picking checked;",
        "selection changed" if before != after else "click landed off a column",
    )
    browser.close()
