(function (global) {
  'use strict';
  var doc = global.document, scheduled = false;
  var selector = '.empty-state, .table-empty, .prepayment-no-payments, [data-prepayments-message], #ministry-register-message';
  // Use the existing batched observer for legacy loading messages too. Never
  // replace their content: renderers retain ownership of labels and controls.
  var loadingSelector = selector + ', [data-loading-state], [role="status"], p, span, button, td, .widget-loading, .supplier-context-empty, .payment-letter-contacts, .operations-file-preview-content, .supplier-accounting-info-body, [data-prepayment-workflow-title], [data-prepayment-workflow-services], [data-prepayment-workflow-settlement-summary]';
  function isLoadingMessage(text) {
    // "Saving €34.12" is a completed financial result, not a save operation.
    if (/^saving\s+(?:[€$£¥]|[+-]?\d)/i.test(text)) { return false; }
    return /^(loading|searching|refreshing|preparing|creating|saving|updating)\b/i.test(text);
  }
  function sync() {
    scheduled = false;
    doc.querySelectorAll(loadingSelector).forEach(function (node) {
      var text = node.textContent.trim();
      var busy = isLoadingMessage(text);
      // Avoid treating a container of finished content as a loading message.
      var message = !node.children.length || node.matches('.empty-state, .table-empty, [role="status"], .widget-loading');
      var nested = node.parentElement && node.parentElement.closest('[data-loading-state]');
      var kind = busy && message && !nested && node.getAttribute('role') !== 'alert'
        ? (node.matches('.empty-state, .table-empty') ? 'panel' : 'inline') : '';
      if (kind && node.getAttribute('data-loading-state') !== kind) node.setAttribute('data-loading-state', kind);
      else if (!kind && node.hasAttribute('data-loading-state')) node.removeAttribute('data-loading-state');
    });
    doc.querySelectorAll(selector).forEach(function (node) {
      var text = node.textContent.trim();
      var loading = node.classList.contains('is-loading') || node.classList.contains('operations-loading') || isLoadingMessage(text);
      var error = node.getAttribute('role') === 'alert' || node.classList.contains('is-error') || /\b(error|failed|could not|cannot|unavailable|not available)\b/i.test(text);
      var eligible = node.matches('.empty-state, .table-empty, .prepayment-no-payments') || /^(no\b|choose\b|select\b|open operations\b)/i.test(text);
      var kind = text && eligible && !loading && !error ? (/^(no\b)/i.test(text) ? 'results' : 'initial') : '';
      if (kind && node.getAttribute('data-empty-state') !== kind) node.setAttribute('data-empty-state', kind);
      else if (!kind && node.hasAttribute('data-empty-state')) node.removeAttribute('data-empty-state');
    });
  }
  new global.MutationObserver(function () {
    if (!scheduled) { scheduled = true; global.queueMicrotask(sync); }
  }).observe(doc.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['class','hidden','aria-busy']});
  sync();
})(window);
