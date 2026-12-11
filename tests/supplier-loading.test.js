const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

function workspaceFixture() {
  const window = {};
  for (const file of ['config', 'helpers', 'supplier-workspace']) {
    vm.runInNewContext(fs.readFileSync(`app/scripts/${file}.js`, 'utf8'), { window });
  }
  const app = window.AccountingManagerApp;
  const supplier = deferred(), invoices = deferred(), payments = deferred();
  const calls = [], renders = [];
  const state = { supplierIndex: {}, invoiceCreation: {}, supplierId: '', supplierInvoices: [], supplierPayments: [] };
  const module = app.createSupplierWorkspaceModule({
    MODULES: app.MODULES, FIELD_CANDIDATES: app.FIELD_CANDIDATES, helpers: app.helpers,
    state, elements: { supplierSearch: { value: '' } },
    crm: { getRecord() { calls.push('supplier'); return supplier.promise; } },
    renderer: { showError() {}, showNotice() {}, hideSearchResults() {}, setLoading() {} },
    renderAll() { renders.push({ supplier: state.supplier, invoices: state.supplierInvoices.length, payments: state.supplierPayments.length }); },
    debugError() {}, closeCreateInvoicePanel() {},
    resetInvoiceCreateSettlementState() {}, resetInvoiceCreateFormAfterCreate() {},
    applyInvoiceCreateSupplierTaxDefaults() {},
    loadInvoicesForSupplier() { calls.push('invoices'); return invoices.promise; },
    loadPaymentsForSupplier() { calls.push('payments'); return payments.promise; }
  });
  return { module, state, supplier, invoices, payments, calls, renders, window };
}

test('supplier detail loads without requesting either activity history', async () => {
  const f = workspaceFixture();
  const loading = f.module.loadSupplierWorkspace('s1');
  await tick();
  assert.deepEqual(f.calls, ['supplier']);
  f.supplier.resolve({ id: 's1', Vendor_Name: 'Hotel' });
  await loading;
  assert.equal(f.state.supplier.id, 's1');
  assert.equal(f.state.supplierInvoices.length, 0);
  assert.equal(f.state.supplierPayments.length, 0);
  assert.equal(f.state.supplierActivityLoading.invoices, false);
  assert.equal(f.state.supplierActivityLoaded.invoices, false);
  assert.equal(f.state.supplierActivityLoaded.payments, false);
});

test('closing while supplier or histories load cannot restore the closed workspace', async () => {
  for (const closeAfterDetail of [false, true]) {
    const f = workspaceFixture();
    const loading = f.module.loadSupplierWorkspace('s1');
    if (closeAfterDetail) {
      f.supplier.resolve({ id: 's1' });
      await tick();
    }
    f.module.clearSupplierWorkspace();
    f.supplier.resolve({ id: 's1' });
    f.invoices.resolve([{ id: 'late-invoice' }]);
    f.payments.resolve([{ id: 'late-payment' }]);
    await loading;
    assert.equal(f.state.supplier, null);
    assert.equal(f.state.supplierId, '');
    assert.equal(f.state.supplierInvoices.length, 0);
    assert.equal(f.state.supplierPayments.length, 0);
  }
});

test('known identity is available immediately, delayed loading is explicit, and failed loads retain selection for Retry', async () => {
  const f = workspaceFixture();
  let slowCallback;
  f.window.setTimeout = (callback, delay) => { assert.equal(delay, 6000); slowCallback = callback; return 1; };
  f.window.clearTimeout = () => {};
  f.state.supplierIndex.s1 = { id: 's1', Vendor_Name: 'Known hotel', TP_Reference: 'SUP-1' };
  const loading = f.module.loadSupplierWorkspace('s1');
  assert.equal(f.state.supplierLoad.record.Vendor_Name, 'Known hotel');
  assert.equal(f.state.supplierLoad.isLoading, true);
  slowCallback();
  assert.equal(f.state.supplierLoad.slow, true);
  f.supplier.reject(Error('CRM offline'));
  f.invoices.resolve([]); f.payments.resolve([]);
  await loading;
  assert.equal(f.state.supplierId, 's1');
  assert.equal(f.state.supplierLoad.record.TP_Reference, 'SUP-1');
  assert.equal(f.state.supplierLoad.isLoading, false);
  assert.match(f.state.supplierLoad.error, /Could not load/);
});

