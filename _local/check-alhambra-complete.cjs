const {chromium}=require(process.env.PLAYWRIGHT_PATH||'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname!=='operations.test')return r.fulfill({body:''});
   const file=path.join(process.cwd(),'app',u.pathname==='/'?'widget.html':u.pathname);
   return r.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});
  });
  await page.addInitScript(()=>{
   window.apiCalls=[];let onLoad;
   const today=new Date().toLocaleDateString('en-CA');
   const records=Array.from({length:230},(_,i)=>({id:String(1000+i),Name:'Record '+i,Amount:100,Accounting_Status:'Pending invoice',Due_Date:today,Transaction_Date:'2026-10-20',Transaction_Type:'Purchase',MFSP_Reference:i===229?'TARGET':'COMMON',Supplier_Code:'SUP',Prepayment_Request:{id:i===229?'target':'common'},Owner:{id:'owner',name:'Owner'}}));
   const requests=[{id:'common',Name:'Common',MFSP_Reference:'COMMON'},{id:'target',Name:'Target',MFSP_Reference:'TARGET'}];
   const services=records.map((r,i)=>({id:r.id,Booking:{id:i===229?'target':'common'},Supplier:{id:'vendor'},Hotel_Check_In:'2026-10-20',Hotel_Check_Out:'2026-10-21'}));
   window.ZOHO={embeddedApp:{on(n,fn){onLoad=fn;},async init(){onLoad({});}},CRM:{
    API:{
     async getAllRecords(q){apiCalls.push(q);const all=q.Entity==='Prepayments'||q.Entity==='Card_Purchases'?records:q.Entity==='Prepayment_Requests'?requests:[];const start=((q.page||1)-1)*(q.per_page||200);return {data:all.slice(start,start+(q.per_page||200)),info:{more_records:start+(q.per_page||200)<all.length}};},
     async coql({select_query:q}){if(!q.includes('from Booking_Services'))return {data:[]};const m=q.match(/limit (\d+), (\d+)/),start=+m[1],size=+m[2];return {data:services.slice(start,start+size),info:{more_records:start+size<services.length}};},
     async getRecord(q){return {data:[q.Entity==='Vendors'?{id:q.RecordID,Destination:'Spain',TP_Reference:'SUP',Vendor_Name:'Hotel'}:q.Entity==='Deals'?{id:q.RecordID,Ezus_Project_ID:'project',MFSP_Reference:q.RecordID==='target'?'TARGET':'COMMON',Deal_Name:'Booking',Contact_Name:{id:'contact'}}:{id:q.RecordID,Email:'test@example.com'}]};},
     async searchRecord(){return {data:[]};}
    },
    FUNCTIONS:{async execute(name,args){
     if(name.toLowerCase()==='crm_gettravelersforbooking')return {details:{output:JSON.stringify([{id:'pax',Forename:'Test',Name:'Traveler',Lead_Pax:true,Email:'test@example.com'}])}};
     if(name==='creator_getrenfepayments'){
      const data=JSON.parse(args.arguments),query=JSON.parse(data.searchText);apiCalls.push({renfe:query});
      let all=records.map(r=>({id:r.id,booking_mfsp:r.MFSP_Reference,booking_name:r.Name,amount:100,requested_date:'20-Oct-2026'}));
      if(query.query)all=all.filter(r=>r.booking_mfsp.includes(query.query));
      const offset=Number(query.cursor||0),rows=all.slice(offset,offset+200),more=offset+200<all.length;
      return {details:{output:JSON.stringify({success:true,records:rows,has_more:more,next_cursor:more?String(offset+200):''})}};
     }return {details:{output:'{"success":true,"records":[]}'}};
    }},
    META:{async getFields(){return {fields:[]};}},UI:{async Resize(){}},CONFIG:{async getCurrentUser(){return {users:[]};}}
   }};
  });
  await page.goto('https://operations.test/');

  await page.evaluate(()=>{
   const purchase={id:'1000',Name:'Purchase Alhambra',Amount:81.66,Currency:'EUR',MFSP_Reference:'MFSP2609797',Supplier_Code:'ALHAMB',Supplier:{id:'616617000003010705',name:'Alhambra'},Booking:{id:'3',name:'Booking'},Vendor_Invoice:{id:'4',name:'Tickets'},Accounting_Status:'Pending payment record',Transaction_Type:'Purchase',Transaction_Date:'2026-10-16',Card_Payment_Account:{id:'5'}};
   const api=ZOHO.CRM.API;
   api.getAllRecords=async q=>({data:q.Entity==='Card_Purchases'?[purchase]:q.Entity==='Payment_Accounts'?[{id:'5',Name:'Own card',Owner_Type:'Own',Status:'Active'}]:[]});
   api.getRecord=async q=>({data:q.Entity==='Card_Purchases'?[purchase]:q.Entity==='Supplier_Invoices'?[{id:'4',Name:'TICK-MFSP2609797-ALHAMB-1',Invoice_Date:'2026-10-16',Total_Payable_Amount:77,Status:'Received',Invoice_Type:'Tickets',Supplier:purchase.Supplier,Booking:purchase.Booking}]:q.Entity==='Supplier_Settlements'?[{id:'6',Name:'MFSP2609797-IACPOS',Supplier:{id:'616617000003265040'},Booking:purchase.Booking}]:[]});
   api.searchRecord=async q=>({data:q.Entity==='Supplier_Settlements'?[{id:'6',Name:'MFSP2609797-IACPOS',Supplier:{id:'616617000003265040'},Booking:purchase.Booking}]:[]});
  });
  await page.locator('[data-tab-button="operations"]').click();
  await page.locator('[data-operation-type="card-purchases"]').click();
  await page.locator('[data-card-purchase-review]').first().click();
  await page.waitForSelector('[data-commission-vat]');
  assert.match(await page.locator('#card-alhambra-commission').innerText(),/77.00/);
  assert.match(await page.locator('#card-alhambra-commission').innerText(),/4.66/);
  assert.match(await page.locator('#card-alhambra-commission').innerText(),/81.66/);
  assert.equal(await page.locator('[data-commission-settlement]').inputValue(),'6');
  assert.equal(await page.locator('[data-commission-vat]').inputValue(),'0');
  await page.locator('[data-commission-vat]').fill('21');
  await page.locator('#card-alhambra-commission').scrollIntoViewIfNeeded();
  await page.screenshot({path:'_local/alhambra-commission-desktop.png'});
  await page.setViewportSize({width:700,height:900});
  await page.locator('#card-alhambra-commission').scrollIntoViewIfNeeded();
  assert.ok(await page.locator('#card-alhambra-commission').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.screenshot({path:'_local/alhambra-commission-narrow.png'});

  await page.evaluate(async()=>{
   const api=ZOHO.CRM.API, purchase=(await api.getRecord({Entity:'Card_Purchases',RecordID:'1000'})).data[0], invoice=(await api.getRecord({Entity:'Supplier_Invoices',RecordID:'4'})).data[0];
   window.splitDb={Card_Purchases:[purchase],Supplier_Invoices:[invoice],Supplier_Settlements:[{id:'6',Name:'MFSP2609797-IACPOS',Supplier:{id:'616617000003265040'},Booking:{id:'3'},Currency:'EUR'}],Vendors:[{id:'616617000003265040',Vendor_Name:'Iacpos',TP_Reference:'IACPOS'}],Payment_Accounts:[{id:'5',Name:'Own card',Owner_Type:'Own',Status:'Active'}],Supplier_Payments:[],Supplier_Pay_Allocations:[],Inv_Set_Allocations:[],Prepayments:[],Prepayment_Invoice_Allocations:[]};
   const db=window.splitDb;let next=100;const id=v=>String(v?.id||v||'');
   api.getRecord=async q=>({data:(db[q.Entity]||[]).filter(r=>r.id===q.RecordID)});
   api.getAllRecords=async q=>({data:db[q.Entity]||[]});
   api.searchRecord=async q=>({data:(q.Entity==='Supplier_Invoices'?[]:db[q.Entity]||[]).filter(r=>[...q.Query.matchAll(/(\w+):equals:([^()]+)/g)].every(m=>id(r[m[1]])===m[2]))});
   delete api.coql;
   api.insertRecord=async q=>{const record={...q.APIData[0],id:String(next++)};db[q.Entity].push(record);return{data:[{code:'SUCCESS',details:{id:record.id}}]};};
   api.updateRecord=async q=>{Object.assign(db[q.Entity].find(r=>r.id===q.APIData.id),q.APIData);return{data:[{code:'SUCCESS'}]};};
   ZOHO.CRM.META.getFields=async()=>({fields:[{api_name:'Registration_Key',unique:{casesensitive:'1'}}]});
   AccountingManagerApp.refreshQuickInvoiceSettlements=async()=>'';
   ZOHO.CRM.FUNCTIONS.execute=async(name,args)=>{
    const r=JSON.parse(args.arguments);if(r.supplierInvoiceIds==='capabilities')return{details:{output:{consistency_version:2}}};
    const input=JSON.parse(r.paymentDataString),payment={id:String(next++),Status:'Paid',Movement_Type:input.Movement_Type,Currency:input.Currency,Payment_Amount:81.66,Payment_Account:{id:input.Payment_Account},Invoice_Edit_Key:input.operation_key};db.Supplier_Payments.push(payment);
    for(const [invoiceId,amount]of Object.entries(input.allocations))db.Supplier_Pay_Allocations.push({id:String(next++),Supplier_Payment:{id:payment.id},Supplier_Invoice:{id:invoiceId},Allocated_Amount:amount,Currency:'EUR'});
    return{details:{output:{success:true,error:false,payment_id:payment.id,allocation_ids:db.Supplier_Pay_Allocations.map(r=>r.id)}}};
   };
  });
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('#card-purchase-workflow-submit').click();
  await page.waitForFunction(()=>window.splitDb.Card_Purchases[0].Accounting_Status==='Purchase recorded',{},{timeout:10000});
  const saved=await page.evaluate(()=>({invoices:splitDb.Supplier_Invoices.length,payments:splitDb.Supplier_Payments.length,amounts:splitDb.Supplier_Pay_Allocations.map(r=>r.Allocated_Amount)}));
  assert.deepEqual(saved,{invoices:2,payments:1,amounts:[77,4.66]});
  assert.deepEqual(errors,[]);console.log('PASS actual widget commission form: amounts, settlement, explicit VAT and responsive layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
