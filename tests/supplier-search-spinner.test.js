const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture() {
  const classes = new Set();
  const spinner = { hidden: true, setAttribute() {} };
  const button = {
    attributes: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); } }
  };
  const window = { document: {
    querySelector: () => null,
    getElementById: id => id === 'supplier-search-spinner' ? spinner : id === 'load-supplier' ? button : null
  } };
  vm.runInNewContext(fs.readFileSync('app/scripts/inline-feedback.js', 'utf8'), { window });
  return { feedback: window.AccountingManagerApp.createInlineFeedback({ currentTab: 'suppliers' }), spinner, button, classes };
}

test('initial supplier preparation does not turn the search button into a spinner', () => {
  const f = fixture();
  f.feedback.show('Loading suppliers...', { isLoading: true }, 'supplier-bootstrap');
  assert.equal(f.spinner.hidden, true);
  assert.equal(f.classes.has('is-searching'), false);
  assert.equal(f.button.attributes['aria-busy'], 'false');
  f.feedback.finish('supplier-bootstrap');
  assert.equal(f.spinner.hidden, true);
});

test('real searches retain their spinner across overlapping bootstrap completion', () => {
  const f = fixture();
  f.feedback.show('Loading suppliers...', { isLoading: true }, 'supplier-bootstrap');
  f.feedback.show('Searching suppliers...', { isLoading: true }, 'supplier-search');
  assert.equal(f.spinner.hidden, false);
  f.feedback.finish('supplier-bootstrap');
  assert.equal(f.spinner.hidden, false);
  assert.equal(f.button.attributes['aria-busy'], 'true');
  f.feedback.finish('supplier-search');
  assert.equal(f.spinner.hidden, true);
  assert.equal(f.classes.has('is-searching'), false);
});
