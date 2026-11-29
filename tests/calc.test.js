'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const calc = require('../calc.js');

const euro = (n) => Math.round(n);
const pct2 = (ratio) => Math.round(ratio * 10000) / 100;

function approx(actual, expected, eps, label) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    (label || 'value') + ': ' + actual + ' ≠ ' + expected + ' (±' + eps + ')'
  );
}

/* Kontrollfall: Standardwerte, abgeglichen mit der üblichen Beispielrechnung
   Kaufpreis 200.000 €, Kaltmiete 1.300 €, Rate 1.000 €. */
const base = calc.calculate(calc.defaultInputs());

assert.strictEqual(base.monthlyPayment, 1000);
assert.strictEqual(base.cfGrossMonthly, 300);
assert.strictEqual(base.cfGrossAnnual, 3600);
assert.strictEqual(euro(base.maintenanceMonthly), 60);
assert.strictEqual(base.maintenanceAnnual, 720);
assert.strictEqual(euro(base.vacancyMonthly), 108);
approx(base.vacancyMonthly, 1300 * 0.0833, 0.001, 'vacancy exact');
assert.strictEqual(pct2(base.netYield), 6.26);
assert.strictEqual(pct2(base.grossYield), 7.19);
assert.strictEqual(base.acquisitionCosts, 17000);
assert.strictEqual(base.totalCost, 217000);
assert.strictEqual(base.loan, 200000);
assert.strictEqual(base.equity, 17000);
assert.strictEqual(base.transferTax, 13000);
assert.strictEqual(base.notary, 3000);
assert.strictEqual(base.landRegister, 1000);
assert.strictEqual(base.broker, 0);
assert.strictEqual(euro(base.interestYear), 7926);
assert.strictEqual(euro(base.principalYear), 4074);
assert.strictEqual(euro(base.remainingDebt), 150917);
assert.strictEqual(euro(base.afaYear), 3993);
assert.strictEqual(euro(base.taxableProfitYear), 3681);
assert.strictEqual(euro(base.taxYear), 1546);
assert.strictEqual(euro(base.cfNetAnnual), 34);
approx(base.cfNetMonthly * 12, base.cfNetAnnual, 0.001, 'month times 12');
approx(base.priceFactor, 12.8205128, 0.0001, 'factor');
approx(base.interestYear + base.principalYear, base.annualPayment, 0.02, 'annuity split');

/* Rücklagen sind keine Werbungskosten. */
const withHigherReserve = calc.calculate(Object.assign(calc.defaultInputs(), { vacancyRate: 20 }));
approx(withHigherReserve.taxableProfitYear, base.taxableProfitYear, 0.001, 'vacancy not deductible');
assert.ok(withHigherReserve.cfNetAnnual < base.cfNetAnnual);

/* Laufende nicht umlagefähige Kosten mindern Cashflow und Gewinn. */
const withOps = calc.calculate(Object.assign(calc.defaultInputs(), { operatingMonthly: 100 }));
assert.strictEqual(withOps.cfGrossMonthly, 200);
approx(base.taxableProfitYear - withOps.taxableProfitYear, 1200, 0.01, 'ops deductible');

/* AfA-Sätze an den Jahresgrenzen. */
assert.strictEqual(calc.afaLinear(1924).rate, 0.025);
assert.strictEqual(calc.afaLinear(1925).rate, 0.02);
assert.strictEqual(calc.afaLinear(2022).rate, 0.02);
assert.strictEqual(calc.afaLinear(2023).rate, 0.03);

const neo = calc.calculate(Object.assign(calc.defaultInputs(), { yearBuilt: 2024, degressiveAfa: false }));
assert.strictEqual(neo.afaRate, 0.03);
const neoDeg = calc.calculate(Object.assign(calc.defaultInputs(), { yearBuilt: 2024, degressiveAfa: true }));
assert.strictEqual(neoDeg.afaRate, 0.05);
assert.ok(neoDeg.afaBuildingYear > neo.afaBuildingYear);

const oldFlag = calc.calculate(Object.assign(calc.defaultInputs(), { yearBuilt: 1990, degressiveAfa: true }));
assert.strictEqual(oldFlag.afaRate, 0.02);
assert.ok(oldFlag.warnings.some((w) => w.indexOf('Degressive') !== -1));

