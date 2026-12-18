// Functional DOM checks only; no screenshots or other preview artifacts.
const {chromium}=require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:780}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://invoice.test/**',r=>r.fulfill({body:'<body class="accounting-widget"></body>',contentType:'text/html'}));await page.goto('https://invoice.test/');
  for(const m of fs.readFileSync('app/widget.html','utf8').matchAll(/href="\.\/(styles\/[^"]+)"/g))await page.addStyleTag({path:'app/'+m[1]});
  await page.addScriptTag({path:'app/scripts/invoice-edit.js'});
  await page.evaluate(()=>{
   window.saved=[];window.editor=AccountingManagerApp.createInvoiceEditor({helpers:{escapeHtml:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;')},
    crm:{executeFunction:async(_,args)=>{
     const r=JSON.parse(args.requestJson);const output=r.action==='preview_conversion_taxes'?{success:true,paid:0,reserved:0,source_documents:true,
      invoice:{id:'1',Name:'PROF-MFSP123-OLD',MFSP_Reference:'MFSP123',Invoice_Type:'Proforma',Invoice_File:[],Currency:'EUR',Modified_Time:'v1',Invoice_Amount_Excl_VAT:100,VAT_percentage:0,IRPF_percentage:0,Total_Payable_Amount:100},settlements:{s1:{Name:'Settlement',Total_Service_Cost:1000,Total_Invoice:100}},splits:[{Vendor_Settlement:{id:'s1'},Allocated_Amount:100}]}:(saved.push(r),{success:true});return {details:{output:JSON.stringify(output)}};
    }},refresh:async()=>{},notify:()=>{}});editor.open('1',{finalizeProforma:true});
  });
  await page.locator('[name="VAT_percentage"]').waitFor();
  // Real wheel events must reach the single scroll owner from either column.
  await page.setViewportSize({width:1200,height:780});
  const body=page.locator('[data-edit-body]');
  const geometry=await page.evaluate(()=>{
   const main=document.querySelector('.supplier-invoice-editor'),aside=document.querySelector('.final-conversion-summary'),scroll=document.querySelector('[data-edit-body]');
   const m=main.getBoundingClientRect(),a=aside.getBoundingClientRect();return {mainRight:m.right,asideLeft:a.left,overflow:getComputedStyle(main).overflowY,scrollable:scroll.scrollHeight>scroll.clientHeight,width:document.querySelector('dialog').getBoundingClientRect().width};
  });
  assert.ok(geometry.width>1000);assert.ok(geometry.asideLeft>=geometry.mainRight);assert.equal(geometry.overflow,'visible');assert.ok(geometry.scrollable);
  await page.locator('[name="VAT_percentage"]').hover();await page.mouse.wheel(0,220);
  await page.waitForFunction(()=>document.querySelector('[data-edit-body]').scrollTop>0);
  await body.evaluate(e=>{e.scrollTop=0;});
  await page.locator('.final-conversion-summary > h3').hover();await page.mouse.wheel(0,180);
  await page.waitForFunction(()=>document.querySelector('[data-edit-body]').scrollTop>0);
  assert.equal(await page.locator('dialog > header').isVisible(),true);assert.equal(await page.locator('[data-edit-save]').isVisible(),true);
  await page.setViewportSize({width:390,height:780});await body.evaluate(e=>{e.scrollTop=0;});
  const narrow=await page.evaluate(()=>{
   const m=document.querySelector('.supplier-invoice-editor').getBoundingClientRect(),a=document.querySelector('.final-conversion-summary').getBoundingClientRect(),b=document.querySelector('[data-edit-body]');
   return {mainBottom:m.bottom,asideTop:a.top,overflow:b.scrollWidth>b.clientWidth};
  });
  assert.ok(narrow.asideTop>=narrow.mainBottom);assert.equal(narrow.overflow,false);
  await page.locator('[name="VAT_percentage"]').hover();await page.mouse.wheel(0,240);
  await page.waitForFunction(()=>document.querySelector('[data-edit-body]').scrollTop>0);
  assert.equal(await page.locator('[name="Invoice_Type"]').inputValue(),'Final Invoice');
  assert.equal(await page.locator('[name="Invoice_Date"]').inputValue(),'');
  for(const name of ['VAT_percentage','IRPF_percentage','Additional_VAT_percentage','Additional_IRPF_percentage'])assert.equal(await page.locator('[name="'+name+'"]').isEditable(),true);
  await page.locator('[name="Invoice_Date"]').fill('2026-12-16');await page.locator('[name="Name"]').fill('INV-123');
  await page.locator('[name="VAT_percentage"]').fill('21');await page.locator('[name="IRPF_percentage"]').fill('15');
  assert.equal(await page.locator('[data-edit-allocation]').inputValue(),'106.00');
  await page.locator('[data-edit-save]').click();assert.equal(await page.evaluate(()=>saved.length),0);
  await page.locator('[name="vat_reviewed"]').check();await page.locator('[name="irpf_reviewed"]').check();
  await page.locator('[data-edit-save]').click();await page.waitForFunction(()=>saved.length===1);
  const r=await page.evaluate(()=>saved[0]);assert.equal(r.action,'convert_with_taxes');assert.equal(r.fields.VAT_percentage,'21');assert.equal(r.fields.IRPF_percentage,'15');assert.equal(r.allocations.s1,106);assert.equal(r.payment_action,'keep');
  assert.deepEqual(errors,[]);console.log('Tax conversion: editable taxes, summary aside, desktop/mobile wheel scrolling, fixed controls, required review and submitted financial values passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
