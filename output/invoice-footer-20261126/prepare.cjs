const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { chromium } = require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
(async () => {
  const rows = JSON.parse(fs.readFileSync(path.join(__dirname, 'records-before.json'), 'utf8'));
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://pdf.test/**', route => {
      const name = new URL(route.request().url()).pathname;
      return name === '/' ? route.fulfill({ body: '<!doctype html><html><head></head><body></body></html>', contentType: 'text/html' }) : route.fulfill({ body: fs.readFileSync(path.join(process.cwd(), 'app', name)) });
    });
    await page.goto('https://pdf.test/');
    await page.addScriptTag({ path: 'app/vendor/jspdf.umd.min.js' });
    await page.evaluate(() => {
      const Real = jspdf.jsPDF;
      window.checks = [];
      jspdf.jsPDF = function(options) {
        const doc = new Real(options), original = doc.text.bind(doc), check = { texts: [] };
        checks.push(check);
        doc.text = function(value, x, y, options) {
          const text = Array.isArray(value) ? value.join(' ') : String(value);
          const width = doc.getTextWidth(text);
          check.texts.push({ text, x, y, width, align: options?.align });
          return original(value, x, y, options);
        };
        check.pageCount = () => doc.getNumberOfPages();
        return doc;
      };
    });
    await page.addScriptTag({ path: 'app/scripts/trip-invoice-pdf.js' });
    const staging = [], manifest = [];
    for (const row of rows) {
      assert.equal(crypto.createHash('sha256').update(row.Invoice_PDF_Snapshot).digest('hex'), row.Invoice_PDF_Hash);
      const model = JSON.parse(row.Invoice_PDF_Snapshot);
      assert.equal(model.number, row.Subject); assert.equal(model.date, row.Invoice_Date); assert.equal(model.total, row.Grand_Total);
      const result = await page.evaluate(async model => {
        const pdf = await AccountingManagerApp.buildSalesInvoicePdf(model), check = checks.at(-1);
        return { bytes: Array.from(new Uint8Array(await pdf.arrayBuffer())), texts: check.texts, pages: check.pageCount() };
      }, model);
      assert.equal(result.pages, 1);
      for (const t of result.texts) {
        assert.ok(t.y >= 0 && t.y <= 294);
        if (t.y >= 286) assert.ok(t.align === 'right' ? t.x - t.width >= 18 : t.x + t.width <= 192);
      }
      assert.ok(result.texts.some(t => t.text.includes('Hoja M-246456')));
      const bytes = Buffer.from(result.bytes); assert.equal(bytes.subarray(0,5).toString(), '%PDF-');
      fs.writeFileSync(path.join(__dirname, row.Subject + '.pdf'), bytes);
      const encoded = bytes.toString('base64'), indices = [];
      for (let i = 0; i < encoded.length; i += 50000) {
        indices.push(staging.length);
        staging.push({ Parent_Id: { id: row.id, module: { api_name: 'Invoices' } }, Note_Title: 'TEMP invoice footer payload 20261126 ' + (i / 50000), Note_Content: encoded.slice(i, i + 50000) });
      }
      manifest.push({ id: row.id, number: row.Subject, bytes: bytes.length, pdfSha256: crypto.createHash('sha256').update(bytes).digest('hex'), indices });
    }
    fs.writeFileSync(path.join(__dirname, 'staging.json'), JSON.stringify(staging));
    fs.writeFileSync(path.join(__dirname, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify(manifest));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
