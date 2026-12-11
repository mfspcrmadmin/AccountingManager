import json
from pathlib import Path
root=Path('output/pdf-replacement-20261113')
rows=json.loads((root/'prepared.json').read_text(encoding='utf-8'))
for row in rows:
    q=lambda v:json.dumps(v,ensure_ascii=False)
    header='void schedule.replaceinvoicepdflayout20261113()\n{\n'
    code=header+f'''invoiceId = {q(row['id'])};
oldFileId = {q(row['Invoice_PDF_File_ID'])};
oldAttachmentId = {q(row['Invoice_PDF_Attachment_ID'])};
oldHash = {q(row['Invoice_PDF_Hash'])};
newSnapshot = {q(row['newSnapshot'])};
newHash = {q(row['newHash'])};
newFileId = "";
newAttachmentId = "";
stage = "validate";
try
{{
    invoice = zoho.crm.getRecordById("Invoices",invoiceId.toLong());
    if(invoice.get("Subject") != {q(row['Subject'])} || invoice.get("Invoice_PDF_Hash") != oldHash || invoice.get("Invoice_PDF_File_ID") != oldFileId || invoice.get("Invoice_PDF_Attachment_ID") != oldAttachmentId || invoice.get("Invoice_PDF_State") != "Ready") {{ throw "Original PDF state changed. No replacement attempted."; }}
    model = newSnapshot.toMap();
    if(zoho.encryption.sha256(newSnapshot) != newHash || invoice.get("Grand_Total").toDecimal() != model.get("total").toDecimal() || invoice.get("Currency") != model.get("currency") || invoice.get("Invoice_Date") != model.get("date") || invoice.get("Account_Name").get("id") != model.get("client").get("id")) {{ throw "Invoice data differs from the replacement model."; }}
    backup = {{"invoice":invoiceId,"old_file_id":oldFileId,"old_attachment_id":oldAttachmentId,"old_hash":oldHash,"old_snapshot":invoice.get("Invoice_PDF_Snapshot"),"new_hash":newHash}};
    note = zoho.crm.createRecord("Notes",{{"Parent_Id":invoiceId,"$se_module":"Invoices","Note_Title":"Invoice PDF layout replacement backup 20261113","Note_Content":backup.toString()}},{{"trigger":List()}});
    if(note.get("id") == null) {{ throw "Could not confirm the PDF backup audit."; }}
    encoded = "";
'''
    for start in range(0,len(row['pdfBase64']),8000):
        code+='    encoded = encoded + '+q(row['pdfBase64'][start:start+8000])+';\n'
    code+='''    filename = invoice.get("Subject") + ".pdf";
    pdf = zoho.encryption.base64DecodeToFile(encoded,filename);
    pdf.setParamName("file");
    stage = "upload";
    upload = invokeurl
    [
        url :"https://www.zohoapis.eu/crm/v8/files"
        type :POST
        files:pdf
        connection:"crm_oauth_connection"
    ];
    if(upload.get("data") == null || upload.get("data").get(0).get("code") != "SUCCESS") { throw "Replacement file storage was not confirmed. Do not retry blindly."; }
    newFileId = upload.get("data").get(0).get("details").get("id").toString();
    stage = "attach";
    attached = zoho.crm.attachFile("Invoices",invoiceId.toLong(),pdf);
    if(attached.get("code") != "SUCCESS" || ifnull(attached.get("details"),Map()).get("id") == null) { throw "Replacement attachment was not confirmed. Inspect Attachments before retrying."; }
    newAttachmentId = attached.get("details").get("id").toString();
    verified = false;
    related = zoho.crm.getRelatedRecords("Attachments","Invoices",invoiceId.toLong(),1,200);
    for each attachment in related
    {
        if(attachment.get("id").toString() == newAttachmentId && attachment.get("File_Name") == filename) { verified = true; }
    }
    if(!verified) { throw "Replacement attachment could not be read back. Original PDF retained."; }
    stage = "commit";
    invoice = zoho.crm.getRecordById("Invoices",invoiceId.toLong());
    if(invoice.get("Invoice_PDF_Hash") != oldHash || invoice.get("Invoice_PDF_File_ID") != oldFileId || invoice.get("Invoice_PDF_Attachment_ID") != oldAttachmentId || invoice.get("Grand_Total").toDecimal() != model.get("total").toDecimal() || invoice.get("Currency") != model.get("currency") || invoice.get("Invoice_Date") != model.get("date") || invoice.get("Account_Name").get("id") != model.get("client").get("id")) { throw "Invoice changed during replacement. Original attachment retained."; }
    changes = List();
    changes.add({"Invoice_PDF_Snapshot":newSnapshot,"Invoice_PDF_Hash":newHash,"Invoice_PDF_File_ID":newFileId,"Invoice_PDF_Attachment_ID":newAttachmentId,"Invoice_PDF_State":"Ready"});
    body = {"data":changes,"trigger":List()};
    committed = invokeurl
    [
        url :"https://www.zohoapis.eu/crm/v8/Invoices/" + invoiceId
        type :PUT
        parameters:body.toString()
        headers:{"Content-Type":"application/json","If-Unmodified-Since":invoice.get("Modified_Time")}
        detailed:true
        connection:"crm_oauth_connection"
    ];
    committedBody = committed.get("responseText").toString().toMap();
    if(committed.get("responseCode") != 200 || committedBody.get("data") == null || committedBody.get("data").get(0).get("code") != "SUCCESS") { throw "PDF pointer update not confirmed. Original attachment retained."; }
    verifiedInvoice = zoho.crm.getRecordById("Invoices",invoiceId.toLong());
    if(verifiedInvoice.get("Invoice_PDF_File_ID") != newFileId || verifiedInvoice.get("Invoice_PDF_Attachment_ID") != newAttachmentId || verifiedInvoice.get("Invoice_PDF_Hash") != newHash) { throw "Replacement invoice pointers could not be verified. Original attachment retained."; }
    stage = "retire original attachment";
    removed = invokeurl
    [
        url :"https://www.zohoapis.eu/crm/v8/Invoices/" + invoiceId + "/Attachments/" + oldAttachmentId
        type :DELETE
        detailed:true
        connection:"crm_oauth_connection"
    ];
    removedBody = removed.get("responseText").toString().toMap();
    if(removed.get("responseCode") != 200 || removedBody.get("data") == null || removedBody.get("data").get(0).get("code") != "SUCCESS") { throw "New PDF is active but the previous attachment needs cleanup."; }
    stage = "done";
    outcome = {"success":true,"new_file_id":newFileId,"new_attachment_id":newAttachmentId,"old_file_retained_for_recovery":oldFileId,"new_hash":newHash};
    info outcome;
    zoho.crm.createRecord("Notes",{"Parent_Id":invoiceId,"$se_module":"Invoices","Note_Title":"Invoice PDF layout replacement completed 20261113","Note_Content":outcome.toString()},{"trigger":List()});
}
catch(e)
{
    failure = {"success":false,"stage":stage,"message":e.toString(),"new_file_id":newFileId,"new_attachment_id":newAttachmentId,"old_file_id":oldFileId,"old_attachment_id":oldAttachmentId};
    info failure;
    zoho.crm.createRecord("Notes",{"Parent_Id":invoiceId,"$se_module":"Invoices","Note_Title":"Invoice PDF layout replacement needs review 20261113","Note_Content":failure.toString()},{"trigger":List()});
}
}
'''
    (root/(row['Subject']+'.replacement.dg')).write_text(code,encoding='utf-8')
    print(row['Subject'],len(code))
