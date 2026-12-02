import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "audit.student@example.test"
PASSWORD = "AuditPass!2026"

OPTION_SEL = ', '.join(
    f'[data-testid^="{p}"]:visible'
    for p in ('single-option', 'multi-option', 'boolean-option', 'fill-blank', 'order-item', 'match-item', 'image-option')
)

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
    page.wait_for_timeout(1600)
    page.get_by_test_id("quiz-start-btn").click()
    page.wait_for_timeout(2000)

    for step in range(1, 7):
        options = page.locator(OPTION_SEL)
        count = options.count()
        picked = None
        for i in range(count):
            el = options.nth(i)
            try:
                el.click(timeout=2500)
                picked = el.get_attribute('data-testid')
                break
            except Exception:
                continue
        page.wait_for_timeout(900)
        page.screenshot(path=f"{OUT}/quiz-step{step}.png")
        print(f"step {step}: options={count} picked={picked}")
        nxt = page.get_by_test_id("quiz-next-btn")
        submit = page.get_by_test_id("quiz-submit-btn")
        if nxt.count() and nxt.is_visible() and nxt.is_enabled():
            nxt.click()
            page.wait_for_timeout(1000)
            continue
        if submit.count() and submit.is_enabled():
            submit.click()
            page.wait_for_timeout(2500)
            break
        # nothing else, stop
        break

    page.screenshot(path=f"{OUT}/quiz-submit-state.png")
    # confirm dialog
    for name in ["Gönder", "Onayla", "Evet", "Gönder ve bitir"]:
        btn = page.get_by_role("button", name=name, exact=True)
        if btn.count():
            try:
                btn.first.click(timeout=2500)
                page.wait_for_timeout(3000)
                break
            except Exception:
                pass
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/quiz-result.png")
    txt = page.inner_text("body")[:400].encode("ascii", "replace").decode()
    print("url:", page.url)
    print("body:", txt)
    print("console:", errs[:8])
    browser.close()
