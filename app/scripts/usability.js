(function (global) {
  'use strict';
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  var doc = global.document;
  ns.bookingEssentialColumns = ['actions', 'closureStatus', 'mfsp', 'name', 'arrivalDate', 'departureDate', 'balanceAmount', 'accountingRep'];
  ns.syncBookingViewButtons = function () {
    if (!ns.tableColumns) return;
    var visible = ns.tableColumns.visibleOrder('bookings');
    var all = ns.tableColumns.allColumns('bookings');
    function same(keys) { return keys.length === visible.length && keys.every(function (key) { return visible.indexOf(key) !== -1; }); }
    doc.querySelectorAll('[data-booking-view]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(same(button.dataset.bookingView === 'essential' ? ns.bookingEssentialColumns : all)));
    });
  };
  doc.querySelectorAll('[data-booking-view]').forEach(function (button) {
    button.addEventListener('click', function () {
      var feedback = doc.getElementById('booking-view-feedback');
      try {
        ns.tableColumns.setVisible('bookings', button.dataset.bookingView === 'essential' ? ns.bookingEssentialColumns : ns.tableColumns.allColumns('bookings'));
        ns.syncBookingViewButtons();
        feedback.textContent = '';
      } catch (_) { feedback.textContent = 'Could not save the view. Check browser storage and try again.'; }
    });
  });
  var quick = doc.getElementById('booking-actions-toggle');
  if (quick) {
    var caption = doc.createElement('span'); caption.textContent = 'Quick actions'; quick.appendChild(caption);
  }
  ns.openInvoiceInspector = function () {
    var layout = doc.getElementById('invoices-workspace');
    var sidebar = doc.getElementById('invoice-summary-sidebar');
    var toggle = doc.getElementById('invoice-summary-open');
    if (!layout || !sidebar || !toggle) return;
    layout.classList.remove('is-summary-collapsed');
    sidebar.setAttribute('aria-hidden', 'false'); sidebar.inert = false;
    toggle.setAttribute('aria-expanded', 'true');
  };
  // Start with the list at desktop widths; selection reveals the inspector.
  if (global.matchMedia('(min-width: 981px)').matches) {
    var invoiceLayout = doc.getElementById('invoices-workspace');
    var invoiceSidebar = doc.getElementById('invoice-summary-sidebar');
    var invoiceToggle = doc.getElementById('invoice-summary-open');
    if (invoiceLayout && invoiceSidebar && invoiceToggle) {
      invoiceLayout.classList.add('is-summary-collapsed');
      invoiceSidebar.setAttribute('aria-hidden', 'true'); invoiceSidebar.inert = true;
      invoiceToggle.setAttribute('aria-expanded', 'false');
    }
  }
  global.matchMedia('(max-width: 980px)').addEventListener('change', function (event) {
    if (event.matches) ns.openInvoiceInspector();
  });
  function syncNavigation() {
    var selected = doc.querySelector('[data-tab-button].is-active');
    if (!selected) return;
    doc.querySelectorAll('[data-tab-button]').forEach(function (button) {
      if (button === selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }
  // Observe navigation only: record updates must not trigger a second render.
  var nav = doc.querySelector('.tab-nav');
  if (nav) new global.MutationObserver(syncNavigation).observe(nav, {subtree: true, attributes: true, attributeFilter: ['class']});
  syncNavigation();
})(window);
