const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const service=fs.readFileSync('crm/sync-integrity/syncservicesfromezuswithtoken.dg','utf8');
const work=fs.readFileSync('crm/sync-integrity/sync_simplework.dg','utf8');
// Run actual Deluge preflight and lookup branches with deterministic CRM adapters.
function run(body,inputs={},db={},options={}) {
  const ctx=vm.createContext({});
  vm.runInContext(`
    function Map(){return {};};function List(){return [];};
    function ifnull(v,f){return v==null?f:v;};function isnull(v){return v==null;};
    Object.defineProperties(Object.prototype,{
      get:{value:function(k){return this[k]==null?null:this[k];}},
      put:{value:function(k,v){this[k]=v;}},
      keys:{value:function(){return Object.keys(this);}},
      size:{value:function(){return Object.keys(this).length;}},
      isEmpty:{value:function(){return Object.keys(this).length===0;}},
      containKey:{value:function(k){return Object.hasOwn(this,k);}},
      toString:{value:function(){return JSON.stringify(this);},configurable:true}
    });
    String.prototype.toLong=String.prototype.toDecimal=function(){if(!Number.isFinite(Number(this)))throw Error('Invalid number');return Number(this);};
    String.prototype.matches=function(s){return new RegExp(s).test(this);};
    String.prototype.contains=function(s){return this.includes(s);};
    String.prototype.replaceAll=function(a,b){return this.replace(new RegExp(a,'g'),b);};
    Number.prototype.toDecimal=function(){return Number(this);};
    var res={error:false};var standalone={};var zoho={crm:{}};
  `,ctx);
  const inside=v=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(v))+')',ctx);
  for(const [k,v]of Object.entries(inputs))ctx[k]=inside(v);
  ctx.standalone.settlements_readBookingRows=()=>inside({data:Object.values(db.Booking_Services||{})});
  ctx.zoho.crm.getRecordById=(m,id)=>inside(db[m]?.[id]||{});
  ctx.zoho.crm.searchRecords=()=>{if(options.searchFailure)throw Error('CRM unavailable');return inside(options.matches??[]);};
  ctx.standalone.jobs_query=q=>{
    if(options.financeFailure)throw Error('CRM financial read unavailable');
    const [,module,field,id]=q.match(/from (\w+) where (\w+) = '([^']+)'/);
    return inside({data:Object.values(db[module]||{}).filter(r=>r[field]?.id===id),more_records:false});
  };
  let recalcCalls=0;
  ctx.standalone.wmc_recalculatesuppliersettlementsforbooking=()=>{recalcCalls++;return inside(options.recalc||{error:false});};
  const vars=[...new Set([...body.matchAll(/\b(\w+)\s*=(?!=)/g)].map(m=>m[1]))].filter(v=>!Object.hasOwn(inputs,v)&&v!=='res');
  const js=body.replace(/for each\s+(\w+) in ([^{\n]+)(?=\{|\n)/g,'for(const $1 of $2)');
  const result=vm.runInContext('(function(){let '+vars.join(',')+';'+js+';return res;})()',ctx);
  return {result:typeof result==='string'?JSON.parse(result):result,recalcCalls};
}
const preflight=service.slice(service.indexOf('// SUPPLIER CHANGE PREFLIGHT'),service.indexOf('// END SUPPLIER CHANGE PREFLIGHT'));
function fixture(){
  return {Booking_Services:{'3':{id:'3',Supplier:{id:'10'},Ezus_Supplier_Reference:'old',Supplier_Settlement:{id:'7'}}},
    Supplier_Settlements:{'7':{id:'7',Booking:{id:'1'},Technical_Key:'1:10',Supplier:{id:'10'}}}};
}
const incoming={bookingId:'1',toUpdate:[{id:'3',Supplier:'20',Ezus_Supplier_Reference:'new'}]};
test('empty financial relationships allow a supplier change without mutating its settlement',()=>{
  const db=fixture(),before=JSON.stringify(db);
  assert.equal(run(preflight,incoming,db).result.error,false);
  assert.equal(JSON.stringify(db),before);
});
for(const [module,field]of [['Supplier_Invoices','Supplier_Settlement'],['Inv_Set_Allocations','Vendor_Settlement'],['Supplier_Pay_Allocations','Supplier_Settlement']]){
  test(module+' blocks supplier changes even with empty cached totals',()=>{
    const db=fixture();db[module]={'9':{[field]:{id:'7'}}};
    const r=run(preflight,incoming,db).result;
    assert.equal(r.error,true);assert.match(r.message,/invoices or payments/);
  });
}
test('cancelled service name-only updates preserve the supplier and paid settlement',()=>{
  const db=fixture();db.Supplier_Settlements['7'].Total_Paid=100;
  const patch={id:'3',Name:'c/1'},before=JSON.stringify(patch);
  const r=run(preflight,{bookingId:'1',toUpdate:[patch]},db).result;
  assert.equal(r.error,false);
  assert.equal(JSON.stringify(patch),before);
});
test('supplier-only updates preserve the omitted reference',()=>{
  const db=fixture();db.Supplier_Settlements['7'].Total_Paid=100;
  assert.equal(run(preflight,{bookingId:'1',toUpdate:[{id:'3',Supplier:'10'}]},db).result.error,false);
});
for(const Supplier of [null,''])test('explicit empty supplier remains blocked: '+Supplier,()=>{
  const r=run(preflight,{bookingId:'1',toUpdate:[{id:'3',Supplier}]},fixture()).result;
  assert.equal(r.error,true);assert.match(r.message,/remove the CRM supplier/);
});
test('reference-only changes still enforce financial guards',()=>{
  const db=fixture();db.Supplier_Settlements['7'].Technical_Key='1:other';db.Supplier_Settlements['7'].Total_Paid=100;
  assert.equal(run(preflight,{bookingId:'1',toUpdate:[{id:'3',Ezus_Supplier_Reference:'new'}]},db).result.error,true);
});
test('CRM lookup loss cannot clear a previously resolved supplier',()=>{
  const r=run(preflight,{bookingId:'1',toUpdate:[{id:'3',Supplier:null,Ezus_Supplier_Reference:'old'}]},fixture()).result;
  assert.equal(r.error,true);assert.match(r.message,/remove the CRM supplier/);
});
test('financial read failure and wrong booking membership stop supplier changes',()=>{
  assert.equal(run(preflight,incoming,fixture(),{financeFailure:true}).result.error,true);
  const db=fixture();db.Supplier_Settlements['7'].Booking.id='other';
  assert.equal(run(preflight,incoming,db).result.error,true);
});
test('unchanged suppliers are not blocked by their existing paid settlement',()=>{
  const db=fixture();db.Supplier_Settlements['7'].Total_Paid=100;
  const input={bookingId:'1',toUpdate:[{id:'3',Supplier:'10',Ezus_Supplier_Reference:'old'}]};
  assert.equal(run(preflight,input,db).result.error,false);
});
const lookupStart=service.indexOf('if(supplierRefsSet.size() > 0)\n{\n\tallRefs');
const lookup=service.slice(lookupStart,service.indexOf('supplierTpRefsSet = Map();',lookupStart));
const lookupInput={supplierRefsSet:{ref:true},supplierModule:'Vendors',supplierEzusApiField:'Ezus_Supplier_API',supplierIdByRef:{},supplierRecordById:{}};
test('ambiguous and failed supplier searches fail closed',()=>{
  assert.equal(run(lookup,lookupInput,{}, {searchFailure:true}).result.error,true);
  assert.equal(run(lookup,lookupInput,{}, {matches:[{id:'10',Ezus_Supplier_API:'ref'},{id:'20',Ezus_Supplier_API:'ref'}]}).result.error,true);
  assert.equal(run(lookup,lookupInput,{}, {matches:{code:'NO_PERMISSION'}}).result.error,true);
});
test('duplicate CRM suppliers sharing a fallback TP code are rejected',()=>{
  const start=service.indexOf('if(supplierTpRefsSet.size() > 0)');
  const end=service.indexOf('resolvedSupplierIdByEzusRef = Map();',start);
  const input={supplierTpRefsSet:{CODE:true},supplierModule:'Vendors',supplierTpReferenceField:'TP_Reference',
    supplierEzusApiField:'Ezus_Supplier_API',supplierIdByTpRef:{},supplierRecordById:{}};
  const matches=[{id:'10',TP_Reference:'CODE',Ezus_Supplier_API:''},{id:'20',TP_Reference:'CODE',Ezus_Supplier_API:''}];
  assert.equal(run(service.slice(start,end),input,{}, {matches}).result.error,true);
});
test('a unique supplier or a genuinely empty supplier search is valid',()=>{
  assert.equal(run(lookup,lookupInput,{}, {matches:[{id:'10',Ezus_Supplier_API:'ref'}]}).result.error,false);
  assert.equal(run(lookup,lookupInput,{}, {matches:[]}).result.error,false);
});
const reconciliation=work.slice(work.indexOf('// Confirm reconciliation'),work.indexOf('if(shouldPersistAlternativeAfterServices)'));
test('completion requires a confirmed recalculation, not an enqueued job',()=>{
  const success=run(reconciliation,{bookingId:'1'});
  assert.equal(success.recalcCalls,1);assert.equal(success.result.error,false);
  const blocked=run(reconciliation,{bookingId:'1',res:{error:true,success:false,completed:false}}, {}, {recalc:{error:true,message:'A calculation is already running'}});
  assert.equal(blocked.recalcCalls,1);assert.equal(blocked.result.services_synchronized,true);
  assert.equal(blocked.result.settlements_reconciled,false);
  assert.equal(blocked.result.error,true);assert.equal(blocked.result.completed,false);
  assert.match(blocked.result.message,/already running/);
});
