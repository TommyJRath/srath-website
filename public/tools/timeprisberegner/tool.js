// Timeprisberegner: the hourly rate a Danish sole trader needs for a given take-home pay.
//
// Tax: SrathTools.danishTax in /tools/tools.js (the current year's rates, shared with "Skat til side").
(function () {
  'use strict';
  var T = window.SrathTools;
  var $ = function (id) { return document.getElementById(id); };

  var tax = T.danishTax;

  /** The profit that leaves exactly `net` after tax (binary search; take-home rises with profit). */
  function profitFor(net, k, c) {
    var lo = 0, hi = 20000000;
    for (var i = 0; i < 80; i++) {
      var mid = (lo + hi) / 2;
      if (mid - tax(mid, k, c).total < net) lo = mid; else hi = mid;
    }
    return hi;
  }

  var fields = ['tp-net', 'tp-exp', 'tp-hours', 'tp-weeks', 'tp-sick', 'tp-share', 'tp-kom', 'tp-kirke'];

  function read(id, min, max) {
    var el = $(id);
    var n = T.parseNumber(el.value);
    var ok = !isNaN(n) && n >= min && n <= max;
    el.setAttribute('aria-invalid', ok ? 'false' : 'true');
    return ok ? n : NaN;
  }

  function kr(n) { return T.formatKr(n, 0); }

  function update() {
    var net = read('tp-net', 0, 2000000);
    var exp = read('tp-exp', 0, 100000000);
    var hours = read('tp-hours', 1, 100);
    var weeks = read('tp-weeks', 0, 40);
    var sick = read('tp-sick', 0, 100);
    var share = read('tp-share', 1, 100);
    var k = read('tp-kom', 0, 40);
    var c = read('tp-kirke', 0, 3);
    var values = [net, exp, hours, weeks, sick, share, k, c];
    var err = $('tp-error');
    if (values.some(isNaN)) {
      err.hidden = false;
      err.textContent = T.t('Tjek de røde felter: skriv et tal i hvert felt (fakturerbar andel 1–100 %, kommuneskat 0–40 %, kirkeskat 0–3 %).', 'Check the red fields: type a number in each (billable share 1–100 %, municipal tax 0–40 %, church tax 0–3 %).');
      return;
    }
    k /= 100; c /= 100;
    var workHours = (52 - weeks) * hours - sick * (hours / 5);
    var billable = workHours * share / 100;
    if (billable <= 0) {
      err.hidden = false;
      err.textContent = T.t('Med de tal er der ingen timer tilbage at fakturere.', 'With those numbers there are no hours left to bill.');
      return;
    }
    err.hidden = true;

    var netYear = net * 12;
    var profit = profitFor(netYear, k, c);
    var t = tax(profit, k, c);
    var revenue = profit + exp;
    var rate = revenue / billable;

    $('tp-rate').textContent = T.formatKr(Math.ceil(rate), 0);
    $('tp-rate-inc').textContent = T.t('uden moms · ', 'without VAT · ') + T.formatKr(Math.ceil(rate) * 1.25, 0) + T.t(' med 25 % moms', ' with 25 % VAT');
    $('tp-billable').textContent = T.formatNumber(billable, 0) + T.t(' timer', ' hours');
    $('tp-revenue').textContent = kr(revenue);
    $('tp-r-exp').textContent = kr(exp);
    $('tp-profit').textContent = kr(profit);
    $('tp-am').textContent = kr(t.am);
    $('tp-bund').textContent = kr(t.bund);
    $('tp-kom-label').textContent = T.t('Kommuneskat ', 'Municipal tax ') + T.formatNumber(k * 100, 2).replace(/[,.]?0+$/, '') + ' %';
    $('tp-bund-label').textContent = T.t('Bundskat ', 'Bottom tax ') + T.formatNumber(12.01, 2) + ' %';
    $('tp-komskat').textContent = kr(t.kom);
    $('tp-kirkeskat').textContent = kr(t.kirke);
    $('tp-row-kirke').hidden = t.kirke < 0.5;
    $('tp-mellem').textContent = kr(t.mellem);
    $('tp-row-mellem').hidden = t.mellem < 0.5;
    $('tp-top').textContent = kr(t.top);
    $('tp-row-top').hidden = t.top < 0.5;
    $('tp-tax').textContent = kr(t.total);
    $('tp-taxpct').textContent = profit > 0 ? '· ' + T.formatNumber(t.total / profit * 100, 1) + T.t(' % af overskuddet', ' % of the profit') : '';
    $('tp-netyear').textContent = kr(profit - t.total);

    var bars = $('tp-bar').children;
    var parts = [profit - t.total, t.total, exp];
    parts.forEach(function (v, i) { bars[i].style.width = (revenue > 0 ? v / revenue * 100 : 0) + '%'; });
  }

  function note() {
    var allowance = T.formatNumber(T.taxRates.persfradrag), employment = T.formatNumber(T.taxRates.beskMax);
    $('tp-note').textContent = T.t(
      'Skøn efter Skattestyrelsens satser for ' + T.TAX_YEAR + ' for en enkeltmandsvirksomhed uden virksomhedsordning, med personfradrag (' + allowance + ' kr.) og beskæftigelsesfradrag (12,75 %, højst ' + employment + ' kr.). Uden pension, kapitalindkomst og andre fradrag.',
      'An estimate using the Danish Tax Agency’s ' + T.TAX_YEAR + ' rates for a sole proprietorship outside the business tax scheme, with the personal allowance (' + allowance + ' kr.) and the employment allowance (12.75 %, at most ' + employment + ' kr.). Without pension, capital income and other deductions.'
    );
  }

  fields.forEach(function (id) { $(id).addEventListener('input', update); });
  T.onLang(function () { note(); update(); });
  note();
  update();
})();
