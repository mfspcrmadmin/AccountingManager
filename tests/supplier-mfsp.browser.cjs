// DOM assertions only. No screenshots, traces, PDFs or other preview artifacts.
const { chromium } = require('C:/Users/angela/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', e => { errors.push(e.message); console.error('Browser error:', e.message); });
    let html = fs.readFileSync('app/widget.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
    html = html.replace(/<link[^>]*href="\.\/([^"?]+)"[^>]*>/g, (_,file) => '<style>'+fs.readFileSync('app/'+file,'utf8')+'</style>');
    await page.setContent(html);
    for (const file of ['config','helpers','supplier-mfsp']) { await page.addScriptTag({path:`app/scripts/${file}.js`}); }
    await page.evaluate(async () => {
      const panel = document.getElementById('supplier-activity-panel'); document.body.replaceChildren(panel); panel.hidden = false;
      const ns = window.AccountingManagerApp, ref = id => ({id});
      const state = window.state = ns.createInitialState();
      Object.assign(state,{ supplierId:'vendor',supplier:{id:'vendor',Vendor_Name:'Supplier'},currentTab:'suppliers',supplierActivityTab:'invoices',supplierActivityRequests:{} });
      window.tables = {
        Supplier_Settlements: [
          {id:'s1',Supplier:ref('vendor'),Booking:ref('b1'),Currency:'EUR',Total_Service_Cost:650,First_Service_Date:'2026-01-02'},
          {id:'s2',Supplier:ref('vendor'),Booking:ref('b2'),Currency:'EUR',Total_Service_Cost:420,First_Service_Date:'2026-03-04'}],
        Supplier_Invoices:[{id:'inv',Name:'INV-SHARED',Supplier:ref('vendor'),Booking:ref('b1'),Supplier_Settlement:ref('s1'),Currency:'EUR',Invoice_Date:'2026-12-01',Status:'Received',Total_Payable_Amount:1000,Amount_Paid:500,Unpaid_Invoiced_Amount:500},
          ...Array.from({length:121},(_,i)=>({id:'extra-'+String(i).padStart(3,'0'),Name:'EXTRA-'+i,Supplier:ref('vendor'),Booking:ref('b3'),Currency:'EUR',Invoice_Date:'2026-01-01',Status:'Draft',Total_Payable_Amount:10}))],
        Inv_Set_Allocations:[{id:'split1',Vendor_Invoice:ref('inv'),Vendor_Settlement:ref('s1'),Allocated_Amount:600,Status:'Active'}, {id:'split2',Vendor_Invoice:ref('inv'),Vendor_Settlement:ref('s2'),Allocated_Amount:400,Status:'Active'}],
        Supplier_Invoice_Lines:[{id:'line1',Supplier_Invoice:ref('inv'),Booking_Service:ref('svc1'),Service_Date:'2026-01-02',Amount:555},{id:'line2',Supplier_Invoice:ref('inv'),Booking_Service:ref('svc2'),Service_Date:'2026-03-04',Amount:333}],
        Booking_Services:[{id:'svc1',Name:'Hotel',Product_Description:'Hotel service',Supplier_Settlement:ref('s1'),Booking:ref('b1'),Service_Date:'2026-01-02'},{id:'svc2',Name:'Tour',Product_Description:'Tour service',Supplier_Settlement:ref('s2'),Booking:ref('b2'),Service_Date:'2026-03-04'}],
        Deals:[{id:'b1',Deal_Name:'Anderson family',MFSP_Reference:'MFSP-1'},{id:'b2',Deal_Name:'Smith trip',MFSP_Reference:'MFSP-2'},{id:'b3',MFSP_Reference:'MFSP-3'}],
        Supplier_Pay_Allocations:[{id:'a1',Supplier:ref('vendor'),Supplier_Invoice:ref('inv'),Supplier_Payment:ref('pay'),Supplier_Settlement:ref('s1'),Allocated_Amount:500}],
        Supplier_Payments:[{id:'pay',Name:'PAY-SHARED',Status:'Paid',Payment_Date:'2026-12-02',Payment_Amount:1500,Currency:'EUR',Payment_Account:{id:'account',name:'Bank account'}}]
      };
      window.calls=[]; window.opened=[]; window.exported=[]; window.failNext='';
      window.workspace = ns.createSupplierMfspWorkspace({state,helpers:ns.helpers,document,root:document.getElementById('supplier-mfsp-workspace'),
        elements:Object.fromEntries(['supplierInvoicesEmpty','supplierPaymentsEmpty','supplierInvoicesTableWrap','supplierPaymentsTableWrap','supplierHistoryPagination','supplierExportInvoices','supplierExportPayments','supplierActivityStats','supplierActivityCount'].map(key=>[key,document.getElementById(key.replace(/[A-Z]/g,m=>'-'+m.toLowerCase()))])),
        debugError(){},openDetail:(type,id)=>opened.push([type,id]),openLetter:id=>opened.push(['letter',id]),exportRows:(headers,rows,tab)=>exported.push({headers,rows,tab}),
        getRecord:async (module,id)=>tables[module]?.find(row=>row.id===id),
        fetchPage:async (module,fields,query)=>{
          calls.push({module,...query});
          if(window.failNext===module){window.failNext='';throw Error('Network unavailable');}
          if(window.holdNext===module){window.holdNext='';await new Promise(resolve=>window.releaseRead=resolve);}
          const field=query.whereClause.split(' in ')[0], ids=[...query.whereClause.matchAll(/'([^']*)'/g)].map(m=>m[1]);
          const rows=(tables[module]||[]).filter(row=>ids.includes(String(typeof row[field]==='object'?row[field]?.id:row[field]||''))).sort((a,b)=>a.id.localeCompare(b.id));
          const start=(query.page-1)*50;return {records:rows.slice(start,start+50).map(row=>{
            if(window.omitInvoiceProjection&&module==='Inv_Set_Allocations'){const copy={...row};delete copy.Vendor_Invoice;return copy;}
            return row;
          }),hasMore:rows.length>start+50};
        }});
      ['mfsp','invoices','payments'].forEach(tab=>document.getElementById('supplier-related-tab-'+tab).addEventListener('click',()=>workspace.activate(tab)));
      workspace.render();
      if(calls.length) throw Error('Opening supplier loaded history');
      await workspace.invalidate();
      if(calls.length) throw Error('Unrequested refresh loaded history');
    });
    const root=page.locator('#supplier-mfsp-workspace'), content=page.locator('[data-mfsp-content]');
    assert.equal(await page.locator('#supplier-related-tab-invoices').getAttribute('aria-selected'),'true');
    assert.equal(await page.evaluate(()=>calls.length),0);
    await page.getByRole('button',{name:'Load invoices',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('[data-mfsp-invoice]'));
    assert.equal(await page.evaluate(()=>calls.filter(c=>c.module==='Supplier_Pay_Allocations'&&c.whereClause.startsWith('Supplier in')).length),0);
    assert.match(await content.locator('thead').innerText(),/Payment date/);
    assert.match(await content.locator('tbody tr').filter({has:page.locator('[data-mfsp-invoice="inv"]')}).innerText(),/02 Dec 2026|02\/12\/2026|2 Dec 2026/);
    await page.locator('#supplier-related-tab-mfsp').click();
    await page.waitForFunction(()=>document.querySelector('[data-mfsp-group]'));
    assert.equal(await content.locator('[data-mfsp-group="b3|EUR"]').count(),0);
    await page.locator('[data-mfsp-filter="booking"]').fill('andERson');
    assert.equal(await content.locator('tbody tr').count(),1);
    await page.locator('[data-mfsp-clear]').click();
    assert.match(await content.innerText(), /MFSP-1/);
    const row1=content.locator('tbody tr').filter({has:page.locator('[data-mfsp-group="b1|EUR"]')});
    assert.match(await row1.innerText(),/EUR 600\.00[\s\S]*EUR 500\.00[\s\S]*EUR 100\.00/);
    assert.equal(await page.evaluate(()=>calls.filter(c=>c.module==='Supplier_Invoices'&&c.whereClause.startsWith('Supplier in')).length),3);
    await page.locator('[data-mfsp-filter="search"]').fill('INV-SHARED');
    assert.equal(await content.locator('tbody tr').count(),2);
    await page.locator('[data-mfsp-clear]').click();
    await page.locator('#supplier-related-tab-invoices').click();
    await page.waitForFunction(()=>document.querySelector('[data-mfsp-content] tbody tr'));
    assert.equal(await content.locator('tbody tr').count(),50);
    assert.match(await content.innerText(),/MFSP-1, MFSP-2/);
    await page.locator('[data-mfsp-more]').click();assert.equal(await content.locator('tbody tr').count(),100);
    await page.locator('[data-mfsp-filter="search"]').fill('EXTRA-120');
    assert.equal(await content.locator('tbody tr').count(),1);
    await page.locator('[data-mfsp-export]').click();
    assert.equal(await page.evaluate(()=>exported.at(-1).rows.length),1);
    await page.locator('[data-mfsp-clear]').click();
    await page.locator('[data-mfsp-export]').click();assert.equal(await page.evaluate(()=>exported.at(-1).rows.length),122);
    await page.locator('[data-mfsp-filter="mfsp"]').fill('MFSP-2');
    await page.locator('[data-mfsp-view]').selectOption('portions');
    assert.equal(await content.locator('tbody tr').count(),1);assert.match(await content.innerText(),/EUR 400\.00/);
    await page.locator('[data-mfsp-view]').selectOption('lines');
    assert.match(await content.innerText(),/Tour service/);assert.match(await content.innerText(),/EUR 333\.00/);
    await page.locator('[data-mfsp-invoice]').click();
    await page.waitForFunction(()=>opened.length>0);
    assert.deepEqual(await page.evaluate(()=>opened.at(-1)),['invoice','inv']);
    await page.locator('[data-mfsp-clear]').click();
    await page.locator('#supplier-related-tab-payments').click();
    await page.waitForFunction(()=>document.querySelector('[data-mfsp-payment]'));
    assert.match(await content.innerText(),/EUR 1,500\.00[\s\S]*EUR 500\.00/);
    await page.locator('[data-mfsp-letter]').click();assert.deepEqual(await page.evaluate(()=>opened.at(-1)),['letter','pay']);
    await page.locator('[data-mfsp-view]').selectOption('allocations');
    assert.match(await content.innerText(),/INV-SHARED/);assert.match(await content.innerText(),/MFSP-1/);
    await page.locator('[data-mfsp-filter="mfsp"]').fill('MFSP-2');assert.match(await content.innerText(),/No records match/);
    await page.locator('#supplier-related-tab-invoices').click();assert.equal(await page.locator('[data-mfsp-filter="mfsp"]').inputValue(),'MFSP-2');
    await page.locator('[data-mfsp-clear]').click();await page.locator('#supplier-related-tab-mfsp').click();
    await page.locator('[data-mfsp-group="b1|EUR"]').first().click();
    await page.locator('[data-mfsp-services]').click();await page.waitForFunction(()=>document.querySelector('.supplier-mfsp-drilldown')?.textContent.includes('Hotel service'));
    assert.match(await page.locator('.supplier-mfsp-drilldown').innerText(),/INV-SHARED[\s\S]*PAY-SHARED/);
    assert.equal(await page.locator('.supplier-mfsp-dialog').evaluate(node=>node.open),true);
    assert.equal(await content.locator('.supplier-mfsp-drilldown').count(),0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.supplier-mfsp-dialog').evaluate(node=>node.open),false);
    assert.equal(await page.locator('[data-mfsp-group="b1|EUR"]').evaluate(node=>document.activeElement===node),true);
    // Error and retry never expose partial financial totals.
    await page.evaluate(()=>{window.failNext='Supplier_Payments';});await page.locator('[data-mfsp-refresh]').click();
    await page.waitForFunction(()=>document.querySelector('[data-mfsp-retry]'));
    assert.match(await content.innerText(),/Network unavailable/);assert.equal(await content.locator('tbody tr').count(),0);
    await page.locator('[data-mfsp-retry]').click();await page.waitForFunction(()=>document.querySelector('[data-mfsp-group]'));
    // Reproduce the reported failure: one null invoice link must not block the supplier.
    await page.evaluate(async()=>{
      tables.Inv_Set_Allocations.push({id:'orphan',Vendor_Invoice:null,Vendor_Settlement:{id:'s2'},Allocated_Amount:99,Status:'Active'});
      await workspace.invalidate();
    });
    assert.match(await content.innerText(),/Some allocation links need review/);
    const healthy=content.locator('tbody tr').filter({has:page.locator('[data-mfsp-group="b1|EUR"]')});
    const affected=content.locator('tbody tr').filter({has:page.locator('[data-mfsp-group="b2|EUR"]')});
    assert.match(await healthy.innerText(),/EUR 600\.00[\s\S]*EUR 500\.00[\s\S]*EUR 100\.00/);
    assert.match(await affected.innerText(),/Unavailable[\s\S]*Review required/);
    await content.locator('.supplier-mfsp-issues summary').click();
    assert.match(await content.locator('.supplier-mfsp-issues').innerText(),/orphan[\s\S]*MFSP-2[\s\S]*Missing invoice link[\s\S]*99\.00/);
    await page.locator('#supplier-related-tab-invoices').click();await page.locator('[data-mfsp-view]').selectOption('documents');
    assert.equal(await content.locator('[data-mfsp-invoice="inv"]').count(),1);
    await page.locator('[data-mfsp-view]').selectOption('portions');
    await page.locator('[data-mfsp-filter="mfsp"]').fill('MFSP-2');
    assert.match(await content.innerText(),/Invoice unavailable/);
    assert.equal(await content.locator('[data-mfsp-invoice=""]').count(),0);
    await page.locator('[data-mfsp-clear]').click();
    await page.locator('#supplier-related-tab-payments').click();await page.locator('[data-mfsp-view]').selectOption('payments');
    assert.equal(await content.locator('[data-mfsp-payment="pay"]').count(),1);
    await page.evaluate(async()=>{
      tables.Inv_Set_Allocations=tables.Inv_Set_Allocations.filter(row=>row.id!=='orphan');
      window.omitInvoiceProjection=true;await workspace.invalidate();
    });
    assert.equal(await content.locator('.supplier-mfsp-issues').count(),0);
    await page.evaluate(()=>{window.omitInvoiceProjection=false;});
    await page.locator('#supplier-related-tab-mfsp').click();
    // Stale responses, including reopening the same supplier, are discarded.
    await page.evaluate(()=>{window.holdNext='Supplier_Invoices';workspace.invalidate();});
    await page.waitForFunction(()=>typeof window.releaseRead==='function');
    await page.evaluate(async()=>{state.supplierActivityRequests={};state.supplierId='vendor-new';state.supplier={id:'vendor-new'};await workspace.activate('mfsp');window.releaseRead();});
    await page.waitForFunction(()=>document.querySelector('[data-mfsp-content]')?.textContent.includes('No records match'));
    assert.doesNotMatch(await content.innerText(),/INV-SHARED|MFSP-1/);
    const paymentReads=await page.evaluate(()=>calls.filter(c=>c.module==='Supplier_Pay_Allocations'&&c.whereClause.startsWith('Supplier in')).length);
    await page.evaluate(async()=>{state.supplierActivityRequests={};state.supplierId='vendor';state.supplier={id:'vendor'};await workspace.activate('invoices');});
    assert.equal(await page.evaluate(()=>calls.filter(c=>c.module==='Supplier_Pay_Allocations'&&c.whereClause.startsWith('Supplier in')).length),paymentReads);
    await page.evaluate(()=>workspace.activate('mfsp'));
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:800});
      const metrics=await root.evaluate(node=>({width:node.clientWidth,scroll:node.scrollWidth}));
      assert.ok(metrics.scroll<=metrics.width+1,JSON.stringify({width,...metrics}));
    }
    assert.deepEqual(errors,[]);
    // Load the actual script order and exercise the real main/workspace wiring.
    const fullPage = await browser.newPage();
    const integrationErrors=[];fullPage.on('pageerror',e=>{integrationErrors.push(e.message);console.error(e.stack);});
    await fullPage.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}));
    await fullPage.goto('https://supplier-widget.test/');
    await fullPage.evaluate(()=>{window.ZOHO={CRM:{API:{},META:{},CONFIG:{}}};});
    await fullPage.evaluate(data=>{window.fullTables=data;},await page.evaluate(()=>tables));
    const source=fs.readFileSync('app/widget.html','utf8');
    const files=[...source.matchAll(/<script src="\.\/scripts\/([^"]+)"/g)].map(m=>m[1]);
    for(const file of files){
      if(file==='main.js'){
        await fullPage.evaluate(()=>{
          const ns=window.AccountingManagerApp, original=ns.createInitialState;
          ns.createInitialState=()=>window.appState=original();
          const vendor={id:'vendor',Vendor_Name:'Integration Supplier',TP_Reference:'TEST-SUPPLIER'};
          window.ZOHO={CRM:{API:{getRecord:async()=>({data:[vendor]})},META:{getFields:async()=>({fields:[]})},CONFIG:{getCurrentUser:async()=>({users:[]})}}};
          ns.createCrmClient=()=>new Proxy({
            getRecord:async(module,id)=>module==='Vendors'?vendor:fullTables[module]?.find(row=>row.id===id)||{id},
            getFields:async()=>{throw Error('Metadata unavailable in fixture');},
            coql:async query=>{
              const module=query.match(/ from (\w+)/i)?.[1];
              let rows=fullTables[module]||[];
              const clause=query.split(/ where /i)[1]?.split(/ order by /i)[0]||'';
              const inMatch=clause.match(/(\w+) in \(([^)]+)\)/);
              if(inMatch){const ids=[...inMatch[2].matchAll(/'([^']*)'/g)].map(m=>m[1]);rows=rows.filter(row=>ids.includes(String(typeof row[inMatch[1]]==='object'?row[inMatch[1]]?.id:row[inMatch[1]]||'')));}
              for(const match of clause.matchAll(/(\w+) = '([^']*)'/g)){rows=rows.filter(row=>String(typeof row[match[1]]==='object'?row[match[1]]?.id:row[match[1]]||'')===match[2]);}
              rows=rows.slice().sort((a,b)=>a.id.localeCompare(b.id));
              const limit=query.match(/limit (\d+),\s*(\d+)/i);return limit?rows.slice(Number(limit[1]),Number(limit[1])+Number(limit[2])):rows;
            },getAllRecords:async module=>module==='Vendors'?[vendor]:[]
          },{get:(target,key)=>target[key]|| (async()=>[])});
        });
      }
      await fullPage.addScriptTag({path:'app/scripts/'+file});
    }
    await fullPage.locator('[data-tab-button="suppliers"]').click();
    await fullPage.evaluate(()=>{appState.supplierIndex['TEST-SUPPLIER']={id:'vendor',Vendor_Name:'Integration Supplier',TP_Reference:'TEST-SUPPLIER'};});
    await fullPage.locator('#supplier-search').fill('TEST-SUPPLIER');
    await fullPage.locator('#load-supplier').click();
    await fullPage.getByRole('button',{name:'Load invoices',exact:true}).waitFor();
    assert.equal(await fullPage.locator('#supplier-related-tab-invoices').getAttribute('aria-selected'),'true');
    assert.equal(await fullPage.locator('[data-mfsp-content] tbody tr').count(),0);
    await fullPage.locator('#supplier-related-tab-mfsp').click();
    await fullPage.waitForFunction(()=>document.querySelector('#supplier-mfsp-workspace [data-mfsp-content] [data-mfsp-group]'));
    assert.equal(await fullPage.locator('#supplier-related-tab-mfsp').getAttribute('aria-selected'),'true');
    assert.equal(await fullPage.locator('#supplier-related-tab-mfsp').innerText(),'Allocations');
    assert.match(await fullPage.locator('[data-mfsp-content] th.supplier-mfsp-column-invoice').innerText(),/Invoice allocations/);
    assert.match(await fullPage.locator('[data-mfsp-content] th.supplier-mfsp-column-payment').innerText(),/Paid allocations/);
    await fullPage.locator('#supplier-related-tab-invoices').click();
    assert.equal(await fullPage.locator('[data-mfsp-view]').inputValue(),'documents');
    await fullPage.setViewportSize({width:1280,height:720});
    await fullPage.locator('[data-mfsp-content]').evaluate(node=>{node.scrollTop=0;});
    await fullPage.locator('[data-mfsp-content] > .table-wrap tbody td').first().hover();
    await fullPage.mouse.wheel(0,350);
    await fullPage.waitForFunction(()=>document.querySelector('[data-mfsp-content]').scrollTop>0);
    await fullPage.locator('[data-mfsp-content]').evaluate(node=>{node.scrollTop=0;});
    await fullPage.locator('[data-mfsp-invoice="inv"]').click();
    await fullPage.waitForFunction(()=>document.querySelector('#supplier-activity-detail-content')?.textContent.includes('Tour service'));
    assert.match(await fullPage.locator('#supplier-activity-detail-content').innerText(),/MFSP-1[\s\S]*MFSP-2/);
    await fullPage.locator('#supplier-activity-detail-close').click();
    await fullPage.locator('#supplier-related-tab-payments').click();
    assert.equal(await fullPage.locator('[data-mfsp-view]').inputValue(),'payments');
    await fullPage.locator('[data-mfsp-payment="pay"]').click();
    await fullPage.waitForFunction(()=>document.querySelector('#supplier-activity-detail-content')?.textContent.includes('MFSP-1'));
    assert.match(await fullPage.locator('#supplier-activity-detail-content').innerText(),/INV-SHARED/);
    await fullPage.locator('#supplier-activity-detail-close').click();
    await fullPage.evaluate(()=>fullTables.Inv_Set_Allocations.push({id:'layout-orphan',Vendor_Invoice:null,Vendor_Settlement:{id:'s2'},Allocated_Amount:99,Status:'Active'}));
    await fullPage.locator('#supplier-related-tab-mfsp').click();
    await fullPage.locator('[data-mfsp-refresh]').click();
    await fullPage.waitForFunction(()=>document.querySelector('.supplier-mfsp-issues'));
    for (const [width,height] of [[1616,818],[1280,720],[1024,768],[390,800]]) {
      await fullPage.setViewportSize({width,height});
      await fullPage.locator('.supplier-mfsp-issues details').evaluate(node=>{node.open=true;});
      const bounds=await fullPage.evaluate(()=>{
        const panel=document.getElementById('supplier-activity-panel'),workspace=document.getElementById('supplier-mfsp-workspace'),content=workspace.querySelector('[data-mfsp-content]');
        const p=panel.getBoundingClientRect(),w=workspace.getBoundingClientRect(),c=content.getBoundingClientRect();
        return {panelBottom:p.bottom,workspaceBottom:w.bottom,contentBottom:c.bottom,contentHeight:content.clientHeight,overflow:panel.scrollWidth-panel.clientWidth};
      });
      assert.ok(bounds.workspaceBottom<=bounds.panelBottom+1,JSON.stringify({width,...bounds}));
      assert.ok(bounds.contentBottom<=bounds.panelBottom+1,JSON.stringify({width,...bounds}));
      assert.ok(bounds.contentHeight>80,JSON.stringify({width,...bounds}));
      assert.ok(bounds.overflow<=1,JSON.stringify({width,...bounds}));
    }
    await fullPage.evaluate(()=>{
      for(const rows of Object.values(fullTables))for(const row of rows){if(row.Booking?.id==='b1')row.Booking.id='616617000123456789';}
      fullTables.Deals.find(row=>row.id==='b1').id='616617000123456789';
    });
    await fullPage.locator('[data-mfsp-refresh]').click();
    const bookingLink=fullPage.locator('[data-mfsp-content] > .table-wrap a.supplier-mfsp-booking-link').filter({hasText:'MFSP-1'});
    await bookingLink.waitFor();
    assert.equal(await bookingLink.getAttribute('target'),'_blank');
    assert.match(await bookingLink.getAttribute('rel'),/noopener/);
    const destination=new URL(await bookingLink.getAttribute('href'));
    assert.equal(destination.pathname,'/crm/org20093299576/tab/WebTab3');
    assert.deepEqual(JSON.parse(destination.searchParams.get('widgetparams')),{bookingId:'616617000123456789',view:'booking'});
    const palette=await fullPage.evaluate(()=>['cost','invoice','payment','balance'].map(tone=>getComputedStyle(document.querySelector('[data-mfsp-content] > .table-wrap th.supplier-mfsp-column-'+tone)).backgroundColor));
    assert.equal(new Set(palette).size,4);
    await fullPage.locator('[data-mfsp-group="616617000123456789|EUR"]').click();
    assert.equal(await fullPage.locator('.supplier-mfsp-drilldown').count(),1);
    await fullPage.setViewportSize({width:390,height:600});
    await fullPage.locator('.supplier-mfsp-dialog-body').evaluate(node=>{node.scrollTop=0;});
    await fullPage.locator('.supplier-mfsp-dialog .table-wrap tbody td').first().hover();
    await fullPage.mouse.wheel(0,250);
    await fullPage.waitForFunction(()=>document.querySelector('.supplier-mfsp-dialog-body').scrollTop>0);
    for (const [width,height] of [[1616,818],[1280,720],[390,800]]) {
      await fullPage.setViewportSize({width,height});
      const bounds=await fullPage.locator('.supplier-mfsp-dialog').evaluate(node=>{
        const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:node.scrollWidth-node.clientWidth};
      });
      assert.ok(bounds.left>=0&&bounds.right<=width&&bounds.top>=0&&bounds.bottom<=height,JSON.stringify(bounds));
      assert.ok(bounds.overflow<=1,JSON.stringify(bounds));
    }
    await fullPage.locator('[data-mfsp-close]').click();
    await fullPage.setViewportSize({width:1616,height:1000});
    await fullPage.waitForFunction(()=>{
      const rect=document.getElementById('supplier-activity-panel').getBoundingClientRect();return Math.abs(rect.bottom-(window.innerHeight-20))<3;
    });
    await fullPage.locator('[data-mfsp-group="616617000123456789|EUR"]').click();
    await fullPage.mouse.click(2,2);
    assert.equal(await fullPage.locator('.supplier-mfsp-dialog').evaluate(node=>node.open),false);
    await fullPage.locator('[data-mfsp-group="616617000123456789|EUR"]').click();
    await fullPage.locator('.supplier-mfsp-dialog [data-mfsp-invoice="inv"]').first().click();
    await fullPage.waitForFunction(()=>document.querySelector('#supplier-activity-detail-content')?.textContent.includes('Tour service'));
    assert.equal(await fullPage.locator('.supplier-mfsp-dialog').evaluate(node=>node.open),false);
    assert.equal(await fullPage.locator('#supplier-activity-detail-popup').isVisible(),true);
    assert.deepEqual(integrationErrors,[]);
    console.log('Passed: MFSP amounts, all-history search/export, 50-row pagination, document/line/split views, payment allocations, drilldown, errors/retry, stale responses, desktop/mobile DOM layout.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exit(1);});
