"""Read-only CRM audit. Only POST /coql (SELECT); never executes CRM functions.

Offline: python audit.py --snapshot snapshot.json --out results.json
Refresh: ZOHO_ACCESS_TOKEN must be set; python audit.py --fetch --out results.json
Output files are local JSON. Snapshot is not a transactionally consistent backup.
"""
import argparse
import json
import os
import re
import urllib.request
from collections import defaultdict, Counter
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from datetime import datetime, timezone

SPECS = {
    'settlements': ('Supplier_Settlements', 'id,Name,Supplier,Booking,Total_Invoice,Total_Paid,Total_Service_Cost,Admin_Status,Service_Count,Currency,Settlement_Type,Last_Recalculated_At,Modified_Time'),
    'invoices': ('Supplier_Invoices', 'id,Name,Supplier,Booking,Supplier_Settlement,Invoice_Total,Total_Payable_Amount,Amount_Paid,Status,Invoice_Type,Registration_Key,Registration_Status,Created_By,Created_Time,Currency,Original_Invoice,Modified_Time'),
    'splits': ('Inv_Set_Allocations', 'id,Vendor_Invoice,Vendor_Settlement,Allocated_Amount,Status,Allocation_Source,Created_Time'),
    'payallocs': ('Supplier_Pay_Allocations', 'id,Supplier_Invoice,Supplier_Payment,Allocated_Amount'),
    'payments': ('Supplier_Payments', 'id,Name,Status,Payment_Amount,Currency'),
}
ZERO = Decimal('0')
def dec(v):
    return ZERO if v is None or v == '' else Decimal(str(v))
def rounded(v):
    return v.quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
def ident(v):
    return str(v.get('id', '')) if isinstance(v, dict) else str(v or '')
def active(row):
    # Mirror published rebuild: unknown/null statuses are included too.
    return row.get('Status') not in ('Void', 'Cancelled')
def eligible(inv):
    return inv.get('Status') not in ('Cancelled', 'Rejected') and not (inv.get('Registration_Key') and inv.get('Registration_Status') == 'Pending')
def normalized(name):
    name = str(name or '').strip().upper()
    name = re.sub(r'^INV\s*-\s*', '', name)
    return re.sub(r'\s+-\s+\d+$', '', name).strip()

def fetch():
    token = os.environ['ZOHO_ACCESS_TOKEN']
    base = 'https://www.zohoapis.eu/crm/v8/coql'
    snapshot = {'collected_at': datetime.now(timezone.utc).isoformat(), 'read_only': True}
    for key, (module, fields) in SPECS.items():
        rows, last = [], None
        while True:
            where = f"id > '{last}'" if last else 'id is not null'
            query = f'select {fields} from {module} where {where} order by id asc limit 0, 2000'
            req = urllib.request.Request(base, data=json.dumps({'select_query': query}).encode(), headers={'Authorization': 'Zoho-oauthtoken ' + token, 'Content-Type': 'application/json'}, method='POST')
            with urllib.request.urlopen(req, timeout=90) as response:
                raw = response.read()
                body = json.loads(raw) if raw else {'data': [], 'info': {'more_records': False}}
            if 'data' not in body or not isinstance(body['data'], list):
                raise RuntimeError('Incomplete COQL response for ' + module)
            batch = body['data']
            if any(not r.get('id') or last and int(r['id']) <= int(last) for r in batch):
                raise RuntimeError('Invalid pagination in ' + module)
            rows.extend(batch)
            if not body.get('info', {}).get('more_records'):
                break
            if not batch:
                raise RuntimeError('Empty non-final page')
            last = batch[-1]['id']
        if len({r['id'] for r in rows}) != len(rows):
            raise RuntimeError('Duplicate IDs in ' + module)
        snapshot[key] = rows
    return snapshot

