// Isolated DOM checks; no CRM connection, screenshots, previews or downloads.
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const html = fs.readFileSync('app/widget.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
      .replace(/<link[^>]*href="\.\/([^"?]+)"[^>]*>/g, (_, file) => '<style>'+fs.readFileSync('app/'+file,'utf8')+'</style>');
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:html}));
    await page.goto('https://widget.test/');
    for (const file of ['table-columns','usability','pending-operations','ui-system','empty-states']) await page.addScriptTag({path:'app/scripts/'+file+'.js'});
    assert.equal(await page.locator('#booking-actions-toggle').innerText(), 'Quick actions');
    assert.equal(await page.locator('#invoice-summary-sidebar').getAttribute('aria-hidden'),'true');
    await page.evaluate(()=>window.AccountingManagerApp.openInvoiceInspector());
    assert.equal(await page.locator('#invoice-summary-sidebar').evaluate(el=>el.inert),false);
    assert.equal(await page.locator('#invoice-summary-open').getAttribute('aria-expanded'),'true');
    await page.evaluate(()=>{
      document.querySelector('[data-prepayments-message]').textContent='No prepayments match these filters.';
      document.getElementById('invoices-empty').textContent='No invoices found';
    });
    await page.waitForFunction(()=>document.querySelector('[data-prepayments-message]').dataset.emptyState==='results');
    assert.equal(await page.locator('.prepayment-bank-toolbar').evaluate(el=>getComputedStyle(el).display),'none');
    assert.equal(await page.locator('#invoices-empty').getAttribute('data-empty-state'),'results');
    assert.equal(await page.locator('td.table-empty').first().evaluate(el=>getComputedStyle(el).display),'table-cell');
    await page.evaluate(()=>document.getElementById('invoices-empty').textContent='Loading invoices...');
    await page.waitForFunction(()=>!document.getElementById('invoices-empty').hasAttribute('data-empty-state'));
    await page.evaluate(()=>document.getElementById('invoices-empty').textContent='Could not load invoices.');
    assert.equal(await page.locator('#invoices-empty').getAttribute('data-empty-state'),null);
    await page.evaluate(()=>{
      document.querySelector('[data-prepayments-message]').textContent='';
      document.getElementById('invoices-empty').textContent='No invoices found';
    });
    await page.waitForFunction(()=>!document.querySelector('[data-prepayments-message]').hasAttribute('data-empty-state'));
    assert.notEqual(await page.locator('.prepayment-bank-toolbar').evaluate(el=>getComputedStyle(el).display),'none');
    await page.evaluate(() => {
      const ns = window.AccountingManagerApp;
      const columns = ns.bookingEssentialColumns.concat(['agency','salesPrice']).map(key => ({key,label:key}));
      ns.tableColumns.configure('bookings',columns,()=>ns.syncBookingViewButtons(),ns.bookingEssentialColumns);
      ns.syncBookingViewButtons();
      document.querySelectorAll('[data-tab-panel]').forEach(panel=>panel.hidden=panel.dataset.tabPanel!=='bookings');
      document.querySelectorAll('[data-tab-button]').forEach(button=>button.classList.toggle('is-active',button.dataset.tabButton==='bookings'));
    });
    assert.equal(await page.locator('#workspace-guidance, #supplier-search-hint').count(),0);
    assert.equal(await page.locator('[data-tab-button="bookings"]').getAttribute('aria-current'),'page');
    assert.equal(await page.locator('[data-booking-view="essential"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-booking-view="complete"]').click();
    assert.equal(await page.evaluate(()=>window.AccountingManagerApp.tableColumns.visibleOrder('bookings').length),10);
    await page.locator('[data-booking-view="essential"]').click();
    assert.equal(await page.evaluate(()=>window.AccountingManagerApp.tableColumns.visibleOrder('bookings').length),8);
    // A failed preference write must not silently change the active view.
    assert.equal(await page.evaluate(()=>{
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(){throw Error('Storage unavailable');};
      try { window.AccountingManagerApp.tableColumns.setVisible('bookings',['name']); }
      catch (_) { return window.AccountingManagerApp.tableColumns.visibleOrder('bookings').length; }
      finally { Storage.prototype.setItem=original; }
    }),8);
    // Existing custom preferences override the new defaults.
    assert.deepEqual(await page.evaluate(()=>{
      const ns=window.AccountingManagerApp;
      localStorage.setItem('accounting-manager.table-columns.v1', JSON.stringify({savedTest:{visible:['b'],order:['b','a']}}));
      ns.tableColumns.configure('savedTest',[{key:'a'},{key:'b'}],()=>{},['a']);
      return ns.tableColumns.visibleOrder('savedTest');
    }),['b']);
    await page.evaluate(()=>{
      localStorage.setItem('accounting-manager:invoice-edit:v1:123','broken');
      window.pendingMount=window.AccountingManagerApp.mountPendingOperations(document.getElementById('pending-operations'),async()=>{throw Error('Should not submit');});
    });
    assert.match(await page.locator('.pending-overview').innerText(),/manual review/);
    await page.locator('#pending-operations > summary').click();
    assert.equal(await page.locator('.pending-review').count(),0);
    assert.match(await page.locator('.pending-description').innerText(),/could not be read/);
    for (const width of [1440,1024,390]) {
      await page.setViewportSize({width,height:900});
      for (const tab of ['suppliers','bookings','invoices','payments','operations']) {
        await page.evaluate(tab=>document.querySelectorAll('[data-tab-panel]').forEach(panel=>panel.hidden=panel.dataset.tabPanel!==tab),tab);
        const sizes=await page.locator('#tab-'+tab).evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));
        assert.ok(sizes.scroll<=sizes.width+1,`${tab} overflows at ${width}: ${JSON.stringify(sizes)}`);
      }
    }
    // Nested reviews retain their parent context, focus and scroll position.
    await page.setViewportSize({width:1440,height:900});
    await page.evaluate(()=>{
      const parent=document.createElement('section'); parent.id='test-parent'; parent.setAttribute('role','dialog'); parent.setAttribute('aria-modal','true');parent.setAttribute('aria-labelledby','test-parent-title');
      parent.style='position:fixed;inset:40px;background:white;z-index:10000;overflow:auto';
      parent.innerHTML='<h2 id="test-parent-title">Trip review</h2><button id="test-open">Settlement detail</button><div style="height:1800px"></div>';
      document.body.append(parent);
    });
    await page.locator('#test-open').focus();
    await page.evaluate(()=>{
      document.getElementById('test-parent').scrollTop=120;
      const child=document.createElement('section'); child.id='test-child';child.setAttribute('role','dialog');child.setAttribute('aria-modal','true');child.setAttribute('aria-labelledby','test-child-title');child.style='position:fixed;inset:80px;background:white;z-index:10001';
      child.innerHTML='<h2 id="test-child-title">Settlement</h2><button>Close</button>';document.body.append(child);
    });
    assert.match(await page.locator('#test-child .dialog-context').innerText(),/Trip review \/ Settlement/);
    await page.evaluate(()=>document.getElementById('test-child').remove());
    await page.waitForFunction(()=>document.activeElement.id==='test-open');
    assert.equal(await page.locator('#test-parent').evaluate(el=>el.scrollTop),120);
    assert.deepEqual(errors,[]);
    console.log('Passed: navigation, booking views/preferences, recovery notices, responsive layouts, nested review focus and scroll.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
