from playwright.sync_api import sync_playwright
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = c.new_page()
    errs = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto("http://localhost:18081/login", wait_until="networkidle")
    pg.get_by_placeholder("ornek@beun.edu.tr").fill("audit2.student@example.test")
    pg.locator('input[type="password"]').first.fill("AuditPass!2026")
    pg.get_by_role("button", name="Giris Yap") if False else pg.get_by_role("button", name="Giriş Yap").click()
    pg.wait_for_timeout(3600)

    pg.goto("http://localhost:18081/course/course-beun-python-101/curriculum", wait_until="networkidle")
    pg.wait_for_timeout(2200)
    header = pg.locator('[data-testid$="-header"]').first
    header.click()
    pg.wait_for_timeout(350)
    pg.screenshot(path=f"{OUT}/accordion-collapsing.png")
    header.click()
    pg.wait_for_timeout(120)
    pg.screenshot(path=f"{OUT}/accordion-expanding.png")
    pg.wait_for_timeout(600)

    pg.goto("http://localhost:18081/quiz/quiz-beun-python-m1", wait_until="networkidle")
    pg.wait_for_timeout(1600)
    st = pg.get_by_test_id("quiz-start-btn")
    if st.count():
        st.click()
        pg.wait_for_timeout(1500)
    pg.locator('[data-testid^="single-option"]:visible').first.click()
    pg.wait_for_timeout(350)
    pg.get_by_test_id("quiz-next-btn").click()
    pg.wait_for_timeout(70)
    pg.screenshot(path=f"{OUT}/quiz-transition-70.png")
    pg.wait_for_timeout(450)
    pg.screenshot(path=f"{OUT}/quiz-transition-settled.png")
    print("console:", errs[:5])
    b.close()
