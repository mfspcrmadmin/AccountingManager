// DOM interaction only. No screenshots, traces, PDFs or preview files.
const {chromium}=require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:780}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<button id="origin">Change supplier after refund</button>');
    await page.addStyleTag({path:'app/styles/supplier-replacement.css'});
    await page.addScriptTag({path:'app/scripts/supplier-replacement.js'});
    await page.evaluate(()=>{
      window.previewCalls=0;window.applyCalls=0;window.refreshed=false;
      AccountingManagerApp.createSupplierReplacement=()=>({pending:()=>'',preview:async()=>{
        previewCalls++;return {snapshot:{source:{Supplier_Name:'Old',Currency:'EUR'},vendor:{Vendor_Name:'New'}},plan:{refunded:100}};
      },apply:async()=>{applyCalls++;return {settlementId:'20'};}});
      const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
      window.openDialog=()=>AccountingManagerApp.openSupplierReplacement({serviceId:'3',trigger:document.getElementById('origin'),escape:esc,escapeCriteria:v=>v,
        rows:async()=>[],crm:{searchRecordPage:async()=>[{id:'20',Vendor_Name:'New',Vendor_Type:'Supplier',TP_Reference:'NEW'}]},setBusy:()=>{},refresh:async()=>{refreshed=true;}});
      document.getElementById('origin').focus();openDialog();
    });
    await page.getByRole('textbox',{name:'New supplier name'}).fill('New');
    await page.getByRole('button',{name:'Search suppliers'}).click();
    await page.getByRole('combobox',{name:'New supplier',exact:true}).selectOption('20');
    await page.getByRole('textbox',{name:'Reason'}).fill('The old supplier returned the full payment.');
    await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'Review correction'}).click();
    await page.getByRole('button',{name:'Confirm supplier change'}).waitFor();
    assert.equal(await page.evaluate(()=>applyCalls),0);
    assert.match(await page.locator('[data-result]').innerText(),/Old → New/);
    await page.getByRole('textbox',{name:'Reason'}).fill('Changed reason requires another review.');
    await page.getByRole('button',{name:'Review correction'}).click();
    assert.equal(await page.evaluate(()=>previewCalls),2);
    await page.getByRole('button',{name:'Confirm supplier change'}).click();
    await page.waitForFunction(()=>refreshed);
    assert.equal(await page.evaluate(()=>applyCalls),1);
    assert.equal(await page.locator('dialog').count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'origin');
    assert.deepEqual(errors,[]);
    console.log('Supplier replacement dialog: review, confirmation, invalidation, refresh and focus passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
