# Supplier activity by MFSP

The supplier detail opens **Allocations**, a summary by MFSP. Invoices offers Documents, Lines and Allocations by MFSP; Payments offers Payments and Allocations. Filters persist between views. Dates refer to the displayed row's date (first service date in the MFSP summary, invoice date in Documents/Allocations by MFSP, service date in Lines and payment date in Payments/Allocations).

Financial columns have distinct colors and source labels: grey for service cost, blue for invoice allocations, green for paid allocations and amber for their balance. A cost-only MFSP with no allocations is labelled No allocations. MFSP links open Bookings Manager in a new tab using its WebTab3/widgetparams booking deep-link contract; a separate Details button opens the financial breakdown in a native modal dialog, with summary amounts, services, invoice allocations and payment allocations. Escape, the close button and backdrop dismiss the dialog and restore focus to the row. Opening an invoice/payment from the breakdown closes this dialog before opening the document detail. Unattributed rows and missing booking IDs do not create speculative links.

On desktop, Activity information uses the available viewport height below its actual top position, with a 20px bottom margin. Header resizing and viewport changes update the height. The history remains contained and scrollable; the popup has its own bounded scroll area.

Financial amounts use distinct sources:

- Service cost: `Supplier_Settlements.Total_Service_Cost`, as stored; this screen does not recalculate it.
- Invoice attribution: active `Inv_Set_Allocations` records, falling back to the invoice's stored header association only when there are no active splits. Any difference between the document total and its active splits remains Unattributed.
- Service lines: `Supplier_Invoice_Lines` and their linked services. Line amounts are not substituted for financial invoice attribution.
- Paid: actual `Supplier_Pay_Allocations` whose payment is Paid/Reconciled. No proportional distribution is inferred from invoice splits. These figures can differ from legacy settlement totals that distribute payments proportionally.
- Balance to pay: attributed invoice amount minus confirmed payment allocations. Cancelled, rejected, discarded, draft and incomplete registrations do not contribute to invoiced totals. Document and allocation views retain their statuses for inspection.

Credit notes and supplier refunds reduce amounts once, regardless of the stored sign. Missing amounts/statuses and unknown summary currencies remain unavailable. Currencies have separate MFSP rows and totals. Shared payment totals and amounts allocated to the current supplier are separate; an MFSP filter further narrows the latter.

The selected supplier's complete history is read in pages of 50, with progress feedback, before financial summaries or filtered results appear. Related IDs are fetched in batches of 40. Only the displayed table renders 50 rows initially. Search, filters and export use all matching history rather than just rendered rows. Invoices can be used without loading payments; the MFSP summary needs both. Unbilled services are fetched on demand from a group's settlements.

Reads are scoped to the supplier, coalesced, and discarded when its workspace changes. Refresh invalidates cached financial reads while retaining filters. Errors provide retry and never present a partial financial summary as complete. No CRM records or functions are changed by these views.

Incomplete invoice/payment links do not block the available history. A review panel identifies the allocation, MFSP, settlement and recorded amount. Only the affected MFSP financial totals remain unavailable. Missing invoice lookups are rechecked on the original allocation record when omitted from a query projection; explicit nulls remain visible as incomplete links. Transport/pagination errors still fail the read rather than present a truncated history.

Validation (no screenshots or preview artifacts):

```powershell
node --test tests/supplier-mfsp.test.js
node tests/supplier-mfsp.browser.cjs
```
