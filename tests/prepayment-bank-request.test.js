const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function fixture() {
  const window = {};
  vm.runInNewContext(fs.readFileSync('app/scripts/prepayment-proof.js', 'utf8'), { window });
  vm.runInNewContext(fs.readFileSync('app/scripts/prepayment-bank-request.js', 'utf8'), { window });
  vm.runInNewContext(fs.readFileSync('app/scripts/prepayments.js', 'utf8'), { window, Intl });
  const calls = [];
  const f = { window, calls, output: { success: true, token: 'review', html: '<p>Draft</p>', subject: 'PREPAGOS' }, record: { id: '1', Bank_Payment_Requested: false } };
  f.zoho = { CRM: { FUNCTIONS: { execute: async (name, args) => {
    calls.push({ name, args: JSON.parse(args.arguments) });
    if (f.networkError) throw (f.networkError === true ? Error('timeout') : f.networkError);
    return { details: { output: JSON.stringify(f.output) } };
  } }, API: {
    updateRecord: async data => { calls.push(data); if (!f.ignoreWrite) Object.assign(f.record, data.APIData); return f.updateResult || { data: [{ code: 'SUCCESS' }] }; },
    getRecord: async () => ({ data: [f.record] })
  } } };
  f.service = window.AccountingManagerApp.createPrepaymentBankService(f.zoho);
  return f;
}
test('preparing is read-only and sending uses precisely the reviewed IDs and token', async () => {
  const f = fixture();
  await f.service.prepare(['1', '2']);
  assert.equal(f.calls[0].args.action, 'prepare');
  assert.equal(f.calls[0].args.prepaymentIds, '1|||2');
  f.output = { success: true, sent: true };
  await f.service.send(['1', '2'], ' a@example.com; b@example.com, a@example.com ', 'review', '', '<p>Draft</p>', 'Edited subject');
  assert.equal(f.calls[1].name, 'notif_sendprepaymentbankrequest');
  assert.deepEqual(f.calls[1].args, { action: 'send', prepaymentIds: '1|||2', recipientEmails: 'a@example.com,b@example.com', reviewToken: 'review', ccEmails: '', emailBody: '<p>Draft</p>', emailSubject: 'Edited subject' });
});
test('subject validation rejects blank subjects and header injection before CRM', () => {
  const f = fixture();
  for (const subject of ['', '   ', 'Subject\r\nBcc: a@example.com']) {
    assert.throws(() => f.service.send(['1'], 'a@example.com', 'review', '', '<p>Draft</p>', subject), /subject/);
  }
  assert.equal(f.calls.length, 0);
});

