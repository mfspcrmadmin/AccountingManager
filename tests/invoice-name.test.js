const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync('app/scripts/invoice-name.js','utf8'), { window });
const ns = window.AccountingManagerApp;
test('invoice date defaults are blank for Tickets and Final Invoice and today in Madrid for other types', () => {
  const now = new Date('2026-10-22T23:30:00Z');
  for (const type of ['Tickets', 'Final Invoice', '']) {
    assert.equal(ns.defaultInvoiceDate(type, now), '');
  }
  for (const type of ['Proforma', 'Commission', 'Credit Note']) {
    assert.equal(ns.defaultInvoiceDate(type, now), '2026-10-23');
    assert.equal(ns.defaultInvoiceDate(type, new Date('2026-01-31T23:30:00Z')), '2026-02-01');
  }
});
const context = { type: 'Tickets', supplierId: 's1', supplierCode: 'SUP-01', bookingId: 'b1', mfsp: 'MFSP123' };
const api = { async searchRecord() { return { data: [] }; } };
test('invoice types use their required default formats', async () => {
  for (const [type, prefix] of Object.entries({ Tickets: 'TICK', Proforma: 'PROF', 'Final Invoice': 'INV', 'Credit Note': 'CRED', Commission: 'COMM' })) {
    assert.equal(await ns.generateInvoiceName(api, { ...context, type }), type === 'Final Invoice' ? 'INV-MFSP123-' : prefix + '-MFSP123-SUP-01-1');
  }
});
test('sequence uses the largest matching number across all pages', async () => {
  const calls = [];
  const api = { async searchRecord(request) {
    calls.push(request);
    return request.page === 1 ? { data: [{ id: '1', Name: 'TICK-MFSP123-SUP-01-2' }, { id: '2', Name: 'PROF-MFSP123-SUP-01-99' }], info: { more_records: true } } : { data: [{ id: '3', Name: 'TICK-MFSP123-SUP-01-12' }, { id: '4', Name: 'TICK-OTHER-SUP-01-999' }] };
  } };
  assert.equal(await ns.generateInvoiceName(api, context), 'TICK-MFSP123-SUP-01-13');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].Query, '((Supplier:equals:s1)and(Name:starts_with:TICK-MFSP123-SUP-01-))');
  assert.deepEqual(calls.map(call => call.page), [1, 2]);
  assert.ok(calls.every(call => call.per_page === 200 && call.Query === calls[0].Query));
});

test('number suggestion reads only its naming series instead of the supplier invoice history', async () => {
  const unrelated = Array.from({ length: 3000 }, (_, i) => ({ id: 'old-' + i, Name: 'PROF-OTHER-SUP-01-' + i }));
  const records = unrelated.concat([
    { id: '1', Name: 'TICK-MFSP123-SUP-01-2', Booking: null, Status: 'Cancelled' },
    { id: '2', Name: 'TICK-MFSP123-SUP-01-12', Booking: { id: 'historical-other-booking' } },
    { id: '3', Name: 'TICK-MFSP123-SUP-01-999-edited' }
  ]);
  const calls = [];
  const scopedApi = { async searchRecord(request) {
    calls.push(request);
    assert.equal(request.Query, '((Supplier:equals:s1)and(Name:starts_with:TICK-MFSP123-SUP-01-))');
    return { data: records.filter(record => record.Name.startsWith('TICK-MFSP123-SUP-01-')), info: { more_records: false } };
  } };
  assert.equal(await ns.generateInvoiceName(scopedApi, context), 'TICK-MFSP123-SUP-01-13');
  assert.equal(calls.length, 1);
});

test('criteria escape punctuation in the series and retain the original numbering format', async () => {
  const queries = [];
  const scopedApi = { async searchRecord(request) { queries.push(request.Query); return { data: [] }; } };
  assert.equal(await ns.generateInvoiceName(scopedApi, { ...context, supplierCode: 'SUP (A),B\\C' }), 'TICK-MFSP123-SUP (A),B\\C-1');
  assert.equal(queries[0], '((Supplier:equals:s1)and(Name:starts_with:TICK-MFSP123-SUP \\(A\\)\\,B\\\\C-))');
});

