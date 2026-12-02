import json
from playwright.sync_api import sync_playwright
BASE="http://localhost:18081"; OUT="C:/Users/yusuf/Desktop/BEUN Academy/artifacts/motion"
SAMPLE = open('artifacts/motion/_sample.js').read() if False else None
JS = r"""
([selector, duration]) => new Promise((resolve) => {
  const t0 = performance.now(); const out = [];
  function tick(){ const el=document.querySelector(selector); const e=performance.now()-t0;
    if (el){ const cs=getComputedStyle(el); const m=cs.transform; let tx=null;
      if(m&&m!=='none'){const n=m.match(/-?[\d.]+/g).map(Number); if(n.length>=6) tx=n[4];}
      out.push({t:Math.round(e),tx,w:parseFloat(cs.width)}); }
    if(e<duration) requestAnimationFrame(tick); else resolve({samples:out}); }
  requestAnimationFrame(tick); })
"""
R={}
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,channel="chrome")
    for w,h,tag in [(320,640,"w320"),(1024,768,"w1024")]:
        c=b.new_context(viewport={"width":w,"height":h},is_mobile=True,has_touch=True)
        pg=c.new_page(); pg.goto(BASE+"/onboarding",wait_until="networkidle")
        try: pg.wait_for_selector('[data-testid="brand-intro"]',state="detached",timeout=15000)
        except Exception: pass
        pg.wait_for_timeout(500)
        g=pg.get_by_test_id("onboarding-guest")
        if g.count(): g.first.click(); pg.wait_for_timeout(3000)
        lens='[data-testid="beun-tab-bar-lens"]'
        R[tag+"_url"]=pg.url
        R[tag+"_lens_present"]=pg.locator(lens).count()
        R[tag+"_rail_present"]=pg.locator('[data-testid="adaptive-nav-rail"]').count()
        if pg.locator(lens).count():
            pg.wait_for_timeout(600)
            pg.evaluate("([s,d])=>{window.__m=(" + JS.strip() + ")([s,d])}",[lens,900])
            pg.wait_for_timeout(50)
            pg.get_by_test_id("tab-item-explore").first.click()
            pg.wait_for_timeout(950)
            m=pg.evaluate("window.__m"); s=m.get("samples") or []
            R[tag+"_lens_explore"]={"frames":len(s),"tx_first":s[0] if s else None,"tx_last":s[-1] if s else None,
                "distinct_tx":sorted({round(x["tx"],2) for x in s if x["tx"] is not None})}
            R[tag+"_after_url"]=pg.url
            pg.screenshot(path=f"{OUT}/runtime-{tag}-explore.png")
        c.close()
    with open(OUT+"/motion-runtime-metrics-5.json","w",encoding="utf-8") as f: json.dump(R,f,ensure_ascii=True,indent=2)
    print(json.dumps(R,ensure_ascii=True,indent=2)[:4000])
    b.close()
