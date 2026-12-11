const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Execute the actual Deluge membership guard with its small read-only task shim.
// Creator hides Booking_Id in All_Refunds even when its criteria can filter it.
const source = fs.readFileSync('crm/refunds/booking_refunds_read.dg','utf8');
const guard = source.slice(source.indexOf('id = ifnull(row.get("ID")'),source.indexOf('ids.add(id)'));
class Row extends Map { put(key,value){this.set(key,value);} }
function verify(fields, response = {code:3000,data:[new Row([['ID','11']])]}, duplicate = false) {
  const calls = [], row = new Row(Object.entries(fields));
  const context = {row,bookingId:'123',ids:{contains:()=>duplicate},ifnull:(value,fallback)=>value == null?fallback:value,
    List:()=>[],zoho:{creator:{getRecords:(...args)=>{calls.push(args);return new Row(Object.entries(response));}}}};
  vm.createContext(context);
  vm.runInContext('String.prototype.matches = function(pattern) { return new RegExp(pattern).test(this); };',context);
  // Deluge List.size() has the same semantics as JavaScript Array.length.
  const executable = guard.replace(/members\.size\(\)/g,'members.length').replace(/members\.get\(0\)/g,'members[0]');
  let error;
  try { vm.runInContext(executable,context); } catch(e) { error=String(e); }
  return {row,calls,error};
}
test('hidden Booking_Id is assigned only after exact Creator membership confirmation',()=>{
  const result=verify({ID:'11'});
  assert.equal(result.error,undefined);assert.equal(result.row.get('Booking_Id'),'123');
  assert.equal(result.calls.length,1);
  assert.equal(result.calls[0][3],'(ID == 11 && Booking_Id == "123")');
});
test('visible correct Booking_Id requires no additional query',()=>{
  const result=verify({ID:'11',Booking_Id:'123'});assert.equal(result.error,undefined);assert.equal(result.calls.length,0);
});
test('foreign, duplicate and invalid refund identities fail before the fallback query',()=>{
  for(const [fields,duplicate] of [[{ID:'11',Booking_Id:'456'},false],[{ID:'11'},true],[{ID:'bad'},false]]) {
    const result=verify(fields,undefined,duplicate);assert.ok(result.error);assert.equal(result.calls.length,0);
  }
});
test('missing, foreign, ambiguous and failed membership results never bind the refund to a Booking',()=>{
  for(const response of [{code:9280},{code:3000,data:[]},{code:3000,data:[new Row([['ID','22']])]},{code:3000,data:[new Row([['ID','11']]),new Row([['ID','11']])]},{code:5000,data:[]}]) {
    const result=verify({ID:'11'},response);assert.match(result.error,/could not be verified/);assert.equal(result.row.has('Booking_Id'),false);
  }
});
