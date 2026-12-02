"""
A3 K4 runtime motion probe #2: deferred samplers (element appears later),
measure-verified curves for onboarding dots, bottom sheet, quiz transition,
and reduced-motion emulation.
"""
import json
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
OUT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
RESULTS = {}

# Polls for the element, then samples matrix/opacity/width/size every frame.
DEFERRED = r"""
([selector, duration, elapsedOffset]) => new Promise((resolve) => {
  const t0 = performance.now();
  const out = [];
  let started = false;
  function parse(el) {
    const cs = getComputedStyle(el);
    const m = cs.transform;
    let a = 1, d = 1, tx = null, ty = null;
    if (m && m !== 'none') {
      const n = m.match(/-?[\d.]+/g).map(Number);
      if (n.length >= 6) { a = n[0]; d = n[3]; tx = n[4]; ty = n[5]; }
    }
    return { a, d, tx, ty, w: parseFloat(cs.width), o: parseFloat(cs.opacity) };
  }
  function tick() {
    const el = document.querySelector(selector);
    const elapsed = performance.now() - t0;
    if (el) {
      started = true;
      out.push(Object.assign({ t: Math.round(elapsed - (elapsedOffset || 0)) }, parse(el)));
    } else if (started) {
      out.push({ t: Math.round(elapsed), gone: true });
    }
    if (elapsed < duration) requestAnimationFrame(tick);
    else resolve({ samples: out });
  }
  requestAnimationFrame(tick);
})
"""

START_DEFERRED = "([sel, dur, off]) => { const f = " + DEFERRED.strip() + "; window.__m = f([sel, dur, off]); }"


