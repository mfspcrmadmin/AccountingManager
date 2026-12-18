(function (global) {
  'use strict';
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  function id(v) { return String(v && v.id || v || ''); }
  ns.createOperationUndoDialog = function (deps) {
    var active = false;
    async function rows(module, field, value) {
      var all = [], seen = new Set();
      for (var page = 1; page <= 100; page++) {
        var batch = await deps.crm.searchRecordPage(module, '(' + field + ':equals:' + value + ')', page, 200);
        if (!Array.isArray(batch)) { throw Error('Could not verify ' + module + '.'); }
        batch.forEach(function (r) { if (!r.id || seen.has(id(r))) { throw Error('Incomplete relationships.'); } seen.add(id(r)); all.push(r); });
        if (batch.length < 200) { return all; }
      }
      throw Error('Too many relationships to verify.');
    }
    async function inspect(module, recordId) {
      if (!['Card_Purchases', 'Prepayments'].includes(module) || !/^\d+$/.test(recordId)) { throw Error('Invalid operation.'); }
      var record = await deps.crm.getRecord(module, recordId);
      if (!record || id(record.id) !== recordId) { throw Error('Operation is unavailable.'); }
      var paymentField = module === 'Prepayments' ? (await ns.getUndoPrepaymentFields(deps.crm)).payment : 'Vendor_Payment';
      var invoices = module === 'Prepayments' ? (await rows(ns.prepaymentAllocations.module, 'Prepayment', recordId)).map(function (r) { return id(r.Vendor_Invoice); }) : [];
      if (id(record.Vendor_Invoice)) { invoices.push(id(record.Vendor_Invoice)); }
      invoices = Array.from(new Set(invoices));
      if (invoices.some(function (v) { return !/^\d+$/.test(v); })) { throw Error('Invalid invoice relationship.'); }
      var payment = id(record[paymentField]), paid = false, foreignPayment = false;
      for (var invoice of invoices) {
        var allocations = await rows('Supplier_Pay_Allocations', 'Supplier_Invoice', invoice);
        paid = paid || allocations.length > 0;
        foreignPayment = foreignPayment || allocations.some(function (a) { return id(a.Supplier_Payment) !== payment; });
      }
      return { record: record, invoices: invoices, payment: payment, invoiceOnly: invoices.length > 0 && !payment && !paid, both: invoices.length > 0 && !!payment && !foreignPayment };
    }
    async function open(module, recordId, trigger, reload) {
      if (active) { return; }
      active = true;
      var dialog = document.createElement('dialog'), busy = false, snapshot, paymentDone = false, started = false, deleted = new Set();
      dialog.className = 'operation-undo-dialog';
      dialog.setAttribute('aria-labelledby', 'operation-undo-title');
      dialog.innerHTML = '<form><header class="operation-undo-heading"><span class="operation-undo-symbol" aria-hidden="true">?</span><div><span class="operation-undo-eyebrow">REGISTRATION</span><h3 id="operation-undo-title"></h3></div></header><p class="operation-undo-intro" id="operation-undo-description">Choose which records to remove. Related links and balances will be updated automatically.</p><fieldset disabled><legend>What would you like to undo?</legend><label class="operation-undo-option"><input type="radio" name="scope" value="invoice"><span><strong>Invoice only</strong><small>Remove invoices that have no payment.</small></span></label><label class="operation-undo-option"><input type="radio" name="scope" value="payment"><span><strong>Payment only</strong><small>Remove the payment and keep the invoices.</small></span></label><label class="operation-undo-option"><input type="radio" name="scope" value="both"><span><strong>Invoice &amp; payment</strong><small>Remove both and reopen the registration.</small></span></label></fieldset><p role="status" aria-live="polite"></p><aside class="operation-undo-warning"><strong>Permanent deletion</strong><span>The source operation is kept. Shared records affect every linked operation.</span></aside><footer class="operation-undo-footer"><button type="button" class="button secondary" data-cancel>Cancel</button><button type="submit" class="button button-danger" disabled>Confirm undo</button></footer></form>';
      dialog.setAttribute('aria-describedby', 'operation-undo-description');
      document.body.appendChild(dialog);
      dialog.querySelector('h3').textContent = module === 'Prepayments' ? 'Undo prepayment' : 'Undo card purchase';
      var status = dialog.querySelector('[role="status"]'), submit = dialog.querySelector('[type="submit"]'), fieldset = dialog.querySelector('fieldset'), cancel = dialog.querySelector('[data-cancel]');
      function finish() { dialog.close(); dialog.remove(); active = false; if (trigger && trigger.isConnected) { trigger.focus(); } }
      cancel.onclick = function () { if (!busy) { finish(); } };
      dialog.addEventListener('cancel', function (e) { e.preventDefault(); if (!busy) { finish(); } });
      dialog.showModal(); dialog.setAttribute('aria-busy', 'true'); status.textContent = 'Checking invoices and payment…'; busy = true;
      try {
        snapshot = await inspect(module, String(recordId));
        fieldset.disabled = false;
        var options = { invoice: snapshot.invoiceOnly, payment: !!snapshot.payment, both: snapshot.both };
        dialog.querySelectorAll('[name="scope"]').forEach(function (input) { input.disabled = !options[input.value]; });
        var first = dialog.querySelector('[name="scope"]:not(:disabled)');
        if (first) { first.checked = true; submit.disabled = false; }
        status.textContent = snapshot.invoices.length + ' invoice(s), ' + (snapshot.payment ? '1 linked payment' : 'no linked payment') + '. ' + (first ? 'Select what to delete.' : 'No eligible records. Invoices with other payments must be reviewed in Payments first.');
      } catch (error) { status.textContent = error.message; }
      finally { busy = false; dialog.setAttribute('aria-busy', 'false'); }
      dialog.querySelector('form').onsubmit = async function (event) {
        event.preventDefault(); if (busy || !snapshot) { return; }
        var scope = dialog.querySelector('[name="scope"]:checked').value;
        busy = true; submit.disabled = true; fieldset.disabled = true; cancel.disabled = true; dialog.setAttribute('aria-busy', 'true');
        try {
          status.textContent = 'Undoing operation…';
          // Re-read relationships before the first mutation. Retain the original IDs on retry.
          if (!started) {
            var live = await inspect(module, String(recordId));
            if (live.payment !== snapshot.payment || JSON.stringify(live.invoices.slice().sort()) !== JSON.stringify(snapshot.invoices.slice().sort()) || (scope === 'invoice' && !live.invoiceOnly) || (scope === 'both' && !live.both)) { throw Error('Relationships changed. Close this dialog and review the operation again.'); }
            started = true;
          }
          if (scope !== 'invoice' && !paymentDone) { await deps.deletePayment(snapshot.payment); paymentDone = true; }
          if (scope !== 'payment') {
            for (var invoice of snapshot.invoices) {
              if (deleted.has(invoice)) { continue; }
              if ((await rows('Supplier_Pay_Allocations', 'Supplier_Invoice', invoice)).length) { throw Error('Invoice still has payments. Review its allocations before continuing.'); }
              await deps.deleteInvoice(invoice); deleted.add(invoice);
            }
          }
          await deps.refresh();
          if (reload) { await reload(); }
          finish();
        } catch (error) { status.textContent = error.message + '\nConfirmed changes are kept. Retry Confirm undo to continue.'; submit.disabled = false; }
        finally { busy = false; cancel.disabled = false; dialog.setAttribute('aria-busy', 'false'); }
      };
    }
    open.inspect = inspect;
    return open;
  };
}(window));