test('a newer supplier selection wins when earlier reads finish later', async () => {
  const window = {};
  for (const file of ['config', 'helpers', 'supplier-workspace']) {
    vm.runInNewContext(fs.readFileSync(`app/scripts/${file}.js`, 'utf8'), { window });
  }
  const ns = window.AccountingManagerApp, state = ns.createInitialState();
  const pending = { s1: deferred(), s2: deferred() };
  const module = ns.createSupplierWorkspaceModule({ MODULES: ns.MODULES, FIELD_CANDIDATES: ns.FIELD_CANDIDATES,
    state, helpers: ns.helpers, elements: { supplierSearch: { value: '' } },
    crm: { getRecord: (module, id) => pending[id].promise },
    renderer: { hideSearchResults() {}, showError() {}, showNotice() {}, setLoading() {} },
    renderAll() {}, debugError() {}, closeCreateInvoicePanel() {}, resetInvoiceCreateSettlementState() {},
    resetInvoiceCreateFormAfterCreate() {}, applyInvoiceCreateSupplierTaxDefaults() {},
    loadInvoicesForSupplier: async id => [{ id: 'invoice-' + id }], loadPaymentsForSupplier: async id => [{ id: 'payment-' + id }]
  });
  const first = module.loadSupplierWorkspace('s1');
  const second = module.loadSupplierWorkspace('s2');
  pending.s2.resolve({ id: 's2', Vendor_Name: 'Second' }); await second;
  pending.s1.resolve({ id: 's1', Vendor_Name: 'First' }); await first;
  assert.equal(state.supplier.id, 's2');
  assert.equal(state.supplierLoad.record.id, 's2');
  assert.equal(state.supplierInvoices.length, 0);
  assert.equal(state.supplierPayments.length, 0);
});

const main = fs.readFileSync('app/scripts/main.js', 'utf8');
function allocationsFixture(coql, search) {
  const context = {
    MODULES: { payAllocations: 'Supplier_Pay_Allocations' },
    escapeCoqlValue: String, loadRecordsByCoql: coql,
    helpers: { escapeCriteriaValue: String, dedupeById: records => [...new Map(records.map(r => [r.id, r])).values()] },
    crm: { searchRecordPage: search }
  };
  vm.createContext(context);
  vm.runInContext(main.slice(main.indexOf('  async function loadSupplierPaymentAllocations('), main.indexOf('  async function loadPaymentsForSupplier(')), context);
  return context;
}

test('allocation queries are filtered to the selected supplier, including paginated fallback', async () => {
  const f = allocationsFixture(async (module, fields, options) => {
    assert.equal(options.whereClause, "Supplier = 's1'");
    assert.equal(options.requireComplete, true);
    return [{ id: 'a1' }];
  }, () => assert.fail('fallback unnecessary'));
  assert.equal((await f.loadSupplierPaymentAllocations('s1')).length, 1);
  const pages = [];
  f.loadRecordsByCoql = async () => { throw Error('unsupported'); };
  f.crm.searchRecordPage = async (module, criteria, page, perPage) => {
    assert.equal(criteria, '(Supplier:equals:s1)');
    assert.equal(perPage, 200);
    pages.push(page);
    return page === 1 ? Array.from({ length: 200 }, (_, i) => ({ id: String(i) })) : [{ id: 'last' }];
  };
  assert.equal((await f.loadSupplierPaymentAllocations('s1')).length, 201);
  assert.deepEqual(pages, [1, 2]);
});

test('incomplete fallback pagination fails instead of treating a partial list as complete', async () => {
  const f = allocationsFixture(async () => { throw Error('unsupported'); }, async () => Array.from({ length: 200 }, (_, i) => ({ id: String(i) })));
  await assert.rejects(f.loadSupplierPaymentAllocations('s1'), /all allocations/);
});

