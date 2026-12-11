const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync('app/scripts/helpers.js', 'utf8'), { window });
const reduced = window.AccountingManagerApp.helpers.supplierHasReducedInvoiceVat;
test('Spain requires Accommodation category OR Ground Transportation subcategory', () => {
  assert.equal(reduced({ Destination: 'Spain', Supplier_Category: 'Accommodation' }), true);
  assert.equal(reduced({ Destination: 'Spain', Category: 'Transport', Subcategory: 'Ground Transportation' }), true);
  assert.equal(reduced({ Destination: ' Spain ', Supplier_Category: ' accommodation ' }), true);
  for (const Destination of ['Portugal', '', 'France']) {
    assert.equal(reduced({ Destination, Supplier_Category: 'Accommodation', Subcategory: 'Ground Transportation' }), false);
  }
  assert.equal(reduced({ Destination: 'Spain', Supplier_Category: 'Ground Transportation' }), false);
  assert.equal(reduced({ Destination: 'Spain', Subcategory: 'Accommodation' }), false);
  assert.equal(reduced({ Destination: 'Spain', Supplier_Category: 'Activities' }), false);
  assert.equal(reduced(null), false);
});
