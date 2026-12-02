from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "admin.audit@beun.local"
PASSWORD = "AdminAudit!2026"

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
    page.wait_for_timeout(4200)
    print("after login:", page.url)

    for path, name in [
        ("/studio", "studio-dashboard"),
        ("/studio/manage", "studio-manage"),
        ("/studio/course-beun-python-101", "studio-course-editor"),
        ("/profile", "admin-profile"),
    ]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(2600)
        page.screenshot(path=f"{OUT}/{name}.png", full_page=False)
        print(name, "->", page.url, "|", page.inner_text("body")[:180].encode("ascii", "replace").decode().replace("\n", " / "))

    print("console:", errs[:8])
    browser.close()
