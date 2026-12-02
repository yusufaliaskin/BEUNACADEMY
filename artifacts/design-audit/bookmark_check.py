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
    pg.goto("http://localhost:18081/explore", wait_until="networkidle"); pg.wait_for_timeout(2200)
    ids = pg.evaluate("() => [...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')).filter(t=>/bookmark/i.test(t)).slice(0,6)")
    print("bookmark ids:", ids)
    if ids:
        pg.get_by_test_id(ids[0]).click(); pg.wait_for_timeout(1200)
        pg.goto("http://localhost:18081/saved", wait_until="networkidle"); pg.wait_for_timeout(2200)
        pg.screenshot(path=f"{OUT}/saved-with-bookmark.png")
        print("saved body:", pg.inner_text("body")[:160].encode("ascii","replace").decode().replace("\n"," / "))
    print("console:", errs[:5])
    b.close()
