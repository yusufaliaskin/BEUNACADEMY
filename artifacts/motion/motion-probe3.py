"""
A3 K4 runtime motion probe #3:
- prefers-reduced-motion emulation coverage
- 320dp and tablet(768) navigation behaviour
- Switch/segment micro-interaction sampling
"""
import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
RESULTS = {}

DEFERRED = r"""
([selector, duration]) => new Promise((resolve) => {
  const t0 = performance.now();
  const out = [];
  let started = false;
  function snap(el) {
    const cs = getComputedStyle(el);
    const m = cs.transform;
    let tx = null, ty = null;
    if (m && m !== 'none') {
      const n = m.match(/-?[\d.]+/g).map(Number);
      if (n.length >= 6) { tx = n[4]; ty = n[5]; }
    }
    return { tx, ty, w: parseFloat(cs.width), o: parseFloat(cs.opacity) };
  }
  function tick() {
    const el = document.querySelector(selector);
    const elapsed = performance.now() - t0;
    if (el) { started = true; out.push(Object.assign({ t: Math.round(elapsed) }, snap(el))); }
    else if (started) out.push({ t: Math.round(elapsed), gone: true });
    if (elapsed < duration) requestAnimationFrame(tick);
    else resolve({ samples: out });
  }
  requestAnimationFrame(tick);
})
"""
START = "([sel, dur]) => { const f = " + DEFERRED.strip() + "; window.__m = f([sel, dur]); }"


def summarize(res):
    if not isinstance(res, dict):
        return {"raw": res}
    s = res.get("samples") or []
    if not s:
        return res
    out = {"frames": len(s), "went_away": any(x.get("gone") for x in s)}
    for k in ["tx", "ty", "w", "o"]:
        vals = [(x["t"], x[k]) for x in s if x.get(k) is not None]
        if len(vals) < 2:
            continue
        out[k] = {
            "start": round(vals[0][1], 3),
            "end": round(vals[-1][1], 3),
            "distinct": len({round(v, 2) for _, v in vals}),
            "first_change_ms": next((t for t, v in vals if abs(v - vals[0][1]) > 0.01), None),
            "last_change_ms": next((t for t, v in reversed(vals) if abs(v - vals[-1][1]) > 0.01), None),
        }
    return out


def new_ctx(b, reduced=None, width=390, height=844):
    kw = dict(viewport={"width": width, "height": height}, device_scale_factor=2,
              is_mobile=True, has_touch=True)
    if reduced:
        kw["reduced_motion"] = "reduce"
    return b.new_context(**kw)


