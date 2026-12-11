from pathlib import Path
p=Path('app/widget.html'); s=p.read_text(encoding='utf-8')
start=s.index('<div class="calculation-line">'); end=s.index('<p id="invoice-create-calculation-warning"',start)
svg=lambda path,cls='': '<svg class="'+cls+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>'
s=s[:start]+'''<div class="calculation-line"><button id="invoice-create-calculation-toggle" type="button" class="calculation-toggle" aria-expanded="false" aria-controls="invoice-create-calculation-details">'''+svg('<path d="m9 5 7 7-7 7"/>','calculation-chevron')+'''<span id="invoice-create-calculation-summary">Calculation status</span><span id="invoice-create-calculation-count" class="calculation-badge">0</span></button><button id="invoice-create-calculation-refresh" class="button secondary icon-button" type="button" title="Check calculation status" aria-label="Check calculation status">'''+svg('<path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/>')+'''</button></div><div class="calculation-check-line"><span id="invoice-create-calculation-checked" role="status"></span><span class="calculation-help"><button type="button" aria-label="About calculation checks" aria-describedby="invoice-create-calculation-help">i</button><span id="invoice-create-calculation-help" role="tooltip"></span></span></div><div id="invoice-create-calculation-details" hidden><div id="invoice-create-calculation-rows" class="settlement-calculation-rows" tabindex="0" role="region" aria-label="Booking calculation status"></div></div>'''+s[end:]; p.write_text(s,encoding='utf-8')
p=Path('app/scripts/invoice-create.js');s=p.read_text(encoding='utf-8');start=s.index('      var failed = rows.some',s.index('function renderCalculationStatus'));end=s.index('      var selectedPending',start)
s=s[:start]+'''      var unknown = !!calculationView.error;
      var host = elements.invoiceCreateCalculation;
      var toggle = host.querySelector('#invoice-create-calculation-toggle');
      var details = host.querySelector('#invoice-create-calculation-details');
      toggle.onclick = function () {
        details.hidden = !details.hidden;
        toggle.setAttribute('aria-expanded', String(!details.hidden));
      };
      var count = host.querySelector('#invoice-create-calculation-count');
      count.textContent = affected.length;
      count.setAttribute('aria-label', affected.length + ' bookings need attention');
      count.dataset.tone = unknown ? 'error' : affected.length ? 'warning' : 'neutral';
      elements.invoiceCreateCalculationSummary.textContent = 'Calculation status';
      elements.invoiceCreateCalculationChecked.textContent = calculationView.loading ? 'Checking status…' :
        'Last checked: ' + (calculationView.checkedAt ? new Date(calculationView.checkedAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : 'Not checked');
      host.querySelector('#invoice-create-calculation-help').textContent =
        (calculationView.checkedAt ? 'Last checked: ' + new Date(calculationView.checkedAt).toLocaleString() + '. ' : '') +
        'Checks linked bookings every 30 seconds. An empty queue does not guarantee that all source data is current.';
      elements.invoiceCreateCalculationRefresh.classList.toggle('is-checking', calculationView.loading);
      elements.invoiceCreateCalculationRefresh.setAttribute('aria-busy', String(calculationView.loading));
''' +s[end:]
start=s.index('      var markup = rows.slice()',start);end=s.index('\n    }',start)
s=s[:start]+'''      var spinner = '<span class="calculation-spinner" aria-hidden="true"></span>';
      var openTechnical = Array.from(elements.invoiceCreateCalculationRows.querySelectorAll('details[open]')).map(function (node) { return node.dataset.booking; });
      var markup = rows.slice().sort(function (a, b) { return Number(a.status === "idle") - Number(b.status === "idle"); }).map(function (row) {
        var recovering = row.bookingId === calculationRetrying;
        var running = row.status === 'running' || recovering;
        var label = recovering ? 'Recovering' : row.status === 'running' ? 'Calculating' : row.status === 'unconfirmed' ? 'Unconfirmed' : row.status === 'failed' ? 'Failed' : row.status === 'pending' ? row.onHold ? 'On hold' : 'Pending' : 'No pending work';
        var description = recovering ? 'Recovery is in progress.' : row.status === 'running' ? 'A calculation is in progress.' : row.status === 'unconfirmed' ? 'The previous calculation ended without confirmed completion.' : row.status === 'failed' ? 'Calculation failed. Review the details before retrying.' : row.status === 'pending' ? row.onHold ? 'Calculation is on hold.' : 'Waiting for calculation.' : 'No pending calculation was found.';
        var ref = state.indexes && state.indexes.mfspByBookingId && state.indexes.mfspByBookingId[row.bookingId];
        var name = ref || (row.label !== row.bookingId ? row.label : 'Booking');
        var technical = 'Booking ID: ' + row.bookingId + (row.error ? '\\n' + row.error : '') + (row.recovery ? '\\n' + row.recovery.message : '');
        return '<article class="settlement-calculation-row" data-booking="' + escape(row.bookingId) + '"><div class="calculation-card-heading"><strong>' + escape(name) + '</strong><span class="calculation-badge" data-tone="' + (row.status === 'failed' ? 'error' : row.status === 'unconfirmed' || row.status === 'pending' ? 'warning' : 'neutral') + '">' + (running ? spinner : '') + escape(label) + '</span></div>' +
          '<p>' + escape(description) + '</p><dl class="calculation-metadata"><div><dt>Last calculation update</dt><dd>' + escape(row.lastCalculated ? new Date(row.lastCalculated).toLocaleString() : 'Unavailable') + '</dd></div>' +
          (row.nextRunAt && row.status === 'pending' && !row.onHold ? '<div><dt>Next attempt eligible</dt><dd>' + escape(new Date(row.nextRunAt).toLocaleString()) + '</dd></div>' : '') + '</dl>' +
          (row.recovery && !recovering ? '<p class="calculation-recovery-result" data-status="' + escape(row.recovery.status) + '" role="status">' + (row.recovery.status === 'error' ? 'Recovery could not be confirmed. See technical details.' : escape(row.recovery.message)) + '</p>' : '') +
          '<details class="calculation-technical" data-booking="' + escape(row.bookingId) + '"' + (openTechnical.indexOf(row.bookingId) !== -1 ? ' open' : '') + '><summary>Technical details</summary><pre>' + escape(technical) + '</pre></details>' +
          (row.canRetry || recovering ? '<button type="button" class="button secondary calculation-recover" data-calculation-retry="' + escape(row.bookingId) + '"' + ((calculationRetrying || state.isLoading || submitInProgress) ? ' disabled' : '') + '>' + (recovering ? spinner + 'Recovering…' : 'Recover calculation') + '</button>' : '') + '</article>';
      }).join('');
      if (unknown) { markup = '<p role="alert">Calculation status unavailable.</p><details class="calculation-technical"><summary>Technical details</summary><pre>' + escape(calculationView.error) + '</pre></details>' + markup; }
      else if (!rows.length && !calculationView.loading) { markup = '<p>No linked bookings found.</p>'; }
      renderStableMarkup(elements.invoiceCreateCalculationRows, markup);
''' +s[end:]
# Keep the current control's spinner/text when preserving keyboard focus across a render.
s=s.replace('active.disabled = replacement.disabled;', 'active.disabled = replacement.disabled;\n          if (active.tagName === "BUTTON") { active.innerHTML = replacement.innerHTML; }')
p.write_text(s,encoding='utf-8')
