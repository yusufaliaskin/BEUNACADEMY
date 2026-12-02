from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "audit.student@example.test"
PASSWORD = "AuditPass!2026"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 320, "height": 568}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(4000)
    for path, name in [("/my-learning", "w320-my-learning"), ("/home", "w320-home"), ("/settings", "w320-settings")]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(2600)
        page.screenshot(path=f"{OUT}/{name}.png")
        # detect horizontal overflow
        ov = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })")
        print(name, ov)
    browser.close()
