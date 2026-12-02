from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.goto(BASE + "/home", wait_until="commit")
    page.wait_for_selector('[data-testid="brand-intro"]', state="attached", timeout=30000)
    page.wait_for_timeout(350)
    page.screenshot(path=f"{OUT}/intro-t350.png")
    page.wait_for_timeout(500)
    page.screenshot(path=f"{OUT}/intro-t850.png")
    page.wait_for_timeout(400)
    page.screenshot(path=f"{OUT}/intro-t1250.png")
    print("captured")
    browser.close()
