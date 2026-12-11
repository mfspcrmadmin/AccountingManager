const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function fixture(output, options={}) {
  const window={};
  vm.runInNewContext(fs.readFileSync('app/scripts/bookings.js','utf8'),{window});
  const calls=[], errors=[], notices=[];
  const booking={id:'1',MFSP_Reference:'ABC'};
  const title={}, message={};
  const status={hidden:true,querySelector:selector=>selector==='strong'?title:message};
  const module=window.AccountingManagerApp.createBookingsModule({
    MODULES:{bookings:'Deals'},FIELD_CANDIDATES:{booking:{mfsp:['MFSP_Reference'],name:['Name']}},state:{},
    elements:{bookingActionsMfsp:{value:'ABC'},bookingActionsStatus:status},
    helpers:{escapeCriteriaValue:v=>v,normalizeQuery:v=>String(v).toLowerCase(),getCandidateValue:(r,fields)=>r[fields[0]]},
    renderer:{showError:v=>errors.push(v),showNotice:v=>notices.push(v),setLoading(){}},
    debugError(){},resolveFieldApiByCandidates:async()=> 'MFSP_Reference',
    getCurrentUserEmail:async()=> 'user@example.test',
    getFunctionOutputObject:r=>r,getFunctionResponseResult:()=>({success:true}),
    crm:{searchRecord:async()=>[booking],getRecord:async()=>booking,executeFunction:async()=>{calls.push('execute');if(options.failure)throw Error('Network');return output;}},
    refreshSettlementDataAfterBookingAction:async()=>{calls.push('refresh');if(options.refreshFailure)throw Error('Refresh failed');}
  });
  return {module,calls,errors,notices,status,title,message};
}
test('successful recalculation refreshes selected supplier data and blocks duplicate clicks',async()=>{
  const f=fixture({error:false});
  await Promise.all([f.module.onRecalculateSettlementClick(),f.module.onRecalculateSettlementClick()]);
  assert.deepEqual(f.calls,['execute','refresh']);
  assert.ok(f.notices.some(Boolean));
});
test('malformed and partial results fail visibly and still invalidate stale data',async()=>{
  for(const output of [null,{}, {error:false,settlement_update_errors:1},{error:true,message:'Partial writes'}]){
    const f=fixture(output);await f.module.onRecalculateSettlementClick();
    assert.ok(f.errors.some(Boolean));assert.equal(f.calls.at(-1),'refresh');
    assert.ok(!f.notices.some(Boolean));
  }
});
test('network and refresh failures describe uncertainty instead of claiming confirmed totals',async()=>{
  const f=fixture(null,{failure:true});await f.module.onRecalculateSettlementClick();
  assert.equal(f.calls.at(-1),'refresh');assert.ok(f.errors.includes('Network'));
  const g=fixture({error:false},{refreshFailure:true});await g.module.onRecalculateSettlementClick();
  assert.ok(g.errors.some(v=>v.includes('displayed settlements could not be refreshed')));
});
test('sync keeps settlement calculation status separate',async()=>{
  const f=fixture({error:false,success:true,completed:true,booking_id:'1'});await f.module.onSyncProjectClick();
  assert.ok(f.notices.some(v=>v.includes('check their calculation status')));
  assert.deepEqual(f.calls,['execute','refresh']);
});

test('sync reports settlement reconciliation only when CRM explicitly confirms it',async()=>{
  const f=fixture({error:false,success:true,completed:true,booking_id:'1',settlements_reconciled:true});
  await f.module.onSyncProjectClick();
  assert.ok(f.notices.some(v=>v.includes('Supplier settlements reconciled')));
  assert.ok(!f.notices.some(v=>v.includes('may still be pending')));
});

test('sync rejects incomplete or mismatched completion and refreshes without retrying',async()=>{
  for(const output of [{error:false}, {error:false,success:true,completed:false,booking_id:'1'},
    {error:false,success:true,completed:true,booking_id:'2'},
    {error:false,success:true,completed:true,booking_id:'1',partial:true}]){
    const f=fixture(output);await f.module.onSyncProjectClick();
    assert.deepEqual(f.calls,['execute','refresh']);
    assert.match(f.status.className,/is-error/);
    assert.ok(!f.notices.some(Boolean));
  }
});

test('sync blocks duplicate clicks until completion and refresh',async()=>{
  const f=fixture({error:false,success:true,completed:true,booking_id:'1'});
  await Promise.all([f.module.onSyncProjectClick(),f.module.onSyncProjectClick()]);
  assert.deepEqual(f.calls,['execute','refresh']);
});

test('both actions show local progress immediately and a persistent final result',async()=>{
  for (const action of ['onSyncProjectClick','onRecalculateSettlementClick']) {
    for (const failure of [false,true]) {
      const f=fixture({error:false,success:true,completed:true,booking_id:'1'},{failure});
      const pending=f.module[action]();
      assert.equal(f.status.hidden,false);
      assert.match(f.status.className,/is-loading/);
      assert.match(f.status.innerHTML,/booking-action-spinner/);
      await pending;
      assert.match(f.status.className,failure?/is-error/:/is-success/);
      assert.ok(f.title.textContent);
      assert.ok(f.message.textContent);
    }
  }
});
test('refresh failure replaces local success and never announces success',async()=>{
  const f=fixture({error:false},{refreshFailure:true});
  await f.module.onRecalculateSettlementClick();
  assert.match(f.status.className,/is-error/);
  assert.equal(f.title.textContent,'Data refresh failed');
  assert.ok(!f.notices.some(Boolean));
});
