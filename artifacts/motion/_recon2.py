from playwright.sync_api import sync_playwright
BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    for reduced in [None, "reduce"]:
        kw = dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        if reduced: kw["reduced_motion"] = reduced
        c = b.new_context(**kw)
        pg = c.new_page()
        pg.goto(BASE + "/onboarding", wait_until="networkidle")
        pg.wait_for_timeout(3000)
        print(reduced, "->", pg.url)
        print("  testids:", pg.evaluate("Array.from(document.querySelectorAll('[data-testid]')).map(e=>e.getAttribute('data-testid')).slice(0,12)"))
        c.close()
    b.close()
