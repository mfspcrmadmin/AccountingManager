(function (global) {
  'use strict';
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  var expenseField = 'Refund_Fees_FX_Differences';
  function amount(value, required) {
    var text = value == null ? '' : String(value).trim();
    if (!text && !required) return null;
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) throw new Error('Enter a non-negative EUR amount with up to two decimals.');
    var result = Number(text.replace(',', '.'));
    if (!Number.isSafeInteger(Math.round(result * 100)) || result > 99999999.99) throw new Error('The EUR amount is too large.');
    return result;
  }
  function snapshot(row) {
    return JSON.stringify(['ID', 'Booking_Id', 'Status', 'Final_Amount_Refunded', expenseField, 'Modified_Time', 'Refund_Review_History'].map(function (key) {
      return row[key] == null ? '' : String(row[key]);
    }));
  }
  ns.refundReview = { amount: amount, snapshot: snapshot, expenseField: expenseField };
  function fieldAvailable(row, key) {
    return (!Array.isArray(row.fields_available) || row.fields_available.includes(key)) && row[key] != null;
  }
  function detailValue(row, key, currency, empty) {
    var raw = row[key];
    if (!fieldAvailable(row, key)) return 'Unavailable in Creator report';
    if (raw === '') return empty || 'Not recorded';
    if (currency && /^[A-Z]{3}$/.test(currency) && Number.isFinite(Number(raw))) return new Intl.NumberFormat('en-US', {style:'currency',currency:currency}).format(Number(raw));
    if (typeof raw === 'object') return raw.display_value || raw.name || raw.ID || raw.id || 'Not recorded';
    return String(raw);
  }
  function reviewPending(row) { return !fieldAvailable(row, expenseField) || row[expenseField] === ''; }
  ns.renderRefundEssentials = function (row, esc) {
    var fields = [['Requested refund','Sent_Refund_Amount_in_EUR','EUR'],['Final refunded to client','Final_Amount_Refunded','EUR','Not confirmed'],['Fees & FX differences',expenseField,'EUR','Not reviewed'],['Recipient','Traveller_Payment.Recipient_Name'],['Method','Refund_Method']];
    var reason = detailValue(row, 'Refund_Reason');
    return '<dl class="refund-essentials">' + fields.map(function (field) {
      var secondary = field[1] === 'Sent_Refund_Amount_in_EUR' && fieldAvailable(row, 'Original_Refund_Amount') && row.Original_Refund_Amount !== '' ? '<small>Original: ' + esc(detailValue(row,'Original_Refund_Amount',row.Original__Refund_Currency)) + '</small>' : '';
      return '<div><dt>' + field[0] + '</dt><dd>' + esc(detailValue(row,field[1],field[2],field[3])) + secondary + '</dd></div>';
    }).join('') + '<div class="refund-reason"><dt>Reason</dt><dd>' + (reason.length > 220 ? esc(reason.slice(0,220)) + '<details><summary>Show more</summary>' + esc(reason.slice(220)) + '</details>' : esc(reason)) + '</dd></div></dl>';
  };
  ns.renderRefundDetails = function (row, escapeHtml) {
    var groups = [
      ['Amounts and currency', [['Original refund amount','Original_Refund_Amount',row.Original__Refund_Currency],['Original refund currency','Original__Refund_Currency'],['Recorded refund difference','Refund_Difference'],['Original amount paid','Total_Paid_Amount',row.Paid_Currency],['Paid currency','Paid_Currency'],['Amount paid (EUR)','Total_Paid_Amount_in_EUR','EUR'],['Recorded exchange rate','Today_Exchange_Rate']]],
      ['Payer and recipient', [['Payer','Traveller_Payment.Payer_Name'],['Payer email','Traveller_Payment.Payer_Email'],['Recipient','Traveller_Payment.Recipient_Name'],['Recipient email','Traveller_Payment.Recipient_Email']]],
      ['Payment references', [['Traveller payment','Traveller_Payment.ID'],['Payment reference','Traveller_Payment.Successful_Payment_Intent_Id'],['Refund request reference','Sucessful_Request_Id'],['Original notification setting','Payment_Action'],['Payment created','Traveller_Payment.Added_Time'],['Payment modified','Traveller_Payment.Modified_Time']]],
      ['Request details', [['Requested by','Requested_by'],['Created by','Added_User'],['Requested at','Added_Time'],['Refund modified','Modified_Time'],['Refund modified by','Modified_User']]]
    ];
    var sections = groups.map(function (group) {
      var unavailable = group[1].filter(function (field) { return !fieldAvailable(row,field[1]); });
      return '<details class="refund-secondary-section"><summary>' + group[0] + '</summary><dl>' + group[1].filter(function (field) { return fieldAvailable(row,field[1]); }).map(function (field) {
        return '<div><dt>' + field[0] + '</dt><dd>' + escapeHtml(detailValue(row,field[1],field[2])) + '</dd></div>';
      }).join('') + '</dl>' + (unavailable.length ? '<p class="refund-unavailable">Unavailable in Creator report: ' + unavailable.map(function (field) { return escapeHtml(field[0]); }).join(', ') + '.</p>' : '') + '</details>';
    });
    var history = row.Refund_Review_History ? String(row.Refund_Review_History).split('\n').filter(Boolean) : [];
    sections.splice(3,0,'<details class="refund-secondary-section refund-review-history"><summary>Review history &middot; ' + (!fieldAvailable(row,'Refund_Review_History') ? 'Unavailable' : history.length ? history.length + (history.length === 1 ? ' review' : ' reviews') : 'No reviews') + '</summary>' +
      (history.length ? history.map(function (line) {
        try {
          var entry = JSON.parse(line);
          return '<article><strong>' + escapeHtml(String(entry.by || 'User unavailable')) + '</strong><small>' + escapeHtml(String(entry.at || 'Date unavailable')) + '</small><p>' + escapeHtml(String(entry.before && entry.before.Status || 'Unknown') + ' \u2192 ' + String(entry.status || 'Unknown')) + '</p><p>' + escapeHtml(String(entry.note || '')) + '</p><p>Final refund: ' + escapeHtml(entry.final_amount_eur == null ? 'Not confirmed' : String(entry.final_amount_eur) + ' EUR') + ' &middot; Fees &amp; FX: ' + escapeHtml(entry.expense_eur == null ? 'Not confirmed' : String(entry.expense_eur) + ' EUR') + '</p></article>';
        } catch (_) { return '<pre>' + escapeHtml(line) + '</pre>'; }
      }).join('') : '<p>' + (!fieldAvailable(row,'Refund_Review_History') ? 'History is unavailable in the Creator report.' : 'No review has been recorded.') + '</p>') + '</details>');
    return '<div class="refund-details-grid">' + sections.join('') + '</div>';
  };
  ns.createBookingRefunds = function (deps) {
    var host = deps.host, booking, data, draft, busy = false, loading = false, error = '', notice = '', generation = 0;
    var renderedClosureStatus;
    var selectedId = '', listScroll = null;
    var esc = deps.helpers.escapeHtml;
    function money(value) { return value == null || value === '' ? 'Not confirmed' : deps.helpers.formatCurrency(Number(value), 'EUR'); }
    function editable() { return booking && booking.Closure_Status !== 'Closure Completed' && data && data.schema_ready === true && data.can_edit === true; }
    function readOnlyReason() {
      if (booking.Closure_Status === 'Closure Completed') return 'Read only. Reopen the trip closure to change this refund.';
      if (!data.schema_ready) return 'Read only. Refund expense and history fields must be available in Creator before a review can be saved.';
      if (loading) return 'Checking refund review permissions...';
      if (data.read_only_reason) return 'Read only. ' + data.read_only_reason;
      var currency = data.booking_currency || booking.Currency;
      if (currency && currency !== 'EUR') return 'Read only. This Booking uses ' + currency + '; refund review currently supports EUR Bookings only.';
      return 'Read only. The server has not enabled refund editing for this session. Refresh refunds to verify access.';
    }
    function render() {
      if (!host) return;
      var active = global.document && global.document.activeElement;
      var focusedName = active && host.contains && host.contains(active) && active.name;
      var selected = data && data.records.find(function (row) { return String(row.ID) === selectedId; });
      host.setAttribute('aria-busy', String(busy || loading));
      host.innerHTML = (!selected ? '<div class="refunds-heading"><h3>Refunds</h3><button type="button" class="button secondary" data-refunds-refresh' + (busy || loading ? ' disabled' : '') + '>Refresh refunds</button></div>' : '') +
        (loading ? '<div class="booking-closure-loading" role="status"><span class="booking-closure-loading-spinner" aria-hidden="true"></span>Loading refunds…</div>' : '') +
        (error ? '<p role="alert" class="booking-closure-error">' + esc(error) + '</p>' : '') +
        (notice ? '<p role="status">' + esc(notice) + '</p>' : '') +
        (data && !selected ? '<div class="refunds-overview"><span>Recorded expenses: <strong>' + esc(data.schema_ready ? money(data.total_expense_eur) : 'Not verified') + '</strong></span><span class="refunds-review-status">' + (data.schema_ready ? Number(data.unreviewed_count || 0) + ' awaiting expense review' : 'Not verified') + '</span></div>' +
          (!data.schema_ready ? '<p role="status">Refund expense fields are unavailable in Creator’s All Refunds report. Administration must include Refund Fees &amp; FX Differences and Refund Review History in its detail view before reviews can be saved.</p>' : '') +
          (booking.Closure_Status === 'Closure Completed' ? '<p>Reopen the trip closure to change refund reviews.</p>' : '') +
          (data.records.length ? '<div class="refunds-table-wrap"><table><caption class="sr-only">Booking refunds in EUR</caption><thead><tr><th>Refund / method</th><th>Requested</th><th>Final refund</th><th>Fees &amp; FX</th><th>Status</th><th>Review</th></tr></thead><tbody>' + data.records.map(function (row) {
            var id = String(row.ID);
            var statusTone = { PENDING: 'pending', SUCCESS: 'success', FAILED: 'failed' }[row.Status] || 'unknown';
            var expensePending = row[expenseField] == null || row[expenseField] === '';
            return '<tr' + (id === selectedId ? ' class="is-selected"' : '') + '><td><button type="button" class="refund-open-link" data-refund-view="' + esc(id) + '"' + (busy || loading ? ' disabled' : '') + '>' + esc(id) + '</button><small>' + esc(row.Refund_Method || '') + '</small></td><td class="refunds-amount">' + esc(money(row.Sent_Refund_Amount_in_EUR)) + '</td><td class="refunds-amount">' + esc(money(row.Final_Amount_Refunded)) + '</td><td class="refunds-amount">' + (expensePending ? '<span class="refunds-unreviewed">Not reviewed</span>' : esc(money(row[expenseField]))) + '</td><td><span class="refunds-status is-' + statusTone + '">' + esc(row.Status || 'Unknown') + '</span></td><td><button class="button secondary" type="button" data-refund-view="' + esc(id) + '" data-refund-review="' + esc(id) + '"' + (busy || loading ? ' disabled' : '') + '>' + (editable() ? 'View / review' : 'View refund') + '</button></td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty-state">No refunds for this booking.</div>') : '') +
        (selected ? '<section class="refund-details" data-refund-details tabindex="-1"><button type="button" class="refund-back refund-open-link" data-refund-cancel' + (busy || loading ? ' disabled' : '') + '>&larr; Back to refunds</button><div class="refund-details-heading"><h3>Refund &middot; ' + esc(money(selected.Sent_Refund_Amount_in_EUR)) + ' &middot; ' + esc(selected.Refund_Method || 'Method not recorded') + '</h3><div class="refund-state-badges"><span class="refunds-status is-' + ({PENDING:'pending',SUCCESS:'success',FAILED:'failed'}[selected.Status] || 'unknown') + '">Refund ' + esc(selected.Status || 'unknown') + '</span><span class="refunds-status ' + (reviewPending(selected) ? 'is-pending' : 'is-success') + '">' + (reviewPending(selected) ? 'Review pending' : 'Expense reviewed') + '</span></div></div><div class="refund-reference"><span>Reference: ' + esc(selected.ID) + '</span><button type="button" class="refund-open-link" data-refund-copy="' + esc(selected.ID) + '">Copy</button><a target="_blank" rel="noopener" href="https://creatorapp.zoho.eu/madeforspainandportugal/administration-manager/record-summary/All_Refunds/' + encodeURIComponent(selected.ID) + '">Open in Creator</a></div><div class="refund-detail-workspace">' + ns.renderRefundEssentials(selected,esc) +
        '<section class="refund-review-block" aria-label="Refund review"><h4>Refund review <span>' + (reviewPending(selected) ? 'Pending' : 'Expense reviewed') + '</span></h4>' +
        (!editable() ? '<p class="refund-readonly" role="status">' + esc(readOnlyReason()) + '</p><button type="button" class="button secondary" data-refunds-refresh' + (loading ? ' disabled' : '') + '>Refresh refunds</button>' : '') +
        (draft ? '<form class="refund-review-form"><p>Confirm the result against the provider. Saving updates this record; it does not send money or a customer notification.</p><fieldset' + (busy || loading || !editable() ? ' disabled' : '') + '><label>Status<select name="status" data-refund-status="' + esc(draft.status) + '">' + ['PENDING', 'SUCCESS', 'FAILED'].map(function (s) { return '<option data-refund-status="' + s + '"' + (draft.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label><label>Final amount refunded to client (EUR)<input name="finalAmount" inputmode="decimal" value="' + esc(draft.finalAmount) + '"></label><label>Refund fees &amp; FX differences (EUR)<input name="expense" inputmode="decimal" required value="' + esc(draft.expense) + '"><small>Enter the combined cost. Enter 0 to confirm no expense.</small></label><label class="refund-note">Review note<textarea name="note" maxlength="1000" required>' + esc(draft.note) + '</textarea></label><label class="refund-confirm"><input name="confirmed" type="checkbox" required' + (draft.confirmed ? ' checked' : '') + '> I checked the provider’s refund status and amounts.</label><div class="refund-form-actions"><button class="button primary" type="submit">' + (busy ? '<span class="refund-save-spinner" aria-hidden="true"></span> Saving review…' : 'Save review') + '</button> <button class="button secondary" type="button" data-refund-reset>Reset changes</button></div></fieldset></form>' : '') +
        (editable() && !draft ? '<button type="button" class="button secondary" data-refund-review="' + esc(selected.ID) + '">Review again</button>' : '') + '</section></div>' + ns.renderRefundDetails(selected,esc) + '</section>' : '');
      if (focusedName && draft && !busy && !loading) {
        var restored = host.querySelector('[name="' + focusedName.replace(/[^A-Za-z]/g, '') + '"]');
        if (restored) restored.focus({ preventScroll: true });
      }
    }
    function capture() {
      var form = host.querySelector('form');
      if (!draft || !form) return;
      ['status', 'finalAmount', 'expense', 'note'].forEach(function (name) { draft[name] = form.elements[name].value; });
      draft.confirmed = form.elements.confirmed.checked;
    }
    async function request(action, payload) {
      var result = deps.output(await deps.crm.executeFunction('widget_recordlease', { action: 'widget_operation', requestBody: JSON.stringify({ operation: 'booking_refunds_manage', requestBody: JSON.stringify(Object.assign({ action: action, bookingId: String(booking.id) }, payload)) }) }));
      if (!result || result.success !== true) throw new Error(result && result.message || 'Refund operation was not confirmed. Refresh and check before saving again.');
      return result;
    }
    async function refresh() {
      if (!booking || busy || loading) return;
      var token = ++generation;
      capture(); loading = true; error = ''; render();
      try {
        var result = await request('read');
        if (token !== generation) return;
        if (!Array.isArray(result.records) || result.records.some(function (row) { return String(row.Booking_Id) !== String(booking.id); })) throw new Error('Refunds could not be verified for this booking.');
        data = result;
        deps.onLoaded && deps.onLoaded(result);
      } catch (e) { if (token === generation) { data = null; error = e.message; deps.onUnavailable && deps.onUnavailable(); } }
      finally { if (token === generation) { loading = false; render(); } }
    }
    function scrollContainer() {
      var parent = host.parentElement;
      while (parent && global.getComputedStyle) {
        if (/auto|scroll/.test(global.getComputedStyle(parent).overflowY)) return parent;
        parent = parent.parentElement;
      }
      return global.document && global.document.scrollingElement;
    }
    host.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button || button.disabled || busy || loading) return;
      if (button.hasAttribute('data-refunds-refresh')) { notice = ''; refresh(); }
      if (button.hasAttribute('data-refund-copy')) {
        if (!global.navigator || !global.navigator.clipboard) { error = 'Copy is unavailable in this browser. Select the reference to copy it.'; render(); return; }
        global.navigator.clipboard.writeText(button.getAttribute('data-refund-copy')).then(function () { button.textContent = 'Copied'; }, function () { error = 'The reference could not be copied. Select it to copy manually.'; render(); });
        return;
      }
      if (button.hasAttribute('data-refund-reset') && draft) { capture(); draft.note = ''; draft.confirmed = false; var current = data.records.find(function (row) {return String(row.ID) === selectedId;}); draft.status = current.Status; draft.finalAmount = current.Final_Amount_Refunded == null ? '' : String(current.Final_Amount_Refunded); draft.expense = current[expenseField] == null ? '' : String(current[expenseField]); error = ''; render(); return; }
      if (button.hasAttribute('data-refund-cancel')) { var previousId = selectedId; selectedId = ''; draft = null; error = ''; render(); var opener = host.querySelector('[data-refund-view="' + previousId + '"]'); if (opener) opener.focus({preventScroll:true}); if (listScroll) { listScroll.element.scrollTop = listScroll.top; listScroll.element.scrollLeft = listScroll.left; } }
      if ((button.hasAttribute('data-refund-view') || button.hasAttribute('data-refund-review')) && data) {
        var row = data.records.find(function (r) { return String(r.ID) === (button.getAttribute('data-refund-view') || button.getAttribute('data-refund-review')); });
        if (!row) return;
        if (!selectedId) { var scroller = scrollContainer(); listScroll = scroller ? {element:scroller,top:scroller.scrollTop,left:scroller.scrollLeft} : null; }
        selectedId = String(row.ID);
        draft = editable() ? { ID: String(row.ID), expected: snapshot(row), status: row.Status, finalAmount: row.Final_Amount_Refunded == null ? '' : String(row.Final_Amount_Refunded), expense: row[expenseField] == null ? '' : String(row[expenseField]), note: '', confirmed: false } : null;
        error = ''; notice = ''; render();
        var details = host.querySelector('[data-refund-details]');
        if (details) { if (details.scrollIntoView) details.scrollIntoView({block:'start'}); details.focus({preventScroll:true}); }
      }
    });
    host.addEventListener('change', function (event) {
      if (event.target.name === 'status' && ['PENDING', 'SUCCESS', 'FAILED'].includes(event.target.value)) {
        event.target.setAttribute('data-refund-status', event.target.value);
      }
    });
    host.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (busy || loading || !draft || !editable()) return;
      capture(); error = ''; notice = '';
      var finalAmount, expense;
      try {
        if (draft.status === 'SUCCESS' && !draft.finalAmount.trim()) throw new Error('Enter the confirmed final EUR amount before marking the refund SUCCESS.');
        finalAmount = amount(draft.finalAmount, draft.status === 'SUCCESS'); expense = amount(draft.expense, true);
        if (!draft.confirmed || !draft.note.trim()) throw new Error('Confirm the provider check and enter a review note.');
      } catch (validationError) { error = validationError.message; render(); return; }
      try {
        busy = true; deps.setBusy && deps.setBusy(true); render();
        var result = await request('save', { refundId: draft.ID, expected: draft.expected, status: draft.status, finalAmount: finalAmount, expense: expense, note: draft.note.trim(), confirmed: true, leaseToken: global.crypto.randomUUID() });
        draft = null; data = result; deps.onLoaded && deps.onLoaded(result);
        notice = 'Refund review saved. Booking expense total updated.';
      } catch (e) {
        error = e.message + (/refresh/i.test(e.message) ? '' : ' Refresh and review the current record before another save.');
        // A failed request may have committed in Creator. Require a fresh read and review.
        draft = null; data = null; deps.onUnavailable && deps.onUnavailable();
      } finally { busy = false; deps.setBusy && deps.setBusy(false); render(); }
    });
    return {
      setBooking: function (record) {
        var previousStatus = renderedClosureStatus;
        var changed = previousStatus !== record.Closure_Status;
        var closureBoundaryChanged = previousStatus != null && changed &&
          (previousStatus === 'Closure Completed' || record.Closure_Status === 'Closure Completed');
        capture(); booking = record; renderedClosureStatus = record.Closure_Status;
        if (closureBoundaryChanged && !busy) {
          // can_edit includes the server's closure state. Never reuse that decision
          // after reopening/completing a closure, even for the same Booking.
          ++generation; loading = false; draft = null;
          if (data) data.can_edit = false;
          return refresh();
        }
        if (changed) render();
      },
      load: function (record) { if (busy) return; ++generation; booking = record; renderedClosureStatus = record.Closure_Status; data = null; draft = null; selectedId = ''; listScroll = null; loading = false; error = ''; notice = ''; return refresh(); },
      refresh: refresh,
      isBusy: function () { return busy; }
    };
  };
})(window);
