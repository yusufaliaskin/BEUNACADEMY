import json, sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
ROOT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit"
PHASE = sys.argv[1] if len(sys.argv) > 1 else "before"
OUT = f"{ROOT}/{PHASE}"
EMAIL, PASSWORD = "k3b.student@example.test", "K3bPass!2026"
COURSE = "python-temelleri"
LESSON = "lesson-beun-python-m1-l1"

RAIL_MEASURE = """() => {
  const rails = Array.from(document.querySelectorAll('[data-testid^="tab-slot-home"] *')).filter(el => {
    const s = getComputedStyle(el);
    return (s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2 && el.clientHeight > 80;
  });
  const out = rails.map(el => {
    el.scrollLeft = el.scrollWidth;
    return { w: el.clientWidth, sw: el.scrollWidth, cls: el.className.slice(0, 30) };
  });
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const measured = rails.map(el => {
      const kids = Array.from(el.children);
      const last = kids[kids.length - 1];
      const lr = last ? last.getBoundingClientRect() : null;
      const er = el.getBoundingClientRect();
      return {
        viewport: window.innerWidth,
        listRight: Math.round(er.right),
        lastRight: lr ? Math.round(lr.right) : null,
        trailingGap: lr ? Math.round(window.innerWidth - lr.right) : null,
        scrollEnd: el.scrollLeft + el.clientWidth === el.scrollWidth,
      };
    });
    resolve(measured);
  })));
}"""

CURRICULUM_MEASURE = """() => {
  const rows = Array.from(document.querySelectorAll('[data-testid="course-public-lesson-header"]'));
  const first = rows[0];
  const moduleCard = first ? first.closest('div[data-testid], div') : null;
  const rect = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  const bg = (el) => el ? getComputedStyle(el).backgroundColor : null;
  return {
    count: rows.length,
    first: first ? { box: rect(first), bg: bg(first) } : null,
    firstText: first ? first.textContent.slice(0, 40) : null,
    doc: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
  };
}"""

LESSON_MEASURE = """() => {
  const titleEl = Array.from(document.querySelectorAll('*')).find(el => el.children.length === 0 && (el.textContent||'').trim() === 'Python Nasıl Çalışır ve İlk Betik');
  const headings = Array.from(document.querySelectorAll('*')).filter(el => el.children.length === 0 && /Python Nasıl Çalışır/.test(el.textContent||''));
  return {
    occurrences: headings.length,
    boxes: headings.slice(0, 4).map(el => { const r = el.getBoundingClientRect(); return [Math.round(r.y), getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight]; }),
    doc: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
  };
}"""

TABLE_MEASURE = """() => {
  const block = document.querySelector('[data-testid="lesson-block-table-blk-k3b-probe-5col"]');
  if (!block) return null;
  const scroller = block.querySelector('[data-testid^="lesson-block-table-scroll-"]');
  const cells = Array.from(block.querySelectorAll('[data-testid^="lesson-block-table-"] > div > div > div'));
  return {
    doc: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    scroller: scroller ? { cw: scroller.clientWidth, sw: scroller.scrollWidth, right: Math.round(scroller.getBoundingClientRect().right) } : null,
    cellWidths: cells.slice(0, 8).map(el => Math.round(el.getBoundingClientRect().width)),
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}"""


def go(page, path, wait=2600):
    try:
        page.goto(BASE + path, wait_until="domcontentloaded", timeout=25000)
    except Exception as exc:
        print("goto fail", path, exc)
    page.wait_for_timeout(wait)


def shot(page, name):
    page.screenshot(path=f"{OUT}/K3b-{name}.png", full_page=False)


def login(ctx):
    page = ctx.new_page()
    go(page, "/login", 1800)
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
    page.wait_for_timeout(300)
    page.get_by_role("button", name="Giriş Yap").click()
    page.wait_for_timeout(5000)
    print("login url", page.url)
    return page


def set_theme(page, mode):
    go(page, "/settings", 2200)
    try:
        page.get_by_role("tab", name=mode).click(timeout=8000)
        page.wait_for_timeout(1500)
    except Exception as exc:
        print("theme toggle failed", mode, exc)


def capture(page, tag):
    go(page, "/home", 3200)
    print(tag, "RAILS", json.dumps(page.evaluate(RAIL_MEASURE)))
    page.wait_for_timeout(400)
    shot(page, f"home-rail-end-{tag}")

    go(page, f"/course/{COURSE}", 3000)
    try:
        page.get_by_role("tab", name="Müfredat").click(timeout=8000)
        page.wait_for_timeout(1200)
    except Exception as exc:
        print("curriculum tab failed", exc)
    print(tag, "CURRICULUM", json.dumps(page.evaluate(CURRICULUM_MEASURE)))
    shot(page, f"course-curriculum-{tag}")

    go(page, f"/lesson/{LESSON}?courseId=course-beun-python-101", 3200)
    print(tag, "LESSON", json.dumps(page.evaluate(LESSON_MEASURE)))
    shot(page, f"lesson-top-{tag}")

    # scroll to the 5-column table block injected for this probe
    page.evaluate("""() => {
      const el = document.querySelector('[data-testid="lesson-block-table-blk-k3b-probe-5col"]');
      if (el) el.scrollIntoView({block: 'center'});
    }""")
    page.wait_for_timeout(900)
    print(tag, "TABLE", json.dumps(page.evaluate(TABLE_MEASURE)))
    shot(page, f"table-5col-{tag}")


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    for (w, h, tag) in [(390, 844, "390x844"), (320, 568, "320x568"), (768, 1024, "768x1024")]:
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                  is_mobile=w < 600, has_touch=True)
        page = login(ctx)
        capture(page, tag)
        ctx.close()

    # dark theme pass at phone width
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = login(ctx)
    set_theme(page, "Koyu")
    capture(page, "390x844-dark")
    set_theme(page, "Açık")
    browser.close()
