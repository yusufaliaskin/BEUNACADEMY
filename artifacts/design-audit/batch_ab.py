from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "audit.student@example.test"
PASSWORD = "AuditPass!2026"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))

    # guest onboarding
    gctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    g = gctx.new_page()
    g.goto(BASE + "/onboarding", wait_until="networkidle")
    g.wait_for_timeout(2600)
    g.screenshot(path=f"{OUT}/v2-onboarding-390.png")
    g.set_viewport_size({"width": 320, "height": 568})
    g.wait_for_timeout(900)
    g.screenshot(path=f"{OUT}/v2-onboarding-320.png")

    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(3800)

    for path, name in [("/explore", "v2-explore"), ("/course/course-beun-python-101/curriculum", "v2-curriculum"), ("/settings", "v2-settings")]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(2600)
        page.screenshot(path=f"{OUT}/{name}.png")

    # recent search persistence: search, then reload
    page.goto(BASE + "/search", wait_until="networkidle")
    page.wait_for_timeout(1500)
    page.get_by_test_id("search-input").fill("python")
    page.wait_for_timeout(2200)
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(2400)
    page.screenshot(path=f"{OUT}/v2-search-recent.png")

    print("console:", errs[:8])
    browser.close()