test('invalid selection, recipients and missing review cannot call CRM', async () => {
  const f = fixture();
  await assert.rejects(f.service.prepare([]), /Select/);
  await assert.rejects(f.service.prepare(['1)or(id:equals:2']), /Select/);
  await assert.rejects(f.service.prepare(Array.from({ length: 26 }, (_, i) => String(i))), /Select/);
  assert.throws(() => f.service.send(['1'], 'a@example.com\nBcc: b@example.com', 'review', '', '<p>Draft</p>', 'Edited subject'), /valid/);
  assert.throws(() => f.service.send(['1'], 'a@example.com', ''), /review/);
  assert.equal(f.calls.length, 0);
});
test('marked prepayments can be requested again and a partial flag failure still counts as sent', async () => {
  const f = fixture();
  f.record.Bank_Payment_Requested = true;
  f.output = { success: false, sent: true, failedIds: ['1'], message: 'Email sent; mark manually' };
  const result = await f.service.send(['1'], 'a@example.com', 'review', '', '<p>Draft</p>', 'Edited subject');
  assert.equal(result.sent, true);
  assert.deepEqual(Array.from(result.failedIds), ['1']);
  await f.service.send(['1'], 'a@example.com', 'review', '', '<p>Draft</p>', 'Edited subject');
  assert.equal(f.calls.length, 2);
});
test('unconfirmed sends and stale drafts are errors with no automatic retry or flag writes', async () => {
  const f = fixture();
  f.networkError = true;
  await assert.rejects(f.service.send(['1'], 'a@example.com', 'review', '', '<p>Draft</p>', 'Edited subject'), /Check email delivery/);
  assert.equal(f.calls.length, 1);
  f.networkError = false; f.output = { success: false, sent: false, message: 'Details changed' };
  await assert.rejects(f.service.send(['1'], 'a@example.com', 'review', '', '<p>Draft</p>', 'Edited subject'), /Details changed/);
  assert.equal(f.calls.length, 2);
  f.output = { success: true, sent: false };
  await assert.rejects(f.service.send(['1'], 'a@example.com', 'review', '', '<p>Draft</p>', 'Edited subject'), /did not confirm/);
});
test('manual mark and unmark update only the checkbox, without triggering email or workflows', async () => {
  const f = fixture();
  await f.service.setRequested('1', true);
  await f.service.setRequested('1', false);
  assert.equal(f.record.Bank_Payment_Requested, false);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [
    { Entity: 'Prepayments', APIData: { id: '1', Bank_Payment_Requested: true }, Trigger: [] },
    { Entity: 'Prepayments', APIData: { id: '1', Bank_Payment_Requested: false }, Trigger: [] }
  ]);
});
test('unknown fields, ignored writes and permission failures are never shown as saved', async () => {
  const f = fixture(); f.ignoreWrite = true;
  await assert.rejects(f.service.setRequested('1', true), /did not confirm/);
  f.updateResult = { data: [{ code: 'NO_PERMISSION', message: 'Permission denied' }] };
  await assert.rejects(f.service.setRequested('1', true), /Permission denied/);
});
test('prepare preserves CRM errors and names the configured function', async () => {
  const f = fixture();
  f.networkError = { responseText: JSON.stringify({ code: 'INVALID_DATA', message: 'Function does not exist' }) };
  await assert.rejects(f.service.prepare(['1']), /notif_sendprepaymentbankrequest\. CRM: INVALID_DATA: Function does not exist/);
});
test('both table views put selection left of the eye and editable requested state on the right', () => {
  const f = fixture();
  const model = f.window.AccountingManagerApp.prepaymentsModel;
  for (const showRequest of [true, false]) {
    const html = model.paymentTable([{ payment: { id: '1', Name: 'Deposit', Accounting_Status: 'Prepayment recorded', Bank_Payment_Requested: true }, group: {} }], '2026-09-16', showRequest);
    assert.ok(html.indexOf('data-prepayment-select') < html.indexOf('data-prepayment-register'));
    assert.ok(html.indexOf('data-prepayment-register') < html.indexOf('data-prepayment-bank-requested'));
    assert.match(html, /data-prepayment-bank-requested value="1" checked/);
    const pending = model.paymentTable([{ payment: { id: '2', Accounting_Status: 'Pending invoice' }, group: {} }], '2026-09-16', showRequest);
    assert.match(pending, /data-prepayment-select/);
    assert.match(pending, /data-prepayment-bank-requested/);
  }
});

test('bulk proof sends selected IDs once in every view and clears attempted selections', async () => {
  for (const view of ['open', 'closed', 'all']) {
    const f = uiFixture();
    f.actions.render([{ id: '1' }, { id: '2' }], view);
    assert.equal(f.el('proof-bulk').disabled, true);
    for (const input of f.inputs) { input.checked = true; await f.change(input); }
    assert.equal(f.el('proof-bulk').disabled, false);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    f.zoho.CRM.FUNCTIONS.execute = async (name, args) => {
      f.calls.push({ name, args: JSON.parse(args.arguments) });
      await gate;
      return { details: { output: JSON.stringify({ success: true, sent: true }) } };
    };
    const sending = f.el('proof-bulk').listeners.click();
    assert.equal(f.el('proof-bulk').disabled, true);
    assert.equal(f.el('receipt-bulk').disabled, true);
    await f.el('proof-bulk').listeners.click();
    assert.equal(f.calls.length, 1);
    release(); await sending;
    assert.deepEqual(f.calls, ['1', '2'].map(prepaymentId => ({ name: 'notif_sendprepaymentproof', args: { prepaymentId } })));
    assert.equal(f.el('count').textContent, '0 selected');
    assert.match(f.el('proof-status').textContent, /2 of 2.*sent/);
    assert.equal(f.el('proof-status').hidden, false);
  }
});

