const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function setup(record, allocations = [], links = []) {
  const window = { AccountingManagerApp: { getUndoPrepaymentFields: async () => ({payment:'Vendor_Payment'}), prepaymentAllocations:{module:'Prepayment_Invoice_Allocations'} } };
  vm.runInNewContext(fs.readFileSync('app/scripts/operation-undo-dialog.js','utf8'), {window});
  return window.AccountingManagerApp.createOperationUndoDialog({crm:{getRecord:async()=>record,searchRecordPage:async(module)=>module==='Prepayment_Invoice_Allocations'?links:allocations}}).inspect;
}
test('unpaid card invoice permits invoice only',async()=>{
 const s=await setup({id:'1',Vendor_Invoice:{id:'2'}})('Card_Purchases','1');
 assert.equal(s.invoiceOnly,true); assert.equal(s.both,false);
});
test('linked card payment permits payment and both, not invoice only',async()=>{
 const s=await setup({id:'1',Vendor_Invoice:{id:'2'},Vendor_Payment:{id:'3'}},[{id:'4',Supplier_Payment:{id:'3'}}])('Card_Purchases','1');
 assert.equal(s.invoiceOnly,false); assert.equal(s.both,true); assert.equal(s.payment,'3');
});
test('other payment blocks invoice and both deletion',async()=>{
 const s=await setup({id:'1',Vendor_Invoice:{id:'2'},Vendor_Payment:{id:'3'}},[{id:'4',Supplier_Payment:{id:'5'}}])('Card_Purchases','1');
 assert.equal(s.invoiceOnly,false); assert.equal(s.both,false);
});
test('prepayment gathers every allocated invoice',async()=>{
 const s=await setup({id:'1'},[],[{id:'10',Vendor_Invoice:{id:'2'}},{id:'11',Vendor_Invoice:{id:'3'}}])('Prepayments','1');
 assert.deepEqual(Array.from(s.invoices),['2','3']); assert.equal(s.invoiceOnly,true);
});
test('unreadable relationships fail closed',async()=>{
 await assert.rejects(setup({id:'1',Vendor_Invoice:{id:'2'}},null)('Card_Purchases','1'),/Could not verify/);
});
test('invalid source IDs are rejected',async()=>{
 await assert.rejects(setup({})('Card_Purchases','abc'),/Invalid operation/);
});
