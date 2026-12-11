(function (global) {
  'use strict';
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  ns.createClosureWorkspace = function (deps) {
    var host = deps.host, refunds = deps.refunds, doc = host.ownerDocument;
    var tab = 'settlements', bookingId = '', scrolls = {}, breakdown = false, model, focusedSelector = '';
    var keys = ['settlements', 'refunds', 'issues', 'history'];
    var esc = deps.escape;
    var activeMenu = null;
    function closeMenu(restoreFocus) {
      if (!activeMenu) return;
      var menu = activeMenu, popup = menu.querySelector(':scope > div');
      activeMenu = null;
      if (popup.matches(':popover-open')) popup.hidePopover();
      menu.open = false;
      menu.querySelector('summary').setAttribute('aria-expanded', 'false');
      if (restoreFocus) menu.querySelector('summary').focus({ preventScroll: true });
    }
    host.addEventListener('click', function (event) {
      var trigger = event.target.closest('.booking-closure-actions > summary');
      if (!trigger) return;
      event.preventDefault();
      var menu = trigger.parentElement;
      if (activeMenu === menu) { closeMenu(true); return; }
      closeMenu(false);
      var popup = menu.querySelector(':scope > div');
      popup.setAttribute('popover', 'manual');
      popup.classList.add('cw-action-popup');
      menu.open = true;
      activeMenu = menu;
      trigger.setAttribute('aria-expanded', 'true');
      popup.showPopover();
      var rect = trigger.getBoundingClientRect(), gap = 6, edge = 8;
      var width = popup.offsetWidth, height = popup.offsetHeight;
      var view = doc.defaultView;
      popup.style.left = Math.max(edge, Math.min(rect.left, view.innerWidth - width - edge)) + 'px';
      popup.style.top = Math.max(edge, rect.bottom + gap + height <= view.innerHeight - edge ? rect.bottom + gap : rect.top - height - gap) + 'px';
      if (event.detail === 0) { var first = popup.querySelector('button:not(:disabled), a[href]'); if (first) first.focus(); }
    });
    doc.addEventListener('click', function (event) {
      if (activeMenu && (!activeMenu.contains(event.target) || event.target.closest('button, a[href]'))) closeMenu(false);
    });
    doc.addEventListener('keydown', function (event) {
      if (!activeMenu) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true); return; }
      if (event.key === 'Tab') { closeMenu(false); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      var items = Array.from(activeMenu.querySelectorAll('button:not(:disabled), a[href]'));
      if (!items.length) return;
      event.preventDefault();
      var index = items.indexOf(doc.activeElement);
      index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      items[index].focus();
    }, true);
    host.addEventListener('scroll', function (event) {
      if (activeMenu && !activeMenu.contains(event.target)) closeMenu(false);
    }, true);
    doc.defaultView.addEventListener('resize', function () { closeMenu(false); });
    function select(key, focus) {
      if (!keys.includes(key)) return;
      host.querySelectorAll('[data-cw-panel]').forEach(function (panel) {
        if (!panel.hidden) scrolls[panel.dataset.cwPanel] = panel.scrollTop;
        panel.hidden = panel.dataset.cwPanel !== key;
      });
      tab = key;
      host.querySelectorAll('[data-cw-tab]').forEach(function (button) { button.setAttribute('aria-selected', String(button.dataset.cwTab === key)); button.tabIndex = button.dataset.cwTab === key ? 0 : -1; });
      var panel = host.querySelector('[data-cw-panel="' + key + '"]');
      if (panel) panel.scrollTop = scrolls[key] || 0;
      if (focus) { var button = host.querySelector('[data-cw-tab="' + key + '"]'); if (button) button.focus({ preventScroll: true }); }
    }
    host.addEventListener('keydown', function (event) {
      var button = event.target.closest('[data-cw-tab]');
      if (!button) return;
      var index = keys.indexOf(button.dataset.cwTab), next;
      if (event.key === 'ArrowRight') next = (index + 1) % keys.length;
      if (event.key === 'ArrowLeft') next = (index + keys.length - 1) % keys.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = keys.length - 1;
      if (next != null) { event.preventDefault(); select(keys[next], true); }
      // Enter/Space on a focused table row is equivalent to opening its detail.
    });
    host.addEventListener('click', function (event) {
      var target = event.target.closest('[data-cw-tab], [data-cw-jump], [data-closure-refunds-open]');
      if (!target) return;
      var key = target.dataset.cwTab || target.dataset.cwJump || 'refunds';
      select(key, Boolean(target.dataset.cwTab));
      if (!target.dataset.cwTab) {
        var panel = host.querySelector('[data-cw-panel="' + key + '"]');
        var selector = target.dataset.cwTarget;
        var record = selector && panel.querySelector(selector);
        if (record) { record.scrollIntoView({ block: 'nearest' }); record.focus({ preventScroll: true }); }
        else panel.focus({ preventScroll: true });
      }
    });
    function prepare() {
      closeMenu(false);
      var active = doc.activeElement;
      focusedSelector = active && active.hasAttribute('data-cw-review-filter') ? '[data-cw-review-filter="' + active.dataset.cwReviewFilter + '"]' : '';
      host.querySelectorAll('[data-cw-panel]').forEach(function (panel) { if (!panel.hidden) scrolls[panel.dataset.cwPanel] = panel.scrollTop; });
      var aside = host.querySelector('.cw-aside');
      if (aside) scrolls.aside = aside.scrollTop;
      var details = host.querySelector('[data-cw-breakdown]');
      if (details) breakdown = details.open;
      // Keep the live refund form and its listeners outside the replaced markup.
      if (refunds && host.contains(refunds)) { host.parentElement.appendChild(refunds); refunds.hidden = true; }
    }
    function row(label, value, note, className) {
      return '<div class="cw-money-row' + (className ? ' ' + esc(className) : '') + '"><dt>' + esc(label) + '</dt><dd>' + esc(value) + (note ? '<small>' + esc(note) + '</small>' : '') + '</dd></div>';
    }
    function jump(key, text, count, selector) {
      return '<button type="button" class="cw-pending-link" data-cw-jump="' + key + '"' + (selector ? ' data-cw-target="' + esc(selector) + '"' : '') + '><span>' + esc(text) + '</span><strong>' + esc(String(count)) + ' →</strong></button>';
    }
    function mount(next) {
      model = next;
      if (bookingId !== String(model.closure.booking.id)) { bookingId = String(model.closure.booking.id); tab = 'settlements'; scrolls = {}; breakdown = false; }
      var closure = model.closure, metrics = model.metrics, completed = closure.booking.Closure_Status === 'Closure Completed';
      host.closest('.booking-closure-card').dataset.cwCompleted = String(completed || Boolean(closure.booking.Sales_Invoice));
      var refundRecords = closure.refundRecords;
      var refundPending = Array.isArray(refundRecords) ? refundRecords.filter(function (record) { return record.Status === 'PENDING' || record.Refund_Fees_FX_Differences == null || record.Refund_Fees_FX_Differences === ''; }) : null;
      var noSupplierCount = model.noSupplier.reduce(function (sum, record) { return sum + Number(record.Service_Count || 0); }, 0);
      var issueCount = noSupplierCount + model.missingTotals + (closure.exceptionIssues || []).length + (closure.booking.Closure_Status === 'Closure Blocked' ? 1 : 0);
      var provisional = !closure.refundExpenseReady || Boolean(closure.refundExpensePending) || model.missingTotals > 0;
      var expensePending = Number(closure.refundExpensePending || 0);
      var provisionalReasons = [];
      if (model.missingTotals) provisionalReasons.push(model.missingTotals + (model.missingTotals === 1 ? ' settlement with incomplete totals' : ' settlements with incomplete totals'));
      if (!closure.refundExpenseReady) provisionalReasons.push('refund expenses not verified');
      else if (expensePending) provisionalReasons.push(expensePending + (expensePending === 1 ? ' refund awaiting expense review' : ' refunds awaiting expense review'));
      var provisionalNote = provisional ? 'Provisional · ' + provisionalReasons.join('; ') : '';
      var expenseNote = !closure.refundExpenseReady ? 'Not verified' : expensePending ? expensePending + (expensePending === 1 ? ' refund awaiting expense review' : ' refunds awaiting expense review') : 'Reviewed';
      var paymentDifference = Math.round((model.invoicedCost - model.paidCost) * 100) / 100;
      var paymentKnown = !model.missingTotals && Number.isFinite(paymentDifference);
      var paymentTone = !paymentKnown ? 'pending' : paymentDifference === 0 ? 'matched' : 'different';
      var paymentLabel = paymentDifference < 0 ? 'Overpaid' : 'Balance to pay';
      var paymentStatus = !paymentKnown ? 'Provisional: incomplete settlement totals'
        : paymentDifference === 0 ? 'Amounts match: invoiced cost paid'
        : paymentDifference > 0 ? 'Remaining to pay against invoiced cost' : 'Paid above invoiced cost';
      var paymentBalance = Number.isFinite(paymentDifference) ? ns.helpers.formatCurrency(Math.abs(paymentDifference)) : 'Unavailable';
      var children = Array.from(host.children);
      var fragment = doc.createElement('div');
      fragment.className = 'cw-layout';
      fragment.innerHTML = '<div class="cw-main"><nav class="cw-tabs" role="tablist" aria-label="Trip closure workspaces">' + [
        ['settlements', 'Settlements', model.eligible.length], ['refunds', 'Refunds', refundPending == null ? '…' : refundPending.length ? refundPending.length + ' pending' : (refundRecords || []).length], ['issues', 'Issues', issueCount], ['history', 'History', null]
      ].map(function (item) { return '<button type="button" role="tab" id="cw-tab-' + item[0] + '" aria-controls="cw-panel-' + item[0] + '" data-cw-tab="' + item[0] + '">' + item[1] + (item[2] == null ? '' : '<span>' + esc(String(item[2])) + '</span>') + '</button>'; }).join('') + '</nav>' +
        '<div class="cw-panels">' + keys.map(function (key) { return '<section class="cw-panel" id="cw-panel-' + key + '" data-cw-panel="' + key + '" role="tabpanel" aria-labelledby="cw-tab-' + key + '" tabindex="0" hidden></section>'; }).join('') + '</div></div>' +
        '<aside class="cw-aside" aria-label="Trip result and review tasks">' +
        '<section class="cw-financial-block cw-sale"><h3>Sale and balance</h3><dl>' + row('Sales price', metrics[0][1], '', 'cw-primary-amount') + row('Customer balance', metrics[1][1], '', 'cw-customer-balance ' + (metrics[1][2] || '')) + '</dl></section>' +
        '<section class="cw-financial-block cw-costs"><div class="cw-cost-heading"><h3>Trip costs</h3><div class="cw-payment-match is-' + paymentTone + '" title="' + esc(paymentStatus) + '"><span>' + esc(paymentLabel) + '</span><strong>' + esc(paymentBalance) + '</strong>' + (!paymentKnown ? '<small>Provisional</small>' : '') + '<span class="cw-payment-description">' + esc(paymentStatus) + '</span></div></div><dl class="cw-payment-comparison is-' + paymentTone + '">' + row('Invoiced cost', metrics[3][1], '', 'cw-comparison-amount') + row('Paid to suppliers', metrics[4][1], '', 'cw-comparison-amount') + '</dl><dl>' + row('Quoted cost', metrics[2][1]) + row(metrics[8][0], metrics[8][1], expenseNote, closure.refundExpenseReady && !expensePending ? 'cw-expense-reviewed' : 'cw-expense-pending') + '</dl></section>' +
        '<section class="cw-financial-block cw-result"><h3>Result</h3><dl>' + row('Trip margin', metrics[6][1], provisionalNote, 'cw-primary-amount') + row('Expected margin', metrics[5][1]) + row(metrics[7][0], metrics[7][1]) + '</dl><details data-cw-breakdown' + (breakdown ? ' open' : '') + '><summary>View breakdown</summary><p class="cw-muted">Margin uses the invoiced cost and the available refund fees &amp; FX expenses. Unverified expenses remain pending.</p><button type="button" class="cw-pending-link" data-cw-jump="refunds">View refund expense details →</button></details></section>' +
        '<section class="cw-tasks"><h3>Needs attention</h3>' + (refundPending == null ? jump('refunds', 'Verify refunds', '…') : refundPending.length ? jump('refunds', 'Refunds to review', refundPending.length, '[data-refund-review]') : '') +
        (noSupplierCount ? jump('issues', 'Services without supplier', noSupplierCount, '[data-closure-nosupplier-detail]') : '') +
        (model.missingTotals ? jump('issues', 'Incomplete settlement totals', model.missingTotals) : '') +
        (closure.booking.Closure_Status === 'Closure Blocked' ? jump('issues', 'Closure blocked', 1) : '') +
        (refundPending && !refundPending.length && !issueCount ? '<p class="cw-muted">No pending items found in the loaded data.</p>' : '') + '</section>' +
        '<section class="cw-review"><h3>Settlement review</h3><strong>' + model.reviewed + ' of ' + model.eligible.length + ' reviewed</strong><progress max="' + Math.max(1, model.eligible.length) + '" value="' + model.reviewed + '" aria-label="Supplier settlements reviewed"></progress>' +
        (model.noSupplier.length ? '<p class="cw-muted">Services without supplier: see Issues.</p>' : '') + '</section>' +
        (completed ? '<section class="cw-completed">' + jump('history', 'Recorded closure exceptions', '↗') + '</section>' : '') + '</aside>';
      var panels = {};
      keys.forEach(function (key) { panels[key] = fragment.querySelector('[data-cw-panel="' + key + '"]'); });
      var financialFilters;
      children.forEach(function (child) {
        if (child.matches('.booking-closure-legend')) { financialFilters = child; return; }
        if (child.matches('.booking-closure-summary')) return;
        if (child.matches('.booking-closure-table-wrap')) panels.settlements.appendChild(child);
        else if (child.matches('details.booking-closure-notes')) panels.history.appendChild(child);
        else panels.issues.appendChild(child);
      });
      var filters = doc.createElement('div'); filters.className = 'cw-filters';
      if (financialFilters) filters.appendChild(financialFilters);
      var reviewSwitch = doc.createElement('div'); reviewSwitch.className = 'cw-review-switch';
      reviewSwitch.setAttribute('role', 'group'); reviewSwitch.setAttribute('aria-label', 'Review');
      reviewSwitch.innerHTML = [['all', 'All'], ['unreviewed', 'Pending Review'], ['reviewed', 'Reviewed']].map(function (item) {
        return '<button type="button" data-cw-review-filter="' + item[0] + '" aria-pressed="' + ((closure.reviewFilter || 'all') === item[0]) + '">' + item[1] + '</button>';
      }).join('');
      filters.appendChild(reviewSwitch);
      reviewSwitch.addEventListener('click', function (event) {
        var button = event.target.closest('[data-cw-review-filter]');
        if (button) deps.filter(button.dataset.cwReviewFilter, closure.otherFilter || 'all');
      });
      panels.settlements.prepend(filters);
      if (refunds) { panels.refunds.appendChild(refunds); refunds.hidden = false; }
      if (!panels.issues.children.length) panels.issues.innerHTML = '<div class="empty-state">No recorded issues in the loaded closure data.</div>';
      if (closure.booking.Closure_Status === 'Closure Blocked') { var block = doc.createElement('p'); block.className = 'cw-blocking-message'; block.textContent = closure.savedBlockReason || 'See Booking Notes for the blocking reason.'; panels.issues.prepend(block); }
      var history = doc.createElement('section'); history.className = 'cw-history';
      history.innerHTML = '<h3>Recorded closure history</h3>' +
        (closure.auditWarning || closure.historyLoadFailed ? '<p role="alert" class="cw-blocking-message">' + esc(closure.auditWarning || 'Booking history could not be loaded. Refresh before relying on this history.') + '</p>' : '') +
        (closure.booking.Closure_Completed_At ? '<p><strong>Last completed</strong><br>' + esc(closure.booking.Closure_Completed_By || 'User unavailable') + '<br>' + esc(closure.booking.Closure_Completed_At) + '</p>' : '<p>No completion date has been recorded.</p>') +
        (closure.closureHistoryNotes || []).map(function (note) { return '<article><strong>' + esc(note.Note_Title || 'Closure note') + '</strong><small>' + esc((note.Created_By && note.Created_By.name || '') + ' · ' + (note.Created_Time || '')) + '</small><p>' + esc(note.Note_Content || '') + '</p></article>'; }).join('') +
        '<p class="cw-muted">Only recorded CRM history is shown. Earlier reopen events without an audit note are not reconstructed.</p>';
      panels.history.prepend(history);
      host.replaceChildren(fragment);
      fragment.querySelector('.cw-aside').scrollTop = scrolls.aside || 0;
      select(tab, false);
      if (closure.exceptionReasonRequired) select('issues', false);
      if (focusedSelector) { var restored = host.querySelector(focusedSelector); if (restored) restored.focus({ preventScroll: true }); }
      var message = deps.footerMessage;
      if (message) message.textContent = completed ? 'Invoice eligibility will be verified when you open Invoice trip.' : closure.loadFailed ? 'Closure data is incomplete. Refresh before continuing.' : model.blockReason || 'Complete closure runs the existing checks and reviews any required exceptions.';
    }
    return { prepare: prepare, mount: mount, select: select };
  };
})(window);
