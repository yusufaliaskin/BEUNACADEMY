from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 768, "height": 1024}, is_mobile=False)
    page = ctx.new_page()
    page.goto(BASE + "/home", wait_until="networkidle")
    page.wait_for_timeout(2800)
    page.screenshot(path=f"{OUT}/w768-home.png")
    page.goto(BASE + "/explore", wait_until="networkidle")
    page.wait_for_timeout(2200)
    page.screenshot(path=f"{OUT}/w768-explore.png")
    print("ok")
    browser.close()