test('bulk proof continues after rejection or timeout and never retries attempted sends', async () => {
  for (const timeout of [false, true]) {
    const f = uiFixture(); f.render();
    for (const input of f.inputs) { input.checked = true; await f.change(input); }
    f.zoho.CRM.FUNCTIONS.execute = async (name, args) => {
      const id = JSON.parse(args.arguments).prepaymentId; f.calls.push(id);
      if (id === '1' && timeout) throw Error('Timeout');
      return { details: { output: JSON.stringify(id === '1' ? { success: false, sent: false, message: 'No payment proof attached' } : { success: true, sent: true }) } };
    };
    await f.el('proof-bulk').listeners.click();
    await f.el('proof-bulk').listeners.click();
    assert.deepEqual(f.calls, ['1', '2']);
    assert.match(f.el('proof-status').textContent, /1 of 2.*sent/);
    assert.match(f.el('proof-status').textContent, timeout ? /Timeout/ : /No payment proof attached/);
    assert.equal(f.el('count').textContent, '0 selected');
  }
});

function uiFixture() {
  const f = fixture(), elements = new Map();
  function element() { return { disabled: false, value: '', checked: false, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, matches(selector) { return selector === this.selector; }, closest() { return null; } }; }
  f.el = key => { if (!elements.has(key)) elements.set(key, element()); return elements.get(key); };
  f.inputs = ['1', '2'].map(value => Object.assign(element(), { value, selector: '[data-prepayment-select]' }));
  f.selectAll = Object.assign(element(), { selector: '[data-prepayment-select-all]', closest: () => ({ querySelectorAll: () => f.inputs }) });
  const panel = element();
  panel.querySelector = selector => f.el(selector.match(/bank-([^\]]+)/)[1]);
  panel.querySelectorAll = selector => selector === '[data-prepayment-select]' ? f.inputs : selector === '[data-prepayment-select-all]' ? [f.selectAll] : [];
  f.el('dialog').showModal = () => { f.el('dialog').open = true; };
  f.el('dialog').close = () => { f.el('dialog').open = false; };
  f.el('preparation').showModal = () => { f.el('preparation').open = true; };
  f.el('preparation').close = () => { f.el('preparation').open = false; };
  f.reloads = 0; f.errors = [];
  f.actions = f.window.AccountingManagerApp.createPrepaymentBankActions(panel, f.zoho, async () => { f.reloads++; }, e => f.errors.push(e.message));
  f.change = input => panel.listeners.change({ target: input });
  f.render = () => f.actions.render(['1', '2', '3'].map(id => ({ id, Accounting_Status: 'Prepayment recorded' })));
  return f;
}
test('header checkbox selects visible rows, reflects partial selection and keeps other pages selected', async () => {
  const f = uiFixture(); f.render();
  f.selectAll.checked = true; await f.change(f.selectAll);
  assert.equal(f.el('count').textContent, '2 selected');
  assert.ok(f.inputs.every(input => input.checked));
  assert.equal(f.selectAll.indeterminate, false);
  f.inputs[0].checked = false; await f.change(f.inputs[0]);
  assert.equal(f.selectAll.checked, false);
  assert.equal(f.selectAll.indeterminate, true);
  f.selectAll.checked = true; await f.change(f.selectAll);
  f.inputs = [f.inputs[0]]; f.render();
  f.selectAll.checked = false; await f.change(f.selectAll);
  assert.equal(f.el('count').textContent, '1 selected');
  assert.equal(f.selectAll.checked, false);
  assert.equal(f.selectAll.indeterminate, false);
  f.inputs = []; f.render();
  assert.equal(f.selectAll.disabled, true);
});

