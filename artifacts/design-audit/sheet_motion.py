from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))

    page.goto(BASE + "/explore", wait_until="networkidle")
    page.wait_for_timeout(2200)

    # open filter sheet
    page.get_by_role("button", name="Filtrele").first.click()
    page.wait_for_timeout(160)
    page.screenshot(path=f"{OUT}/sheet-open-160.png")
    page.wait_for_timeout(700)
    page.screenshot(path=f"{OUT}/sheet-open-settled.png")

    # drag handle down partially
    handle = page.locator('[data-testid="explore-filter-sheet"]').first
    box = handle.bounding_box()
    print("sheet box:", box)
    if box:
        x = box["x"] + box["width"] / 2
        y = box["y"] + 18
        page.mouse.move(x, y)
        page.mouse.down()
        for i in range(10):
            page.mouse.move(x, y + (i + 1) * 12)
            page.wait_for_timeout(28)
        page.screenshot(path=f"{OUT}/sheet-drag-mid.png")
        page.mouse.up()
        page.wait_for_timeout(700)
        page.screenshot(path=f"{OUT}/sheet-after-drag-release.png")

    # open + close rapidly
    opener = page.get_by_role("button", name="Filtrele").first
    if opener.count():
        opener.click()
        page.wait_for_timeout(90)
        page.keyboard.press("Escape")
        page.wait_for_timeout(600)
        page.screenshot(path=f"{OUT}/sheet-rapid-close.png")

    print("console:", errs[:8])
    browser.close()
