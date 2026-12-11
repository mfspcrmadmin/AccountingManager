const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function setup() {
  const ctx = vm.createContext({ escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;') });
  ctx.window = ctx;
  for (const file of ['workflow-operation-api', 'workflow-recovery']) vm.runInContext(fs.readFileSync('app/scripts/' + file + '.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), ctx);
  Object.assign(ctx, ctx.AccountingManagerApp);
  return ctx;
}
function mock(responses) {
  const calls = [];
  const crm = { FUNCTIONS: { execute: async (name, config) => {
    calls.push([name, JSON.parse(config.arguments)]);
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { code: 'SUCCESS', details: { output: JSON.stringify(next) } };
  } } };
  return { calls, crm };
}
const pending = { error: true, partial: true, operation_pending: true, checkpoint_confirmed: true, operation_id: '99', booking_id: '123' };
function request(call) { return JSON.parse(JSON.parse(call[1].requestBody).requestBody); }
test('confirmed phases resume the same journal without replaying the start request', async () => {
  const f = mock([pending, pending, { error: false }]);
  await setup().executeWorkflowOperation(f.crm, { action: 'prepare_start', bookingId: '123', is_administrator: true, actor: 'forged', url: 'evil' });
  assert.deepEqual(f.calls.map(call => request(call).action), ['prepare_start', 'resume', 'resume']);
  assert.deepEqual(request(f.calls[0]), { action: 'prepare_start', bookingId: '123' });
  assert.equal(request(f.calls[1]).operationId, '99');
});
test('unknown, lost, malformed, or mismatched results never trigger another request', async () => {
  for (const result of [new Error('network'), { error: true, message: 'Unknown' }, { ...pending, checkpoint_confirmed: false },
    { ...pending, booking_id: '999' }, { ...pending, operation_id: 'bad' }, { ...pending, code: 'DENIED' }, {}, 'invalid json']) {
    const f = mock([result, { error: false }]);
    await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'resume', bookingId: '123', operationId: '99' }));
    assert.equal(f.calls.length, 1);
  }
});
test('outer rejection cannot authorize a nested continuation', async () => {
  let calls = 0;
  const crm = { FUNCTIONS: { execute: async () => { calls++; return { code: 'DENIED', details: { output: JSON.stringify(pending) } }; } } };
  await assert.rejects(setup().executeWorkflowOperation(crm, { action: 'resume', bookingId: '123' }));
  assert.equal(calls, 1);
});
test('journal identity remains fixed and a lost continuation stops immediately', async () => {
  for (const second of [{ ...pending, operation_id: '100' }, new Error('lost')]) {
    const f = mock([pending, second, { error: false }]);
    await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'resume', bookingId: '123', operationId: '99' }));
    assert.equal(f.calls.length, 2);
  }
});
const syncDone = { error:false, success:true, completed:true, booking_id:'123', message:'Synchronization completed.' };
test('direct sync preserves Map versus String contracts and never requests recovery', async () => {
  for (const name of ['syncprojectfromezus', 'sync_runprojectfromezus']) {
    const f = mock([syncDone]);
    const updates = [];
    await setup().executeSyncFunction(f.crm, name, { bookingId:'123', syncType:'services', args:{ execution_mode:'step', options:{ skipDeletes:true } } }, { onProgress:p=>updates.push(p) });
    const args = f.calls[0][1].args;
    assert.equal(typeof args, name === 'sync_runprojectfromezus' ? 'object' : 'string');
    const options = typeof args === 'string' ? JSON.parse(args) : args;
    assert.equal(options.execution_mode, undefined); assert.equal(options.options.skipDeletes, true);
    assert.equal(f.calls.length,1);
    assert.equal(updates[0].completed,null);
    assert.equal(updates.at(-1).phase,'refresh');
  }
});
test('direct sync rejects uncertainty, wrong bookings and partial results without replay', async () => {
  for (const result of [Error('lost response'), pending, {}, {error:false}, {...syncDone,completed:false},
    {...syncDone,booking_id:'456'}, {...syncDone,partial:true}, {...syncDone,operation_pending:true},
    {...syncDone,dry_run:true}, {...syncDone,serviceSyncErrors:['failed']}]) {
    const f=mock([result,syncDone]), updates=[];
    await assert.rejects(setup().executeSyncFunction(f.crm,'syncprojectfromezus',{bookingId:'123'}, {onProgress:p=>updates.push(p)}));
    assert.equal(f.calls.length,1);
    assert.equal(updates.length,1);
    assert.equal(updates[0].completed,null);
  }
});
test('selective sync reports confirmed completion and display failures never replay work',async()=>{
  const f=mock([syncDone]),updates=[];
  await setup().executeSyncFunction(f.crm,'sync_runprojectfromezus',{bookingId:'123',syncType:'services',args:{}},
    {onProgress:p=>{updates.push(p);throw Error('display failed');}});
  assert.deepEqual(Array.from(updates[0].steps,p=>p.id),['services','alternative','audit','refresh']);
  assert.deepEqual(updates.map(p=>p.completed),[null,3]);
  assert.equal(f.calls.length,1);
});

