const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync('app/scripts/supplier-mfsp.js', 'utf8'), { window });
const build = window.AccountingManagerApp.buildSupplierMfspModel;
test('MFSP links use the Bookings Manager deep link and reject missing/invalid booking IDs', () => {
  const url=window.AccountingManagerApp.buildSupplierBookingUrl('616617000123456789');
  const parsed=new URL(url);
  assert.equal(parsed.origin+parsed.pathname,'https://crm.zoho.eu/crm/org20093299576/tab/WebTab3');
  assert.deepEqual(JSON.parse(parsed.searchParams.get('widgetparams')),{bookingId:'616617000123456789',view:'booking'});
  for(const id of ['',null,'b1','MFSP2601234','<script>'])assert.equal(window.AccountingManagerApp.buildSupplierBookingUrl(id),'');
});
const lookup = id => ({ id });
function fixture() {
  return {
    settlements: [
      { id: 's1', Supplier: lookup('vendor'), Booking: lookup('b1'), Currency: 'EUR', Total_Service_Cost: 650 },
      { id: 's2', Supplier: lookup('vendor'), Booking: lookup('b2'), Currency: 'EUR', Total_Service_Cost: 420 }
    ],
    bookings: [{ id: 'b1', MFSP_Reference: 'MFSP-1' }, { id: 'b2', MFSP_Reference: 'MFSP-2' }],
    invoices: [{ id: 'inv', Name: 'Invoice shared', Supplier: lookup('vendor'), Booking: lookup('b1'), Supplier_Settlement: lookup('s1'), Currency: 'EUR', Total_Payable_Amount: 1000, Amount_Paid: 500, Unpaid_Invoiced_Amount: 500, Status: 'Received' }],
    splits: [{ id: 'split1', Vendor_Invoice: lookup('inv'), Vendor_Settlement: lookup('s1'), Allocated_Amount: 600, Status: 'Active' },
      { id: 'split2', Vendor_Invoice: lookup('inv'), Vendor_Settlement: lookup('s2'), Allocated_Amount: 400, Status: 'Active' }],
    lines: [{ id: 'line1', Supplier_Invoice: lookup('inv'), Booking_Service: lookup('service1'), Amount: 555 },
      { id: 'line2', Supplier_Invoice: lookup('inv'), Booking_Service: lookup('service2'), Amount: 333 }],
    services: [{ id: 'service1', Booking: lookup('b1'), Supplier_Settlement: lookup('s1'), Product_Description: 'Hotel' },
      { id: 'service2', Booking: lookup('b2'), Supplier_Settlement: lookup('s2'), Product_Description: 'Tour' }],
    allocations: [{ id: 'a1', Supplier: lookup('vendor'), Supplier_Invoice: lookup('inv'), Supplier_Payment: lookup('pay'), Supplier_Settlement: lookup('s1'), Allocated_Amount: 500 }],
    payments: [{ id: 'pay', Name: 'Shared payment', Status: 'Paid', Payment_Amount: 1500, Currency: 'EUR' }], paymentsLoaded: true
  };
}
test('one shared document, two MFSPs, actual split amounts and actual payment attribution', () => {
  const model = build(fixture(), 'vendor');
  assert.equal(model.documents.length, 1);
  assert.equal(model.documents[0].mfsps.join(','), 'MFSP-1,MFSP-2');
  assert.equal(model.documents[0].amount, 1000);
  const first = model.summaries.find(row => row.mfsp === 'MFSP-1');
  const second = model.summaries.find(row => row.mfsp === 'MFSP-2');
  assert.deepEqual([first.amount, first.paid, first.pending], [600, 500, 100]);
  assert.deepEqual([second.amount, second.paid, second.pending], [400, 0, 400]);
  assert.equal(model.lines[0].amount, 555);
  assert.equal(model.lines[1].mfsp, 'MFSP-2');
  assert.equal(model.payments[0].amount, 1500);
  assert.equal(model.payments[0].applied, 500);
});
test('credit notes and supplier refunds reduce their own MFSP once', () => {
  const data = fixture();
  data.invoices.push({ id: 'credit', Supplier: lookup('vendor'), Supplier_Settlement: lookup('s1'), Currency: 'EUR', Invoice_Type: 'Credit Note', Total_Payable_Amount: -100, Status: 'Received' });
  data.payments.push({ id: 'refund', Status: 'Reconciled', Movement_Type: 'Supplier Refund', Currency: 'EUR', Payment_Amount: 25 });
  data.allocations.push({ id: 'r1', Supplier: lookup('vendor'), Supplier_Settlement: lookup('s1'), Supplier_Payment: lookup('refund'), Supplier_Invoice: lookup('credit'), Allocated_Amount: -25 });
  const group = build(data, 'vendor').summaries.find(row => row.mfsp === 'MFSP-1');
  assert.deepEqual([group.amount, group.paid, group.pending], [500, 475, 25]);
});
test('a refund allocation in a net outbound payment keeps its own sign', () => {
  const data=fixture();
  data.invoices.push({id:'credit',Supplier:lookup('vendor'),Supplier_Settlement:lookup('s1'),Currency:'EUR',Invoice_Type:'Credit Note',Total_Payable_Amount:100,Status:'Received'});
  data.payments[0].Movement_Type='Outbound Payment';data.payments[0].Payment_Amount=450;
  data.allocations.push({id:'credit-allocation',Supplier:lookup('vendor'),Supplier_Settlement:lookup('s1'),Supplier_Invoice:lookup('credit'),Supplier_Payment:lookup('pay'),Movement_Type:'Supplier Refund',Allocated_Amount:50});
  const model=build(data,'vendor');
  assert.equal(model.allocations.find(row=>row.id==='credit-allocation').amount,-50);
  assert.equal(model.payments[0].applied,450);
  assert.equal(model.summaries.find(row=>row.mfsp==='MFSP-1').paid,450);
});
test('cancelled/draft/rejected and incomplete registration invoices do not contribute, pending payments are not paid', () => {
  const data = fixture();
  for (const [i, status] of ['Cancelled', 'Draft', 'Rejected'].entries()) {
    data.invoices.push({ id: 'excluded'+i, Supplier: lookup('vendor'), Supplier_Settlement: lookup('s1'), Currency:'EUR', Total_Payable_Amount: 999, Status: status });
  }
  data.invoices.push({ id: 'registering', Supplier: lookup('vendor'), Supplier_Settlement: lookup('s1'), Currency: 'EUR', Total_Payable_Amount: 999, Registration_Key: 'key', Registration_Status: 'Pending' });
  data.splits.push({ id: 'void', Vendor_Invoice:lookup('inv'), Vendor_Settlement:lookup('s1'), Allocated_Amount: 999, Status:'Void' });
  data.payments[0].Status = 'Pending';
  const group = build(data, 'vendor').summaries.find(row => row.mfsp === 'MFSP-1');
  assert.equal(group.amount, 600); assert.equal(group.paid, 0);
});
test('missing financial amounts remain unavailable, and a split remainder stays unattributed', () => {
  const data = fixture();
  data.splits[1].Allocated_Amount = 300;
  data.settlements[0].Total_Service_Cost = null;
  const model = build(data, 'vendor');
  assert.equal(model.summaries.find(row => row.mfsp === 'MFSP-1').cost, null);
  assert.equal(model.summaries.find(row => row.mfsp === 'Unattributed').amount, 100);
  data.splits[0].Allocated_Amount = null;
  assert.equal(build(data, 'vendor').summaries.find(row => row.mfsp === 'MFSP-1').amount, null);
});
test('payments without MFSP are never assigned using the invoice header or proportions', () => {
  const data = fixture(); delete data.allocations[0].Supplier_Settlement;
  const model = build(data, 'vendor');
  assert.equal(model.allocations[0].mfsp, 'Unattributed');
  assert.equal(model.summaries.find(row => row.mfsp === 'MFSP-1').paid, 0);
  assert.equal(model.summaries.find(row => row.mfsp === 'Unattributed').paid, 500);
});
test('currencies and supplier scopes are separate even inside a shared payment', () => {
  const data = fixture();
  data.settlements.push({ id:'usd', Supplier:lookup('vendor'), Booking:lookup('b1'), Currency:'USD', Total_Service_Cost:50 });
  data.settlements.push({ id:'other', Supplier:lookup('other-vendor'), Booking:lookup('b1'), Currency:'EUR', Total_Service_Cost:9999 });
  data.allocations.push({ id:'other-allocation', Supplier:lookup('other-vendor'), Supplier_Settlement:lookup('other'), Supplier_Payment:lookup('pay'), Allocated_Amount:999 });
  const model = build(data,'vendor');
  assert.equal(model.summaries.filter(row => row.mfsp === 'MFSP-1').length,2);
  assert.equal(model.payments[0].applied,500);
  assert.equal(model.allocations.length,1);
  assert.equal(model.summaries.find(row => row.currency === 'USD').cost,50);
});
test('an invoice linked through a supplier split is discoverable despite a different header supplier', () => {
  const data = fixture(); data.invoices[0].Supplier = lookup('another');
  const model = build(data,'vendor');
  assert.equal(model.documents.length,1);
  assert.equal(model.portions.length,2);
});
test('a missing settlement keeps its amount visible without inventing a booking', () => {
  const data = fixture(); data.splits[1].Vendor_Settlement = lookup('missing');
  const model = build(data,'vendor');
  assert.equal(model.portions.find(row => row.id === 'split2').mfsp,'Unattributed');
  assert.equal(model.portions.find(row => row.id === 'split2').amount,400);
});
test('paid remains unavailable before the payment history was loaded', () => {
  const data=fixture(); data.paymentsLoaded=false;
  assert.equal(build(data,'vendor').summaries[0].paid,null);
});
test('a cost-only MFSP is labelled No allocations rather than Settled', () => {
  const data=fixture();data.invoices=[];data.lines=[];data.splits=[];data.allocations=[];data.payments=[];
  assert.equal(build(data,'vendor').summaries[0].status,'No allocations');
});
test('missing payment status or currency cannot turn uncertain totals into zero or a mixed sum', () => {
  const data=fixture();delete data.payments[0].Status;
  assert.equal(build(data,'vendor').summaries.find(row=>row.mfsp==='MFSP-1').paid,null);
  data.settlements[0].Currency='';data.invoices[0].Currency='';data.payments[0].Currency='';
  const unknown=build(data,'vendor').summaries.find(row=>!row.currency);
  assert.equal(unknown.amount,null);assert.equal(unknown.pending,null);
});
test('an active invoice allocation without invoice keeps healthy MFSPs and documents usable', () => {
  const data=fixture();
  data.splits.push({id:'orphan',Vendor_Invoice:null,Vendor_Settlement:lookup('s2'),Allocated_Amount:99,Status:'Active'});
  const model=build(data,'vendor');
  assert.equal(model.documents.length,1);assert.equal(model.payments.length,1);
  assert.equal(model.issues.length,1);assert.equal(model.issues[0].recordedAmount,99);
  const affected=model.summaries.find(row=>row.mfsp==='MFSP-2');
  assert.equal(affected.amount,null);assert.equal(affected.pending,null);assert.equal(affected.status,'Review required');
  const healthy=model.summaries.find(row=>row.mfsp==='MFSP-1');
  assert.deepEqual([healthy.amount,healthy.paid,healthy.pending],[600,500,100]);
  assert.equal(model.portions.find(row=>row.id==='orphan').invoiceId,'');
});
test('an inaccessible invoice is flagged locally, while void orphan allocations do not affect totals', () => {
  const data=fixture();
  data.splits.push({id:'inaccessible',Vendor_Invoice:lookup('hidden-invoice'),Vendor_Settlement:lookup('s2'),Allocated_Amount:99,Status:'Active'});
  data.splits.push({id:'void-orphan',Vendor_Invoice:null,Vendor_Settlement:lookup('s1'),Allocated_Amount:999,Status:'Void'});
  const model=build(data,'vendor');assert.equal(model.issues.length,1);
  assert.equal(model.summaries.find(row=>row.mfsp==='MFSP-1').amount,600);
  assert.equal(model.summaries.find(row=>row.mfsp==='MFSP-2').amount,null);
});
test('missing payment or invoice references affect only their MFSP instead of blocking other tables', () => {
  const data=fixture();data.payments=[];
  const model=build(data,'vendor');
  assert.equal(model.documents.length,1);assert.equal(model.allocations.length,1);
  assert.equal(model.summaries.find(row=>row.mfsp==='MFSP-1').paid,null);
  assert.equal(model.summaries.find(row=>row.mfsp==='MFSP-2').amount,400);
  assert.equal(model.allocations[0].paymentId,'');
  data.payments=fixture().payments;data.allocations[0].Supplier_Invoice=lookup('unavailable');
  const missingInvoice=build(data,'vendor');
  assert.equal(missingInvoice.summaries.find(row=>row.mfsp==='MFSP-1').amount,null);
  assert.equal(missingInvoice.summaries.find(row=>row.mfsp==='MFSP-1').paid,null);
});
