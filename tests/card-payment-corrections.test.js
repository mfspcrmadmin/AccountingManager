const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const rebuild = fs.readFileSync('crm/rebuildSupplierSettlementTotals.dg','utf8');
function classify(gross, credit, paid, mismatch = false) {
 const ctx = {grossInvoiceAmountFromInvoices:gross, creditNoteAmountFromInvoices:credit, totalInvoiceFromInvoices:gross-credit,totalPaidFromAllocations:paid,hasPaymentMismatch:mismatch,isOverpaid:paid>gross-credit};
 vm.runInNewContext(rebuild.slice(rebuild.indexOf('pendingRefundAmount ='),rebuild.indexOf('// Only use values present')),ctx);
 return ctx;
}
test('103.48 paid and fully credited stays pending refund until receipt',()=>{
 const r=classify(103.48,103.48,103.48);
 assert.equal(r.pendingRefundAmount,103.48);assert.equal(r.isOverpaid,false);
 const received=classify(103.48,103.48,0);assert.equal(received.pendingRefundAmount,0);
});
test('partial credits allow the matching outstanding refund',()=>{
 const r=classify(200,50,200);assert.equal(r.pendingRefundAmount,50);assert.equal(r.isOverpaid,false);
});
test('genuine overpayments and inconsistent paid totals remain blocking',()=>{
 for(const args of [[100,0,120],[100,50,120],[100,100,100,true]]){
  const r=classify(...args);assert.equal(r.isOverpaid,true);assert.equal(r.pendingRefundAmount,0);
 }
});
test('card account creation uses a supplier beneficiary without inventing bank details',()=>{
 const source=fs.readFileSync('crm/ensureSupplierCardPaymentAccount.dg','utf8');
 const expression=source.match(/createMap = (\{[^;]+\});/)[1];
 const ctx={beneficiary:'Monasterio de El Escorial',accountName:'Monasterio de El Escorial | Card',supplierId:'616617000003264060',accountCurrency:'EUR'};
 vm.runInNewContext('created = '+expression,ctx);
 assert.equal(ctx.created.Method_Type,'Card');assert.equal(ctx.created.Owner_Type,'Supplier');
 assert.equal(ctx.created.Owner_Supplier,ctx.supplierId);assert.equal(ctx.created.IBAN,undefined);
 assert.equal(ctx.created.Allowed_For_Supplier_Payments,true);
 assert.doesNotMatch(source,/sourceIban|IBAN format/);
});
test('only a card source chooses card auto creation',()=>{
 for(const name of ['createsupplierpaymentfrominvoices.dg','createsupplierpaymentfrominvoices.agency-sion-20261112.dg']){
 const s=fs.readFileSync('crm/invoice-edit/'+name,'utf8');
 const code=s.slice(s.indexOf('if(ownAccount.get("Method_Type") == "Card")'),s.indexOf('autoPaymentAccountResponses.put',s.indexOf('if(ownAccount.get("Method_Type") == "Card")')));
 for(const method of ['Card','Bank Transfer','Cash']){
 let chosen;const ctx={ownAccount:{get:()=>method},supplierIdForAccount:'s',autoAccountingAccountId:'a',standalone:{ensureSupplierCardPaymentAccount:()=>{chosen='card';},ensureSupplierPaymentAccount:()=>{chosen='bank';}}};
 vm.runInNewContext(code,ctx);assert.equal(chosen,method==='Card'?'card':'bank');
 }
 }
});
