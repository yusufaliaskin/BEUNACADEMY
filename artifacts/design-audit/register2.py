from playwright.sync_api import sync_playwright
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "audit2.student@example.test"
PASSWORD = "AuditPass!2026"
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = c.new_page()
    errs = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto("http://localhost:18081/register", wait_until="networkidle")
    pg.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    pg.get_by_placeholder("Adınız ve soyadınız").fill("Denetim Öğrenci")
    pws = pg.locator('input[type="password"]')
    pws.nth(0).fill(PASSWORD)
    if pws.count() > 1:
        pws.nth(1).fill(PASSWORD)
    cb = pg.get_by_role("checkbox")
    if cb.count():
        cb.first.click()
    pg.get_by_role("button", name="Kayıt Ol").click()
    pg.wait_for_timeout(3000)
    cont = pg.get_by_role("button", name="Devam Et")
    if cont.count():
        cont.first.click()
        pg.wait_for_timeout(2500)
    pg.goto("http://localhost:18081/login", wait_until="networkidle")
    pg.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    pg.locator('input[type="password"]').first.fill(PASSWORD)
    pg.get_by_role("button", name="Giriş Yap").click()
    pg.wait_for_timeout(3800)
    print("url:", pg.url)
    # enroll
    pg.goto("http://localhost:18081/course/course-beun-python-101", wait_until="networkidle")
    pg.wait_for_timeout(2200)
    join = pg.get_by_role("button", name="Kursa Kaydol")
    if join.count():
        join.first.click()
        pg.wait_for_timeout(2200)
    # curriculum accordion
    pg.goto("http://localhost:18081/course/course-beun-python-101/curriculum", wait_until="networkidle")
    pg.wait_for_timeout(2200)
    ids = pg.evaluate("() => [...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')).slice(0,20)")
    print("ids:", ids)
    # click first module header by aria (role button with name starting digit)
    btns = pg.get_by_role("button")
    print("buttons:", btns.count())
    for i in range(min(btns.count(), 6)):
        print(i, btns.nth(i).get_attribute("aria-label"))
    print("console:", errs[:5])
    b.close()
