from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 320, "height": 844})
    pg = c.new_page()
    pg.goto("http://localhost:18081/login", wait_until="networkidle")
    pg.get_by_placeholder("ornek@beun.edu.tr").fill("audit2.student@example.test")
    pg.locator('input[type="password"]').first.fill("AuditPass!2026")
    pg.get_by_role("button", name="Giriş Yap").click(); pg.wait_for_timeout(3400)
    pg.goto("http://localhost:18081/course/course-beun-python-101", wait_until="networkidle"); pg.wait_for_timeout(2000)
    print(pg.evaluate("""() => {
      const w = window.innerWidth;
      const info = {
        innerWidth: w,
        clientWidth: document.documentElement.clientWidth,
        htmlScroll: document.documentElement.scrollWidth,
        bodyScroll: document.body.scrollWidth,
        bodyClient: document.body.clientWidth,
      };
      const wide = [...document.querySelectorAll('div')].map(el => ({ el, r: el.getBoundingClientRect() }))
        .filter(x => x.r.right > w + 0.2).slice(0, 8)
        .map(x => ({ tid: x.el.getAttribute('data-testid'), right: x.r.right, width: x.r.width }));
      return { info, wide };
    }"""))
    b.close()