def summarize(res):
    if not isinstance(res, dict):
        return {"raw": res}
    s = res.get("samples") or []
    if not s:
        return res
    summary = {"frames": len(s), "went_away": any(x.get("gone") for x in s)}
    for k in ["a", "d", "tx", "ty", "w", "o"]:
        vals = [{ "t": x["t"], "v": x[k] } for x in s if x.get(k) is not None]
        if len(vals) < 2:
            continue
        first, last = vals[0]["v"], vals[-1]["v"]
        settle = 0
        for i in range(1, len(vals)):
            if abs(vals[i]["v"] - vals[-1]["v"]) > 0.004 * max(1, abs(vals[-1]["v"])):
                settle = vals[i]["t"]
        entry = {
            "start": round(first, 4), "end": round(last, 4),
            "min": round(min(v["v"] for v in vals), 4),
            "max": round(max(v["v"] for v in vals), 4),
            "distinct": len({round(v["v"], 4) for v in vals}),
            "last_change_ms": settle,
        }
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

    # ---------- A. Onboarding dots (fresh step 1 -> dot 3) ----------
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    pg.wait_for_timeout(2300)
    dot3 = pg.locator('[role="button"][aria-label*="3."]').first
    RESULTS["dot3_count"] = dot3.count()
    pg.evaluate(
        """() => { window.__d = []; const t0 = performance.now();
        function tick(){
          // second dot button (index 1) inner bar width, and third (index 2)
          const bars = Array.from(document.querySelectorAll('[role="button"]')).filter((e) => {
            const l = e.getAttribute('aria-label') || ''; return /^\d+\./.test(l);
          }).map((e) => e.firstElementChild);
          window.__d.push({ t: Math.round(performance.now()-t0),
            w: bars.map((el) => el ? parseFloat(getComputedStyle(el).width) : null) });
          if (performance.now()-t0 < 1100) requestAnimationFrame(tick);
        } requestAnimationFrame(tick); }"""
    )
    pg.wait_for_timeout(80)
    dot3.click()
    pg.wait_for_timeout(1150)
    d = pg.evaluate("window.__d")
    seq = [(x["t"], x["w"]) for x in d]
    RESULTS["onboarding_dots"] = {
        "frames": len(seq),
        "first": seq[:4],
        "mid": seq[8:12],
        "last": seq[-3:],
        "distinct_dot2_widths": sorted({round(w[1], 2) for _, w in seq if w and w[1] is not None}),
        "distinct_dot3_widths": sorted({round(w[2], 2) for _, w in seq if w and len(w) > 2 and w[2] is not None}),
    }
    # card scale + opacity during step change (return to step 1 first)
    pg.locator('[role="button"][aria-label*="1."]').first.click()
    pg.wait_for_timeout(700)
    pg.evaluate(START_DEFERRED, ['[data-testid^="onboarding-card"] > div', 1000, 0])
    pg.wait_for_timeout(60)
    pg.get_by_test_id("onboarding-next").click()
    pg.wait_for_timeout(1050)
    RESULTS["onboarding_card"] = summarize(pg.evaluate("window.__m"))

    # ---------- B. Guest -> tabs lens (deferred start) ----------
    pg.goto(BASE + "/onboarding", wait_until="networkidle")
    pg.wait_for_timeout(1800)
    pg.get_by_test_id("onboarding-guest").click()
    pg.wait_for_timeout(3200)
    RESULTS["guest_url"] = pg.url
    # ---------- C. Bottom sheet (deferred start) ----------
    pg.goto(BASE + "/explore", wait_until="networkidle")
    pg.wait_for_timeout(2200)
    opener = pg.get_by_test_id("explore-filter-button")
    RESULTS["filter_btn"] = opener.count()
    if opener.count():
        pg.evaluate(START_DEFERRED, ['[data-testid="explore-filter-sheet"]', 1000, 0])
        pg.wait_for_timeout(50)
        opener.first.click()
        pg.wait_for_timeout(1050)
        RESULTS["sheet_open_deferred"] = summarize(pg.evaluate("window.__m"))
        pg.screenshot(path=OUT + "/runtime-sheet-open-2.png")
        # close and watch exit animation
        pg.evaluate(START_DEFERRED, ['[data-testid="explore-filter-sheet"]', 900, 0])
        pg.wait_for_timeout(40)
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(950)
        RESULTS["sheet_close_deferred"] = summarize(pg.evaluate("window.__m"))

    # ---------- D. Quiz transition (authenticated) ----------
    pg.goto(BASE + "/login", wait_until="networkidle")
    pg.wait_for_timeout(1800)
    pg.get_by_placeholder("ornek@beun.edu.tr").fill("audit2.student@example.test")
    pg.locator('input[type="password"]').first.fill("AuditPass!2026")
    pg.get_by_role("button", name="Giriş Yap").click()
    pg.wait_for_timeout(3600)
    RESULTS["post_login_url"] = pg.url
    pg.goto(BASE + "/quiz/quiz-beun-python-m1", wait_until="networkidle")
    pg.wait_for_timeout(2500)
    st = pg.get_by_test_id("quiz-start-btn")
    RESULTS["quiz_start"] = st.count()
    if st.count():
        st.first.click()
        pg.wait_for_timeout(1300)
        pg.locator('[data-testid^="single-option"]:visible').first.click()
        pg.wait_for_timeout(300)
        pg.evaluate(START_DEFERRED, ['[data-testid^="quiz-question-card"]', 900, 0])
        pg.wait_for_timeout(40)
        pg.get_by_test_id("quiz-next-btn").click()
        pg.wait_for_timeout(950)
        RESULTS["quiz_question_transition"] = summarize(pg.evaluate("window.__m"))
        pg.screenshot(path=OUT + "/runtime-quiz-transition.png")
        # rapid next taps (reversal safety)
        n = 0
        for _ in range(4):
            nx = pg.get_by_test_id("quiz-next-btn")
            if nx.count():
                nx.first.click()
                n += 1
                pg.wait_for_timeout(60)
        RESULTS["quiz_rapid_next_clicks"] = n
        pg.wait_for_timeout(900)
        RESULTS["quiz_after_rapid_visible_progress"] = pg.get_by_test_id(
            "quiz-progress-bar").count()

    RESULTS["console_errors"] = errs[:10]
    with open(OUT + "/motion-runtime-metrics-2.json", "w", encoding="utf-8") as f:
        json.dump(RESULTS, f, ensure_ascii=False, indent=2)
    print(json.dumps(RESULTS, ensure_ascii=False, indent=2)[:7000])
    b.close()
