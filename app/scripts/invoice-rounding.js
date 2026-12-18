(function (global) {
  "use strict";
  var ns = global.AccountingManagerApp = global.AccountingManagerApp || {};
  function target(value, direction, decimals) {
    var scale = Math.pow(10, decimals), scaled = value * scale;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-8) { scaled = Math.round(scaled); }
    if (direction === "nearest" && Math.abs(scaled - (Math.floor(scaled) + 0.5)) < 1e-8) { scaled = Math.floor(scaled) + 0.5; }
    var rounded = Math[direction === "up" ? "ceil" : direction === "down" ? "floor" : "round"](scaled) / scale;
    return Number(rounded.toFixed(Math.max(0, decimals)));
  }
  function solve(base, current, desired, multiplier, calculate) {
    if (!(multiplier > 0) || !Number.isFinite(desired)) { return null; }
    var center = Math.round((base + (desired - current) / multiplier) * 100);
    for (var distance = 0; distance <= 200; distance++) {
      var candidates = distance ? [center - distance, center + distance] : [center];
      for (var i = 0; i < candidates.length; i++) {
        var value = candidates[i] / 100;
        if (value >= 0 && Math.abs(calculate(value) - desired) < 0.000001) { return value; }
      }
    }
    return null;
  }
  ns.invoiceRounding = { target: target, solve: solve, mount: function (anchor, options) {
    if (!anchor) { return; }
    var host = anchor.parentElement, panel = host.querySelector("[data-invoice-rounding]");
    if (!panel) {
      panel = global.document.createElement("div");
      panel.dataset.invoiceRounding = "";
      panel.className = "invoice-rounding";
      panel.innerHTML = '<button type="button" class="invoice-rounding-trigger" aria-expanded="false">Round total</button><div class="invoice-rounding-controls" popover="auto"><div class="invoice-rounding-heading">Round total<span>Choose your rounding</span></div><label>Direction<select data-direction><option value="nearest">Nearest</option><option value="up">Up</option><option value="down">Down</option></select></label><label>Round to<select data-decimals><option value="2" selected>0.01 - 2 decimals</option><option value="1">0.10 - 1 decimal</option><option value="0">1 - Whole amount</option><option value="-1">10 - Tens</option><option value="-2">100 - Hundreds</option><option value="-3">1,000 - Thousands</option></select></label><output aria-live="polite"></output><small>Adjusts the base and recalculates taxes.</small><button type="button" class="button secondary" data-apply>Apply rounding</button><small role="status" data-round-status></small></div>';
      host.appendChild(panel);
      var trigger = panel.querySelector(".invoice-rounding-trigger"), floating = panel.querySelector(".invoice-rounding-controls");
      function position() {
        var rect = trigger.getBoundingClientRect(), gap = 8, margin = 12;
        var width = Math.min(288, global.innerWidth - margin * 2);
        floating.style.width = width + "px";
        floating.style.left = Math.max(margin, Math.min(rect.right - width, global.innerWidth - width - margin)) + "px";
        var height = floating.getBoundingClientRect().height;
        floating.style.top = Math.max(margin, rect.top - height - gap >= margin ? rect.top - height - gap : Math.min(rect.bottom + gap, global.innerHeight - height - margin)) + "px";
      }
      trigger.addEventListener("click", function (event) {
        event.preventDefault();
        if (floating.matches(":popover-open")) { floating.hidePopover(); }
        else { floating.showPopover(); position(); }
      });
      floating.addEventListener("toggle", function () {
        var open = floating.matches(":popover-open");
        trigger.setAttribute("aria-expanded", String(open));
        if (open) { position(); }
      });
      global.addEventListener("resize", function () { if (floating.matches(":popover-open")) { position(); } });
      global.addEventListener("scroll", function (event) {
        if (floating.matches(":popover-open") && !floating.contains(event.target)) { position(); }
      }, true);

      function preview() {
        var config = panel.roundingOptions, desired = target(config.raw, panel.querySelector("[data-direction]").value, Number(panel.querySelector("[data-decimals]").value));
        panel.querySelector("output").textContent = config.format(desired);
        panel.querySelector("[data-round-status]").textContent = "";
        panel.desired = desired;
      }
      panel.addEventListener("change", preview);
      panel.querySelector("[data-apply]").addEventListener("click", function () {
        var applied = panel.roundingOptions.apply(panel.desired);
        panel.querySelector("[data-round-status]").textContent = applied ? "Rounding applied. Review taxes before saving." : "Enter a positive total that can be covered by the editable invoice amounts.";
      });
      panel.refreshRounding = preview;
    }
    panel.roundingOptions = options;
    panel.refreshRounding();
  }};
})(window);
