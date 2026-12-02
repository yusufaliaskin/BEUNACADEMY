import json, sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/before"

routes = [
    ("/", "root"),
    ("/home", "home"),
    ("/explore", "explore"),
    ("/my-learning", "my-learning"),
    ("/saved", "saved"),
    ("/search", "search"),
    ("/onboarding", "onboarding"),
    ("/login", "login"),
    ("/register", "register"),
    ("/categories", "categories"),
    ("/learning-paths", "learning-paths"),
    ("/studio", "studio"),
    ("/profile", "profile"),
    ("/settings", "settings"),
]

results = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    console = []
    page.on("console", lambda m: console.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: console.append(f"pageerror: {e}"))

    for path, name in routes:
        console.clear()
        try:
            page.goto(BASE + path, wait_until="networkidle", timeout=45000)
        except Exception as e:
            results.append({"route": path, "name": name, "error": f"goto: {e}"})
            continue
        page.wait_for_timeout(2500)
        try:
            page.screenshot(path=f"{OUT}/{name}-390.png", full_page=False)
        except Exception as e:
            results.append({"route": path, "name": name, "error": f"shot: {e}"})
            continue
        body = page.inner_text("body")[:600]
        results.append({
            "route": path,
            "name": name,
            "url": page.url,
            "text": body,
            "console": [c for c in console if c.startswith(("error", "pageerror"))][:10],
        })
    browser.close()

with open("C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit/reports/recon.json", "w", encoding="utf-8") as f:
    json.dump(results, f, ensure_ascii=False, indent=1)
for r in results:
    print(r.get("route"), "->", r.get("url") or r.get("error"), "| console_errs:", len(r.get("console", [])), "| text:", (r.get("text") or "")[:160].replace("\n", " / ").encode("ascii", "replace").decode())
