const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture(options = {}) {
  const handlers = {}, calls = [], busy = [], loaded = [];
  const row = { ID:'11', Booking_Id:'123', Status:'PENDING', Sent_Refund_Amount_in_EUR:'500', Final_Amount_Refunded:'', Refund_Fees_FX_Differences:'', Modified_Time:'02-Dec-2026 10:00:00', Refund_Review_History:'' };
  const result = () => ({ success:true, schema_ready:true, can_edit:true, total_expense_eur:0, unreviewed_count:1, records:[{...row}], ...options.result });
  const controls = {status:{value:'SUCCESS'}, finalAmount:{value:'500'}, expense:{value:'2,25'}, note:{value:'Verified against provider statement'}, confirmed:{checked:true}};
  const host = { innerHTML:'', setAttribute(){}, addEventListener(name, fn){ handlers[name] = fn; }, querySelector(selector){return selector === 'form' ? {elements:controls} : {focus(){}};} };
  const window = {crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'}};
  vm.runInNewContext(fs.readFileSync('app/scripts/booking-refunds.js','utf8'),{window});
  const api = window.AccountingManagerApp;
  const module = api.createBookingRefunds({host,
    helpers:{escapeHtml:v=>String(v).replaceAll('<','&lt;'),formatCurrency:v=>'EUR '+v.toFixed(2)},
    crm:{executeFunction:async (name,args)=>{
      const envelope=JSON.parse(args.requestBody), request=JSON.parse(envelope.requestBody);
      calls.push({name,envelope,request});
      if(request.action==='read') return options.read ? options.read(request) : result();
      if(options.save) return options.save(request);
      return {...result(),total_expense_eur:request.expense,unreviewed_count:0,records:[{...row,Status:request.status,Final_Amount_Refunded:request.finalAmount,Refund_Fees_FX_Differences:request.expense}]};
    }},output:r=>r,setBusy:value=>busy.push(value),onLoaded:r=>loaded.push(r),onUnavailable:()=>loaded.push(null)});
  const button = attributes => ({disabled:false,hasAttribute:key=>Object.hasOwn(attributes,key),getAttribute:key=>attributes[key]});
  return {api,module,host,calls,controls,busy,loaded,
    load:()=>module.load({id:'123',Currency:'EUR',Closure_Status:options.closed?'Closure Completed':'Closure In Review'}),
    click:attributes=>handlers.click({target:{closest:()=>button(attributes)}}),
    submit:()=>handlers.submit({preventDefault(){}})};
}

test('EUR input distinguishes zero from unreviewed and rejects ambiguous or invalid amounts',()=>{
  const {api}=fixture();
  assert.equal(api.refundReview.amount('',false),null);
  assert.equal(api.refundReview.amount('0',true),0);
  assert.equal(api.refundReview.amount('2,25',true),2.25);
  for(const value of ['', '-1','1,000.00','1e2','0.001','Infinity','100000000']) assert.throws(()=>api.refundReview.amount(value,true));
});

test('review saves through authenticated gateway with current snapshot, expense and provider confirmation',async()=>{
  const f=fixture();await f.load();f.click({'data-refund-review':'11'});await f.submit();
  assert.equal(f.calls.length,2);
  const call=f.calls[1];assert.equal(call.name,'widget_recordlease');assert.equal(call.envelope.operation,'booking_refunds_manage');
  assert.equal(call.request.bookingId,'123');assert.equal(call.request.expense,2.25);assert.equal(call.request.finalAmount,500);
  assert.equal(call.request.confirmed,true);assert.equal(JSON.parse(call.request.expected)[0],'11');
  assert.deepEqual(f.busy,[true,false]);assert.match(f.host.innerHTML,/review saved/);
  assert.equal(f.loaded.at(-1).total_expense_eur,2.25);
});

test('invalid input preserves form and never writes',async()=>{
  const f=fixture();await f.load();f.click({'data-refund-review':'11'});f.controls.expense.value='-2';await f.submit();
  assert.equal(f.calls.length,1);assert.match(f.host.innerHTML,/non-negative/);assert.match(f.host.innerHTML,/refund-review-form/);
});

test('FAILED can be recorded with no final refund amount and an explicitly confirmed zero expense',async()=>{
  const f=fixture();await f.load();f.click({'data-refund-review':'11'});
  f.controls.status.value='FAILED';f.controls.finalAmount.value='';f.controls.expense.value='0';
  await f.submit();
  assert.equal(f.calls[1].request.status,'FAILED');assert.equal(f.calls[1].request.finalAmount,null);
  assert.equal(f.calls[1].request.expense,0);assert.equal(f.loaded.at(-1).records[0].Status,'FAILED');
});

test('completed closures, missing schema and read-only users can view details but cannot submit changes',async()=>{
  for(const options of [{closed:true},{result:{schema_ready:false}},{result:{can_edit:false}}]) {
    const f=fixture(options);await f.load();f.click({'data-refund-review':'11'});await f.submit();
    assert.equal(f.calls.length,1);assert.doesNotMatch(f.host.innerHTML,/refund-review-form/);
    assert.match(f.host.innerHTML,/data-refund-details/);assert.match(f.host.innerHTML,/Read only/);
  }
});

test('refund details preserve original currency, distinguish unavailable fields and escape source text',()=>{
  const {api}=fixture();
  const record={ID:'11',Original_Refund_Amount:'500.37',Original__Refund_Currency:'USD',Refund_Reason:'<b>Review</b>',Refund_Review_History:'\n'+JSON.stringify({by:'reviewer',at:'2026-12-03',before:{Status:'PENDING'},status:'SUCCESS',note:'Provider checked',final_amount_eur:440,expense_eur:.25})};
  const escape=v=>String(v).replaceAll('<','&lt;');
  const markup=api.renderRefundEssentials(record,escape)+api.renderRefundDetails(record,escape);
  assert.match(markup,/\$500.37/);assert.doesNotMatch(markup,/€500.37/);
  assert.match(markup,/Unavailable in Creator report/);assert.match(markup,/&lt;b>Review/);
  assert.match(markup,/PENDING → SUCCESS/);assert.match(markup,/Provider checked/);
});

test('uncertain save requires fresh read and explicit review; never automatically retries',async()=>{
  const f=fixture({save:async()=>{throw Error('Network response lost');}});await f.load();f.click({'data-refund-review':'11'});await f.submit();await f.submit();
  assert.equal(f.calls.length,2);assert.equal(f.loaded.at(-1),null);assert.match(f.host.innerHTML,/Refresh and review/);
  assert.doesNotMatch(f.host.innerHTML,/refund-review-form/);
  f.click({'data-refunds-refresh':''});await new Promise(setImmediate);assert.equal(f.calls.length,3);
});

test('duplicate submissions are blocked while a save is in flight',async()=>{
  let release;const f=fixture({save:()=>new Promise(resolve=>{release=resolve;})});await f.load();f.click({'data-refund-review':'11'});
  const first=f.submit();await f.submit();assert.equal(f.calls.length,2);
  release({success:true,can_edit:true,schema_ready:true,total_expense_eur:2.25,records:[],unreviewed_count:0});await first;
});

test('foreign Booking rows and failed reads never become a zero-expense success',async()=>{
  const f=fixture({result:{records:[{ID:'22',Booking_Id:'456'}]}});await f.load();
  assert.equal(f.loaded.at(-1),null);assert.match(f.host.innerHTML,/could not be verified/);assert.doesNotMatch(f.host.innerHTML,/No refunds/);
});

test('late response for previous Booking cannot replace current refunds',async()=>{
  const reads=[];const f=fixture({read:()=>new Promise(resolve=>reads.push(resolve))});
  const first=f.module.load({id:'123'});const second=f.module.load({id:'456'});
  reads[1]({success:true,schema_ready:true,total_expense_eur:7,records:[]});await second;
  reads[0]({success:true,schema_ready:true,total_expense_eur:99,records:[]});await first;
  assert.equal(f.loaded.length,1);assert.equal(f.loaded[0].total_expense_eur,7);
});


test('reopening a closure rereads server permissions instead of retaining the closed read-only decision',async()=>{
  let canEdit=false;
  const f=fixture({closed:true,read:async()=>({success:true,schema_ready:true,can_edit:canEdit,total_expense_eur:0,records:[{ID:'11',Booking_Id:'123',Status:'PENDING'}]})});
  await f.load();f.click({'data-refund-review':'11'});
  assert.match(f.host.innerHTML,/Reopen the trip closure/);
  canEdit=true;
  await f.module.setBooking({id:'123',Currency:'EUR',Closure_Status:'Closure Reopened'});
  assert.equal(f.calls.length,2);
  f.click({'data-refund-review':'11'});
  assert.match(f.host.innerHTML,/refund-review-form/);
  await f.module.setBooking({id:'123',Currency:'EUR',Closure_Status:'Closure Reopened'});
  assert.equal(f.calls.length,2);
  canEdit=false;
  await f.module.setBooking({id:'123',Currency:'EUR',Closure_Status:'Closure Completed'});
  assert.equal(f.calls.length,3);assert.doesNotMatch(f.host.innerHTML,/refund-review-form/);
});


test('read-only details display the detected server cause without guessing the user profile',async()=>{
  const f=fixture({result:{can_edit:false,read_only_reason:'Your active User Relationships profile does not have Finance or Administrator access.'}});
  await f.load();f.click({'data-refund-view':'11'});
  assert.match(f.host.innerHTML,/Your active User Relationships profile/);
  assert.doesNotMatch(f.host.innerHTML,/refunds-table-wrap/);
  assert.ok(f.host.innerHTML.indexOf('refund-review-block')<f.host.innerHTML.indexOf('refund-details-grid'));
  assert.doesNotMatch(f.host.innerHTML,/<details[^>]* open/);
});

test('essential amounts distinguish blank expense, confirmed zero and missing fields',()=>{
  const {api}=fixture();const esc=String;
  const markup=api.renderRefundEssentials({Sent_Refund_Amount_in_EUR:440,Final_Amount_Refunded:'',Refund_Fees_FX_Differences:'',Refund_Reason:'A'.repeat(300)},esc);
  assert.match(markup,/Not confirmed/);assert.match(markup,/Not reviewed/);assert.match(markup,/Show more/);
  assert.equal((markup.match(/A/g)||[]).length,300);
  const zero=api.renderRefundEssentials({Refund_Fees_FX_Differences:0},esc);
  assert.match(zero,/[€]0.00/);assert.doesNotMatch(zero,/Not reviewed/);
});
