(function (global) {
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  var tables = {};
  var storageKey = "accounting-manager.table-columns.v1";
  var dialog = null;
  var dragCleanup = null;

  function readPreferences() {
    try { return JSON.parse(global.localStorage.getItem(storageKey) || "{}"); } catch (error) { return {}; }
  }

  function writePreferences() {
    var preferences = readPreferences();
    Object.keys(tables).forEach(function (key) { preferences[key] = { order: tables[key].order.slice(), visible: tables[key].visible.slice(), widths: tables[key].widths || {} }; });
    global.localStorage.setItem(storageKey, JSON.stringify(preferences));
  }

  function setupColumnWidths(tableKey) {
    var buttons = document.querySelectorAll('[data-table-columns-button="' + tableKey + '"]');
    Array.prototype.forEach.call(buttons, function (button) { setupTableColumnWidths(tableKey, button.closest("table")); });
  }

  function setupTableColumnWidths(tableKey, table) {
    var definition = tables[tableKey];
    if (!table || !table.getBoundingClientRect().width) { return; }
    if (table.columnWidthObserver) { table.columnWidthObserver.disconnect(); }
    var fillContainer = ["bookings", "payments", "prepayments", "prepaymentsByRequest"].indexOf(tableKey) !== -1;
    var headers = Array.prototype.slice.call(table.tHead.rows[0].cells);
    var previousGroup = table.querySelector("colgroup[data-column-widths]");
    if (previousGroup) { previousGroup.remove(); }
    table.classList.remove("has-column-widths");
    table.style.removeProperty("width");
    var widths = headers.map(function (header) {
      var key = header.getAttribute("data-resizable-column");
      var fixedWidth = Number(header.getAttribute("data-fixed-column-width"));
      if (!key && fixedWidth > 0) { return fixedWidth; }
      var saved = Number(definition.widths[key]);
      var column = definition.columns.find(function (item) { return item.key === key; });
      var width = key && Number.isFinite(saved) && saved >= 40 && saved <= 1600
        ? saved : column && column.defaultWidth || header.getBoundingClientRect().width;
      if (fillContainer && !key) { return header.classList.contains("table-columns-gear-cell") ? 42 : 40; }
      return Math.max(column && column.minWidth || 0, width);
    });
    var group = document.createElement("colgroup");
    group.setAttribute("data-column-widths", "");
    headers.forEach(function () { group.appendChild(document.createElement("col")); });
    table.insertBefore(group, table.firstChild);
    function applyWidths() {
      table.classList.add("has-column-widths");
      var total = widths.reduce(function (sum, width) { return sum + width; }, 0);
      var extra = fillContainer ? Math.max(0, table.parentElement.clientWidth - total) : 0;
      var flexible = headers.map(function (header, index) {
        var column = definition.columns.find(function (item) { return item.key === header.getAttribute("data-resizable-column"); });
        return column && column.flex ? index : -1;
      }).filter(function (index) { return index >= 0; });
      // Hidden text columns must not leave unused space either.
      if (fillContainer && !flexible.length) { flexible = headers.map(function (header, index) { return header.hasAttribute("data-resizable-column") ? index : -1; }).filter(function (index) { return index >= 0; }); }
      widths.forEach(function (width, index) { group.children[index].style.width = (width + (flexible.indexOf(index) !== -1 ? extra / flexible.length : 0)) + "px"; });
      table.style.width = total + extra + "px";
    }
    function saveWidths() {
      headers.forEach(function (header, index) {
        var key = header.getAttribute("data-resizable-column");
        if (key) { definition.widths[key] = Math.round(widths[index]); }
      });
      writePreferences();
    }
    if (Object.keys(definition.widths).length || definition.columns.some(function (column) { return column.defaultWidth; })) { applyWidths(); }
    if (fillContainer && global.ResizeObserver) {
      table.columnWidthObserver = new global.ResizeObserver(applyWidths);
      table.columnWidthObserver.observe(table.parentElement);
    }
    headers.forEach(function (header, index) {
      var key = header.getAttribute("data-resizable-column");
      if (!key) { return; }
      var previousHandle = header.querySelector(".table-column-resize-handle");
      if (previousHandle) { previousHandle.remove(); }
      var handle = document.createElement("span");
      handle.className = "table-column-resize-handle";
      handle.tabIndex = 0;
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");
      var column = definition.columns.find(function (item) { return item.key === key; });
      handle.setAttribute("aria-label", "Resize " + column.label + " column");
      handle.setAttribute("aria-valuemin", String(column.minWidth || 40));
      handle.setAttribute("aria-valuemax", "1600");
      handle.setAttribute("aria-valuenow", String(Math.round(widths[index])));
      handle.title = "Drag to resize column. Use arrow keys for fine adjustment.";
      handle.addEventListener("click", function (event) { event.stopPropagation(); });
      function resize(width) {
        widths[index] = Math.max(column.minWidth || 40, Math.min(1600, Math.round(width)));
        applyWidths();
        handle.setAttribute("aria-valuenow", String(widths[index]));
      }
      handle.addEventListener("pointerdown", function (event) {
        if (event.button !== 0) { return; }
        event.preventDefault();
        event.stopPropagation();
        var startX = event.clientX;
        var startWidth = widths[index];
        var originalWidths = widths.slice();
        handle.setPointerCapture(event.pointerId);
        table.classList.add("is-resizing-column");
        function move(moveEvent) { resize(startWidth + moveEvent.clientX - startX); }
        function finish(endEvent) {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", finish);
          handle.removeEventListener("pointercancel", finish);
          table.classList.remove("is-resizing-column");
          if (endEvent.type === "pointercancel") {
            widths = originalWidths;
            applyWidths();
            handle.setAttribute("aria-valuenow", String(Math.round(widths[index])));
          }
          else { saveWidths(); }
          if (handle.hasPointerCapture(event.pointerId)) { handle.releasePointerCapture(event.pointerId); }
        }
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", finish);
        handle.addEventListener("pointercancel", finish);
      });
      handle.addEventListener("keydown", function (event) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") { return; }
        event.preventDefault();
        event.stopPropagation();
        resize(widths[index] + (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 25 : 5));
        saveWidths();
      });
      header.appendChild(handle);
    });
  }

  function normalizeOrder(definition, order) {
    var valid = definition.columns.map(function (column) { return column.key; });
    var selected = (order || []).filter(function (key) { return valid.indexOf(key) !== -1; });
    valid.forEach(function (key) { if (selected.indexOf(key) === -1) { selected.push(key); } });
    return selected;
  }

  function closeDialog() {
    if (dragCleanup) dragCleanup(true);
    if (dialog && dialog.parentNode) { dialog.parentNode.removeChild(dialog); }
    dialog = null;
  }

  function renderDialog(tableKey) {
    var definition = tables[tableKey];
    if (!definition) { return; }
    var labels = {};
    definition.columns.forEach(function (column) { labels[column.key] = column.label; });
    var draft = definition.order.slice();
    var visible = definition.visible.slice();
    var originalVisible = definition.visible.slice();
    var originalOrder = definition.order.slice();
    closeDialog();
    dialog = document.createElement("div");
    dialog.className = "table-column-config-backdrop";
    dialog.innerHTML = '<section class="table-column-config-modal" role="dialog" aria-modal="true" aria-labelledby="table-column-config-title">' +
      '<header><h2 id="table-column-config-title">Edit columns</h2><button type="button" class="widget-popup-close table-column-config-close" aria-label="Close" title="Close">&times;</button></header>' +
      '<p>Drag a column to change its order. Use the eye to show or hide it.</p>' +
      '<div class="table-column-config-list"></div>' +
      '<footer><button type="button" class="button secondary" data-column-config-cancel>Cancel</button><button type="button" class="button primary" data-column-config-save>Save</button></footer></section>';
    document.body.appendChild(dialog);
    var list = dialog.querySelector(".table-column-config-list");
    function repaint() {
      list.innerHTML = draft.map(function (key) {
        var isVisible = visible.indexOf(key) !== -1;
        var icon = isVisible
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/></svg>'
          : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-5 9.5-5c1.2 0 2.3.2 3.3.6M21.5 12s-3.5 5-9.5 5c-1.2 0-2.3-.2-3.3-.6"/><path d="m3 3 18 18M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
        return '<div class="table-column-config-row" tabindex="0" title="Drag to reorder, or use Up and Down arrow keys" data-column-key="' + key + '"><span class="table-column-drag-handle" aria-hidden="true">&#8942;&#8942;</span><strong>' + labels[key] + '</strong><button type="button" data-column-toggle="' + key + '" title="' + (isVisible ? "Hide column" : "Show column") + '" aria-label="' + (isVisible ? "Hide column" : "Show column") + '" aria-pressed="' + isVisible + '">' + icon + "</button></div>";
      }).join("");
    }
    repaint();
    dialog.addEventListener("click", function (event) {
      var toggle = event.target.closest("[data-column-toggle]");
      if (toggle) {
        var key = toggle.getAttribute("data-column-toggle");
        if (visible.indexOf(key) === -1) { visible.push(key); } else if (visible.length > 1) { visible.splice(visible.indexOf(key), 1); }
        definition.visible = draft.filter(function (columnKey) { return visible.indexOf(columnKey) !== -1; });
        definition.onChange();
        repaint();
        return;
      }
      if (event.target === dialog || event.target.closest(".table-column-config-close") || event.target.closest("[data-column-config-cancel]")) {
        definition.order = originalOrder;
        definition.visible = originalVisible;
        definition.onChange();
        closeDialog();
        return;
      }
      if (event.target.closest("[data-column-config-save]")) {
        definition.order = draft.slice();
        definition.visible = draft.filter(function (key) { return visible.indexOf(key) !== -1; });
        writePreferences();
        closeDialog();
        definition.onChange();
      }
    });
    list.addEventListener("keydown", function (event) {
      var row = event.target.closest('[data-column-key]');
      if (!row || event.target.closest('button') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      var index = draft.indexOf(row.getAttribute('data-column-key'));
      var next = Math.max(0, Math.min(draft.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)));
      draft.splice(next, 0, draft.splice(index, 1)[0]);
      repaint();
      list.children[next].focus();
    });
    list.addEventListener("pointerdown", function (event) {
      var row = event.target.closest('[data-column-key]');
      if (!row || event.button !== 0 || event.target.closest('button') || dragCleanup) return;
      if (event.pointerType === 'touch' && !event.target.closest('.table-column-drag-handle')) return;
      event.preventDefault();
      var originalDraft = draft.slice(), ghost = null, frame = null;
      var startX = event.clientX, startY = event.clientY, x = startX, y = startY;
      var rect = row.getBoundingClientRect(), offsetX = startX - rect.left, offsetY = startY - rect.top;
      list.setPointerCapture(event.pointerId);
      function position() {
        ghost.style.transform = 'translate3d(' + (x - offsetX) + 'px,' + (y - offsetY) + 'px,0)';
        var hit = document.elementFromPoint(x, y);
        var target = hit && hit.closest('[data-column-key]');
        if (target && target !== row && target.parentNode === list) {
          var targetRect = target.getBoundingClientRect();
          list.insertBefore(row, y < targetRect.top + targetRect.height / 2 ? target : target.nextSibling);
          draft = Array.from(list.children).map(function (item) { return item.getAttribute('data-column-key'); });
        }
      }
      function scroll() {
        if (!ghost) return;
        var bounds = list.getBoundingClientRect();
        if (x >= bounds.left && x <= bounds.right) {
          var delta = y < bounds.top + 36 ? -10 : y > bounds.bottom - 36 ? 10 : 0;
          if (delta) { list.scrollTop += delta; position(); }
        }
        frame = global.requestAnimationFrame(scroll);
      }
      function move(moveEvent) {
        x = moveEvent.clientX; y = moveEvent.clientY;
        if (!ghost && Math.hypot(x - startX, y - startY) < 4) return;
        if (!ghost) {
          ghost = row.cloneNode(true);
          ghost.classList.add('table-column-drag-ghost');
          ghost.setAttribute('aria-hidden', 'true');
          ghost.inert = true;
          ghost.removeAttribute('tabindex');
          ghost.style.width = rect.width + 'px';
          ghost.style.height = rect.height + 'px';
          dialog.appendChild(ghost);
          row.classList.add('is-drag-placeholder');
          list.classList.add('is-reordering');
          frame = global.requestAnimationFrame(scroll);
        }
        position();
      }
      function cleanup(cancelled) {
        global.cancelAnimationFrame(frame);
        list.removeEventListener('pointermove', move);
        list.removeEventListener('pointerup', finish);
        list.removeEventListener('pointercancel', cancel);
        list.removeEventListener('lostpointercapture', cancel);
        document.removeEventListener('keydown', escape);
        if (ghost) ghost.remove();
        row.classList.remove('is-drag-placeholder');
        list.classList.remove('is-reordering');
        dragCleanup = null;
        if (list.hasPointerCapture(event.pointerId)) list.releasePointerCapture(event.pointerId);
        if (cancelled) { draft = originalDraft; repaint(); }
        else row.focus({ preventScroll: true });
      }
      function finish() { cleanup(false); }
      function cancel() { cleanup(true); }
      function escape(keyEvent) { if (keyEvent.key === 'Escape') { keyEvent.preventDefault(); cancel(); } }
      dragCleanup = cleanup;
      list.addEventListener('pointermove', move);
      list.addEventListener('pointerup', finish);
      list.addEventListener('pointercancel', cancel);
      list.addEventListener('lostpointercapture', cancel);
      document.addEventListener('keydown', escape);
    });
  }

  ns.tableColumns = {
    configure: function (key, columns, onChange, defaultVisible) {
      var saved = readPreferences()[key];
      var definition = tables[key] || {};
      definition.columns = columns;
      if (!definition.initialized) {
        definition.order = normalizeOrder(definition, saved && saved.order ? saved.order : columns.map(function (column) { return column.key; }));
        var initialVisible = saved && saved.visible ? saved.visible : defaultVisible || definition.order;
        definition.visible = definition.order.filter(function (columnKey) { return initialVisible.indexOf(columnKey) !== -1; });
        definition.initialized = true;
        definition.widths = Object.assign({}, saved && saved.widths || {});
      }
      if (!definition.visible.length) { definition.visible = [definition.order[0]]; }
      definition.onChange = onChange;
      tables[key] = definition;
      if (["bookings", "tripClosure", "invoices", "payments", "cardPurchases", "prepayments", "prepaymentsByRequest"].indexOf(key) !== -1) {
        global.cancelAnimationFrame(definition.resizeFrame);
        definition.resizeFrame = global.requestAnimationFrame(function () { setupColumnWidths(key); });
      }
    },
    setVisible: function (key, visible) {
      var definition = tables[key];
      if (!definition) { return; }
      var next = definition.order.filter(function (columnKey) { return visible.indexOf(columnKey) !== -1; });
      if (!next.length) { return; }
      var previous = definition.visible;
      definition.visible = next;
      try { writePreferences(); } catch (error) { definition.visible = previous; throw error; }
      definition.onChange();
    },
    allColumns: function (key) {
      return tables[key] ? tables[key].columns.map(function (column) { return column.key; }) : [];
    },
    refreshWidths: function (key) {
      var definition = tables[key];
      if (!definition) { return; }
      global.cancelAnimationFrame(definition.resizeFrame);
      definition.resizeFrame = global.requestAnimationFrame(function () { setupColumnWidths(key); });
    },
    resizableHeader: function (key, html) {
      return html.replace("<th", '<th data-resizable-column="' + key + '"');
    },
    visibleOrder: function (key) {
      var definition = tables[key];
      return definition ? definition.order.filter(function (columnKey) { return definition.visible.indexOf(columnKey) !== -1; }) : [];
    },
    button: function (key) {
      return '<button class="table-columns-button" type="button" data-table-columns-button="' + key + '" title="Edit columns" aria-label="Edit columns">&#9881;</button>';
    }
  };
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-table-columns-button]");
    if (button) { renderDialog(button.getAttribute("data-table-columns-button")); }
  });
}(window));
