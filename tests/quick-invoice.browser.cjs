// Entire widget with an isolated SDK stub. No real CRM calls or preview files.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const original = fs.readFileSync('app/widget.html', 'utf8');
    const html = original.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<link[^>]*href="\.\/([^"?]+)"[^>]*>/g, (_, file) => '<style>' + fs.readFileSync('app/' + file, 'utf8') + '</style>');
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto('https://widget.test/');
    await page.evaluate(() => {
      window.calls = [];
      window.vendor = { id: '101', Vendor_Name: 'Hotel Central', TP_Reference: 'SUP-101', CIF_NIF: 'B123', Destination: 'Spain' };
      const settlement = { id: '201', Name: 'SET-201', Supplier: { id: '101' }, Booking: { id: '301', name: 'Madrid' }, Admin_Status: 'Pending Invoice', Total_Service_Cost: 100, Total_Invoice: 0, Total_Paid: 0 };
      const api = {
        async getAllRecords(request) { calls.push(['all', request.Entity]); return { data: [] }; },
        async searchRecord(request) {
          calls.push(['search', request.Entity, request.Query]);
          if (request.Entity === 'Vendors' && window.delaySearch) { await new Promise(resolve => { (window.releaseSearches ||= []).push(resolve); }); }
          if (request.Entity === 'Vendors' && window.searchEmpty) { return { data: [] }; }
          return { data: request.Entity === 'Vendors' ? [vendor, { ...vendor, id: '102', Vendor_Name: 'Hotel North', TP_Reference: 'SUP-102' }] : [] };
        },
        async getRecord(request) {
          calls.push(['record', request.Entity, request.RecordID]);
          if (request.Entity === 'Vendors') {
            if (window.delayVendor) { await new Promise(resolve => { window.releaseVendor = resolve; }); }
            if (window.failVendor) { throw Error('Vendor unavailable'); }
            return { data: [{ ...vendor, id: request.RecordID }] };
          }
          if (request.Entity === 'Deals') { return { data: [{ id: '301', MFSP_Reference: 'MFSP301', Deal_Name: 'Madrid' }] }; }
          if (request.Entity === 'Supplier_Settlements') { return { data: [settlement] }; }
          if (request.Entity === 'Supplier_Invoices') { return { data: [{ id: '701', Supplier: { id: '101' } }] }; }
          throw Error('Unexpected record read: ' + request.Entity);
        },
        async coql(request) {
          const query = request.select_query; calls.push(['coql', query]);
          if (/from Supplier_Settlements/.test(query)) {
            if (window.settlementCount) {
              const rows = Array.from({ length: settlementCount }, (_, index) => ({ ...settlement, id: String(2000 + index), Name: 'SET-' + index, Booking: { id: String(3000 + index), name: 'Booking ' + index } }));
              const offset = Number(query.match(/limit\s+(\d+)/i)[1]);
              return { data: rows.slice(offset, offset + 200) };
            }
            return { data: [settlement] };
          }
          if (/from Deals/.test(query)) {
            const list = query.match(/where id in\s*\(([^)]+)\)/i);
            const ids = list ? list[1].split(',').map(value => value.trim().replaceAll("'", '')) : ['301'];
            if (ids.length > 50 || window.failBookingRead) { throw Error('value limit exceeded'); }
            return { data: ids.map(id => ({ id, MFSP_Reference: 'MFSP' + id, Deal_Name: 'Madrid' })) };
          }
          if (/from Admin_Process_Jobs|from Booking_Services|from Supplier_Invoices/.test(query)) { return { data: [] }; }
          throw Error('Unexpected query: ' + query);
        }
      };
      let onLoad;
      window.ZOHO = {
        embeddedApp: { on(event, handler) { if (event === 'PageLoad') { onLoad = handler; } }, async init() { onLoad({}); } },
        CRM: { API: api, UI: { async Resize() {} }, CONFIG: { async getCurrentUser() { return { users: [{ id: '901', email: 'test@example.com' }] }; } },
          META: { async getFields(request) {
            calls.push(['fields', request.Entity]);
            const types = ['Commission', 'Final Invoice', 'Credit Note', 'Tickets', 'Proforma'];
            return { fields: [
              { api_name: 'Invoice_Type', pick_list_values: types.map(value => ({ actual_value: value, display_value: value })) },
              { api_name: 'Admin_Status', pick_list_values: [{ actual_value: 'Pending Invoice', display_value: 'Pending Invoice' }] },
              { api_name: 'Status', pick_list_values: [{ actual_value: 'Received', display_value: 'Received' }] }
            ] };
          } },
          FUNCTIONS: { async execute(name, args) {
            calls.push(['function', name, args]);
            if (name !== 'supplierinvoice_register') { throw Error('Unexpected function: ' + name); }
            return { code: 'SUCCESS', details: { output: JSON.stringify({ success: true, retryable: false, invoice_id: '701', phase: 'done' }) } };
          } }
        }
      };
    });
    const scripts = [...original.matchAll(/<script[^>]+src="\.\/([^"?]+)"[^>]*>/g)].map(match => match[1]);
    for (const script of scripts) {
      let source = fs.readFileSync('app/' + script, 'utf8');
      if (script === 'scripts/main.js') { source = source.replace('var state = ns.createInitialState();', 'var state = window.testState = ns.createInitialState();'); }
      await page.addScriptTag({ content: source });
    }
    await page.waitForFunction(() => window.testState && testState.zohoReady);
    assert.deepEqual(errors, []);
    await page.evaluate(() => {
      calls.length = 0;
      testState.currentTab = 'bookings';
      testState.supplierId = '900';
      testState.supplier = { id: '900', Vendor_Name: 'Original supplier' };
      testState.supplierInvoices = [{ id: 'old-invoice' }];
    });
    await page.locator('#quick-create-invoice').click();
    assert.equal(await page.locator('#invoice-create-panel').isVisible(), true);
    assert.equal(await page.locator('#invoice-create-supplier-search').inputValue(), '');
    assert.equal(await page.locator('#invoice-create-form').isVisible(), false);
    assert.equal(await page.locator('#invoice-create-supplier-info').isVisible(), false);
    assert.equal(await page.locator('#invoice-create-submit').isDisabled(), true);
    assert.equal(await page.evaluate(() => calls.length), 0);
    const headerHeight = await page.locator('#invoice-create-panel > .panel-header').evaluate(el => el.getBoundingClientRect().height);
    await page.evaluate(() => { window.delaySearch = true; window.searchEmpty = true; });
    await page.locator('#invoice-create-supplier-search').fill('Missing supplier');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('.invoice-supplier-input-spinner').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#invoice-create-panel > .panel-header').evaluate(el => el.getBoundingClientRect().height), headerHeight);
    await page.evaluate(() => { delaySearch = false; releaseSearches.forEach(resolve => resolve()); });
    await page.waitForFunction(() => document.getElementById('invoice-create-supplier-status').textContent.includes('No suppliers match'));
    assert.equal(await page.locator('.invoice-supplier-input-spinner').isVisible(), false);
    assert.equal(await page.locator('#invoice-create-supplier-status').evaluate(el => el.getBoundingClientRect().top >= document.querySelector('#invoice-create-panel > .panel-header').getBoundingClientRect().bottom), true);
    assert.equal(await page.locator('#invoice-create-supplier-status').evaluate(el => getComputedStyle(el).borderRadius), '12px');
    await page.evaluate(() => { searchEmpty = false; });
    const searchesBeforeHotel = await page.evaluate(() => calls.filter(call => call[0] === 'search' && call[1] === 'Vendors').length);
    await page.locator('#invoice-create-supplier-search').fill('Hotel');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().waitFor();
    assert.equal(await page.locator('#invoice-create-supplier-results button').count(), 2);
    assert.equal(await page.evaluate(() => calls.filter(call => call[0] === 'search' && call[1] === 'Vendors').length) - searchesBeforeHotel, 1);
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => testState.invoiceCreation.hasLoadedSettlements && !testState.invoiceCreation.isLoadingSupplier && !testState.invoiceCreation.supplierSearchEditing);
    assert.equal(await page.locator('#invoice-create-form').isVisible(), true);
    assert.equal(await page.locator('#invoice-create-vat-percent').inputValue(), '21');
    assert.equal(await page.evaluate(() => testState.supplierId), '900');
    assert.equal(await page.evaluate(() => testState.invoiceCreation.supplier.id), '101');
    assert.equal(await page.locator('#invoice-create-settlement-table-body').innerText().then(text => text.includes('MFSP301')), true);
    const calls = await page.evaluate(() => window.calls);
    assert.equal(calls.some(call => call[0] === 'all'), false);
    assert.equal(calls.some(call => call[0] === 'coql' && /from (Supplier_Payments|Supplier_Pay_Allocations|Inv_Set_Allocations|Supplier_Invoices)/.test(call[1])), false);
    assert.ok(calls.some(call => call[0] === 'coql' && /from Deals where id in/.test(call[1])));
    const info = page.locator('#invoice-create-supplier-info');
    assert.equal(await info.locator('[data-supplier-account-info]').getAttribute('data-supplier-account-info'), '101');
    const vendorReadsBeforeInfo = await page.evaluate(() => calls.filter(call => call[0] === 'record' && call[1] === 'Vendors').length);
    assert.equal(vendorReadsBeforeInfo, 1);
    await info.locator('summary').click();
    await info.locator('.supplier-accounting-missing').waitFor({ state: 'visible' });
    assert.equal(await info.getByRole('button', { name: 'Request accounting account' }).isVisible(), true);
    assert.match(await info.locator('.supplier-accounting-info-body').innerText(), /Accounting Account/);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      vendor.Cuenta_Contable = '004001';
      delete document.querySelector('#invoice-create-supplier-info details').dataset.loaded;
    });
    await info.locator('summary').click();
    await page.waitForFunction(() => document.querySelector('#invoice-create-supplier-info .supplier-accounting-info-body').textContent.includes('004001'));
    assert.equal(await info.locator('.supplier-accounting-missing').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('#invoice-create-supplier-search').fill('different supplier');
    assert.equal(await page.locator('#invoice-create-submit').isDisabled(), true);
    assert.equal(await info.isVisible(), false);
    await page.locator('#invoice-create-supplier-search').press('Escape');
    assert.equal(await page.locator('#invoice-create-supplier-search').inputValue(), 'Hotel Central');
    await page.locator('[data-settlement-selection-id="201"]').check();
    await page.locator('#invoice-create-type').selectOption('Commission');
    await page.waitForFunction(() => calls.some(call => call[0] === 'search' && call[1] === 'Supplier_Invoices' && call[2] === '((Supplier:equals:101)and(Name:starts_with:COMM-MFSP301-SUP-101-))'));
    assert.equal(await page.evaluate(() => calls.some(call => call[0] === 'search' && call[1] === 'Supplier_Invoices' && call[2] === '(Supplier:equals:101)')), false);
    await page.locator('#invoice-create-number').fill('TEST-COMMISSION-101');
    await page.locator('#invoice-create-amount-gross').fill('100');
    await page.locator('#invoice-create-vat-reviewed').check();
    await page.locator('#invoice-create-irpf-reviewed').check();
    await page.locator('#invoice-create-submit').click();
    await page.waitForFunction(() => !testState.invoiceCreation.isOpen, null, {timeout: 3000}).catch(async error => { console.log(await page.evaluate(() => ({ feedback: document.getElementById('invoice-create-feedback').innerText, notices: Array.from(document.querySelectorAll('.inline-feedback')).map(x => x.innerText), calls: calls.slice(-8), allocations: testState.invoiceCreation.settlementAllocationAmounts }))); throw error; });
    await page.locator('.invoice-created-dialog').getByRole('button', { name: 'Create another invoice', exact: true }).click();
    await page.waitForFunction(() => testState.invoiceCreation.isOpen && testState.invoiceCreation.supplier?.id === '101' && !testState.invoiceCreation.isLoadingSupplier);
    assert.equal(await page.locator('#invoice-create-type').inputValue(), 'Commission');
    assert.equal(await page.locator('#invoice-create-number').inputValue(), '');
    await page.locator('[data-settlement-selection-id="201"]').check();
    await page.waitForFunction(() => document.getElementById('invoice-create-number').value === 'COMM-MFSP301-SUP-101-1');
    assert.notEqual(await page.locator('#invoice-create-number').inputValue(), 'TEST-COMMISSION-101');
    await page.locator('#invoice-create-close').click();
    const saved = await page.evaluate(() => calls.find(call => call[0] === 'function' && call[1] === 'supplierinvoice_register'));
    const request = JSON.parse(JSON.parse(saved[2].arguments).requestJson);
    assert.equal(request.supplier_id, '101');
    assert.equal(request.invoice.Supplier.id, '101');
    assert.equal(request.allocations[0].settlement_id, '201');
    assert.equal(await page.evaluate(() => testState.supplierId), '900');
    assert.equal(await page.evaluate(() => testState.supplierInvoices[0].id), 'old-invoice');
    assert.equal(await page.evaluate(() => calls.some(call => call[0] === 'coql' && /from (Supplier_Payments|Supplier_Pay_Allocations|Inv_Set_Allocations|Supplier_Invoices)/.test(call[1]))), false);
    await page.locator('#quick-create-invoice').click();
    await page.locator('#invoice-create-close').click();
    assert.equal(await page.locator('#quick-create-invoice').evaluate(el => el === document.activeElement), true);
    await page.locator('#quick-create-refund').click();
    assert.equal(await page.locator('#invoice-create-title').innerText(), 'Create supplier refund');
    assert.equal(await page.locator('#invoice-create-supplier-search').inputValue(), '');
    await page.locator('#invoice-create-supplier-search').fill('Hotel');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => testState.invoiceCreation.supplier?.id === '101' && !testState.invoiceCreation.isLoadingSupplier);
    assert.equal(await page.locator('#invoice-create-type').inputValue(), 'Credit Note');
    await page.locator('[data-settlement-selection-id="201"]').check();
    await page.waitForFunction(() => document.getElementById('invoice-create-number').value === 'CRED-MFSP301-SUP-101-1');
    await page.locator('#invoice-create-close').click();
    await page.locator('#quick-create-invoice').click();
    await page.evaluate(() => { window.delayVendor = true; });
    await page.locator('#invoice-create-supplier-search').fill('Hotel');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => Boolean(window.releaseVendor));
    assert.equal(await page.locator('#invoice-create-supplier-picker .invoice-supplier-input-spinner').isVisible(), true);
    assert.equal(await page.locator('.invoice-supplier-input').evaluate(el => {
      const input = el.querySelector('input').getBoundingClientRect(), spinner = el.querySelector('.invoice-supplier-input-spinner').getBoundingClientRect();
      return spinner.left >= input.left && spinner.right <= input.right && spinner.top >= input.top && spinner.bottom <= input.bottom;
    }), true);
    await page.locator('#invoice-create-close').click();
    await page.evaluate(() => { delayVendor = false; releaseVendor(); });
    await page.waitForFunction(() => !testState.invoiceCreation.isLoadingSupplier);
    assert.equal(await page.locator('#invoice-create-panel').isVisible(), false);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.supplier), null);
    await page.locator('#quick-create-invoice').click();
    await page.evaluate(() => { window.failVendor = true; });
    await page.locator('#invoice-create-supplier-search').fill('Hotel');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => document.getElementById('invoice-create-supplier-status').textContent.includes('Vendor unavailable'));
    assert.equal(await page.locator('#invoice-create-submit').isDisabled(), true);
    await page.evaluate(() => { failVendor = false; });
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').last().click();
    await page.waitForFunction(() => testState.invoiceCreation.supplier && testState.invoiceCreation.supplier.id === '102' && !testState.invoiceCreation.isLoadingSupplier && !testState.invoiceCreation.supplierSearchEditing);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.selectedSettlements.length), 0);
    assert.equal(await page.locator('#invoice-create-type').inputValue(), '');
    assert.equal(await page.locator('#invoice-create-number').inputValue(), '');
    assert.equal(await page.evaluate(() => testState.supplierId), '900');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('#invoice-create-supplier-picker').isVisible(), true);
    assert.equal(await page.locator('#invoice-create-panel').evaluate(el => el.scrollWidth <= el.clientWidth), true);
    await page.locator('#invoice-create-close').click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-tab-button="suppliers"]').click();
    await page.evaluate(() => {
      calls.length = 0;
      window.settlementCount = 251;
      testState.loaded.bookings = false;
      testState.records.bookings = [];
      testState.indexes.mfspByBookingId = {};
    });
    await page.locator('#create-invoice-from-supplier').click();
    await page.waitForFunction(() => testState.invoiceCreation.isOpen && !testState.invoiceCreation.isLoadingSettlements);
    assert.equal(await page.locator('#invoice-create-supplier-picker').isVisible(), false);
    assert.match(await page.locator('#invoice-create-header-supplier').innerText(), /Original supplier/);
    assert.equal(await page.locator('#invoice-create-form .supplier-invoice-layout').evaluate(el => el.inert), false);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.settlements.length), 251);
    assert.equal(await page.evaluate(() => Object.keys(testState.invoiceCreation.bookingsById).length), 251);
    assert.equal(await page.evaluate(() => testState.loaded.bookings), false);
    assert.equal(await page.evaluate(() => testState.records.bookings.length), 0);
    assert.equal(await page.evaluate(() => calls.filter(call => call[0] === 'coql' && /from Deals where id in/.test(call[1])).length), 6);
    assert.equal(await page.evaluate(() => calls.some(call => call[0] === 'all' && call[1] === 'Deals' || call[0] === 'coql' && /from Deals/.test(call[1]) && !/where id in/.test(call[1]))), false);
    assert.match(await page.locator('#invoice-create-settlement-table-body').innerText(), /MFSP3000/);
    await page.locator('#invoice-create-close').click();
    await page.evaluate(() => { calls.length = 0; });
    await page.locator('#create-refund-from-supplier').click();
    await page.waitForFunction(() => testState.invoiceCreation.isOpen && !testState.invoiceCreation.isLoadingSettlements);
    assert.equal(await page.locator('#invoice-create-title').innerText(), 'Create supplier refund');
    assert.equal(await page.evaluate(() => testState.loaded.bookings), false);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.settlements.length), 251);
    assert.equal(await page.evaluate(() => calls.some(call => call[0] === 'all' && call[1] === 'Deals' || call[0] === 'coql' && /from Deals/.test(call[1]) && !/where id in/.test(call[1]))), false);
    await page.locator('#invoice-create-close').click();
    await page.locator('[data-load-supplier-invoices]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#supplier-related-tab-invoices').innerText(), 'Invoices');
    assert.equal(await page.locator('#supplier-activity-stats').isVisible(), false);
    await page.evaluate(() => { calls.length = 0; });
    await page.locator('[data-load-supplier-invoices]').click();
    await page.waitForFunction(() => testState.supplierActivityLoaded.invoices);
    assert.equal(await page.evaluate(() => calls.filter(call => call[0] === 'coql' && /from Supplier_Invoices/.test(call[1])).length), 1);
    await page.locator('#quick-create-invoice').click();
    await page.evaluate(() => { window.settlementCount = 251; calls.length = 0; });
    await page.locator('#invoice-create-supplier-search').fill('Hotel');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => testState.invoiceCreation.hasLoadedSettlements && !testState.invoiceCreation.supplierSearchEditing && !testState.invoiceCreation.isLoadingSupplier);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.settlements.length), 251);
    assert.equal(await page.evaluate(() => Object.keys(testState.invoiceCreation.bookingsById).length), 251);
    assert.equal(await page.evaluate(() => calls.filter(call => call[0] === 'coql' && /from Deals where id in/.test(call[1])).length), 6);
    await page.evaluate(() => { window.failBookingRead = true; });
    await page.locator('#invoice-create-supplier-search').fill('Hotel');
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => document.getElementById('invoice-create-supplier-status').textContent.includes('value limit exceeded') && !testState.isLoading);
    assert.equal(await page.locator('.invoice-supplier-input-spinner').isVisible(), false);
    assert.equal(await page.locator('.inline-feedback[data-tone="error"] .inline-feedback-spinner').isVisible(), false);
    assert.match(await page.locator('#invoice-create-settlement-empty').innerText(), /Could not load settlements/);
    assert.doesNotMatch(await page.locator('#invoice-create-settlement-empty').innerText(), /No settlements available/);
    await page.evaluate(() => { failBookingRead = false; });
    await page.locator('#invoice-create-supplier-search').press('Enter');
    await page.locator('#invoice-create-supplier-results button').first().click();
    await page.waitForFunction(() => testState.invoiceCreation.hasLoadedSettlements && !testState.invoiceCreation.supplierSearchEditing && !testState.invoiceCreation.isLoadingSupplier);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.settlements.length), 251);
    assert.equal(await page.evaluate(() => testState.invoiceCreation.settlementLoadError), '');
    await page.locator('#invoice-create-close').click();
    assert.equal(await page.locator('[data-load-supplier-invoices]').count(), 0);
    assert.match(await page.locator('#supplier-invoices-empty').innerText(), /No invoices/);
    await page.locator('#supplier-related-tab-invoices').click();
    assert.equal(await page.evaluate(() => calls.filter(call => call[0] === 'coql' && /from Supplier_Invoices/.test(call[1])).length), 0);
    assert.deepEqual(errors, []);
    console.log('Quick invoice/refund: scoped reads, save, 251 settlements in compatible batches, load errors without spinners, retry, mobile and existing entry passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
