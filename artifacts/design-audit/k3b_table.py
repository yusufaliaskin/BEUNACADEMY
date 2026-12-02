import json, sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:18081"
ROOT = "C:/Users/yusuf/Desktop/BEUN Academy/artifacts/design-audit"
PHASE = sys.argv[1] if len(sys.argv) > 1 else "before"
OUT = f"{ROOT}/{PHASE}"
EMAIL, PASSWORD = "k3b.student@example.test", "K3bPass!2026"
LESSON = "lesson-beun-python-m1-l1"
BLOCK = "blk-k3b-probe-5col"

MEASURE = """(blockId) => {
  const block = document.querySelector(`[data-testid="lesson-block-table-${blockId}"]`);
  if (!block) return { found: false };
  const scroller = block.querySelector(`[data-testid="lesson-block-table-scroll-${blockId}"]`);
  const table = block.querySelector(`[data-testid="lesson-block-table-${blockId}"] > div > div`) || null;
  const header = block.querySelector('[data-testid^="lesson-block-table-cell-"]');
  const doc = document.documentElement;
  const scrollerBox = scroller ? scroller.getBoundingClientRect() : null;
  const cells = Array.from(block.querySelectorAll('[data-testid^="lesson-block-table-cell-"], div')).filter(el => {
    const s = getComputedStyle(el);
    return s.paddingLeft === '10px' && s.paddingTop === '8px';
  }).map(el => ({
    id: el.getAttribute('data-testid'),
    w: Math.round(el.getBoundingClientRect().width),
  }));
  return {
    found: true,
    scroller: scrollerBox ? { cw: Math.round(scrollerBox.width), sw: scroller.scrollWidth, x: Math.round(scrollerBox.x), right: Math.round(scrollerBox.right), overflowX: getComputedStyle(scroller).overflowX } : null,
    doc: [doc.scrollWidth, doc.clientWidth],
    pageOverflow: doc.scrollWidth - doc.clientWidth,
    cells: cells.slice(0, 10),
    firstCellId: header ? header.getAttribute('data-testid') : null,
  };
}"""


def go(page, path, wait=3000):
    page.goto(BASE + path, wait_until="domcontentloaded", timeout=25000)
    page.wait_for_timeout(wait)


def login(ctx):
    page = ctx.new_page()
    go(page, "/login", 1800)
    page.get_by_placeholder("ornek@beun.edu.tr").fill(EMAIL)
    page.locator('input[type="password"]').first.fill(PASSWORD)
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
    go(page, f"/lesson/{LESSON}?courseId=course-beun-python-101", 3600)
    page.evaluate("""(blockId) => {
      const el = document.querySelector(`[data-testid="lesson-block-table-${blockId}"]`);
      if (el) el.scrollIntoView({ block: 'center' });
    }""", BLOCK)
    page.wait_for_timeout(900)
    print(tag, "TABLE", json.dumps(page.evaluate(MEASURE, BLOCK)))
    page.screenshot(path=f"{OUT}/K3b-table-5col-{tag}.png")


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel="chrome")
    for (w, h, tag) in [(390, 844, "390x844"), (320, 568, "320x568"), (768, 1024, "768x1024")]:
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                  is_mobile=w < 600, has_touch=True)
        capture(login(ctx), tag)
        ctx.close()

    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = login(ctx)
    set_theme(page, "Koyu")
    capture(page, "390x844-dark")
    set_theme(page, "Açık")
    browser.close()
