const { chromium } = require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs = require('fs'), assert = require('assert/strict');
(async () => {
 const browser = await chromium.launch({ channel: 'msedge', headless: true });
 try {
  const page = await browser.newPage();
  const html = fs.readFileSync('app/widget.html', 'utf8');
  const styles = [...html.matchAll(/href="\.\/(styles\/[^\"]+)"/g)].map(m => fs.readFileSync('app/' + m[1], 'utf8')).join('\n');
  const dialogs = html.slice(html.indexOf('<p data-prepayments-bank-result'), html.indexOf('<dialog class="prepayment-proof-dialog"'));
  await page.setContent('<style>' + styles + '</style><body class="accounting-widget"><div id="fixture"><button data-prepayments-bank-open>Send bank payment request</button><span data-prepayments-bank-count></span><button data-prepayments-bank-receipt-bulk>Receipt</button><input type="checkbox" value="123" data-prepayment-select>' + dialogs + '</div></body>');
  await page.addScriptTag({ path: 'app/scripts/email-template-previews.js' });
  await page.addScriptTag({ path: 'app/scripts/prepayment-bank-request.js' });
  await page.evaluate(() => {
   window.mode = 'success'; window.calls = [];
   const zoho = { CRM: { UI: { Record: { open: async () => {} } }, FUNCTIONS: { execute: async (name, args) => {
    calls.push(JSON.parse(args.arguments));
    if (mode === 'wait') await new Promise(resolve => { window.finish = resolve; });
    if (mode === 'error') return { details: { output: JSON.stringify({ success: false, code: 'INCOMPLETE_DATA', message: 'Aena, S.M.E, S.A.: IBAN is missing. Update this payment account and retry.', record: { module: 'Payment_Accounts', id: '616617000169747498' } }) } };
    return { details: { output: JSON.stringify({ success: true, subject: 'PREPAGOS', token: 'test-only', html: AccountingManagerApp.emailTemplatePreviews.bankRequest.repeat(mode === 'long' ? 5 : 1) }) } };
   } } } };
   window.actions = AccountingManagerApp.createPrepaymentBankActions(document.querySelector('#fixture'), zoho, async () => {}, () => {});
   actions.render([{ id: '123', Name: 'PREPAY-MFSP2609767-AENSVQ-1', Accounting_Status: 'Prepayment recorded' }], 'closed');
  });
  await page.locator('[data-prepayment-select]').check();
  for (const width of [1440, 390]) {
   await page.setViewportSize({ width, height: 900 });
   await page.evaluate(() => { mode = 'error'; });
   await page.locator('[data-prepayments-bank-open]').click();
   await page.locator('[data-prepayments-bank-retry]').waitFor({ state: 'visible' });
   assert.equal(await page.locator('[data-prepayments-bank-dialog]').isVisible(), false);
   await page.screenshot({ path: `_local/bank-request-error-${width}.png` });
   await page.evaluate(() => { mode = 'long'; });
   await page.locator('[data-prepayments-bank-retry]').click();
   await page.locator('[data-prepayments-bank-dialog]').waitFor({ state: 'visible' });
   assert.equal(await page.locator('[data-prepayments-bank-send]').isDisabled(), false);
   const bounds = await page.evaluate(() => {
    const d = document.querySelector('[data-prepayments-bank-dialog]').getBoundingClientRect(), f = document.querySelector('.prepayment-bank-dialog-footer').getBoundingClientRect();
    const b = document.querySelector('.prepayment-bank-body');
    return { left: d.left, right: d.right, bottom: f.bottom, height: innerHeight, width: innerWidth, scrolls: b.scrollHeight > b.clientHeight };
   });
   assert.ok(bounds.left >= 0 && bounds.right <= bounds.width && bounds.bottom <= bounds.height, JSON.stringify(bounds));
   assert.ok(bounds.scrolls);
   await page.screenshot({ path: `_local/bank-request-ready-${width}.png` });
   await page.locator('[data-prepayments-bank-close]').click();
  }
  await page.evaluate(() => { mode = 'wait'; });
  await page.locator('[data-prepayments-bank-open]').click();
  await page.locator('[data-prepayments-bank-preparation-close]').click();
  await page.evaluate(() => { mode = 'success'; finish(); });
  await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-prepayments-bank-dialog]').isVisible(), false);
  assert.ok(await page.evaluate(() => calls.every(c => c.action === 'prepare')));
  console.log('Desktop/mobile layout, long HTML, error/retry and cancelled preparation passed; no sends.');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
