import json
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

    # reset theme to system
    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(4000)
    page.goto(BASE + "/settings", wait_until="networkidle")
    page.wait_for_timeout(1500)
    page.get_by_role("tab", name="Sistem").click()
    page.wait_for_timeout(1200)

    # splash frames (fresh process -> intro replays)
    page.goto(BASE + "/home", wait_until="domcontentloaded")
    page.wait_for_timeout(300)
    page.screenshot(path=f"{OUT}/intro-300ms.png")
    page.wait_for_timeout(500)
    page.screenshot(path=f"{OUT}/intro-800ms.png")
    page.wait_for_timeout(2500)

    for path, name in [("/home", "home-390"), ("/explore", "explore"), ("/search", "search"),
                       ("/my-learning", "my-learning-auth"), ("/profile", "profile-auth"),
                       ("/settings", "settings-auth")]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(3000)  # let any intro finish
        page.screenshot(path=f"{OUT}/{name}.png")

    # guest captures in a fresh context (no cookies)
    gctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    g = gctx.new_page()
    for path, name in [("/onboarding", "onboarding"), ("/login", "login")]:
        g.goto(BASE + path, wait_until="networkidle")
        g.wait_for_timeout(3000)
        g.screenshot(path=f"{OUT}/{name}-390.png")

    print("console errors:", errs[:8])
    browser.close()
