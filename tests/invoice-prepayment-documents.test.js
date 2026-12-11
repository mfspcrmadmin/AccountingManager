const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync('app/scripts/invoices.js', 'utf8'), { window });
const load = window.AccountingManagerApp.loadInvoicePrepaymentDocuments;

test('reads split and legacy prepayments, deduplicating requests and original file IDs', async () => {
  const reads = [];
  const api = {
    async searchRecordPage(module, criteria) {
      assert.match(criteria, /^\(Vendor_Invoice:equals:123\)$/);
      return module === 'Prepayments' ? [{ id: 'p1', Prepayment_Request: { id: 'r1' } }] : [
        { id: 'a1', Prepayment: { id: 'p1' } },
        { id: 'a2', Prepayment: { id: 'p2' } },
        { id: 'a3', Status: 'Void', Prepayment: { id: 'unavailable' } }
      ];
    },
    async getRecord(module, id) {
      reads.push([module, id]);
      if (module === 'Prepayments') return { id, Prepayment_Request: { id: 'r1' } };
      return { id, Proforma_Attached: [{ File_Id__s: 'file1', File_Name__s: 'proforma.pdf' }], Invoice_Attached: [{ File_Id__s: 'file1' }, { File_Id__s: 'file2', File_Name__s: 'invoice.pdf' }] };
    }
  };
  const files = await load(api, '123');
  assert.deepEqual(Array.from(files, f => f.File_Id__s), ['file1', 'file2']);
  assert.equal(reads.filter(([m]) => m === 'Prepayment_Requests').length, 1);
  assert.equal(reads.some(([, id]) => id === 'unavailable'), false);
});

test('ordinary invoices have no fallback files and make no record reads', async () => {
  assert.equal((await load({ searchRecordPage: async () => [], getRecord() { throw Error('Unexpected record read'); } }, '123')).length, 0);
});

test('unreadable prepayment documents propagate an error instead of an empty result', async () => {
  await assert.rejects(load({
    searchRecordPage: async module => module === 'Prepayments' ? [{ id: 'p1', Prepayment_Request: { id: 'r1' } }] : [],
    getRecord: async () => null
  }, '123'), /documents are unavailable/);
});

test('list preview normalizes CRM file field names and uses the storage file ID', () => {
  const source = fs.readFileSync('app/scripts/render-invoices.js', 'utf8');
  const start = source.indexOf('    function normalizeInvoiceFiles(');
  const end = source.indexOf('    function toInvoiceFileBlob(', start);
  const normalize = vm.runInNewContext('(' + source.slice(start, end).trim() + ')');
  const file = normalize([{ id: 'attachment-row', File_Id__s: 'storage-file', File_Name__s: 'proforma.pdf' }])[0];
  assert.equal(file.id, 'storage-file');
  assert.equal(file.name, 'proforma.pdf');
});
