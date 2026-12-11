const {chromium}=require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
(async()=>{
 const root=path.resolve('output/pdf-replacement-20261113');
 const rows=JSON.parse(fs.readFileSync(path.join(root,'records-before.json'),'utf8'));
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const page=await browser.newPage();
  await page.route('https://invoice-render.test/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/')return route.fulfill({body:'<!doctype html><html><head></head><body></body></html>',contentType:'text/html'});
   const file=path.join(process.cwd(),'app',url.pathname);
   return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.png')?'image/png':'font/ttf'});
  });
  await page.goto('https://invoice-render.test/');
  await page.addScriptTag({path:'app/scripts/trip-invoice-pdf.js'});
  for(const row of rows){
   const bytes=Buffer.from(await page.evaluate(async model=>Array.from(new Uint8Array(await (await AccountingManagerApp.buildSalesInvoicePdf(model)).arrayBuffer())),row.newModel));
   assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
   fs.writeFileSync(path.join(root,row.Subject+'.pdf'),bytes);
   row.newSnapshot=JSON.stringify(row.newModel);row.newHash=crypto.createHash('sha256').update(row.newSnapshot).digest('hex');
   row.pdfBase64=bytes.toString('base64');row.pdfSha256=crypto.createHash('sha256').update(bytes).digest('hex');
   console.log(JSON.stringify({invoice:row.Subject,bytes:bytes.length,base64Length:row.pdfBase64.length,hash:row.pdfSha256}));
  }
  fs.writeFileSync(path.join(root,'prepared.json'),JSON.stringify(rows,null,2));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