with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")

    # ================= REDUCED MOTION =================
    ctx = new_ctx(b, reduced="reduce")
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    pg.wait_for_selector('[data-testid="brand-intro"]', state="detached", timeout=15000)
    pg.wait_for_timeout(800)
    pg.evaluate(
        """() => { window.__d = []; const t0 = performance.now();
        function tick(){
          const bars = Array.from(document.querySelectorAll('[role="button"]')).filter(
            (e) => /^\d+\./.test(e.getAttribute('aria-label') || '')).map((e) => e.firstElementChild);
          window.__d.push({ t: Math.round(performance.now()-t0),
            w: bars.map((el) => el ? parseFloat(getComputedStyle(el).width) : null) });
          if (performance.now()-t0 < 1000) requestAnimationFrame(tick);
        } requestAnimationFrame(tick); }"""
    )
    pg.wait_for_timeout(60)
    pg.evaluate("""() => { const d = Array.from(document.querySelectorAll('[role=\"button\"]')).filter(e => /^3\./.test(e.getAttribute('aria-label')||'')); if (d[0]) d[0].click(); }""")
    pg.wait_for_timeout(1050)
    d = pg.evaluate("window.__d")
    RESULTS["reduced_onboarding_dots"] = {
        "frames": len(d),
        "distinct_dot3_widths": sorted({round(x["w"][2], 2) for x in d if x["w"] and len(x["w"]) > 2 and x["w"][2] is not None}),
        "first": d[0]["w"] if d else None,
        "last": d[-1]["w"] if d else None,
    }
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    pg.wait_for_timeout(1600)
    pg.get_by_test_id("onboarding-guest").click()
    pg.wait_for_timeout(3200)
    lens = '[data-testid="beun-tab-bar-lens"]'
    RESULTS["reduced_lens_present"] = pg.locator(lens).count()
    if pg.locator(lens).count():
        pg.evaluate(START, [lens, 800])
        pg.wait_for_timeout(60)
        pg.get_by_test_id("tab-item-explore").click()
        pg.wait_for_timeout(850)
        RESULTS["reduced_lens_switch"] = summarize(pg.evaluate("window.__m"))

    # Switch / segment under reduced motion via dev gallery
    pg.goto(BASE + "/dev/gallery", wait_until="networkidle")
    pg.wait_for_timeout(2000)
    RESULTS["gallery_loaded"] = pg.locator('[role="switch"]').count()
    if pg.locator('[role="switch"]').count():
        pg.evaluate(
            """() => { window.__s = []; const t0 = performance.now();
            function tick(){
              const sw = document.querySelector('[role="switch"]');
              const thumb = sw ? sw.firstElementChild : null;
              const cs = thumb ? getComputedStyle(thumb) : null;
              let tx = null; if (cs && cs.transform !== 'none') {
                const n = cs.transform.match(/-?[\\d.]+/g).map(Number); if (n.length >= 6) tx = n[4]; }
              window.__s.push({ t: Math.round(performance.now()-t0), tx });
              if (performance.now()-t0 < 900) requestAnimationFrame(tick);
            } requestAnimationFrame(tick); }"""
        )
        pg.wait_for_timeout(60)
        pg.locator('[role="switch"]').first.click()
        pg.wait_for_timeout(950)
        s = pg.evaluate("window.__s")
        RESULTS["reduced_switch_thumb"] = {
            "frames": len(s),
            "distinct_tx": sorted({round(x["tx"], 2) for x in s if x["tx"] is not None}),
        }
    RESULTS["reduced_errors"] = errs[:5]
    ctx.close()

    # ================= 320dp phone =================
    ctx2 = new_ctx(b, width=320, height=640)
    pg2 = ctx2.new_page()
    pg2.goto(BASE + "/onboarding", wait_until="networkidle")
    pg2.wait_for_timeout(1600)
    pg2.get_by_test_id("onboarding-guest").click()
    pg2.wait_for_timeout(3200)
    RESULTS["w320_url"] = pg2.url
    lens320 = '[data-testid="beun-tab-bar-lens"]'
    RESULTS["w320_lens_present"] = pg2.locator(lens320).count()
    if pg2.locator(lens320).count():
        pg2.evaluate(START, [lens320, 900])
        pg2.wait_for_timeout(60)
        pg2.get_by_test_id("tab-item-my-learning").click()
        pg2.wait_for_timeout(950)
        RESULTS["w320_lens_switch"] = summarize(pg2.evaluate("window.__m"))
        labels = pg2.evaluate(
            """Array.from(document.querySelectorAll('[data-testid^="tab-item-"]')).map((e) => ({
                 id: e.getAttribute('data-testid'), text: (e.textContent || '').trim(),
                 w: Math.round(e.getBoundingClientRect().width) }))"""
        )
        RESULTS["w320_tab_labels"] = labels
        pg2.screenshot(path=OUT + "/runtime-w320-tabbar.png")
    ctx2.close()

    # ================= tablet 768 (rail) =================
    ctx3 = new_ctx(b, width=768, height=1024)
    pg3 = ctx3.new_page()
    pg3.goto(BASE + "/onboarding", wait_until="networkidle")
    pg3.wait_for_timeout(1600)
    guest = pg3.get_by_test_id("onboarding-guest")
    if guest.count():
        guest.click()
        pg3.wait_for_timeout(3200)
    RESULTS["w768_url"] = pg3.url
    RESULTS["w768_rail_present"] = pg3.locator('[data-testid="adaptive-nav-rail"]').count()
    RESULTS["w768_bottom_tabbar_present"] = pg3.locator('[data-testid="beun-tab-bar"]').count()
    rail_item = pg3.locator('[data-testid="rail-item-explore"]')
    if rail_item.count():
        pg3.evaluate(
            """() => { window.__r = []; const t0 = performance.now();
            function tick(){
              const it = document.querySelector('[data-testid="rail-item-home"]');
              const cs = it ? getComputedStyle(it) : null;
              window.__r.push({ t: Math.round(performance.now()-t0),
                bg: cs ? cs.backgroundColor : null });
              if (performance.now()-t0 < 700) requestAnimationFrame(tick);
            } requestAnimationFrame(tick); }"""
        )
        pg3.wait_for_timeout(60)
        rail_item.first.click()
        pg3.wait_for_timeout(750)
        r = pg3.evaluate("window.__r")
        RESULTS["w768_rail_selection_bg"] = {
            "frames": len(r),
            "distinct_bg": sorted({x["bg"] for x in r if x["bg"]}),
        }
        pg3.screenshot(path=OUT + "/runtime-w768-rail.png")
    ctx3.close()

    with open(OUT + "/motion-runtime-metrics-3.json", "w", encoding="utf-8") as f:
        json.dump(RESULTS, f, ensure_ascii=False, indent=2)
    print(json.dumps(RESULTS, ensure_ascii=False, indent=2)[:7000])
    b.close()