test('retired sync recoveries are hidden while other operation recoveries remain usable', async () => {
  const ctx=setup(), host={innerHTML:'',addEventListener(){}};
  const operations=[
    {operation_id:'98',kind:'sync_full',can_resume:true,can_close:true},
    {operation_id:'99',kind:'project_preparation',can_resume:true,phases:[]}
  ];
  const markup=ctx.workflowRecoveryMarkup({operations});
  assert.doesNotMatch(markup,/data-operation-id="98"/);
  assert.match(markup,/data-operation-id="99"/);
  const api=ctx.createWorkflowRecovery({host,getContext:()=>({bookingId:'123'}),
    execute:async()=>({success:true,operations})});
  await api.load();
  assert.doesNotMatch(host.innerHTML,/data-operation-id="98"/);
  assert.match(host.innerHTML,/data-operation-id="99"/);
  assert.match(host.innerHTML,/data-recovery-action="resume"/);
});

test('late status cannot replace another workspace and errors stay distinct from an empty list', async () => {
  const ctx = setup(); let resolve, state = { bookingId: '123', workspaceId: 1 };
  const host = { innerHTML: '', addEventListener() {} };
  const api = ctx.createWorkflowRecovery({ host, getContext: () => state, execute: () => new Promise(r => resolve = r) });
  const task = api.load(); state = { bookingId: '456', workspaceId: 2 };
  resolve({ error: false, operations: [{ operation_id: '99', kind: 'evil' }] }); await task;
  assert.doesNotMatch(host.innerHTML, /evil/);
  const failed = ctx.createWorkflowRecovery({ host, getContext: () => state, execute: async () => { throw Error('Status unavailable'); } });
  await failed.load(); assert.match(host.innerHTML, /Status unavailable/); assert.doesNotMatch(host.innerHTML, /No pending/);
});
test('resume preflight is serialized, protects edits, and review never resumes automatically', async () => {
  const ctx = setup(); const calls = []; let release;
  const options = { host: { addEventListener() {} }, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async args => { const r = JSON.parse(args.requestBody); calls.push(r.action); return { error: false, operations: [] }; },
    beforeResume: () => new Promise(r => release = r) };
  const api = ctx.createWorkflowRecovery(options);
  const first = api.perform('resume', '99'); await api.perform('resume', '99'); assert.equal(calls.length, 0);
  release(); await first; assert.deepEqual(calls, ['resume', 'status']);
  calls.length = 0; await api.perform('review', '99', { reviewed: true, decision: 'retry' });
  assert.deepEqual(calls, ['review', 'status']);
  const blocked = ctx.createWorkflowRecovery({ ...options, beforeResume: async () => { throw Error('Unsaved edits'); } });
  calls.length = 0; await assert.rejects(blocked.perform('resume', '99'), /Unsaved/); assert.deepEqual(calls, ['status']);
});
test('refresh failure preserves confirmed completion in the message', async () => {
  const api = setup().createWorkflowRecovery({ host: { addEventListener() {} }, getContext: () => ({ bookingId: '123' }),
    execute: async () => ({ error: false, operations: [] }), refresh: async () => { throw Error('offline'); } });
  await assert.rejects(api.perform('resume', '99'), /operation completed.*could not be refreshed/);
});
test('markup escapes server text, orders phases, and respects server review permissions', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'project_preparation', initiator: '<script>',
    can_close: false, can_resume: false, phases: [{ phase: 'desk', state: 'Started', can_review: false }, { phase: 'project', state: 'Completed' }] }] });
  assert.match(html, /&lt;script&gt;/); assert.doesNotMatch(html, /Review result|data-recovery-action="resume"|data-recovery-action="stop"/);
  assert.match(html, /Project sync/);
  assert.ok(html.indexOf('Project sync') < html.indexOf('WorkDrive folder')); assert.ok(html.indexOf('WorkDrive folder') < html.indexOf('Desk ticket'));
  assert.match(html, /Not started/);
});
test('spinner remains visible while closing, checking status, reviewing or resuming', () => {
  const ctx = setup();
  for (const pendingAction of ['stop', 'review', 'resume']) {
    const html = ctx.workflowRecoveryMarkup({ busy: true, pendingAction });
    assert.match(html, /workflow-recovery-spinner/); assert.match(html, /role="status"/);
    assert.match(html, /disabled/);
  }
  const html = ctx.workflowRecoveryMarkup({ loading: true, operations: [{ operation_id: '99', kind: 'project_preparation', phases: [] }] });
  assert.match(html, /Checking status/); assert.match(html, /#99/);
});
test('final confirmation for another journal is rejected', async () => {
  const f = mock([{ success: true, operation_id: '100', stopped: true }]);
  await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'stop', bookingId: '123', operationId: '99' }), /different recovery/);
  assert.equal(f.calls.length, 1);
});
test('close dialog keeps its exact target across reordered status, shows spinner and leaves the other recovery visible', async () => {
  const ctx = setup(), handlers = {}, calls = [], controls = [{ disabled: false }];
  let resolveStop, resolveRefresh, stopComplete = false;
  const submit = { disabled: false, innerHTML: '', textContent: '' }, feedback = {}, cancel = {};
  const form = { elements: { reviewed: { checked: true } }, setAttribute() {}, reportValidity: () => true,
    querySelector: () => submit, querySelectorAll: () => controls };
  const dialog = { innerHTML: '', className: '', setAttribute() {}, addEventListener(name, fn) { handlers['dialog-' + name] = fn; },
    querySelector(selector) {
      if (selector === 'form') return form;
      if (selector === '[data-feedback]') return feedback;
      if (selector === '[data-cancel]') return cancel;
      if (selector === 'select') return null;
      return { focus() {} };
    }, showModal() {}, close() { handlers['dialog-close'](); }, remove() {} };
  ctx.document = { activeElement: null, createElement: () => dialog, body: { appendChild() {} } };
  const host = { innerHTML: '', addEventListener(name, fn) { handlers[name] = fn; }, querySelectorAll: () => [], querySelector: () => null };
  const rows = ['99', '100'].map(operation_id => ({ operation_id, kind: 'project_preparation', can_close: true, phases: [] }));
  const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async args => {
      const request = JSON.parse(args.requestBody); calls.push(request);
      if (request.action === 'stop') return new Promise(resolve => { resolveStop = resolve; });
      if (stopComplete) return new Promise(resolve => { resolveRefresh = resolve; });
      return { success: true, operations: [...rows].reverse() };
    } });
  await api.load();
  handlers.click({ target: { closest: () => ({ disabled: false, dataset: { recoveryAction: 'stop', operationId: '99' } }) } });
  assert.match(dialog.innerHTML, /Recovery #99/); assert.match(dialog.innerHTML, /Booking #123/);
  await api.load();
  const task = form.onsubmit({ preventDefault() {} });
  assert.match(submit.innerHTML, /workflow-recovery-spinner.*Closing recovery/);
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner|workflow-recovery-activity|Checking status/);
  assert.match(host.innerHTML, /data-recovery-action="refresh" disabled/);
  assert.equal(submit.disabled, true); assert.equal(controls[0].disabled, true);
  assert.equal(calls.find(call => call.action === 'stop').operationId, '99');
  stopComplete = true; resolveStop({ success: true, operation_id: '99', stopped: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof resolveRefresh, 'function');
  assert.match(submit.innerHTML, /workflow-recovery-spinner/);
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner|workflow-recovery-activity|Checking status/);
  assert.match(host.innerHTML, /data-recovery-action="refresh" disabled/);
  resolveRefresh({ success: true, operations: [rows[1]] }); await task;
  assert.match(host.innerHTML, /#100/); assert.doesNotMatch(host.innerHTML, /#99/);
  assert.equal(calls.filter(call => call.action === 'stop').length, 1);
});
test('compact recovery highlights the uncertain step, folds the complete plan and separates close', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'project_preparation', can_review: true, can_close: true, needs_review: true,
    phases: [{ phase: 'project', state: 'Completed' }, { phase: 'travelers', state: 'Uncertain', can_review: true }] }] });
  assert.match(html, /Needs review/);
  assert.match(html, /<strong>Travelers<\/strong>/);
  assert.match(html, /aria-label="Review travelers result"/);
  assert.match(html, /Check the result in CRM and Ezus/);
  assert.doesNotMatch(html, /mailboxes|in CRM, Ezus, Desk/);
  assert.match(html, /<details class="workflow-recovery-steps"[^>]*><summary>Steps and details/);
  assert.match(html, /1 of 4 complete/);
  assert.ok(html.indexOf('Review result') < html.indexOf('Steps and details'));
  assert.ok(html.indexOf('workflow-recovery-footer') > html.indexOf('</details>'));
  assert.match(html, /Saved changes stay/);
});
test('notification review directs the check to mailboxes and running work does not suggest retry', () => {
  const ctx = setup();
  const email = ctx.workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'reservation_notice', needs_review: true,
    phases: [{ phase: 'reservation', state: 'Uncertain', can_review: true }] }] });
  assert.match(email, /recipients&#39; mailboxes/);
  const running = ctx.workflowRecoveryMarkup({ operations: [{ operation_id: '100', kind: 'project_preparation', may_be_running: true, needs_review: true,
    phases: [{ phase: 'travelers', state: 'Started', can_review: false }] }] });
  assert.match(running, /Result pending/); assert.match(running, /may still be running/);
  assert.doesNotMatch(running, /data-recovery-action="review"|allowing a retry/);
});
test('resume remains the primary permitted action when remaining steps are safe', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'project_preparation', can_resume: true, can_close: false,
    phases: [{ phase: 'project', state: 'Completed' }] }] });
  assert.match(html, /Ready to continue/); assert.match(html, /Completed steps will be skipped/);
  assert.match(html, /data-recovery-action="resume"/); assert.doesNotMatch(html, /data-recovery-action="stop"/);
});