test('selection survives pagination and filters, clears explicitly and drops no longer eligible records', async () => {
  const f = uiFixture(); f.render();
  f.inputs.forEach(input => { input.checked = true; f.change(input); });
  assert.equal(f.el('count').textContent, '2 selected');
  const oldInputs = f.inputs;
  f.inputs = []; f.render();
  assert.equal(f.el('count').textContent, '2 selected');
  f.inputs = oldInputs; f.render();
  assert.equal(f.inputs[0].checked, true);
  f.actions.render([{ id: '2', Accounting_Status: 'Prepayment recorded' }]);
  assert.equal(f.inputs[0].checked, false);
  assert.equal(f.el('count').textContent, '1 selected');
  f.inputs.forEach(input => { input.checked = false; f.change(input); });
  assert.equal(f.el('open').disabled, true);
});
test('dialog closes after sending, clears selection and reports flag failures outside the popup', async () => {
  const f = uiFixture(); f.render(); f.inputs.forEach(input => { input.checked = true; f.change(input); });
  await f.el('open').listeners.click();
  assert.equal(f.el('preview').innerHTML, '<p>Draft</p>', 'Edited subject');
  assert.equal(f.el('recipients').value, 'claudia@madeforspainandportugal.com');
  assert.equal(f.el('cc').value, 'luciano@madeforspainandportugal.com, andersson@madeforspainandportugal.com, r.bautista@madeforspainandportugal.com');
  f.el('preview').innerHTML = '<p>Please process these payments tomorrow.</p>';
  f.el('recipients').value = 'a@example.com';
  f.output = { sent: true, success: true, failedIds: ['2'], message: 'Sent; mark 2 manually' };
  await f.el('form').listeners.submit({ preventDefault() {} });
  assert.equal(f.calls[1].args.emailBody, '<p>Please process these payments tomorrow.</p>');
  assert.equal(f.calls[1].args.ccEmails, 'luciano@madeforspainandportugal.com,andersson@madeforspainandportugal.com,r.bautista@madeforspainandportugal.com');
  assert.equal(f.reloads, 1);
  assert.equal(f.el('dialog').open, false);
  assert.deepEqual(f.errors, ['Sent; mark 2 manually']);
  assert.equal(f.el('message').textContent, 'Sent; mark 2 manually');
  assert.equal(f.el('send').disabled, true);
  assert.equal(f.el('count').textContent, '0 selected');
  await f.el('form').listeners.submit({ preventDefault() {} });
  assert.equal(f.calls.length, 2);
});

test('CC validation rejects header injection and empty edited content before calling CRM', () => {
  const f = fixture();
  assert.throws(() => f.service.send(['1'], 'a@example.com', 'review', 'b@example.com\nBcc:c@example.com', '<p>Edited</p>'), /CC emails/);
  assert.throws(() => f.service.send(['1'], 'a@example.com', 'review', '', '<p><br>&nbsp;</p>'), /content/);
  assert.equal(f.calls.length, 0);
});

test('a recipient typo preserves the edited message and allows correction without reopening', async () => {
  const f = uiFixture(); f.render(); f.inputs.forEach(input => { input.checked = true; f.change(input); });
  await f.el('open').listeners.click();
  f.el('cc').value = 'invalid';
  f.el('preview').innerHTML = '<p>My edited message</p>';
  await f.el('form').listeners.submit({ preventDefault() {} });
  assert.equal(f.calls.length, 1);
  assert.equal(f.el('send').disabled, true);
  f.el('cc').value = 'correct@example.com';
  f.el('cc').listeners.input();
  assert.equal(f.el('send').disabled, false);
  assert.equal(f.el('preview').contentEditable, 'true');
  assert.equal(f.el('preview').innerHTML, '<p>My edited message</p>');
  assert.equal(f.el('dialog').open, true);
});

 test('receipt checkbox saves and clears independently of bank request, and verifies CRM writes', async () => {
  const f = fixture(); f.record.Bank_Payment_Requested = true;
  await f.service.setReceiptNeeded('1', true);
  assert.equal(f.record.Bank_Receipt_Needed, true);
  await f.service.setReceiptNeeded('1', false);
  assert.equal(f.record.Bank_Receipt_Needed, false);
  assert.equal(f.record.Bank_Payment_Requested, true);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [
    { Entity: 'Prepayments', APIData: { id: '1', Bank_Receipt_Needed: true }, Trigger: [] },
    { Entity: 'Prepayments', APIData: { id: '1', Bank_Receipt_Needed: false }, Trigger: [] }
  ]);
  f.ignoreWrite = true;
  await assert.rejects(f.service.setReceiptNeeded('1', true), /did not confirm Bank Receipt Needed/);
});
test('receipt is editable in all views and needed receipts offer attaching proof', () => {
  const f = fixture();
  for (const view of ['open', 'closed', 'all']) {
    const html = f.window.AccountingManagerApp.prepaymentsModel.paymentTable([{payment: {id: '1', Bank_Receipt_Needed: true}, group: {}}], '2026-09-16', true, view);
    assert.match(html, /data-prepayment-bank-receipt value="1" checked/);
    assert.ok(html.indexOf('data-prepayment-bank-receipt') > html.indexOf('data-prepayment-bank-requested'));
    assert.match(html, /data-prepayment-proof="1"/);
  }
});
test('receipt changes from the table persist and reload, with rollback on unconfirmed writes', async () => {
  const f = uiFixture();
  const input = {value: '1', checked: true, matches: selector => selector === '[data-prepayment-bank-receipt]'};
  await f.change(input);
  assert.equal(f.record.Bank_Receipt_Needed, true);
  assert.equal(f.reloads, 1);
  f.ignoreWrite = true; input.checked = false;
  await f.change(input);
  assert.equal(input.checked, true);
  assert.equal(f.errors.length, 1);
});

