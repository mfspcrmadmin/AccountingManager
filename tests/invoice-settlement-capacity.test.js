const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('app/scripts/main.js', 'utf8');
const start = source.indexOf('  async function validateInvoiceCreateSettlementCapacity(');
const end = source.indexOf('  async function validateInvoiceCreateNumberUniqueness(', start);

function setup(settlement) {
  return vm.runInNewContext(source.slice(start, end) + '\nvalidateInvoiceCreateSettlementCapacity;', {
    crm: { getRecord: async () => settlement },
    MODULES: { settlements: 'Supplier_Settlements' },
    INVOICE_TYPES: { creditNote: 'Credit Note' },
    syncInvoiceCreateSettlementRecord() {},
    roundCurrency: value => Math.round(value * 100) / 100,
    helpers: { formatCurrency: value => value.toFixed(2) }
  });
}

test('refunds can exceed net invoiced totals, including zero and negative balances', async () => {
  for (const net of [298.21, 0, -9.98]) {
    const validate = setup({ id: 'settlement', Total_Invoice: net, Total_Service_Cost: 298.21 });
    const result = await validate('settlement', 308.19, 'Credit Note');
    assert.equal(result.valid, true);
    assert.equal(result.requiresConfirmation, undefined);
  }
});

test('ordinary invoices still require confirmation when exceeding service cost', async () => {
  const validate = setup({ Total_Invoice: 298.21, Total_Service_Cost: 300 });
  const result = await validate('settlement', 308.19, 'Final Invoice');
  assert.equal(result.valid, true);
  assert.equal(result.requiresConfirmation, true);
});

test('refunds still require a selected settlement and current settlement data', async () => {
  const validate = setup(null);
  assert.equal((await validate('', 308.19, 'Credit Note')).valid, false);
  assert.equal((await validate('missing', 308.19, 'Credit Note')).valid, false);
});
