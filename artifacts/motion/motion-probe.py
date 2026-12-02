"""
A3 K4 runtime motion probe (Expo Web 18081, Playwright channel=chrome).
Samples computed transform/width/opacity at ~16ms while a UI event fires,
so spring/timing curves are observed rather than guessed.
"""
import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
RESULTS = {}

SAMPLE_JS = r"""
([selector, duration]) => new Promise((resolve) => {
  const el = document.querySelector(selector);
  if (!el) { resolve({error: 'not-found', selector}); return; }
  const t0 = performance.now();
  const out = [];
  function tick() {
    const cs = getComputedStyle(el);
    const m = cs.transform;
    let tx = null, ty = null;
    if (m && m !== 'none') {
      const nums = m.match(/-?[\d.]+/g).map(Number);
      if (nums.length >= 6) { tx = nums[4]; ty = nums[5]; }
    }
    out.push({
      t: Math.round(performance.now() - t0),
      tx: tx, ty: ty,
      w: parseFloat(cs.width),
      o: parseFloat(cs.opacity),
      h: parseFloat(cs.height),
    });
    if (performance.now() - t0 < duration) requestAnimationFrame(tick);
    else resolve({samples: out});
  }
  requestAnimationFrame(tick);
})
"""

START = "([sel, dur]) => { const x = " + SAMPLE_JS.strip() + "; window.__m = x([sel, dur]); }"


def summarize(res):
    if not isinstance(res, dict):
        return {"raw": res}
    s = res.get("samples") or []
    if not s:
        return res
    summary = {"frames": len(s), "duration_ms": s[-1]["t"]}
    for k in ["tx", "ty", "w", "o", "h"]:
        vals = [x[k] for x in s if x[k] is not None]
        if len(vals) < 2:
            continue
        start, end = vals[0], vals[-1]
        settle = 0
        for i in range(1, len(vals)):
            if abs(vals[i] - vals[-1]) > 0.5:
                settle = s[i]["t"]
        entry = {
            "start": round(start, 2),
            "end": round(end, 2),
            "min": round(min(vals), 2),
            "max": round(max(vals), 2),
            "distinct": len({round(v, 2) for v in vals}),
            "last_change_ms": settle,
        }
        if end > start:
            entry["overshoot"] = round(max(vals) - end, 2)
        elif end < start:
            entry["overshoot"] = round(end - min(vals), 2)
        summary[k] = entry
    return summary


