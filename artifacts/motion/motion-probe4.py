"""A3 K4 runtime motion probe #4: 320dp tab switch sanity, gallery Switch DOM,
settings theme transition, and rapid-open sheet reversal."""
import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
R = {}

SAMPLE = r"""
([selector, duration]) => new Promise((resolve) => {
  const t0 = performance.now(); const out = []; let started = false;
  function snap(el) { const cs = getComputedStyle(el); const m = cs.transform;
    let tx = null, ty = null;
    if (m && m !== 'none') { const n = m.match(/-?[\d.]+/g).map(Number); if (n.length >= 6) { tx = n[4]; ty = n[5]; } }
    return { tx, ty, w: parseFloat(cs.width), o: parseFloat(cs.opacity), bg: cs.backgroundColor };
  }
  function tick() { const el = document.querySelector(selector); const e = performance.now() - t0;
    if (el) { started = true; out.push(Object.assign({ t: Math.round(e) }, snap(el))); }
    else if (started) out.push({ t: Math.round(e), gone: true });
    if (e < duration) requestAnimationFrame(tick); else resolve({ samples: out }); }
  requestAnimationFrame(tick);
})
"""
START = "([sel, dur]) => { const f = " + SAMPLE.strip() + "; window.__m = f([sel, dur]); }"


def summ(res):
    s = (res or {}).get("samples") or []
    if not s:
        return res
    o = {"frames": len(s)}
    for k in ["tx", "w", "o", "bg"]:
        vals = [(x["t"], x[k]) for x in s if x.get(k) is not None]
        if len(vals) < 2:
            continue
        o[k] = {"start": vals[0][1] if not isinstance(vals[0][1], float) else round(vals[0][1], 2),
                "end": vals[-1][1] if not isinstance(vals[-1][1], float) else round(vals[-1][1], 2),
                "distinct": len({str(v) for _, v in vals})}
    return o


def guest_to_home(pg):
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    try:
        pg.wait_for_selector('[data-testid="brand-intro"]', state="detached", timeout=15000)
    except Exception:
        pass
    pg.wait_for_timeout(500)
    g = pg.get_by_test_id("onboarding-guest")
    if g.count():
        g.first.click()
        pg.wait_for_timeout(3000)
    return pg.url


with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")

    # ---- 320dp tab switch ----
    c = b.new_context(viewport={"width": 320, "height": 640}, is_mobile=True, has_touch=True)
    pg = c.new_page()
    url = guest_to_home(pg)
    R["w320_start_url"] = url
    lens = '[data-testid="beun-tab-bar-lens"]'
    pg.wait_for_timeout(700)
    pg.evaluate(START, [lens, 900])
    pg.wait_for_timeout(60)
    pg.get_by_test_id("tab-item-saved").first.click()
    pg.wait_for_timeout(400)
    R["w320_after_tap_url"] = pg.url
    pg.wait_for_timeout(600)
    R["w320_lens_saved"] = summ(pg.evaluate("window.__m"))
    pg.screenshot(path=OUT + "/runtime-w320-saved.png")
    c.close()

    # ---- gallery Switch DOM ----
    c2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg2 = c2.new_page()
    pg2.goto(BASE + "/dev/gallery", wait_until="networkidle")
    pg2.wait_for_timeout(2500)
    R["gallery_url"] = pg2.url
    R["gallery_switch_roles"] = pg2.evaluate(
        "Array.from(document.querySelectorAll('[role]')).map(e=>e.getAttribute('role')).filter((v,i,a)=>a.indexOf(v)===i)"
    )
    c2.close()

    # ---- settings / theme ----
    c3 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg3 = c3.new_page()
    guest_to_home(pg3)
    pg3.goto(BASE + "/settings", wait_until="networkidle")
    pg3.wait_for_timeout(2200)
    R["settings_url"] = pg3.url
    body_bg = pg3.evaluate("getComputedStyle(document.body).backgroundColor")
    R["settings_body_bg"] = body_bg
    theme_switch = pg3.locator('[role="switch"]')
    R["settings_switch_count"] = theme_switch.count()
    if theme_switch.count():
        pg3.evaluate(
            """() => { window.__t = []; const t0 = performance.now();
            function tick(){ const root = document.querySelector('[data-testid="settings-screen"]') || document.body;
              const cs = getComputedStyle(root);
              window.__t.push({ t: Math.round(performance.now()-t0), bg: cs.backgroundColor });
              if (performance.now()-t0 < 700) requestAnimationFrame(tick); }
            requestAnimationFrame(tick); }"""
        )
        pg3.wait_for_timeout(60)
        for i in range(theme_switch.count()):
            pass
        theme_switch.first.click()
        pg3.wait_for_timeout(750)
        t = pg3.evaluate("window.__t")
        R["settings_theme_bg_frames"] = {
            "frames": len(t),
            "distinct_bg": len({x["bg"] for x in t}),
            "first": t[0]["bg"], "last": t[-1]["bg"],
        }
    pg3.screenshot(path=OUT + "/runtime-settings-theme.png")
    c3.close()

    with open(OUT + "/motion-runtime-metrics-4.json", "w", encoding="utf-8") as f:
        json.dump(R, f, ensure_ascii=True, indent=2)
    print(json.dumps(R, ensure_ascii=True, indent=2)[:4000])
    b.close()