test('recovery buttons have no ellipses in idle, loading and busy states', () => {
  const ctx = setup();
  const operation = { operation_id: '99', kind: 'project_preparation', needs_review: true, can_review: true, can_close: true,
    phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] };
  for (const state of [{}, { loading: true }, ...['stop', 'review', 'resume'].map(pendingAction => ({ busy: true, pendingAction }))]) {
    const html = ctx.workflowRecoveryMarkup({ operations: [operation], ...state });
    const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map(match => match[1].replace(/<[^>]*>/g, ''));
    assert.ok(buttons.length >= 3);
    for (const label of buttons) assert.doesNotMatch(label, /\.{3}|…/);
  }
  const running = ctx.workflowRecoveryMarkup({ operations: [{ ...operation, may_be_running: true }] });
  assert.doesNotMatch(running, /data-recovery-action="review"/);
});

test('an open popup owns all recovery activity while background controls remain disabled', () => {
  const ctx = setup();
  const operation = { operation_id: '99', kind: 'project_preparation', can_close: true, can_review: true,
    phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] };
  for (const state of [{ busy: true, pendingAction: 'review' }, { busy: true, pendingAction: 'stop' }, { loading: true }]) {
    const behind = ctx.workflowRecoveryMarkup({ operations: [operation], ...state, modalOpen: true });
    assert.doesNotMatch(behind, /workflow-recovery-spinner|workflow-recovery-activity|Saving review|Closing recovery|Checking status/);
    const buttons = [...behind.matchAll(/<button\b([^>]*)>/g)];
    assert.ok(buttons.length >= 2);
    assert.ok(buttons.every(button => /disabled/.test(button[1])));
    const standalone = ctx.workflowRecoveryMarkup({ operations: [operation], ...state });
    assert.match(standalone, /workflow-recovery-spinner/);
  }
});

