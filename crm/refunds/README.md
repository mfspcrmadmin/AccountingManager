## 2026-12-03: Creator post-save history verification correction

- Confirmed on refund 173309000005229133: SUCCESS, final EUR 440.00 and fee EUR 6.42 were persisted. Creator removed the leading newline added before the first JSON audit entry; exact history comparison rejected the correct result and stopped the Booking aggregate update.
- Published manager now omits that initial blank line and compares only outer-whitespace-normalized history. Refund identity, status, decimal amounts and actual audit content still must match. One Creator PATCH only; no automatic replay of writes.
- Published source was reread after a transport error and both changes were confirmed; the update was not blindly retried.
- Reconciled only Deals 616617000164487122.Refund_Fees_FX_Differences from null to 6.42 after checking the complete Booking-filtered Creator result (one refund). No new refund review was submitted. CRM update trigger list was empty.
- Backup: booking_refunds_manage.before-history-trim-20261203.dg. Regression tests execute the actual Deluge append/verification snippets, including the first review and real concurrent field/history changes.
- Local widget also avoids repeating an existing refresh instruction in error feedback.

## 2026-12-03: refund detail workspace

- Opening a refund replaces its list within the Refunds tab. Back to refunds restores the list scroll and row focus; the Trip closure aside remains in place.
- Compact header, independent provider/expense-review states, copy reference and secondary Creator link. Essentials precede an open, highlighted review block. Long reasons can be expanded.
- Five closed secondary sections: amounts/currencies, payer/recipient, payment references, review history, request details. Missing report fields are grouped once per section; recorded blanks and confirmed zero remain distinct.
- List summary shows recorded expenses and the pending expense-review count together.
- Published booking_refunds_manage read response now includes booking_currency and read_only_reason based on the existing server checks. Profile, currency, closure and save rules are unchanged. Backup: booking_refunds_manage.before-detail-workspace-20261203.dg.
- UI is local source, pending widget upload. No actual refund was modified. Validated with unit tests and mocked browser flows covering review placement, back navigation/scroll/focus, currency, read-only states, validation, save/history and responsive bounds. No preview files or archives generated.

# Booking refund expenses

## 2026-12-03: full in-widget refund review

Production form metadata confirms the states PENDING, SUCCESS and FAILED. A fresh All_Refunds record read now exposes both expense fields and history. The published reader has been expanded with an explicit allowlist for request, original amount/currency, payer/recipient, reason, payment/request references and audit fields; fields_available distinguishes omitted fields from blank recorded values. Existing ID/Booking membership and total calculations remain unchanged.

Local widget source now opens the refund ID and View / review inside Trip closure. Read-only users and completed closures can inspect the details. Editing retains the existing Finance/Admin, EUR and open-closure requirements. The existing authenticated save handler still updates only Status, Final_Amount_Refunded, Refund_Fees_FX_Differences and Refund_Review_History, with provider confirmation, note, snapshot, lease and readback. Marking SUCCESS requires the final confirmed EUR amount. Form workflows and schedules remain skipped: this does not execute another refund or notification.

Original-currency amounts are formatted in their actual currency; unavailable report fields are labelled unavailable and never inferred or converted. History entries are displayed as escaped text. Existing source and tests remain intact; a new browser test uses only fake records to validate read-only access, original currency, SUCCESS validation, disabled controls and duplicate-submit protection during save, refreshed status/expense/history, and mobile bounds. No live refund record was edited. The reader change was compiled, published and reread; widget publication and live save acceptance remain pending.

Backup: booking_refunds_read.before-full-review-20261203.dg. Dedicated browser validation: tests/booking-refunds-review.browser.cjs.

## 2026-12-03: hidden report fields repair

Live metadata now confirms both expense fields exist in Refund_Form. All_Refunds still omits Booking_Id and the two expense fields from both list and record responses, including custom field requests. The record filter `(ID == 173309000005229133 && Booking_Id == "616617000164487122")` returned the matching refund; a different Booking ID returned code 9280 with no records. No financial record was changed.

Published booking_refunds_read now verifies an omitted Booking_Id using an exact record-ID AND Booking-ID query before normalizing the widget response. Missing IDs, repeated IDs, mismatched visible Booking IDs, failed and ambiguous membership lookups still fail closed. Empty report code 9280 is handled alongside 3100. Original published code is backed up as booking_refunds_read.before-hidden-booking-id-20261203.dg. Compilation and published readback passed; 12 refund-focused tests passed, including execution of the actual membership guard with task shims.

