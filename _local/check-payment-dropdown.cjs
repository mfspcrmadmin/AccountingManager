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

  await page.evaluate(()=>{const shell=document.createElement('div');shell.className='payment-create-popup';shell.innerHTML='<div id="account-menu-check" class="settlement-dropdown payment-account-dropdown-popover" style="position:fixed;left:30px;top:30px;width:260px;min-width:0;max-height:330px;z-index:20000"><div class="payment-account-dropdown-search-shell"><span class="payment-account-search-icon"></span><input class="payment-account-dropdown-search" placeholder="Search payment accounts..."></div><div class="payment-account-dropdown-options">'+Array.from({length:20},(_,i)=>'<button class="settlement-option"><span class="settlement-option-title">BANKINTER MADRID VIAJEROS - REMESA '+i+'</span><span class="settlement-option-meta">ES581280061610050016193 ? BANKINTER MADRID VIAJEROS</span></button>').join('')+'</div>';document.body.append(shell);});
  for(const height of [330,180]){
   await page.locator('#account-menu-check').evaluate((e,h)=>e.style.maxHeight=h+'px',height);
   const result=await page.locator('#account-menu-check').evaluate(e=>{const list=e.querySelector('.payment-account-dropdown-options'),rows=[...list.children];return {outerOverflow:e.scrollHeight-e.clientHeight,listScroll:list.scrollHeight>list.clientHeight,overlap:rows.some((r,i)=>i&&r.getBoundingClientRect().top<rows[i-1].getBoundingClientRect().bottom),textFits:rows.every(r=>r.querySelector('.settlement-option-meta').getBoundingClientRect().bottom<=r.getBoundingClientRect().bottom)};});
   assert.ok(result.outerOverflow<=1,JSON.stringify(result));assert.ok(result.listScroll);assert.equal(result.overlap,false);assert.ok(result.textFits);
  }
  await page.locator('#account-menu-check').evaluate(e=>e.style.maxHeight='330px');
  await page.locator('#account-menu-check').screenshot({path:'_local/payment-account-dropdown-fixed.png'});
  console.log('PASS account dropdown: natural row heights, no overlapping text, one scroll area at 330px and 180px.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
