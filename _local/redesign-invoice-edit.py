from pathlib import Path
p=Path('app/scripts/invoice-edit.js')
s=p.read_text(encoding='utf-8')
start=s.index("        var html = '<fieldset>")
end=s.index('\n      } catch (error)', start)
s=s[:start]+r'''
        var html = '<aside class="supplier-invoice-context" data-edit-context>' + contextMarkup() + '</aside><div class="supplier-invoice-editor"><fieldset>';
        html += '<section><h3>Invoice details</h3><div class="invoice-document-grid">';
        html += '<label class="field"><span>Invoice Type' + star + '</span><select name="Invoice_Type" required><option value="">Select type</option>' + ["Proforma", "Final Invoice", "Tickets", "Commission"].map(function (v) { return '<option' + (invoice.Invoice_Type === v ? ' selected' : '') + '>' + v + '</option>'; }).join("") + '</select></label>';
        html += '<label class="field"><span>Invoice Number' + star + '</span><input name="Name" required maxlength="120" value="' + esc(invoice.Name || "") + '"></label><label class="field"><span>Invoice Date' + star + '</span><input name="Invoice_Date" type="date" required value="' + esc(invoice.Invoice_Date || "") + '"></label></div></section>';
        html += '<section><h3>Amounts &amp; taxes</h3><div class="invoice-create-main-amounts-grid">' + amount("Invoice_Amount_Excl_VAT", "Invoice Amount Excl VAT") + '<label class="field"><span>Invoice Amount Incl VAT</span><input data-edit-gross readonly aria-readonly="true"></label>' + amount("Reimbursable_Expense", "Reimbursable Expense") + '</div>';
        html += '<div class="invoice-create-tax-grid">' + tax("VAT_percentage", "VAT %", "vat_reviewed") + tax("IRPF_percentage", "IRPF %", "irpf_reviewed") + '</div>';
        var hasAdditional = amountFields.some(function (f) { return f[0].indexOf("Additional_") === 0 && Number(invoice[f[0]]) !== 0 && Number.isFinite(Number(invoice[f[0]])); });
        html += '<details class="edit-additional"' + (hasAdditional ? ' open' : '') + '><summary>Add additional VAT / IRPF</summary><div class="invoice-create-tax-grid">' + amount("Additional_Amount_Excl_VAT", "Additional Amount Excl VAT") + '<label class="field"><span>Additional Amount Incl VAT</span><input data-edit-extra-gross readonly></label>' + tax("Additional_VAT_percentage", "Additional VAT %", "additional_vat_reviewed") + tax("Additional_IRPF_percentage", "Additional IRPF %", "additional_irpf_reviewed") + '</div></details>';
        html += '<div class="invoice-create-calculated-grid">' + readonly("VAT Amount", 'data-result="vat"') + readonly("IRPF Amount", 'data-result="irpf"') + readonly("Additional VAT Amount", 'data-result="additional-vat"') + readonly("Additional IRPF Amount", 'data-result="additional-irpf"') + readonly("Invoice Total", 'data-result="invoice"') + readonly("Total Payable Amount", 'data-result="payable"') + '</div>';
        html += '<div class="invoice-edit-summary"><span>Previous payable<strong>' + money(invoice.Total_Payable_Amount) + '</strong></span><span class="edit-emphasis">New payable<strong data-edit-total></strong></span><span>Paid<strong>' + money(context.paid) + '</strong></span><span class="edit-emphasis">New pending<strong data-edit-pending></strong></span></div></section>';
        html += '<section><h3>Settlement allocations</h3><table class="edit-allocations"><thead><tr><th>Settlement</th><th>Allocated amount</th></tr></thead><tbody>';
        Object.keys(context.settlements).forEach(function (sid) {
          var settlement = context.settlements[sid], split = context.splits.find(function (r) { return String(r.Vendor_Settlement.id) === sid; });
          html += '<tr><td><strong>' + esc(settlement.Name || sid) + '</strong><small>' + esc(settlement.Booking && settlement.Booking.name || "") + '</small></td><td><input class="invoice-create-allocation-input" type="number" step="0.01" min="0.01" required' + (Object.keys(context.settlements).length === 1 ? ' readonly' : '') + ' aria-label="Allocation for ' + esc(settlement.Name || sid) + '" data-edit-allocation="' + sid + '" value="' + Number(split ? split.Allocated_Amount : invoice.Total_Payable_Amount).toFixed(2) + '"></td></tr>';
        });
        html += '</tbody></table><div class="invoice-create-allocation-totals"><span>Allocated <strong data-edit-allocated></strong></span><span>Remaining <strong data-edit-remaining></strong></span></div><label class="inline-review-toggle edit-excess"><input type="checkbox" name="confirm_excess"><span>Allow allocations above the settlement service cost</span></label></section>';
        html += '<section><h3>Invoice file' + star + '</h3><ul class="edit-saved-files">' + (invoice.Invoice_File || []).map(function (f, index) { return '<li><span><small>Saved document</small>' + esc(f.File_Name__s || f.File_Name || f.file_Name || f.name || "Invoice document") + '</span><button type="button" class="button secondary" data-edit-download="' + index + '" title="Download saved document" aria-label="Download ' + esc(f.File_Name__s || f.File_Name || "saved document") + '">Download</button></li>'; }).join("") + '</ul>';
        html += '<div class="invoice-create-file-strip" data-edit-drop><span class="edit-file-icon" aria-hidden="true">↥</span><span><small>New document</small><span data-edit-file-name>Drop a corrected document here</span></span><input name="file" type="file" hidden aria-label="Corrected invoice document"><button type="button" class="button secondary invoice-create-file-picker-button" data-edit-file>Choose file</button></div></section>';
        html += '<section><label class="field"><span>Reason for correction' + star + '</span><textarea name="reason" required maxlength="500" rows="2"></textarea></label></section></fieldset></div>';
        dialog.querySelector("[data-edit-body]").className = "supplier-invoice-layout";
        dialog.querySelector("[data-edit-body]").innerHTML = html; message(""); updateTotals(); lock(false); field("Name").focus();
        loadSettlementContext();
''' + s[end:]
p.write_text(s,encoding='utf-8')
css=Path('app/styles/supplier-invoice.css')
c=css.read_text(encoding='utf-8')
c=c[:c.index('.invoice-edit-dialog {')]
c=c.replace('#invoice-create-panel.supplier-invoice-single', ':is(#invoice-create-panel.supplier-invoice-single, .invoice-edit-dialog)')
css.write_text(c,encoding='utf-8')
