(function (global) {
  "use strict";
  var ns = global.AccountingManagerApp, $ = function (id) { return document.getElementById("card-purchase-" + id); };
  var gross = $("amount"), net = $("net"), vat = $("vat"), reviewed = $("vat-reviewed"), enabled = $("additional-enabled");
  var extraNet = $("additional-net"), extraVat = $("additional-vat"), extraReviewed = $("additional-reviewed");
  var baseSource = "gross";
  function round(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
  function read() {
    return {amount:gross.value, net:net.value, vat:vat.value, vatReviewed:reviewed.checked,
      additionalVatEnabled:enabled.checked, additionalNet:extraNet.value,
      additionalVat:extraVat.value, additionalVatReviewed:extraReviewed.checked};
  }
  function refresh() {
    var rate = Number(vat.value), base = Number(net.value), amount = Number(gross.value);
    if (baseSource === "net") { gross.value = round(base * (1 + rate / 100)).toFixed(2); }
    else { net.value = round(amount / (1 + rate / 100)).toFixed(2); }
    $("additional-fields").hidden = !enabled.checked;
    $("additional-gross").value = enabled.checked ? round(Number(extraNet.value) * (1 + Number(extraVat.value) / 100)).toFixed(2) : "";
    try {
      var values = Object.assign(read(), {vatReviewed:true, additionalVatReviewed:true});
      if (baseSource === "gross") { delete values.net; }
      var taxes = ns.cardInvoiceTaxes(values);
      $("tax-summary").innerHTML = '<span class="card-invoice-vat-total">Total VAT <strong>' +
        (taxes.VAT_Amount + taxes.Additional_VAT_Amount).toFixed(2) + '</strong></span>' +
        '<span class="card-invoice-grand-total">Invoice total <strong>' + taxes.Total_Payable_Amount.toFixed(2) + '</strong></span>';
    } catch (error) { $("tax-summary").textContent = error.message; }
  }
  gross.addEventListener("input", function () { baseSource = "gross"; reviewed.checked = false; refresh(); });
  net.addEventListener("input", function () { baseSource = "net"; reviewed.checked = false; refresh(); });
  vat.addEventListener("input", function () { reviewed.checked = false; refresh(); });
  [extraNet, extraVat].forEach(function (field) { field.addEventListener("input", function () { extraReviewed.checked = false; refresh(); }); });
  enabled.addEventListener("change", function () { extraReviewed.checked = false; refresh(); });
  ns.cardInvoiceTaxForm = {read:function () {
    var input = read();
    // A rounded base derived from a gross amount need not reproduce that gross at high rates.
    if (baseSource === "gross") { delete input.net; }
    return input;
  }, refresh:refresh, reset:function () {
    baseSource = "gross"; reviewed.checked = false; enabled.checked = false;
    extraNet.value = ""; extraVat.value = "0"; extraReviewed.checked = false; refresh();
  }};
})(window);
