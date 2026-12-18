const test=require('node:test');
const assert=require('node:assert/strict');
require('../app/scripts/supplier-replacement.js');
const ns=globalThis.AccountingManagerApp;
function fixture(){
  const owner={Booking:{id:'1'},Supplier:{id:'10'},Currency:'EUR',Supplier_Settlement:{id:'7'}};
  return {
    booking:{id:'1',Closure_Status:'Pending review'},
    source:{id:'7',...owner,Name:'MFSP-OLD',MFSP_Reference:'MFSP',Supplier_Name:'Old',Settlement_Type:'Supplier Services',Technical_Key:'1:10',Total_Invoice:0,Total_Paid:0,Gross_Invoice_Amount:100,Credit_Note_Amount:100},
    service:{id:'3',...owner,Modified_Time:'version1',Total_Purchase_Price:100,Service_Date:'2026-12-31'},
    vendor:{id:'20',Vendor_Name:'New',Vendor_Type:'Supplier',Ezus_Supplier_API:'new-ref',TP_Reference:'NEW'},
    services:[{id:'3'}],serviceLines:[],prepayments:[{id:'request',...owner,Status:'Fully Paid'}],
    invoices:[{id:'11',...owner,Invoice_Type:'Proforma',Status:'Paid',Total_Payable_Amount:100,Amount_Paid:100},{id:'12',...owner,Invoice_Type:'Credit Note',Status:'Paid',Total_Payable_Amount:100,Amount_Paid:100}],
    invoiceLinks:[{id:'21',Vendor_Invoice:{id:'11'},Vendor_Settlement:{id:'7'},Allocated_Amount:100,Status:'Active'},{id:'22',Vendor_Invoice:{id:'12'},Vendor_Settlement:{id:'7'},Allocated_Amount:100,Status:'Active'}],
    payLinks:[{id:'31',...owner,Supplier_Invoice:{id:'11'},Supplier_Payment:{id:'41'},Allocated_Amount:100,Movement_Type:'Outbound Payment',Payment_Status:'Paid'},{id:'32',...owner,Supplier_Invoice:{id:'12'},Supplier_Payment:{id:'42'},Allocated_Amount:100,Movement_Type:'Supplier Refund',Payment_Status:'Paid'}],
    payments:{'41':{id:'41',Payment_Amount:100,Currency:'EUR',Movement_Type:'Outbound Payment',Status:'Paid'},'42':{id:'42',Payment_Amount:100,Currency:'EUR',Movement_Type:'Supplier Refund',Status:'Paid'}}
  };
}
test('full actual refund produces a new unpaid settlement without changing historical records',()=>{
  const s=fixture(),before=JSON.stringify(s),p=ns.validateSupplierReplacement(s);
  assert.equal(p.target.Technical_Key,'1:20');assert.equal(p.target.Total_Paid,0);assert.equal(p.target.Total_Invoice,0);
  assert.equal(p.service.Payment_Status,'To Be Paid');assert.equal(p.oldSettlement.Admin_Status,'No Services');
  assert.equal(JSON.stringify(s),before);
});
for(const [name,mutate] of [
  ['credit note without an actual refund',s=>{s.payLinks.pop();}],
  ['unpaid refund',s=>{s.payments['42'].Status='Draft';}],
  ['partial refund',s=>{s.payLinks[1].Allocated_Amount=90;}],
  ['wrong refund currency',s=>{s.payments['42'].Currency='USD';}],
  ['stale zero totals',s=>{s.source.Gross_Invoice_Amount=0;}],
  ['wrong invoice supplier',s=>{s.invoices[0].Supplier={id:'999'};}],
  ['split across another settlement',s=>{s.invoiceLinks[0].Allocated_Amount=90;}],
  ['pending prepayment',s=>{s.prepayments[0].Status='To Be Paid';}],
  ['historical service line',s=>{s.serviceLines.push({id:'line'});}],
  ['more than one service',s=>{s.services.push({id:'4'});}],
  ['closed trip',s=>{s.booking.Closure_Status='Closure Completed';}],
  ['same supplier',s=>{s.vendor.id='10';}],
  ['duplicate allocation',s=>{s.payLinks.push(s.payLinks[0]);}],
  ['changed source link',s=>{s.service.Supplier_Settlement={id:'8'};}],
  ['missing amount',s=>{s.invoices[0].Total_Payable_Amount=null;}]
]) test(name+' blocks the correction',()=>{const s=fixture();mutate(s);assert.throws(()=>ns.validateSupplierReplacement(s));});

