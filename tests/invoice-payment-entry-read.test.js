const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const {transpile}=require('./helpers/deluge-registration-harness');
function setup(rows) {
 const ctx=vm.createContext({});
 vm.runInContext(`function List(){return [];} function ifnull(v,d){return v==null?d:v;}
 Object.defineProperties(Object.prototype,{get:{value:function(k){return this[k]==null?null:this[k];}},put:{value:function(k,v){this[k]=v;}},containKey:{value:function(k){return Object.hasOwn(this,k);}},toString:{value:function(){return JSON.stringify(this);},configurable:true}});
 Array.prototype.add=function(v){this.push(v)};Array.prototype.size=function(){return this.length};Array.prototype.contains=function(v){return this.includes(v)};
 String.prototype.toList=function(s){return this.split(s)};String.prototype.toMap=function(){return JSON.parse(this)};String.prototype.toLong=function(){return Number(this)};String.prototype.matches=function(s){return new RegExp('^(?:'+s+')$').test(this)};`,ctx);
 const inside=o=>vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify(o))+')',ctx),queries=[];
 ctx.zoho={crm:{getRecordById:(m,id)=>inside(rows.find(r=>r.id===String(id))||{})}};
 ctx.invoke=options=>{
  const query=JSON.parse(options.parameters).select_query; queries.push(query);
  const offset=Number(query.match(/limit (\d+), 200/)[1]);
  // Model the CRM limitation reproduced against PORSOL: two wildcard patterns miss rows.
  const bad=query.includes("PAY-MULTI-%-");
  const selected=bad?[]:rows.slice(offset,offset+200).map(r=>({id:r.id}));
  return inside({responseCode:selected.length?200:204,responseText:JSON.stringify({data:selected})});
 };
 vm.runInContext(transpile(fs.readFileSync('crm/invoice-edit/supplierInvoiceEdit_read.dg','utf8')),ctx);
 return {queries,run:(module='Accounting_Entries',field='Payment_Source',id='616617000165720304')=>JSON.parse(ctx.supplierInvoiceEdit_read(module,field,id))};
}
test('finds shared PORSOL payment entry and all supported legacy naming formats',()=>{
 const pid='616617000165720304', rows=[{id:'1',Name:'PAY-MULTI-MULTI-'+pid},{id:'2',Name:'VENDOR-PAY-'+pid},{id:'3',Name:'Supplier_Payment_'+pid}];
 const f=setup(rows),r=f.run();assert.equal(r.success,true,r.message);assert.deepEqual(r.records,rows);
 assert.ok(f.queries[0].includes("Name like '%-"+pid+"'"));
});
test('rejects unrelated suffix matches without hiding additional pages or multiple valid entries',()=>{
 const pid='616617000165720304';const rows=Array.from({length:200},(_,i)=>({id:String(i+1),Name:'OTHER-'+pid}));rows.push({id:'201',Name:'PAY-MULTI-MULTI-'+pid},{id:'202',Name:'INV-PAY-'+pid});
 const f=setup(rows),r=f.run();assert.equal(r.success,true,r.message);assert.equal(r.records.length,2);assert.equal(f.queries.length,2);
});
test('preserves ordinary lookup reads and rejects invalid payment identifiers before querying',()=>{
 const f=setup([{id:'1',Name:'Ordinary invoice entry'}]);assert.equal(f.run('Accounting_Entries','Supplier_Invoice','1').records.length,1);
 const invalid=setup([]);assert.equal(invalid.run('Accounting_Entries','Payment_Source','1 OR 1').success,false);assert.equal(invalid.queries.length,0);
});
