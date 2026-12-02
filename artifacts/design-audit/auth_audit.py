import json, time
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/before"
EMAIL = "audit.student@example.test"
PASSWORD = "AuditPass!2026"

shot = 0
def cap(page, name):
    global shot
    page.wait_for_timeout(1800)
    page.screenshot(path=f"{OUT}/{name}.png", full_page=False)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))

    page.goto(BASE + "/register", wait_until="networkidle")
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.get_by_placeholder("Adınız ve soyadınız").fill("Denetim Öğrencisi")
    pw = page.get_by_placeholder("Parola", exact=True)
    if pw.count() == 0:
        pw = page.locator('input[type="password"]').first
    pw.fill(PASSWORD)
    pws = page.locator('input[type="password"]')
    if pws.count() >= 2:
        pws.nth(1).fill(PASSWORD)
    # terms checkbox
    cb = page.get_by_role("checkbox")
    if cb.count():
        cb.first.click()
    cap(page, "register-filled-390")
    page.get_by_role("button", name="Kayıt Ol").click()
    page.wait_for_timeout(3500)
    print("after register url:", page.url)
    cap(page, "register-after-390")
    print("body:", page.inner_text("body")[:400].encode("ascii","replace").decode())

    for path, name in [("/my-learning","my-learning-auth"),("/saved","saved-auth"),
                       ("/profile","profile-auth"),("/settings","settings-auth"),
                       ("/notifications","notifications-auth"),("/quiz-history","quiz-history-auth"),
                       ("/projects","projects-auth"),("/learning-paths","learning-paths-auth"),
                       ("/studio","studio-auth"),("/course/course-beun-python-101","course-detail-auth")]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(2200)
        page.screenshot(path=f"{OUT}/{name}.png")
        print(name, "->", page.url, "|", page.inner_text("body")[:200].encode("ascii","replace").decode().replace("\n"," / "))

    print("console errors:", errs[:10])
    browser.close()
