(function (global) {
  'use strict';
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  var id = function (v) { return String(v && typeof v === 'object' ? v.id || '' : v || ''); };
  function requireValue(ok, message) { if (!ok) throw new Error(message); }
  function fingerprint(value) {
    function stable(v) {
      if (Array.isArray(v)) return v.map(stable).sort(function(a,b){return a && b && a.id && b.id ? String(a.id).localeCompare(String(b.id)) : 0;});
      if (!v || typeof v !== 'object') return v;
      var r={}; Object.keys(v).sort().forEach(function(k){r[k]=stable(v[k]);}); return r;
    }
    return JSON.stringify(stable(value));
  }
  function cents(v) {
    requireValue(v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)), 'A financial amount is unavailable.');
    var n = Number(v) * 100;
    requireValue(Math.abs(n - Math.round(n)) < 0.00001, 'A financial amount has unsupported precision.');
    return Math.round(n);
  }
  function sameOwner(row, source) {
    return id(row.Supplier) === id(source.Supplier) && id(row.Booking) === id(source.Booking) && row.Currency === source.Currency;
  }
  // Deliberately bounded: a single service, complete documents, full actual refund,
  // no historical service lines or open prepayment requests. Other cases need review.
  ns.validateSupplierReplacement = function (s) {
    var source = s.source, service = s.service, vendor = s.vendor;
    requireValue(source && source.id && service && service.id && vendor && vendor.id, 'Service, settlement or supplier unavailable.');
    requireValue(source.Settlement_Type === 'Supplier Services' && id(service.Booking) === id(source.Booking), 'The service and settlement do not match.');
    requireValue(!source.Locked__s && !service.Locked__s && !vendor.Locked__s && !vendor.Flag_As_Deleted && vendor.Vendor_Type === 'Supplier', 'A record is locked or the new supplier is unavailable.');
    requireValue(s.booking && s.booking.Closure_Status !== 'Closure Completed', 'Reopen the trip closure before changing its supplier.');
    requireValue(id(source.Supplier) !== id(vendor) && vendor.Ezus_Supplier_API, 'Choose a different supplier with an Ezus reference.');
    requireValue(id(service.Supplier) === id(source.Supplier) && id(service.Supplier_Settlement) === id(source), 'Service relationships changed. Reload before continuing.');
    requireValue(source.Currency === service.Currency && source.Currency, 'Service and settlement currencies do not match.');
    requireValue(s.services.length === 1 && id(s.services[0]) === id(service), 'This action requires a settlement with exactly one service.');
    requireValue(!service.Delete && !['Cancelled','Canceled'].includes(service.Status_EZUS), 'The service is cancelled or deleted.');
    requireValue(service.Supplier_Refund_Amount == null || cents(service.Supplier_Refund_Amount) === 0, 'A service-level refund adjustment requires a separate review.');
    requireValue(s.serviceLines.length === 0, 'Historical invoice lines reference this service. A separate review is required.');
    requireValue(s.prepayments.every(function (r) { return ['Fully Paid','Cancelled','Discarded'].includes(r.Status); }), 'Resolve pending prepayment requests for the old supplier first.');
    requireValue(s.invoices.length >= 2 && s.invoiceLinks.length === s.invoices.length, 'Complete invoice and credit note relationships are required.');
    var documents = {}, totals = { invoice: 0, credit: 0, outgoing: 0, refund: 0 };
    s.invoices.forEach(function (r) {
      requireValue(r.id && !documents[r.id] && sameOwner(r, source) && id(r.Supplier_Settlement) === id(source), 'An invoice has inconsistent relationships.');
      requireValue(r.Status === 'Paid' && (!r.Registration_Key || r.Registration_Status === 'Complete') && (!r.Edit_Status || ['Complete','Completed','Discarded'].includes(r.Edit_Status)), 'An invoice is unpaid or has an unfinished correction.');
      requireValue(['Proforma','Final Invoice','Invoice','Credit Note'].includes(r.Invoice_Type), 'Unsupported invoice type.');
      var amount = cents(r.Total_Payable_Amount);
      requireValue(amount > 0 && cents(r.Amount_Paid) === amount, 'Every document must be fully paid or refunded.');
      documents[r.id] = { record: r, amount: amount, split: 0, payments: 0, links: 0 };
      totals[r.Invoice_Type === 'Credit Note' ? 'credit' : 'invoice'] += amount;
    });
    s.invoiceLinks.forEach(function (r) {
      var d = documents[id(r.Vendor_Invoice)];
      requireValue(d && r.Status === 'Active' && id(r.Vendor_Settlement) === id(source), 'An invoice split is incomplete or inactive.');
      d.split += cents(r.Allocated_Amount); d.links++;
    });
    var seen = {}, paidByParent = {};
    s.payLinks.forEach(function (r) {
      var d = documents[id(r.Supplier_Invoice)], p = s.payments[id(r.Supplier_Payment)], key = id(r.Supplier_Invoice) + ':' + id(r.Supplier_Payment);
      requireValue(d && p && p.id && !seen[key] && sameOwner(r, source) && id(r.Supplier_Settlement) === id(source), 'A payment allocation is incomplete or duplicated.');
      seen[key] = true;
      var expected = d.record.Invoice_Type === 'Credit Note' ? 'Supplier Refund' : 'Outbound Payment';
      requireValue(['Paid','Reconciled'].includes(p.Status) && r.Payment_Status === p.Status && p.Currency === source.Currency && p.Movement_Type === expected && r.Movement_Type === expected, 'An actual payment or refund cannot be confirmed.');
      var amount = cents(r.Allocated_Amount);
      requireValue(amount > 0 && cents(p.Payment_Amount) >= amount, 'A payment allocation exceeds its payment.');
      paidByParent[id(p)] = (paidByParent[id(p)] || 0) + amount;
      requireValue(paidByParent[id(p)] <= cents(p.Payment_Amount), 'Allocations exceed their parent payment.');
      d.payments += amount; totals[expected === 'Supplier Refund' ? 'refund' : 'outgoing'] += amount;
    });
    Object.keys(documents).forEach(function (key) {
      var d = documents[key];
      requireValue(d.links === 1 && d.split === d.amount && d.payments === d.amount, 'Invoice splits and actual payments do not cover the same amount.');
    });
    requireValue(totals.invoice > 0 && totals.invoice === totals.credit && totals.outgoing === totals.refund && totals.invoice === totals.outgoing, 'The old supplier is not fully compensated by credit notes and actual refunds.');
    requireValue(cents(source.Total_Invoice) === 0 && cents(source.Total_Paid) === 0 && cents(source.Gross_Invoice_Amount) === totals.invoice && cents(source.Credit_Note_Amount) === totals.credit, 'Settlement totals do not match the underlying documents. Rebuild them first.');
    var cost = cents(service.Total_Purchase_Price);
    requireValue(cost > 0, 'The service has no positive purchase cost.');
    return {
      key: id(source.Booking) + ':' + id(vendor),
      target: { Name: (source.MFSP_Reference || service.Booking_Reference || id(source.Booking)) + '-' + (vendor.TP_Reference || id(vendor)), Booking: {id:id(source.Booking)}, Supplier:{id:id(vendor)}, Supplier_Name:vendor.Vendor_Name, Ezus_Supplier_Reference:vendor.Ezus_Supplier_API, Technical_Key:id(source.Booking)+':'+id(vendor), Settlement_Type:'Supplier Services', Supplier_Key_Source:'CRM Supplier', Currency:source.Currency, MFSP_Reference:source.MFSP_Reference, Booking_Status:source.Booking_Status, Total_Service_Cost:cost/100, Service_Count:1, First_Service_Date:service.Service_Date, Last_Service_Date:service.Service_Date, Total_Invoice:0, Total_Paid:0, Gross_Invoice_Amount:0, Credit_Note_Amount:0, Admin_Status:'Pending Invoice', Closure_Review_Status:'Pending review' },
      service: { Supplier:{id:id(vendor)}, Supplier_Name:vendor.Vendor_Name, Ezus_Supplier_Reference:vendor.Ezus_Supplier_API, Payment_Status:'To Be Paid' },
      oldSettlement: { Total_Service_Cost:0, Service_Count:0, First_Service_Date:null, Last_Service_Date:null, Admin_Status:'No Services', Closure_Review_Status:'Pending review' },
      refunded: totals.refund / 100
    };
  };

  ns.createSupplierReplacement = function (deps) {
    var busy = false, pendingNoteId = '', crm = deps.crm, rows = deps.rows;
    function financialFingerprint(s) { return fingerprint({invoices:s.invoices,invoiceLinks:s.invoiceLinks,payLinks:s.payLinks,payments:s.payments,serviceLines:s.serviceLines,prepayments:s.prepayments}); }
    async function record(module, recordId) {
      var r = await crm.getRecord(module, recordId);
      requireValue(r && id(r) === String(recordId), 'A CRM record could not be verified.'); return r;
    }
    async function snapshot(serviceId, vendorId, sourceId) {
      var service = await record('Booking_Services', serviceId), source = await record('Supplier_Settlements', sourceId || id(service.Supplier_Settlement));
      var data = await Promise.all([
        record('Vendors', vendorId), record('Deals', id(source.Booking)), rows('Booking_Services','Supplier_Settlement',id(source)),
        rows('Supplier_Invoices','Supplier_Settlement',id(source)), rows('Inv_Set_Allocations','Vendor_Settlement',id(source)),
        rows('Supplier_Pay_Allocations','Supplier_Settlement',id(source)), rows('Supplier_Invoice_Lines','Booking_Service',id(service)), rows('Prepayment_Requests','Booking',id(source.Booking))
      ]);
      var payments = {};
      await Promise.all(Array.from(new Set(data[5].map(function (r) { return id(r.Supplier_Payment); }))).map(async function (pid) { payments[pid] = await record('Supplier_Payments', pid); }));
      return {service:service,source:source,vendor:data[0],booking:data[1],services:data[2],invoices:data[3],invoiceLinks:data[4],payLinks:data[5],serviceLines:data[6],prepayments:data[7].filter(function(r){return id(r.Supplier)===id(source.Supplier);}),payments:payments};
    }
    function success(response) {
      var r = response && response.data && response.data[0];
      requireValue(r && r.code === 'SUCCESS' && r.details && r.details.id, 'CRM did not confirm the write. Reload before retrying.'); return String(r.details.id);
    }
    async function write(module, recordId, values) {
      success(await crm.updateRecord(module,recordId,values,{trigger:[]}));
      var saved = await record(module,recordId);
      Object.keys(values).forEach(function(k){ requireValue(typeof values[k]==='object' && values[k] !== null ? id(saved[k])===id(values[k]) : saved[k]===values[k], 'CRM readback differs after saving '+k+'.'); });
      return saved;
    }
    async function preview(serviceId,vendorId) {
      var s = await snapshot(serviceId,vendorId), plan = ns.validateSupplierReplacement(s);
      requireValue((await rows('Supplier_Settlements','Technical_Key',plan.key)).length===0, 'The target supplier already has a settlement. Review it separately.');
      return {snapshot:s,plan:plan};
    }
    async function apply(review,reason) {
      requireValue(!busy,'A supplier correction is already running.');
      requireValue(reason && reason.trim().length>=10,'Record the reason for this correction.');
      busy=true;
      try {
        var s=review.snapshot, fresh=await preview(id(s.service),id(s.vendor));
        requireValue(fingerprint(fresh)===fingerprint(review),'Records changed after the review. Review again.');
        var plan=fresh.plan;
        // A persistent CRM note precedes all changes. The same note records progress.
        var journal={service_id:id(s.service),old_settlement_id:id(s.source),old_supplier_id:id(s.source.Supplier),new_supplier_id:id(s.vendor),reason:reason,refunded:plan.refunded,phase:'Prepared',financialFingerprint:financialFingerprint(s),before:{service:s.service,settlement:s.source}};
        var noteId=success(await crm.insertRecord('Notes',{Parent_Id:{id:id(s.source.Booking),module:{api_name:'Deals'}},'$se_module':'Deals',Note_Title:'Supplier change after refund - '+id(s.service),Note_Content:JSON.stringify(journal)},{trigger:[]}));
        pendingNoteId=noteId;
        var targetId=success(await crm.insertRecord('Supplier_Settlements',plan.target,{trigger:[]}));
        var target=await record('Supplier_Settlements',targetId);
        requireValue(target.Technical_Key===plan.key && id(target.Supplier)===id(s.vendor),'New settlement could not be verified.');
        journal.new_settlement_id=targetId; journal.phase='Target created';
        await write('Notes',noteId,{Note_Content:JSON.stringify(journal)});
        var checked=await snapshot(id(s.service),id(s.vendor));
        ns.validateSupplierReplacement(checked);
        ['service','source','invoices','invoiceLinks','payLinks','payments','serviceLines','prepayments'].forEach(function(k){requireValue(fingerprint(checked[k])===fingerprint(s[k]),'Financial or service records changed while preparing the correction. Review the booking note.');});
        var latest=await record('Booking_Services',id(s.service));
        requireValue(latest.Modified_Time===s.service.Modified_Time,'The service changed. Review the correction note before continuing.');
        await write('Booking_Services',id(s.service),Object.assign({},plan.service,{Supplier_Settlement:{id:targetId}}));
        journal.phase='Service moved'; await write('Notes',noteId,{Note_Content:JSON.stringify(journal)});
        requireValue((await rows('Booking_Services','Supplier_Settlement',id(s.source))).length===0,'The old settlement still has services. Review its totals.');
        await write('Supplier_Settlements',id(s.source),plan.oldSettlement);
        journal.phase='Completed'; await write('Notes',noteId,{Note_Content:JSON.stringify(journal)});
        pendingNoteId=''; return {settlementId:targetId,noteId:noteId};
      } finally { busy=false; }
    }
    async function resume(noteId, originalReview) {
      requireValue(!busy,'A supplier correction is already running.'); busy=true;pendingNoteId=noteId;
      try {
        var note=await record('Notes',noteId), j=JSON.parse(note.Note_Content);
        requireValue(note.Note_Title==='Supplier change after refund - '+j.service_id && j.new_settlement_id && ['Target created','Service moved','Completed'].includes(j.phase),'This correction needs a separate review before it can resume.');
        var s=await snapshot(j.service_id,j.new_supplier_id,j.old_settlement_id);
        var expected=j.financialFingerprint || (originalReview && financialFingerprint(originalReview.snapshot));
        requireValue(expected && expected===financialFingerprint(s),'Historical financial records changed. Review before resuming.');
        requireValue(id(s.source.Supplier)===j.old_supplier_id && id(s.source.Booking)===id(j.before.settlement.Booking),'The historical settlement identity changed.');
        var moved=id(s.service.Supplier_Settlement)===j.new_settlement_id;
        requireValue(moved || id(s.service.Supplier_Settlement)===j.old_settlement_id,'The service has another settlement.');
        requireValue(id(s.service.Supplier)===(moved?j.new_supplier_id:j.old_supplier_id),'The service has another supplier.');
        ['Ezus_Item_Reference','Service_Date','Total_Purchase_Price','Currency'].forEach(function(k){requireValue(s.service[k]===j.before.service[k],'The service changed since this correction started.');});
        requireValue(moved?s.services.length===0:s.services.length===1 && id(s.services[0])===j.service_id,'The original settlement has unexpected services.');
        var validation=Object.assign({},s,{service:Object.assign({},s.service,{Supplier:s.source.Supplier,Supplier_Settlement:{id:j.old_settlement_id}}),services:[{id:j.service_id}]});
        var plan=ns.validateSupplierReplacement(validation),target=await record('Supplier_Settlements',j.new_settlement_id);
        requireValue(fingerprint(Object.fromEntries(Object.keys(plan.target).map(function(k){return [k,typeof plan.target[k]==='object'&&plan.target[k]!==null?{id:id(target[k])}:target[k]];})))===fingerprint(plan.target),'The target settlement changed. Review before resuming.');
        var links=await Promise.all([rows('Supplier_Invoices','Supplier_Settlement',id(target)),rows('Inv_Set_Allocations','Vendor_Settlement',id(target)),rows('Supplier_Pay_Allocations','Supplier_Settlement',id(target)),rows('Booking_Services','Supplier_Settlement',id(target))]);
        requireValue(links[0].length===0&&links[1].length===0&&links[2].length===0&&(moved?links[3].length===1&&id(links[3][0])===j.service_id:links[3].length===0),'New financial records or services exist on the target. Review before resuming.');
        if(!moved)await write('Booking_Services',j.service_id,Object.assign({},plan.service,{Supplier_Settlement:{id:id(target)}}));
        j.phase='Service moved';await write('Notes',noteId,{Note_Content:JSON.stringify(j)});
        requireValue((await rows('Booking_Services','Supplier_Settlement',j.old_settlement_id)).length===0,'The original settlement still has services.');
        await write('Supplier_Settlements',j.old_settlement_id,plan.oldSettlement);
        j.phase='Completed';await write('Notes',noteId,{Note_Content:JSON.stringify(j)});
        pendingNoteId='';return {settlementId:id(target),noteId:noteId};
      }finally{busy=false;}
    }
    return {preview:preview,apply:apply,resume:resume,pending:function(){return pendingNoteId;}};
  };

  ns.openSupplierReplacement = function (deps) {
    var doc=global.document, dialog=doc.createElement('dialog'), review=null, savedCorrection=null, busy=false, searched=false;
    var workflow=ns.createSupplierReplacement(deps), esc=deps.escape;
    dialog.className='supplier-replacement-dialog';
    dialog.setAttribute('aria-labelledby','supplier-replacement-title');
    dialog.innerHTML='<h2 id="supplier-replacement-title">Change supplier after refund</h2><p>The old supplier must have fully paid documents and an actual full refund. Historical documents and payments stay with that supplier.</p>'+ 
      '<form><label>New supplier name<input name="supplier-search" required autocomplete="off" minlength="3"></label><button type="button" class="button secondary" data-search>Search suppliers</button>'+ 
      '<label>New supplier<select name="supplier" required><option value="">Search and select a supplier</option></select></label>'+ 
      '<label>Reason<textarea name="reason" minlength="10" maxlength="1000" required rows="3"></textarea></label>'+ 
      '<label class="supplier-replacement-confirm"><input name="ezus-confirmed" type="checkbox" required><span>I have updated this service to the selected supplier in Ezus.</span></label>'+ 
      '<div data-result role="status" aria-live="polite"></div><div class="inline-actions"><button type="button" class="button secondary" data-close>Close</button><button type="submit" class="button primary">Review correction</button></div></form>';
    var form=dialog.querySelector('form'), result=dialog.querySelector('[data-result]'), submit=form.querySelector('[type=submit]');
    function invalidate(){ if(workflow.pending())return; review=null; submit.textContent='Review correction'; result.textContent=''; }
    function controls(value,message){ busy=value; dialog.setAttribute('aria-busy',String(value)); form.querySelectorAll('input,select,textarea,button').forEach(function(e){e.disabled=value || Boolean((workflow.pending() || savedCorrection) && (e.matches('input,select,textarea') || e.hasAttribute('data-search'))) || Boolean(savedCorrection && e.type==='submit');}); if(message)result.innerHTML='<span class="booking-action-spinner" aria-hidden="true"></span> '+esc(message); }
    form.addEventListener('input',invalidate);
    form.addEventListener('change',invalidate);
    dialog.querySelector('[data-search]').addEventListener('click',async function(){
      var query=form.elements['supplier-search'].value.trim();
      if(query.length<3){result.textContent='Enter at least 3 characters.';return;}
      invalidate(); controls(true,'Searching suppliers...');
      try {
        var matches=await deps.crm.searchRecordPage('Vendors','(Vendor_Name:starts_with:'+deps.escapeCriteria(query)+')',1,50);
        form.elements.supplier.innerHTML='<option value="">Select a supplier</option>'+matches.filter(function(r){return r.Vendor_Type==='Supplier'&&!r.Flag_As_Deleted;}).map(function(r){return '<option value="'+esc(String(r.id))+'">'+esc(r.Vendor_Name)+' '+esc(r.TP_Reference||'')+'</option>';}).join('');
        searched=true;result.textContent=matches.length>=50?'Showing the first 50 results. Refine the name if needed.':matches.length+' suppliers found.';
      }catch(e){result.textContent=e.message;}finally{controls(false);}
    });
    form.addEventListener('submit',async function(event){
      event.preventDefault(); if(busy||!form.reportValidity())return;
      controls(true,review?'Saving supplier correction...':'Checking documents and refunds...');
      try {
        if(workflow.pending()){
          deps.setBusy(true);savedCorrection=await workflow.resume(workflow.pending());await deps.refresh(savedCorrection);dialog.close();return;
        }
        if(!searched)throw Error('Search and select the new supplier.');
        if(!review){
          review=await workflow.preview(deps.serviceId,form.elements.supplier.value);
          result.textContent=review.snapshot.source.Supplier_Name+' → '+review.snapshot.vendor.Vendor_Name+'. Confirmed refund: '+review.plan.refunded.toFixed(2)+' '+review.snapshot.source.Currency+'. The service will move to a new settlement with invoice and payment pending.';
          submit.textContent='Confirm supplier change';
        }else{
          deps.setBusy(true);
          var saved=await workflow.apply(review,form.elements.reason.value);
          savedCorrection=saved;
          review=null; submit.disabled=true;
          await deps.refresh(saved); dialog.close();
        }
      }catch(e){review=null;submit.textContent=workflow.pending()?'Resume correction':'Review correction';result.textContent=savedCorrection?'Supplier correction saved, but the display could not refresh. Close and reload the booking. '+e.message:e.message+' If a save started, its progress is recorded in the booking correction note.';}
      finally{deps.setBusy(false);controls(false);}
    });
    dialog.querySelector('[data-close]').addEventListener('click',function(){if(!busy)dialog.close();});
    dialog.addEventListener('cancel',function(e){if(busy)e.preventDefault();});
    dialog.addEventListener('close',function(){dialog.remove();if(deps.trigger&&deps.trigger.isConnected)deps.trigger.focus({preventScroll:true});});
    doc.body.appendChild(dialog);dialog.showModal();form.elements['supplier-search'].focus();
  };
})(typeof window !== 'undefined' ? window : globalThis);