with sync_playwright() as p:
    b = p.chromium.launch(headless=True, channel="chrome")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                        is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    errs = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---------- 1. Onboarding dots + card ----------
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    pg.wait_for_timeout(2200)
    dot_sel = '[aria-label="2. adim: Ilerle"]'
    dot_sel_try = pg.evaluate(
        "Array.from(document.querySelectorAll('[aria-label]')).map(e=>e.getAttribute('aria-label')).slice(0,20)"
    )
    RESULTS["onboarding_aria_labels"] = dot_sel_try

    card_sel = '[data-testid^="onboarding-card"]'
    pg.evaluate(START, [card_sel, 1200])
    pg.wait_for_timeout(100)
    pg.get_by_test_id("onboarding-next").click()
    pg.wait_for_timeout(1250)
    RESULTS["onboarding_card_on_next"] = summarize(pg.evaluate("window.__m"))

    # dots have no testID; sample the second dot button child width during a dot tap
    dot_button = pg.locator('[role="button"][aria-label*="2."]').first
    RESULTS["dot_button_count"] = dot_button.count()
    if dot_button.count():
        dot_inner = dot_button.locator("> div").first
        RESULTS["dot_inner_box"] = dot_inner.bounding_box()
        pg.evaluate(
            """() => { window.__d = []; const t0 = performance.now();
            function tick(){
              const el = document.querySelector('[role="button"][aria-label*="2."] > div');
              if (el) window.__d.push({t: Math.round(performance.now()-t0), w: parseFloat(getComputedStyle(el).width)});
              if (performance.now()-t0 < 1000) requestAnimationFrame(tick);
            } requestAnimationFrame(tick); }"""
        )
        pg.wait_for_timeout(80)
        dot_button.click()
        pg.wait_for_timeout(1050)
        d = pg.evaluate("window.__d")
        RESULTS["onboarding_dot_width"] = {
            "frames": len(d),
            "first": d[:3],
            "last": d[-3:],
            "distinct_widths": sorted({round(x["w"], 2) for x in d}),
        }
    pg.screenshot(path=f"{OUT}/runtime-onboarding-settled.png")

    # ---------- 2. Guest -> tabs, navbar lens ----------
    pg.get_by_test_id("onboarding-guest").click()
    pg.wait_for_timeout(3200)
    RESULTS["after_guest_url"] = pg.url
    lens_sel = '[data-testid="beun-tab-bar-lens"]'
    RESULTS["lens_present"] = pg.locator(lens_sel).count()
    if pg.locator(lens_sel).count():
        pg.evaluate(START, [lens_sel, 1100])
        pg.wait_for_timeout(100)
        pg.get_by_test_id("tab-item-explore").click()
        pg.wait_for_timeout(1150)
        RESULTS["lens_single_tab_switch"] = summarize(pg.evaluate("window.__m"))

        pg.evaluate(START, [lens_sel, 1800])
        for name in ["home", "saved", "search", "home", "my-learning"]:
            loc = pg.get_by_test_id("tab-item-" + name)
            if loc.count():
                loc.first.click()
                pg.wait_for_timeout(70)
        pg.wait_for_timeout(1750)
        RESULTS["lens_rapid_taps"] = summarize(pg.evaluate("window.__m"))
        pg.screenshot(path=f"{OUT}/runtime-lens-settled.png")

    # ---------- 3. Bottom sheet open / rapid close ----------
    pg.goto(BASE + "/explore", wait_until="networkidle")
    pg.wait_for_timeout(2200)
    opener = pg.get_by_role("button", name="Filtrele").first
    RESULTS["filter_button_count"] = opener.count()
    if opener.count():
        pg.evaluate(START, ['[data-testid="explore-filter-sheet"]', 900])
        pg.wait_for_timeout(80)
        opener.click()
        pg.wait_for_timeout(950)
        RESULTS["bottom_sheet_open"] = summarize(pg.evaluate("window.__m"))
        pg.screenshot(path=f"{OUT}/runtime-sheet-open.png")
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(100)
        if opener.count():
            opener.click()
        pg.wait_for_timeout(800)
        RESULTS["sheet_mounted_after_rapid_reopen"] = pg.locator(
            '[data-testid="explore-filter-sheet"]').count()
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(700)
        RESULTS["sheet_mounted_after_close"] = pg.locator(
            '[data-testid="explore-filter-sheet"]').count()

    # ---------- 4. Quiz question transition ----------
    pg.goto(BASE + "/quiz/quiz-beun-python-m1", wait_until="networkidle")
    pg.wait_for_timeout(2500)
    st = pg.get_by_test_id("quiz-start-btn")
    RESULTS["quiz_start_visible"] = st.count()
    if st.count():
        st.first.click()
        pg.wait_for_timeout(1200)
        RESULTS["quiz_question_card_count"] = pg.locator(
            '[data-testid^="quiz-question-card"]').count()
        pg.evaluate(
            """() => { window.__q = []; const t0 = performance.now();
            function tick(){
              const card = document.querySelector('[data-testid^="quiz-question-card"]');
              let tx = null, o = null;
              if (card) {
                let node = card;
                for (let i = 0; i < 3 && node; i++) { node = node.parentElement; }
                if (node) { const cs = getComputedStyle(node);
                  const m = cs.transform;
                  if (m && m !== 'none') { const n = m.match(/-?[\\d.]+/g).map(Number); if (n.length >= 6) tx = n[4]; }
                  o = parseFloat(cs.opacity);
                }
              }
              window.__q.push({t: Math.round(performance.now()-t0), tx: tx, o: o});
              if (performance.now()-t0 < 900) requestAnimationFrame(tick);
            } requestAnimationFrame(tick); }"""
        )
        pg.wait_for_timeout(80)
        nx = pg.get_by_test_id("quiz-next-btn")
        if nx.count():
            nx.first.click()
        pg.wait_for_timeout(950)
        q = pg.evaluate("window.__q")
        RESULTS["quiz_question_transition"] = {
            "frames": len(q),
            "first": q[:3],
            "last": q[-3:],
        }

    RESULTS["console_errors"] = errs[:10]
    with open(OUT + "/motion-runtime-metrics.json", "w", encoding="utf-8") as f:
        json.dump(RESULTS, f, ensure_ascii=False, indent=2)
    print(json.dumps(RESULTS, ensure_ascii=False, indent=2)[:7000])
    b.close()
