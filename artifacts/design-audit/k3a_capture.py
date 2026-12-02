import json, sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
ROOT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit"
PHASE = sys.argv[1] if len(sys.argv) > 1 else "before"
OUT = f"{ROOT}/{PHASE}"
EMAIL, PASSWORD = "qa.k3a@example.test", "K3aPass!2026"

MEASURE_ONB = """() => {
  const rect = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  const cards = Array.from(document.querySelectorAll('[data-testid^="onboarding-card-"]')).map(el => rect(el));
  const dots = document.querySelector('[aria-label^="Adım"]');
  const next = document.querySelector('[data-testid="onboarding-next"]');
  const doc = document.documentElement;
  const scrollers = Array.from(document.querySelectorAll('*')).filter(e => e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 300);
  return { cards, dots: dots ? rect(dots) : null, next: next ? rect(next) : null,
           nextRadius: next ? getComputedStyle(next).borderRadius : null,
           doc: [doc.scrollWidth, doc.clientWidth, doc.scrollHeight, doc.clientHeight],
           innerScroll: scrollers.map(e => e.scrollHeight + '/' + e.clientHeight).slice(0, 3) };
}"""
MEASURE_COVER = """() => {
  const out = [];
  document.querySelectorAll('[data-testid*="cover"]').forEach(el => {
    const r = el.getBoundingClientRect();
    const svg = el.querySelector('svg');
    const bubble = el.querySelector('[aria-hidden="true"]');
    out.push({ id: el.getAttribute('data-testid'), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
               svg: svg ? [svg.getAttribute('viewBox'), svg.getAttribute('preserveAspectRatio')] : null });
  });
  return out.slice(0, 3);
}"""
MEASURE_CTA = """() => {
  const out = [];
  document.querySelectorAll('[role="button"]').forEach(el => {
    const r = el.getBoundingClientRect();
    const txt = (el.textContent || '').trim().slice(0, 22);
    if (r.height >= 44 && r.width >= 140 && txt) out.push([txt, Math.round(r.width) + 'x' + Math.round(r.height), getComputedStyle(el).borderRadius]);
  });
  const seen = new Set();
  return out.filter(x => { if (seen.has(x[0])) return false; seen.add(x[0]); return true; }).slice(0, 10);
}"""

def go(page, path, wait=2800, timeout=25000):
    try:
        page.goto(BASE + path, wait_until="domcontentloaded", timeout=timeout)
    except Exception as e:
        print("goto fail", path, e)
    page.wait_for_timeout(wait)

def shot(page, name):
    page.screenshot(path=f"{OUT}/K3a-{name}.png")

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")

    # --- guest onboarding, 3 viewports, light ---
    for (w, h, tag) in [(320, 568, "320x568"), (390, 844, "390x844"), (768, 1024, "768x1024")]:
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                  is_mobile=w < 600, has_touch=True)
        page = ctx.new_page()
        go(page, "/onboarding", 3000)
        for step in range(3):
            shot(page, f"onb-{tag}-light-step{step+1}")
            print(f"ONB {tag} light step{step+1}", json.dumps(page.evaluate(MEASURE_ONB)))
            if step < 2:
                page.get_by_role("button", name="Devam et", exact=True).click()
                page.wait_for_timeout(900)
        ctx.close()

    # --- auth session ---
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    go(page, "/login", 1500)
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.wait_for_timeout(300)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(6000)
    print("login url", page.url)

    light_targets = [("/home", "home"), ("/explore", "explore"), ("/my-learning", "my-learning"),
                     ("/search", "search"), ("/saved", "saved"), ("/course/course-beun-python-101", "course-detail"),
                     ("/settings", "settings")]
    page.goto(BASE + "/search", wait_until="domcontentloaded"); page.wait_for_timeout(2500)
    try:
        page.get_by_placeholder("Kurs veya konu ara...").fill("Python")
        page.wait_for_timeout(2500)
    except Exception as e:
        print("search fill failed", e)
    for path, name in light_targets:
        if path != "/search":
            go(page, path)
        if name == "settings":
            page.evaluate("() => { const els = Array.from(document.querySelectorAll('[role=button]')); const b = els.find(e => (e.textContent||'').includes('Hesabı Sil')); if (b) b.scrollIntoView({block:'center'}); }")
            page.wait_for_timeout(900)
        shot(page, f"{name}-390x844-light")
        print(name, "covers", json.dumps(page.evaluate(MEASURE_COVER))[:240], "cta", json.dumps(page.evaluate(MEASURE_CTA))[:240])

    # dark theme via settings segment
    go(page, "/settings", 3000)
    try:
        page.get_by_role("tab", name="Koyu").click(timeout=10000)
        page.wait_for_timeout(2500)
        print("dark set")
    except Exception as e:
        print("dark toggle failed:", e)
    for path, name in [("/home", "home"), ("/explore", "explore"), ("/my-learning", "my-learning"),
                       ("/course/course-beun-python-101", "course-detail")]:
        go(page, path)
        shot(page, f"{name}-390x844-dark")
    go(page, "/onboarding", 2800)
    shot(page, "onb-390x844-dark-step1")
    print("ONB dark 390", json.dumps(page.evaluate(MEASURE_ONB)))
    # back to light
    go(page, "/settings", 2500)
    try:
        page.get_by_role("tab", name="Açık").click(timeout=8000)
        page.wait_for_timeout(1500)
    except Exception as e:
        print("light reset failed", e)
    browser.close()
