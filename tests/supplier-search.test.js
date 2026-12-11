const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture() {
  const window = {};
  for (const file of ['config', 'helpers', 'supplier-workspace']) {
    vm.runInNewContext(fs.readFileSync(`app/scripts/${file}.js`, 'utf8'), { window });
  }
  return window.AccountingManagerApp;
}

test('supplier matching and ranking include CIF/NIF and preserve existing search fields', () => {
  const { helpers, FIELD_CANDIDATES } = fixture();
  const exact = { id: '1', CIF_NIF: 'B12345678' };
  const partial = { id: '2', CIF_NIF: 'B123456789' };
  assert.equal(helpers.matchesSupplierQuery(exact, ' b12345678 ', FIELD_CANDIDATES), true);
  assert.equal(helpers.matchesSupplierQuery(exact, 'B123', FIELD_CANDIDATES), true);
  assert.equal(helpers.matchesSupplierQuery(exact, 'A999', FIELD_CANDIDATES), false);
  assert.equal(helpers.matchesSupplierQuery({}, 'B123', FIELD_CANDIDATES), false);
  assert.equal(helpers.sortSuppliersByQuery([partial, exact], 'B12345678', FIELD_CANDIDATES)[0].id, '1');
  for (const field of ['Vendor_Name', 'TP_Reference', 'Ezus_Supplier_API']) {
    assert.equal(helpers.matchesSupplierQuery({ [field]: 'Hotel123' }, 'Hotel123', FIELD_CANDIDATES), true);
  }
});

test('CIF/NIF search queries CRM and offers all suppliers sharing the same tax ID', async () => {
  const app = fixture();
  const suppliers = [{ id: '1', CIF_NIF: 'B12345678' }, { id: '2', CIF_NIF: 'B12345678' }];
  const criteria = [];
  let results;
  const workspace = app.createSupplierWorkspaceModule({
    MODULES: app.MODULES,
    FIELD_CANDIDATES: app.FIELD_CANDIDATES,
    helpers: app.helpers,
    state: { supplierIndex: {}, recentSuppliers: [suppliers[0]] },
    elements: { supplierSearch: { value: 'B12345678' } },
    crm: {
      async searchRecordPage(module, criterion, page, perPage) {
        assert.equal(module, 'Vendors');
        assert.equal(page, 1);
        assert.equal(perPage, 200);
        criteria.push(criterion);
        return criterion.includes('(CIF_NIF:') ? suppliers : [];
      },
      async searchWord() { assert.fail('matching criteria must not trigger word search'); }
    },
    renderer: {
      setLoading() {},
      showError(message) { assert.equal(message, ''); },
      showNotice() {},
      hideSearchResults() {},
      renderSearchResults(records) { results = records; }
    }
  });
  await workspace.onLoadSupplierClick();
  assert.equal(criteria.length, 1);
  assert.ok(criteria[0].includes('(CIF_NIF:equals:B12345678)'));
  assert.ok(criteria[0].includes('(CIF_NIF:starts_with:B12345678)'));
  assert.deepEqual(Array.from(results, record => record.id), ['1', '2']);
});

function searchFixture(crm, recentSuppliers = []) {
  const app = fixture();
  const workspace = app.createSupplierWorkspaceModule({
    MODULES: app.MODULES, FIELD_CANDIDATES: app.FIELD_CANDIDATES, helpers: app.helpers,
    state: { supplierIndex: {}, recentSuppliers }, elements: { supplierSearch: { value: '' } }, crm,
    renderer: { hideSearchResults() {}, showError() {}, showNotice() {} }
  });
  return workspace;
}

test('one grouped call searches all four fields, keeps partial matches and ranks exact matches first', async () => {
  const calls = [];
  const workspace = searchFixture({
    async searchRecordPage(module, criteria) {
      calls.push(criteria);
      return [{ id: '1', Vendor_Name: 'Hotel READYC' }, { id: '2', TP_Reference: 'READYC' },
        { id: '3', Ezus_Supplier_API: 'ezus-READYC-reference' }, { id: '4', CIF_NIF: 'READYC' }, { id: '5', Vendor_Name: 'Unrelated' }];
    }, searchWord() { assert.fail('word search is unnecessary'); }
  });
  const records = await workspace.searchSuppliers('READYC');
  assert.equal(calls.length, 1);
  for (const field of ['Vendor_Name', 'TP_Reference', 'Ezus_Supplier_API', 'CIF_NIF']) {
    assert.ok(calls[0].includes('(' + field + ':equals:READYC)'));
    assert.ok(calls[0].includes('(' + field + ':starts_with:READYC)'));
  }
  assert.deepEqual(Array.from(records, record => record.id).sort(), ['1', '2', '3', '4']);
  assert.ok(['2', '4'].includes(records[0].id));
});

