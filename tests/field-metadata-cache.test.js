const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function fixture(getFields) {
  const window = {};
  vm.runInNewContext(fs.readFileSync('app/scripts/crm.js', 'utf8'), { window });
  const ns = window.AccountingManagerApp;
  const zoho = { CRM: { META: { getFields } } };
  return { ns, zoho, client: ns.createCrmClient(zoho, {}) };
}
test('clients and SDK workflows share a single pending request and reuse completed metadata per module', async () => {
  const calls = []; let resolve;
  const f = fixture(options => { calls.push(options.Entity); return new Promise(done => { resolve = done; }); });
  const other = f.ns.createCrmClient(f.zoho, {});
  const reads = [f.client.getFields('Vendors'), other.getFields('Vendors'), f.ns.getCachedFields(f.zoho.CRM.META, 'Vendors')];
  await Promise.resolve(); assert.deepEqual(calls, ['Vendors']);
  resolve({ fields: [{ api_name: 'Vendor_Name' }] });
  for (const result of await Promise.all(reads)) assert.equal(result.fields[0].api_name, 'Vendor_Name');
  await f.client.getFields('Vendors'); assert.equal(calls.length, 1);
  const invoiceRead = f.client.getFields('Supplier_Invoices'); await Promise.resolve();
  resolve({ fields: [] }); await invoiceRead;
  await other.getFields('Supplier_Invoices'); assert.deepEqual(calls, ['Vendors', 'Supplier_Invoices']);
});
test('rejected, synchronous and malformed responses are not cached and can be retried', async () => {
  for (const failure of [() => Promise.reject(Error('NO_PERMISSION')), () => { throw Error('offline'); }, () => ({ code: 'NO_PERMISSION', message: 'Denied' })]) {
    let calls = 0;
    const f = fixture(() => { calls++; return calls === 1 ? failure() : { fields: [{ api_name: 'Name' }] }; });
    const results = await Promise.allSettled([f.client.getFields('Vendors'), f.client.getFields('Vendors')]);
    assert.ok(results.every(result => result.status === 'rejected')); assert.equal(calls, 1);
    assert.equal((await f.client.getFields('Vendors')).fields[0].api_name, 'Name'); assert.equal(calls, 2);
  }
});
test('different SDK sessions do not share schemas', async () => {
  const f = fixture(() => ({ fields: [{ api_name: 'First' }] }));
  const second = { getFields: () => ({ fields: [{ api_name: 'Second' }] }) };
  assert.equal((await f.client.getFields('Vendors')).fields[0].api_name, 'First');
  assert.equal((await f.ns.getCachedFields(second, 'Vendors')).fields[0].api_name, 'Second');
});
test('quick invoice recovery reuses client metadata and still verifies record values on every call', async () => {
  let metadataReads = 0, recordReads = 0;
  const f = fixture(() => { metadataReads++; return { fields: [{ api_name: 'Registration_Key', unique: { casesensitive: '1' } }] }; });
  f.zoho.CRM.API = { searchRecord: async () => { recordReads++; return { data: [{ id: '1', Registration_Key: 'key-1', Amount: recordReads === 1 ? 10 : 20 }] }; } };
  vm.runInNewContext(fs.readFileSync('app/scripts/quick-invoice-records.js', 'utf8'), { window: { AccountingManagerApp: f.ns } });
  const reads = await Promise.all([f.client.getFields('Supplier_Invoices'), f.ns.ensureQuickInvoiceRecord(f.zoho, 'Supplier_Invoices', 'key-1', { Amount: 10 })]);
  assert.equal(reads[1], '1'); assert.equal(metadataReads, 1);
  await assert.rejects(f.ns.ensureQuickInvoiceRecord(f.zoho, 'Supplier_Invoices', 'key-1', { Amount: 10 }), /record changed/);
  assert.equal(recordReads, 2); assert.equal(metadataReads, 1);
});
test('derived field indexes recover after failed metadata instead of caching an empty schema', async () => {
  let calls = 0;
  const f = fixture(() => { if (++calls === 1) throw Error('offline'); return { fields: [{ api_name: 'Name' }] }; });
  const source = fs.readFileSync('app/scripts/main.js', 'utf8');
  const context = { crm: f.client, moduleFieldMetadataCache: {}, moduleFieldApiCache: {} };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('  async function getModuleFields('), source.indexOf('  async function resolveFieldApiByCandidates(')), context);
  assert.equal(await context.getModuleFieldApis('Vendors'), null);
  assert.equal((await context.getModuleFieldApis('Vendors')).Name, true);
  await context.getModuleFields('Vendors'); assert.equal(calls, 2);
});
