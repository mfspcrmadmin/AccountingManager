const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let html=fs.readFileSync('app/widget.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link[^>]*href="\.\/([^"?]+)"[^>]*>/g,(_,p)=>'<style>'+fs.readFileSync('app/'+p,'utf8')+'</style>');
  await page.setContent(html);
  for(const name of ['config','helpers','dom','booking-refunds','closure-workspace']) await page.addScriptTag({path:'app/scripts/'+name+'.js'});
  await page.addScriptTag({content:fs.readFileSync('app/scripts/bookings.js','utf8').replace('onStageToggleClick: onBookingsStageToggleClick,','renderForTest: renderBookingClosure, loadRefundsForTest: function(){return refundReview.load(state.bookingClosure.booking);}, onStageToggleClick: onBookingsStageToggleClick,')});
  await page.evaluate(()=>{
   const ns=AccountingManagerApp; ns.tableColumns={configure(){},visibleOrder(){return ['supplier','quoted','invoiced','paid','variance','review']},resizableHeader(k,h){return h},button(){return ''}};
   const booking={id:'123',Deal_Name:'Workspace test',MFSP_Reference:'MFSP123',Currency:'EUR',Closure_Status:'Closure Completed',Sales_Price_inc_Taxes:2317,Balance_Amount:0,Closure_Completed_By:'reviewer@example.com',Closure_Completed_At:'2026-11-18T11:56:46+01:00'};
   const settlements=Array.from({length:60},(_,i)=>({id:String(i+1),Name:'MFSP123-SUP'+i,Supplier_Name:'Supplier '+i,Supplier:{id:'vendor'},Booking:{id:'123'},Service_Count:2,Total_Service_Cost:i===1?110:100,Total_Invoice:100,Total_Paid:100,Closure_Review_Status:i%2?'Pending review':'Reviewed'}));
   settlements[2].Total_Service_Cost=90;
   settlements[3].Total_Paid=50;
   for(const index of [4,5]) {settlements[index].Total_Invoice=0;settlements[index].Total_Paid=0;}
   settlements.push({id:'999',Name:'MFSP123-NOSUPPLIER',Service_Count:2,Total_Service_Cost:25,Total_Invoice:0,Total_Paid:0});
   const invoices=settlements.filter(s=>!['999','5','6'].includes(s.id)).map(s=>({id:'inv'+s.id,Supplier_Settlement:{id:s.id},Invoice_Type:'Final Invoice',Total_Payable_Amount:100}));
   window.state={bookingClosure:{booking,settlements,invoices,supplierCodes:{vendor:'00123'},isOpen:true,detail:{},closureHistoryNotes:[{Note_Title:'Trip closure blocking reason',Note_Content:'Original recorded explanation',Created_Time:'2026-11-17',Created_By:{name:'Reviewer'}}]},views:{bookings:{records:[booking]}}};
   const elements=ns.getElements();
   elements.bookingOperationRecovery=null;
   window.mod=ns.createBookingsModule({state,elements,MODULES:ns.MODULES,FIELD_CANDIDATES:ns.FIELD_CANDIDATES,helpers:ns.helpers,
    crm:{executeFunction:async()=>({success:true,schema_ready:true,can_edit:true,total_expense_eur:0,unreviewed_count:1,records:[{ID:'11',Booking_Id:'123',Status:'PENDING',Refund_Method:'Airwallex',Sent_Refund_Amount_in_EUR:'440',Final_Amount_Refunded:'',Refund_Fees_FX_Differences:'',Refund_Review_History:''}]})},getFunctionOutputObject:x=>x,
    renderer:{showError(){},showNotice(){}},debugError(){},renderAll(){mod.renderForTest();}});
   mod.renderForTest();
   elements.bookingClosureContent.addEventListener('click',mod.onClosureTableControlClick);
  });
  await page.evaluate(()=>mod.loadRefundsForTest());
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('.cw-tabs [role="tab"]').count(),4);
  assert.match(await page.locator('[data-cw-tab="settlements"]').innerText(),/60/);
  assert.match(await page.locator('.cw-review').innerText(),/30 of 60 reviewed/);
  assert.match(await page.locator('[data-cw-tab="refunds"]').innerText(),/1 pending/);
  assert.equal(await page.locator('.booking-closure-table-wrap thead th').count(),6);
  assert.equal(await page.locator('.cw-row-actions .booking-closure-actions').count(),60);
  await page.locator('.cw-row-actions summary').first().click();
  assert.equal(await page.locator('.cw-row-actions [data-booking-closure-request-invoice]').first().isVisible(),true);
  assert.equal(await page.locator('.cw-row-actions [data-booking-closure-rebuild]').first().isVisible(),true);
  assert.equal(await page.locator('.cw-row-actions [data-booking-closure-rebuild]').first().isDisabled(),true);
  await page.locator('.cw-row-actions summary').first().click();
  assert.equal(await page.locator('.cw-financial-block').count(),3);
  assert.equal(await page.locator('.cw-financial-block > dl > .cw-money-row').count(),9);
  assert.equal(await page.locator('.cw-result').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(239, 246, 255)');
  assert.match(await page.locator('.cw-result').innerText(),/Provisional · 1 refund awaiting expense review/);
  assert.match(await page.locator('.cw-sale').innerText(),/Sales price[\s\S]*Customer balance/);
  assert.match(await page.locator('.cw-costs').innerText(),/Invoiced cost[\s\S]*Paid to suppliers[\s\S]*Quoted cost[\s\S]*Refund fees/);
  assert.equal(await page.locator('.cw-money-row.is-zero-balance dd').evaluate(el=>getComputedStyle(el).color),'rgb(22, 163, 74)');
  assert.equal(await page.locator('.cw-filters [data-booking-closure-filter]').count(),5);
  assert.equal(await page.locator('.cw-review-switch button').count(),3);
  assert.equal(await page.locator('.booking-closure-review-button').count(),60);
  assert.equal(await page.locator('.booking-closure-review-button').first().isDisabled(),true);
  const filterLayout=await page.locator('.cw-filters').evaluate(el=>{
   const financial=el.querySelector('.booking-closure-legend').getBoundingClientRect(),review=el.querySelector('.cw-review-switch').getBoundingClientRect();return {financialRight:financial.right,reviewLeft:review.left,financialTop:financial.top,reviewBottom:review.bottom};
  });
  assert.ok(filterLayout.financialRight<=filterLayout.reviewLeft && filterLayout.financialTop<filterLayout.reviewBottom,JSON.stringify(filterLayout));
  const counts=()=>page.locator('.cw-filters [data-booking-closure-filter]').evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.dataset.bookingClosureFilter,Number(el.querySelector('span').textContent)])));
  const amounts=()=>page.locator('.cw-financial-block > dl dd').evaluateAll(nodes=>nodes.map(el=>el.firstChild.textContent));
  const initialAmounts=await amounts();
  assert.deepEqual(await counts(),{all:60,matched:55,pending:1,variance:2,missing:2});
  const styles=await page.locator('.booking-closure-table-wrap tbody tr[data-booking-closure-settlement-id]').evaluateAll(rows=>Object.fromEntries(rows.map(row=>[row.dataset.bookingClosureSettlementId,{stripe:getComputedStyle(row.cells[0]).boxShadow,text:row.textContent}])));
  assert.match(styles['1'].stripe,/22, 163, 74/);
  assert.match(styles['2'].stripe,/234, 179, 8/);
  assert.match(styles['3'].stripe,/214, 155, 0/);
  assert.match(styles['5'].stripe,/220, 38, 38/);
  assert.match(styles['3'].text,/Reviewed[\s\S]*Paid - Budget differs/);
  assert.match(styles['2'].text,/Saving €10.00/);assert.match(styles['3'].text,/Over budget €10.00/);
  assert.match(styles['4'].text,/Payment pending/);assert.match(styles['5'].text,/Invoice missing/);
  const alignment=await page.locator('[data-booking-closure-settlement-id="1"] .booking-closure-settlement-cell').evaluate(el=>{
   const name=el.querySelector('.cw-open-settlement').getBoundingClientRect(),ref=el.querySelector('.closure-settlement-line').getBoundingClientRect(),services=el.querySelector('.table-inline-secondary:last-child').getBoundingClientRect();return {name:(name.left+name.right)/2,ref:(ref.left+ref.right)/2,services:(services.left+services.right)/2};
  });
  assert.ok(Math.abs(alignment.name-alignment.ref)<1 && Math.abs(alignment.name-alignment.services)<1,JSON.stringify(alignment));
  const geometry=await page.evaluate(()=>{
   const card=document.querySelector('.booking-closure-card'),panel=document.querySelector('[data-cw-panel="settlements"]'),wrap=document.querySelector('.booking-closure-table-wrap'),aside=document.querySelector('.cw-aside');
   const box=card.getBoundingClientRect();return {top:box.top,bottom:box.bottom,cardScroll:card.scrollHeight-card.clientHeight,panelScroll:panel.scrollHeight-panel.clientHeight,tableScroll:wrap.scrollHeight-wrap.clientHeight,horizontal:panel.scrollWidth-panel.clientWidth,asideTop:aside.getBoundingClientRect().top,asideWidth:aside.getBoundingClientRect().width};
  });
  assert.ok(geometry.top>=15 && geometry.bottom<=885,JSON.stringify(geometry));
  assert.ok(geometry.cardScroll<=1,JSON.stringify(geometry));assert.ok(geometry.panelScroll>0);assert.ok(geometry.tableScroll<=1);assert.ok(geometry.horizontal<=1,JSON.stringify(geometry));
  assert.ok(geometry.asideWidth>=360 && geometry.asideWidth<=420,JSON.stringify(geometry));
  await page.locator('[data-cw-panel="settlements"]').evaluate(el=>el.scrollTop=500);
  assert.equal(await page.locator('.cw-aside').evaluate(el=>el.getBoundingClientRect().top),geometry.asideTop);
  await page.locator('[data-cw-review-filter="unreviewed"]').click();
  assert.deepEqual(await counts(),{all:30,matched:27,pending:1,variance:1,missing:1});
  await page.locator('.cw-filters [data-booking-closure-filter="variance"]').click();
  assert.equal(await page.locator('.booking-closure-table-wrap tbody tr[data-booking-closure-settlement-id]').count(),1);
  assert.equal(await page.locator('[data-booking-closure-settlement-id="2"]').count(),1);
  assert.equal(await page.locator('.cw-filters [data-booking-closure-filter="variance"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-cw-review-filter="reviewed"]').click();
  assert.deepEqual(await counts(),{all:30,matched:28,pending:0,variance:1,missing:1});
  assert.equal(await page.locator('[data-booking-closure-settlement-id="3"]').count(),1);
  assert.deepEqual(await amounts(),initialAmounts);
  await page.locator('[data-cw-tab="refunds"]').click();
  assert.equal(await page.locator('[data-cw-panel="refunds"]').isVisible(),true);
  assert.equal(await page.locator('[data-refund-review]').isDisabled(),false);
  await page.locator('[data-refund-review]').click();
  assert.equal(await page.locator('[data-refund-details]').isVisible(),true);
  assert.equal(await page.locator('.refund-review-form').count(),0);
  assert.match(await page.locator('.refund-readonly').innerText(),/Reopen the trip closure/);
  // Completed closures remain protected; reopen only the local test fixture.
  await page.evaluate(()=>{state.bookingClosure.booking.Closure_Status='Closure In Review';mod.renderForTest();});
  assert.equal(await page.locator('.cw-row-actions [data-booking-closure-rebuild]').first().isDisabled(),false);
  await page.locator('[data-refund-review]').click();
  assert.equal(await page.locator('[data-cw-panel="refunds"] .refunds-table-wrap').count(),0);
  assert.equal(await page.locator('.refund-secondary-section[open]').count(),0);
  const reviewPosition=await page.locator('.refund-review-block').evaluate(el=>{
   const panel=el.closest('.cw-panel').getBoundingClientRect(),box=el.getBoundingClientRect();return {top:box.top,panelTop:panel.top,panelBottom:panel.bottom};
  });
  assert.ok(reviewPosition.top>=reviewPosition.panelTop && reviewPosition.top<reviewPosition.panelBottom-100,JSON.stringify(reviewPosition));
  await page.locator('[name="expense"]').fill('2.75');
  await page.locator('[data-cw-tab="issues"]').click();
  assert.equal(await page.locator('.closure-nosupplier').isVisible(),true);
  await page.locator('[data-cw-tab="refunds"]').click();assert.equal(await page.locator('[name="expense"]').inputValue(),'2.75');
  await page.evaluate(()=>mod.renderForTest());assert.equal(await page.locator('[name="expense"]').inputValue(),'2.75');
  await page.locator('[data-cw-tab="history"]').click();assert.match(await page.locator('.cw-history').innerText(),/Original recorded explanation/);
  await page.locator('[data-cw-tab="history"]').press('Home');assert.equal(await page.locator('[data-cw-tab="settlements"]').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('#booking-closure-invoice-trip').isVisible(),false);
  await page.evaluate(()=>{state.bookingClosure.booking.Balance_Amount=25;mod.renderForTest();});
  assert.equal(await page.locator('.cw-money-row.is-outstanding-balance dd').evaluate(el=>getComputedStyle(el).color),'rgb(220, 38, 38)');
  await page.evaluate(()=>{state.bookingClosure.booking.Balance_Amount=0;state.bookingClosure.refundExpenseReady=false;mod.renderForTest();});
  assert.match(await page.locator('.cw-result .cw-primary-amount').innerText(),/Provisional · refund expenses not verified/);
  await page.evaluate(()=>{state.bookingClosure.refundExpenseReady=true;state.bookingClosure.refundExpensePending=0;mod.renderForTest();});
  assert.doesNotMatch(await page.locator('.cw-result .cw-primary-amount').innerText(),/Provisional/);
  await page.evaluate(()=>{state.bookingClosure.refundExpensePending=1;mod.renderForTest();});
  await page.setViewportSize({width:1440,height:500});
  const shortHeight=await page.evaluate(()=>{
   const aside=document.querySelector('.cw-aside');aside.scrollTop=10000;
   const footer=document.querySelector('.cw-footer').getBoundingClientRect();return {asideScrollable:aside.scrollHeight>aside.clientHeight,asideReachedEnd:aside.scrollTop+aside.clientHeight>=aside.scrollHeight-1,footerTop:footer.top,footerBottom:footer.bottom,viewport:innerHeight};
  });
  assert.ok(shortHeight.asideScrollable && shortHeight.asideReachedEnd,JSON.stringify(shortHeight));
  assert.ok(shortHeight.footerTop>=0 && shortHeight.footerBottom<=shortHeight.viewport,JSON.stringify(shortHeight));
  await page.setViewportSize({width:900,height:700});
  assert.equal(await page.locator('.cw-aside').isVisible(),true);
  assert.ok(await page.locator('.booking-closure-card').evaluate(el=>el.scrollHeight-el.clientHeight<=1));
  await page.setViewportSize({width:600,height:750});
  assert.equal(await page.locator('.cw-aside').isVisible(),true);
  assert.ok(await page.locator('.booking-closure-frame').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  await page.setViewportSize({width:390,height:750});
  assert.ok(await page.locator('.booking-closure-frame').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  assert.equal(await page.locator('.cw-aside').isVisible(),true);
  await page.evaluate(()=>{state.bookingClosure.detail={isOpen:true,settlement:state.bookingClosure.settlements[0],services:[],invoices:state.bookingClosure.invoices.slice(0,1),payments:[]};mod.renderClosureDetail();});
  assert.equal(await page.locator('.cw-detail-actions [data-booking-closure-request-invoice]').count(),1);
  assert.equal(await page.locator('.cw-detail-actions [data-booking-closure-rebuild]').count(),1);
  assert.equal(await page.locator('#booking-closure-detail-content a[href*="Supplier_Invoices"]').count(),1);
  for (const [paid, tone, copy] of [[100,'matched','Amounts match'],[80,'different','Remaining to pay'],[120,'different','Paid above invoiced cost']]) {
    await page.evaluate(paid=>{
      state.bookingClosure.settlements=[{id:'comparison',Supplier:{id:'vendor'},Service_Count:1,Total_Service_Cost:100,Total_Invoice:100,Total_Paid:paid,Closure_Review_Status:'Reviewed'}];
      mod.renderForTest();
    },paid);
    assert.equal(await page.locator('.cw-payment-match.is-'+tone).count(),1);
    assert.ok((await page.locator('.cw-payment-match').textContent()).includes(copy));
    assert.equal(await page.locator('.cw-comparison-amount').count(),2);
    assert.equal(await page.locator('.cw-payment-match strong').evaluate(el=>getComputedStyle(el).color),paid === 100 ? 'rgb(22, 163, 74)' : 'rgb(220, 38, 38)');
  }
  assert.deepEqual(errors,[]);
  console.log('Closure workspace: fixed frame/aside/footer, six columns, independent filters, counts, tabs/keyboard, refund draft preservation and responsive bounds passed. No screenshots created.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
