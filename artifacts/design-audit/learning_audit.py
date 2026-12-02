from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/before"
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
    page.wait_for_timeout(4000)

    page.goto(BASE + "/course/course-beun-python-101", wait_until="networkidle")
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/course-detail-auth2.png")
    # join
    try:
        page.get_by_role("button", name="Kursa Kaydol").click(timeout=5000)
        page.wait_for_timeout(2500)
    except Exception as e:
        print("join:", e)
    page.screenshot(path=f"{OUT}/course-detail-joined.png")

    # curriculum tab
    try:
        page.get_by_role("tab", name="Müfredat").click(timeout=4000)
        page.wait_for_timeout(2000)
    except Exception as e:
        print("curriculum tab:", e)
    page.screenshot(path=f"{OUT}/curriculum-tab.png")

    # direct curriculum route
    page.goto(BASE + "/course/course-beun-python-101/curriculum", wait_until="networkidle")
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/curriculum-screen.png")

    # lesson list JSON from local API for ids
    ids = page.evaluate("""async () => {
      const r = await fetch('/api/public/courses/course-beun-python-101');
      try { const j = await r.json(); return JSON.stringify(j).slice(0,300); } catch(e) { return 'ERR '+r.status; }
    }""")
    print("course api:", ids)

    print("console errors:", errs[:10])
    browser.close()
