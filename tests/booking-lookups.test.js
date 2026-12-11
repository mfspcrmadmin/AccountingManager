const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function fixture(fail) {
  const window = {};
  for (const file of ['helpers', 'remote-data']) vm.runInNewContext(fs.readFileSync('app/scripts/' + file + '.js', 'utf8'), { window });
  const helpers = window.AccountingManagerApp.helpers;
  const remote = window.AccountingManagerApp.createRemoteDataModule({
    MODULES: {bookings:'Deals'}, BOOKING_BROWSER_FIELDS:['id','Accounting_Rep','Accounting_Rep.first_name','Accounting_Rep.last_name'], helpers,
    resolveCoqlFields:async (_, fields)=>fields, escapeCoqlValue:String, debugError(){},
    crm:{coql:async query=>{assert.match(query,/Accounting_Rep.first_name/); if(fail) throw Error('Offline'); return [{id:'1',Accounting_Rep:{id:'u',name:null},'Accounting_Rep.first_name':'Alberto ','Accounting_Rep.last_name':'Bravo',Account_Name:{id:'a'},'Account_Name.Account_Name':'Agency'}];}}
  });
  return {remote,helpers};
}
test('Booking hydration recovers complete user names and agency labels while retaining lookup IDs', async()=>{
  const {remote,helpers}=fixture();
  const [row]=await remote.hydrateBookingPageRecords([{id:'1'}]);
  assert.equal(helpers.getLookupName(row.Accounting_Rep),'Alberto Bravo');
  assert.equal(row.Accounting_Rep.id,'u');
  assert.equal(helpers.getLookupName(row.Account_Name),'Agency');
  assert.equal(row.Account_Name.id,'a');
});
test('page lookups remain readable when detailed hydration fails',async()=>{
  const {remote,helpers}=fixture(true);
  const [row]=await remote.hydrateBookingPageRecords([{id:'1',Accounting_Rep:{id:'u',name:null},'Accounting_Rep.first_name':'Rebecca','Accounting_Rep.last_name':'Bautista'}]);
  assert.equal(helpers.getLookupName(row.Accounting_Rep),'Rebecca Bautista');
});
test('lookup display supports CRM user and account response shapes and preserves empty values',()=>{
  const {helpers}=fixture();
  for(const [value,expected] of [[{id:'u',full_name:'Full User'},'Full User'],[{id:'u',first_name:'First',last_name:'Last'},'First Last'],[{id:'a',Account_Name:'Agency'},'Agency'],[{id:'u'},''],[null,''],[{name:'Existing'},'Existing']]) assert.equal(helpers.getLookupName(value),expected);
});
