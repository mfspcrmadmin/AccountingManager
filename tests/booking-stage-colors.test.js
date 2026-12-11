const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('Stage colors use current CRM display labels, validate hex and fetch metadata once',async()=>{
 const window={};vm.runInNewContext(fs.readFileSync('app/scripts/bookings.js','utf8'),{window});
 const ns=window.AccountingManagerApp;ns.createProgressiveQuery=()=>({reset:async()=>{}});
 let calls=0;const mod=ns.createBookingsModule({MODULES:{bookings:'Deals'},state:{views:{bookings:{filters:{stageValues:[]}}}},elements:{},BOOKING_STAGE_FILTER_OPTIONS:['Dead','Pending Review'],cloneFilterState:v=>v,getNormalizedBookingStageValues:v=>v,renderAll(){},debugError(){},
 getModuleFields:async()=>{calls++;return [{api_name:'Stage',enable_colour_code:true,pick_list_values:[{actual_value:'Dead',display_value:'DE - Dead',colour_code:'#eb4d4d'},{actual_value:'Dead1',display_value:'Dead',colour_code:'#F00707'},{actual_value:'Pending Review',display_value:'Pending Review',colour_code:'#f6c1ff'},{actual_value:'Bad',display_value:'Bad',colour_code:'red;display:none'}]}];}});
 await mod.loadBrowserData();await mod.loadBrowserData();
 const view=mod.buildView();assert.equal(calls,1);assert.equal(view.stageAppearance('Dead').color,'#F00707');assert.equal(view.stageAppearance('Dead1').color,'#F00707');assert.equal(view.stageAppearance('Pending Review').color,'#f6c1ff');assert.equal(view.stageAppearance('Bad').color,'');assert.equal(view.stageAppearance('Unknown').color,'');
});