test('payments preserve mixed booking context without global datasets and share account reads only within one load', async () => {
  const window = {};
  for (const file of ['config', 'helpers', 'payments']) {
    vm.runInNewContext(fs.readFileSync(`app/scripts/${file}.js`, 'utf8'), { window });
  }
  const app = window.AccountingManagerApp;
  let accountReads = 0;
  const queries = [];
  const allocations = [
    { id: 'a1', Supplier: { id: 's1', name: 'Hotel 1' }, Supplier_Payment: { id: 'p1' }, Booking: { id: 'b1', name: 'Madrid' } },
    { id: 'a2', Supplier: { id: 's2', name: 'Hotel 2' }, Supplier_Payment: { id: 'p1' }, Booking: { id: 'b2', name: 'Barcelona' } },
    { id: 'a3', Supplier: { id: 's1' }, Supplier_Payment: { id: 'p2' }, Booking: { id: 'b1', name: 'Madrid' } }
  ];
  const state = { indexes: { untouched: true }, records: { payAllocations: [] } };
  const context = {
    ns: app, helpers: app.helpers, MODULES: app.MODULES, state,
    PAYMENT_FIELDS: ['id'], PAY_ALLOCATION_FIELDS: ['id', 'Booking'],
    escapeCoqlValue: String, buildPaymentRemoteOrderByClause: async () => 'id asc',
    sortRecordsByDateDesc: records => records,
    getUniqueSortedValues: values => [...new Set(values)].sort(),
    buildPaymentContextSummaryText: () => 'Mixed context',
    crm: { async getRecord(module, id) { accountReads++; return { id, Name: 'Bank ' + accountReads }; } },
    async loadRecordsByCoql(module, fields, options) {
      queries.push(options.whereClause);
      if (module === app.MODULES.payments) {
        return [{ id: 'p1', Payment_Account: { id: 'bank' } }, { id: 'p2', Payment_Account: { id: 'bank' } }];
      }
      return options.whereClause.startsWith('Supplier =') ? allocations.filter(a => a.Supplier.id === 's1') : allocations;
    }
  };
  vm.createContext(context);
  vm.runInContext(main.slice(main.indexOf('  async function loadSupplierPaymentAllocations('), main.indexOf('  function rebuildBookingIndexes(')), context);
  vm.runInContext(main.slice(main.indexOf('  function rebuildPaymentContextIndexes('), main.indexOf('  function sortRecordsByDateDesc(')), context);
  vm.runInContext(main.slice(main.indexOf('  function getPaymentContext('), main.indexOf('  function createEmptyPaymentAccountMeta(')), context);
  const payments = await context.loadPaymentsForSupplier('s1');
  assert.equal(accountReads, 1);
  assert.deepEqual(Array.from(context.getPaymentContext(payments[0]).bookingNames), ['Barcelona', 'Madrid']);
  assert.deepEqual(Array.from(context.getPaymentContext(payments[0]).supplierIds), ['s1', 's2']);
  assert.equal(payments[1]._supplierAccountDisplay, 'Bank 1');
  assert.deepEqual(state.indexes, { untouched: true });
  assert.equal(state.records.payAllocations.length, 0);
  assert.ok(queries.every(where => where.includes('s1') || where.includes('p1')));
  const reopened = await context.loadPaymentsForSupplier('s1');
  assert.equal(accountReads, 2);
  assert.equal(reopened[0]._supplierAccountDisplay, 'Bank 2');
  let pageReads=0;
  context.crm.coql=async(query,options)=>{
    pageReads++;assert.equal(options.strict,true);
    assert.match(query,/where Supplier = 's1' order by id desc limit 50, 50$/);
    return Array.from({length:50},(_,i)=>({...allocations[0],id:String(i)}));
  };
  queries.length=0;
  const page=await context.loadPaymentsForSupplier('s1',{offset:50});
  assert.equal(pageReads,1);assert.equal(page.hasMore,true);assert.equal(page.nextOffset,100);
  assert.ok(queries.every(query=>query.includes("'p1'")&&!query.includes("'p2'")));
  queries.length=0;const priorAccounts=accountReads;
  const duplicatePage=await context.loadPaymentsForSupplier('s1',{offset:50,loadedIds:['p1']});
  assert.equal(duplicatePage.records.length,0);assert.equal(duplicatePage.hasMore,true);
  assert.equal(queries.length,0);assert.equal(accountReads,priorAccounts);

});

test('history loading has a spinner and failures are not rendered as zero records', () => {
  const render = fs.readFileSync('app/scripts/render.js', 'utf8');
  function element() {
    return { hidden: false, textContent: '', innerHTML: '', attributes: {},
      setAttribute(key, value) { this.attributes[key] = value; }, classList: { toggle() {} } };
  }
  const elements = {};
  for (const key of ['supplierRelatedTabInvoices', 'supplierRelatedTabPayments', 'supplierInvoicesTableWrap',
    'supplierPaymentsTableWrap', 'supplierActivityCount', 'supplierActivityStats', 'supplierInvoicesEmpty',
    'supplierPaymentsEmpty', 'supplierInvoicesTableBody', 'supplierPaymentsTableBody',
    'supplierExportInvoices', 'supplierExportPayments']) { elements[key] = element(); }
  const state = { supplier: { id: 's1' }, supplierActivityLoading: { invoices: true, payments: true } };
  const context = { state, elements, helpers: {}, renderSupplierActivityStats() {} };
  vm.createContext(context);
  vm.runInContext(render.slice(render.indexOf('    function renderSupplierRelatedActivity('), render.indexOf('    function renderSupplierActivityDetailPopup(')), context);
  context.renderSupplierRelatedActivity([], []);
  assert.match(elements.supplierInvoicesEmpty.innerHTML, /inline-feedback-spinner/);
  assert.equal(elements.supplierInvoicesTableWrap.attributes['aria-busy'], 'true');
  assert.equal(elements.supplierActivityStats.hidden, true);
  state.supplierActivityTab = 'payments';
  state.supplierActivityLoading.payments = false;
  state.supplierActivityErrors = { payments: true };
  context.renderSupplierRelatedActivity([], []);
  assert.match(elements.supplierPaymentsEmpty.innerHTML, /Could not load payments/);
  assert.equal(elements.supplierActivityCount.textContent, 'Unavailable');
  assert.equal(elements.supplierPaymentsTableWrap.attributes['aria-busy'], 'false');
  assert.equal(elements.supplierExportPayments.disabled, true);
});
