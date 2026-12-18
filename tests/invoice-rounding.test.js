const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const window = {};
vm.runInNewContext(fs.readFileSync('app/scripts/invoice-rounding.js', 'utf8'), {window});
const {target, solve} = window.AccountingManagerApp.invoiceRounding;
test('rounding uses full precision before formatting', () => {
  assert.equal(target(22609.991, 'up', 2), 22610);
  assert.equal(target(22609.991, 'down', 1), 22609.9);
  assert.equal(target(22609.991, 'nearest', 0), 22610);
  assert.equal(target(1.005, 'nearest', 2), 1.01);
  assert.equal(target(22610, 'up', 2), 22610);
});
test('solver returns a cent base only when recalculated taxes reach target', () => {
  const calc = base => Math.round(base * 1.21 * 100) / 100;
  const next = solve(18685.94, calc(18685.94), 22610, 1.21, calc);
  assert.notEqual(next, null);
  assert.equal(calc(next), 22610);
  assert.equal(solve(1, 2, 1.01, 2, base => base * 2), null);
  assert.equal(solve(1, 1, 2, 0, base => base), null);
});

test('rounding to tens, hundreds and thousands clears lower digits and cents', () => {
  assert.equal(target(22609.99, 'up', -1), 22610);
  assert.equal(target(22609.99, 'down', -1), 22600);
  assert.equal(target(22609.99, 'nearest', -1), 22610);
  assert.equal(target(22609.99, 'up', -2), 22700);
  assert.equal(target(22609.99, 'down', -2), 22600);
  assert.equal(target(22609.99, 'up', -3), 23000);
  assert.equal(target(22609.99, 'nearest', -3), 23000);
  assert.equal(target(22600, 'up', -2), 22600);
  const calc = base => Math.round(base * 1.21 * 100) / 100;
  const desired = target(22609.99, 'up', -2);
  const base = solve(18685.94, calc(18685.94), desired, 1.21, calc);
  assert.notEqual(base, null);
  assert.equal(calc(base), 22700);
});
