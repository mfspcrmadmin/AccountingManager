const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
test('card VAT fields synchronize gross and base, review flags, optional taxes and reset', () => {
  const fields = new Map();
  const get = id => {
    if (!fields.has(id)) fields.set(id, {value:'', checked:false, hidden:false, textContent:'', events:{}, addEventListener(name, fn) { this.events[name] = fn; }});
    return fields.get(id);
  };
  const window = {}, document = {getElementById:id=>get(id.replace('card-purchase-', ''))};
  for (const file of ['card-invoice-save.js', 'card-invoice-taxes.js']) vm.runInNewContext(fs.readFileSync('app/scripts/'+file, 'utf8'), {window, document});
  const form = window.AccountingManagerApp.cardInvoiceTaxForm;
  get('amount').value = '121'; get('vat').value = '21'; form.reset();
  assert.equal(get('net').value, '100.00'); assert.equal(get('additional-fields').hidden, true);
  get('vat-reviewed').checked = true; get('net').value = '200'; get('net').events.input();
  assert.equal(get('amount').value, '242.00'); assert.equal(get('vat-reviewed').checked, false);
  get('additional-enabled').checked = true; get('additional-enabled').events.change();
  get('additional-net').value = '50'; get('additional-vat').value = '10'; get('additional-vat').events.input();
  assert.equal(get('additional-gross').value, '55.00'); assert.match(get('tax-summary').innerHTML, /297.00/);
  get('amount').value = '1'; get('vat').value = '21'; get('amount').events.input();
  assert.equal(form.read().net, undefined); assert.match(get('tax-summary').innerHTML, /56.00/);
  form.reset(); assert.equal(get('additional-enabled').checked, false); assert.equal(get('additional-reviewed').checked, false);
  assert.equal(get('additional-net').value, '');
});
