import unittest
from audit import audit, normalized
from decimal import Decimal

def fixture():
    return {'settlements': [{'id':'1','Name':'A','Currency':'EUR','Total_Invoice':0,'Total_Paid':0,'Total_Service_Cost':100,'Service_Count':1,'Admin_Status':'Pending Invoice'}, {'id':'2','Name':'B','Currency':'EUR','Total_Invoice':0,'Total_Paid':0,'Total_Service_Cost':100,'Service_Count':1,'Admin_Status':'Pending Invoice'}], 'invoices':[{'id':'10','Name':'INV-123','Supplier':{'id':'9'},'Currency':'EUR','Supplier_Settlement':{'id':'1'},'Invoice_Total':100,'Total_Payable_Amount':100,'Amount_Paid':50,'Status':'Partially Paid'}], 'splits':[{'id':'20','Vendor_Invoice':{'id':'10'},'Vendor_Settlement':{'id':'1'},'Allocated_Amount':40,'Status':'Active'}, {'id':'21','Vendor_Invoice':{'id':'10'},'Vendor_Settlement':{'id':'2'},'Allocated_Amount':60,'Status':'Active'}], 'payallocs':[{'id':'30','Supplier_Invoice':{'id':'10'},'Supplier_Payment':{'id':'40'},'Allocated_Amount':50}], 'payments':[{'id':'40','Status':'Paid'}]}

class AuditTests(unittest.TestCase):
    def test_primary_is_not_added_twice_and_partial_payment_is_shared(self):
        rows = audit(fixture())['settlements']
        self.assertEqual([(r['expected_invoice'], r['expected_paid']) for r in rows], [(Decimal('40'), Decimal('20')), (Decimal('60'), Decimal('30'))])
    def test_primary_without_own_active_split_gets_zero(self):
        f=fixture(); f['splits']=f['splits'][1:]
        self.assertEqual(audit(f)['settlements'][0]['expected_invoice'], 0)
    def test_no_active_splits_uses_legacy_header(self):
        f=fixture()
        for s in f['splits']: s['Status']='Void'
        self.assertEqual(audit(f)['settlements'][0]['expected_invoice'], 100)
    def test_credit_note_cancels_charge_without_removing_history(self):
        f=fixture();f['invoices'][0]['Invoice_Type']='Credit Note'
        rows=audit(f)['settlements']
        self.assertEqual(rows[0]['expected_invoice'], -40)
        self.assertEqual(rows[0]['raw_active_allocations'], 40)
        self.assertEqual(rows[0]['expected_paid'], -20)
    def test_cancelled_invoice_is_excluded_but_raw_assignment_remains_visible(self):
        f=fixture(); f['invoices'][0]['Status']='Cancelled'
        r=audit(f)['settlements'][0]
        self.assertEqual(r['expected_invoice'],0)
        self.assertEqual(r['raw_active_allocations'],40)
    def test_missing_totals_stay_unknown_and_broken_links_flagged(self):
        f=fixture(); f['settlements'][0]['Total_Invoice']=None; f['payallocs'][0]['Supplier_Payment']=None
        r=audit(f)['settlements'][0]
        self.assertIn('Total_Invoice_NULL', r['flags'])
        self.assertIn('BROKEN_RELATION_REBUILD_UNVERIFIED', r['flags'])
    def test_normalization_only_signals_candidates(self):
        self.assertEqual(normalized(' INV-3301165521 - 1 '),'3301165521')
        self.assertEqual(normalized('A-1'),'A-1')

if __name__ == '__main__': unittest.main()
