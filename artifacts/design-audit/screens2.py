from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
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
    page.wait_for_timeout(3800)

    for path, name in [
        ("/final/course-beun-python-101", "final-screen"),
        ("/course/course-beun-python-101/completed", "course-completed"),
        ("/projects", "projects-list"),
        ("/learning-paths", "paths-list"),
        ("/quiz-history", "quiz-history-list"),
        ("/quiz-history/4a41d6f5-7ef6-40e3-bcc3-71d3fd30eb96", "quiz-history-detail"),
    ]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(2400)
        page.screenshot(path=f"{OUT}/{name}.png")
        print(name, "->", page.url, "|", page.inner_text("body")[:120].encode("ascii", "replace").decode().replace("\n", " / "))

    # open first project / first path from their lists
    page.goto(BASE + "/projects", wait_until="networkidle")
    page.wait_for_timeout(2000)
    links = page.locator('[data-testid^="project-"], [data-testid^="mini-project-"]')
    if links.count():
        links.first.click()
        page.wait_for_timeout(2400)
        page.screenshot(path=f"{OUT}/project-detail.png")
        print("project detail ->", page.url)

    page.goto(BASE + "/learning-paths", wait_until="networkidle")
    page.wait_for_timeout(2000)
    pl = page.locator('[data-testid^="path-"]')
    if pl.count():
        pl.first.click()
        page.wait_for_timeout(2400)
        page.screenshot(path=f"{OUT}/path-detail.png")
        print("path detail ->", page.url)

    print("console:", errs[:8])
    browser.close()
