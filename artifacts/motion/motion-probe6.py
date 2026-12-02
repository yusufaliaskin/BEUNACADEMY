"""A3 K4 probe #6: precise bottom-sheet spring settle time and module accordion
layout/exiting behaviour on web."""
import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
R = {}

LONG = r"""
([selector, duration]) => new Promise((resolve) => {
  const t0 = performance.now(); const out = []; let firstSeen = null;
  function tick(){
    const el = document.querySelector(selector);
    const e = performance.now() - t0;
    if (el) {
      if (firstSeen === null) firstSeen = e;
      const cs = getComputedStyle(el);
      const m = cs.transform; let ty = null;
      if (m && m !== 'none') { const n = m.match(/-?[\d.]+/g).map(Number); if (n.length >= 6) ty = n[5]; }
      out.push({ t: Math.round(e - firstSeen), ty, o: parseFloat(cs.opacity) });
    } else if (firstSeen !== null) {
      out.push({ t: Math.round(e - firstSeen), gone: true });
    }
    if (e < duration) requestAnimationFrame(tick); else resolve({ samples: out, firstSeen });
  }
  requestAnimationFrame(tick);
})
"""


def guest_home(pg):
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


with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = c.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    guest_home(pg)

    # ---------- sheet long window ----------
    pg.goto(BASE + "/explore", wait_until="networkidle")
    pg.wait_for_timeout(2000)
    opener = pg.get_by_test_id("explore-filter-button").first
    pg.evaluate("([s,d])=>{window.__m=(" + LONG.strip() + ")([s,d])}",
                ['[data-testid="explore-filter-sheet"]', 2200])
    pg.wait_for_timeout(50)
    opener.click()
    pg.wait_for_timeout(2250)
    m = pg.evaluate("window.__m")
    s = [x for x in m["samples"] if x.get("ty") is not None]
    if s:
        end = s[-1]["ty"]
        # 0.5px and 0.1px settle thresholds
        s05 = next((x["t"] for x in reversed(s) if abs(x["ty"] - end) > 0.5), None)
        s01 = next((x["t"] for x in reversed(s) if abs(x["ty"] - end) > 0.1), None)
        R["sheet_open_long"] = {
            "frames": len(s),
            "ty_start": s[0]["ty"], "ty_end": end,
            "peak_overshoot": round(min(x["ty"] for x in s), 2),
            "settle_0_5px_ms": s05, "settle_0_1px_ms": s01,
            "first_3": s[:3], "last_3": s[-3:],
        }
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(700)

    # ---------- curriculum accordion (guest) ----------
    pg.goto(BASE + "/course/course-beun-python-101/curriculum", wait_until="networkidle")
    pg.wait_for_timeout(2500)
    R["curriculum_url"] = pg.url
    header = pg.locator('[data-testid$="-header"]').first
    R["accordion_header_count"] = pg.locator('[data-testid$="-header"]').count()
    if header.count():
        pg.evaluate(
            """() => { window.__a = []; const t0 = performance.now();
            function tick(){
              const h = document.querySelector('[data-testid$="-header"]');
              const wrap = h ? h.parentElement : null;
              const cs = wrap ? getComputedStyle(wrap) : null;
              window.__a.push({ t: Math.round(performance.now()-t0),
                h: cs ? parseFloat(cs.height) : null });
              if (performance.now()-t0 < 900) requestAnimationFrame(tick);
            } requestAnimationFrame(tick); }"""
        )
        pg.wait_for_timeout(50)
        header.click()
        pg.wait_for_timeout(950)
        a = pg.evaluate("window.__a")
        hs = [x["h"] for x in a if x["h"] is not None]
        R["accordion_expand"] = {
            "frames": len(a),
            "h_start": hs[0] if hs else None,
            "h_end": hs[-1] if hs else None,
            "distinct_h": len({round(v, 1) for v in hs}),
            "h_samples": [round(v, 1) for v in hs[::6]][:16],
        }
        pg.screenshot(path=OUT + "/runtime-accordion-expanded.png")
        # rapid toggle x3
        for _ in range(3):
            header.click()
            pg.wait_for_timeout(60)
        pg.wait_for_timeout(800)
        R["accordion_after_rapid_toggle_header_state"] = pg.evaluate(
            "(() => { const h=document.querySelector('[data-testid$=\"-header\"]'); return h ? h.textContent.slice(0,40) : null; })()"
        )

    R["errors"] = errs[:5]
    with open(OUT + "/motion-runtime-metrics-6.json", "w", encoding="utf-8") as f:
        json.dump(R, f, ensure_ascii=True, indent=2)
    print(json.dumps(R, ensure_ascii=True, indent=2)[:5000])
    b.close()
