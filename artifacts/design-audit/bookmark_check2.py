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
    pg.get_by_role("button", name="Giriş Yap").click(); pg.wait_for_timeout(3500)
    pg.goto("http://localhost:18081/course/course-beun-python-101", wait_until="networkidle"); pg.wait_for_timeout(2200)
    btn = pg.get_by_test_id("course-bookmark-button")
    print("bookmark btn:", btn.count())
    if btn.count():
        btn.first.click(); pg.wait_for_timeout(1500)
        pg.screenshot(path=f"{OUT}/course-bookmarked.png")
        pg.reload(wait_until="networkidle"); pg.wait_for_timeout(2000)
        label = pg.get_by_test_id("course-bookmark-button").first.get_attribute("aria-label")
        print("after reload label:", label)
        pg.goto("http://localhost:18081/saved", wait_until="networkidle"); pg.wait_for_timeout(2000)
        pg.screenshot(path=f"{OUT}/saved-with-bookmark.png")
        print("saved:", pg.inner_text("body")[:140].encode("ascii","replace").decode().replace("\n"," / "))
    print("console:", errs[:5])
    b.close()
