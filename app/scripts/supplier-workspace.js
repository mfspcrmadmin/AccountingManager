(function (global) {
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};

  ns.createSupplierWorkspaceModule = function (deps) {
    var MODULES = deps.MODULES;
    var FIELD_CANDIDATES = deps.FIELD_CANDIDATES;
    var state = deps.state;
    var elements = deps.elements;
    var helpers = deps.helpers;
    var crm = deps.crm;
    var renderer = deps.renderer;
    var renderAll = deps.renderAll;
    var debugError = deps.debugError;
    var closeCreateInvoicePanel = deps.closeCreateInvoicePanel;
    var resetInvoiceCreateSettlementState = deps.resetInvoiceCreateSettlementState;
    var resetInvoiceCreateFormAfterCreate = deps.resetInvoiceCreateFormAfterCreate;
    var applyInvoiceCreateSupplierTaxDefaults = deps.applyInvoiceCreateSupplierTaxDefaults;
    var reloadInvoiceCreateSettlements = deps.reloadInvoiceCreateSettlements;

    function getSupplierSearchDisplayValue(record) {
      var connectionReference = helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.connectionReference);
      var supplierName = helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.name);

      return connectionReference || supplierName || helpers.buildSupplierLabel(record, FIELD_CANDIDATES);
    }

    async function bootstrapRecentSuppliers() {
      var revision = searchRevision;
      var renderer = deps.renderer.withFeedbackTarget ? deps.renderer.withFeedbackTarget("supplier-bootstrap") : deps.renderer;
      renderer.setLoading(true, "Loading suppliers...");

      try {
        state.recentSuppliers = await crm.getAllRecords(MODULES.suppliers, 1, 200);
        indexSuppliers(state.recentSuppliers);
        renderer.renderSupplierOptions();
      } catch (error) {
        debugError("bootstrapRecentSuppliers failed", error);
        if (revision === searchRevision) { renderer.showError("Could not load the initial supplier list from Zoho CRM. Try searching again."); }
      } finally {
        renderer.setLoading(false);
      }
    }

    function indexSuppliers(records) {
      var index = {};

      records.forEach(function (record) {
        var label = helpers.buildSupplierLabel(record, FIELD_CANDIDATES);
        index[record.id] = record;
        index[label] = record;
        index[String(helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.name) || "").toLowerCase()] = record;
        index[String(helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.connectionReference) || "").toLowerCase()] = record;
        index[String(helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.ezusReference) || "").toLowerCase()] = record;
      });

      state.supplierIndex = index;
    }

    function cacheSupplierLookup(record) {
      var label = helpers.buildSupplierLabel(record, FIELD_CANDIDATES);
      state.supplierIndex[record.id] = record;
      state.supplierIndex[label] = record;
      state.supplierIndex[String(helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.name) || "").toLowerCase()] = record;
      state.supplierIndex[String(helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.connectionReference) || "").toLowerCase()] = record;
      state.supplierIndex[String(helpers.getCandidateValue(record, FIELD_CANDIDATES.supplier.ezusReference) || "").toLowerCase()] = record;
    }

    function getSupplierFromSearch() {
      var rawValue = elements.supplierSearch.value.trim();

      if (!rawValue) {
        return null;
      }

      return state.supplierIndex[rawValue] || state.supplierIndex[rawValue.toLowerCase()] || null;
    }

    var searchBusy = false;
    var workspaceRevision = 0;
    var searchRevision = 0;

    function clearSearchMessages() {
      renderer.showError("");
      renderer.showNotice("");
      if (renderer.withFeedbackTarget) {
        var supplierFeedback = renderer.withFeedbackTarget("suppliers");
        supplierFeedback.showError("");
        supplierFeedback.showNotice("");
      }
    }

    function setSupplierSearchOpen(open) {
      searchRevision += 1;
      state.supplierSearchOpen = open;
      renderer.hideSearchResults();
      clearSearchMessages();
      var selected = state.supplier || (state.supplierLoad && state.supplierLoad.record);
      elements.supplierSearch.value = open ? "" : selected ? getSupplierSearchDisplayValue(selected) : "";
      renderAll();
      var target = open ? elements.supplierSearch : elements.changeSupplier;
      if (target && target.focus) { target.focus({ preventScroll: true }); }
    }
    if (elements.changeSupplier) {
      elements.changeSupplier.addEventListener("click", function () { setSupplierSearchOpen(true); });
    }
    if (elements.collapseSupplierSearch) {
      elements.collapseSupplierSearch.addEventListener("click", function () { setSupplierSearchOpen(false); });
    }
    if (elements.searchPanel && elements.searchPanel.addEventListener) {
      elements.searchPanel.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && state.supplierId && state.supplierSearchOpen) {
          event.preventDefault();
          setSupplierSearchOpen(false);
        }
      });
    }

    if (elements.supplierSearch.addEventListener) {
      elements.supplierSearch.addEventListener("input", function () {
        searchRevision += 1;
        renderer.hideSearchResults();
        clearSearchMessages();
      });
      elements.supplierSearch.addEventListener("keydown", function (event) {
        if (event.key === "Escape") { searchRevision += 1; renderer.hideSearchResults(); }
        if (event.key === "ArrowDown" && elements.searchResultsCard && !elements.searchResultsCard.hidden) {
          var first = elements.searchResultsBody.querySelector("tr[data-supplier-id]");
          if (first) { event.preventDefault(); first.focus(); }
        }
      });
      if (global.document) {
        global.document.addEventListener("pointerdown", function (event) {
          if (!event.target.closest(".supplier-search-area")) { renderer.hideSearchResults(); }
        });
      }
    }
    if (elements.retrySupplierLoad) {
      elements.retrySupplierLoad.addEventListener("click", function () {
        if (state.supplierLoad && state.supplierLoad.id) { loadSupplierWorkspace(state.supplierLoad.id); }
      });
    }

    if (elements.supplierAccountingShortcut) {
      elements.supplierAccountingShortcut.addEventListener("click", function () {
        if (!state.supplier) { return; }
        state.supplierInfoTab = "financial";
        renderAll();
        var editor = elements.supplierInfoContent.querySelector('[data-supplier-account-editor]');
        if (editor) {
          editor.scrollIntoView({ block: "nearest" });
          var editButton = editor.querySelector('[data-account-edit]');
          if (editButton) { editButton.focus({ preventScroll: true }); }
        }
      });
    }

    async function onLoadSupplierClick() {
      if (searchBusy) { return; }
      var searchFeedbackRenderer = renderer.withFeedbackTarget ? renderer.withFeedbackTarget("supplier-search") : renderer;
      var rawValue = elements.supplierSearch.value.trim();
      var supplier = getSupplierFromSearch();
      var revision = ++searchRevision;
      clearSearchMessages();
      renderer.hideSearchResults();
      if (!rawValue) {
        renderer.showError("Enter a supplier name, CIF/NIF, connection reference or Ezus reference.");
        return;
      }
      searchBusy = true;
      searchFeedbackRenderer.setLoading(true, "Searching suppliers...");
      if (renderer.renderSupplierSearchStatus) { renderer.renderSupplierSearchStatus("loading", "Searching suppliers…"); }
      try {
        if (!supplier) {
          var matches = await searchSuppliers(rawValue);
          if (revision !== searchRevision) { return; }
          if (matches.length > 1) {
            renderer.renderSearchResults(matches, function (match) {
              if (revision !== searchRevision) { return; }
              cacheSupplierLookup(match);
              elements.supplierSearch.value = getSupplierSearchDisplayValue(match);
              renderer.hideSearchResults();
              loadSupplierWorkspace(match.id);
            });
            return;
          }
          supplier = matches[0] || null;
        }
        if (!supplier) {
          renderer.showSupplierSearchEmpty();
          return;
        }
        cacheSupplierLookup(supplier);
        return loadSupplierWorkspace(supplier.id);
      } catch (error) {
        if (revision === searchRevision) {
          debugError("supplier search failed", error);
          renderer.showError(error.message || "Could not search suppliers. Try again.");
          if (renderer.renderSupplierSearchStatus) { renderer.renderSupplierSearchStatus("error", "Could not search suppliers. Try again."); }
        }
      } finally {
        searchBusy = false;
        searchFeedbackRenderer.setLoading(false);
      }
    }

    var supplierSearchRequests = new Map();

    function searchSuppliers(rawQuery) {
      var query = String(rawQuery || "").trim();
      if (!query) { return Promise.resolve([]); }
      var key = query.toLowerCase();
      if (supplierSearchRequests.has(key)) { return supplierSearchRequests.get(key); }
      var request = runSupplierSearch(query).finally(function () { supplierSearchRequests.delete(key); });
      supplierSearchRequests.set(key, request);
      return request;
    }

    async function runSupplierSearch(query) {
      var escaped = helpers.escapeCriteriaValue(query);
      var clauses = [];
      getSupplierSearchFieldApis().forEach(function (fieldApi) {
        clauses.push("(" + fieldApi + ":equals:" + escaped + ")");
        if (query.length >= 2) { clauses.push("(" + fieldApi + ":starts_with:" + escaped + ")"); }
      });
      // All eight conditions fit within Search Records' ten-criteria limit.
      // Keep equals as well as starts_with to preserve CRM text matching.
      var criteria = clauses.reduceRight(function (rest, clause) { return rest ? "(" + clause + "or" + rest + ")" : clause; }, "");
      var results = [], criteriaSucceeded = false, wordSucceeded = false;
      function matching(records) {
        return (records || []).filter(function (record) { return helpers.matchesSupplierQuery(record, query, FIELD_CANDIDATES); });
      }
      try {
        var seen = new Set();
        // Fetch another page only when the first is full; do not silently
        // hide suppliers sharing a name or tax ID beyond the first 200.
        for (var page = 1; page <= 10; page++) {
          var batch = await crm.searchRecordPage(MODULES.suppliers, criteria, page, 200);
          var newRecords = batch.filter(function (record) { return record && record.id && !seen.has(String(record.id)); });
          if (batch.length && !newRecords.length) {
            var repeated = new Error("CRM returned repeated supplier results. Refine the search and try again.");
            repeated.supplierSearchIncomplete = true;
            throw repeated;
          }
          newRecords.forEach(function (record) { seen.add(String(record.id)); });
          results = results.concat(newRecords);
          if (batch.length < 200) { criteriaSucceeded = true; break; }
        }
        if (!criteriaSucceeded) {
          var broad = new Error("Too many suppliers match. Enter a more specific name, reference or CIF/NIF.");
          broad.supplierSearchIncomplete = true;
          throw broad;
        }
      } catch (error) {
        if (error.supplierSearchIncomplete) { throw error; }
        results = [];
      }
      // Word search is a fallback, never an additional request when the
      // grouped query already returned matching suppliers.
      if (!matching(results).length && query.length >= 2) {
        try { results = await crm.searchWord(MODULES.suppliers, query); wordSucceeded = true; }
        catch (error) { /* A successful empty criteria query remains valid. */ }
      }
      if (!criteriaSucceeded && !wordSucceeded) {
        throw new Error("Could not search suppliers in Zoho CRM. Check your connection and try again.");
      }
      return helpers.sortSuppliersByQuery(
        helpers.dedupeById(matching(results).concat(matching(state.recentSuppliers || []))),
        query,
        FIELD_CANDIDATES
      );
    }

    function getSupplierSearchFieldApis() {
      return [
        "Vendor_Name",
        "TP_Reference",
        "Ezus_Supplier_API",
        "CIF_NIF"
      ];
    }

    async function loadSupplierWorkspace(supplierId) {
      var workspaceRequest = ++workspaceRevision;
      var revision = searchRevision;
      clearSearchMessages();
      renderer.hideSearchResults();
      var previousSupplierId = String(state.supplierId || "").trim();
      var nextSupplierId = String(supplierId || "").trim();
      function isCurrentWorkspace() {
        return workspaceRequest === workspaceRevision && String(state.supplierId || "") === nextSupplierId;
      }
      var shouldCloseInvoiceCreateOnSupplierChange = Boolean(
        state.invoiceCreation.isOpen &&
        !state.invoiceCreation.standalone &&
        previousSupplierId &&
        nextSupplierId &&
        previousSupplierId !== nextSupplierId
      );

      renderer.showError("");
      var knownSupplier = state.supplierIndex[nextSupplierId] || (state.supplier && String(state.supplier.id) === nextSupplierId ? state.supplier : null);
      state.supplierLoad = { id: nextSupplierId, record: knownSupplier, isLoading: true, slow: false, error: "" };
      state.supplierSearchOpen = false;
      if (knownSupplier && revision === searchRevision) { elements.supplierSearch.value = getSupplierSearchDisplayValue(knownSupplier); }
      var slowTimer;

      try {
        if (shouldCloseInvoiceCreateOnSupplierChange) {
          closeCreateInvoicePanel();
        }

        state.supplierId = supplierId;
        state.supplier = null;
        state.supplierActivityLoading = { invoices: false, payments: false };
        state.supplierActivityRequested = { invoices: false };
        state.supplierActivityLoaded = { invoices: false, payments: false };
        state.supplierActivityPages = {};
        state.supplierActivityRequests = {};
        state.supplierActivityNeedsRefresh = false;
        state.supplierActivityErrors = {};
        state.supplierInvoices = [];
        state.supplierPayments = [];
        renderAll();
        if (global.document && elements.searchPanel && elements.searchPanel.contains(global.document.activeElement) && elements.changeSupplier) {
          elements.changeSupplier.focus({ preventScroll: true });
        }
        if (global.setTimeout) {
          slowTimer = global.setTimeout(function () {
            if (isCurrentWorkspace() && state.supplierLoad.isLoading) {
              state.supplierLoad.slow = true;
              renderAll();
            }
          }, 6000);
        }
        var supplierRecord = await crm.getRecord(MODULES.suppliers, supplierId);
        if (!isCurrentWorkspace()) { return; }
        state.supplier = supplierRecord;

        if (!state.supplier) {
          throw new Error("Supplier not found in CRM.");
        }

        cacheSupplierLookup(state.supplier);
        state.supplierLoad.isLoading = false;
        state.supplierLoad.record = state.supplier;
        if (revision === searchRevision) { elements.supplierSearch.value = getSupplierSearchDisplayValue(state.supplier); }
        state.supplierInfoTab = "financial";
        state.supplierActivityTab = "invoices";
        state.supplierInvoices = [];
        state.supplierPayments = [];
        state.invoiceLinesByInvoiceId = {};
        state.invoiceLineLoadingId = "";
        if (!state.invoiceCreation.isOpen || !state.invoiceCreation.standalone) {
          resetInvoiceCreateSettlementState();
          resetInvoiceCreateFormAfterCreate();
          applyInvoiceCreateSupplierTaxDefaults();
        }

        renderAll();

        if (deps.onSupplierActivityReady) { deps.onSupplierActivityReady(); }
        if (state.invoiceCreation.isOpen && !state.invoiceCreation.standalone && !shouldCloseInvoiceCreateOnSupplierChange) {
          await reloadInvoiceCreateSettlements();
        }

        renderAll();
      } catch (error) {
        if (!isCurrentWorkspace()) { return; }
        debugError("loadSupplierWorkspace failed", error, {
          supplierId: supplierId
        });
        state.supplier = null;
        state.supplierLoad.isLoading = false;
        state.supplierLoad.error = "Could not load supplier data. Try again.";
        state.supplierInvoices = [];
        state.supplierPayments = [];
        state.supplierInfoTab = "financial";
        state.supplierActivityLoading = {};
        if (!state.invoiceCreation.standalone) {
          state.invoiceCreation.isOpen = false;
          resetInvoiceCreateSettlementState();
        }
        renderAll();
        if (revision === searchRevision) { renderer.showError(error.message || "Could not load the supplier workspace."); }
      } finally {
        if (slowTimer && global.clearTimeout) { global.clearTimeout(slowTimer); }
      }
    }

    function clearSupplierWorkspace(options) {
      workspaceRevision += 1;
      searchRevision += 1;
      clearSearchMessages();

      state.supplier = null;
      state.supplierId = "";
      state.supplierLoad = null;
      state.supplierSearchOpen = true;
      state.supplierInvoices = [];
      state.supplierPayments = [];
      state.supplierInfoTab = "financial";
      state.supplierActivityTab = "invoices";
      state.supplierActivityLoading = {};
      state.supplierActivityErrors = {};
      state.supplierActivityLoaded = {};
      state.supplierActivityRequested = {};
      state.supplierActivityRequests = {};
      state.invoiceCreation.isOpen = false;
      state.invoiceLinesByInvoiceId = {};
      state.invoiceLineLoadingId = "";
      resetInvoiceCreateSettlementState();
      resetInvoiceCreateFormAfterCreate();
      elements.supplierSearch.value = "";
      renderer.hideSearchResults();
      renderAll();
    }

    function onCloseSupplierWorkspaceClick() {
      renderer.showError("");
      clearSupplierWorkspace();
      if (elements.supplierSearch.focus) { elements.supplierSearch.focus(); }
    }

    return {
      searchSuppliers: searchSuppliers,
      getSearchDisplayValue: getSupplierSearchDisplayValue,
      bootstrapRecentSuppliers: bootstrapRecentSuppliers,
      cacheSupplierLookup: cacheSupplierLookup,
      onLoadSupplierClick: onLoadSupplierClick,
      loadSupplierWorkspace: loadSupplierWorkspace,
      clearSupplierWorkspace: clearSupplierWorkspace,
      onCloseSupplierWorkspaceClick: onCloseSupplierWorkspaceClick
    };
  };
}(window));
