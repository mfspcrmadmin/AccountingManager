from pathlib import Path
import re
p=Path('app/widget.html');s=p.read_text(encoding='utf-8')
a=s.index('<div class="card-purchase-workflow-modal" data-prepayment-workflow');b=s.index('<div class="pagination-bar" data-prepayments-pager',a)
h=s[a:b]
h=h.replace('<form class="prepayment-workflow-form"','<form id="prepayment-register-form" class="prepayment-workflow-form"')
allocated=re.search(r'<label class="field"><span>Amount of this prepayment[\s\S]*?</label>',h).group()
h=h.replace(allocated,'<h4 class="prepayment-form-heading">Invoice</h4>')
allocated=allocated.replace('Amount of this prepayment applied to the invoice','Amount applied').replace('<span>Amount applied</span>','<span title="Amount of this prepayment applied to the invoice">Amount applied</span>')
pos=h.index('                      </fieldset>\n                      <fieldset',h.index('data-prepayment-workflow-new-invoice'))
h=h[:pos]+ '<section class="prepayment-allocation-group"><h4>Prepayment allocation</h4>'+allocated+'<p data-prepayment-workflow-available class="prepayment-secondary"></p></section>\n'+h[pos:]
h=h.replace('<label class="field"><span>Invoice total incl. VAT', '<h4 class="prepayment-form-heading">Amounts &amp; taxes</h4><label class="field"><span>Invoice total incl. VAT')
for key in ['amount','allocated','irpf-amount','total-payable']:
 pattern=r'(<input\b[^>]*data-prepayment-workflow-'+key+r'\b[^>]*>)'
 h=re.sub(pattern,r'<div class="prepayment-money-control">\1<span data-prepayment-money-unit aria-hidden="true"></span></div>',h)
for key in ['irpf-amount','total-payable']:
 h=h.replace('data-prepayment-workflow-'+key+' readonly','data-prepayment-workflow-'+key+' readonly tabindex="-1" class="prepayment-calculated"')
