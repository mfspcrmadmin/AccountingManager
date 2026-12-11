const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
test('accounting CRM sync uses a single direct request and preserves the renderer response contract', async () => {
  const window = {};
  for (const file of ['workflow-operation-api', 'crm']) vm.runInNewContext(fs.readFileSync('app/scripts/' + file + '.js', 'utf8'), { window });
  const calls = [];
  const zoho = { CRM: { FUNCTIONS: { execute: async (name, request) => {
    calls.push({ name, args: JSON.parse(request.arguments) });
    return { code: 'SUCCESS', details: { output: JSON.stringify({error:false,success:true,completed:true,booking_id:'123',message:'Complete'}) } };
  } } } };
  const crm = window.AccountingManagerApp.createCrmClient(zoho, {});
  const response = await crm.executeFunction('syncprojectfromezus', {bookingId:'123', args:'{}'});
  assert.equal(JSON.parse(calls[0].args.args).execution_mode, undefined);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(response.details.output).error, false);
});
