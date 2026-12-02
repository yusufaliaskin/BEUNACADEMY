from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 320, "height": 844})
    pg = c.new_page()
    pg.goto("http://localhost:18081/login", wait_until="networkidle")
    pg.get_by_placeholder("ornek@beun.edu.tr").fill("audit2.student@example.test")
    pg.locator('input[type="password"]').first.fill("AuditPass!2026")
    pg.get_by_role("button", name="Giriş Yap").click(); pg.wait_for_timeout(3500)
    pg.goto("http://localhost:18081/settings", wait_until="networkidle"); pg.wait_for_timeout(2000)
    print(pg.evaluate("""() => {
      const w = document.documentElement.clientWidth;
      const out = [];
      for (const el of document.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.right > w + 0.5 && r.width > 0) {
          out.push({ tag: el.tagName, tid: el.getAttribute('data-testid'), cls: (el.className||'').toString().slice(0,40), right: Math.round(r.right), left: Math.round(r.left), width: Math.round(r.width) });
        }
      }
      return out.slice(0, 12);
    }"""))
    b.close()