def audit(data):
    invoices = {r['id']: r for r in data['invoices']}
    settlements = {r['id']: r for r in data['settlements']}
    payments = {r['id']: r for r in data['payments']}
    splits = defaultdict(list)
    payallocs = defaultdict(list)
    raw_sums = defaultdict(lambda: ZERO)
    pairs = defaultdict(list)
    orphans = []
    for row in data['splits']:
        if not active(row):
            continue
        iid, sid = ident(row.get('Vendor_Invoice')), ident(row.get('Vendor_Settlement'))
        splits[iid].append(row)
        raw_sums[sid] += dec(row.get('Allocated_Amount'))
        pairs[(iid, sid)].append(row['id'])
        if iid not in invoices or sid not in settlements:
            orphans.append({'module': 'Inv_Set_Allocations', 'id': row['id'], 'invoice_id': iid, 'settlement_id': sid})
    for row in data['payallocs']:
        iid, pid = ident(row.get('Supplier_Invoice')), ident(row.get('Supplier_Payment'))
        payallocs[iid].append(row)
        if iid not in invoices or pid not in payments:
            orphans.append({'module': 'Supplier_Pay_Allocations', 'id': row['id'], 'invoice_id': iid, 'payment_id': pid})
    duplicate_groups = defaultdict(list)
    for inv in invoices.values():
        supplier = ident(inv.get('Supplier'))
        norm = normalized(inv.get('Name'))
        if supplier and norm and eligible(inv):
            duplicate_groups[(supplier, norm)].append(inv)
    duplicate_groups = {k: v for k, v in duplicate_groups.items() if len(v) > 1}
    duplicate_ids = {inv['id'] for group in duplicate_groups.values() for inv in group}
    unbalanced = []
    for iid, links in splits.items():
        inv = invoices.get(iid)
        if not inv or not eligible(inv):
            continue
        total = dec(inv.get('Total_Payable_Amount') if inv.get('Total_Payable_Amount') is not None else inv.get('Invoice_Total'))
        assigned = sum((dec(link.get('Allocated_Amount')) for link in links), ZERO)
        if rounded(assigned) != rounded(total):
            unbalanced.append({'invoice_id': iid, 'name': inv.get('Name'), 'payable': total, 'assigned': assigned})
    unbalanced_ids = {i['invoice_id'] for i in unbalanced}
    contributions = defaultdict(list)
    for inv in invoices.values():
        if not eligible(inv):
            continue
        iid = inv['id']
        total = dec(inv.get('Total_Payable_Amount') if inv.get('Total_Payable_Amount') is not None else inv.get('Invoice_Total'))
        targets = defaultdict(lambda: ZERO)
        if splits[iid]:
            for split in splits[iid]:
                targets[ident(split.get('Vendor_Settlement'))] += dec(split.get('Allocated_Amount'))
        else:
            targets[ident(inv.get('Supplier_Settlement'))] = total
        sign = Decimal('-1') if inv.get('Invoice_Type') == 'Credit Note' else Decimal('1')
        paid = sum((dec(a.get('Allocated_Amount')) for a in payallocs[iid] if payments.get(ident(a.get('Supplier_Payment')), {}).get('Status') in ('Paid', 'Reconciled')), ZERO)
        for sid, amount in targets.items():
            if not sid:
                continue
            factor = amount / total if splits[iid] and total != 0 else Decimal('1')
            allocations_paid = paid * factor if amount != 0 else ZERO
            contributions[sid].append({'invoice_id': iid, 'invoice_number': inv.get('Name'), 'invoice_type': inv.get('Invoice_Type'), 'currency': inv.get('Currency'), 'primary': ident(inv.get('Supplier_Settlement')), 'split': bool(splits[iid]), 'amount': amount * sign, 'gross': amount if sign > 0 else ZERO, 'credit': amount if sign < 0 else ZERO, 'paid': allocations_paid * sign, 'invoice_paid': dec(inv.get('Amount_Paid')) * factor * sign, 'duplicate_candidate': iid in duplicate_ids})
    rows = []
    for sid, settlement in settlements.items():
        items = contributions[sid]
        expected = rounded(sum((i['amount'] for i in items), ZERO))
        paid = rounded(sum((i['paid'] for i in items), ZERO))
        invoice_paid = rounded(sum((i['invoice_paid'] for i in items), ZERO))
        cost = settlement.get('Total_Service_Cost')
        flags = []
        for field, value in [('Total_Invoice', expected), ('Total_Paid', paid)]:
            if settlement.get(field) is None:
                flags.append(field + '_NULL')
            elif abs(dec(settlement[field]) - value) >= Decimal('.01'):
                flags.append(field + '_DIFF')
        if cost is None:
            flags.append('SERVICE_COST_UNKNOWN')
        elif expected > dec(cost) + Decimal('.01'):
            flags.append('NET_ABOVE_SERVICE_COST')
        if cost is not None and raw_sums[sid] > dec(cost) + Decimal('.01'):
            flags.append('RAW_ALLOCATIONS_ABOVE_SERVICE_COST')
        if invoice_paid != paid:
            flags.append('PAYMENT_MISMATCH')
        if paid > max(expected, ZERO):
            flags.append('PAID_ABOVE_NET_REVIEW_CREDIT_NOTES')
        if any(i['duplicate_candidate'] for i in items):
            flags.append('DUPLICATE_INVOICE_NUMBER_CANDIDATE')
        if any(len(pairs[(i['invoice_id'], sid)]) > 1 for i in items):
            flags.append('DUPLICATE_INVOICE_SETTLEMENT_PAIR')
        if any(i['invoice_id'] in unbalanced_ids for i in items):
            flags.append('INVOICE_ALLOCATION_TOTAL_MISMATCH')
        if any(i['currency'] != settlement.get('Currency') for i in items):
            flags.append('INVOICE_SETTLEMENT_CURRENCY_MISMATCH')
        if any(o.get('settlement_id') == sid or o.get('invoice_id') in {i['invoice_id'] for i in items} for o in orphans):
            flags.append('BROKEN_RELATION_REBUILD_UNVERIFIED')
        next_status = 'Pending Invoice'
        if settlement.get('Admin_Status') == 'Cancelled':
            next_status = 'Cancelled'
        elif paid > 0:
            next_status = 'Paid' if expected > 0 and paid >= expected else 'Partially Paid'
        elif expected > 0:
            next_status = 'Partially Accounted' if expected < dec(cost) else 'Accounted'
        elif not dec(settlement.get('Service_Count')) and not dec(cost) and settlement.get('Settlement_Type') != 'Agent Commission':
            next_status = 'No Services'
        if next_status != settlement.get('Admin_Status'):
            flags.append('ADMIN_STATUS_DIFF')
        rows.append({'id': sid, 'name': settlement.get('Name'), 'currency': settlement.get('Currency'), 'supplier': settlement.get('Supplier'), 'service_count': settlement.get('Service_Count'), 'last_recalculated_at': settlement.get('Last_Recalculated_At'), 'stored_status': settlement.get('Admin_Status'), 'expected_status': next_status, 'service_cost': cost, 'stored_invoice': settlement.get('Total_Invoice'), 'expected_invoice': expected, 'raw_active_allocations': rounded(raw_sums[sid]), 'stored_paid': settlement.get('Total_Paid'), 'expected_paid': paid, 'invoice_paid_share': invoice_paid, 'flags': flags, 'invoices': items})
    flags = Counter(flag for row in rows for flag in row['flags'])
    return {'collected_at': data.get('collected_at'), 'counts': {k: len(data[k]) for k in SPECS}, 'flags': dict(flags), 'duplicate_number_groups': [{'supplier_id': k[0], 'normalized_number': k[1], 'invoices': v} for k, v in duplicate_groups.items()], 'unbalanced_invoice_allocations': unbalanced, 'duplicate_allocation_pairs': [{'invoice_id': k[0], 'settlement_id': k[1], 'ids': v} for k, v in pairs.items() if len(v) > 1], 'orphans': orphans, 'settlements': rows, 'limitations': ['Read sequence is not a transactional snapshot.', 'Duplicate number and cost excess are review signals, not proof of duplicate invoices.', 'No currency conversion or automatic correction is performed.', 'Payment allocation statuses are not filtered, matching the current published rebuild.', 'Admin_Status is preserved for review; no CRM writes or rebuilds are performed.']}

def serialize(value):
    if isinstance(value, Decimal):
        return str(value)
    raise TypeError(type(value).__name__)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshot', type=Path, default=Path(__file__).with_name('snapshot.json'))
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--out', type=Path, default=Path(__file__).with_name('results.json'))
    args = parser.parse_args()
    data = fetch() if args.fetch else json.loads(args.snapshot.read_text(encoding='utf-8-sig'))
    if args.fetch:
        args.out.with_suffix('.snapshot.json').write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    result = audit(data)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2, default=serialize), encoding='utf-8')
    print(json.dumps({'counts': result['counts'], 'flags': result['flags'], 'duplicate_number_groups': len(result['duplicate_number_groups']), 'orphans': len(result['orphans'])}, ensure_ascii=False))