test('Final Invoice with a known MFSP does not search for a sequence or read records', async () => {
  const noReads = { searchRecord() { assert.fail('Final Invoice has no numeric sequence'); }, getRecord() { assert.fail('known MFSP needs no read'); } };
  assert.equal(await ns.generateInvoiceName(noReads, { ...context, type: 'Final Invoice' }), 'INV-MFSP123-');
});

test('partial, repeated and failed sequence reads cannot silently suggest a new number', async () => {
  const repeated = { async searchRecord() { return { data: [{ id: '1', Name: 'TICK-MFSP123-SUP-01-3' }], info: { more_records: true } }; } };
  await assert.rejects(ns.generateInvoiceName(repeated, context), /repeated invoice pages/);
  const partial = { async searchRecord() { return { data: [], info: { more_records: true } }; } };
  await assert.rejects(ns.generateInvoiceName(partial, context), /incomplete invoice names/);
  let calls = 0;
  const failed = { async searchRecord(request) { calls++; assert.ok(request.Query.includes('Name:starts_with:')); throw Error('permission denied'); } };
  await assert.rejects(ns.generateInvoiceName(failed, context), /permission denied/);
  assert.equal(calls, 1);
});
test('missing MFSP and supplier code are read from the linked booking and supplier', async () => {
  const seen = [];
  const readApi = { ...api, async getRecord(request) { seen.push(request.Entity); return { data: [request.Entity === 'Deals' ? { MFSP_Reference: 'MFSP42' } : { TP_Reference: 'SUP42' }] }; } };
  assert.equal(await ns.generateInvoiceName(readApi, { ...context, mfsp: '', supplierCode: '' }), 'TICK-MFSP42-SUP42-1');
  assert.deepEqual(seen, ['Deals', 'Vendors']);
});
test('automatic defaults change with the type but preserve a manually edited reference', async () => {
  const input = { value: '' }, controller = ns.createInvoiceNameDefault(input, () => api);
  await controller.update(context);
  assert.equal(input.value, 'TICK-MFSP123-SUP-01-1');
  await controller.update({ ...context, type: 'Proforma' });
  assert.equal(input.value, 'PROF-MFSP123-SUP-01-1');
  input.value = 'MANUAL-42';
  await controller.update({ ...context, type: 'Commission' });
  assert.equal(input.value, 'MANUAL-42');
});
test('late results cannot replace newer types, manual input or a reset form', async () => {
  const pending = [];
  const input = { value: '' }, controller = ns.createInvoiceNameDefault(input, () => ({ searchRecord: () => new Promise(resolve => pending.push(resolve)) }));
  const first = controller.update(context);
  const second = controller.update({ ...context, type: 'Proforma' });
  pending[1]({ data: [] }); await second;
  pending[0]({ data: [] }); await first;
  assert.equal(input.value, 'PROF-MFSP123-SUP-01-1');
  const third = controller.update({ ...context, type: 'Commission' });
  input.value = 'manual'; pending[2]({ data: [] }); await third;
  assert.equal(input.value, 'manual');
  controller.reset(); input.value = '';
  const fourth = controller.update(context);
  controller.reset(); pending[3]({ data: [] }); await fourth;
  assert.equal(input.value, '');
});
test('lookup failures do not suggest a potentially duplicate name', async () => {
  const input = { value: '' }, errors = [];
  const controller = ns.createInvoiceNameDefault(input, () => ({ async searchRecord() { throw new Error('CRM unavailable'); } }), error => errors.push(error.message));
  await controller.update(context);
  assert.equal(input.value, '');
  assert.deepEqual(errors, ['CRM unavailable']);
});
