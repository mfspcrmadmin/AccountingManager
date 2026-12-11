(function (global) {
  'use strict';
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  function id(value) { return String(value && typeof value === 'object' ? value.id || '' : value || ''); }
  function name(value) { return value && typeof value === 'object' ? value.name || value.Name || '' : ''; }
  function number(value) { return value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value); }
  function unique(rows) { return Array.from(new Map(rows.map(function (row) { return [id(row.id), row]; })).values()); }
  function index(rows) { return new Map((rows || []).map(function (row) { return [id(row.id), row]; })); }
  // Same deep-link contract as bookingsManager/app/js/booking-url.js.
  ns.buildSupplierBookingUrl = function (bookingId) {
    if (!/^\d+$/.test(String(bookingId || ''))) { return ''; }
    return 'https://crm.zoho.eu/crm/org20093299576/tab/WebTab3?widgetparams=' + encodeURIComponent(JSON.stringify({ bookingId: String(bookingId), view: 'booking' }));
  };
  function active(row) { return !['Void', 'Cancelled', 'Discarded', 'Rejected'].includes(row.Status); }
  function financial(invoice) { return active(invoice) && invoice.Status !== 'Draft' && !(invoice.Registration_Key && invoice.Registration_Status === 'Pending'); }
  function signed(value, row) {
    var amount = number(value);
    return amount === null ? null : (row.Invoice_Type === 'Credit Note' || row.Movement_Type === 'Supplier Refund' ? -Math.abs(amount) : amount);
  }
  function total(invoice) {
    for (var field of ['Total_Payable_Amount', 'Invoice_Total', 'Invoice_Amount_Incl_VAT']) {
      if (number(invoice[field]) !== null) { return signed(invoice[field], invoice); }
    }
    return null;
  }
  function sum(rows, field) {
    if (rows.some(function (row) { return number(row[field]) === null; })) { return null; }
    return Math.round(rows.reduce(function (n, row) { return n + row[field]; }, 0) * 100) / 100;
  }

  // The financial rows retain their actual attribution. Never prorate a payment
  // using an invoice split, and never multiply a document total by its lines.
  ns.buildSupplierMfspModel = function (data, supplierId) {
    var settlements = index(data.settlements), invoices = index(data.invoices), payments = index(data.payments);
    var services = index(data.services), bookings = index(data.bookings);
    var supplierSettlements = (data.settlements || []).filter(function (row) { return id(row.Supplier) === supplierId; });
    function context(row, settlementField) {
      var settlementId = id(row[settlementField || 'Supplier_Settlement']);
      var settlement = settlements.get(settlementId) || {};
      var bookingId = id(row.Booking) || id(settlement.Booking);
      var booking = bookings.get(bookingId) || {};
      return { settlementId: settlementId, settlement: settlement.Name || name(row[settlementField || 'Supplier_Settlement']),
        bookingId: bookingId, mfsp: row.MFSP_Reference || settlement.MFSP_Reference || booking.MFSP_Reference || 'Unattributed',
        currency: row.Currency || settlement.Currency || '' };
    }
    function belongs(row, field) {
      var settlement = settlements.get(id(row[field || 'Supplier_Settlement']));
      return settlement ? id(settlement.Supplier) === supplierId : id(row.Supplier) === supplierId;
    }
    var splits = (data.splits || []).filter(active);
    var portions = [];
    var issues = [];
    splits.forEach(function (link) {
      if (invoices.has(id(link.Vendor_Invoice)) || !belongs(link, 'Vendor_Settlement')) { return; }
      var ctx = context(link, 'Vendor_Settlement');
      var issue = Object.assign(ctx, { id: id(link.id), invoiceId: '', invoice: 'Invoice unavailable',
        type: '', date: '', status: 'Review required', amount: null, recordedAmount: number(link.Allocated_Amount),
        included: true, source: id(link.Vendor_Invoice) ? 'Linked invoice unavailable' : 'Missing invoice link', affectsInvoice: true });
      portions.push(issue); issues.push(issue);
    });
    invoices.forEach(function (invoice) {
      var links = splits.filter(function (row) { return id(row.Vendor_Invoice) === id(invoice.id); });
      if (!links.length && id(invoice.Supplier) === supplierId) {
        links = [{ id: 'header-' + invoice.id, Vendor_Settlement: invoice.Supplier_Settlement, Allocated_Amount: total(invoice), _header: true }];
      }
      links.forEach(function (link) {
        if (!link._header && !belongs(link, 'Vendor_Settlement') && (settlements.has(id(link.Vendor_Settlement)) || id(invoice.Supplier) !== supplierId)) { return; }
        var ctx = context(link._header ? invoice : link, link._header ? 'Supplier_Settlement' : 'Vendor_Settlement');
        portions.push(Object.assign(ctx, { id: id(link.id), invoiceId: id(invoice.id), invoice: invoice.Name || id(invoice.id),
          type: invoice.Invoice_Type || '', date: invoice.Invoice_Date || '', status: invoice.Status || '',
          currency: invoice.Currency || ctx.currency, amount: signed(link.Allocated_Amount, invoice),
          included: financial(invoice), source: link._header ? 'Invoice header' : 'Invoice allocation' }));
      });
      // Keep any unmatched remainder visible instead of attributing it to the
      // header's first MFSP. Also expose over-allocation as a negative remainder.
      if (links.length && !links[0]._header && id(invoice.Supplier) === supplierId) {
        var assigned = sum(links.map(function (link) { return { amount: signed(link.Allocated_Amount, invoice) }; }), 'amount');
        var invoiceTotal = total(invoice);
        if (assigned !== null && invoiceTotal !== null && Math.abs(invoiceTotal - assigned) > 0.009) {
          portions.push({ id: 'remainder-' + invoice.id, invoiceId: id(invoice.id), invoice: invoice.Name || id(invoice.id),
            mfsp: 'Unattributed', bookingId: '', settlementId: '', settlement: '', currency: invoice.Currency || '',
            amount: Math.round((invoiceTotal - assigned) * 100) / 100, date: invoice.Invoice_Date || '', status: invoice.Status || '',
            type: invoice.Invoice_Type || '', included: financial(invoice), source: 'Unmatched invoice amount' });
        }
      }
    });
    var allocations = (data.allocations || []).filter(function (row) { return belongs(row); }).map(function (row) {
      var payment = payments.get(id(row.Supplier_Payment)) || {};
      var invoice = invoices.get(id(row.Supplier_Invoice)) || {};
      var movement = row.Movement_Type || (invoice.Invoice_Type === 'Credit Note' ? 'Supplier Refund' : payment.Movement_Type) || '';
      var ctx = context(row);
      var missingPayment = !payments.has(id(row.Supplier_Payment)), missingInvoice = !invoices.has(id(row.Supplier_Invoice));
      if (missingPayment || missingInvoice) {
        issues.push(Object.assign({}, ctx, { id: id(row.id), source: missingPayment ? 'Linked payment unavailable' : 'Linked invoice unavailable',
          recordedAmount: number(row.Allocated_Amount), affectsPaid: true, affectsInvoice: missingInvoice }));
      }
      return Object.assign(ctx, { id: id(row.id), paymentId: missingPayment ? '' : id(row.Supplier_Payment), invoiceId: missingInvoice ? '' : id(row.Supplier_Invoice),
        payment: payment.Name || name(row.Supplier_Payment) || id(row.Supplier_Payment), invoice: invoice.Name || name(row.Supplier_Invoice) || id(row.Supplier_Invoice),
        date: payment.Payment_Date || row.Payment_Date || '', allocationDate: row.Allocation_Date || '',
        status: payment.Status || row.Payment_Status || '', type: movement,
        currency: payment.Currency || invoice.Currency || ctx.currency, amount: signed(row.Allocated_Amount, { Movement_Type: movement, Invoice_Type: invoice.Invoice_Type }),
        confirmed: missingPayment || missingInvoice || !payment.Status ? null : active(row) && ['Paid', 'Reconciled'].includes(payment.Status), account: name(payment.Payment_Account) || 'Unavailable' });
    });
    var lines = (data.lines || []).filter(function (row) {
      var invoice = invoices.get(id(row.Supplier_Invoice));
      return invoice && (id(invoice.Supplier) === supplierId || belongs(row));
    }).map(function (row) {
      var invoice = invoices.get(id(row.Supplier_Invoice)) || {};
      var service = services.get(id(row.Booking_Service)) || {};
      var ctx = context(Object.assign({}, service, row, { Booking: row.Booking || service.Booking, Supplier_Settlement: row.Supplier_Settlement || service.Supplier_Settlement }));
      return Object.assign(ctx, { id: id(row.id), invoiceId: id(invoice.id), invoice: invoice.Name || id(invoice.id), status: invoice.Status || '',
        date: row.Service_Date || service.Service_Date || '', currency: row.Currency || invoice.Currency || ctx.currency,
        description: service.Product_Description || row.Description || service.Name || name(row.Booking_Service) || row.Name || 'Unavailable',
        amount: signed(row.Amount, invoice), type: invoice.Invoice_Type || '' });
    });
    function contexts(invoiceId) {
      var rows = portions.filter(function (row) { return row.invoiceId === invoiceId; }).concat(lines.filter(function (row) { return row.invoiceId === invoiceId; }));
      var result = Array.from(new Set(rows.map(function (row) { return row.mfsp; })));
      return result.length ? result : ['Unattributed'];
    }
    var documents = Array.from(invoices.values()).filter(function (row) { return id(row.Supplier) === supplierId || portions.some(function (p) { return p.invoiceId === id(row.id); }); }).map(function (row) {
      return { id: id(row.id), invoiceId: id(row.id), invoice: row.Name || id(row.id), type: row.Invoice_Type || '', status: row.Status || '', date: row.Invoice_Date || '',
        paymentDates: (data.invoicePaymentDates || {})[id(row.id)] || [], mfsps: contexts(id(row.id)), searchText: lines.filter(function (line) { return line.invoiceId === id(row.id); }).map(function (line) { return line.description; }).join(' '),
        currency: row.Currency || '', amount: total(row), paid: signed(row.Amount_Paid, row), pending: signed(row.Unpaid_Invoiced_Amount, row) };
    });
    var paymentRows = Array.from(payments.values()).map(function (row) {
      var applied = allocations.filter(function (a) { return a.paymentId === id(row.id); });
      return { id: id(row.id), paymentId: id(row.id), payment: row.Name || id(row.id), type: row.Movement_Type || '', status: row.Status || '', date: row.Payment_Date || '',
        currency: row.Currency || '', mfsps: Array.from(new Set(applied.map(function (a) { return a.mfsp; }))), amount: signed(row.Payment_Amount, row),
        applied: sum(applied, 'amount'), searchText: applied.map(function (a) { return a.invoice + ' ' + a.settlement; }).join(' '), account: name(row.Payment_Account) || 'Unavailable' };
    });
    var groups = new Map();
    function bucket(ctx) {
      var key = (ctx.bookingId || ctx.mfsp) + '|' + ctx.currency;
      if (!groups.has(key)) { groups.set(key, { id: key, mfsp: ctx.mfsp, bookingId: ctx.bookingId, currency: ctx.currency, settlements: [], portions: [], allocations: [], lines: [], issues: [] }); }
      return groups.get(key);
    }
    supplierSettlements.forEach(function (row) { bucket(context(Object.assign({}, row, { Supplier_Settlement: { id: row.id } }))).settlements.push(row); });
    portions.forEach(function (row) { bucket(row).portions.push(row); });
    allocations.forEach(function (row) { bucket(row).allocations.push(row); });
    lines.forEach(function (row) { bucket(row).lines.push(row); });
    issues.forEach(function (row) { bucket(row).issues.push(row); });
    var summaries = Array.from(groups.values()).map(function (group) {
      group.cost = sum(group.settlements.map(function (row) { return { amount: number(row.Total_Service_Cost) }; }), 'amount');
      if (!group.settlements.length) { group.cost = null; }
      group.amount = sum(group.portions.filter(function (row) { return row.included; }), 'amount');
      group.paid = data.paymentsLoaded && !group.allocations.some(function (row) { return row.confirmed === null; }) ? sum(group.allocations.filter(function (row) { return row.confirmed; }), 'amount') : null;
      if (group.issues.some(function (row) { return row.affectsInvoice; })) { group.amount = null; }
      if (group.issues.some(function (row) { return row.affectsPaid; })) { group.paid = null; }
      if (!group.currency) { group.cost = null; group.amount = null; group.paid = null; }
      group.pending = group.amount === null || group.paid === null ? null : Math.round((group.amount - group.paid) * 100) / 100;
      var dates = group.settlements.map(function (row) { return row.First_Service_Date; }).filter(Boolean).sort();
      var ends = group.settlements.map(function (row) { return row.Last_Service_Date; }).filter(Boolean).sort();
      group.date = dates[0] || ''; group.end = ends[ends.length - 1] || '';
      group.status = group.issues.length ? 'Review required' : group.pending === null ? 'Unavailable' : group.pending > 0.009 ? 'Pending' : group.pending < -0.009 ? 'Credit balance' : 'Settled';
      if (group.status === 'Settled' && !group.portions.some(function (row) { return row.included; }) && !group.allocations.some(function (row) { return row.confirmed; })) { group.status = 'No allocations'; }
      return group;
    });
    return { documents: documents, portions: portions, lines: lines, payments: paymentRows, allocations: allocations, summaries: summaries, issues: issues };
  };

  ns.createSupplierMfspWorkspace = function (deps) {
    var state = deps.state, root = deps.root, h = deps.helpers, workspace;
    if (!root) { throw new Error('Supplier activity workspace is missing.'); }
    var controls = root.querySelector('[data-mfsp-controls]'), content = root.querySelector('[data-mfsp-content]');
    var popup = deps.document.createElement('dialog');
    popup.className = 'supplier-mfsp-dialog';
    popup.setAttribute('aria-labelledby', 'supplier-mfsp-dialog-title');
    popup.innerHTML = '<header class="supplier-mfsp-dialog-header"><div><p>Supplier allocations</p><h2 id="supplier-mfsp-dialog-title"></h2></div><button type="button" class="supplier-mfsp-dialog-close" data-mfsp-close aria-label="Close allocation details" title="Close">×</button></header><div class="supplier-mfsp-dialog-body" data-mfsp-dialog-body></div>';
    deps.document.body.appendChild(popup);
    var popupBody = popup.querySelector('[data-mfsp-dialog-body]'), popupOpener;
    var filters = { mfsp: '', booking: '', search: '', from: '', to: '', status: '' }, limits = {}, openGroup = '', sort = 'date-desc', view = { invoices: 'documents', payments: 'payments' };
    var fields = {
      Supplier_Settlements: ['id','Name','Supplier','Booking','MFSP_Reference','Currency','Total_Service_Cost','First_Service_Date','Last_Service_Date'],
      Supplier_Invoices: ['id','Name','Supplier','Booking','Supplier_Settlement','MFSP_Reference','Currency','Invoice_Date','Invoice_Type','Status','Total_Payable_Amount','Invoice_Total','Amount_Paid','Unpaid_Invoiced_Amount','Registration_Key','Registration_Status'],
      Inv_Set_Allocations: ['id','Name','Vendor_Invoice','Vendor_Settlement','Allocated_Amount','Status'],
      Supplier_Invoice_Lines: ['id','Name','Supplier_Invoice','Booking_Service','Booking','Supplier','Supplier_Settlement','Service_Date','Description','Amount'],
      Supplier_Pay_Allocations: ['id','Supplier','Supplier_Invoice','Supplier_Payment','Supplier_Settlement','Booking','MFSP_Reference','Allocated_Amount','Allocation_Date','Payment_Date','Payment_Status','Movement_Type'],
      Supplier_Payments: ['id','Name','Status','Payment_Date','Payment_Amount','Movement_Type','Payment_Account','Payment_Account.Name','Currency'],
      Booking_Services: ['id','Name','Product_Description','Booking','Supplier_Settlement','Service_Date'],
      Deals: ['id','Deal_Name','MFSP_Reference']
    };
    function current() {
      if (!workspace || workspace.supplierId !== String(state.supplierId || '') || workspace.token !== state.supplierActivityRequests) {
        workspace = { supplierId: String(state.supplierId || ''), token: state.supplierActivityRequests, data: { settlements: [], invoices: [], splits: [], lines: [], services: [], bookings: [], allocations: [], payments: [] }, parts: {}, errors: {}, pending: {}, loadedRows: 0 };
        filters = { mfsp: '', booking: '', search: '', from: '', to: '', status: '' }; limits = {}; openGroup = '';
      }
      return workspace;
    }
    function valid(w) { return workspace === w && String(state.supplierId || '') === w.supplierId && state.supplierActivityRequests === w.token; }
    function quote(value) { return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }
    async function read(w, module, field, values) {
      var ids = Array.from(new Set(values.filter(Boolean).map(String))), all = [];
      for (var start = 0; start < ids.length; start += 40) {
        var where = field + ' in (' + ids.slice(start, start + 40).map(quote).join(',') + ')', seen = new Set();
        for (var page = 1; ; page++) {
          if (!valid(w)) { throw new Error('Supplier changed.'); }
          var result = await deps.fetchPage(module, fields[module], { page: page, perPage: 50, whereClause: where, orderByClause: 'id asc' });
          if (!result || !Array.isArray(result.records)) { throw new Error('Incomplete supplier history.'); }
          // A projection may omit a lookup. Check the original record before
          // presenting it as an incomplete link. Explicit nulls need no extra read.
          if (module === 'Inv_Set_Allocations' && deps.getRecord) {
            for (var row of result.records) {
              if (row.id && (row.Vendor_Invoice === undefined || row.Vendor_Settlement === undefined)) {
                try { var full = await deps.getRecord(module, id(row.id)); if (full && id(full.id) === id(row.id)) { Object.assign(row, full); } }
                catch (error) { deps.debugError('Invoice allocation lookup unavailable', error); }
              }
            }
          }
          result.records.forEach(function (row) {
            if (!row.id || seen.has(id(row.id))) { throw new Error('Supplier history changed while loading. Refresh and retry.'); }
            seen.add(id(row.id)); all.push(row);
          });
          w.loadedRows += result.records.length;
          if (valid(w)) { render(); }
          if (!result.hasMore) { break; }
          if (!result.records.length || page >= 1900) { throw new Error('Supplier history could not be read completely.'); }
        }
      }
      return unique(all);
    }
    async function resolveBookings(w, data) {
      var ids = data.settlements.concat(data.invoices, data.lines, data.services, data.allocations).map(function (row) { return id(row.Booking); });
      var known = index(data.bookings);
      data.bookings = unique(data.bookings.concat(await read(w, 'Deals', 'id', ids.filter(function (key) { return !known.has(key); }))));
    }
    async function loadInvoices(w) {
      var data = Object.assign({}, w.data);
      var results = await Promise.all([
        read(w, 'Supplier_Settlements', 'Supplier', [w.supplierId]), read(w, 'Supplier_Invoices', 'Supplier', [w.supplierId])
      ]);
      data.settlements = results[0]; data.invoices = results[1];
      var links = await read(w, 'Inv_Set_Allocations', 'Vendor_Settlement', data.settlements.map(function (row) { return id(row.id); }));
      var known = index(data.invoices);
      data.invoices = unique(data.invoices.concat(await read(w, 'Supplier_Invoices', 'id', links.filter(active).map(function (row) { return id(row.Vendor_Invoice); }).filter(function (key) { return !known.has(key); }))));
      var related = await Promise.all([
        read(w, 'Inv_Set_Allocations', 'Vendor_Invoice', data.invoices.map(function (row) { return id(row.id); })),
        read(w, 'Supplier_Invoice_Lines', 'Supplier_Invoice', data.invoices.map(function (row) { return id(row.id); }))
      ]);
      data.splits = unique(links.concat(related[0])); data.lines = related[1];
      // Resolve only the payments linked to these invoices; the Payments tab remains independent.
      var invoicePayments = await read(w, 'Supplier_Pay_Allocations', 'Supplier_Invoice', data.invoices.map(function (row) { return id(row.id); }));
      var datedPayments = index(await read(w, 'Supplier_Payments', 'id', invoicePayments.filter(active).map(function (row) { return id(row.Supplier_Payment); })));
      data.invoicePaymentDates = {};
      invoicePayments.filter(active).forEach(function (allocation) {
        var payment = datedPayments.get(id(allocation.Supplier_Payment));
        if (!payment || !['Paid','Reconciled'].includes(payment.Status) || !payment.Payment_Date) { return; }
        var key = id(allocation.Supplier_Invoice), dates = data.invoicePaymentDates[key] || (data.invoicePaymentDates[key] = []);
        if (!dates.includes(payment.Payment_Date)) { dates.push(payment.Payment_Date); dates.sort(); }
      });
      var settlementIndex = index(data.settlements);
      data.settlements = unique(data.settlements.concat(await read(w, 'Supplier_Settlements', 'id', data.splits.map(function (row) { return id(row.Vendor_Settlement); }).filter(function (key) { return !settlementIndex.has(key); }))));
      data.services = await read(w, 'Booking_Services', 'id', data.lines.map(function (row) { return id(row.Booking_Service); }));
      await resolveBookings(w, data);
      if (valid(w)) { w.data = data; syncRecords(w); }
    }
    async function loadPayments(w) {
      await ensure(w, 'invoices');
      var data = Object.assign({}, w.data);
      data.allocations = await read(w, 'Supplier_Pay_Allocations', 'Supplier', [w.supplierId]);
      data.payments = await read(w, 'Supplier_Payments', 'id', data.allocations.map(function (row) { return id(row.Supplier_Payment); }));
      var known = index(data.invoices);
      var missing = data.allocations.map(function (row) { return id(row.Supplier_Invoice); }).filter(function (key) { return !known.has(key); });
      data.invoices = unique(data.invoices.concat(await read(w, 'Supplier_Invoices', 'id', missing)));
      var missingRelated = await Promise.all([
        read(w, 'Inv_Set_Allocations', 'Vendor_Invoice', missing), read(w, 'Supplier_Invoice_Lines', 'Supplier_Invoice', missing)
      ]);
      data.splits = unique(data.splits.concat(missingRelated[0])); data.lines = unique(data.lines.concat(missingRelated[1]));
      var serviceIndex = index(data.services);
      data.services = unique(data.services.concat(await read(w, 'Booking_Services', 'id', data.lines.map(function (row) { return id(row.Booking_Service); }).filter(function (key) { return !serviceIndex.has(key); }))));
      var settlementIndex = index(data.settlements);
      data.settlements = unique(data.settlements.concat(await read(w, 'Supplier_Settlements', 'id', data.allocations.map(function (row) { return id(row.Supplier_Settlement); }).concat(data.splits.map(function (row) { return id(row.Vendor_Settlement); })).filter(function (key) { return !settlementIndex.has(key); }))));
      await resolveBookings(w, data);
      data.paymentsLoaded = true;
      if (valid(w)) { w.data = data; syncRecords(w); }
    }
    function syncRecords(w) {
      var model = ns.buildSupplierMfspModel(w.data, w.supplierId), documents = index(model.documents);
      w.model = model;
      w.data.invoices.forEach(function (row) { var document = documents.get(id(row.id)); if (document) { row._supplierMfsps = document.mfsps; } });
      state.supplierInvoices = w.data.invoices; state.supplierPayments = w.data.payments;
    }
    function modelFor(w) { return w.model || (w.model = ns.buildSupplierMfspModel(w.data, w.supplierId)); }
    function ensure(w, part) {
      if (w.parts[part]) { return Promise.resolve(); }
      if (w.pending[part]) { return w.pending[part]; }
      delete w.errors[part];
      w.pending[part] = Promise.resolve().then(function () { return part === 'invoices' ? loadInvoices(w) : loadPayments(w); }).then(function () {
        if (valid(w)) { w.parts[part] = true; }
      }).catch(function (error) {
        if (valid(w)) { w.errors[part] = error.message || 'Could not load supplier history.'; deps.debugError('Supplier MFSP history failed', error); }
        throw error;
      }).finally(function () { delete w.pending[part]; if (valid(w)) { render(); } });
      render();
      return w.pending[part];
    }
    function part() { return state.supplierActivityTab === 'invoices' ? 'invoices' : 'payments'; }
    function activate(tab) {
      state.supplierActivityTab = ['mfsp','invoices','payments'].includes(tab) ? tab : 'mfsp';
      var w = current(); render();
      if (!state.supplier) { return Promise.resolve(); }
      return ensure(w, part()).catch(function () {});
    }
    function closePopup() {
      openGroup = '';
      if (popup.open) { popup.close(); }
      if (popupOpener && popupOpener.isConnected) { popupOpener.focus({ preventScroll: true }); }
      popupOpener = null;
    }
    function renderPopup(w, model) {
      var group = openGroup && state.supplier && state.supplierActivityTab === 'mfsp' && model.summaries.find(function (row) { return row.id === openGroup; });
      if (!group) { if (popup.open) { closePopup(); } return; }
      popup.querySelector('#supplier-mfsp-dialog-title').innerHTML = mfspLinks(group);
      var markup = '<div class="supplier-mfsp-dialog-metrics">' + [
        ['Service cost',group.cost,'cost'],['Invoice allocations',group.amount,'invoice'],['Paid allocations',group.paid,'payment'],['Allocation balance',group.pending,'balance']
      ].map(function (item) { return '<div class="supplier-mfsp-column-' + item[2] + '"><span>' + esc(item[0]) + '</span><strong>' + esc(money(item[1],group.currency)) + '</strong></div>'; }).join('') + '</div>' + groupDetail(w, group);
      if (popupBody._markup !== markup) {
        var top = popupBody.scrollTop;
        popupBody.innerHTML = markup; popupBody._markup = markup; popupBody.scrollTop = top;
      }
      if (!popup.open) { popupBody.scrollTop = 0; popup.showModal(); popup.querySelector('[data-mfsp-close]').focus(); }
    }
    function resizeActivity() {
      var panel = deps.document.getElementById('supplier-activity-panel'), host = deps.document.getElementById('supplier-workspace-main');
      if (!panel || !host || !state.supplier || !panel.getClientRects().length) { return; }
      var available = Math.max(420, Math.floor(global.innerHeight - panel.getBoundingClientRect().top - 20));
      if (host.style.getPropertyValue('--supplier-content-height') !== available + 'px') { host.style.setProperty('--supplier-content-height', available + 'px'); }
    }
    function scheduleResize() { if (global.requestAnimationFrame) { global.requestAnimationFrame(resizeActivity); } }
    global.addEventListener('resize', scheduleResize);
    if (global.ResizeObserver) {
      var heightObserver = new global.ResizeObserver(scheduleResize);
      var header = deps.document.getElementById('supplier-unified-header');
      if (header) { heightObserver.observe(header); }
    }
    function invalidate() {
      var savedFilters = filters, savedOpen = openGroup, wasRequested = workspace && (workspace.parts[part()] || workspace.pending[part()] || workspace.errors[part()]);
      workspace = null;
      current(); filters = savedFilters; openGroup = savedOpen;
      if (wasRequested && state.supplier && state.currentTab === 'suppliers') { return activate(state.supplierActivityTab); }
      render(); return Promise.resolve();
    }
    function esc(value) { return h.escapeHtml(String(value == null ? '' : value)); }
    function money(value, currency) { return number(value) === null ? 'Unavailable' : (currency || 'Unknown currency') + ' ' + Number(value).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function date(value) { return value ? h.formatDate(value) : '—'; }
    function button(label, type, value) { return !value ? esc(label) : '<button type="button" class="supplier-mfsp-link" data-mfsp-' + type + '="' + esc(value) + '">' + esc(label) + '</button>'; }
    function references(row) { return (row.mfsps || [row.mfsp]).filter(Boolean); }
    function mfspLinks(row) {
      return references(row).map(function (reference) {
        var bookingId = row.bookingId;
        if (!bookingId) {
          var booking = current().data.bookings.find(function (item) { return item.MFSP_Reference === reference; });
          if (booking) { bookingId = id(booking.id); }
          else {
            var settlement = current().data.settlements.find(function (item) { return item.MFSP_Reference === reference; });
            if (settlement) { bookingId = id(settlement.Booking); }
          }
        }
        var url = ns.buildSupplierBookingUrl(bookingId);
        return url && reference !== 'Unattributed' ? '<a class="supplier-mfsp-booking-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" title="Open ' + esc(reference) + ' in Bookings Manager (new tab)">' + esc(reference) + '<span aria-hidden="true"> ↗</span></a>' : esc(reference);
      }).join(', ');
    }
    function matches(row) {
      var refs = references(row), query = filters.search.trim().toLowerCase();
      var related = (row.portions || []).map(function (item) { return item.invoice; }).concat((row.allocations || []).map(function (item) { return item.payment + ' ' + item.invoice; }), (row.lines || []).map(function (item) { return item.description; }), (row.settlements || []).map(function (item) { return item.Name; })).join(' ');
      var bookingQuery = filters.booking.trim().toLowerCase();
      var bookingNames = current().data.bookings.filter(function (booking) {
        return id(booking.id) === row.bookingId || refs.includes(booking.MFSP_Reference);
      }).map(function (booking) { return booking.Deal_Name || booking.Name || ''; });
      return (state.supplierActivityTab !== 'mfsp' || !bookingQuery || bookingNames.some(function (value) { return value.toLowerCase().includes(bookingQuery); })) && (!filters.mfsp || refs.some(function (ref) { return ref.toLowerCase().includes(filters.mfsp.trim().toLowerCase()); })) &&
        (!filters.status || row.status === filters.status) && (!filters.from || row.date >= filters.from) && (!filters.to || row.date && row.date.slice(0, 10) <= filters.to) &&
        (!query || [row.invoice, row.payment, row.description, row.settlement, row.type, row.searchText, related, refs.join(' ')].join(' ').toLowerCase().includes(query));
    }
    function rowsFor(model) {
      if (state.supplierActivityTab === 'mfsp') { return model.summaries.filter(function (row) {
        return row.portions.some(function (portion) { return portion.included; }) || row.allocations.some(function (allocation) { return allocation.confirmed; }) || row.issues.length;
      }); }
      if (state.supplierActivityTab === 'payments' && view.payments === 'payments' && filters.mfsp.trim()) {
        return model.payments.map(function (row) {
          var applied = model.allocations.filter(function (a) { return a.paymentId === row.id && a.mfsp.toLowerCase().includes(filters.mfsp.trim().toLowerCase()); });
          return Object.assign({},row,{ applied: sum(applied,'amount') });
        });
      }
      return state.supplierActivityTab === 'invoices' ? model[view.invoices] : model[view.payments];
    }
    function filteredRows(model) {
      var parts = sort.split('-'), field = parts[0], direction = parts[1] === 'asc' ? 1 : -1;
      return rowsFor(model).filter(matches).sort(function (a,b) {
        var left = field === 'mfsp' ? references(a).join(',') : a[field], right = field === 'mfsp' ? references(b).join(',') : b[field];
        var result = field === 'amount' || field === 'pending' ? (number(left) === null ? -Infinity : Number(left)) - (number(right) === null ? -Infinity : Number(right)) : String(left || '').localeCompare(String(right || ''));
        return result * direction || String(a.id).localeCompare(String(b.id));
      });
    }
    function columns() {
      if (state.supplierActivityTab === 'mfsp') { return ['MFSP','First service','Last service','Currency','Service cost','Invoice allocations','Paid allocations','Allocation balance','Status']; }
      if (state.supplierActivityTab === 'invoices') {
        if (view.invoices === 'lines') { return ['Invoice','MFSP','Service date','Service / product','Type','Status','Currency','Line amount']; }
        if (view.invoices === 'portions') { return ['Invoice','MFSP','Settlement','Invoice date','Type','Status','Source','Currency','Attributed amount']; }
        return ['Invoice','Type','Invoice date','Payment date','Status','MFSPs','Document total','Document paid','Document pending'];
      }
      if (view.payments === 'allocations') { return ['Payment','Invoice','MFSP','Settlement','Payment date','Allocation date','Type','Status','Currency','Applied amount']; }
      return ['Payment','Payment date','Type','Status','MFSPs','Payment account','Currency','Payment total',filters.mfsp.trim() ? 'Applied to selected MFSPs' : 'Applied to this supplier','Letter'];
    }
    function cells(row) {
      if (state.supplierActivityTab === 'mfsp') { return ['<div class="supplier-mfsp-booking-cell"><span class="supplier-mfsp-booking-reference">' + mfspLinks(row) + '</span><button type="button" class="supplier-mfsp-details-action" data-mfsp-group="' + esc(row.id) + '" aria-label="View allocations for ' + esc(row.mfsp) + '" title="View allocation details"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="M8 9h8M8 13h5M8 17h3"/></svg><span>Details</span></button></div>', esc(date(row.date)), esc(date(row.end)), esc(row.currency || 'Unknown'), esc(money(row.cost,row.currency)), esc(money(row.amount,row.currency)), esc(money(row.paid,row.currency)), esc(money(row.pending,row.currency)), '<span class="supplier-mfsp-status ' + (row.status === 'Review required' || row.status === 'Unavailable' ? 'is-review' : row.status === 'Settled' ? 'is-settled' : 'is-neutral') + '">' + esc(row.status) + '</span>']; }
      var invoice = button(row.invoice, 'invoice', row.invoiceId), payment = button(row.payment, 'payment', row.paymentId);
      if (state.supplierActivityTab === 'invoices') {
        if (view.invoices === 'lines') { return [invoice, mfspLinks(row), esc(date(row.date)), esc(row.description), esc(row.type), esc(row.status), esc(row.currency || 'Unknown'), esc(money(row.amount,row.currency))]; }
        if (view.invoices === 'portions') { return [invoice, mfspLinks(row), esc(row.settlement || '—'), esc(date(row.date)), esc(row.type), esc(row.status), esc(row.source), esc(row.currency || 'Unknown'), esc(money(row.amount,row.currency))]; }
        return [invoice, esc(row.type), esc(date(row.date)), row.paymentDates.length ? row.paymentDates.map(function (value) { return esc(date(value)); }).join('<br>') : esc(date('')), esc(row.status), mfspLinks(row), esc(money(row.amount,row.currency)), esc(money(row.paid,row.currency)), esc(money(row.pending,row.currency))];
      }
      if (view.payments === 'allocations') { return [payment, invoice, mfspLinks(row), esc(row.settlement || '—'), esc(date(row.date)), esc(date(row.allocationDate)), esc(row.type), esc(row.status), esc(row.currency || 'Unknown'), esc(money(row.amount,row.currency))]; }
      return [payment, esc(date(row.date)), esc(row.type), esc(row.status), mfspLinks(row), esc(row.account), esc(row.currency || 'Unknown'), esc(money(row.amount,row.currency)), esc(money(row.applied,row.currency)), button('Payment letter','letter',row.paymentId)];
    }
    function columnStyle(label) {
      if (label === 'Service cost') { return { tone: 'cost', help: 'Stored settlement cost; reference only', sub: 'Settlement reference' }; }
      if (['Invoice allocations','Attributed amount','Document total','Line amount'].includes(label)) { return { tone: 'invoice', help: label === 'Invoice allocations' ? 'Invoice amounts assigned to this MFSP through settlements; header association when no split exists' : 'Invoice amount in this view', sub: label === 'Invoice allocations' ? 'Invoice → MFSP' : '' }; }
      if (['Paid allocations','Applied amount','Applied to this supplier','Applied to selected MFSPs','Document paid'].includes(label)) { return { tone: 'payment', help: label === 'Paid allocations' ? 'Payment allocations assigned to this MFSP, only Paid/Reconciled payments' : 'Payment amount applied in this view', sub: label === 'Paid allocations' ? 'Paid / Reconciled only' : '' }; }
      if (['Allocation balance','Document pending'].includes(label)) { return { tone: 'balance', help: 'Invoice allocations minus paid allocations; this is not service cost minus payments', sub: label === 'Allocation balance' ? 'Invoice − paid' : '' }; }
      return { tone: '', help: '', sub: '' };
    }
    function table(headers, rows) {
      return '<div class="table-wrap"><table class="results-table"><thead><tr>' + headers.map(function (label) {
        var style = columnStyle(label);
        return '<th scope="col"' + (style.tone ? ' class="supplier-mfsp-column-' + style.tone + '" title="' + esc(style.help) + '"' : '') + '>' + esc(label) + (style.sub ? '<small>' + esc(style.sub) + '</small>' : '') + '</th>';
      }).join('') + '</tr></thead><tbody>' + rows.map(function (values) { return '<tr>' + values.map(function (value,i) { var style = columnStyle(headers[i]); return '<td' + (style.tone ? ' class="supplier-mfsp-column-' + style.tone + '"' : '') + '>' + value + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
    }
    function renderControls(model) {
      var tab = state.supplierActivityTab, selected = tab === 'invoices' ? view.invoices : view.payments;
      var options = tab === 'invoices' ? [['documents','Documents'],['lines','Lines'],['portions','Allocations by MFSP']] : [['payments','Payments'],['allocations','Allocations']];
      var selector = controls.querySelector('[data-mfsp-view]');
      selector.parentElement.hidden = tab === 'mfsp';
      controls.querySelector('[data-mfsp-filter="booking"]').parentElement.hidden = tab !== 'mfsp';
      var signature = JSON.stringify(options);
      if (selector.dataset.options !== signature) { selector.innerHTML = options.map(function (option) { return '<option value="' + option[0] + '">' + option[1] + '</option>'; }).join(''); selector.dataset.options = signature; }
      selector.value = selected;
      controls.querySelector('[data-mfsp-sort]').value = sort;
      ['mfsp','booking','search','from','to'].forEach(function (key) { var input = controls.querySelector('[data-mfsp-filter="' + key + '"]'); if (input.value !== filters[key]) { input.value = filters[key]; } });
      var status = controls.querySelector('[data-mfsp-filter="status"]');
      var statuses = Array.from(new Set(rowsFor(model).map(function (row) { return row.status; }).filter(Boolean))).sort();
      if (filters.status && !statuses.includes(filters.status)) { statuses.push(filters.status); }
      var markup = '<option value="">All statuses</option>' + statuses.map(function (value) { return '<option>' + esc(value) + '</option>'; }).join('');
      if (status.innerHTML !== markup) { status.innerHTML = markup; }
      status.value = filters.status;
    }
    function groupDetail(w, group) {
      var key = group.id, services = w.groupServices && w.groupServices[key];
      var markup = '<section class="supplier-mfsp-drilldown">';
      markup += '<h4>Settlements</h4>' + table(['Settlement','Service cost','First service','Last service'], group.settlements.map(function (row) { return [esc(row.Name), esc(money(row.Total_Service_Cost, row.Currency)), esc(date(row.First_Service_Date)), esc(date(row.Last_Service_Date))]; }));
      markup += '<h4>Services</h4>';
      if (!services) { markup += '<button type="button" class="button secondary" data-mfsp-services="' + esc(key) + '">Load services</button>'; }
      else if (services.loading) { markup += loading('Loading services…'); }
      else if (services.error) { markup += '<p role="alert">Could not load services.</p><button type="button" class="button secondary" data-mfsp-services="' + esc(key) + '">Retry</button>'; }
      else { markup += services.rows.length ? table(['Service','Date'], services.rows.slice(0, services.limit).map(function (row) { return [esc(row.Product_Description || row.Name), esc(date(row.Service_Date))]; })) : '<p>No linked services.</p>'; if (services.rows.length > services.limit) { markup += button('Load more services', 'services-more', key); } }
      ['portions','allocations'].forEach(function (kind) {
        var detailLimit = limits[key + ':' + kind] || 50;
        var headers = kind === 'portions' ? ['Invoice','Attributed amount','Status','Source'] : ['Payment','Invoice','Date','Applied amount','Status'];
        var values = group[kind].slice(0,detailLimit).map(function (row) { return kind === 'portions' ? [button(row.invoice,'invoice',row.invoiceId),esc(money(row.amount,row.currency)),esc(row.status),esc(row.source)] : [button(row.payment,'payment',row.paymentId),button(row.invoice,'invoice',row.invoiceId),esc(date(row.date)),esc(money(row.amount,row.currency)),esc(row.status)]; });
        markup += '<h4>' + (kind === 'portions' ? 'Invoices' : 'Payment allocations') + '</h4>' + (values.length ? table(headers,values) : '<p>No linked records.</p>');
        if (group[kind].length > detailLimit) { markup += button('Load 50 more','drill-more',key + ':' + kind); }
      });
      return markup + '</section>';
    }
    function loading(label) { return '<div class="supplier-mfsp-loading" role="status"><span class="inline-feedback-spinner widget-loading-spinner" aria-hidden="true"></span><span>' + esc(label) + '</span></div>'; }
    function updateContent(markup) {
      if (content._mfspMarkup === markup) { return; }
      content.innerHTML = markup; content._mfspMarkup = markup;
    }
    function render() {
      var w = current(), tab = state.supplierActivityTab, model = modelFor(w);
      renderPopup(w,model); scheduleResize();
      root.hidden = !state.supplier;
      for (var key of ['supplierInvoicesEmpty','supplierPaymentsEmpty','supplierInvoicesTableWrap','supplierPaymentsTableWrap','supplierHistoryPagination','supplierExportInvoices','supplierExportPayments','supplierActivityStats','supplierActivityCount']) {
        if (deps.elements[key]) { deps.elements[key].hidden = true; }
      }
      ['mfsp','invoices','payments'].forEach(function (value) {
        var node = deps.document.getElementById('supplier-related-tab-' + value);
        if (!node) { return; }
        node.classList.toggle('is-active', tab === value); node.setAttribute('aria-selected', String(tab === value)); node.tabIndex = tab === value ? 0 : -1;
        node.setAttribute('role','tab'); node.setAttribute('aria-controls','supplier-mfsp-workspace');
      });
      renderControls(model);
      if (!state.supplier) { updateContent(''); return; }
      var needed = part(), busy = Boolean(w.pending[needed]);
      root.setAttribute('aria-busy', String(busy));
      root.setAttribute('role','tabpanel'); root.setAttribute('aria-labelledby','supplier-related-tab-' + tab);
      var exportButton = controls.querySelector('[data-mfsp-export]');
      exportButton.disabled = busy || !w.parts[needed] || Boolean(w.errors[needed]);
      if (busy) { updateContent(loading('Loading supplier history · ' + w.loadedRows + ' records read…')); return; }
      if (w.errors[needed]) { updateContent('<div class="empty-state" role="alert">' + esc(w.errors[needed]) + '<button type="button" class="button secondary" data-mfsp-retry>Retry</button></div>'); return; }
      if (!w.parts[needed]) { updateContent('<div class="empty-state supplier-mfsp-load-state"><button type="button" class="button primary" data-mfsp-retry>' + (tab === 'invoices' ? 'Load invoices' : tab === 'mfsp' ? 'Load allocations' : 'Load payments') + '</button></div>'); return; }
      var rows = filteredRows(model);
      var viewKey = tab + ':' + (view[tab] || ''), limit = limits[viewKey] || 50;
      var info = tab === 'mfsp' ? 'Allocations by MFSP: invoice amounts assigned to each trip, confirmed payment allocations and their remaining balance. Service cost is a separate reference. Dates filter the first service date.' :
        tab === 'invoices' && view.invoices === 'documents' ? 'Document totals cover the whole invoice. Use Allocations by MFSP for attributed amounts.' :
        tab === 'invoices' && view.invoices === 'lines' ? 'Service line amounts are separate from financial invoice allocations.' :
        tab === 'payments' && view.payments === 'payments' ? 'Payment total covers the whole payment. Applied to this supplier includes its allocations.' : 'Amounts follow the recorded allocation; no automatic distribution between MFSPs.';
      var markup = '<p class="supplier-mfsp-note">' + esc(info) + '</p><p role="status">' + rows.length + ' matching records · ' + Math.min(limit,rows.length) + ' shown</p>';
      if (model.issues.length) {
        markup = '<aside class="supplier-mfsp-issues" role="status"><p>Some allocation links need review. Available invoices and payments are shown. Affected MFSP totals and balances remain unavailable.</p>' +
          '<details><summary>Review ' + model.issues.length + ' incomplete allocation links</summary>' +
          table(['Allocation','MFSP','Settlement','Issue','Recorded amount (unverified)'], model.issues.slice(0,50).map(function (issue) {
            return [esc(issue.id), mfspLinks(issue), esc(issue.settlement || issue.settlementId || '—'), esc(issue.source), esc(money(issue.recordedAmount,issue.currency))];
          })) + (model.issues.length > 50 ? '<p>Showing the first 50 incomplete links.</p>' : '') + '</details></aside>' + markup;
      }
      if (rows.length) { markup += table(columns(), rows.slice(0,limit).map(cells)); }
      else { markup += '<div class="empty-state">No records match these filters.</div>'; }
      if (rows.length > limit) { markup += '<button type="button" class="button secondary" data-mfsp-more>Load 50 more</button>'; }
      // Group totals stay attached to their MFSP and currency. No mixed-currency grand total.
      if (tab !== 'mfsp' && (tab !== 'invoices' || view.invoices !== 'documents')) {
        var currencies = Array.from(new Set(rows.map(function (row) { return row.currency; })));
        markup += '<div class="supplier-mfsp-totals">' + currencies.map(function (currency) {
          var items = rows.filter(function (row) { return row.currency === currency; });
          var field = tab === 'payments' && view.payments === 'payments' ? 'applied' : 'amount';
          return '<span>Filtered ' + (field === 'applied' ? 'supplier allocations' : 'amount') + ': <strong>' + esc(money(currency ? sum(items,field) : null,currency)) + '</strong></span>';
        }).join('') + '</div>';
      }
      // Other widget panels also call renderAll. Keep the existing buttons and
      // scroll containers alive when this view has not changed (dialog return focus).
      if (content._mfspMarkup === markup) { return; }
      var scrolls = Array.from(content.querySelectorAll('.table-wrap')).map(function (node) { return { top: node.scrollTop, left: node.scrollLeft }; });
      var focused = deps.document.activeElement, focusType, focusValue;
      if (focused && content.contains(focused)) {
        ['group','invoice','payment','services','services-more','more','drill-more','letter'].some(function (type) { if (focused.hasAttribute('data-mfsp-' + type)) { focusType = type; focusValue = focused.getAttribute('data-mfsp-' + type); return true; } return false; });
      }
      updateContent(markup);
      Array.from(content.querySelectorAll('.table-wrap')).forEach(function (node,i) { if (scrolls[i]) { node.scrollTop = scrolls[i].top; node.scrollLeft = scrolls[i].left; } });
      if (focusType) { var target = Array.from(content.querySelectorAll('[data-mfsp-' + focusType + ']')).find(function (node) { return node.getAttribute('data-mfsp-' + focusType) === focusValue; }); if (target) { target.focus({ preventScroll: true }); } }
    }
    root.addEventListener('input', function (event) {
      var key = event.target.getAttribute('data-mfsp-filter');
      if (key && filters[key] !== event.target.value) { filters[key] = event.target.value; limits = {}; render(); }
    });
    root.addEventListener('change', function (event) {
      if (event.target.hasAttribute('data-mfsp-view')) { view[state.supplierActivityTab] = event.target.value; limits = {}; render(); }
      if (event.target.hasAttribute('data-mfsp-sort')) { sort = event.target.value; limits = {}; render(); }
      var key = event.target.getAttribute('data-mfsp-filter'); if (key && filters[key] !== event.target.value) { filters[key] = event.target.value; limits = {}; render(); }
    });
    async function onWorkspaceClick(event) {
      var target = event.target.closest('button'); if (!target) { return; }
      var w = current();
      if (target.hasAttribute('data-mfsp-close')) { closePopup(); return; }
      if (target.hasAttribute('data-mfsp-retry')) { activate(state.supplierActivityTab); }
      if (target.hasAttribute('data-mfsp-refresh')) { invalidate(); }
      if (target.hasAttribute('data-mfsp-clear')) { filters = { mfsp: '', booking: '', search: '', from: '', to: '', status: '' }; limits = {}; render(); }
      if (target.hasAttribute('data-mfsp-more')) { var key = state.supplierActivityTab + ':' + (view[state.supplierActivityTab] || ''); limits[key] = (limits[key] || 50) + 50; render(); }
      if (target.hasAttribute('data-mfsp-drill-more')) { var drillKey = target.getAttribute('data-mfsp-drill-more'); limits[drillKey] = (limits[drillKey] || 50) + 50; render(); }
      if (target.hasAttribute('data-mfsp-group')) { popupOpener = target; openGroup = target.getAttribute('data-mfsp-group'); render(); }
      if (target.hasAttribute('data-mfsp-invoice') || target.hasAttribute('data-mfsp-payment')) {
        var type = target.hasAttribute('data-mfsp-invoice') ? 'invoice' : 'payment'; if (popup.open) { closePopup(); } deps.openDetail(type, target.getAttribute('data-mfsp-' + type));
      }
      if (target.hasAttribute('data-mfsp-letter')) { deps.openLetter(target.getAttribute('data-mfsp-letter')); }
      if (target.hasAttribute('data-mfsp-services-more')) { var entry = w.groupServices[target.getAttribute('data-mfsp-services-more')]; entry.limit += 50; render(); }
      if (target.hasAttribute('data-mfsp-services')) {
        var serviceKey = target.getAttribute('data-mfsp-services'), group = modelFor(w).summaries.find(function (row) { return row.id === serviceKey; });
        if (!group) { return; }
        w.groupServices = w.groupServices || {}; if (w.groupServices[serviceKey] && w.groupServices[serviceKey].loading) { return; }
        var entryState = w.groupServices[serviceKey] = { loading: true, limit: 50 }; render();
        try { entryState.rows = await read(w,'Booking_Services','Supplier_Settlement',group.settlements.map(function (row) { return id(row.id); })); }
        catch (error) { entryState.error = true; }
        finally { entryState.loading = false; if (valid(w)) { render(); } }
      }
      if (target.hasAttribute('data-mfsp-export')) {
        if (!w.parts[part()] || w.pending[part()] || w.errors[part()]) { return; }
        var rows = filteredRows(modelFor(w));
        deps.exportRows(columns(), rows.map(function (row) { return cells(row).map(function (html) { var element = deps.document.createElement('span'); element.innerHTML = html; element.querySelectorAll('[data-mfsp-group], .supplier-mfsp-booking-link span').forEach(function (node) { node.remove(); }); return element.textContent; }); }), state.supplierActivityTab);
      }
    }
    root.addEventListener('click', onWorkspaceClick);
    popup.addEventListener('click', onWorkspaceClick);
    popup.addEventListener('cancel', function (event) { event.preventDefault(); closePopup(); });
    popup.addEventListener('click', function (event) {
      if (event.target !== popup) { return; }
      var bounds = popup.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) { closePopup(); }
    });
    return { activate: activate, render: render, invalidate: invalidate, describeAllocation: function (allocation) {
      var known = modelFor(current()).allocations.find(function (row) { return row.id === id(allocation.id); });
      if (known) { allocation._supplierMfsp = known.mfsp; allocation._supplierSignedAmount = known.amount; }
    }, describeLine: function (line) {
      var known = modelFor(current()).lines.find(function (row) { return row.id === id(line.id); });
      if (known) { line._supplierMfsp = known.mfsp; }
    } };
  };
}(window));
