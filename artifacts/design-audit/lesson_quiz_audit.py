from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/before"
EMAIL = "audit.student@example.test"
PASSWORD = "AuditPass!2026"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(f"{m.type}:{m.text}") if m.type in ("error",) else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror:{e}"))

    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(4000)

    page.goto(BASE + "/lesson/lesson-beun-python-m1-l1", wait_until="networkidle")
    page.wait_for_timeout(3000)
    page.screenshot(path=f"{OUT}/lesson-written-top.png")
    page.mouse.wheel(0, 2000)
    page.wait_for_timeout(1200)
    page.screenshot(path=f"{OUT}/lesson-written-mid.png")

    page.goto(BASE + "/quiz/quiz-beun-python-m1", wait_until="networkidle")
    page.wait_for_timeout(3000)
    page.screenshot(path=f"{OUT}/quiz-start.png")

    print("console:", errs[:10])
    browser.close()
