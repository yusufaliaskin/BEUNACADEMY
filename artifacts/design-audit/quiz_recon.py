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

    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(3800)

    page.goto(BASE + "/quiz/quiz-beun-python-m1", wait_until="networkidle")
    page.wait_for_timeout(2000)
    page.get_by_test_id("quiz-start-btn").click()
    page.wait_for_timeout(2200)
    page.screenshot(path=f"{OUT}/quiz-q1.png")

    labels = page.evaluate("""() => [...document.querySelectorAll('button, [role=radio], [role=checkbox]')]
        .map(e => ({ tid: e.getAttribute('data-testid'), al: e.getAttribute('aria-label'), txt: (e.textContent||'').slice(0,40) }))
        .filter(x => x.tid || x.al).slice(0, 20)""")
    print(json.dumps(labels, ensure_ascii=True)[:2500])
    print("console:", errs[:6])
    browser.close()