test('word search runs only as fallback for an empty or rejected grouped query', async () => {
  for (const rejected of [false, true]) {
    const calls = [];
    const workspace = searchFixture({
      async searchRecordPage() { calls.push('criteria'); if (rejected) throw Error('unsupported'); return []; },
      async searchWord() { calls.push('word'); return [{ id: '1', Vendor_Name: 'Ready Cars' }]; }
    });
    assert.equal((await workspace.searchSuppliers('Cars'))[0].id, '1');
    assert.deepEqual(calls, ['criteria', 'word']);
  }
});

test('criteria failure plus word failure reports an error instead of a false empty or cached-only result', async () => {
  const workspace = searchFixture({
    async searchRecordPage() { throw Error('offline'); }, async searchWord() { throw Error('offline'); }
  }, [{ id: '1', Vendor_Name: 'Hotel' }]);
  await assert.rejects(workspace.searchSuppliers('Hotel'), /Could not search suppliers/);
});

test('identical concurrent searches share the request but subsequent searches refresh CRM', async () => {
  let resolve, calls = 0;
  const workspace = searchFixture({ async searchRecordPage() { calls++; return new Promise(done => { resolve = done; }); } });
  const first = workspace.searchSuppliers('Hotel'), second = workspace.searchSuppliers(' hotel ');
  assert.equal(first, second);
  resolve([{ id: '1', Vendor_Name: 'Hotel' }]); await first;
  const next = workspace.searchSuppliers('Hotel');
  assert.equal(calls, 2);
  resolve([{ id: '2', Vendor_Name: 'Hotel' }]); await next;
});

test('search preserves all matching suppliers beyond the first full page and deduplicates local suggestions', async () => {
  const pages = [];
  const workspace = searchFixture({
    async searchRecordPage(module, criteria, page) {
      pages.push(page);
      return page === 1 ? Array.from({ length: 200 }, (_, id) => ({ id: String(id), Vendor_Name: 'Hotel ' + id })) : [{ id: 'last', Vendor_Name: 'Hotel last' }];
    }, searchWord() { assert.fail('no fallback for matching pages'); }
  }, [{ id: 'last', Vendor_Name: 'Hotel last' }]);
  assert.equal((await workspace.searchSuppliers('Hotel')).length, 201);
  assert.deepEqual(pages, [1, 2]);
});

test('criteria values escape syntax characters and single-character searches stay in one grouped call', async () => {
  let criteria;
  const workspace = searchFixture({
    async searchRecordPage(module, query) { criteria = query; return []; }, async searchWord() { return []; }
  });
  await workspace.searchSuppliers('Hotel (North), C\\D');
  assert.ok(criteria.includes('Hotel \\(North\\)\\, C\\\\D'));
  await workspace.searchSuppliers('A');
  assert.equal((criteria.match(/:equals:/g) || []).length, 4);
  assert.equal(criteria.includes(':starts_with:'), false);
});

test('repeated or oversized result pages fail explicitly instead of presenting a partial search', async () => {
  for (const repeated of [false, true]) {
    let words = 0;
    const workspace = searchFixture({
      async searchRecordPage(module, criteria, page) {
        return Array.from({ length: 200 }, (_, i) => ({ id: String((repeated ? 0 : page * 200) + i), Vendor_Name: 'Hotel' }));
      }, async searchWord() { words++; return []; }
    });
    await assert.rejects(workspace.searchSuppliers('Hotel'), repeated ? /repeated/ : /Too many suppliers/);
    assert.equal(words, 0);
  }
});

test('typing hides previous results without showing suggestions or querying CRM', () => {
  const app = fixture(), listeners = {}, renders = [];
  let hidden = 0;
  const input = {value:'hotel',addEventListener(name,fn){listeners[name]=fn;}};
  app.createSupplierWorkspaceModule({
    MODULES:app.MODULES,FIELD_CANDIDATES:app.FIELD_CANDIDATES,helpers:app.helpers,
    state:{supplierIndex:{},recentSuppliers:[{id:'1',Vendor_Name:'Hotel Norte'},{id:'2',Vendor_Name:'Hotel Sur'},{id:'3',Vendor_Name:'Restaurant'}]},
    elements:{supplierSearch:input},crm:{searchRecord(){throw Error('Typing must not query CRM');}},
    renderer:{hideSearchResults(){hidden++;},showError(){},showNotice(){},renderSearchResults(rows,select){renders.push({rows,select});}}
  });
  listeners.input();
  assert.equal(renders.length,0);
  input.value='';listeners.input();assert.equal(renders.length,0);assert.equal(hidden,2);
  listeners.keydown({key:'Escape'});assert.equal(hidden,3);
});