/* Eigener AfA-Satz bleibt bei späterer Baujahränderung stehen. */
const customAfa = calc.calculate(Object.assign(calc.defaultInputs(), {
  afaRateFollowsYear: false,
  afaRatePercent: 4,
}));
assert.strictEqual(customAfa.afaRate, 0.04);
assert.ok(customAfa.afaBuildingYear > base.afaBuildingYear);
assert.ok(customAfa.taxableProfitYear < base.taxableProfitYear);
const customAfterYearChange = calc.calculate(Object.assign(calc.defaultInputs(), {
  afaRateFollowsYear: false,
  afaRatePercent: 4,
  yearBuilt: 2024,
}));
assert.strictEqual(customAfterYearChange.afaRate, 0.04);
assert.strictEqual(customAfterYearChange.suggestedAfaPercent, 3);
const backToSuggestion = calc.calculate(Object.assign(calc.defaultInputs(), {
  afaRateFollowsYear: true,
  afaRatePercent: 4,
  yearBuilt: 2024,
}));
assert.strictEqual(backToSuggestion.afaRate, 0.03);
const customAndDegressive = calc.calculate(Object.assign(calc.defaultInputs(), {
  yearBuilt: 2024,
  afaRateFollowsYear: false,
  afaRatePercent: 4,
  degressiveAfa: true,
}));
assert.strictEqual(customAndDegressive.afaRate, 0.05);
assert.strictEqual(customAndDegressive.linearAfaPercent, 4);
const legacyYear = calc.calculate({ yearBuilt: 1924, purchasePrice: 200000, coldRent: 1300 });
assert.strictEqual(legacyYear.afaRate, 0.025);
assert.strictEqual(legacyYear.afaRateFollowsYear, true);

/* Gewinn nach Steuern: Vorsteuergewinn minus Steuer, ohne Tilgung. */
approx(base.profitBeforeTaxYear, base.taxableProfitYear, 0.001, 'before tax is taxable profit');
approx(base.profitAfterTaxYear, base.taxableProfitYear - base.taxYear, 0.001, 'after tax');
approx(base.profitAfterTaxMonthly * 12, base.profitAfterTaxYear, 0.001, 'after tax month');
approx(base.profitBeforeTaxMonthly * 12, base.profitBeforeTaxYear, 0.001, 'before tax month');
assert.ok(Math.abs(base.profitAfterTaxYear - base.cfNetAnnual) > 100);
assert.ok(base.profitAfterTaxYear > 0);
const loss = calc.calculate(Object.assign(calc.defaultInputs(), { coldRent: 100 }));
assert.ok(loss.taxableProfitYear < 0);
assert.ok(loss.taxYear < 0);
approx(loss.profitAfterTaxYear, loss.taxableProfitYear - loss.taxYear, 0.01, 'loss after refund');
assert.ok(loss.profitAfterTaxYear > loss.taxableProfitYear);

/* Küche: 10 Jahre AfA, nicht in der Grunderwerbsteuer. */
const kitchen = calc.calculate(Object.assign(calc.defaultInputs(), { kitchenPrice: 10000 }));
assert.strictEqual(kitchen.transferTax, base.transferTax);
assert.strictEqual(kitchen.afaKitchenYear, 1000);
assert.strictEqual(kitchen.loan, base.loan);
assert.ok(kitchen.cashInvested > base.cashInvested);

/* Garage erhöht die Bemessung der Nebenkosten und die Miete. */
const garage = calc.calculate(Object.assign(calc.defaultInputs(), { garagePrice: 10000, garageRent: 50 }));
assert.ok(garage.transferTax > base.transferTax);
assert.strictEqual(garage.rentMonthly, 1350);
assert.ok(garage.loan > base.loan);

/* Renovierung als Erhaltungsaufwand: Steuer sinkt, Jahr 1 trägt die Ausgabe. */
const reno = calc.calculate(Object.assign(calc.defaultInputs(), { renovation: 10000, renovationMode: 'expense' }));
approx(base.runningTax - reno.runningTax, 0, 0.01, 'running tax ignores one-off');
approx(reno.renovationTaxShield, 4200, 0.01, 'tax shield');
approx(base.cfNetAnnual - reno.cfYear1Annual, 10000 - 4200, 0.05, 'year-1 cash');

