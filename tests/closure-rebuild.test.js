const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture(options = {}) {
  const nodes = Object.fromEntries(['[data-rebuild-close]', '[data-rebuild-start]', 'fieldset', 'input:checked', '[data-rebuild-progress]', '[data-rebuild-results]'].map(key => [key, { value: options.scope || 'all', addEventListener(type, fn) { this[type] = fn; }, focus() {} }]));
  const dialog = { innerHTML: '', className: '', setAttribute() {}, querySelector: key => nodes[key], addEventListener() {}, showModal() {}, remove() {} };
  const window = { document: { createElement: () => dialog, body: { appendChild() {} } } };
  vm.runInNewContext(fs.readFileSync('app/scripts/bookings.js', 'utf8'), { window });
  const settlement = { id: 's1', Total_Paid: 0, Closure_Review_Status: 'Reviewed' };
  const closure = { isOpen: true, booking: { id: 'b1', Closure_Status: options.status || 'Closure In Review' }, settlements: options.all ? [settlement, {id:'s2',Closure_Review_Status:'Pending review'}] : [settlement] };
  const calls = [], errors = [], notices = [];
  const module = window.AccountingManagerApp.createBookingsModule({
    state: { bookingClosure: closure }, elements: {}, MODULES: { settlements: 'Supplier_Settlements', bookings: 'Deals', invoices: 'Supplier_Invoices' },
    FIELD_CANDIDATES: { settlement: {closureReviewStatus:['Closure_Review_Status']}, booking: { closureStatus: ['Closure_Status'] } },
    helpers: { getLookupId: v => v && v.id, escapeCriteriaValue: String, escapeHtml: String, textValue: v => v || '', normalizeString: v => String(v || '').toLowerCase().replace(/\s/g, ''), getCandidateValue: (r, fields) => r[fields[0]] },
    renderer: { showError: value => errors.push(value), showNotice: value => notices.push(value) }, debugError() {},
    getFunctionOutputObject: r => r,
    crm: {
      executeFunction: async (name, args) => { calls.push({name, args}); if (options.failId === args.settlementIdsString) throw Error('Injected failure'); if (options.network) throw Error('Unknown result'); return options.result || {error:false,processed_count:1,warning_count:0}; },
      searchRecordPage: async module => options.all && module === 'Supplier_Settlements' ? [{id:'s1',Total_Paid:0,Closure_Review_Status:'Reviewed'}, {id:'s2',Total_Paid:0,Closure_Review_Status:'Reviewed'}] : [],
      getRecord: async (module, id) => options.readFailure ? null : module === 'Deals' ? {id, Closure_Status:'Closure In Review', Balance_Amount:0} : {id,Total_Paid:100,Admin_Status:'Paid',Closure_Review_Status:'Pending review'}
    },
    refreshSettlementDataAfterBookingAction: async () => { calls.push('refresh'); }
  });
  const event = { target: { closest: () => ({getAttribute: () => options.id || 's1'}) } };
  return { closure, settlement, calls, errors, notices, dialog, nodes, start: () => nodes['[data-rebuild-start]'].click(), run: () => module.onClosureRebuildClick(event) };
}

test('rebuild targets one settlement, blocks duplicate clicks and reads persisted totals and review state', async () => {
  const f = fixture(); await Promise.all([f.run(), f.run()]);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].name, 'rebuildsuppliersettlementtotals');
  assert.equal(f.calls[0].args.settlementIdsString, 's1');
  assert.equal(f.settlement.Total_Paid, 100);
  assert.equal(f.settlement.Closure_Review_Status, 'Pending review');
  assert.equal(f.notices.length, 1);
  assert.equal(f.closure.isSaving, false);
});
test('completed closures and unknown rows cannot invoke rebuild', async () => {
  for (const options of [{status:'Closure Completed'}, {id:'other'}]) {
    const f = fixture(options); await f.run(); assert.equal(f.calls.length, 0);
  }
});
test('uncertain, malformed, partial and unreadable results require refresh without claiming success', async () => {
  for (const options of [{network:true}, {result:{}}, {result:{error:false,processed_count:0}}, {readFailure:true}]) {
    const f = fixture(options); await f.run();
    assert.equal(f.notices.length, 0); assert.equal(f.closure.loadFailed, true);
    assert.equal(f.closure.isSaving, false); assert.equal(f.settlement.Total_Paid, 0);
    await f.run(); assert.equal(f.calls.length, 1);
  }
});
test('warnings retain refreshed values but do not report clean success', async () => {
  const f = fixture({result:{error:false,processed_count:1,warning_count:1,warnings:['Mismatch']}});
  await f.run(); assert.equal(f.settlement.Total_Paid,100);
  assert.equal(f.notices.length,0); assert.ok(f.errors.some(value => value.includes('Mismatch')));
});


test('bulk popup counts scopes and runs sequentially once, preserving persisted reads over stale snapshot', async () => {
  const f = fixture({all:true,id:'all'});
  await f.run();
  assert.equal(f.calls.length, 0);
  assert.match(f.dialog.innerHTML, /All settlements<\/span><strong class="closure-rebuild-count">2/);
  assert.match(f.dialog.innerHTML, /Not Reviewed<\/span><strong class="closure-rebuild-count">1/);
  await Promise.all([f.start(), f.start()]);
  assert.deepEqual(f.calls.filter(call => call.name).map(call => call.args.settlementIdsString), ['s1','s2']);
  assert.equal(f.closure.settlements.length, 2);
  assert.ok(f.closure.settlements.every(row => row.Total_Paid === 100 && row.Closure_Review_Status === 'Pending review'));
  assert.equal(f.closure.booking.Balance_Amount, 0);
  assert.equal(f.closure.isSaving, false);
  assert.match(f.nodes['[data-rebuild-results]'].innerHTML, /Completed: 2; Failed: 0/);
  assert.match(f.nodes['[data-rebuild-progress]'].innerHTML, /Procesados 2 de 2/);
});

test('pending scope excludes Reviewed and failures continue to the next settlement', async () => {
  const pending = fixture({all:true,id:'all',scope:'pending'});
  await pending.run(); await pending.start();
  assert.deepEqual(pending.calls.filter(call => call.name).map(call => call.args.settlementIdsString), ['s2']);
  const failed = fixture({all:true,id:'all',failId:'s1'});
  await failed.run(); await failed.start();
  assert.deepEqual(failed.calls.filter(call => call.name).map(call => call.args.settlementIdsString), ['s1','s2']);
  assert.match(failed.nodes['[data-rebuild-results]'].innerHTML, /Completed: 1; Failed: 1/);
  assert.match(failed.nodes['[data-rebuild-results]'].innerHTML, /s1.*Injected failure/);
  assert.equal(failed.closure.loadFailed, true);
});

test('Reviewed-only scope hides pending option and empty trips explain there is nothing to process', async () => {
  const f = fixture({id:'all'}); await f.run();
  assert.doesNotMatch(f.dialog.innerHTML, /value="pending"/);
  const empty = fixture({id:'all'}); empty.closure.settlements = []; await empty.run();
  assert.match(empty.dialog.innerHTML, /No settlements to process/);
  assert.doesNotMatch(empty.dialog.innerHTML, /data-rebuild-start/);
});
