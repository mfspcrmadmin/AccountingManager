(function (global) {
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  ns.createInvoiceSupplierPicker = function (deps) {
    var host = deps.host, input = host.querySelector('input'), button = host.querySelector('button');
    var status = global.document.getElementById('invoice-create-supplier-status'), results = host.querySelector('[role="region"]');
    var spinner = host.querySelector('.invoice-supplier-input-spinner');
    var revision = 0, busy = false, externalBusy = false, records = [];
    function label(record) { return record && (record.Vendor_Name || record.Name || record.TP_Reference || record.id) || ''; }
    function hideResults() { results.hidden = true; results.replaceChildren(); records = []; input.setAttribute('aria-expanded', 'false'); }
    function message(text, loading) {
      status.replaceChildren(); status.hidden = !text;
      status.classList.toggle('is-searching', Boolean(loading));
      status.append(global.document.createTextNode(text || ''));
    }
    function updateBusy() {
      button.disabled = busy || externalBusy; input.disabled = busy || externalBusy;
      host.setAttribute('aria-busy', String(busy)); input.setAttribute('aria-busy', String(busy));
      if (spinner) { spinner.hidden = !busy; }
    }
    function setBusy(value) { busy = value; updateBusy(); }
    function reset(record) {
      revision++; setBusy(false); hideResults(); message(''); input.value = label(record); deps.onEditing(false);
    }
    async function choose(record) {
      if (busy || deps.isBusy()) { return; }
      var token = ++revision;
      hideResults(); setBusy(true); deps.onEditing(true); message('Loading supplier and settlements…', true);
      try {
        await deps.onSelect(record);
        if (token !== revision) { return; }
        input.value = label(deps.getSelected()); deps.onEditing(false); message('');
      } catch (error) {
        if (token === revision) { message(error.message || 'Could not load this supplier. Search and try again.'); }
      } finally { if (token === revision) { setBusy(false); } }
    }
    async function search() {
      if (busy || deps.isBusy()) { return; }
      var query = input.value.trim(), token = ++revision;
      hideResults(); deps.onEditing(true);
      if (!query) { message('Enter a supplier name, reference or CIF/NIF.'); return; }
      setBusy(true); message('Searching suppliers…', true);
      try {
        var matches = await deps.search(query);
        if (token !== revision) { return; }
        setBusy(false);
        if (matches.length === 1) { await choose(matches[0]); return; }
        records = matches;
        message(matches.length ? '' : 'No suppliers match your search.');
        matches.forEach(function (record, index) {
          var option = global.document.createElement('button'); option.type = 'button'; option.dataset.supplierOption = String(index);
          var name = global.document.createElement('strong'); name.textContent = label(record);
          var detail = global.document.createElement('span'); detail.textContent = [record.TP_Reference, record.CIF_NIF, record.Ezus_Supplier_API].filter(Boolean).join(' · ');
          option.append(name, detail); results.append(option);
        });
        results.hidden = !matches.length; input.setAttribute('aria-expanded', String(Boolean(matches.length)));
      } catch (error) {
        if (token === revision) { message(error.message || 'Could not search suppliers. Try again.'); }
      } finally { if (token === revision) { setBusy(false); } }
    }
    button.addEventListener('click', search);
    input.addEventListener('input', function () { revision++; hideResults(); message(''); deps.onEditing(true); });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); search(); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); reset(deps.getSelected()); }
      if (event.key === 'ArrowDown' && !results.hidden) { event.preventDefault(); results.querySelector('button').focus(); }
    });
    results.addEventListener('click', function (event) {
      var option = event.target.closest('[data-supplier-option]');
      if (option) { choose(records[Number(option.dataset.supplierOption)]); }
    });
    results.addEventListener('keydown', function (event) {
      var buttons = Array.from(results.querySelectorAll('button')), index = buttons.indexOf(global.document.activeElement);
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hideResults(); input.focus(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); var next = index + (event.key === 'ArrowDown' ? 1 : -1); buttons[(next + buttons.length) % buttons.length].focus();
      }
    });
    return { reset: reset, setDisabled: function (value) { externalBusy = value; updateBusy(); }, focus: function () { input.focus({ preventScroll: true }); }, search: search };
  };
})(window);