test('Open supports bulk receipts and hides email; other views only send registered selections', async () => {
  for (const view of ['open', 'closed', 'all']) {
    const f = uiFixture();
    f.actions.render([{id:'1', Accounting_Status:'Pending invoice'}, {id:'2', Accounting_Status:'Prepayment recorded'}], view);
    assert.equal(f.el('open').hidden, view === 'open');
    f.inputs[0].checked = true; await f.change(f.inputs[0]);
    assert.equal(f.el('receipt-bulk').disabled, false);
    assert.equal(f.el('open').disabled, true);
    await f.el('open').listeners.click();
    assert.equal(f.calls.length, 0);
    f.inputs[1].checked = true; await f.change(f.inputs[1]);
    await f.el('receipt-bulk').listeners.click();
    assert.equal(f.reloads, 1);
    assert.equal(f.calls.length, 2);
    assert.ok(f.calls.every(call => call.APIData.Bank_Receipt_Needed === true));
    assert.equal(f.el('count').textContent, '0 selected');
  }
});
test('bulk receipt failures remain selected and do not prevent the other updates', async () => {
  const f = uiFixture(); f.render();
  f.inputs.forEach(input => { input.checked = true; f.change(input); });
  f.zoho.CRM.API.updateRecord = async data => {
    f.calls.push(data);
    if (data.APIData.id === '1') return {data:[{code:'NO_PERMISSION', message:'Permission denied'}]};
    Object.assign(f.record, data.APIData); return {data:[{code:'SUCCESS'}]};
  };
  await f.el('receipt-bulk').listeners.click();
  assert.equal(f.calls.length, 2);
  assert.equal(f.el('count').textContent, '1 selected');
  assert.equal(f.inputs[0].checked, true);
  assert.equal(f.inputs[1].checked, false);
  assert.match(f.errors[0], /Permission denied/);
});

test('preparation opens only the small modal, suppresses double clicks and discards closed requests', async () => {
  const f = uiFixture(); f.render(); f.inputs[0].checked = true; await f.change(f.inputs[0]);
  const pending = [];
  f.zoho.CRM.FUNCTIONS.execute = () => new Promise(resolve => pending.push(resolve));
  const first = f.el('open').listeners.click();
  await f.el('open').listeners.click();
  assert.equal(pending.length, 1);
  assert.equal(f.el('preparation').open, true);
  assert.notEqual(f.el('dialog').open, true);
  f.el('preparation-close').listeners.click();
  const second = f.el('open').listeners.click();
  pending[0]({ details: { output: JSON.stringify({ ...f.output, subject: 'Old request' }) } });
  await first;
  assert.notEqual(f.el('dialog').open, true);
  assert.equal(f.el('preparation').open, true);
  pending[1]({ details: { output: JSON.stringify(f.output) } });
  await second;
  assert.equal(f.el('preparation').open, false);
  assert.equal(f.el('dialog').open, true);
  assert.equal(f.el('subject').value, 'PREPAGOS');
});

