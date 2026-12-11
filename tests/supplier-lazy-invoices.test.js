const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const window = {};
  vm.runInNewContext(fs.readFileSync('app/scripts/supplier-activity.js', 'utf8'), { window });
  const state = { currentTab: 'suppliers', supplierId: 's1', supplier: { id: 's1' }, supplierActivityTab: 'invoices',
    supplierActivityLoaded: {}, supplierActivityRequested: {}, supplierActivityRequests: {}, supplierInvoices: [], supplierPayments: [] };
  const reads = [];
  const module = window.AccountingManagerApp.createSupplierActivityModule({
    state, elements: {}, helpers: {}, renderer: {}, renderAll() {}, debugError() {},
    crm: { getRecord() { assert.fail('refresh must not fetch unrequested invoice records'); } },
    loadPaymentsForSupplier: async () => [],
    loadInvoicesForSupplier(id, options) { return new Promise((resolve, reject) => reads.push({ id, options, resolve, reject })); }
  });
  return { state, reads, module };
}
test('opening activity, selecting Invoices and refreshing never fetch an unrequested history', async () => {
  const f = fixture();
  await f.module.setSupplierActivityTab('invoices');
  await f.module.refreshSupplierRelatedActivity({ createdInvoiceId: 'new-invoice' });
  assert.equal(f.reads.length, 0);
  assert.equal(f.state.supplierActivityLoaded.invoices, false);
});
test('Load invoices coalesces clicks, shows loading and caches an empty history across tab selections', async () => {
  const f = fixture();
  const first = f.module.loadInvoices(), duplicate = f.module.loadInvoices();
  await tick();
  assert.equal(f.reads.length, 1);
  assert.equal(f.state.supplierActivityLoading.invoices, true);
  f.reads[0].resolve([]); await Promise.all([first, duplicate]);
  await f.module.setSupplierActivityTab('invoices');
  await f.module.loadInvoices();
  assert.equal(f.reads.length, 1);
  assert.equal(f.state.supplierActivityLoaded.invoices, true);
});
test('invoice failures allow an explicit retry and never appear as an empty successful load', async () => {
  const f = fixture(), failed = f.module.loadInvoices();
  await tick(); f.reads[0].reject(Error('offline')); await assert.rejects(failed, /offline/);
  assert.equal(f.state.supplierActivityErrors.invoices, true);
  assert.notEqual(f.state.supplierActivityLoaded.invoices, true);
  const retry = f.module.loadInvoices();
  await tick(); f.reads[1].resolve([{ id: 'i1' }]); await retry;
  assert.equal(f.state.supplierActivityErrors.invoices, false);
  assert.equal(f.state.supplierInvoices[0].id, 'i1');
});
test('refresh defers a previously requested invoice history while it is hidden', async () => {
  const f = fixture(), loading = f.module.loadInvoices();
  await tick(); f.reads[0].resolve([{ id: 'old' }]); await loading;
  await f.module.setSupplierActivityTab('payments');
  await f.module.refreshSupplierRelatedActivity();
  assert.equal(f.reads.length, 1);
  const returning = f.module.setSupplierActivityTab('invoices');
  await tick(); f.reads[1].resolve([{ id: 'fresh' }]); await returning;
  assert.equal(f.state.supplierInvoices[0].id, 'fresh');
});
test('late invoice results cannot enter another workspace or a reopening of the same supplier', async () => {
  for (const id of ['', 's2', 's1']) {
    const f = fixture(), old = f.module.loadInvoices(); await tick();
    f.state.supplierId = id;
    f.state.supplierActivityRequests = {};
    f.state.supplierActivityLoaded = {};
    f.state.supplierActivityRequested = {};
    f.reads[0].resolve([{ id: 'old' }]); await old;
    assert.equal(f.state.supplierInvoices.length, 0);
    assert.equal(f.state.supplierActivityLoaded.invoices, undefined);
  }
});

test('history pages append without duplicates, coalesce clicks and retain rows and cursor after failure', async () => {
  const f=fixture();let pending=f.module.loadInvoices();await tick();
  assert.equal(f.reads[0].options.offset,0);
  f.reads[0].resolve({records:[{id:'i1'}],hasMore:true,nextOffset:50});await pending;
  pending=f.module.loadMore('invoices');const duplicate=f.module.loadMore('invoices');await tick();
  assert.equal(f.reads.length,2);assert.equal(f.reads[1].options.offset,50);
  f.reads[1].reject(Error('offline'));await Promise.allSettled([pending,duplicate]);
  assert.equal(f.state.supplierInvoices.length,1);assert.equal(f.state.supplierActivityLoaded.invoices,true);
  pending=f.module.loadMore('invoices');await tick();assert.equal(f.reads[2].options.offset,50);
  f.reads[2].resolve({records:[{id:'i1'},{id:'i2'}],hasMore:false,nextOffset:52});await pending;
  assert.equal(f.state.supplierInvoices.map(row=>row.id).join(','),'i1,i2');
  await f.module.loadMore('invoices');assert.equal(f.reads.length,3);
  pending=f.module.refreshSupplierInvoices();await tick();assert.equal(f.reads[3].options.offset,0);
  f.reads[3].resolve({records:[],hasMore:false,nextOffset:0});await pending;
  assert.equal(f.state.supplierInvoices.length,0);
});