start=h.index('<div class="inline-actions card-purchase-workflow-actions">');end=h.index('</div>',start)+6
footer=h[start:end].replace('<div class="inline-actions card-purchase-workflow-actions">','<footer class="prepayment-fixed-footer"><button type="button" class="button secondary" data-prepayment-workflow-close>Cancel</button>').replace('</div>','</footer>').replace('type="submit"','type="submit" form="prepayment-register-form"')
h=h[:start]+h[end:];h=h.replace('                </aside>',footer+'\n                </aside>')
h=h.replace('<span>Associated services</span><button','<span>Associated services</span><span data-prepayment-workflow-service-count class="prepayment-service-count"></span><button')
s=s[:a]+h+s[b:];p.write_text(s,encoding='utf-8')
p=Path('app/scripts/prepayment-workflow.js');s=p.read_text(encoding='utf-8')
s=s.replace("(item[2] ? ' invoice-create-summary-item-highlight' : '')","(item[2] && item[1] != null ? ' invoice-create-summary-item-highlight' : '')")
s=s.replace("item[1] == null ? 'Not provided'", "item[1] == null ? '<span class=\"prepayment-missing\" tabindex=\"0\" title=\"Amount unavailable in CRM\" aria-label=\"Amount unavailable in CRM\">—</span>'")
s=s.replace('container.textContent = "Loading settlement...";', 'container.innerHTML = \'<p class="prepayment-loading" role="status">Loading settlement…</p>\';')
s=s.replace('container.textContent = "Could not load settlement. " + (error.message || "Please retry.");','container.innerHTML = \'<div role="alert" class="prepayment-local-error"><p>Could not load settlement.</p><details><summary>Details</summary><p>\' + esc(error.message || "Please retry.") + \'</p></details><button type="button" class="button secondary" data-prepayment-totals-retry>Retry</button></div>\';')
insert=s.index('    function setBusy(value)')
s=s[:insert]+'''    if (find("settlement-summary")) find("settlement-summary").addEventListener("click", function (event) { if (event.target.closest("[data-prepayment-totals-retry]")) renderSettlement(); });
    function shortDate(value) { var m = String(value || '').match(/^(\\d{4})-(\\d{2})-(\\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : value || '—'; }
'''+s[insert:]
start=s.index('      find("context").innerHTML');end=s.index('      var formatAllocation',start)
s=s[:start]+'''      var displayMoney = new Intl.NumberFormat("en-GB", {style:"currency", currency:currency(p)});
      modal.querySelectorAll('[data-prepayment-money-unit]').forEach(function (node) { node.textContent = currency(p); });
      find("available").textContent = Number.isFinite(ctx.allocations.remaining) ? 'Available: ' + displayMoney.format(ctx.allocations.remaining) : '';
      find("context").innerHTML = '<div class="prepayment-context-heading"><strong>' + esc(label(r.Supplier)) + (ns.supplierAccountingInfo ? ns.supplierAccountingInfo.infoHtml(id(r.Supplier)) : '') + '</strong><strong class="prepayment-context-amount">' + esc(p.Amount == null || p.Amount === '' ? '—' : displayMoney.format(Number(p.Amount))) + '</strong></div><p class="prepayment-context-references">' + esc(p.Name || '—') + '<br>' + esc(r.MFSP_Reference || label(r.Booking)) + '</p><dl>' + [
        ['Accounting status', esc(p.Accounting_Status || 'Pending invoice'), 'prepayment-context-status'],
        ['Bank payment requested', p.Bank_Payment_Requested === true ? 'Requested' : 'Not requested'],
        ['Bank receipt needed', p.Bank_Receipt_Needed === true ? 'Needed' : 'Not needed'],
        ['Due date', esc(shortDate(p.Due_Date))], ['Payment', recordLink(PAYMENTS,payment)],
        ['Reported by', esc(r.Requested_By_2 || '—'), 'prepayment-reported-by'],
        ['Observations', esc(p.Observations || r.Observations || '—'), 'prepayment-observations']
      ].map(function (item) { return '<div class="' + (item[2] || '') + '"><dt>' + item[0] + '</dt><dd>' + item[1] + '</dd></div>'; }).join('') + '</dl>';
'''+s[end:]
s=s.replace("'</ul><p>Allocated: ' + esc(formatAllocation.format(ctx.allocations.allocated)) + ' &middot; Remaining: ' + esc(formatAllocation.format(ctx.allocations.remaining)) + '</p>'", "'</ul>' + (!ctx.allocations.rows.length ? '<p class=\"prepayment-secondary\">No associated invoices.</p>' : '') + '<dl class=\"prepayment-allocation-metrics\"><div><dt>Allocated</dt><dd>' + esc(formatAllocation.format(ctx.allocations.allocated)) + '</dd></div><div><dt>Remaining</dt><dd>' + esc(formatAllocation.format(ctx.allocations.remaining)) + '</dd></div></dl>'")
old="'<button class=\"card-purchase-file\" type=\"button\" data-prepayment-file=\"' + index"
# Keep the delegated preview target and accessible filename; add file and eye icons.
s=s.replace("'<span>' + esc(file.name)","'<span>' + esc(file.name)")
s=s.replace("'<button class=\"card-purchase-file\"", "'<button class=\"card-purchase-file prepayment-document-row\"")
s=s.replace("'><span>' + esc(file.name) + '</span><span class=\"prepayment-preview-action\">Preview</span></button>'", "'><span>' + esc(file.name) + '</span><span class=\"prepayment-preview-action\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" aria-hidden=\"true\"><path d=\"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg></span></button>'")
# The entire document row remains the existing preview action; its title contains the full filename.
start=s.index("          return '<div class=\"prepayment-service-date")
end=s.index('\n    }',start)
s=s[:start]+'''          return '<div class="prepayment-service-description"><strong>' + esc(record.Product_Description || record.Name || 'Service') + '</strong><span>' + esc(shortDate(serviceDate)) + '</span></div><div class="prepayment-service-price"><span>Total purchase price</span><strong>' + esc(price) + '</strong></div>';'''+s[end:]
s=s.replace("        container.innerHTML = '<p class=\"prepayment-services-total\">", "        if (find('service-count')) find('service-count').textContent = result.records.length + ' services';\n        container.innerHTML = '<p class=\"prepayment-services-total\">")
s=s.replace('esc(payment.Payment_Date || "—")','esc(shortDate(payment.Payment_Date))')
p.write_text(s,encoding='utf-8')
