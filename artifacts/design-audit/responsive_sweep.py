import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/after"
EMAIL = "audit2.student@example.test"
PASSWORD = "AuditPass!2026"
WIDTHS = [320, 360, 390, 412, 768]
ROUTES = [
    ("/home", "home"), ("/explore", "explore"), ("/search", "search"),
    ("/my-learning", "my-learning"), ("/saved", "saved"), ("/profile", "profile"),
    ("/settings", "settings"), ("/course/course-beun-python-101", "course"),
    ("/course/course-beun-python-101/curriculum", "curriculum"),
    ("/quiz/quiz-beun-python-m1", "quiz"), ("/learning-paths", "paths"),
    ("/course/course-beun-python-101/projects", "projects"),
    ("/final/course-beun-python-101", "final"),
    ("/course/course-beun-python-101/completed", "completed"),
]
results = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(3600)

    for width in WIDTHS:
        page.set_viewport_size({"width": width, "height": 844})
        for path, name in ROUTES:
            page.goto(BASE + path, wait_until="networkidle")
            page.wait_for_timeout(1400)
            m = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })")
            overflow = m["sw"] > m["cw"] + 1
            results.append({"w": width, "route": name, "overflow": overflow, **m})
            if width in (320, 412) and name in ("home", "quiz", "curriculum", "settings"):
                page.screenshot(path=f"{OUT}/rw{width}-{name}.png")
    with open(f"{OUT}/../reports/responsive.json", "w", encoding="utf-8") as f:
        json.dump(results, f, indent=1)
    bad = [r for r in results if r["overflow"]]
    print("checked:", len(results), "overflow:", len(bad))
    for r in bad[:10]:
        print(r)
    print("console:", errs[:5])
    browser.close()
