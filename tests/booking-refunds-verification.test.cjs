const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('crm/refunds/booking_refunds_manage.dg','utf8');
const append=source.slice(source.indexOf('    history = history.trim();'),source.indexOf('    if(history.length() > 60000)'));
const verification=source.slice(source.indexOf('        finalMatches = false;'),source.indexOf('    if(!verified)')).replace(/\s*}\s*$/,'');
function context(values){const c=vm.createContext({ifnull:(value,fallback)=>value==null?fallback:value,...values});vm.runInContext('String.prototype.toDecimal=function(){return Number(this)};',c);return c;}
test('first Creator review history has no leading newline and retains JSON content',()=>{
 const entry={status:'SUCCESS',note:'Provider checked'};
 const c=context({history:'',audit:{toString:()=>JSON.stringify(entry)}});vm.runInContext(append,c);
 assert.equal(c.history,JSON.stringify(entry));assert.equal(c.history,c.history.trim());
});
test('additional review appends a newline without changing prior entries or note content',()=>{
 const first=JSON.stringify({note:' original note '});const next=JSON.stringify({note:' next note '});
 const c=context({history:'\n'+first+'\n',audit:{toString:()=>next}});vm.runInContext(append,c);
 assert.equal(c.history,first+'\n'+next);
});
function verified(overrides={}){
 const history=JSON.stringify({status:'SUCCESS',note:'Provider checked'});
 const row={ID:'11',Status:'SUCCESS',Final_Amount_Refunded:'440.00',Refund_Fees_FX_Differences:'6.42',Refund_Review_History:history,...overrides};
 const c=context({item:new Map(Object.entries(row)),refundId:'11',status:'SUCCESS',expenseText:'6.42',finalText:'440',history:'\n'+history,verified:false});
 vm.runInContext(verification,c);return c.verified;
}
test('Creator trimming outer history whitespace and formatting decimal amounts does not reject a confirmed save',()=>assert.equal(verified(),true));
test('real concurrent changes to status, amounts or audit history still fail verification',()=>{
 for(const row of [{Status:'FAILED'},{Final_Amount_Refunded:'439.99'},{Refund_Fees_FX_Differences:'6.43'},{Refund_Review_History:'{"status":"SUCCESS","note":"Someone changed the review"}'},{ID:'22'}])assert.equal(verified(row),false);
});