const bigReno = calc.calculate(Object.assign(calc.defaultInputs(), { renovation: 40000, renovationMode: 'expense' }));
assert.ok(bigReno.warnings.some((w) => w.indexOf('15 %') !== -1));

const capped = calc.calculate(Object.assign(calc.defaultInputs(), { renovation: 10000, renovationMode: 'capitalize' }));
assert.ok(capped.afaBase > base.afaBase);
approx(capped.cfYear1Annual, capped.cfNetAnnual, 0.01, 'capitalize has no extra cash line');

/* Szenarien mit den Standardwerten. */
assert.strictEqual(base.rentScenarios[1].label, '+5 %');
assert.strictEqual(base.rentScenarios[1].cfGrossMonthly, 365);
assert.strictEqual(base.priceScenarios[1].label, '−5 %');
assert.strictEqual(base.priceScenarios[1].purchasePrice, 190000);
assert.strictEqual(base.priceScenarios[1].cfGrossMonthly, 350);
assert.strictEqual(base.priceScenarios[4].cfGrossMonthly, 500);
assert.ok(base.rentScenarios[2].netYield > base.netYield);
assert.ok(base.priceScenarios[2].netYield > base.netYield);

/* Eigenkapital festgehalten: Preisnachlass tilgt das Darlehen nicht automatisch auf den Kaufpreis. */
const fixedEquity = calc.calculate(Object.assign(calc.defaultInputs(), {
  equityFollowsCosts: false,
  equity: 50000,
}));
assert.strictEqual(fixedEquity.loan, 167000);
const fixedCut = calc.calculate(Object.assign(calc.defaultInputs(), {
  equityFollowsCosts: false,
  equity: 50000,
  purchasePrice: 190000,
}));
assert.ok(Math.abs(fixedCut.loan - (fixedCut.propertyCost - 50000)) < 0.01);

/* Alle 16 Länder, aktuelle Sätze. */
const expectedRates = {
  BW: 5.0, BY: 3.5, BE: 6.0, BB: 6.5, HB: 5.5, HH: 5.5, HE: 6.0, MV: 6.0,
  NI: 5.0, NW: 6.5, RP: 5.0, SL: 6.5, SN: 5.5, ST: 5.0, SH: 6.5, TH: 5.0,
};
assert.strictEqual(calc.STATES.length, 16);
calc.STATES.forEach((state) => {
  assert.strictEqual(state.rate, expectedRates[state.id], state.name);
});
const bayern = calc.calculate(Object.assign(calc.defaultInputs(), { state: 'BY', transferTaxRate: 3.5 }));
assert.strictEqual(bayern.transferTax, 7000);
assert.strictEqual(bayern.acquisitionCosts, 11000);

/* Grunderwerbsteuer auf volle Euro abrunden. */
const odd = calc.calculate(Object.assign(calc.defaultInputs(), { purchasePrice: 100001 }));
assert.strictEqual(odd.transferTax, 6500);

/* Parser für deutsche Eingaben. */
assert.strictEqual(calc.parseNumber('200.000'), 200000);
assert.strictEqual(calc.parseNumber('1.300,50'), 1300.5);
assert.strictEqual(calc.parseNumber('8,33'), 8.33);
assert.strictEqual(calc.parseNumber('4.5'), 4.5);
assert.strictEqual(calc.parseNumber('1.300.000'), 1300000);
assert.strictEqual(calc.parseNumber(''), 0);
assert.strictEqual(calc.parseNumber('abc'), 0);

/* Migration ist nur additiv. */
const migrated = calc.migrateStore({
  schemaVersion: 2,
  futureFlag: true,
  activeId: 'a',
  objects: [{
    id: 'a',
    name: 'X',
    custom: 7,
    inputs: { purchasePrice: 1, extraKnob: 5 },
  }],
});
assert.strictEqual(migrated.schemaVersion, 2);
assert.strictEqual(migrated.futureFlag, true);
assert.strictEqual(migrated.objects.length, 1);
assert.strictEqual(migrated.objects[0].custom, 7);
assert.strictEqual(migrated.objects[0].inputs.purchasePrice, 1);
assert.strictEqual(migrated.objects[0].inputs.extraKnob, 5);
assert.strictEqual(migrated.objects[0].inputs.coldRent, 1300);
assert.strictEqual(migrated.objects[0].name, 'X');

