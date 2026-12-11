from pathlib import Path
p=Path('app/scripts/operations.js');s=p.read_text(encoding='utf-8')
start=s.index("workflowContext.innerHTML = '<dl>'",s.index('function openWorkflow'))
end=s.index('workflowInvoiceFields.hidden',start)
s=s[:start]+'workflowContext.innerHTML = cardReadingContext(purchase, contextItems, documents); '+s[end:]
insert=s.index('  function openWorkflow')
helper='''  function cardReadingContext(purchase, contextItems, documents) {
    var eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
    var fileIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 3h8l4 4v14H6V3Z M14 3v5h4"/></svg>';
    var items = contextItems.filter(function (item) { return item[0] !== 'Booking'; }).concat([
      ['Transaction type', purchase.Transaction_Type || '—'], ['Accounting status', purchase.Accounting_Status || 'Pending invoice'],
      ['Invoice', purchase.Invoice_Number || lookupName(purchase.Vendor_Invoice) || '—'], ['Payment', lookupName(purchase.Vendor_Payment) || '—']
    ]);
    return '<div class="card-reading-heading"><strong>' + esc(lookupName(purchase.Supplier) || 'Supplier unavailable') + '</strong><strong class="card-reading-amount">' + esc(purchase.Amount == null || purchase.Amount === '' ? '—' : money(purchase.Amount)) + '</strong></div>' +
      '<p class="card-reading-references">' + esc(purchase.Name || 'Reference unavailable') + '<br>' + esc(lookupName(purchase.Booking) || 'Booking unavailable') + '</p>' +
      '<dl class="card-reading-grid">' + items.map(function (item) { return '<div><dt>' + esc(item[0]) + '</dt><dd' + (item[0] === 'Accounting status' ? ' class="card-reading-status"' : '') + '>' + esc(item[1]) + '</dd></div>'; }).join('') + '</dl>' +
      '<section class="card-reading-documents" aria-label="Supporting documents"><h4>Supporting documents</h4>' + (documents.length ? documents.map(function (file, index) {
        return '<div class="card-reading-document">' + fileIcon + '<span title="' + esc(file.name) + '">' + esc(file.name) + '</span><button class="card-reading-preview" type="button" data-card-purchase-workflow-file="' + index + '" title="Preview ' + esc(file.name) + '" aria-label="Preview ' + esc(file.name) + '">' + eye + '</button></div>';
      }).join('') : '<p class="card-reading-empty">No supporting documents.</p>') + '</section>';
  }
'''
s=s[:insert]+helper+s[insert:]
s=s.replace('workflowSettlementSummary.textContent = "Loading settlement...";', 'workflowSettlementSummary.innerHTML = \'<p class="card-reading-loading" role="status">Loading settlement…</p>\';')
s=s.replace("(item[2] ? ' invoice-create-summary-item-highlight' : '')", "(item[2] && item[1] != null ? ' invoice-create-summary-item-highlight' : '')")
s=s.replace("item[1] == null ? 'Not provided'", "item[1] == null ? '<span class=\"card-reading-missing\" tabindex=\"0\" title=\"This amount is not available in CRM\" aria-label=\"Amount unavailable in CRM\">—</span>'")
s=s.replace('workflowSettlementSummary.textContent = "Could not load settlement. " + (error.message || "Reopen the form to retry.");', 'workflowSettlementSummary.innerHTML = \'<div class="card-reading-error" role="alert"><p>Could not load settlement.</p><details><summary>Details</summary><p>\' + esc(error.message || "Please retry.") + \'</p></details><button type="button" class="button secondary" data-card-totals-retry>Retry</button></div>\';')
s=s.replace('  if (workflowSettlement) {', '  if (workflowSettlementSummary) { workflowSettlementSummary.addEventListener("click", function (event) { if (event.target.closest("[data-card-totals-retry]")) { renderCardSettlementSummary(); } }); }\n  if (workflowSettlement) {',1)
start=s.index("    return '<div class=\"prepayment-service-date",s.index('function serviceContent'))
end=s.index('\n  }',start)
s=s[:start]+'''    return '<div class="card-reading-service-name"><strong>' + esc(service.Product_Description || service.Name || 'Service') + '</strong><span>' + esc(date(service.Service_Date)) + '</span></div><div class="prepayment-service-price"><span>Total purchase price</span><strong>' + esc(price == null || price === '' ? '—' : money(price)) + '</strong></div>';'''+s[end:]
s=s.replace('    if (!workflowService) { return; }','    if (!workflowService) { return; }\n    $("card-purchase-services-count").textContent = serviceId ? "1 service" : "0 services";',1)
p.write_text(s,encoding='utf-8')
p=Path('app/widget.html');s=p.read_text(encoding='utf-8');s=s.replace('<summary><span>Associated Service</span><button type="button" id="card-purchase-service-edit"','<summary><span>Associated services</span><span id="card-purchase-services-count" class="card-reading-count">0 services</span><button type="button" id="card-purchase-service-edit"');p.write_text(s,encoding='utf-8')
