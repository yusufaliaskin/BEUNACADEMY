from playwright.sync_api import sync_playwright
BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = c.new_page()
    errs = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    pg.wait_for_timeout(2500)
    print("url:", pg.url)
    print("testids:", pg.evaluate("Array.from(document.querySelectorAll('[data-testid]')).slice(0,40).map(e=>e.getAttribute('data-testid'))"))
    pg.screenshot(path=f"{OUT}/recon-onboarding.png")
    print("errs:", errs[:6])
    b.close()