const named = calc.migrateStore({
  objects: [
    { id: 'a', name: 'X', inputs: { purchasePrice: 1, extraKnob: 5 } },
    { id: 'b', inputs: { purchasePrice: 9 } },
    { id: 'c', name: '   ' },
    { id: 'd', name: 'Objekt 1', inputs: { coldRent: 50 } },
  ],
});
assert.strictEqual(named.objects[0].name, 'X');
assert.strictEqual(named.objects[0].inputs.purchasePrice, 1);
assert.strictEqual(named.objects[0].inputs.extraKnob, 5);
assert.strictEqual(named.objects[0].inputs.coldRent, 1300);
assert.strictEqual(named.objects[1].name, 'Objekt 2');
assert.strictEqual(named.objects[1].inputs.purchasePrice, 9);
assert.strictEqual(named.objects[2].name, 'Objekt 3');
assert.strictEqual(named.objects[3].name, 'Objekt 1');
assert.strictEqual(named.objects[3].inputs.coldRent, 50);
assert.strictEqual(calc.nextObjectName(['Objekt 1', 'Objekt 2']), 'Objekt 3');

const empty = calc.migrateStore(null);
assert.strictEqual(empty.schemaVersion, 2);
assert.strictEqual(migrated.objects[0].inputs.interestOnlyMonths, 0);

/* Ohne tilgungsfreie Monate bleiben die bekannten Werte. */
assert.strictEqual(base.interestOnlyMonths, 0);
approx(base.cfNetMonthly, 2.86, 0.005, 'netto cashflow');
approx(base.profitAfterTaxMonthly, 177.93, 0.005, 'gewinn nach steuern');

const grace = calc.calculate(Object.assign(calc.defaultInputs(), { interestOnlyMonths: 12 }));
assert.strictEqual(grace.interestOnlyMonths, 12);
assert.strictEqual(grace.monthlyPayment, 1000);
approx(grace.interestOnlyPayment, 200000 * 0.04 / 12, 0.001, 'zinsrate');
approx(grace.principalYear, 0, 0.001, 'keine tilgung im ersten jahr');
approx(grace.interestYear, 8000, 0.001, 'zins im tilgungsfreien jahr');
approx(grace.cfNetAfter, base.cfNetMonthly, 0.001, 'danach wie bisher');
approx(grace.cfGrossAfter, 300, 0.001, 'brutto danach');
assert.ok(grace.cfNetDuring > grace.cfNetAfter);
assert.ok(grace.cfGrossDuring > grace.cfGrossAfter);
assert.ok(grace.remainingDebt > base.remainingDebt);
assert.ok(grace.taxableProfitYear < base.taxableProfitYear);
assert.strictEqual(grace.principalFirstMonth, 0);
assert.deepStrictEqual(empty.objects, []);

/* Versionskonstante und relative Pfade. */
const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const swJs = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(appJs, /const VERSION = 'cf-v5'/);
assert.match(swJs, /const VERSION = 'cf-v5'/);
assert.doesNotMatch(html, /(?:src|href)=["']\//);
assert.match(html, /maximum-scale=1/);
assert.match(html, /user-scalable=no/);
assert.match(html, /apple-mobile-web-app-capable/);

const assetPaths = [...swJs.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);
assetPaths.forEach((rel) => {
  assert.ok(fs.existsSync(path.join(root, rel)), 'missing cached asset ' + rel);
});

console.log('Alle Tests bestanden.');
console.log('Kontrollfall: CF brutto', base.cfGrossMonthly, '€/Monat, Instandhaltung', base.maintenanceMonthly, '€, Mietausfall', base.vacancyMonthly.toFixed(2), '€, Nettomietrendite', pct2(base.netYield) + ' %, CF netto', base.cfNetMonthly.toFixed(2), '€/Monat /', base.cfNetAnnual.toFixed(2), '€/Jahr');
