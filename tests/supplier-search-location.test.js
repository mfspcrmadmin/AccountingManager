const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
for (const file of ['config', 'helpers', 'country-flags']) {
  vm.runInNewContext(fs.readFileSync(`app/scripts/${file}.js`, 'utf8'), { window });
}
const source = fs.readFileSync('app/scripts/render.js', 'utf8');
const context = { global: window, helpers: window.AccountingManagerApp.helpers, fieldCandidates: window.AccountingManagerApp.FIELD_CANDIDATES };
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('    function renderSupplierLocation('), source.indexOf('    function renderSearchResults(')), context);
const render = record => context.renderSupplierSearchMetadata(record);
const text = html => html.replace(/<[^>]*>/g, '');

test('supplier code, destination flag and subdestination form a single metadata line', () => {
  const html = render({ TP_Reference: 'SERRAS', Destination: 'Spain', Subdestination: 'Barcelona' });
  assert.equal(text(html), 'SERRAS | Spain · Barcelona');
  assert.ok(html.includes(`src="${window.CountryFlagImages.es}"`));
  assert.match(html, /alt="" aria-hidden="true"/);
});

test('all four CRM destinations reuse existing product widget flag assets', () => {
  for (const [destination, code] of Object.entries({ Spain: 'es', Portugal: 'pt', Andorra: 'ad', France: 'fr' })) {
    const html = render({ Destination: destination });
    assert.equal(text(html), destination);
    assert.ok(html.includes(window.CountryFlagImages[code]));
    assert.ok(window.CountryFlagImages[code].startsWith('data:image/svg+xml;base64,'));
  }
});

test('missing fields and unknown countries do not create orphan separators or broken flags', () => {
  for (const [record, expected] of [
    [{ TP_Reference: 'SERRAS' }, 'SERRAS'],
    [{ Destination: 'Spain', Subdestination: 'Barcelona' }, 'Spain · Barcelona'],
    [{ TP_Reference: 'SERRAS', Subdestination: 'Barcelona' }, 'SERRAS | Barcelona'],
    [{ Destination: 'Unknown destination', Subdestination: '-None-' }, 'Unknown destination'],
    [{ Destination: '-None-', Subdestination: '-' }, '']
  ]) {
    const html = render(record);
    assert.equal(text(html), expected);
    if (record.Destination !== 'Spain') assert.ok(!html.includes('<img'));
  }
});

test('supplier location metadata escapes CRM values', () => {
  const html = render({ TP_Reference: '<code>', Destination: '<img onerror=alert(1)>', Subdestination: 'A & B' });
  assert.ok(!html.includes('<code>'));
  assert.ok(!html.includes('<img'));
  assert.match(html, /&lt;code&gt;/);
  assert.match(html, /A &amp; B/);
});
