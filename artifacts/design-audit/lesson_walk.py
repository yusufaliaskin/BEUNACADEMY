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
    page.on("console", lambda m: errs.append(f"{m.type}:{m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror:{e}"))

    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(4000)

    page.goto(BASE + "/course/course-beun-python-101/curriculum", wait_until="networkidle")
    page.wait_for_timeout(2500)
    page.get_by_text("Python Nasıl Çalışır ve İlk Betik").first.click()
    page.wait_for_timeout(3500)
    print("lesson url:", page.url)
    page.screenshot(path=f"{OUT}/lesson-open-top.png")
    page.mouse.wheel(0, 1600)
    page.wait_for_timeout(1200)
    page.screenshot(path=f"{OUT}/lesson-open-mid.png")
    page.mouse.wheel(0, 1600)
    page.wait_for_timeout(1200)
    page.screenshot(path=f"{OUT}/lesson-open-low.png")

    print("console:", errs[:12])
    browser.close()
