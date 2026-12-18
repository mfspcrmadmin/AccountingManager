(function (global) {
var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};

  // Read the original documents without copying files between CRM records.
  ns.loadInvoicePrepaymentDocuments = async function (crm, invoiceId) {
    async function rows(module, field, value) {
      var all = [], seen = new Set();
      for (var page = 1; page <= 25; page++) {
        var batch = await crm.searchRecordPage(module, '(' + field + ':equals:' + value + ')', page, 200);
        if (!Array.isArray(batch)) { throw new Error('Incomplete prepayment documents.'); }
        for (var row of batch) {
          if (!row.id || seen.has(String(row.id))) { throw new Error('Incomplete prepayment documents.'); }
          seen.add(String(row.id)); all.push(row);
        }
        if (batch.length < 200) { return all; }
      }
      throw new Error('Prepayment document read limit reached.');
    }
    var links = await rows('Prepayment_Invoice_Allocations', 'Vendor_Invoice', invoiceId);
    var payments = await rows('Prepayments', 'Vendor_Invoice', invoiceId);
    var byId = new Map(payments.map(function (p) { return [String(p.id), p]; }));
    for (var link of links) {
      if (['Void', 'Cancelled'].includes(link.Status)) { continue; }
      var paymentId = link.Prepayment && link.Prepayment.id;
      if (!paymentId) { throw new Error('A linked prepayment is unavailable.'); }
      if (!byId.has(String(paymentId))) {
        var payment = await crm.getRecord('Prepayments', paymentId);
        if (!payment || String(payment.id) !== String(paymentId)) { throw new Error('A linked prepayment is unavailable.'); }
        byId.set(String(paymentId), payment);
      }
    }
    var requestIds = new Set(), files = [], seenFiles = new Set();
    for (var p of byId.values()) {
      var requestId = p.Prepayment_Request && p.Prepayment_Request.id;
      if (!requestId || requestIds.has(String(requestId))) { continue; }
      requestIds.add(String(requestId));
      var request = await crm.getRecord('Prepayment_Requests', requestId);
      if (!request || String(request.id) !== String(requestId)) { throw new Error('The prepayment request documents are unavailable.'); }
      for (var field of ['Proforma_Attached', 'Invoice_Attached']) {
        var value = request[field];
        for (var file of (Array.isArray(value) ? value : value ? [value] : [])) {
          var key = typeof file === 'string' ? file : file.File_Id__s || file.$file_id || file.file_id || file.id;
          if (key && seenFiles.has(String(key))) { continue; }
          if (key) { seenFiles.add(String(key)); }
          files.push(file);
        }
      }
    }
    return files;
  };

  ns.createInvoicesModule = function (deps) {
    var MODULES = deps.MODULES;
    var FIELD_CANDIDATES = deps.FIELD_CANDIDATES;
    var helpers = deps.helpers;
    var state = deps.state;
    var crm = deps.crm;
    var renderer = deps.renderer;
    var renderAll = deps.renderAll;
    var debugError = deps.debugError;
    var cloneFilterState = deps.cloneFilterState;
    var hasAnyLoadFilterValue = deps.hasAnyLoadFilterValue;
    var getNormalizedStatusFilterValues = deps.getNormalizedStatusFilterValues;
    var getInvoiceSupplierCodeSortValue = deps.getInvoiceSupplierCodeSortValue;
    var getMfspFromInvoice = deps.getMfspFromInvoice;
    var compareValues = deps.compareValues;
    var getInvoiceSupplierSortValue = deps.getInvoiceSupplierSortValue;
    var getInvoiceBookingDisplay = deps.getInvoiceBookingDisplay;
    var getInvoiceType = deps.getInvoiceType;
    var getInvoicePaidAmount = deps.getInvoicePaidAmount;
    var buildSelectedInvoiceDeleteImpact = deps.buildSelectedInvoiceDeleteImpact;
    var buildLocalPageSummary = deps.buildLocalPageSummary;
    var buildCombinedStatusOptions = deps.buildCombinedStatusOptions;
    var INVOICE_STATUS_FILTER_OPTIONS = deps.INVOICE_STATUS_FILTER_OPTIONS;
    var getSupplierNameFromInvoice = deps.getSupplierNameFromInvoice;
    var getInvoiceSupplierDisplay = deps.getInvoiceSupplierDisplay;
    var closeSelectedInvoiceDeletePanel = deps.closeSelectedInvoiceDeletePanel;
    var resolveCoqlFields = deps.resolveCoqlFields;
    var PAY_ALLOCATION_FIELDS = deps.PAY_ALLOCATION_FIELDS;
    var sortRecordsByDateDesc = deps.sortRecordsByDateDesc;
    var INVOICE_LINE_RELATED_FIELDS = deps.INVOICE_LINE_RELATED_FIELDS;
    var INVOICE_LINE_FIELDS = deps.INVOICE_LINE_FIELDS;
    var loadRecordsByCoql = deps.loadRecordsByCoql;
    var buildCoqlOrEqualsClause = deps.buildCoqlOrEqualsClause;
    var buildZohoRecordViewUrl = deps.buildZohoRecordViewUrl;
    var getFriendlyLoadErrorMessage = deps.getFriendlyLoadErrorMessage;
    var ensureInvoicesLoaded = deps.ensureInvoicesLoaded;
    var paymentSelectionIsOpen = deps.paymentSelectionIsOpen;
    var onSelectInvoiceDuringPaymentCreation = deps.onSelectInvoiceDuringPaymentCreation;
    var onInvoicesLoaded = deps.onInvoicesLoaded;
    var invoiceFileLoadQueue = [];
    var invoiceFileLoadQueueIsRunning = false;

    var relatedQueries = {};
    function relatedTable(kind, invoiceId) {
      if (!invoiceId) { return null; }
      var key = kind + ":" + invoiceId;
      if (!relatedQueries[key]) {
        var view = { records: [] };
        var query = ns.createProgressiveQuery({ view: view, render: renderAll,
          resetScroll: function () { var wrap = global.document && global.document.getElementById(kind === "lines" ? "selected-invoice-lines-table-wrap" : "selected-invoice-allocations-table-wrap"); if (wrap) { wrap.scrollTop = 0; } },
          getRecords: function () { return view.records; }, setRecords: function (rows) { view.records = rows; },
          fetch: async function (search) {
            var lines = kind === "lines";
            var result = await deps.fetchRelatedPage(lines ? MODULES.invoiceLines : MODULES.payAllocations,
              lines ? INVOICE_LINE_RELATED_FIELDS : PAY_ALLOCATION_FIELDS,
              { page: search.page, perPage: 50, whereClause: (lines ? INVOICE_LINE_FIELDS.invoiceLookup : "Supplier_Invoice") + " = '" + String(invoiceId).replace(/'/g, "\\'") + "'",
                orderByClause: (lines ? INVOICE_LINE_FIELDS.serviceDate : "Allocation_Date") + " desc, id asc" });
            if (lines) { result.records = await enrichInvoiceLinesWithBookingServiceNames(result.records); }
            return result;
          }
        });
        view.onLoadMore = query.more;
        relatedQueries[key] = { view: view, query: query };
      }
      return relatedQueries[key];
    }
    function loadRelatedTables(invoiceId, reset) {
      return Promise.all(["lines", "allocations"].map(function (kind) {
        var table = relatedTable(kind, invoiceId);
        if (!table) { return; }
        if (reset || !table.view.hasLoaded && !table.view.loadingInitial) { return table.query.reset({}); }
      }));
    }
    function cancelRelatedTables() { Object.keys(relatedQueries).forEach(function (key) { relatedQueries[key].query.cancel(); }); relatedQueries = {}; }

    function getCreatedByValue(record) {
      if (!record) {
        return null;
      }

      return record.Created_By || record.CreatedBy || record["Created By"] || null;
    }

    function ensureInvoiceCreatedByLoaded(invoiceId) {
      var invoice = (state.records.invoices || []).find(function (record) {
        return record.id === invoiceId;
      });

      // COQL can omit this system field for Supplier Invoices, while the
      // record endpoint returns it. Fetch it only when the list response did
      // not include a creator.
      if (!invoice || helpers.getLookupName(getCreatedByValue(invoice)) && invoice.Created_Time) {
        return;
      }

      crm.getRecord(MODULES.invoices, invoiceId).then(function (detail) {
        var createdBy = getCreatedByValue(detail);

        if (createdBy) {
          invoice.Created_By = createdBy;
        }
        if (detail && detail.Created_Time) {
          invoice.Created_Time = detail.Created_Time;
        }
        renderAll();
      }).catch(function (error) {
        debugError("ensureInvoiceCreatedByLoaded failed", error, {
          invoiceId: invoiceId
        });
      });
    }

    function ensureInvoiceFileLoaded(invoiceId) {
      var invoice = (state.records.invoices || []).find(function (record) {
        return record.id === invoiceId;
      });

      if (!invoice || invoice._invoiceFilesResolved || invoice._invoiceFileLoading) {
        return Promise.resolve();
      }

      invoice._invoiceFileLoading = true;
      renderAll();
      return Promise.resolve().then(async function () {
        var detail = Object.prototype.hasOwnProperty.call(invoice, 'Invoice_File') ? invoice : await crm.getRecord(MODULES.invoices, invoiceId);
        if (!detail || String(detail.id) !== String(invoiceId)) { throw new Error('Invoice unavailable.'); }
        invoice.Invoice_File = detail && Object.prototype.hasOwnProperty.call(detail, "Invoice_File")
          ? detail.Invoice_File
          : null;
        invoice._prepaymentFiles = invoice.Invoice_File && (!Array.isArray(invoice.Invoice_File) || invoice.Invoice_File.length)
          ? [] : await ns.loadInvoicePrepaymentDocuments(crm, invoiceId);
        invoice._invoiceFileError = '';
      }).catch(function (error) {
        invoice._invoiceFileError = 'Could not load attachments. Refresh to retry.';
        debugError('Invoice documents failed', error, { invoiceId: invoiceId });
      }).finally(function () {
        invoice._invoiceFilesResolved = true;
        invoice._invoiceFileLoading = false;
        renderAll();
      });
    }

    function queueInvoiceFileLoad(invoiceId) {
      var invoice = (state.records.invoices || []).find(function (record) {
        return record.id === invoiceId;
      });

      if (!invoice || invoice._invoiceFilesResolved || invoice._invoiceFileLoading || invoice._invoiceFileQueued) {
        return;
      }

      invoice._invoiceFileQueued = true;
      invoiceFileLoadQueue.push(invoiceId);

      if (invoiceFileLoadQueueIsRunning) {
        return;
      }

      invoiceFileLoadQueueIsRunning = true;
      (async function () {
        var nextInvoiceId;
        var nextInvoice;

        while (invoiceFileLoadQueue.length) {
          nextInvoiceId = invoiceFileLoadQueue.shift();
          nextInvoice = (state.records.invoices || []).find(function (record) {
            return record.id === nextInvoiceId;
          });

          if (nextInvoice) {
            nextInvoice._invoiceFileQueued = false;
          }

          await ensureInvoiceFileLoaded(nextInvoiceId);
        }
      }()).finally(function () {
        invoiceFileLoadQueueIsRunning = false;
      });
    }

    async function loadPayAllocationsForInvoice(invoiceId) {
      return loadRecordsByCoql(MODULES.payAllocations, PAY_ALLOCATION_FIELDS, {
        whereClause: "Supplier_Invoice = '" + String(invoiceId).replace(/'/g, "\\'") + "'",
        orderByClause: "Allocation_Date desc, id asc", requireComplete: true
      });
    }

    async function ensureInvoiceAllocationsLoaded(invoiceId, forceReload) {
      if (!invoiceId) {
        return [];
      }

      if (!forceReload && Object.prototype.hasOwnProperty.call(state.invoiceAllocationsByInvoiceId, invoiceId)) {
        if (state.invoiceAllocationLoadingId === invoiceId) {
          state.invoiceAllocationLoadingId = "";
          renderAll();
        }
        return state.invoiceAllocationsByInvoiceId[invoiceId];
      }

      state.invoiceAllocationLoadingId = invoiceId;
      renderAll();

      try {
        state.invoiceAllocationsByInvoiceId[invoiceId] = await loadPayAllocationsForInvoice(invoiceId);
        return state.invoiceAllocationsByInvoiceId[invoiceId];
      } catch (error) {
        debugError("ensureInvoiceAllocationsLoaded failed", error, {
          invoiceId: invoiceId
        });
        state.invoiceAllocationsByInvoiceId[invoiceId] = [];
        return [];
      } finally {
        if (state.invoiceAllocationLoadingId === invoiceId) {
          state.invoiceAllocationLoadingId = "";
        }
        renderAll();
      }
    }

    async function loadBookingServiceRecordsByIds(ids) {
      var normalizedIds = helpers.uniqueNonEmpty(ids || []);

      if (!normalizedIds.length) {
        return [];
      }

      return loadRecordsByCoql(MODULES.bookingServices, ["id", "Name", "Product_Description"], {
        whereClause: buildCoqlOrEqualsClause("id", normalizedIds)
      });
    }

    async function enrichInvoiceLinesWithBookingServiceNames(lines) {
      var normalizedLines = Array.isArray(lines) ? lines.slice() : [];
      var serviceIds = helpers.uniqueNonEmpty(normalizedLines.map(function (line) {
        var lookup = line && line[INVOICE_LINE_FIELDS.serviceLookup];
        return helpers.getLookupId(lookup);
      }));
      var serviceNameById = {};
      var serviceDescriptionById = {};
      var serviceRecords;

      if (!serviceIds.length) {
        return normalizedLines;
      }

      try {
        serviceRecords = await loadBookingServiceRecordsByIds(serviceIds);
        serviceRecords.forEach(function (service) {
          var serviceId = String(service && service.id || "");
          var serviceName = String(service && (service.Name || service.name) || "").trim();

          if (serviceId && serviceName) {
            serviceNameById[serviceId] = serviceName;
          }
          if (serviceId && Object.prototype.hasOwnProperty.call(service, "Product_Description")) {
            serviceDescriptionById[serviceId] = String(service.Product_Description || "");
          }
        });
      } catch (error) {
        debugError("enrichInvoiceLinesWithBookingServiceNames failed", error, {
          serviceIds: serviceIds
        });
      }

      await Promise.all(serviceIds.filter(function (id) {
        return !Object.prototype.hasOwnProperty.call(serviceDescriptionById, id);
      }).map(async function (id) {
        try {
          var service = await crm.getRecord(MODULES.bookingServices, id);
          serviceNameById[id] = helpers.getLookupName(service);
          serviceDescriptionById[id] = String(service && service.Product_Description || "");
        } catch (error) {
          debugError("Invoice line service lookup failed", error, { serviceId: id });
        }
      }));

      return normalizedLines.map(function (line) {
        var updatedLine = Object.assign({}, line);
        var lookupValue = line && line[INVOICE_LINE_FIELDS.serviceLookup];
        var serviceId = helpers.getLookupId(lookupValue);
        var lookupName = lookupValue && typeof lookupValue === "object"
          ? String(lookupValue.name || lookupValue.Name || "").trim()
          : "";
        var resolvedName = lookupName || serviceNameById[serviceId] || "";

        updatedLine._serviceProductDescription = serviceDescriptionById[serviceId] || "";

        if (!serviceId || !resolvedName) {
          return updatedLine;
        }

        updatedLine[INVOICE_LINE_FIELDS.serviceLookup] = typeof lookupValue === "object" && lookupValue
          ? Object.assign({}, lookupValue, {
            name: lookupValue.name || resolvedName,
            Name: lookupValue.Name || resolvedName
          })
          : {
            id: serviceId,
            name: resolvedName,
            Name: resolvedName
          };

        return updatedLine;
      });
    }

    async function loadInvoiceLinesForInvoice(invoiceId) {
      return enrichInvoiceLinesWithBookingServiceNames(await loadRecordsByCoql(MODULES.invoiceLines, INVOICE_LINE_RELATED_FIELDS, {
        whereClause: INVOICE_LINE_FIELDS.invoiceLookup + " = '" + String(invoiceId).replace(/'/g, "\\'") + "'",
        orderByClause: INVOICE_LINE_FIELDS.serviceDate + " desc, id asc", requireComplete: true
      }));
    }

    async function ensureInvoiceLinesLoaded(invoiceId, forceReload) {
      if (!invoiceId) {
        return [];
      }

      if (!forceReload && Object.prototype.hasOwnProperty.call(state.invoiceLinesByInvoiceId, invoiceId)) {
        if (state.invoiceLineLoadingId === invoiceId) {
          state.invoiceLineLoadingId = "";
          renderAll();
        }
        return state.invoiceLinesByInvoiceId[invoiceId];
      }

      state.invoiceLineLoadingId = invoiceId;
      renderAll();

      try {
        state.invoiceLinesByInvoiceId[invoiceId] = await loadInvoiceLinesForInvoice(invoiceId);
        return state.invoiceLinesByInvoiceId[invoiceId];
      } catch (error) {
        debugError("ensureInvoiceLinesLoaded failed", error, {
          invoiceId: invoiceId
        });
        state.invoiceLinesByInvoiceId[invoiceId] = [];
        return [];
      } finally {
        if (state.invoiceLineLoadingId === invoiceId) {
          state.invoiceLineLoadingId = "";
        }
        renderAll();
      }
    }

    function getInvoiceAttachmentCategory(attachment) {
      var explicitCategory = String(
        attachment && (
          attachment.Category ||
          attachment.category
        ) || ""
      ).trim();
      var fileName = getInvoiceAttachmentFileName(attachment).toLowerCase();

      if (explicitCategory) {
        return explicitCategory;
      }

      if (fileName.indexOf("proforma") !== -1) {
        return "Proforma";
      }

      if (fileName.indexOf("invoice") !== -1 || fileName.indexOf("final") !== -1) {
        return "Final";
      }

      return "Attachment";
    }

    function normalizeInvoiceAttachmentUrl(rawUrl) {
      var trimmedUrl = String(rawUrl || "").trim();
      var nestedIndex;
      var nestedUrl;

      if (!trimmedUrl) {
        return "";
      }

      if (/^chrome-extension:\/\//i.test(trimmedUrl)) {
        nestedIndex = trimmedUrl.search(/https?:\/\//i);

        if (nestedIndex !== -1) {
          nestedUrl = trimmedUrl.slice(nestedIndex).trim();
          try {
            return decodeURIComponent(nestedUrl);
          } catch (error) {
            return nestedUrl;
          }
        }
      }

      return trimmedUrl;
    }

    function getInvoiceAttachmentPreviewUrl(attachment) {
      return normalizeInvoiceAttachmentUrl(String(
        attachment && (
          attachment.Preview_Url ||
          attachment.preview_url ||
          attachment.previewUrl ||
          attachment.Preview_URL ||
          attachment.Download_Url ||
          attachment.download_url ||
          attachment.downloadUrl ||
          attachment.Download_URL ||
          attachment.Link_Url ||
          attachment.link_url ||
          attachment.linkUrl ||
          attachment.Attachment_URL ||
          attachment.attachment_url ||
          attachment.URL ||
          attachment.url
        ) || ""
      ).trim());
    }

    function getInvoiceAttachmentDateValue(attachment) {
      return attachment && (
        attachment.Modified_Time ||
        attachment.Created_Time ||
        attachment.$modified_time ||
        attachment.$created_time ||
        ""
      ) || "";
    }

    function normalizeInvoiceAttachments(records) {
      return (records || []).slice().sort(function (left, right) {
        return (Date.parse(getInvoiceAttachmentDateValue(right)) || 0) - (Date.parse(getInvoiceAttachmentDateValue(left)) || 0);
      });
    }

    function getInvoiceAttachmentFetchModeRank(mode) {
      if (mode === "full") {
        return 2;
      }

      if (mode === "summary") {
        return 1;
      }

      return 0;
    }

    function tagInvoiceAttachments(records, relatedMode) {
      var attachments = normalizeInvoiceAttachments(records);

      attachments._relatedMode = relatedMode || "none";
      return attachments;
    }

    function getInvoiceRecordById(invoiceId) {
      return (state.records.invoices || []).find(function (invoice) {
        return String(invoice && invoice.id || "") === String(invoiceId || "");
      }) || null;
    }

    function syncLoadedInvoiceAttachmentFields(invoiceRecord) {
      var existingRecord;

      if (!invoiceRecord || !invoiceRecord.id) {
        return;
      }

      existingRecord = getInvoiceRecordById(invoiceRecord.id);
      if (!existingRecord) {
        return;
      }

      INVOICE_ATTACHMENT_FIELDS.forEach(function (fieldConfig) {
        if (Object.prototype.hasOwnProperty.call(invoiceRecord, fieldConfig.apiName)) {
          existingRecord[fieldConfig.apiName] = invoiceRecord[fieldConfig.apiName];
        }
      });
    }

    function normalizeInvoiceFieldAttachments(invoiceRecord) {
      return INVOICE_ATTACHMENT_FIELDS.reduce(function (attachments, fieldConfig) {
        var rawValue = invoiceRecord ? invoiceRecord[fieldConfig.apiName] : null;
        var files = Array.isArray(rawValue)
          ? rawValue
          : rawValue
          ? [rawValue]
          : [];

        files.forEach(function (fileRecord, index) {
          var source = fileRecord && typeof fileRecord === "object"
            ? Object.assign({}, fileRecord)
            : {
              Link_Url: String(fileRecord || "")
            };
          var fileName = getInvoiceAttachmentFileName(source) || (fieldConfig.label + (files.length > 1 ? " " + String(index + 1) : ""));
          var previewUrl = getInvoiceAttachmentPreviewUrl(source);

          attachments.push(Object.assign({}, source, {
            Category: fieldConfig.category,
            Source_Field: fieldConfig.apiName,
            Source_Label: fieldConfig.label,
            Display_Name: fileName,
            File_Name: fileName,
            Preview_Url: previewUrl || source.Preview_Url || source.preview_url || "",
            Download_Url: source.Download_Url || source.download_url || previewUrl || ""
          }));
        });

        return attachments;
      }, []);
    }

    function mergeInvoiceAttachments(primaryAttachments, secondaryAttachments) {
      var seen = {};

      return (primaryAttachments || []).concat(secondaryAttachments || []).filter(function (attachment) {
        var key = [
          getInvoiceAttachmentCategory(attachment),
          getInvoiceAttachmentFileName(attachment),
          getInvoiceAttachmentPreviewUrl(attachment),
          attachment && (attachment.id || attachment.file_id || attachment.$file_id || attachment.Source_Field || "")
        ].join("|");

        if (seen[key]) {
          return false;
        }

        seen[key] = true;
        return true;
      });
    }

    function getInvoiceAttachmentKey(attachment, fallbackIndex) {
      return [
        attachment && (attachment.id || attachment.file_id || attachment.$file_id || fallbackIndex || ""),
        attachment && (attachment.Source_Field || attachment.source_field || ""),
        getInvoiceAttachmentCategory(attachment),
        getInvoiceAttachmentFileName(attachment),
        getInvoiceAttachmentPreviewUrl(attachment)
      ].join("|");
    }

    function getInvoiceAttachmentsForField(invoiceRecord, fieldApiName) {
      return normalizeInvoiceFieldAttachments(invoiceRecord).filter(function (attachment) {
        return String(attachment && attachment.Source_Field || "") === String(fieldApiName || "");
      });
    }

    async function loadInvoiceRelatedAttachments(invoiceId, relatedMode) {
      var attachments = [];
      var page;
      var batch;
      var maxPages = relatedMode === "full" ? 5 : 1;
      var perPage = relatedMode === "full" ? 200 : 25;

      for (page = 1; page <= maxPages; page += 1) {
        batch = await crm.getRelatedRecords(MODULES.invoices, invoiceId, "Attachments", page, perPage);

        if (!batch.length) {
          break;
        }

        attachments = attachments.concat(batch);

        if (batch.length < perPage) {
          break;
        }
      }

      return attachments;
    }

    async function loadInvoiceAttachmentsForInvoice(invoiceId, options) {
      var requestOptions = options || {};
      var relatedMode = requestOptions.relatedMode || "full";
      var invoiceRecord = getInvoiceRecordById(invoiceId);
      var fieldAttachments = normalizeInvoiceFieldAttachments(invoiceRecord);
      var relatedAttachments = [];
      var resolvedMode = relatedMode === "none" ? "none" : "summary";

      if (!fieldAttachments.length) {
        try {
          invoiceRecord = await crm.getRecord(MODULES.invoices, invoiceId);
          syncLoadedInvoiceAttachmentFields(invoiceRecord);
          fieldAttachments = normalizeInvoiceFieldAttachments(invoiceRecord);
        } catch (recordError) {
          debugError("loadInvoiceAttachmentsForInvoice getRecord fallback failed", recordError, {
            invoiceId: invoiceId
          });
        }
      }

      if (relatedMode === "full" || (relatedMode === "summary" && !fieldAttachments.length)) {
        try {
          relatedAttachments = await loadInvoiceRelatedAttachments(invoiceId, relatedMode);
          resolvedMode = relatedMode;
        } catch (relatedError) {
          debugError("loadInvoiceRelatedAttachments failed", relatedError, {
            invoiceId: invoiceId,
            relatedMode: relatedMode
          });
        }
      }

      return tagInvoiceAttachments(
        mergeInvoiceAttachments(fieldAttachments, relatedAttachments),
        resolvedMode
      );
    }

    async function ensureInvoiceAttachmentsLoaded(invoiceId, options) {
      var requestOptions = options || {};
      var forceReload = Boolean(requestOptions.forceReload);
      var requestedMode = requestOptions.relatedMode || "full";
      var cachedAttachments;

      if (!invoiceId) {
        return [];
      }

      if (!forceReload && Object.prototype.hasOwnProperty.call(state.invoiceAttachmentsByInvoiceId, invoiceId)) {
        cachedAttachments = state.invoiceAttachmentsByInvoiceId[invoiceId];

        if (getInvoiceAttachmentFetchModeRank(cachedAttachments && cachedAttachments._relatedMode) >= getInvoiceAttachmentFetchModeRank(requestedMode)) {
          if (state.invoiceAttachmentLoadingId === invoiceId) {
            state.invoiceAttachmentLoadingId = "";
            renderAll();
          }
          return cachedAttachments;
        }

        if (state.invoiceAttachmentLoadingId === invoiceId) {
          state.invoiceAttachmentLoadingId = "";
          renderAll();
        }
      }

      state.invoiceAttachmentLoadingId = invoiceId;
      renderAll();

      try {
        state.invoiceAttachmentsByInvoiceId[invoiceId] = await loadInvoiceAttachmentsForInvoice(invoiceId, {
          relatedMode: requestedMode
        });
        return state.invoiceAttachmentsByInvoiceId[invoiceId];
      } catch (error) {
        debugError("ensureInvoiceAttachmentsLoaded failed", error, {
          invoiceId: invoiceId,
          relatedMode: requestedMode
        });
        state.invoiceAttachmentsByInvoiceId[invoiceId] = [];
        return [];
      } finally {
        if (state.invoiceAttachmentLoadingId === invoiceId) {
          state.invoiceAttachmentLoadingId = "";
        }
        renderAll();
      }
    }

    function getInvoiceAttachmentSdkFileId(attachment) {
      var sourceField = String(attachment && (attachment.Source_Field || attachment.source_field) || "").trim();

      return String(
        attachment && (
          attachment.$file_id ||
          attachment.file_id ||
          attachment.File_ID ||
          attachment.fileId ||
          (sourceField ? attachment.id : "")
        ) || ""
      ).trim();
    }

    function getInvoiceAttachmentMimeType(attachment) {
      return String(attachment && (
        attachment.type ||
        attachment.mime_type ||
        attachment.content_type ||
        attachment.Content_Type ||
        ""
      ) || "").trim();
    }

    function logInvoiceAttachmentPreview(label, payload, isError) {
      if (!global.console) {
        return;
      }

      if (isError && typeof global.console.error === "function") {
        global.console.error("[AccountingManager][Invoice preview] " + label, payload || {});
      } else if (typeof global.console.info === "function") {
        global.console.info("[AccountingManager][Invoice preview] " + label, payload || {});
      }
    }

    function getInvoiceAttachmentPreviewDebugData(attachment, fileId) {
      return {
        name: getInvoiceAttachmentFileName(attachment),
        sourceField: attachment && (attachment.Source_Field || attachment.source_field || ""),
        attachmentId: attachment && (attachment.id || ""),
        fileId: fileId || "",
        dollarFileId: attachment && (attachment.$file_id || ""),
        rawFileId: attachment && (attachment.file_id || attachment.File_ID || attachment.fileId || ""),
        previewUrlPresent: Boolean(getInvoiceAttachmentPreviewUrl(attachment)),
        availableKeys: attachment && typeof attachment === "object" ? Object.keys(attachment) : []
      };
    }

    function toInvoiceAttachmentBlob(source, mimeType) {
      if (source instanceof Blob) {
        return source;
      }

      if (source instanceof ArrayBuffer || (source && ArrayBuffer.isView(source))) {
        return new Blob([source], { type: mimeType || "application/octet-stream" });
      }

      return new Blob([source], { type: mimeType || "application/octet-stream" });
    }

    function revokeInvoiceAttachmentPreviewUrl(attachment) {
      var objectUrl = attachment && attachment._previewObjectUrl;

      if (!objectUrl) {
        return;
      }

      if (global.URL && typeof global.URL.revokeObjectURL === "function") {
        global.URL.revokeObjectURL(objectUrl);
      }

      if (attachment.Preview_Url === objectUrl) {
        delete attachment.Preview_Url;
      }
      if (attachment.Download_Url === objectUrl) {
        delete attachment.Download_Url;
      }
      delete attachment._previewObjectUrl;
    }

    function clearSelectedInvoiceAttachmentPreview() {
      var invoiceId = state.views.invoices.selectedDetailId;
      var previewKey = state.views.invoices.selectedAttachmentPreviewKey;
      var attachments = state.invoiceAttachmentsByInvoiceId[invoiceId] || [];

      attachments.forEach(function (attachment, index) {
        if (getInvoiceAttachmentKey(attachment, index) === previewKey) {
          revokeInvoiceAttachmentPreviewUrl(attachment);
        }
      });

      state.views.invoices.selectedAttachmentPreviewKey = "";
      state.invoiceAttachmentPreviewLoadingKey = "";
    }

    function clearInvoiceAttachmentPreviewUrls() {
      Object.keys(state.invoiceAttachmentsByInvoiceId || {}).forEach(function (invoiceId) {
        (state.invoiceAttachmentsByInvoiceId[invoiceId] || []).forEach(revokeInvoiceAttachmentPreviewUrl);
      });
      state.invoiceAttachmentPreviewLoadingKey = "";
    }

    async function ensureSelectedInvoiceAttachmentPreviewUrl(previewKey) {
      var invoiceId = state.views.invoices.selectedDetailId;
      var attachments = state.invoiceAttachmentsByInvoiceId[invoiceId] || [];
      var attachment = null;
      var fileId;
      var source;
      var objectUrl;

      attachments.some(function (candidate, index) {
        if (getInvoiceAttachmentKey(candidate, index) === previewKey) {
          attachment = candidate;
          return true;
        }
        return false;
      });

      if (!attachment || getInvoiceAttachmentPreviewUrl(attachment)) {
        return;
      }

      fileId = getInvoiceAttachmentSdkFileId(attachment);
      logInvoiceAttachmentPreview("attachment selected", {
        invoiceId: invoiceId,
        previewKey: previewKey,
        attachment: getInvoiceAttachmentPreviewDebugData(attachment, fileId)
      });
      if (!fileId) {
        logInvoiceAttachmentPreview("no usable file ID was returned by Zoho", {
          invoiceId: invoiceId,
          previewKey: previewKey,
          attachment: getInvoiceAttachmentPreviewDebugData(attachment, fileId)
        }, true);
        return;
      }

      state.invoiceAttachmentPreviewLoadingKey = previewKey;
      renderAll();

      try {
        source = await crm.getFile(fileId);
        logInvoiceAttachmentPreview("getFile response received", {
          invoiceId: invoiceId,
          fileId: fileId,
          valueType: typeof source,
          isBlob: source instanceof Blob,
          isArrayBuffer: source instanceof ArrayBuffer,
          byteLength: source && (source.size || source.byteLength || 0),
          mimeType: source && source.type || getInvoiceAttachmentMimeType(attachment)
        });
        if (typeof source === "string" && /^(https?:|data:|blob:)/i.test(source)) {
          objectUrl = source;
        } else {
          objectUrl = global.URL.createObjectURL(toInvoiceAttachmentBlob(source, getInvoiceAttachmentMimeType(attachment)));
          attachment._previewObjectUrl = objectUrl;
        }

        if (state.views.invoices.selectedDetailId !== invoiceId || state.views.invoices.selectedAttachmentPreviewKey !== previewKey) {
          revokeInvoiceAttachmentPreviewUrl(attachment);
          return;
        }

        attachment.Preview_Url = objectUrl;
        attachment.Download_Url = attachment.Download_Url || objectUrl;
      } catch (error) {
        logInvoiceAttachmentPreview("getFile or preview conversion failed", {
          invoiceId: invoiceId,
          fileId: fileId,
          message: error && error.message || String(error || ""),
          name: error && error.name || ""
        }, true);
        debugError("ensureSelectedInvoiceAttachmentPreviewUrl failed", error, {
          invoiceId: invoiceId,
          fileId: fileId
        });
      } finally {
        if (state.invoiceAttachmentPreviewLoadingKey === previewKey) {
          state.invoiceAttachmentPreviewLoadingKey = "";
        }
        renderAll();
      }
    }

    function summarizeInvoiceFieldRawValue(rawValue) {
      if (rawValue == null) {
        return "empty";
      }

      if (Array.isArray(rawValue)) {
        return "array(" + rawValue.length + ")";
      }

      if (typeof rawValue === "object") {
        return "object keys: " + Object.keys(rawValue).slice(0, 8).join(", ");
      }

      return typeof rawValue + ": " + String(rawValue);
    }

    function getInvoiceFieldAttachmentsSummary(invoiceRecord, fieldApiName) {
      var fieldAttachments = getInvoiceAttachmentsForField(invoiceRecord, fieldApiName);
      var rawValue = invoiceRecord ? invoiceRecord[fieldApiName] : null;

      return {
        fieldAttachments: fieldAttachments,
        rawValue: rawValue,
        rawSummary: summarizeInvoiceFieldRawValue(rawValue)
      };
    }

    function getInvoiceAttachmentSummarySortValue(record, fieldApiName) {
      return getInvoiceAttachmentsForField(record, fieldApiName).map(function (attachment, index) {
        return getInvoiceAttachmentFileName(attachment) || (fieldApiName + " " + String(index + 1));
      }).join(" | ");
    }

    function normalizeInvoiceDetailTab(tabName) {
      if (tabName === "payment" || tabName === "accounting") {
        return tabName;
      }

      return "basic";
    }

    function getInvoiceSupplierDestination(invoice) {
      return String(invoice["Supplier.Destination"] || "").trim();
    }

    function getInvoiceGroup(invoice) {
      var groupBy = state.views.invoices.groupBy || "none";
      var label;
      if (groupBy === "none") { return null; }
      if (groupBy === "destination") {
        label = getInvoiceSupplierDestination(invoice) || "Empty";
        return { key: label.toLowerCase(), label: label };
      }
      if (groupBy === "mfsp") {
        label = getMfspFromInvoice(invoice) || "No MFSP";
        return { key: label, label: label };
      }
      label = getSupplierNameFromInvoice(invoice) || "No supplier";
      return { key: String(helpers.getLookupId(invoice.Supplier) || label), label: label };
    }

    function buildInvoicesView() {
      var records = state.records.invoices.slice();
      var filters = cloneFilterState(state.views.invoices.filters);
      var hasCurrentFilters = hasAnyLoadFilterValue(filters);
      var sort = state.views.invoices.sort || { key: "date", direction: "desc" };
      var invoiceView = state.views.invoices.view || "open";
      // The server owns filtering and ordering across the entire result set.
      var filteredRecords = records;
      var filteredTotalAmount = filteredRecords.reduce(function (sum, invoice) {
        return sum + helpers.getInvoiceTotalAmount(invoice, FIELD_CANDIDATES) * (getInvoiceType(invoice) === "Credit Note" ? -1 : 1);
      }, 0);
      var selectedRecordsById = state.views.invoices.selectedRecordsById || {};
      var recordsById = {};
      var selectedFilteredRecords;

      records.forEach(function (invoice) {
        if (invoice && invoice.id) {
          recordsById[String(invoice.id)] = invoice;
          if (state.views.invoices.selectedIds[invoice.id]) {
            selectedRecordsById[String(invoice.id)] = invoice;
          }
        }
      });
      state.views.invoices.selectedRecordsById = selectedRecordsById;
      selectedFilteredRecords = Object.keys(state.views.invoices.selectedIds).map(function (invoiceId) {
        return recordsById[String(invoiceId)] || selectedRecordsById[String(invoiceId)] || null;
      }).filter(Boolean);
      var selectedFilteredAmount = selectedFilteredRecords.reduce(function (sum, invoice) {
        var amount = (
          Number(helpers.getCandidateValue(invoice, FIELD_CANDIDATES.invoice.totalPayableAmount)) ||
          Number(helpers.getCandidateValue(invoice, FIELD_CANDIDATES.invoice.invoiceTotal)) ||
          helpers.getInvoiceTotalAmount(invoice, FIELD_CANDIDATES)
        );
        return sum + amount * (getInvoiceType(invoice) === "Credit Note" ? -1 : 1);
      }, 0);
      // Invoice records are already loaded as a complete filtered dataset.
      // Keep one scrollable list instead of dividing it into local pages.
      var page = state.views.invoices.page || 1;
      var hasMore = Boolean(state.views.invoices.hasMore);
      var visibleRecords = filteredRecords;
      var selectedVisibleCount = visibleRecords.filter(function (invoice) {
        return Boolean(state.views.invoices.selectedIds[invoice.id]);
      }).length;
      var selectedDetailId = state.views.invoices.selectedDetailId;
      var selectedInvoice;
      var selectedInvoiceLines = [];
      var selectedInvoiceLinesLoading = false;
      var selectedInvoiceAllocations = [];
      var selectedInvoiceAllocationsLoading = false;
      var selectedInvoiceDeleteImpact = null;

      if (selectedDetailId && !filteredRecords.some(function (invoice) { return invoice.id === selectedDetailId; })) {
        selectedDetailId = "";
        state.views.invoices.selectedDetailId = "";
      }

      selectedInvoice = filteredRecords.find(function (invoice) {
        return invoice.id === selectedDetailId;
      }) || null;

      if (selectedDetailId) {
        var lineTable = relatedTable("lines", selectedDetailId), allocationTable = relatedTable("allocations", selectedDetailId);
        selectedInvoiceLines = lineTable.view.records;
        selectedInvoiceLinesLoading = lineTable.view.loadingInitial;
        selectedInvoiceAllocations = allocationTable.view.records;
        selectedInvoiceAllocationsLoading = allocationTable.view.loadingInitial;
      }

      if (selectedInvoice) {
        selectedInvoiceDeleteImpact = buildSelectedInvoiceDeleteImpact(selectedInvoice);
      }

      state.views.invoices.page = page;
      state.views.invoices.hasMore = hasMore;

      return {
        filters: filters,
        loadingInitial: Boolean(state.views.invoices.loadingInitial),
        loadingMore: Boolean(state.views.invoices.loadingMore),
        loadError: state.views.invoices.loadError || "",
        onLoadMore: loadMoreInvoices,
        onRetry: function () { return state.records.invoices.length ? loadMoreInvoices() : refreshInvoicesTabData(); },
        sort: sort,
        filteredRecords: filteredRecords,
        filteredTotalAmount: filteredTotalAmount,
        selectedFilteredRecords: selectedFilteredRecords,
        selectedFilteredAmount: selectedFilteredAmount,
        countLabel: state.views.invoices.hasLoaded
          ? filteredRecords.length + (filteredRecords.length === 1 ? " invoice loaded" : " invoices loaded")
          : "0 invoices",
        listTab: state.views.invoices.listTab || "basic",
        showAttachments: Boolean(state.views.invoices.showAttachments),
        groupBy: state.views.invoices.groupBy || "none",
        getGroup: getInvoiceGroup,
        selectedDetailId: selectedDetailId,
        selectedInvoice: selectedInvoice,
        selectedInvoiceDetailTab: normalizeInvoiceDetailTab(state.views.invoices.detailTab || "basic"),
        selectedInvoiceLines: selectedInvoiceLines,
        lineTable: selectedDetailId ? relatedTable("lines", selectedDetailId).view : null,
        allocationTable: selectedDetailId ? relatedTable("allocations", selectedDetailId).view : null,
        selectedInvoiceLinesLoading: selectedInvoiceLinesLoading,
        selectedInvoiceAllocations: selectedInvoiceAllocations,
        selectedInvoiceAllocationsLoading: selectedInvoiceAllocationsLoading,
        selectedInvoiceDeleteImpact: selectedInvoiceDeleteImpact,
        visibleRecords: visibleRecords,
        selectedVisibleCount: selectedVisibleCount,
        page: page,
        hasMore: hasMore,
        pageSummary: filteredRecords.length + (filteredRecords.length === 1 ? " invoice loaded" : " invoices loaded"),
        statusOptions: ns.getWorkspaceStatusValues("invoices", invoiceView, INVOICE_STATUS_FILTER_OPTIONS).map(function (value) {
          return { value: value, label: value };
        }),
        emptyMessage: state.views.invoices.loadingInitial
          ? "Loading invoices..."
          : state.views.invoices.hasLoaded || !hasCurrentFilters
          ? "No invoices match the current filters."
          : "Use the filters and click Load to fetch invoices.",
        getSupplierName: getSupplierNameFromInvoice,
        getSupplierDisplay: getInvoiceSupplierDisplay,
        getMfsp: getMfspFromInvoice
      };
    }

    function toggleInvoiceSelection(invoiceId, isSelected) {
      if (isSelected && ns.openInvoiceInspector) { ns.openInvoiceInspector(); }
      var invoice = state.records.invoices.find(function (record) {
        return String(record && record.id || "") === String(invoiceId || "");
      });

      if (isSelected) {
        state.views.invoices.selectedIds[invoiceId] = true;
        if (invoice) {
          state.views.invoices.selectedRecordsById[invoiceId] = invoice;
        }
      } else {
        delete state.views.invoices.selectedIds[invoiceId];
        delete state.views.invoices.selectedRecordsById[invoiceId];
      }

      renderAll();
    }

    function toggleVisibleInvoices(isSelected, visibleRecords) {
      if (isSelected && ns.openInvoiceInspector) { ns.openInvoiceInspector(); }
      visibleRecords.forEach(function (invoice) {
        if (isSelected) {
          state.views.invoices.selectedIds[invoice.id] = true;
          state.views.invoices.selectedRecordsById[invoice.id] = invoice;
        } else {
          delete state.views.invoices.selectedIds[invoice.id];
          delete state.views.invoices.selectedRecordsById[invoice.id];
        }
      });

      renderAll();
    }

    function selectInvoiceDetail(invoiceId) {
      if (invoiceId && ns.openInvoiceInspector) { ns.openInvoiceInspector(); }
      var activeDetailTab = normalizeInvoiceDetailTab(state.views && state.views.invoices ? state.views.invoices.detailTab : "basic");

      cancelRelatedTables();
      closeSelectedInvoiceDeletePanel(false);
      state.views.invoices.selectedDetailId = invoiceId || "";
      state.invoiceLineLoadingId = invoiceId || "";
      state.invoiceAllocationLoadingId = invoiceId || "";
      state.views.invoices.detailTab = activeDetailTab;
      renderAll();

      if (invoiceId) {
        ensureInvoiceCreatedByLoaded(invoiceId);
        ensureInvoiceFileLoaded(invoiceId);
        loadRelatedTables(invoiceId, true);
      }
    }

    function setInvoiceDetailTab(tabName) {
      var normalizedTab = normalizeInvoiceDetailTab(tabName);
      var selectedInvoiceId = state.views && state.views.invoices ? state.views.invoices.selectedDetailId : "";

      state.views.invoices.detailTab = normalizedTab;
      renderAll();

      if (normalizedTab === "payment" && selectedInvoiceId) {
        loadRelatedTables(selectedInvoiceId);
      }
    }

    function setShowInvoiceAttachments(showAttachments) {
      state.views.invoices.showAttachments = Boolean(showAttachments);
      renderAll();
    }

    async function openInvoiceInCrm(invoiceId) {
      var viewUrl;
      var openedWindow;

      if (!invoiceId) {
        renderer.showError("Select an invoice first.");
        return;
      }

      viewUrl = "https://crm.zoho.eu/crm/org20093299576/tab/CustomModule18/" + encodeURIComponent(invoiceId);

      if (viewUrl) {
        if (typeof global.open === "function") {
          openedWindow = global.open(viewUrl, "_blank", "noopener");

          if (openedWindow) {
            return;
          }
        }

        if (global.location && typeof global.location.assign === "function") {
          global.location.assign(viewUrl);
          return;
        }

        if (global.location) {
          global.location.href = viewUrl;
          return;
        }
      }

      renderer.showError("Could not open the Zoho invoice.");
    }

    async function loadInvoicesTabData() {
      state.views.invoices.page = 1;
      state.views.invoices.appliedFilters = cloneFilterState(state.views.invoices.filters);
      await refreshInvoicesTabData({
        loadingLabel: "Loading invoices...",
        errorMessage: "Could not load invoices.",
        loadedFlag: true
      });
    }

    var searchGeneration = 0;
    var searchSnapshot = null;
    var activeRequest = null;

    function refreshInvoicesTabData() {
      var view = state.views.invoices;
      searchGeneration += 1;
      activeRequest = null;
      searchSnapshot = {
        filters: cloneFilterState(view.appliedFilters || view.filters),
        sort: Object.assign({}, view.sort),
        groupBy: view.groupBy || "none",
        nextPage: 1,
        perPage: Math.max(1, Math.min(200, Math.floor(Number(view.perPage) || 50)))
      };
      searchSnapshot.filters.invoiceView = view.view || "open";
      view.page = 0;
      view.hasMore = true;
      view.hasLoaded = false;
      view.loadError = "";
      view.loadingMore = false;
      state.loaded.invoices = false;
      state.records.invoices = [];
      if (deps.resetInvoiceScroll) { deps.resetInvoiceScroll(); }
      return loadMoreInvoices();
    }

    function loadMoreInvoices() {
      var view = state.views.invoices;
      if (activeRequest) { return activeRequest; }
      if (!searchSnapshot || !view.hasMore) { return Promise.resolve(); }
      var generation = searchGeneration;
      var snapshot = searchSnapshot;
      var page = snapshot.nextPage;
      view.loadingInitial = page === 1;
      view.loadingMore = page > 1;
      view.loadError = "";
      // Defer work until the request guard is installed (render can trigger scroll).
      activeRequest = Promise.resolve().then(function () {
        renderAll();
        return deps.fetchInvoicePage(Object.assign({}, snapshot, { page: page }));
      }).then(function (result) {
        if (generation !== searchGeneration) { return; }
        var seen = new Set(state.records.invoices.map(function (record) { return String(record.id); }));
        result.records.forEach(function (record) {
          if (!seen.has(String(record.id))) {
            seen.add(String(record.id));
            state.records.invoices.push(record);
          }
        });
        view.page = page;
        snapshot.nextPage = page + 1;
        view.hasMore = result.hasMore;
        view.hasLoaded = true;
        state.loaded.invoices = true;
        if (typeof onInvoicesLoaded === "function") { onInvoicesLoaded(); }
      }).catch(function (error) {
        if (generation !== searchGeneration) { return; }
        view.loadError = /pagination limit/.test(String(error && error.message)) ? error.message : "Could not load invoices. Please retry.";
        debugError("loadInvoicePage failed", error, { page: page, filters: snapshot.filters });
      }).finally(function () {
        if (generation !== searchGeneration) { return; }
        view.loadingInitial = false;
        view.loadingMore = false;
        activeRequest = null;
        renderAll();
      });
      return activeRequest;
    }

    return {
      buildView: buildInvoicesView,
      enrichLines: enrichInvoiceLinesWithBookingServiceNames,
      toggleSelection: toggleInvoiceSelection,
      toggleVisible: toggleVisibleInvoices,
      selectDetail: selectInvoiceDetail,
      normalizeDetailTab: normalizeInvoiceDetailTab,
      setDetailTab: setInvoiceDetailTab,
      setShowAttachments: setShowInvoiceAttachments,
      openInCrm: openInvoiceInCrm,
      loadTabData: loadInvoicesTabData,
      loadMore: loadMoreInvoices,
      cancel: function () { cancelRelatedTables(); searchGeneration += 1; activeRequest = null; searchSnapshot = null; state.views.invoices.loadingInitial = state.views.invoices.loadingMore = false; },
      refreshTabData: refreshInvoicesTabData,
      ensureAllocationsLoaded: ensureInvoiceAllocationsLoaded,
      ensureLinesLoaded: ensureInvoiceLinesLoaded,
      queueFileLoad: queueInvoiceFileLoad,
    };
  };
}(window));
