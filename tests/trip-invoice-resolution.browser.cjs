const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const html=fs.readFileSync('app/widget.html','utf8');const styles=[...html.matchAll(/href="\.\/(styles\/[^\"]+)"/g)].map(m=>fs.readFileSync('app/'+m[1],'utf8')).join('\n');
 await page.setContent('<style>'+styles+'</style><body class="accounting-widget"><button id="trigger">Invoice trip</button></body>');
 await page.addScriptTag({path:'app/scripts/trip-invoice.js'});
 await page.evaluate(()=>{
  window.mode='pending';window.calls=[];window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>copied.push(text)}});
  window.mod=AccountingManagerApp.createTripInvoiceModule({output:r=>r,crm:{executeFunction:async(_,args)=>{
   calls.push(args.action);
   if((mode==='existing'||mode==='existing-fixed')&&args.action==='inspect')return {success:true,existing:true,invoice_id:'invoice1',invoice_number:'FV-2026-000001',invoice_date:'2026-11-18',amount:2317,currency:'EUR',origin:'Accounting Manager',net_paid:2317,balance_due:0};
   if(mode==='existing-fixed'&&args.action==='collections-preview')return {success:true,collections_preview:true,snapshot:'fresh',collections:{source:'Creator',paid:2757,refunded:440,net:2317,evidence:{records:[]}}};
   if(mode==='fixed')return {success:true,existing:false,mfsp:'MFSP2607368',client:{name:'Agency'},sales_price:2317,currency:'EUR'};
   if(mode==='generic')return {success:false,message:'Error at line : 1, Closure must be completed.'};
   const r={success:false,message:'Error at line : 73, A refund is still pending. Resolve it before verifying invoice collections.'};
   if(mode!=='legacy')r.resolution={code:'CREATOR_REFUND_PENDING',records:[{record_id:'173309000005229133',mfsp:'MFSP2607368',booking_name:'Vartughian <script>bad</script>',method:'Airwallex',sent_amount_eur:'440.00',status:'PENDING'},{record_id:'999',mfsp:'MFSP2607368'}]};
   return r;
  }}});
  document.querySelector('#trigger').onclick=function(){mod.open({id:'616617000164487122',MFSP_Reference:'MFSP2607368',Deal_Name:'Vartughian'},this)};
 });
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});await page.locator('#trigger').click();
  await page.locator('[data-invoice-resolution]').waitFor({state:'visible'});
  assert.equal(await page.locator('.trip-invoice-refund-card').count(),2);
  assert.equal(await page.locator('.trip-invoice-refund-card script').count(),0);
  assert.match(await page.locator('[data-invoice-resolution]').innerText(),/actual status with the payment provider may be different/);
  assert.equal(await page.locator('[data-invoice-issue]').isVisible(),false);
  const links=await page.locator('.trip-invoice-refund-card a').evaluateAll(nodes=>nodes.map(n=>({label:n.textContent,href:n.href,rel:n.rel})));
  assert.ok(links.some(l=>l.href.endsWith('/record-summary/All_Refunds/173309000005229133')));
  assert.ok(links.some(l=>l.href.includes('#Report:All_Refunds?MFSP_Reference=MFSP2607368&Status=PENDING')));
  assert.ok(links.every(l=>l.rel.includes('noopener')));
  await page.getByRole('button',{name:'Copy search details'}).first().click();
  assert.match(await page.evaluate(()=>copied.at(-1)),/MFSP2607368[\s\S]*173309000005229133[\s\S]*440.00 EUR/);
  const bounds=await page.locator('dialog').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1);
  await page.evaluate(()=>mode='fixed');await page.getByRole('button',{name:'Check again',exact:true}).click();
  await page.locator('[data-invoice-date]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-invoice-resolution]').isVisible(),false);
  await page.locator('[data-invoice-cancel]').click();await page.waitForFunction(()=>!document.querySelector('dialog'));
  await page.evaluate(()=>mode='pending');
 }
 await page.evaluate(()=>mode='legacy');await page.locator('#trigger').click();await page.locator('[data-invoice-resolution]').waitFor({state:'visible'});
 assert.equal(await page.getByRole('link',{name:'Open refund',exact:true}).count(),0);
 assert.match(await page.getByRole('link',{name:'Booking refunds',exact:true}).getAttribute('href'),/MFSP2607368/);
 await page.locator('[data-invoice-cancel]').click();await page.waitForFunction(()=>!document.querySelector('dialog'));
 await page.evaluate(()=>mode='generic');await page.locator('#trigger').click();await page.waitForFunction(()=>document.querySelector('[data-invoice-status]').textContent.includes('Closure must be completed'));
 assert.equal(await page.locator('[data-invoice-resolution]').isVisible(),false);
 await page.locator('[data-invoice-cancel]').click();await page.waitForFunction(()=>!document.querySelector('dialog'));
 await page.evaluate(()=>mode='existing');await page.locator('#trigger').click();
 await page.locator('[data-invoice-refresh-collections]').waitFor({state:'visible'});
 await page.locator('[data-invoice-refresh-collections]').click();await page.locator('[data-invoice-resolution]').waitFor({state:'visible'});
 await page.evaluate(()=>mode='existing-fixed');await page.getByRole('button',{name:'Check again',exact:true}).click();
 await page.locator('[data-invoice-apply-collections]').waitFor({state:'visible'});
 assert.equal(await page.locator('[data-invoice-resolution]').isVisible(),false);
 assert.equal(await page.evaluate(()=>calls.at(-1)),'collections-preview');
 assert.ok((await page.evaluate(()=>calls)).every(action=>['inspect','collections-preview'].includes(action)));
 assert.deepEqual(errors,[]);console.log('PASS: refund guidance, multiple blockers, safe Creator links, copy, recheck, legacy fallback, generic errors and desktop/mobile layout. Read-only; no artifacts.');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