function workflowFixture(fail){
  const s=fixture(), db={Booking_Services:{'3':s.service},Supplier_Settlements:{'7':s.source},Vendors:{'20':s.vendor},Deals:{'1':s.booking},Notes:{}},writes=[];
  let next=90;
  const ok=id=>({data:[{code:'SUCCESS',details:{id}}]});
  const rows=async(m,f,v)=>{
    if(m==='Booking_Services')return structuredClone(Object.values(db[m]).filter(r=>r[f]?.id===v));
    if(m==='Supplier_Settlements')return Object.values(db[m]).filter(r=>r[f]===v);
    return structuredClone({Supplier_Invoices:s.invoices,Inv_Set_Allocations:s.invoiceLinks,Supplier_Pay_Allocations:s.payLinks,Supplier_Invoice_Lines:s.serviceLines,Prepayment_Requests:s.prepayments}[m].filter(r=>r[f]?.id===v));
  };
  db.Supplier_Payments=s.payments;
  const crm={getRecord:async(m,id)=>structuredClone(db[m]?.[id]),
    insertRecord:async(m,data,opts)=>{assert.deepEqual(opts,{trigger:[]});const id=String(next++);db[m][id]={id,...structuredClone(data)};writes.push({m,id,data:structuredClone(data)});return ok(id);},
    updateRecord:async(m,id,data,opts)=>{assert.deepEqual(opts,{trigger:[]});if(fail===m)throw Error('CRM failure');Object.assign(db[m][id],structuredClone(data));writes.push({m,id,data:structuredClone(data)});return ok(id);}};
  return {s,db,writes,workflow:ns.createSupplierReplacement({crm,rows}),clearFailure:()=>{fail=null;}};
}
test('workflow saves audit note, target, service and old totals in order; history stays unchanged',async()=>{
  const f=workflowFixture(),history=JSON.stringify([f.s.invoices,f.s.payLinks,f.s.payments]);
  const review=await f.workflow.preview('3','20');assert.equal(f.writes.length,0);
  await f.workflow.apply(review,'The supplier returned the full payment.');
  assert.equal(f.writes[0].m,'Notes');assert.equal(f.db.Booking_Services['3'].Supplier.id,'20');
  assert.equal(f.db.Supplier_Settlements['7'].Supplier.id,'10');assert.equal(f.db.Supplier_Settlements['7'].Total_Service_Cost,0);
  assert.equal(JSON.stringify([f.s.invoices,f.s.payLinks,f.s.payments]),history);
  assert.equal(JSON.parse(f.db.Notes['90'].Note_Content).phase,'Completed');
});
test('changed financial records after review prevent all writes',async()=>{
  const f=workflowFixture(),review=await f.workflow.preview('3','20');f.s.payments['42'].Status='Draft';
  await assert.rejects(f.workflow.apply(review,'Full payment returned.'));assert.equal(f.writes.length,0);
});
test('failed service write retains audit and original financial relationships; retry cannot create another target',async()=>{
  const f=workflowFixture('Booking_Services'),review=await f.workflow.preview('3','20');
  await assert.rejects(f.workflow.apply(review,'Full payment returned.'));
  assert.equal(f.db.Booking_Services['3'].Supplier.id,'10');assert.equal(JSON.parse(f.db.Notes['90'].Note_Content).phase,'Target created');
  await assert.rejects(f.workflow.preview('3','20'),/already has a settlement/);
});
for(const phase of ['Booking_Services','Supplier_Settlements'])test('resume after '+phase+' failure reuses target and note',async()=>{
  const f=workflowFixture(phase),review=await f.workflow.preview('3','20');
  await assert.rejects(f.workflow.apply(review,'The supplier returned the full amount.'));
  assert.equal(f.workflow.pending(),'90');f.clearFailure();
  const result=await f.workflow.resume('90');
  assert.equal(result.settlementId,'91');assert.equal(f.workflow.pending(),'');
  assert.equal(f.db.Booking_Services['3'].Supplier.id,'20');assert.equal(f.db.Supplier_Settlements['7'].Admin_Status,'No Services');
  assert.equal(f.writes.filter(w=>w.m==='Supplier_Settlements'&&w.id==='91').length,1);
  assert.equal(JSON.parse(f.db.Notes['90'].Note_Content).phase,'Completed');
});
test('resume refuses changed historical refund records',async()=>{
  const f=workflowFixture('Booking_Services'),review=await f.workflow.preview('3','20');
  await assert.rejects(f.workflow.apply(review,'The supplier returned the full amount.'));f.clearFailure();
  f.s.payments['42'].Payment_Amount=99;
  const count=f.writes.length;await assert.rejects(f.workflow.resume('90'),/Historical financial records changed/);
  assert.equal(f.writes.length,count);
});