test('preparation errors remain in small modal and retry performs a fresh request', async () => {
  const f = uiFixture(); f.render(); f.inputs[0].checked = true; await f.change(f.inputs[0]);
  f.networkError = true;
  await f.el('open').listeners.click();
  assert.equal(f.el('preparation').open, true);
  assert.notEqual(f.el('dialog').open, true);
  assert.equal(f.el('preparation-title').textContent, 'Connection failed');
  assert.equal(f.el('retry').hidden, false);
  f.networkError = false;
  await f.el('retry').listeners.click();
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls.every(call => call.args.action === 'prepare'));
  assert.equal(f.el('dialog').open, true);
});

test('blank subject or body cannot open the complete modal or enable sending', async () => {
  for (const patch of [{ subject: '' }, { html: '<p> &nbsp; </p>' }, { token: '' }]) {
    const f = uiFixture(); f.render(); f.inputs[0].checked = true; await f.change(f.inputs[0]);
    Object.assign(f.output, patch);
    await f.el('open').listeners.click();
    assert.notEqual(f.el('dialog').open, true);
    assert.equal(f.el('send').disabled, true);
    assert.equal(f.el('retry').hidden, false);
  }
});

test('legacy bank error resolves the allocation account and distinguishes missing IBAN from supplier lookup', async () => {
  const f = fixture();
  f.output = { success: false, message: 'The supplier payment account needs a valid IBAN and supplier owner for 123.' };
  const account = { id: '789', Name: 'Aena, S.M.E, S.A.', IBAN: null, Owner_Supplier: { id: '456', name: 'Aena Sevilla' }, Status: 'Active' };
  f.zoho.CRM.API.getRecord = async ({ Entity }) => ({ data: [Entity === 'Prepayments' ? { id: '123', Prepayment_Request: { id: '234' }, Vendor_Payment: { id: '345' } } : Entity === 'Prepayment_Requests' ? { id: '234', Supplier: { id: '456' } } : account] });
  f.zoho.CRM.API.searchRecord = async () => ({ data: [{ Payment_Account: { id: '789' } }] });
  await assert.rejects(f.service.prepare(['123']), error => {
    assert.match(error.message, /Aena, S.M.E, S.A.: IBAN is missing/);
    assert.doesNotMatch(error.message, /Owner Supplier/);
    assert.equal(error.record.module, 'Payment_Accounts');
    assert.equal(error.record.id, '789');
    return true;
  });
  account.IBAN = 'present'; account.Owner_Supplier = null;
  await assert.rejects(f.service.prepare(['123']), /Owner Supplier is missing/);
  delete account.IBAN;
  await assert.rejects(f.service.prepare(['123']), error => error.code === 'ACCESS_ERROR');
});

test('send failure preserves recipient edits and content, blocks duplicate and ambiguous sends', async () => {
  const f = uiFixture(); f.render(); f.inputs[0].checked = true; await f.change(f.inputs[0]);
  await f.el('open').listeners.click();
  f.el('preview').innerHTML = '<p>Edited email</p>'; f.el('cc').value = 'edited@example.com';
  let rejectSend, sends = 0;
  f.zoho.CRM.FUNCTIONS.execute = () => { sends++; return new Promise((resolve, reject) => { rejectSend = reject; }); };
  const sending = f.el('form').listeners.submit({ preventDefault() {} });
  await f.el('form').listeners.submit({ preventDefault() {} });
  assert.equal(sends, 1); assert.equal(f.el('send-spinner').hidden, false);
  rejectSend(Error('timeout')); await sending;
  assert.equal(f.el('dialog').open, true);
  assert.equal(f.el('preview').innerHTML, '<p>Edited email</p>');
  assert.equal(f.el('cc').value, 'edited@example.com');
  assert.match(f.el('message').textContent, /Check email delivery/);
  assert.equal(f.el('send').disabled, true);
});
