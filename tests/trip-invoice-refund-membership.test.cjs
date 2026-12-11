const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('crm/trip-invoice/tripInvoice_collections.dg', 'utf8');
const start = source.indexOf('if(report == "All_Refunds" && ownerBooking == "")');
const end = source.indexOf('reference = ifnull', start);
assert.ok(start > 0 && end > start);
const guard = source.slice(start, end)
  .replace(/members\.size\(\)/g, 'members.length')
  .replace(/members\.get\(0\)/g, 'members[0]');
const row = data => new Map(Object.entries(data));
function verify(options = {}) {
  const calls = [];
  const refund = row({ID:'173309000005274054',Status:'SUCCESS',...options.fields});
  const response = options.response || {code:3000,data:[row({ID:'173309000005274054',Status:'SUCCESS'})]};
  const context = vm.createContext({
    report:options.report || 'All_Refunds', ownerBooking:options.ownerBooking || '',
    bookingId:'616617000160727056', status:'SUCCESS',row:refund,
    ifnull:(value,fallback)=>value == null ? fallback : value,List:()=>[],
    zoho:{creator:{getRecords:(...args)=>{calls.push(args);return row(response);}}}
  });
  vm.runInContext('String.prototype.matches=function(pattern){return new RegExp(pattern).test(this)}',context);
  let error;
  try { vm.runInContext(guard,context); } catch(e) { error=String(e); }
  return {calls,error,ownerBooking:context.ownerBooking};
}

test('hidden refund Booking_Id requires exact ID and Booking criteria before acceptance',()=>{
  const result=verify();
  assert.equal(result.error,undefined);
  assert.equal(result.ownerBooking,'616617000160727056');
  assert.equal(result.calls.length,1);
  assert.equal(result.calls[0][3],'(ID == 173309000005274054 && Booking_Id == "616617000160727056")');
  assert.equal(result.calls[0][5],2);
});

test('visible correct ownership avoids fallback; foreign ownership and changed status fail',()=>{
  assert.equal(verify({ownerBooking:'616617000160727056'}).calls.length,0);
  for(const options of [{ownerBooking:'another'},{fields:{Status:'PENDING'}},{report:'All_Travellers_Payments'},{fields:{ID:'invalid'}}]) {
    const result=verify(options);assert.ok(result.error);assert.equal(result.calls.length,options.fields?.Status ? 1 : 0);
  }
});

test('missing, failed, ambiguous, foreign or changed membership never accepts the refund',()=>{
  for(const response of [
    {code:3100},{code:5000,data:[]},{code:3000,data:[]},
    {code:3000,data:[row({ID:'other',Status:'SUCCESS'})]},
    {code:3000,data:[row({ID:'173309000005274054',Status:'PENDING'})]},
    {code:3000,data:[row({ID:'173309000005274054',Status:'SUCCESS'}),row({ID:'173309000005274054',Status:'SUCCESS'})]}
  ]) {
    const result=verify({response});assert.ok(result.error);assert.equal(result.ownerBooking,'');
  }
});
