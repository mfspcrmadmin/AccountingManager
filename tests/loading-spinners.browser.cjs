// Computed-style and interaction checks only. No screenshots or preview files.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const html = fs.readFileSync('app/widget.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<link[^>]*href="\.\/([^"?]+)"[^>]*>/g, (_, file) => '<style>' + fs.readFileSync('app/' + file, 'utf8') + '</style>');
    await page.setContent(html);
    for (const file of ['config', 'helpers', 'dom', 'inline-feedback', 'payments', 'render-payments', 'render-invoices', 'render-accounting', 'render', 'supplier-activity', 'progressive-table', 'empty-states']) {
      await page.addScriptTag({ path: 'app/scripts/' + file + '.js' });
    }
    await page.evaluate(() => {
      const ns = window.AccountingManagerApp;
      const state = window.state = ns.createInitialState(), elements = ns.getElements();
      state.supplierId = '1'; state.supplier = { id: '1', Vendor_Name: 'Hotel', TP_Reference: 'SUP-1' };
      state.supplierActivityLoaded.invoices = true;
      const renderer = ns.createRenderer(elements, state, ns.helpers, ns.FIELD_CANDIDATES);
      window.testRenderer = renderer;
      const renderAll = () => {
        renderer.renderTabs(); renderer.renderSupplierContext();
        renderer.renderSupplierRelatedActivity(state.supplierInvoices, state.supplierPayments);
      };
      const activity = ns.createSupplierActivityModule({ state, elements, helpers: ns.helpers, renderer,
        renderAll, debugError() {}, loadPaymentsForSupplier() {
          window.reads = (window.reads || 0) + 1;
          return new Promise(resolve => { window.finishPayments = resolve; });
        }
      });
      elements.supplierRelatedTabPayments.onclick = () => activity.setSupplierActivityTab('payments');
      renderAll();
    });
    await page.locator('#supplier-related-tab-payments').click();
    const spinner = page.locator('#supplier-payments-empty .widget-loading-spinner');
    await spinner.waitFor({ state: 'visible' });
    assert.equal(await spinner.evaluate(el => getComputedStyle(el).width), '26px');
    assert.equal(await spinner.evaluate(el => getComputedStyle(el).animationName), 'widget-loading-spin');
    assert.equal(await page.locator('#supplier-payments-table-wrap').getAttribute('aria-busy'), 'true');
    assert.equal(await page.evaluate(() => window.reads), 1);
    await page.evaluate(() => finishPayments([]));
    await spinner.waitFor({ state: 'detached' });
    assert.match(await page.locator('#supplier-payments-empty').innerText(), /No payments/);
    await page.evaluate(() => {
      const fixture = document.createElement('section');
      fixture.innerHTML = '<div id="loading-panel" class="empty-state"><p>Loading related information...</p></div>' +
        '<p id="loading-contact" role="status">Loading contacts...</p>' +
        '<table><tbody><tr><td id="closure-saving" class="numeric-cell booking-closure-variance is-gain" data-loading-state="inline">Saving €34.12</td><td id="closure-saving-suffix" class="numeric-cell booking-closure-variance is-gain">Saving 42,02 €</td></tr></tbody></table>' +
        '<p id="saving-operation" role="status">Saving changes…</p>' +
        '<div id="loading-plain" role="status">Loading payment details...</div>' +
        '<p id="loading-explicit" role="status"><span class="inline-feedback-spinner" aria-hidden="true"></span><span>Loading invoice...</span></p>';
      document.body.append(fixture);
    });
    await page.waitForFunction(() => document.getElementById('loading-panel').dataset.loadingState === 'panel');
    await page.waitForFunction(() => !document.getElementById('closure-saving').hasAttribute('data-loading-state'));
    for (const id of ['closure-saving', 'closure-saving-suffix']) {
      assert.equal(await page.locator('#' + id).getAttribute('data-loading-state'), null);
      assert.equal(await page.locator('#' + id).evaluate(el => getComputedStyle(el, '::before').content), 'none');
    }
    assert.equal(await page.locator('#saving-operation').getAttribute('data-loading-state'), 'inline');
    assert.equal(await page.locator('#saving-operation').evaluate(el => getComputedStyle(el, '::before').animationName), 'widget-loading-spin');
    await page.evaluate(() => { document.getElementById('saving-operation').textContent = 'Saving €42.02'; });
    await page.waitForFunction(() => !document.getElementById('saving-operation').hasAttribute('data-loading-state'));
    for (const id of ['loading-panel', 'loading-contact', 'loading-plain']) {
      assert.equal(await page.locator('#' + id).evaluate(el => getComputedStyle(el, '::before').animationName), 'widget-loading-spin');
    }
    assert.equal(await page.locator('#loading-panel p').getAttribute('data-loading-state'), null);
    assert.equal(await page.locator('#loading-explicit').evaluate(el => getComputedStyle(el, '::before').content), 'none');
    assert.equal(await page.locator('#loading-explicit .inline-feedback-spinner').isVisible(), true);
    await page.evaluate(() => { document.getElementById('loading-contact').textContent = 'Could not load contacts.'; });
    await page.waitForFunction(() => !document.getElementById('loading-contact').hasAttribute('data-loading-state'));
    for (const type of ['invoice', 'payment']) {
    for (const loadingInitial of [true, false]) {
      await page.evaluate(({ initial, type }) => {
        testRenderer.renderSupplierActivityDetailPopup({
          isOpen: true, type: type, isLoading: initial,
          record: { id: 'i1', Name: 'Invoice', Invoice_Total: 100 },
          lines: initial ? [] : [{ id: 'line1', Amount: 100, _serviceProductDescription: 'Service' }],
          allocations: initial ? [] : [{ id: 'allocation1', Allocated_Amount: 100 }],
          table: { loadingInitial: initial, loadingMore: !initial, hasMore: true, onLoadMore() {} }
        });
      }, { initial: loadingInitial, type: type });
      const footer = page.locator('#supplier-activity-detail-content .progressive-table-footer');
      await page.waitForFunction(() => document.querySelector('#supplier-activity-detail-content .progressive-table-footer')?.hasAttribute('data-loading-state'));
      assert.equal(await footer.locator('.progressive-table-spinner').isVisible(), true);
      assert.equal(await footer.locator('span[data-loading-state]').count(), 0);
      assert.equal(await footer.evaluate(el => getComputedStyle(el, '::before').content), 'none');
      assert.equal(await page.locator('#supplier-activity-detail-content .supplier-invoice-lines').evaluate(section => {
        let count = 0;
        for (const el of section.querySelectorAll('*')) {
          if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
          if (el.classList.contains('progressive-table-spinner')) count++;
          for (const pseudo of ['::before', '::after']) {
            const style = getComputedStyle(el, pseudo);
            if (style.content !== 'none' && style.content !== 'normal' && style.animationName.includes('spin')) count++;
          }
        }
        return count;
      }), 1);
    }
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('#loading-panel').evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('#loading-panel').evaluate(el => el.scrollWidth <= el.clientWidth), true);
    await page.evaluate(() => { document.getElementById('loading-panel').hidden = true; });
    assert.equal(await page.locator('#loading-panel').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Loading spinners: Payments, shared statuses, no duplicates, completion, errors, mobile and reduced motion passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
