/* Supplied live Deluge stays in memory. This simulator performs no CRM calls.
 * Run runContract({original, proposed}) from an authenticated in-memory caller.
 * The sibling supplies only a generic interpreter, never function sources.
 */
const {translate, runtime} = require('../../bookingsManager/tests/sync-checked-writers.contract.cjs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function simulate(source, fixture, args) {
  const ctx = vm.createContext({});
  vm.runInContext(runtime, ctx);
  ctx.input = JSON.stringify(fixture);
  vm.runInContext(`
    var f=JSON.parse(input); records=f.records; events=[];
    function __choose(condition,yes,no){return condition?yes:no;}
    String.prototype.toList=function(sep){return String(this).split(sep);};
    String.prototype.toDecimal=Number.prototype.toDecimal=function(){return Number(this);};
    Number.prototype.round=function(n){return Math.round((Number(this)+Number.EPSILON)*10**n)/10**n;};
    zoho.crm.getRecordById=(m,id)=>{events.push(['get',m,String(id)]);return __wrap(records[m+':'+id]||{});};
    zoho.crm.updateRecord=(m,id,row)=>{events.push(['update',m,String(id),JSON.parse(JSON.stringify(row))]);return __wrap({id:String(id)});};
    function __coql(q) {
      const sql=q.get('select_query');events.push(['query',sql]);
      const module=sql.match(/ from (\\w+)/i)[1];
      if(f.queryError===module)return __wrap({responseCode:403,responseText:'Denied'});
      const filter=sql.match(/where (\\w+) (=|in) (.+?) order by/i);
      const ids=[...filter[3].matchAll(/'([^']+)'/g)].map(x=>x[1]);
      const offset=Number(sql.match(/limit (\\d+),/)[1]);
      let rows=Object.values(records).filter(x=>x.__module===module && ids.includes(String(x[filter[1]]?.id??x[filter[1]])));
      rows.sort((a,b)=>Number(a.id)-Number(b.id));
      const more=rows.length>offset+200;rows=rows.slice(offset,offset+200);
      if(f.badGroup && / in /.test(sql))rows=[...rows,rows[0]];
      if(f.missingGroupLookup && / in /.test(sql) && rows[0])rows[0]={...rows[0],Supplier_Invoice:null};
      return __wrap({responseCode:rows.length?200:204,responseText:JSON.stringify({data:rows,info:{more_records:more}})});
    }
    standalone.supplierInvoiceEdit_read=(m,field,id)=>{
      events.push(['hydrateQuery',m,field,id]);
      let rows=Object.values(records).filter(x=>x.__module===m && String(x[field]?.id??x[field])===String(id));
      if(f.duplicateRead && field==='Supplier_Payment')rows=[rows[0],rows[0]];
      for(const row of rows)events.push(['hydrated',m,row.id]);
      return JSON.stringify({success:true,records:rows});
    };
    standalone.supplierInvoiceEdit_write=()=>{throw Error('Unexpected business write');};
    standalone.rebuildSupplierSettlementTotals=(ids)=>{events.push(['rebuild',ids]);return JSON.stringify(f.rebuildReply||{error:false,warning_count:0});};
  `, ctx);
  const prepared=source.replace(/= if\(/g,'= __choose(').replace(/invokeurl\s*\[[\s\S]*?\]/g, text=>/groupQuery\.toString\(\)|groupPayload/.test(text)?'__coql(groupQuery)':'__coql(queryMap)');
  const name=source.match(/^string standalone\.(\w+)/)[1];
  vm.runInContext(translate(prepared), ctx);
  ctx.args=JSON.stringify(args);
  const output=vm.runInContext(`JSON.stringify(${name}(...JSON.parse(args)))`,ctx);
  let result=JSON.parse(output);if(typeof result==='string')result=JSON.parse(result);
  return {result,events:JSON.parse(vm.runInContext('JSON.stringify(events)',ctx))};
}

function dataset(n=2, splits=false, perInvoice=1) {
  const records={};
  const put=(m,r)=>records[m+':'+r.id]={...r,__module:m};
  for(const id of (splits?['1','2']:['1']))put('Supplier_Settlements',{id,Name:'S'+id,Total_Service_Cost:100*n,Service_Count:1});
  put('Supplier_Payments',{id:'900',Status:'Paid'});
  for(let i=0;i<n;i++) {
    const id=String(100+i);
    put('Supplier_Invoices',{id,Supplier_Settlement:{id:'1'},Total_Payable_Amount:100,Amount_Paid:100,Status:'Approved'});
    for(let j=0;j<perInvoice;j++)put('Supplier_Pay_Allocations',{id:String(1000+i*10000+j),Supplier_Invoice:{id},Supplier_Payment:{id:'900'},Allocated_Amount:100/perInvoice});
    if(splits)for(const sid of ['1','2'])put('Inv_Set_Allocations',{id:String(500+i*2+Number(sid)),Vendor_Settlement:{id:sid},Vendor_Invoice:{id},Allocated_Amount:sid==='1'?30:70,Status:'Active'});
  }
  return {records};
}

function runContract({original,proposed}) {
  let passed=0;const metrics=[];
  const test=(label,fn)=>{try{fn();passed++;}catch(e){e.message=label+': '+e.message;throw e;}};
  const rebuild='rebuildsuppliersettlementtotals';
  const count=(run,kind,module)=>run.events.filter(e=>e[0]===kind && (kind==='query'?e[1].includes(' from '+module+' '):e[1]===module)).length;
  function compare(f,args=['1']) {
    const before=simulate(original[rebuild],f,args),after=simulate(proposed[rebuild],f,args);
    assert.deepEqual(after.result,before.result);
    assert.deepEqual(after.events.filter(x=>x[0]==='update'),before.events.filter(x=>x[0]==='update'));
    return {before,after};
  }
  for(const n of [0,1,2,20,21,41])test('equivalent totals for '+n+' invoices',()=>{
    const pair=compare(dataset(n));assert.equal(pair.after.result.error,false);
    if(n===20)metrics.push({scenario:'20 invoices, one settlement',before:count(pair.before,'query','Supplier_Pay_Allocations'),after:count(pair.after,'query','Supplier_Pay_Allocations')});
  });
  test('split invoices retain settlement-specific shares and share raw reads',()=>{
    const {before,after}=compare(dataset(2,true),['1|||2']);
    assert.equal(after.result.details[0].new_total_paid,60);assert.equal(after.result.details[1].new_total_paid,140);
    assert.equal(count(after,'get','Supplier_Invoices'),2);assert.equal(count(after,'get','Supplier_Payments'),1);
    metrics.push({scenario:'2 shared invoices, two settlements',before:count(before,'query','Supplier_Pay_Allocations'),after:count(after,'query','Supplier_Pay_Allocations')});
  });
  test('empty allocation lists are shared without losing mismatch warnings',()=>{
    const f=dataset(2,true);for(const k of Object.keys(f.records))if(k.startsWith('Supplier_Pay_Allocations:'))delete f.records[k];
    const {after}=compare(f,['1|||2']);assert.equal(count(after,'query','Supplier_Pay_Allocations'),1);assert.equal(after.result.warning_count,2);
  });
  for(const n of [99,100,101,201])test('full grouped pages fall back without losing records '+n,()=>compare(dataset(2,false,n)));
  for(const status of ['Cancelled','Rejected'])test('skip '+status,()=>{const f=dataset();f.records['Supplier_Invoices:100'].Status=status;compare(f);});
  test('skip pending registration',()=>{const f=dataset();Object.assign(f.records['Supplier_Invoices:100'],{Registration_Key:'x',Registration_Status:'Pending'});compare(f);});
  test('cancelled payment is excluded',()=>{const f=dataset();f.records['Supplier_Payments:900'].Status='Cancelled';compare(f);});
  test('reconciled payment is included',()=>{const f=dataset();f.records['Supplier_Payments:900'].Status='Reconciled';compare(f);});
  test('credit note and pending refund calculation is unchanged',()=>{const f=dataset();Object.assign(f.records['Supplier_Invoices:101'],{Invoice_Type:'Credit Note',Amount_Paid:0});delete f.records['Supplier_Pay_Allocations:11000'];compare(f);});
  test('overpayment warning survives',()=>{const f=dataset();f.records['Supplier_Pay_Allocations:1000'].Allocated_Amount=300;compare(f);});
  test('query rejection prevents settlement writes',()=>{const f=dataset();f.queryError='Supplier_Pay_Allocations';const r=simulate(proposed[rebuild],f,['1']);assert.equal(r.result.error,true);assert.equal(count(r,'update','Supplier_Settlements'),0);});
  for(const flag of ['badGroup','missingGroupLookup'])test(flag+' fails before writes',()=>{const f=dataset();f[flag]=true;const r=simulate(proposed[rebuild],f,['1']);assert.equal(r.result.error,true);assert.equal(count(r,'update','Supplier_Settlements'),0);});
  test('cache cannot survive a new invocation',()=>{const f=dataset();compare(f);f.records['Supplier_Pay_Allocations:1000'].Allocated_Amount=10;const {after}=compare(f);assert.equal(after.result.details[0].has_payment_mismatch,true);});
  test('original 5000-row per-invoice limit still fails closed',()=>{
    const r=simulate(proposed[rebuild],dataset(1,false,5000),['1']);assert.equal(r.result.error,true);assert.match(r.result.message,/pagination limit/);assert.equal(count(r,'update','Supplier_Settlements'),0);
  });
  function paymentFixture() {
    const f=dataset(2);Object.assign(f.records['Supplier_Payments:900'],{Payment_Amount:200,Currency:'EUR',Movement_Type:'Payment',Modified_Time:'v1'});
    const allocations=[{id:'1000',invoice_id:'100'},{id:'11000',invoice_id:'101'}].map(x=>({...x,currency:'EUR',movement:'Payment',before:100,after:100,invoice_version:'v1'}));
    for(const a of allocations)Object.assign(f.records['Supplier_Pay_Allocations:'+a.id],{Currency:'EUR',Movement_Type:'Payment',Modified_Time:'v1'});
    for(const id of ['100','101'])f.records['Supplier_Invoices:'+id].Modified_Time='v1';
    f.data={plans:[{id:'900',status:'Paid',accounting_status:null,books_id:null,date:null,account:'',currency:'EUR',movement:'Payment',before:200,after:200,allocations,accounting:{}}]};
    return f;
  }
  const pay='supplierinvoiceedit_payments';
  test('payment validation removes only duplicate hydrated reads',()=>{
    const f=paymentFixture(),args=['100','validate',JSON.stringify(f.data),'key'];
    const before=simulate(original[pay],f,args),after=simulate(proposed[pay],f,args);
    assert.equal(after.result.success,true);assert.deepEqual(after.result,before.result);
    assert.equal(count(before,'get','Supplier_Pay_Allocations'),2);assert.equal(count(after,'get','Supplier_Pay_Allocations'),0);
  });
  for(const change of ['Locked__s','Allocated_Amount','Supplier_Payment','Currency'])test('reject changed allocation '+change,()=>{
    const f=paymentFixture();f.records['Supplier_Pay_Allocations:1000'][change]=change==='Locked__s'?true:change==='Supplier_Payment'?{id:'901'}:change==='Allocated_Amount'?42:'USD';
    const r=simulate(proposed[pay],f,['100','validate',JSON.stringify(f.data),'key']);assert.equal(r.result.success,false);
  });
  test('reject duplicate hydrated allocation IDs',()=>{const f=paymentFixture();f.duplicateRead=true;assert.equal(simulate(proposed[pay],f,['100','validate',JSON.stringify(f.data),'key']).result.success,false);});
  test('reject duplicate snapshot IDs',()=>{const f=paymentFixture();f.data.plans[0].allocations[1]=f.data.plans[0].allocations[0];assert.equal(simulate(proposed[pay],f,['100','validate',JSON.stringify(f.data),'key']).result.success,false);});
  test('preserve final apply reads and conditional writers verbatim',()=>assert.equal(proposed[pay].slice(proposed[pay].indexOf('\n\t\tif(action == "apply")')),original[pay].slice(original[pay].indexOf('\n\t\tif(action == "apply")'))));
  if(original.settlementStage && proposed.settlementStage) {
    for(const batched of [false,true])test('settlement stage preserves batching '+batched,()=>{
      const data={batched,runStage:'settlements',journal:{settlement_ids:['1','2','3'],cursor:0}};
      const before=simulate(original.settlementStage,{},[JSON.stringify(data)]),after=simulate(proposed.settlementStage,{},[JSON.stringify(data)]);
      assert.deepEqual(after.result,before.result);
      assert.deepEqual(after.events.filter(x=>x[0]==='rebuild'),batched?[['rebuild','1']]:[['rebuild','1|||2|||3']]);
    });
    test('resumed settlement batch still processes only its next item',()=>{
      const data={batched:true,runStage:'settlements',journal:{settlement_ids:['1','2','3'],cursor:1}};
      const after=simulate(proposed.settlementStage,{},[JSON.stringify(data)]);assert.deepEqual(after.events,[['rebuild','2']]);assert.equal(after.result.stagePending,true);assert.equal(after.result.journal.cursor,2);
    });
    test('rebuild warnings prevent advancement',()=>{
      const data={batched:false,runStage:'settlements',journal:{settlement_ids:['1','2'],cursor:0}};
      const after=simulate(proposed.settlementStage,{rebuildReply:{error:false,warning_count:1,message:'Mismatch'}},[JSON.stringify(data)]);assert.match(after.result.failure,/Mismatch/);assert.equal(after.result.journal.stage,undefined);
    });
  }
  return {passed,metrics,scope:'In-memory simulation; no real financial function or write executed'};
}
module.exports={runContract,simulate,dataset};
