# Payment allocation API optimization — 9 December 2026

## Published CRM changes

The published CRM functions were fetched before editing, updated through CRM,
and fetched again after publication. No deployed function source is stored in
this project. No widget source or package change is required for these helpers.

| API name | CRM function ID | Change |
| --- | --- | --- |
| `supplierinvoiceedit_payments` | `616617000174613062` | Index and reuse allocation records freshly hydrated by `supplierInvoiceEdit_read` during the current validation pass. Reject missing or duplicate record/snapshot IDs. |
| `rebuildsuppliersettlementtotals` | `616617000163724050` | Query allocations for groups of up to 20 invoices. Reuse complete payment-allocation responses, invoice snapshots and payment headers only inside the current invocation. |
| `supplierinvoice_edit` | `616617000174359025` | Combine settlement IDs for an unbatched correction so one rebuild invocation can reuse reads. Keep resumable batches at one settlement per invocation. |

Accounting Manager calls `supplierinvoice_register` for registration and also
dispatches invoice editing through it. Registration already passes a combined
settlement scope to the rebuild. Other callers of the shared rebuild also benefit.

## Safety and limits

- The payment reader still hydrates individual records from CRM. Records are
  reused within one validation pass, never between preview, apply, verify or resume.
- Final apply reads, Modified_Time versions and conditional writers remain intact.
- No changes to invoice/payment deduplication, registration keys or recovery logic.
- Grouped allocation results are used only when the page is complete and has
  fewer than 200 records. Unknown parents, incomplete rows and duplicate IDs fail
  closed. Empty complete lists are cached too.
- Full pages or `more_records: true` use the original per-invoice pagination,
  preserving its 25-page boundary. A dense group therefore costs one additional
  probe query; savings depend on invoice/allocation distribution.
- Reused data is raw. Settlement shares, credit-note signs, rounding, balances,
  mismatch/overpayment warnings and status decisions are recomputed per settlement.
- No cache survives a function invocation. Resumable one-settlement batches do
  not share cached data between requests.

## Verification

All three updates returned CRM `SUCCESS`. Readbacks match submitted logic after
token comparison ignoring formatting/comments and invokeurl property ordering.
CRM accepted a read-only grouped COQL query with the deployed fields and two
nonexistent invoice IDs (204, empty), validating syntax without financial writes.

`tests/payment-api-optimization.contract.cjs` accepts freshly fetched sources in
memory. Its only sibling dependency is the generic Deluge interpreter/runtime
in Bookings Manager; it does not read local Deluge source files. The simulator
compares original and published calculations and writes. All 36 scenarios pass,
including splits, empty lists, 200-row fallback, original 5,000-row fail-closed
limit, credit notes, pending refunds, cancelled/reconciled payments, mismatch and
overpayment warnings, malformed/denied reads, changed allocations, duplicate IDs,
new invocations and resumed one-settlement batches.

Measured allocation-query counts in simulated rebuilds:

| Scenario | Before | Published | Reduction |
| --- | ---: | ---: | ---: |
| 20 invoices, one allocation each, one settlement | 20 | 1 | 95% |
| Two invoices shared by two settlements | 4 | 1 | 75% |

For validation of N payment allocations, the removed duplicate individual reads
save N calls per validation pass. The payment-reader-and-validation section goes
from 1 + 2N calls to 1 + N when one query page suffices (20: 41 to 21).
Other reads and mutation-boundary checks remain, so this is not a percentage of
the whole operation or daily CRM usage.

No financial business function was executed for testing, and no real invoice,
payment or settlement record was written. End-to-end acceptance and actual daily
credit savings remain to be observed during normal Accounting Manager use.
No ZIP or preview artifacts were generated.
