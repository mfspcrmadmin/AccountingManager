(function (global) {
var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};

  // Share schemas across clients and SDK-only workflows in this widget session.
  // Failed reads are evicted so an explicit retry can reach CRM again.
  var fieldRequestsByMeta = new WeakMap();
  ns.getCachedFields = function (meta, entity) {
    if (!meta || typeof meta.getFields !== "function") { return Promise.reject(new Error("CRM field metadata is unavailable.")); }
    var moduleName = String(entity || "").trim();
    if (!moduleName) { return Promise.reject(new Error("A module is required for field metadata.")); }
    var requests = fieldRequestsByMeta.get(meta);
    if (!requests) { requests = new Map(); fieldRequestsByMeta.set(meta, requests); }
    if (!requests.has(moduleName)) {
      var request = Promise.resolve().then(function () {
        return meta.getFields({ Entity: moduleName });
      }).then(function (response) {
        if (!response || !Array.isArray(response.fields)) {
          throw new Error(response && response.message || "CRM did not return valid field metadata for " + moduleName + ".");
        }
        return response;
      }).catch(function (error) {
        requests.delete(moduleName);
        throw error;
      });
      requests.set(moduleName, request);
    }
    return requests.get(moduleName);
  };

  ns.createCrmClient = function (zoho, helpers) {
    function debugLog(label, payload) {
      // Keep regular CRM traffic out of the browser console. Targeted diagnostics
      // are emitted by the feature that is being investigated instead.
    }

    function debugError(label, error, payload) {
      var details = payload || {};

      if (error) {
        details.errorMessage = error.message || String(error);
        details.errorName = error.name || "";
        details.errorStack = error.stack || "";
        details.errorKeys = Object.keys(error);
        details.errorObject = error;
      }

      if (global.console && typeof global.console.error === "function") {
        global.console.error("[AccountingManager][CRM] " + label, details);
      }
    }

    function getApi() {
      return zoho && zoho.CRM && zoho.CRM.API;
    }

    function getMeta() {
      return zoho && zoho.CRM && zoho.CRM.META;
    }

    function isNoContent(response) {
      return response && (Number(response.status) === 204 || String(response.code || "").toUpperCase() === "NO_CONTENT");
    }

    function extractReadRecords(response) {
      if (isNoContent(response)) { return []; }
      if (!response || (!Array.isArray(response) && !Array.isArray(response.data))) {
        throw new Error(response && response.message || "CRM did not return a valid record list.");
      }
      return helpers.extractRecords(response);
    }

    async function getRecord(entity, recordId) {
      var response;
      var record;

      try {
        debugLog("getRecord request", {
          Entity: entity,
          RecordID: recordId
        });
        response = await getApi().getRecord({
          Entity: entity,
          RecordID: recordId
        });
        record = extractReadRecords(response)[0] || null;
        debugLog("getRecord response", {
          Entity: entity,
          RecordID: recordId,
          found: Boolean(record)
        });
        return record;
      } catch (error) {
        debugError("getRecord failed", error, {
          Entity: entity,
          RecordID: recordId
        });
        throw error;
      }
    }

    async function getAllRecords(entity, page, perPage) {
      var response;
      var records;

      try {
        debugLog("getAllRecords request", {
          Entity: entity,
          page: page || 1,
          per_page: perPage || 200
        });
        response = await getApi().getAllRecords({
          Entity: entity,
          page: page || 1,
          per_page: perPage || 200
        });
        records = extractReadRecords(response);
        debugLog("getAllRecords response", {
          Entity: entity,
          count: records.length
        });
        return records;
      } catch (error) {
        if (isNoContent(error)) { return []; }
        debugError("getAllRecords failed", error, {
          Entity: entity,
          page: page || 1,
          per_page: perPage || 200
        });
        throw error;
      }
    }

    async function searchRecord(entity, criteria) {
      return searchRecordPage(entity, criteria, 1, 200);
    }

    async function searchRecordPage(entity, criteria, page, perPage) {
      var response;
      var records;
      var normalizedPage = page || 1;
      var normalizedPerPage = perPage || 200;

      try {
        debugLog("searchRecord request", {
          Entity: entity,
          Type: "criteria",
          Query: criteria,
          page: normalizedPage,
          per_page: normalizedPerPage
        });
        response = await getApi().searchRecord({
          Entity: entity,
          Type: "criteria",
          Query: criteria
        }, normalizedPage, normalizedPerPage);
        records = extractReadRecords(response);
        debugLog("searchRecord response", {
          Entity: entity,
          Query: criteria,
          count: records.length,
          page: normalizedPage,
          per_page: normalizedPerPage
        });
        return records;
      } catch (error) {
        if (isNoContent(error)) { return []; }
        debugError("searchRecord failed", error, {
          Entity: entity,
          Type: "criteria",
          Query: criteria,
          page: normalizedPage,
          per_page: normalizedPerPage
        });
        throw error;
      }
    }

    async function searchWord(entity, query) {
      var response;
      var records;

      try {
        debugLog("searchWord request", {
          Entity: entity,
          Type: "word",
          Query: query
        });
        response = await getApi().searchRecord({
          Entity: entity,
          Type: "word",
          Query: query
        }, 1, 100);
        records = helpers.extractRecords(response);
        debugLog("searchWord response", {
          Entity: entity,
          Query: query,
          count: records.length
        });
        return records;
      } catch (error) {
        debugError("searchWord failed", error, {
          Entity: entity,
          Type: "word",
          Query: query
        });
        throw error;
      }
    }

    async function coql(selectQuery, options) {
      var response;
      var records;
      var trace = ns.tracePaymentQuery ? ns.tracePaymentQuery(selectQuery) : null;

      try {
        debugLog("coql request", {
          select_query: selectQuery
        });
        response = await getApi().coql({
          select_query: selectQuery
        });
        records = options && options.strict ? extractReadRecords(response) : helpers.extractRecords(response);
        debugLog("coql response", {
          select_query: selectQuery,
          count: records.length
        });
        if (ns.finishPaymentQuery) { ns.finishPaymentQuery(trace, records); }
        return records;
      } catch (error) {
        if (options && options.strict && isNoContent(error)) { if (ns.finishPaymentQuery) { ns.finishPaymentQuery(trace, []); } return []; }
        if (ns.finishPaymentQuery) {
          ns.finishPaymentQuery(trace, [], {
            message: error && error.message || response && response.message,
            code: error && error.code || response && response.code,
            status: error && error.status || response && response.status,
            details: error && error.details || response && response.details,
            responseText: error && error.responseText
          });
        }
        debugError("coql failed", error, {
          select_query: selectQuery
        });
        throw error;
      }
    }

    async function insertRecord(entity, data, options) {
      var request = {
        Entity: entity,
        APIData: [data],
        Trigger: options && Array.isArray(options.trigger) ? options.trigger : ["workflow"]
      };
      var response;

      try {
        debugLog("insertRecord request", request);
        response = await getApi().insertRecord(request);
        debugLog("insertRecord response", response);
        return response;
      } catch (error) {
        debugError("insertRecord failed", error, request);
        throw error;
      }
    }

    async function updateRecord(entity, recordId, data, options) {
      var payload = Object.assign({
        id: recordId
      }, data || {});
      var request = {
        Entity: entity,
        RecordID: recordId,
        APIData: payload,
        Trigger: options && Array.isArray(options.trigger) ? options.trigger : ["workflow"]
      };
      var response;

      try {
        debugLog("updateRecord request", request);
        response = await getApi().updateRecord(request);
        debugLog("updateRecord response", response);
        return response;
      } catch (error) {
        debugError("updateRecord failed", error, request);
        throw error;
      }
    }

    async function deleteRecord(entity, recordId) {
      var request = {
        Entity: entity,
        RecordID: recordId
      };
      var response;

      try {
        debugLog("deleteRecord request", request);
        response = await getApi().deleteRecord(request);
        debugLog("deleteRecord response", response);
        return response;
      } catch (error) {
        debugError("deleteRecord failed", error, request);
        throw error;
      }
    }

    async function getFields(entity) {
      try {
        debugLog("getFields request", {
          Entity: entity
        });
        return await ns.getCachedFields(getMeta(), entity);
      } catch (error) {
        debugError("getFields failed", error, {
          Entity: entity
        });
        throw error;
      }
    }

    async function attachFile(entity, recordId, fileName, fileContent) {
      var request = {
        Entity: entity,
        RecordID: recordId,
        File: {
          Name: fileName,
          Content: fileContent
        }
      };

      try {
        debugLog("attachFile request", {
          Entity: entity,
          RecordID: recordId,
          fileName: fileName
        });
        return await getApi().attachFile(request);
      } catch (error) {
        debugError("attachFile failed", error, {
          Entity: entity,
          RecordID: recordId,
          fileName: fileName
        });
        throw error;
      }
    }

    async function getFile(fileId) {
      var request = {
        id: fileId
      };
      var response;

      try {
        debugLog("getFile request", request);
        response = await getApi().getFile(request);
        debugLog("getFile response", {
          id: fileId,
          valueType: typeof response,
          hasValue: response != null
        });
        return response;
      } catch (error) {
        debugError("getFile failed", error, request);
        throw error;
      }
    }

    async function uploadFile(file) {
      var request = {
        CONTENT_TYPE: "multipart",
        PARTS: [{
          headers: {
            "Content-Disposition": "file;"
          },
          content: "__FILE__"
        }],
        FILE: {
          fileParam: "content",
          file: file
        }
      };
      var response;

      try {
        debugLog("uploadFile request", {
          fileName: file && file.name ? file.name : "",
          fileSize: file && typeof file.size === "number" ? file.size : 0
        });
        response = await getApi().uploadFile(request);
        debugLog("uploadFile response", response);
        return response;
      } catch (error) {
        debugError("uploadFile failed", error, {
          fileName: file && file.name ? file.name : "",
          fileSize: file && typeof file.size === "number" ? file.size : 0
        });
        throw error;
      }
    }

    async function getRelatedRecords(entity, recordId, relatedList, page, perPage) {
      var response;
      var records;
      var request = {
        Entity: entity,
        RecordID: recordId,
        RelatedList: relatedList,
        page: page || 1,
        per_page: perPage || 200
      };

      try {
        debugLog("getRelatedRecords request", request);
        response = await getApi().getRelatedRecords(request);
        records = helpers.extractRecords(response);
        debugLog("getRelatedRecords response", {
          Entity: entity,
          RecordID: recordId,
          RelatedList: relatedList,
          count: records.length
        });
        return records;
      } catch (error) {
        debugError("getRelatedRecords failed", error, request);
        throw error;
      }
    }

    async function executeFunction(functionName, args, options) {
      var request = {
        arguments: JSON.stringify(args || {})
      };

      try {
        debugLog("executeFunction request", {
          functionName: functionName,
          request: request
        });
        if (["syncprojectfromezus", "sync_runprojectfromezus"].includes(functionName)) {
          var completed = await ns.executeSyncFunction(zoho.CRM, functionName, args, options);
          return { code: "SUCCESS", details: { output: JSON.stringify(completed) } };
        }
        if (functionName === "widget_workflowrecovery") {
          return await ns.executeWorkflowOperation(zoho.CRM, JSON.parse(args.requestBody || "{}"));
        }
        return await zoho.CRM.FUNCTIONS.execute(functionName, request);
      } catch (error) {
        debugError("executeFunction failed", error, {
          functionName: functionName,
          request: request
        });
        throw error;
      }
    }

    return {
      attachFile: attachFile,
      coql: coql,
      deleteRecord: deleteRecord,
      executeFunction: executeFunction,
      getFile: getFile,
      getAllRecords: getAllRecords,
      getFields: getFields,
      getRecord: getRecord,
      getRelatedRecords: getRelatedRecords,
      insertRecord: insertRecord,
      searchRecordPage: searchRecordPage,
      uploadFile: uploadFile,
      updateRecord: updateRecord,
      searchRecord: searchRecord,
      searchWord: searchWord
    };
  };
}(window));