test('close and review dialogs preserve explicit checks and recover their correct button after failure', async () => {
  for (const stopping of [true, false]) {
    const ctx = setup(), handlers = {}, calls = [];
    const fields = { reviewed: { checked: false, disabled: false }, decision: { value: '', disabled: false } };
    const submit = { disabled: false, innerHTML: '', textContent: '' }, cancel = { disabled: false }, feedback = { setAttribute(name, value) { this[name] = value; } };
    const form = { elements: fields, setAttribute() {}, reportValidity: () => fields.reviewed.checked && (stopping || !!fields.decision.value),
      querySelector: () => submit, querySelectorAll: () => [fields.reviewed, fields.decision, cancel] };
    const dialog = { innerHTML: '', setAttribute() {}, addEventListener(name, fn) { handlers['dialog-' + name] = fn; },
      querySelector(selector) {
        if (selector === 'form') return form;
        if (selector === '[data-feedback]') return feedback;
        if (selector === '[data-cancel]') return cancel;
        if (selector === 'select') return stopping ? null : { focus() {} };
        return { focus() {} };
      }, showModal() {}, close() { handlers['dialog-close'](); }, remove() {} };
    ctx.document = { activeElement: null, createElement: () => dialog, body: { appendChild() {} } };
    const host = { innerHTML: '', addEventListener(name, fn) { handlers[name] = fn; }, querySelectorAll: () => [], querySelector: () => null };
    const operation = { operation_id: '99', kind: 'project_preparation', can_close: true, can_review: true, needs_review: true,
      phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] };
    const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1, bookingReference: '<MFSP>' }),
      execute: async args => {
        const request = JSON.parse(args.requestBody);
        if (request.action === 'status') return { success: true, operations: [operation] };
        calls.push(request); throw Error('CRM unavailable');
      } });
    await api.load();
    handlers.click({ target: { closest: () => ({ disabled: false, dataset: { recoveryAction: stopping ? 'stop' : 'review', operationId: '99', phase: 'project' } }) } });
    assert.match(dialog.innerHTML, /&lt;MFSP&gt;/);
    assert.match(dialog.innerHTML, /<details class="workflow-recovery-dialog-details">/);
    assert.match(dialog.innerHTML, /type="checkbox" required/);
    assert.match(dialog.innerHTML, /Recovery #99/);
    const buttons = [...dialog.innerHTML.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)];
    for (const button of buttons) assert.doesNotMatch(button[1], /\.{3}|…/);
    if (stopping) {
      assert.match(dialog.innerHTML, /does not complete unfinished steps/);
      assert.doesNotMatch(dialog.innerHTML, /A retry will not duplicate/);
      assert.match(dialog.innerHTML, />Keep open<|>Close recovery</);
    } else assert.match(dialog.innerHTML, /Allowing a retry does not start it now/);
    await form.onsubmit({ preventDefault() {} });
    assert.equal(calls.length, 0);
    fields.reviewed.checked = true;
    if (!stopping) {
      await form.onsubmit({ preventDefault() {} });
      assert.equal(calls.length, 0);
      fields.decision.value = 'retry';
    }
    await form.onsubmit({ preventDefault() {} });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, stopping ? 'stop' : 'review');
    assert.equal(calls[0].operationId, '99');
    assert.equal(submit.textContent, stopping ? 'Close recovery' : 'Save review');
    assert.equal(submit.disabled, false);
    assert.equal(cancel.disabled, false);
    assert.equal(feedback.role, 'alert');
    assert.equal(feedback.textContent, 'CRM unavailable');
  }
});


test('recoverable operations continue beyond 24 checkpoints and inspect the final allowed response', async () => {
  const checkpoint = { ...pending, error: false };
  for (const count of [30, 256]) {
    const f = mock([...Array.from({ length: count }, () => checkpoint), { error: false, operation_id: '99' }]);
    const result = await setup().executeWorkflowOperation(f.crm, { action: 'resume', bookingId: '123', operationId: '99' });
    assert.equal(result.error, false);
    assert.equal(f.calls.length, count + 1);
    assert.ok(f.calls.every(call => request(call).action === 'resume'));
  }
});

test('continuation exhaustion preserves the last confirmed operation for recovery', async () => {
  const checkpoint = { ...pending, error: false };
  const f = mock(Array.from({ length: 257 }, () => checkpoint));
  await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'resume', bookingId: '123', operationId: '99' }), error => {
    assert.equal(error.recovery.operation_id, '99');
    assert.equal(error.recovery.checkpoint_confirmed, true);
    return true;
  });
  assert.equal(f.calls.length, 257);
});