Remaining report configuration: include Refund_Fees_FX_Differences and Refund_Review_History in the report detail view so field_config=all returns them. Blank values must remain blank, not be backfilled to zero. Reviews remain disabled until these fields are returned. The native browser accessibility tree was readable, but input failed with `coordinate input geometry is unavailable`; no preview/screenshot was generated to work around the user's restriction. End-to-end widget refresh has not been verified after this repair.

The setup and acceptance notes below describe the initial deployment; the two Creator form fields are no longer pending creation.

Implemented on 2026-12-02. Commission and negative FX differences borne by us are one EUR expense per Creator refund. The widget subtracts the verified total from Trip closure final margin. Sales Price, customer receipts, Total Refund Amount, Balance Due, supplier costs and accounting entries are not written by this feature.

## Creator setup still required

Application: `madeforspainandportugal/administration-manager`; form: `Refund_Form`; section: `Refund_Request`; report: `All_Refunds`.

| Label | Exact field link name | Type / settings |
|---|---|---|
| Refund Fees & FX Differences | `Refund_Fees_FX_Differences` | Decimal, 2 decimal places, optional, no initial value; EUR |
| Refund Review History | `Refund_Review_History` | Multi Line, plain text, optional, no initial value; permit up to 65,535 characters |

Leave historical values blank. Blank means unreviewed; explicit zero means reviewed with no expense. No automatic backfill. The user elected to create these fields manually because Builder APIs returned 30150 (no usable development environment) and environment status returned 11600 (permission denied).

## CRM deployment

- Deals field `Refund_Fees_FX_Differences`, currency, 2 decimals: `616617000180956257`. Added to Standard and Ezus Standard / Finance - Booking Details. Its total is maintained when a widget refund review is saved.
- Private `booking_refunds_read`: `616617000180932310`. Complete paginated query; fails rather than returning a partial total.
- Private `booking_refunds_manage`: `616617000180944350`. Uses existing `widget_authorizeRequest` and shared Deals lease. Writes allowed for Finance Standard, Finance Administrator and Administrator; EUR bookings with open closure only.
- Existing authenticated `widget_recordlease`: `616617000178011001`. One operation branch routes `booking_refunds_manage`; other routes are preserved. Published source was reread immediately before changing the gateway.

Both helpers and the gateway were compiled/published and their source reread. The widget source is local and has not been packaged or uploaded. No live refund record was edited for testing.

## Safety and verification

The handler requires explicit provider confirmation, a review note and a matching current record snapshot. It uses Creator v2.1 PATCH with form workflows and schedules skipped so reconciliation does not execute refund creation or notification code. Creator blueprints, if configured later, cannot be skipped; inspect before activation. A shared Booking lease serializes cooperating widget editors; direct Creator edits and provider webhook writers do not participate in this lease, so a narrow external-writer race remains. Readback detects mismatches but is not a cross-system transaction.

The per-refund audit retains actor, time, previous fields and new values. History cannot overflow silently. Total is rebuilt from all lines, including expenses on failed refunds, rather than incremented. CRM total update uses If-Unmodified-Since with no workflow trigger. Uncertain saves are never retried automatically: reload the actual record and explicitly review again. If Creator saves but CRM synchronization fails, resaving a freshly loaded review reconciles the total and records a further audit entry.

Creator edits outside this widget do not automatically refresh the CRM expense total. The widget always reads the Creator detail for its margin; the CRM total is synchronized on the next explicit review save. No sign change or automatic gain handling: this version accepts non-negative costs only.

## Remaining acceptance

1. Confirm exact Creator field link names and type/precision in production; ensure `All_Refunds` with `field_config=all` exposes them. Check for refund blueprints and verify connection permissions to skip workflows.
2. Load an EUR Booking through the local widget; verify refund IDs, requested and final EUR amounts, statuses and empty/zero expense distinction against Creator. Confirm the full new report fields appear; missing fields disable review.
3. With an explicitly selected real refund, save a provider-verified review. Check Creator audit, Booking total, unchanged PVP/balance and reduced closure margin. Verify repeated edits rebuild the total. No synthetic financial values should be written to a real Booking.
4. Publish the widget through the user's normal source workflow. Never run packaging commands or produce ZIPs or preview artifacts.

Validation: `node --test tests/booking-refunds.test.js tests/bookings-dom.test.js tests/trip-closure-workflow.test.js tests/trip-closure-integration.test.js tests/trip-closure-detail-payments.test.js tests/booking-settlement-actions.test.js` (50 passed). JavaScript syntax checked. No visual or live write acceptance claimed.

Official API reference: https://www.zoho.com/creator/help/api/v2.1/update-specific-record.html
