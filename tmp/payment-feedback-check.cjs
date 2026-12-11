const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.stack));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname!=='payments.test')return route.fulfill({body:''});
  let file=path.join(process.cwd(),'app',url.pathname==='/'?'widget.html':url.pathname);
  let body=fs.readFileSync(file,'utf8');
  if(file.endsWith('main.js'))body='var originalState = window.AccountingManagerApp.createInitialState; window.AccountingManagerApp.createInitialState=function(){ window.testState=originalState(); return window.testState; };\n'+body;
  await route.fulfill({body,contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});
 });
 await page.addInitScript(()=>{
  window.queries=[];window.bulkReads=[];window.detailReads=[];window.detailDelay={};window.failDetail=false;window.failNext=false;window.delay=20;
  const data=Array.from({length:360},(_,i)=>({id:String(100000+i),Name:'PAY-'+String(i+1).padStart(3,'0'),Status:i%2?'Paid':'Pending Payment',Payment_Date:'2026-10-01',Payment_Type:'Final Payment',Supplier:{id:'9',name:'Example'},Supplier_Name:'Example',Supplier_Code:'ABC',MFSP_Reference:'MFSP',Payment_Amount:100,Created_By:{id:'creator-'+i,name:null},Movement_Type:'Outbound Payment',Payment_Account:i%3===2?null:{id:i%3?'account-b':'account-a',name:i%3?null:'Bank Alpha'},'Payment_Account.Name':i%3===2?null:i%3?'Card Beta':'Bank Alpha','Supplier.Destination':'Spain','Supplier.Is_Self_Employed':true}));
  let onLoad;
  window.ZOHO={embeddedApp:{on(name,fn){onLoad=fn;},async init(){onLoad({});}},CRM:{API:{
   async coql({select_query:q}){
    if(!q.includes('from Supplier_Payments'))return {data:[]};
    queries.push(q);const fail=failNext;failNext=false;await new Promise(r=>setTimeout(r,delay));if(fail)throw Error('Test network failure');
    let rows=data.slice();
    if(q.includes("Status = 'Pending Payment'"))rows=rows.filter(r=>r.Status==='Pending Payment');
    else if(q.includes('Status in'))rows=rows.filter(r=>r.Status==='Paid');
    const name=q.match(/Name like '%([^']*)%'/);if(name)rows=rows.filter(r=>r.Name.includes(name[1]));
    const ids=q.match(/id in \(([^)]+)\)/);
    if(ids)rows=rows.filter(r=>ids[1].includes("'"+r.id+"'"));
    if(q.includes("MFSP_Reference like '%TARGET%'"))rows=rows.filter(r=>r.Name==='PAY-359');
    const limit=q.match(/limit (\d+), (\d+)$/);rows=rows.slice(+limit[1],+limit[1]+ +limit[2]);return {data:rows};
   },async getRecord(request){
    detailReads.push([request.Entity,request.RecordID]);
    const fail=failDetail;await new Promise(r=>setTimeout(r,detailDelay[request.RecordID] || 30));
    if(fail)throw Error('Detail unavailable');
    if(request.Entity==='Payment_Accounts')return {data:[{id:request.RecordID,Name:'Card Beta'}]};
    const record=data.find(r=>r.id===request.RecordID);
    return {data:[Object.assign({},record,{Created_By:{id:'creator',name:'Creator '+record.Name},Owner:{name:'Different owner'},Modified_By:{name:'Different editor'}})]};
   },async getAllRecords(request){bulkReads.push(request.Entity);return {data:[]};},async searchRecord(){return {data:[]};}
  },META:{async getFields(){return {fields:Object.keys(data[0]).filter(k=>!k.includes('.')).map(api_name=>({api_name,data_type:'text'}))};}},UI:{async Resize(){}},CONFIG:{async getCurrentUser(){return {users:[]};}}}};
 });
 await page.goto('https://payments.test/');
 await page.locator('[data-tab-button="payments"]').click();
 await page.waitForFunction(()=>testState.views.payments.hasLoaded);
 await page.locator('[data-payment-view="all"]').click();await page.waitForFunction(()=>testState.views.payments.hasLoaded);
 const panel=page.locator('#payment-detail-sidebar'),layout=page.locator('#payments-list-layout'),table=page.locator('#payments-table-wrap');
 const row=id=>page.locator('[data-payment-id="'+id+'"]');
 await row('100001').dispatchEvent('click');await page.waitForFunction(()=>!testState.views.payments.detailLoad.loading);
 await page.waitForTimeout(260);
 for (const width of [1440, 566, 390, 320]) {
  await page.setViewportSize({width,height:900});
  await page.evaluate(()=>window.AccountingManagerApp.createInlineFeedback(testState).show('Preparing bank export...', {isLoading:true}, 'payment-detail'));
  await panel.scrollIntoViewIfNeeded();
  const feedback=panel.locator('.inline-feedback:not([hidden])');
  const notice=await feedback.boundingBox(),closeRect=await page.locator('#payment-detail-close').boundingBox();
  assert.ok(notice && closeRect);
  assert.ok(notice.x+notice.width+8<=closeRect.x || notice.y>=closeRect.y+closeRect.height+8, 'Feedback must leave space for the close button at '+width);
  await page.locator('#payment-detail-sidebar > .payment-detail-panel').screenshot({path:'_local/previews/payment-feedback-'+width+'.png'});
  console.log('Feedback and close button separated at '+width+'px');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});