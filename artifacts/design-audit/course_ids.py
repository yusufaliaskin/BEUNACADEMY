from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844})
    pg = c.new_page()
    pg.goto("http://localhost:18081/login", wait_until="networkidle")
    pg.get_by_placeholder("ornek@beun.edu.tr").fill("audit2.student@example.test")
    pg.locator('input[type="password"]').first.fill("AuditPass!2026")
    pg.get_by_role("button", name="Giriş Yap").click(); pg.wait_for_timeout(3400)
    pg.goto("http://localhost:18081/course/course-beun-python-101", wait_until="networkidle"); pg.wait_for_timeout(2600)
    print(pg.evaluate("() => [...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')).slice(0,25)"))
    print(pg.evaluate("() => [...document.querySelectorAll('button')].map(e=>e.getAttribute('aria-label')).slice(0,12)"))
    b.close()
