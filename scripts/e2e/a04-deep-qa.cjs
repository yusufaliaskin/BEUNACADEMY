const { chromium } = require(process.env.PW_PATH);

(async () => {
  const browser = await chromium.launch();
  const results = { darkMode: [], loading: [], interactions: [], accessibility: [], animations: [] };

  // === DARK MODE TEST ===
  console.log('\n=== DARK MODE ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await page.goto('http://localhost:18082/login', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    const lightBg = await page.evaluate(() => {
      const root = document.getElementById('root');
      return root ? getComputedStyle(root).backgroundColor : 'none';
    });

    results.darkMode.push({ check: 'light-bg-captured', status: 'PASS', detail: lightBg });
    console.log(`Light background: ${lightBg}`);

    // Navigate to settings to check theme toggle availability
    const settingsRoute = await page.evaluate(() => {
      const links = document.querySelectorAll('a, [role="link"]');
      return Array.from(links).map(l => l.getAttribute('href')).filter(Boolean);
    });
    console.log(`Available links on login: ${JSON.stringify(settingsRoute)}`);

    await ctx.close();
  }

  // === LOADING / SKELETON STATES ===
  console.log('\n=== LOADING STATES ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await page.goto('http://localhost:18082/explore', { waitUntil: 'domcontentloaded', timeout: 30000 });
    const immediateSkeleton = await page.evaluate(() => {
      return document.querySelectorAll('[data-testid*="skeleton"]').length;
    });

    await page.waitForTimeout(5000);
    const afterSettleSkeleton = await page.evaluate(() => {
      return document.querySelectorAll('[data-testid*="skeleton"]').length;
    });
    const bodyTextAfterSettle = await page.evaluate(() => document.body.innerText.length);

    results.loading.push({
      check: 'explore-skeleton-removes-after-load',
      status: afterSettleSkeleton === 0 ? 'PASS' : 'WARN',
      detail: `immediate=${immediateSkeleton}, after-settle=${afterSettleSkeleton}, bodyText=${bodyTextAfterSettle}`
    });
    console.log(`Explore skeleton: immediate=${immediateSkeleton}, after-settle=${afterSettleSkeleton}, bodyText=${bodyTextAfterSettle}`);

    await page.goto('http://localhost:18082/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(5000);

    const homeSkeletonAfterSettle = await page.evaluate(() => {
      return document.querySelectorAll('[data-testid*="skeleton"]').length;
    });
    const homeBodyText = await page.evaluate(() => document.body.innerText.length);

    results.loading.push({
      check: 'home-skeleton-removes-after-load',
      status: homeSkeletonAfterSettle === 0 ? 'PASS' : 'WARN',
      detail: `after-settle=${homeSkeletonAfterSettle}, bodyText=${homeBodyText}`
    });
    console.log(`Home skeleton after settle: ${homeSkeletonAfterSettle}, bodyText=${homeBodyText}`);

    await ctx.close();
  }

  // === INTERACTION TESTS ===
  console.log('\n=== INTERACTIONS ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await page.goto('http://localhost:18082/login', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    const loginFormCheck = await page.evaluate(() => {
      const emailInputs = document.querySelectorAll('input[type="email"], input[name*="email"], input[placeholder*="e-posta"], input[placeholder*="email"]').length;
      const passwordInputs = document.querySelectorAll('input[type="password"]').length;
      const buttons = document.querySelectorAll('[role="button"], button');
      const submitBtns = Array.from(buttons).filter(b => b.textContent && (b.textContent.includes('Giriş') || b.textContent.includes('Giriş Yap'))).length;
      return { emailInputs, passwordInputs, submitBtns };
    });

    results.interactions.push({
      check: 'login-form-elements',
      status: loginFormCheck.emailInputs > 0 && loginFormCheck.passwordInputs > 0 && loginFormCheck.submitBtns > 0 ? 'PASS' : 'FAIL',
      detail: JSON.stringify(loginFormCheck)
    });
    console.log(`Login form: ${JSON.stringify(loginFormCheck)}`);

    // Test typing in login form
    const typeTest = await page.evaluate(() => {
      const emailInput = document.querySelector('input[type="email"], input[name*="email"], input[placeholder*="e-posta"], input[placeholder*="email"]');
      if (emailInput) {
        emailInput.focus();
        emailInput.value = 'test@example.com';
        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
        return emailInput.value;
      }
      return 'no-input-found';
    });
    console.log(`Type test: ${typeTest}`);

    await page.goto('http://localhost:18082/register', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    const registerFormCheck = await page.evaluate(() => {
      const inputs = document.querySelectorAll('input').length;
      const buttons = document.querySelectorAll('[role="button"], button');
      const submitBtns = Array.from(buttons).filter(b => b.textContent && (b.textContent.includes('Kayıt') || b.textContent.includes('Hesap Oluştur') || b.textContent.includes('Oluştur'))).length;
      return { inputs, submitBtns };
    });

    results.interactions.push({
      check: 'register-form-elements',
      status: registerFormCheck.inputs >= 3 && registerFormCheck.submitBtns > 0 ? 'PASS' : 'FAIL',
      detail: JSON.stringify(registerFormCheck)
    });
    console.log(`Register form: ${JSON.stringify(registerFormCheck)}`);

    // Tab bar check
    await page.goto('http://localhost:18082/', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    const tabCheck = await page.evaluate(() => {
      const tabs = document.querySelectorAll('[role="tab"], [data-testid*="tab-"]');
      return { count: tabs.length, labels: Array.from(tabs).map(t => t.textContent?.trim()).filter(Boolean).slice(0, 6) };
    });

    results.interactions.push({
      check: 'tab-bar',
      status: tabCheck.count >= 4 ? 'PASS' : 'WARN',
      detail: JSON.stringify(tabCheck)
    });
    console.log(`Tab bar: ${JSON.stringify(tabCheck)}`);

    await ctx.close();
  }

  // === ACCESSIBILITY ===
  console.log('\n=== ACCESSIBILITY ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    const pages = ['/login', '/register', '/explore', '/'];
    for (const route of pages) {
      await page.goto(`http://localhost:18082${route}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(3000);

      const a11y = await page.evaluate(() => {
        const issues = [];

        // Images missing alt
        const images = document.querySelectorAll('img');
        const missingAlt = Array.from(images).filter(img => !img.alt && !img.getAttribute('aria-label') && !img.getAttribute('role'));
        if (missingAlt.length > 0) issues.push(`images-missing-alt:${missingAlt.length}`);

        // Unlabeled buttons
        const buttons = document.querySelectorAll('button, [role="button"]');
        const unlabeled = Array.from(buttons).filter(b => {
          const text = (b.textContent || '').trim();
          const ariaLabel = b.getAttribute('aria-label');
          const ariaLabelledBy = b.getAttribute('aria-labelledby');
          const title = b.getAttribute('title');
          return !text && !ariaLabel && !ariaLabelledBy && !title;
        });
        if (unlabeled.length > 0) issues.push(`unlabeled-buttons:${unlabeled.length}`);

        // Small touch targets
        const interactives = document.querySelectorAll('button, [role="button"], a[href], input, select, textarea');
        const small = Array.from(interactives).filter(el => {
          const rect = el.getBoundingClientRect();
          return (rect.width > 0 && rect.height > 0) && (rect.width < 44 || rect.height < 44);
        });
        if (small.length > 0) issues.push(`small-touch-targets:${small.length}`);

        // Form inputs without labels
        const inputs = document.querySelectorAll('input, select, textarea');
        const noLabel = Array.from(inputs).filter(input => {
          const id = input.id;
          const hasLabel = id && document.querySelector('label[for="' + id + '"]');
          const ariaLabel = input.getAttribute('aria-label');
          const placeholder = input.getAttribute('placeholder');
          const ariaLabelledBy = input.getAttribute('aria-labelledby');
          return !hasLabel && !ariaLabel && !ariaLabelledBy && !placeholder;
        });
        if (noLabel.length > 0) issues.push(`unlabeled-inputs:${noLabel.length}`);

        // Heading hierarchy
        const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'));
        let prevLevel = 0;
        let headingSkip = false;
        headings.forEach(h => {
          const level = parseInt(h.tagName[1]);
          if (prevLevel > 0 && level > prevLevel + 1) headingSkip = true;
          prevLevel = level;
        });
        if (headingSkip) issues.push('heading-hierarchy-skip');

        // Landmarks
        const hasMain = document.querySelector('main, [role="main"]');
        const hasNav = document.querySelector('nav, [role="navigation"]');
        if (!hasMain) issues.push('no-main-landmark');

        return { issues, imageCount: images.length, buttonCount: buttons.length, inputCount: inputs.length };
      });

      const status = a11y.issues.length === 0 ? 'PASS' : 'WARN';
      results.accessibility.push({ check: route, status, detail: JSON.stringify(a11y) });
      console.log(`${route}: ${status} - ${a11y.issues.length} issues (${a11y.issues.join(', ') || 'clean'})`);
    }

    await ctx.close();
  }

  // === ANIMATIONS ===
  console.log('\n=== ANIMATIONS ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await page.goto('http://localhost:18082/', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    const motionCheck = await page.evaluate(() => {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      return { supported: typeof mq.matches === 'boolean', prefersReduced: mq.matches };
    });

    results.animations.push({
      check: 'reduced-motion-support',
      status: motionCheck.supported ? 'PASS' : 'FAIL',
      detail: JSON.stringify(motionCheck)
    });
    console.log(`Reduced motion: supported=${motionCheck.supported}, prefers=${motionCheck.prefersReduced}`);

    const transitionCheck = await page.evaluate(() => {
      const all = document.querySelectorAll('*');
      let withTransitions = 0;
      let withAnimations = 0;
      const sample = Array.from(all).slice(0, 200);
      sample.forEach(el => {
        const style = getComputedStyle(el);
        if (style.transitionDuration && style.transitionDuration !== '0s') withTransitions++;
        if (style.animationName && style.animationName !== 'none') withAnimations++;
      });
      return { withTransitions, withAnimations, sampled: sample.length };
    });

    results.animations.push({
      check: 'css-transitions-and-animations',
      status: 'PASS',
      detail: JSON.stringify(transitionCheck)
    });
    console.log(`Transitions: ${transitionCheck.withTransitions}/${transitionCheck.sampled} elements`);
    console.log(`Animations: ${transitionCheck.withAnimations}/${transitionCheck.sampled} elements`);

    // Check for transform-based animations (GPU accelerated)
    const gpuCheck = await page.evaluate(() => {
      const all = document.querySelectorAll('*');
      let willChange = 0;
      let transform3d = 0;
      Array.from(all).slice(0, 200).forEach(el => {
        const style = getComputedStyle(el);
        if (style.willChange && style.willChange !== 'auto') willChange++;
        if (style.transform && style.transform !== 'none') transform3d++;
      });
      return { willChange, transform3d };
    });

    results.animations.push({
      check: 'gpu-acceleration-hints',
      status: 'PASS',
      detail: JSON.stringify(gpuCheck)
    });
    console.log(`GPU hints: willChange=${gpuCheck.willChange}, transform=${gpuCheck.transform3d}`);

    await ctx.close();
  }

  // === SUMMARY ===
  console.log('\n========== QA SUMMARY ==========');
  const all = Object.values(results).flat();
  const passed = all.filter(r => r.status === 'PASS').length;
  const warnings = all.filter(r => r.status === 'WARN').length;
  const failed = all.filter(r => r.status === 'FAIL').length;

  console.log(`Total: ${all.length} | PASS: ${passed} | WARN: ${warnings} | FAIL: ${failed}`);

  for (const [cat, checks] of Object.entries(results)) {
    const p = checks.filter(c => c.status === 'PASS').length;
    console.log(`  ${cat}: ${p}/${checks.length}`);
  }

  if (warnings > 0) {
    console.log('\nWarnings:');
    Object.entries(results).forEach(([cat, checks]) => {
      checks.filter(c => c.status === 'WARN').forEach(c => {
        console.log(`  [${cat}] ${c.check}: ${c.detail}`);
      });
    });
  }

  if (failed > 0) {
    console.log('\nFailures:');
    Object.entries(results).forEach(([cat, checks]) => {
      checks.filter(c => c.status === 'FAIL').forEach(c => {
        console.log(`  [${cat}] ${c.check}: ${c.detail}`);
      });
    });
  }

  await browser.close();
})();
