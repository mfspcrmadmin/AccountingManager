// DOM/layout validation only: never writes screenshots, traces or preview artifacts.
const { chromium } = require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let html = fs.readFileSync('app/widget.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    html = html.replace(/<link[^>]*href="\.\/([^"?]+)"[^>]*>/g, (_, file) => '<style>' + fs.readFileSync('app/' + file, 'utf8') + '</style>');
    await page.setContent(html);
    assert.equal(await page.locator('#supplier-activity-panel').isVisible(), false);
    for (const file of ['config', 'helpers', 'country-flags', 'dom', 'inline-feedback', 'payments', 'supplier-accounting-info', 'render-payments', 'render-invoices', 'render-accounting', 'render', 'supplier-workspace', 'supplier-view']) {
      await page.addScriptTag({ path: `app/scripts/${file}.js` });
    }
    await page.evaluate(() => {
      const ns = window.AccountingManagerApp;
      const state = window.testState = ns.createInitialState();
      const elements = window.testElements = ns.getElements();
      const renderer = window.testRenderer = ns.createRenderer(elements, state, ns.helpers, ns.FIELD_CANDIDATES);
      window.draw = () => {
        renderer.renderTabs(); renderer.renderSupplierContext();
        renderer.renderSupplierRelatedActivity(state.supplierInvoices, state.supplierPayments);
      };
      window.select = (mode, longName = false) => {
        const record = { id: '1', Vendor_Name: longName ? 'Hotel Palacio de las Artes y las Ciencias & Restaurante Internacional con un nombre largo para identificar el proveedor completo' : 'Hotel Central', TP_Reference: 'SUP-001', Vendor_Type: 'Hotel', Supplier_Category: 'Accommodation', Destination: 'Spain', Subdestination: 'Barcelona', Ezus_Supplier_API: 'EZ-001' };
        state.supplierId = '1'; state.supplier = mode === 'ready' ? record : null;
        state.supplierSearchOpen = false;
        state.supplierIndex['1'] = record;
        elements.supplierSearch.value = record.TP_Reference;
        state.supplierLoad = { id: '1', record, isLoading: mode === 'loading' || mode === 'slow', slow: mode === 'slow', error: mode === 'error' ? 'Could not load supplier data. Try again.' : '' };
        draw();
      };
      window.testWorkspace = ns.createSupplierWorkspaceModule({
        MODULES: ns.MODULES, FIELD_CANDIDATES: ns.FIELD_CANDIDATES, helpers: ns.helpers, state, elements, renderer,
        renderAll: window.draw, debugError() {}, closeCreateInvoicePanel() {}, resetInvoiceCreateSettlementState() {},
        resetInvoiceCreateFormAfterCreate() {}, applyInvoiceCreateSupplierTaxDefaults() {},
        crm: { async getRecord(module, id) { return { id, Vendor_Name: 'Retried hotel', TP_Reference: 'SUP-001' }; } },
        loadInvoicesForSupplier: async () => [], loadPaymentsForSupplier: async () => []
      });
      ns.bindSupplierView(document.getElementById('tab-suppliers'));
      elements.closeSupplierWorkspace.addEventListener('click', window.testWorkspace.onCloseSupplierWorkspaceClick);
      draw();
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal((await page.locator('#supplier-info-empty').innerText()).trim(), '');
    assert.equal(await page.locator('#supplier-header-identity').isVisible(), false);
    await page.evaluate(() => {
      select('ready');
      testState.supplierActivityLoading = { invoices: true, payments: true }; draw();
    });
    assert.equal(await page.locator('#supplier-activity-panel').isVisible(), true);
    await page.evaluate(() => { testState.supplierActivityLoading.payments = false; draw(); });
    assert.equal(await page.locator('#supplier-activity-panel').isVisible(), true);
    await page.evaluate(() => { testState.supplierActivityLoading.invoices = false; draw(); });
    assert.equal(await page.locator('#supplier-activity-panel').isVisible(), true);
    await page.evaluate(() => select('loading'));
    assert.equal(await page.locator('#supplier-header-name').innerText(), 'Hotel Central');
    assert.equal(await page.locator('#supplier-search').inputValue(), 'SUP-001');
    assert.equal(await page.locator('#supplier-loading-skeleton').isVisible(), true);
    assert.match(await page.locator('#supplier-load-message').innerText(), /Loading supplier/);
    assert.equal(await page.locator('#create-invoice-from-supplier').isDisabled(), true);
    assert.equal(await page.locator('#close-supplier-workspace').isEnabled(), true);
    await page.evaluate(() => select('slow'));
    assert.match(await page.locator('#supplier-load-message').innerText(), /Still loading/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('.supplier-skeleton-line').first().evaluate(e => getComputedStyle(e).animationName), 'none');
    await page.evaluate(() => select('error'));
    assert.equal(await page.locator('#supplier-header-name').innerText(), 'Hotel Central');
    assert.equal(await page.locator('#retry-supplier-load').isVisible(), true);
    await page.locator('#retry-supplier-load').click();
    await page.waitForFunction(() => testState.supplier && testState.supplier.Vendor_Name === 'Retried hotel');
    assert.equal(await page.locator('#retry-supplier-load').isVisible(), false);

    const metrics = [];
    for (const width of [1600, 1440, 1280, 1200, 1100, 1024, 960, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => select('ready', true));
      const result = await page.evaluate(() => {
        const header = document.getElementById('supplier-unified-header');
        const zones = ['search-panel', 'supplier-header-identity', 'supplier-header-sync', 'supplier-header-actions'].map(id => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, center: (r.top + r.bottom) / 2 };
        });
        return { width: innerWidth, headerWidth: header.getBoundingClientRect().width, overflow: header.scrollWidth > header.clientWidth + 1, pageOverflow: document.documentElement.scrollWidth > innerWidth + 1, zones };
      });
      assert.equal(result.overflow, false, JSON.stringify(result));
      assert.equal(result.pageOverflow, false, JSON.stringify(result));
      for (const zone of result.zones) { assert.ok(zone.left >= 0 && zone.right <= width + 1, JSON.stringify(result)); }
      assert.equal(result.zones[0].width, 260, JSON.stringify(result));
      if (width >= 1200) {
        // All FOUR blocks must share one row; no full-width search row.
        for (let i = 1; i < result.zones.length; i++) {
          assert.ok(result.zones[i].left > result.zones[i - 1].right, JSON.stringify(result));
          assert.ok(Math.abs(result.zones[i].center - result.zones[0].center) < 2, JSON.stringify(result));
        }
        assert.ok(result.zones[2].width < 360, JSON.stringify(result));
        assert.ok(result.zones[3].left - result.zones[2].right <= 17, JSON.stringify(result));
      } else if (width >= 768) {
        assert.ok(result.zones[1].left > result.zones[0].right, JSON.stringify(result));
        assert.ok(result.zones[2].top > result.zones[0].bottom, JSON.stringify(result));
      }
      assert.equal(await page.locator('#supplier-header-connection-reference').isVisible(), true);
      assert.equal(await page.locator('#supplier-header-connection-reference').innerText(), 'SUP-001');
      assert.equal(await page.locator('#supplier-header-location-text').textContent(), 'Spain \u00b7 Barcelona');
      assert.equal(await page.locator('#supplier-header-location > svg').count(), 1);
      assert.equal(await page.locator('#create-invoice-from-supplier').isEnabled(), true);
      assert.equal(await page.locator('#supplier-header-name').evaluate(e => e.scrollWidth <= e.clientWidth + 1), true);
      assert.equal(await page.locator('#supplier-header-name').evaluate(e => getComputedStyle(e).fontSize), '22px');
      const closedIdentity = await page.locator('#supplier-header-identity').boundingBox();
      await page.locator('#change-supplier').click();
      const openIdentity = await page.locator('#supplier-header-identity').boundingBox();
      assert.ok(Math.abs(openIdentity.x - closedIdentity.x) < 1 && Math.abs(openIdentity.y - closedIdentity.y) < 1, JSON.stringify({ width, closedIdentity, openIdentity }));
      const inputRow = await page.locator('#supplier-search').boundingBox();
      const cancelRow = await page.locator('#collapse-supplier-search').boundingBox();
      assert.ok(Math.abs((inputRow.y + inputRow.height / 2) - (cancelRow.y + cancelRow.height / 2)) < 1);
      assert.equal(await page.locator('#collapse-supplier-search').getAttribute('title'), 'Cancel search');
      await page.locator('#collapse-supplier-search').click();
      const buttons = await page.locator('#supplier-header-actions button').evaluateAll(nodes => nodes.map(e => {
        const r = e.getBoundingClientRect(), css = getComputedStyle(e);
        return { width: r.width, height: r.height, wrap: css.whiteSpace, overflow: e.scrollWidth > e.clientWidth + 1 };
      }));
      assert.ok(buttons.every(button => button.height >= 34 && button.height <= 36 && button.wrap === 'nowrap' && !button.overflow), JSON.stringify({ width, buttons }));
      const linkStyles = await page.locator('#supplier-header-actions .supplier-quick-link').evaluateAll(nodes => nodes.map(e => ({ background: getComputedStyle(e).backgroundColor, border: getComputedStyle(e).borderTopColor })));
      assert.ok(linkStyles.every(style => style.background === 'rgba(0, 0, 0, 0)' && style.border === 'rgba(0, 0, 0, 0)'), JSON.stringify(linkStyles));
      if (width >= 1440) {
        const statusWidth = await page.locator('#supplier-header-ezus-status').evaluate(e => e.getBoundingClientRect().width);
        assert.ok(statusWidth < 220, String(statusWidth));
        const groups = await page.locator('#supplier-header-actions .supplier-action-group').evaluateAll(nodes => nodes.map(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, center: (r.top + r.bottom) / 2 }; }));
        assert.ok(groups[1].left > groups[0].right && Math.abs(groups[1].center - groups[0].center) < 2, JSON.stringify(groups));
      }
      metrics.push({ width, headerWidth: result.headerWidth, searchWidth: result.zones[0].width, singleRow: result.zones[3].left > result.zones[2].right && result.zones[2].left > result.zones[1].right });
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => select('ready'));
    await page.evaluate(() => {
      testState.supplierActivityLoaded.invoices = true;
      testState.supplierInvoices = [{ id: 'i1', Name: 'INV-2026-1', Status: 'Open', Invoice_Date: '2026-11-24', _supplierPaymentDates: [] }]; draw();
    });
    for (const width of [1440, 1024, 900, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate(() => {
        const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
        return { info: rect('.supplier-context-panel'), activity: rect('#supplier-activity-panel'), stats: rect('#supplier-activity-stats'), main: rect('#supplier-workspace-main'), overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert.equal(layout.overflow, false, JSON.stringify({ width, layout }));
      if (layout.main.width >= 900) {
        assert.ok(layout.activity.left > layout.info.right, JSON.stringify({ width, layout }));
        assert.ok(Math.abs(layout.info.top - layout.activity.top) < 1, JSON.stringify({ width, layout }));
        assert.ok(Math.abs(layout.stats.width - layout.main.width) < 1, JSON.stringify({ width, layout }));
      } else {
        assert.ok(layout.activity.top >= layout.info.bottom, JSON.stringify({ width, layout }));
      }
      assert.equal(await page.locator('#supplier-invoices-table-body tr').count(), 1);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const activityTabs = [];
    for (const tab of ['basic', 'financial', 'payment', 'address']) {
      await page.evaluate(tab => {
        testState.supplier.Payment_Conditions = Array.from({ length: 45 }, (_, i) => 'Payment condition ' + i).join('\n');
        testState.supplierInfoTab = tab; draw();
      }, tab);
      const geometry = await page.evaluate(() => {
        const activity = document.getElementById('supplier-activity-panel').getBoundingClientRect();
        const info = document.querySelector('.supplier-context-panel').getBoundingClientRect();
        const tabs = document.getElementById('supplier-info-tabs');
        return { top: activity.top, height: activity.height, infoTop: info.top, infoHeight: info.height, tabsWidth: tabs.clientWidth,
          tabWidths: Array.from(tabs.children, e => e.getBoundingClientRect().width), tabsOverflow: tabs.scrollHeight > tabs.clientHeight || tabs.scrollWidth > tabs.clientWidth,
          scrollable: document.getElementById('supplier-info-content').scrollHeight > document.getElementById('supplier-info-content').clientHeight };
      });
      assert.equal(geometry.tabsOverflow, false, JSON.stringify(geometry));
      assert.ok(geometry.tabWidths.every(width => Math.abs(width * 4 - geometry.tabsWidth) < 2), JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.infoTop - geometry.top) < 1 && Math.abs(geometry.infoHeight - geometry.height) < 1, JSON.stringify(geometry));
      if (tab === 'payment') assert.equal(geometry.scrollable, true);
      activityTabs.push(geometry);
    }
    assert.ok(activityTabs.every(row => Math.abs(row.top - activityTabs[0].top) < 1 && row.height === activityTabs[0].height), JSON.stringify(activityTabs));
    await page.evaluate(() => { testState.supplierPayments = Array.from({ length: 25 }, (_, i) => ({ id: 'pay-' + i, Name: 'Payment ' + i, Payment_Amount: 40, Payment_Account: { name: 'Bank' } })); });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const modes = [];
      for (const mode of ['invoices', 'payments', 'invoices']) {
        await page.evaluate(mode => { testState.supplierActivityTab = mode; draw(); }, mode);
        const metric = await page.evaluate(() => {
          const panel = document.getElementById('supplier-activity-panel').getBoundingClientRect();
          const button = document.querySelector('.supplier-export-button:not([hidden])').getBoundingClientRect();
          const table = document.querySelector('#supplier-activity-panel .activity-table-wrap:not([hidden])').getBoundingClientRect();
          return { panelTop: panel.top, panelHeight: panel.height, exportX: button.x, exportY: button.y, exportWidth: button.width, exportHeight: button.height, tableTop: table.top, tableHeight: table.height };
        });
        modes.push(metric);
        const bounds = await page.evaluate(() => {
          const panel = document.getElementById('supplier-activity-panel').getBoundingClientRect();
          const tabs = document.querySelector('.supplier-activity-header-actions .segmented-control').getBoundingClientRect();
          const buttons = Array.from(document.querySelectorAll('.supplier-activity-header-actions .segmented-control-button'), button => {
            const rect = button.getBoundingClientRect();
            return { left: rect.left, right: rect.right, scroll: button.scrollWidth, client: button.clientWidth };
          });
          return { panel: { left: panel.left, right: panel.right }, tabs: { left: tabs.left, right: tabs.right }, buttons };
        });
        assert.ok(bounds.tabs.left >= bounds.panel.left && bounds.tabs.right <= bounds.panel.right + 1, JSON.stringify({ width, bounds }));
        assert.ok(bounds.buttons.every(button => button.left >= bounds.tabs.left - 1 && button.right <= bounds.tabs.right + 1 && button.scroll <= button.client + 1), JSON.stringify({ width, bounds }));
        assert.equal(await page.getByRole('button', { name: 'Export ' + mode, exact: true }).isEnabled(), true);
      }
      assert.ok(modes.every(mode => Object.keys(mode).every(key => Math.abs(mode[key] - modes[0][key]) < 1)), JSON.stringify({ width, modes }));
      assert.equal(modes[0].exportWidth, 100);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { testState.supplierInfoTab = 'basic'; draw(); });
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('#supplier-accounting-shortcut').click();
      assert.equal(await page.evaluate(() => testState.supplierInfoTab), 'financial');
      const editor = page.locator('#supplier-info-content [data-supplier-account-editor]');
      assert.equal(await editor.locator('[data-account-edit]').evaluate(e => e === document.activeElement), true);
      assert.equal(await editor.locator('[data-account-display]').innerText(), 'Not assigned');
      assert.equal(await editor.locator('[data-account-value]').isVisible(), false);
      const request = page.locator('#supplier-info-content [data-supplier-account-request]');
      assert.equal(await request.innerText(), 'Request account');
      assert.equal(await request.evaluate(e => e.scrollWidth <= e.clientWidth + 1), true);
      assert.equal(await request.evaluate(e => getComputedStyle(e).whiteSpace), 'nowrap');
      await editor.locator('[data-account-edit]').click();
      const input = editor.locator('[data-account-value]');
      assert.equal(await input.isVisible(), true);
      assert.equal(await input.evaluate(e => e === document.activeElement), true);
      await input.fill('004001');
      await input.press('Escape');
      assert.equal(await input.isVisible(), false);
      assert.equal(await editor.locator('[data-account-display]').innerText(), 'Not assigned');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { testState.supplier.Cuenta_Contable = '004001'; draw(); });
    assert.equal(await page.locator('#supplier-info-content [data-account-display]').innerText(), '004001');
    assert.match(await page.locator('#supplier-accounting-shortcut').innerText(), /assigned/);
    assert.equal(await page.locator('#supplier-info-content [data-supplier-account-request]').count(), 0);
    await page.evaluate(() => { testState.supplierInfoTab = 'basic'; draw(); });
    await page.evaluate(() => { testState.supplierInvoices = []; draw(); });
    await page.evaluate(() => {
      document.execCommand = command => { if (command === 'copy') { window.copiedCode = document.activeElement.value; return true; } return false; };
    });
    const codeTag = page.getByRole('button', { name: 'Copy supplier code', exact: true });
    await codeTag.click();
    await page.waitForFunction(() => document.querySelector('[data-supplier-code-label]').textContent === 'Copied');
    assert.equal(await page.evaluate(() => window.copiedCode), 'SUP-001');
    assert.equal(await page.locator('#supplier-header-connection-reference .supplier-code-check-icon').isVisible(), true);
    await page.evaluate(() => draw());
    assert.equal(await page.locator('[data-supplier-code-label]').innerText(), 'Copied');
    await page.waitForFunction(() => document.querySelector('[data-supplier-code-label]').textContent === 'SUP-001');
    const close = page.getByRole('button', { name: 'Close supplier', exact: true });
    assert.equal((await close.innerText()).trim(), '');
    assert.equal(await close.getAttribute('title'), 'Close supplier');
    assert.equal(await close.locator('svg').count(), 1);
    await page.keyboard.press('Tab');
    await close.focus();
    assert.notEqual(await close.evaluate(e => getComputedStyle(e).outlineStyle), 'none');
    const details = page.locator('.supplier-sync-details summary');
    const beforeDetails = await page.locator('#supplier-unified-header').boundingBox();
    await details.click();
    await page.waitForFunction(() => document.querySelector('.supplier-sync-details summary').getAttribute('aria-expanded') === 'true');
    assert.equal(await page.locator('#supplier-sync-details-content').isVisible(), true);
    assert.equal(await page.locator('#supplier-ezus-sync-result').isVisible(), false);
    assert.equal(await page.locator('#supplier-sync-details-content dt').allTextContents().then(values => values.join('|')), 'Ezus API|Last sync|Synced by');
    assert.equal(await page.locator('#supplier-ezus-api-value').innerText(), 'EZ-001');
    assert.equal(await page.locator('#copy-supplier-ezus-api .supplier-code-copy-icon').innerHTML(), await page.locator('#supplier-header-connection-reference .supplier-code-copy-icon').innerHTML());
    await page.getByRole('button', { name: 'Copy Ezus API', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('copy-supplier-ezus-api').getAttribute('aria-label') === 'Copied Ezus API');
    assert.equal(await page.evaluate(() => window.copiedCode), 'EZ-001');
    assert.equal(await page.locator('#copy-supplier-ezus-api .supplier-code-check-icon').isVisible(), true);
    const afterDetails = await page.locator('#supplier-unified-header').boundingBox();
    assert.equal(afterDetails.height, beforeDetails.height);
    await page.keyboard.press('Escape');
    assert.equal(await details.getAttribute('aria-expanded'), 'false');
    assert.equal(await details.evaluate(e => e === document.activeElement), true);
    assert.equal(await page.locator('#supplier-header-ezus-status').evaluate(e => getComputedStyle(e).color), 'rgb(39, 103, 73)');
    await page.evaluate(() => {
      select('ready');
      const input = document.createElement('input'); input.id = 'focused-detail-test'; input.value = 'Editing';
      testElements.supplierInfoContent.append(input); input.focus(); draw();
    });
    assert.equal(await page.locator('#focused-detail-test').inputValue(), 'Editing');
    assert.equal(await page.locator('#focused-detail-test').evaluate(e => e === document.activeElement), true);
    await page.evaluate(() => {
      select('ready'); testState.supplierSync = { id: '1', isLoading: true }; draw();
    });
    assert.equal(await page.locator('#supplier-header-ezus-status').innerText(), 'Syncing from Ezus…');
    assert.equal(await page.locator('#sync-supplier-with-ezus').getAttribute('aria-busy'), 'true');
    assert.equal(await page.locator('#sync-supplier-with-ezus').isDisabled(), true);
    assert.equal(await page.locator('#sync-supplier-with-ezus svg').count(), 1);
    assert.match(await page.locator('#sync-supplier-with-ezus').innerText(), /Syncing/);
    assert.equal(await page.locator('#supplier-loading-skeleton').isVisible(), false);
    await page.evaluate(() => { testState.supplierSync = { id: '1', error: 'Ezus unavailable' }; draw(); });
    assert.equal(await page.locator('#supplier-header-ezus-status').innerText(), 'Sync failed');
    assert.equal(await page.locator('#supplier-ezus-sync-result').textContent(), 'Result: Ezus unavailable');
    await page.evaluate(() => { testState.supplierSync = null; testState.supplier.Ezus_Supplier_API = ''; draw(); });
    assert.equal(await page.locator('#see-supplier-in-ezus').isDisabled(), true);
    assert.equal(await page.locator('#supplier-header-ezus-status').innerText(), 'Not connected to Ezus');

    assert.equal(await page.locator('#supplier-search-area').isVisible(), false);
    assert.equal(await page.locator('#supplier-header-identity #close-supplier-workspace').count(), 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('#change-supplier').click();
    await page.waitForFunction(() => Math.abs(document.getElementById('search-panel').getBoundingClientRect().width - 260) < 1);
    assert.equal(await page.locator('#supplier-search').evaluate(e => e === document.activeElement), true);
    assert.equal(await page.locator('#change-supplier').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#supplier-search').inputValue(), '');
    assert.equal(await page.locator('#supplier-header-name').innerText(), 'Hotel Central');
    await page.locator('#collapse-supplier-search').click();
    assert.equal(await page.locator('#supplier-search-area').isVisible(), false);
    assert.equal(await page.locator('#change-supplier').evaluate(e => e === document.activeElement), true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#change-supplier').click();
    assert.equal(await page.locator('#supplier-search-area').evaluate(e => getComputedStyle(e).animationName), 'none');

    await page.evaluate(() => testRenderer.renderSupplierSearchStatus('loading', 'Searching suppliers…'));
    assert.match(await page.locator('#search-results-body').innerText(), /Searching suppliers/);
    await page.evaluate(() => testRenderer.showSupplierSearchEmpty());
    assert.match(await page.locator('#search-results-body').innerText(), /No suppliers found/);
    await page.evaluate(() => testRenderer.renderSupplierSearchStatus('error', 'Could not search suppliers. Try again.'));
    assert.match(await page.locator('#search-results-body').innerText(), /Could not search/);
    await page.evaluate(() => {
      testElements.supplierSearch.value = 'hotel';
      testRenderer.renderSearchResults([
        { id: 'a', Vendor_Name: 'Hotel A', TP_Reference: 'SERRAS', Destination: 'Spain', Subdestination: 'Barcelona', Ezus_Supplier_API: 'EZ-A' },
        { id: 'b', Vendor_Name: 'Hotel B', TP_Reference: 'SUP-B', Ezus_Supplier_API: 'EZ-B' }
      ], record => { window.chosen = record.id; testRenderer.hideSearchResults(); });
    });
    assert.equal(await page.locator('.supplier-result-ezus').count(), 0);
    const locationLine = page.locator('tr[data-supplier-id="a"] .supplier-result-code');
    assert.equal((await locationLine.textContent()).trim(), 'SERRAS | Spain · Barcelona');
    assert.equal(await locationLine.evaluate(e => {
      const code = document.createRange(); code.selectNode(e.firstChild);
      return Math.abs(code.getBoundingClientRect().top - e.querySelector('.supplier-result-destination').getBoundingClientRect().top) < 8;
    }), true);
    const flag = page.locator('tr[data-supplier-id="a"] .supplier-result-flag');
    assert.equal(await flag.evaluate(image => image.complete && image.naturalWidth > 0), true);
    assert.equal(await flag.getAttribute('aria-hidden'), 'true');
    await page.locator('#supplier-search').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('tr[data-supplier-id="a"]').evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => window.chosen), 'b');
    await page.evaluate(() => testRenderer.renderSearchResults([{ id: 'a', Vendor_Name: '<Hotel>', TP_Reference: 'SUP-A' }], () => {}));
    await page.locator('#supplier-search').focus(); await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#search-results-card').isVisible(), false);
    assert.equal(await page.locator('#supplier-search-area').isVisible(), false);
    assert.equal(await page.locator('#change-supplier').evaluate(e => e === document.activeElement), true);
    await page.locator('#change-supplier').click();
    await page.locator('#supplier-search').fill('Hotel');
    await page.locator('#clear-supplier-search').click();
    assert.equal(await page.locator('#supplier-search').inputValue(), '');
    assert.equal(await page.locator('#supplier-header-name').innerText(), 'Hotel Central');
    for (const width of [1024, 390, 320]) {
      await page.setViewportSize({ width, height: 640 });
      await page.evaluate(() => testRenderer.renderSearchResults(Array.from({ length: 20 }, (_, i) => ({ id: String(i), Vendor_Name: 'Hotel ' + i, TP_Reference: 'SUP-' + i })), () => {}));
      const bounds = await page.locator('#search-results-card').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, JSON.stringify(bounds));
      assert.ok(bounds.height <= 640 * .55 + 1, JSON.stringify(bounds));
      if (width < 650) {
        const searchWidth = await page.locator('#search-panel').evaluate(e => e.getBoundingClientRect().width);
        const headerWidth = await page.locator('#supplier-unified-header').evaluate(e => e.clientWidth);
        assert.ok(searchWidth >= headerWidth - 34);
      }
    }
    await page.evaluate(() => testWorkspace.loadSupplierWorkspace('2'));
    assert.equal(await page.locator('#supplier-search-area').isVisible(), false);
    assert.equal(await page.locator('#supplier-navigation-actions').isVisible(), true);
    const navigationButtons = await page.locator('#supplier-navigation-actions button').evaluateAll(buttons => buttons.map(e => e.getBoundingClientRect().width));
    assert.ok(navigationButtons[0] > navigationButtons[1]);
    assert.equal(navigationButtons[1], 36);
    await close.click();
    assert.equal(await page.locator('#supplier-header-identity').isVisible(), false);
    assert.equal(await page.locator('#supplier-search-area').isVisible(), true);
    assert.equal(await page.locator('#supplier-search').inputValue(), '');
    assert.equal(await page.locator('#supplier-search').evaluate(e => e === document.activeElement), true);
    await page.setViewportSize({ width: 1440, height: 900 });
    const syncNotice = 'Supplier synced successfully from Ezus! Fields updated in CRM: Vendor_Name,Website,Supplier_Category,Subcategory,Destination,Subdestination,Address,Zip_Code,City_Town,Analysis_City,Country,Amenities,Room_Category,Tax_Name,CIF_NIF';
    await page.evaluate(message => {
      const feedback = testRenderer.withFeedbackTarget('suppliers');
      feedback.setLoading(true, 'Syncing supplier from Ezus...');
      feedback.showNotice(message, { tone: 'success' });
      feedback.setLoading(false);
    }, syncNotice);
    const notification = page.locator('#supplier-notification');
    assert.equal(await notification.isVisible(), true);
    assert.equal(await notification.locator('.inline-feedback-text').textContent(), syncNotice);
    assert.equal(await notification.getAttribute('role'), 'status');
    assert.equal(await page.locator('#supplier-unified-header #supplier-notification').count(), 0);
    const noticeBounds = await notification.boundingBox();
    assert.ok(Math.abs(noticeBounds.x + noticeBounds.width - 1420) < 1 && Math.abs(noticeBounds.y + noticeBounds.height - 880) < 1, JSON.stringify(noticeBounds));
    await page.setViewportSize({ width: 320, height: 640 });
    const mobileNotice = await notification.boundingBox();
    assert.ok(mobileNotice.x >= 0 && mobileNotice.x + mobileNotice.width <= 320, JSON.stringify(mobileNotice));
    await page.evaluate(() => testRenderer.withFeedbackTarget('suppliers').showError('Could not sync the supplier from Ezus.'));
    assert.equal(await page.locator('#supplier-notification').count(), 1);
    assert.equal(await notification.getAttribute('role'), 'alert');
    await notification.getByRole('button', { name: 'Dismiss message' }).click();
    assert.equal(await notification.isVisible(), false);
    await page.evaluate(() => {
      select('ready');testState.supplierActivityTab='invoices';
      testState.supplierInvoices=[{id:'invoice-1',Name:'INV-1',Invoice_Date:'2026-12-01',Status:'Draft'}];
      testState.supplierActivityRequested={invoices:true};testState.supplierActivityLoaded={invoices:true};
      testState.supplierActivityPages={invoices:{hasMore:true,nextOffset:50}};draw();
    });
    assert.equal(await page.locator('#supplier-history-pagination button').innerText(),'Load more');
    assert.equal(await page.locator('#supplier-invoices-table-body tr').count(),1);
    assert.match(await page.locator('#supplier-activity-count').innerText(),/loaded/);
    await page.evaluate(() => {testState.supplierActivityLoading.invoices=true;draw();});
    assert.equal(await page.locator('#supplier-history-pagination .widget-loading-spinner').count(),1);
    assert.equal(await page.locator('#supplier-invoices-table-body tr').count(),1);
    await page.evaluate(() => {testState.supplierActivityLoading.invoices=false;testState.supplierActivityErrors={invoices:true};draw();});
    assert.equal(await page.locator('#supplier-history-pagination button').innerText(),'Retry');
    assert.equal(await page.locator('#supplier-invoices-table-body tr').count(),1);
    await page.evaluate(() => {testState.supplierActivityErrors={};testState.supplierActivityPages.invoices.hasMore=false;draw();});
    assert.equal(await page.locator('#supplier-history-pagination').isVisible(),false);
    assert.deepEqual(errors, []);
    console.log('Passed: initial/loading/slow/error/retry/ready, Ezus states, Details expansion/Escape, Close focus, icons, equal button sizes, keyboard search, clear text, reduced motion, ten viewport layouts with desktop row alignment.');
    console.log(JSON.stringify(metrics));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
