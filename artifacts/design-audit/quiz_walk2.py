import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "audit.student@example.test"
PASSWORD = "AuditPass!2026"

OPTION_SEL = ', '.join(
    f'[data-testid^="{p}"]:visible'
    for p in ('single-option', 'multi-option', 'boolean-option', 'fill-blank')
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
    start = page.get_by_test_id("quiz-start-btn")
    if start.count():
        start.click()
        page.wait_for_timeout(1800)

    for step in range(1, 8):
        # ordering
        if page.locator('[data-testid^="ordering-move-down"]:visible').count():
            page.locator('[data-testid^="ordering-move-down"]:visible').first.click()
            page.wait_for_timeout(400)
            confirm = page.locator('[data-testid^="ordering-confirm"]:visible')
            if confirm.count():
                confirm.first.click()
                page.wait_for_timeout(500)
        # image
        elif page.locator('[data-testid^="image-a11y-region"]:visible').count():
            page.locator('[data-testid^="image-a11y-region"]:visible').first.click()
            page.wait_for_timeout(500)
        else:
            opts = page.locator(OPTION_SEL)
            if opts.count():
                opts.first.click()
                page.wait_for_timeout(500)
        page.screenshot(path=f"{OUT}/quiz2-step{step}.png")

        nxt = page.get_by_test_id("quiz-next-btn")
        submit = page.get_by_test_id("quiz-submit-btn")
        if nxt.count() and nxt.is_visible() and nxt.is_enabled():
            nxt.click()
            page.wait_for_timeout(1100)
            continue
        if submit.count() and submit.is_enabled():
            submit.click()
            page.wait_for_timeout(1200)
            break
        page.wait_for_timeout(600)

    page.screenshot(path=f"{OUT}/quiz2-before-submit.png")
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
    page.screenshot(path=f"{OUT}/quiz2-result.png", full_page=True)
    print("url:", page.url)
    print("body:", page.inner_text("body")[:260].encode("ascii", "replace").decode())

    # practice entry
    for name in ["Yanlışları Tekrar Çöz", "Yanlışları tekrar çöz"]:
        btn = page.get_by_role("button", name=name)
        if btn.count():
            btn.first.click()
            page.wait_for_timeout(2600)
            page.screenshot(path=f"{OUT}/quiz2-practice.png", full_page=True)
            print("practice url:", page.url)
            break

    print("console:", errs[:8])
    browser.close()
