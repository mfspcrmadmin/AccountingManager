const {chromium}=require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
const page=await browser.newPage();page.on('pageerror',e=>console.log(e.message));
const html=fs.readFileSync('app/widget.html','utf8');
const css=[...html.matchAll(/href="\.\/(styles\/[^\"]+)"/g)].map(m=>fs.readFileSync('app/'+m[1],'utf8')).join('\n');
await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link[^>]*>/g,'')+'<style>'+css+'</style>');
for(const name of ['table-columns','invoice-name','prepayments','operations']) await page.addScriptTag({content:(name==='operations' ? 'AccountingManagerApp.createPrepaymentsWorkspace=null;' : '')+fs.readFileSync('app/scripts/'+name+'.js','utf8').replace('  controls();','  global.renderTestCards = function(data) { selectedType = "card-purchases"; records = data; headers(); tableBody.innerHTML = data.map(cardRow).join(""); };')});
await page.evaluate(()=>{
const ns=AccountingManagerApp;
renderTestCards([{id:'card1',Name:'Card purchase',Amount:150,Accounting_Status:'Pending invoice'}]);
const cards=document.getElementById('operations-table-wrap');cards.classList.add('is-card-purchases');cards.hidden=false;
const pre=document.createElement('div');pre.innerHTML=[true,false].map(show=>ns.prepaymentsModel.paymentTable([{payment:{id:'p1',Name:'Deposit',Amount:150,Percent:100,Accounting_Status:'Pending invoice',Due_Date:'2026-10-21'},group:{request:{}}}], '2026-10-21',show,'open')).join('');
document.querySelectorAll("style").forEach(s=>document.head.appendChild(s));document.body.replaceChildren(pre,cards);document.body.className='accounting-widget';
for(const key of ['prepayments','prepaymentsByRequest','cardPurchases']) ns.tableColumns.refreshWidths(key);
});
for(const width of [1440,768,390]){
await page.setViewportSize({width,height:900});await page.waitForTimeout(150);
const rows=await page.locator('.card-purchase-review-cell:has(.prepayment-row-actions)').evaluateAll(cells=>cells.map(cell=>{const r=cell.getBoundingClientRect();return {width:r.width, controls:[...cell.querySelectorAll('.prepayment-row-actions > button,.prepayment-row-actions > input')].map(b=>{const a=b.getBoundingClientRect();return {left:a.left-r.left,right:r.right-a.right,width:a.width}})};}));
assert.equal(rows.length,3);for(const row of rows)for(const control of row.controls){assert.ok(control.left>=4&&control.right>=4,JSON.stringify({width,row}));assert.ok(control.width>=14,JSON.stringify({width,row}));}
console.log(width,JSON.stringify(rows));
await page.screenshot({path:'_local/action-columns-'+width+'.png'});
}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});






