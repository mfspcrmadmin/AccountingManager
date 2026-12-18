// DOM assertions only; no preview artifacts.
const {chromium}=require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
 const page=await browser.newPage();
 await page.route('https://rounding.test/**',r=>r.fulfill({body:'<body></body>',contentType:'text/html'}));
 await page.goto('https://rounding.test/');
 for(const name of ['invoice-rounding','invoice-edit'])await page.addScriptTag({path:'app/scripts/'+name+'.js'});
 await page.evaluate(()=>{
  const invoice={id:'1',Name:'INV-TEST',Invoice_Date:'2026-12-17',Invoice_Type:'Final Invoice',Currency:'EUR',Modified_Time:'v1',Invoice_Amount_Excl_VAT:82.63,Invoice_Amount_Incl_VAT:99.98,VAT_percentage:21,IRPF_percentage:0,Total_Payable_Amount:99.98,Invoice_Total:99.98};
  window.editor=AccountingManagerApp.createInvoiceEditor({helpers:{escapeHtml:v=>String(v)},crm:{executeFunction:async()=>({details:{output:JSON.stringify({success:true,invoice,paid:0,reserved:0,source_documents:true,settlements:{s1:{Name:'Settlement',Total_Service_Cost:1000,Total_Invoice:99.98}},splits:[{Vendor_Settlement:{id:'s1'},Allocated_Amount:99.98}]})}})},refresh:async()=>{},notify:()=>{}});
  return editor.open('1',{finalizeProforma:false});
 });
 await page.locator('[name="VAT_percentage"]').waitFor();
 await page.locator('.invoice-rounding-trigger').click();
 await page.locator('[data-decimals]').selectOption('0');
 await page.locator('[data-direction]').selectOption('up');
 await page.locator('[data-apply]').click();
 assert.equal(await page.locator('[data-edit-gross]').inputValue(),'100.00');
 assert.equal(await page.locator('[name="Invoice_Amount_Excl_VAT"]').inputValue(),'82.64');
 assert.match(await page.locator('[data-edit-total]').textContent(),/100\.00/);
 assert.equal(await page.locator('[data-edit-allocation]').inputValue(),'100.00');
 assert.match(await page.locator('[data-round-status]').textContent(),/Rounding applied/);
 await page.locator('[data-direction]').selectOption('down');
 assert.match(await page.locator('.invoice-rounding-controls output').textContent(),/100\.00/);
 console.log('Exact gross rounding, allocation and repeated rounding passed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
