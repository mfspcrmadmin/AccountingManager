const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  const window = {};
  vm.runInNewContext(fs.readFileSync('app/scripts/supplier-activity.js', 'utf8'), { window });
  const state = { currentTab: 'suppliers', supplierId: 's1', supplier: { id: 's1' }, supplierActivityTab: 'invoices',
    supplierActivityLoaded: {}, supplierActivityRequests: {}, supplierInvoices: [], supplierPayments: [] };
  const reads = [];
  const module = window.AccountingManagerApp.createSupplierActivityModule({
    state, elements: {}, helpers: {}, renderer: {}, renderAll() {}, debugError() {},
    loadPaymentsForSupplier(id) { const result = deferred(); reads.push({ id, ...result }); return result.promise; },
    loadInvoicesForSupplier: async () => [{ id: 'i1' }]
  });
  return { state, reads, module };
}
test('payments load on first selection, coalesce concurrent selections and reuse the result', async () => {
  const f = fixture();
  await f.module.setSupplierActivityTab('invoices');
  assert.equal(f.reads.length, 0);
  const first = f.module.setSupplierActivityTab('payments');
  const duplicate = f.module.setSupplierActivityTab('payments');
  await tick();
  assert.equal(f.reads.length, 1);
  assert.equal(f.state.supplierActivityLoading.payments, true);
  f.reads[0].resolve([{ id: 'p1' }]);
  await Promise.all([first, duplicate]);
  await f.module.setSupplierActivityTab('invoices');
  await f.module.setSupplierActivityTab('payments');
  assert.equal(f.reads.length, 1);
  assert.equal(f.state.supplierPayments[0].id, 'p1');
});
test('an empty payment history is cached and a failed read can be retried', async () => {
  const f = fixture();
  const failed = f.module.setSupplierActivityTab('payments');
  await tick(); f.reads[0].reject(Error('offline')); await failed;
  assert.equal(f.state.supplierActivityErrors.payments, true);
  assert.equal(f.state.supplierActivityLoading.payments, false);
  const retry = f.module.setSupplierActivityTab('payments');
  await tick(); f.reads[1].resolve([]); await retry;
  await f.module.setSupplierActivityTab('payments');
  assert.equal(f.reads.length, 2);
  assert.equal(f.state.supplierActivityErrors.payments, false);
  assert.equal(f.state.supplierActivityLoaded.payments, true);
});
test('invoice refresh does not fetch hidden payments and invalidates their cached history', async () => {
  const f = fixture();
  f.state.supplierActivityLoaded.payments = true;
  await f.module.refreshSupplierRelatedActivity();
  assert.equal(f.reads.length, 0);
  assert.equal(f.state.supplierActivityLoaded.payments, false);
  const selected = f.module.setSupplierActivityTab('payments');
  await tick(); f.reads[0].resolve([{ id: 'fresh' }]); await selected;
  assert.equal(f.state.supplierPayments[0].id, 'fresh');
});
test('refreshing visible payments supersedes an earlier request', async () => {
  const f = fixture();
  const old = f.module.setSupplierActivityTab('payments');
  await tick();
  const fresh = f.module.refreshSupplierPayments();
  await tick(); f.reads[1].resolve([{ id: 'fresh' }]); await fresh;
  f.reads[0].resolve([{ id: 'old' }]); await old;
  assert.equal(f.state.supplierPayments[0].id, 'fresh');
});
test('refresh while the supplier workspace is hidden defers payments until the user returns', async () => {
  const f = fixture();
  f.state.supplierActivityTab = 'payments';
  f.state.currentTab = 'invoices';
  f.state.supplierActivityLoaded.payments = true;
  await f.module.refreshSupplierPayments();
  assert.equal(f.reads.length, 0);
  assert.equal(f.state.supplierActivityLoaded.payments, false);
  f.state.currentTab = 'suppliers';
  const returning = f.module.setSupplierActivityTab(f.state.supplierActivityTab);
  await tick(); f.reads[0].resolve([{ id: 'fresh' }]); await returning;
  assert.equal(f.state.supplierPayments[0].id, 'fresh');
});
test('late payments cannot restore closed, replaced or reopened supplier workspaces', async () => {
  for (const nextId of ['', 's2', 's1']) {
    const f = fixture();
    const old = f.module.setSupplierActivityTab('payments');
    await tick();
    f.state.supplierId = nextId;
    f.state.supplier = nextId ? { id: nextId } : null;
    f.state.supplierActivityRequests = {};
    f.state.supplierActivityLoaded = {};
    f.state.supplierActivityLoading = {};
    f.state.supplierPayments = [];
    f.reads[0].resolve([{ id: 'old' }]); await old;
    assert.equal(f.state.supplierPayments.length, 0);
    assert.equal(f.state.supplierActivityLoaded.payments, undefined);
  }
});
