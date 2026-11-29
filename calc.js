/* Reine Rechenlogik für den Immobilien-Cashflow.
   Keine Oberfläche, keine Speicherung. Läuft im Browser und unter Node. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CashflowCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 2;

  /** Grunderwerbsteuer 2026, Satz des Landes in dem das Grundstück liegt. */
  const STATES = [
    { id: 'BW', name: 'Baden-Württemberg', rate: 5.0 },
    { id: 'BY', name: 'Bayern', rate: 3.5 },
    { id: 'BE', name: 'Berlin', rate: 6.0 },
    { id: 'BB', name: 'Brandenburg', rate: 6.5 },
    { id: 'HB', name: 'Bremen', rate: 5.5 },
    { id: 'HH', name: 'Hamburg', rate: 5.5 },
    { id: 'HE', name: 'Hessen', rate: 6.0 },
    { id: 'MV', name: 'Mecklenburg-Vorpommern', rate: 6.0 },
    { id: 'NI', name: 'Niedersachsen', rate: 5.0 },
    { id: 'NW', name: 'Nordrhein-Westfalen', rate: 6.5 },
    { id: 'RP', name: 'Rheinland-Pfalz', rate: 5.0 },
    { id: 'SL', name: 'Saarland', rate: 6.5 },
    { id: 'SN', name: 'Sachsen', rate: 5.5 },
    { id: 'ST', name: 'Sachsen-Anhalt', rate: 5.0 },
    { id: 'SH', name: 'Schleswig-Holstein', rate: 6.5 },
    { id: 'TH', name: 'Thüringen', rate: 5.0 },
  ];

  const OBJECT_TYPES = {
    ETW: { label: 'Eigentumswohnung', land: 8, maintenance: 6 },
    MFH: { label: 'Mehrfamilienhaus', land: 18, maintenance: 9 },
    EFH: { label: 'Einfamilienhaus', land: 28, maintenance: 8 },
    DHH: { label: 'Doppelhaushälfte', land: 20, maintenance: 8 },
    RHH: { label: 'Reihenhaus', land: 15, maintenance: 8 },
  };

  function defaultInputs() {
    return {
      state: 'NW',
      transferTaxRate: 6.5,
      notaryRate: 1.5,
      landRegisterRate: 0.5,
      brokerRate: 0,
      purchasePrice: 200000,
      coldRent: 1300,
      area: 120,
      objectType: 'ETW',
      landShare: 8,
      yearBuilt: 1990,
      degressiveAfa: false,
      afaRateFollowsYear: true,
      afaRatePercent: 2,
      equity: 17000,
      equityFollowsCosts: true,
      interestRate: 4,
      initialRepayment: 2,
      fixedYears: 10,
      interestOnlyMonths: 0,
      operatingMonthly: 0,
      maintenanceMode: 'sqm',
      maintenancePerSqmYear: 6,
      maintenancePerMonth: 60,
      vacancyRate: 8.33,
      taxRate: 42,
      garageRent: 0,
      garagePrice: 0,
      kitchenPrice: 0,
      renovation: 0,
      renovationMode: 'expense',
    };
  }

  function parseNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (value == null) return 0;
    let s = String(value).trim().replace(/\s/g, '').replace(/€/g, '').replace(/%/g, '');
    if (!s) return 0;
    const hasComma = s.indexOf(',') !== -1;
    const hasDot = s.indexOf('.') !== -1;
    if (hasComma && hasDot) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (hasComma) {
      s = s.replace(',', '.');
    } else if (hasDot) {
      const parts = s.split('.');
      const thousands = parts.length > 2 || (parts.length === 2 && parts[1].length === 3);
      if (thousands) s = s.replace(/\./g, '');
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function num(value) {
    const n = typeof value === 'number' ? value : parseNumber(value);
    return Number.isFinite(n) ? n : 0;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function cents(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  /** Grunderwerbsteuer wird auf volle Euro abgerundet. */
  function floorEuro(value) {
    return Math.floor(value + 1e-8);
  }

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function afaLinear(year) {
    const y = num(year);
    if (y < 1000) return { rate: 0.02, known: false, label: '2 % (ohne Baujahr, wie ab 1925)' };
    if (y < 1925) return { rate: 0.025, known: true, label: '2,5 % (vor 1925)' };
    if (y <= 2022) return { rate: 0.02, known: true, label: '2 % (1925–2022)' };
    return { rate: 0.03, known: true, label: '3 % (ab 2023)' };
  }

  function degressiveAllowed(year) {
    const y = num(year);
    return y >= 2023 && y <= 2029;
  }

  /**
   * Annuitätendarlehen, monatliche Verzinsung.
   * Rate = Darlehen × (Sollzins + anfängliche Tilgung) / 12.
   * Zins im Monat = Restschuld × Sollzins / 12.
   */
  function amortize(loan, annualRate, monthlyPayment, months) {
    let balance = loan;
    let interestSum = 0;
    let principalSum = 0;
    const monthlyRate = annualRate / 12;
    const n = Math.max(0, Math.round(months));
    let firstInterest = 0;
    let firstPrincipal = 0;
    for (let m = 0; m < n; m += 1) {
      if (balance <= 0.0000001) {
        balance = 0;
        break;
      }
      const interest = balance * monthlyRate;
      let principal = monthlyPayment - interest;
      if (principal > balance) principal = balance;
      if (m === 0) {
        firstInterest = interest;
        firstPrincipal = principal;
      }
      interestSum += interest;
      principalSum += principal;
      balance -= principal;
      if (balance < 0.0000001) balance = 0;
    }
    return {
      balance: balance,
      interestSum: interestSum,
      principalSum: principalSum,
      firstInterest: firstInterest,
      firstPrincipal: firstPrincipal,
    };
  }

  /** Erst nur Zins, danach die normale Annuität. Die Restschuld sinkt erst nach der tilgungsfreien Zeit. */
  function scheduleWithGrace(loan, annualRate, annuityPayment, graceMonths, totalMonths) {
    const total = Math.max(0, Math.round(totalMonths));
    const grace = Math.min(Math.max(0, Math.round(graceMonths)), total);
    if (loan <= 0 || total === 0) {
      return { balance: Math.max(0, loan), interestSum: 0, principalSum: 0, firstInterest: 0, firstPrincipal: 0 };
    }
    const monthlyInterest = loan * (annualRate / 12);
    const amort = amortize(loan, annualRate, annuityPayment, total - grace);
    return {
      balance: amort.balance,
      interestSum: grace * monthlyInterest + amort.interestSum,
      principalSum: amort.principalSum,
      firstInterest: grace > 0 ? monthlyInterest : amort.firstInterest,
      firstPrincipal: grace > 0 ? 0 : amort.firstPrincipal,
    };
  }

  function calculate(raw, options) {
    const opts = options || {};
    const defaults = defaultInputs();
    const inputs = Object.assign({}, defaults, raw || {});
    const warnings = [];

    const purchasePrice = Math.max(0, num(inputs.purchasePrice));
    const garagePrice = Math.max(0, num(inputs.garagePrice));
    const garageRent = Math.max(0, num(inputs.garageRent));
    const coldRent = Math.max(0, num(inputs.coldRent));
    const realEstate = purchasePrice + garagePrice;

    const transferRate = clamp(num(inputs.transferTaxRate), 0, 100);
    const notaryRate = clamp(num(inputs.notaryRate), 0, 100);
    const landRegisterRate = clamp(num(inputs.landRegisterRate), 0, 100);
    const brokerRate = clamp(num(inputs.brokerRate), 0, 100);

    const transferTax = floorEuro(realEstate * transferRate / 100);
    const notary = cents(realEstate * notaryRate / 100);
    const landRegister = cents(realEstate * landRegisterRate / 100);
    const broker = cents(realEstate * brokerRate / 100);
    const acquisitionCosts = cents(transferTax + notary + landRegister + broker);
    const propertyCost = cents(realEstate + acquisitionCosts);

    const kitchenPrice = Math.max(0, num(inputs.kitchenPrice));
    const renovation = Math.max(0, num(inputs.renovation));
    const renovationMode = inputs.renovationMode === 'capitalize' ? 'capitalize' : 'expense';

    let equity = Math.max(0, num(inputs.equity));
    const equityFollowsCosts = !!inputs.equityFollowsCosts;
    if (equityFollowsCosts) equity = acquisitionCosts;
    if (equity > propertyCost) {
      warnings.push('Das Eigenkapital ist höher als Kaufpreis plus Nebenkosten. Es bleibt kein Darlehen übrig.');
    }
    const loan = cents(Math.max(0, propertyCost - equity));
    const cashInvested = cents(equity + kitchenPrice + renovation);
    const totalCost = cents(propertyCost + kitchenPrice + renovation);

    const interestRate = clamp(num(inputs.interestRate), 0, 100) / 100;
    const initialRepayment = clamp(num(inputs.initialRepayment), 0, 100) / 100;
    const fixedYears = clamp(num(inputs.fixedYears), 0, 50);
    const interestOnlyMonths = Math.min(600, Math.max(0, Math.round(num(inputs.interestOnlyMonths))));
    const monthlyPayment = loan > 0 ? cents(loan * (interestRate + initialRepayment) / 12) : 0;
    const annualPayment = cents(monthlyPayment * 12);
    const interestOnlyPayment = loan > 0 ? loan * interestRate / 12 : 0;

    const fixedMonths = Math.max(0, Math.round(fixedYears * 12));
    const yearOne = scheduleWithGrace(loan, interestRate, monthlyPayment, interestOnlyMonths, 12);
    const untilFix = scheduleWithGrace(loan, interestRate, monthlyPayment, interestOnlyMonths, fixedMonths);
    const annuityYear = amortize(loan, interestRate, monthlyPayment, 12);
    const interestYear = yearOne.interestSum;
    const principalYear = yearOne.principalSum;
    const remainingDebt = fixedYears > 0 ? untilFix.balance : loan;

    if (loan > 0 && monthlyPayment + 0.001 < loan * interestRate / 12) {
      warnings.push('Die Rate deckt die Zinsen nicht. Die Restschuld wächst.');
    }

    const landShare = clamp(num(inputs.landShare), 0, 100);
    const buildingShare = (100 - landShare) / 100;
    const yearBuilt = num(inputs.yearBuilt);
    const linear = afaLinear(yearBuilt);
    if (!linear.known) {
      warnings.push('Ohne Baujahr rechnen wir mit 2 % AfA, passend zu Gebäuden ab 1925.');
    }
    const allowDegressive = degressiveAllowed(yearBuilt);
    const useDegressive = allowDegressive && !!inputs.degressiveAfa;
    if (inputs.degressiveAfa && !allowDegressive) {
      warnings.push('Degressive AfA von 5 % gibt es nur für Neubauten mit Baujahr 2023 bis 2029. Es gilt der lineare Satz.');
    }
    const afaRateFollowsYear = inputs.afaRateFollowsYear !== false;
    const suggestedAfaPercent = linear.rate * 100;
    const linearAfaPercent = afaRateFollowsYear
      ? suggestedAfaPercent
      : clamp(num(inputs.afaRatePercent), 0, 100);

    let afaBase = cents((realEstate + acquisitionCosts) * buildingShare);
    const buildingBaseBeforeRenovation = afaBase;
    if (renovationMode === 'capitalize' && renovation > 0) {
      afaBase = cents(afaBase + renovation);
    }
    const afaRate = useDegressive ? 0.05 : linearAfaPercent / 100;
    const afaBuildingYear = cents(afaBase * afaRate);
    const afaKitchenYear = cents(kitchenPrice / 10);
    const afaYear = cents(afaBuildingYear + afaKitchenYear);

    if (renovationMode === 'expense' && renovation > buildingBaseBeforeRenovation * 0.15 && renovation > 0) {
      warnings.push('Die Renovierung liegt über 15 % des Gebäudeanteils. In den ersten drei Jahren nach dem Kauf verlangt das Finanzamt dann oft, den Betrag der AfA zuzuschlagen statt ihn sofort abzuziehen.');
    }

    const rentMonthly = cents(coldRent + garageRent);
    const rentAnnual = cents(rentMonthly * 12);
    const operatingMonthly = Math.max(0, num(inputs.operatingMonthly));
    const operatingAnnual = cents(operatingMonthly * 12);

    const area = Math.max(0, num(inputs.area));
    const maintenanceMode = inputs.maintenanceMode === 'month' ? 'month' : 'sqm';
    let maintenanceMonthly = 0;
    if (maintenanceMode === 'month') {
      maintenanceMonthly = Math.max(0, num(inputs.maintenancePerMonth));
    } else {
      maintenanceMonthly = Math.max(0, num(inputs.maintenancePerSqmYear)) * area / 12;
      if (area === 0 && num(inputs.maintenancePerSqmYear) > 0) {
        warnings.push('Ohne Wohnfläche ist die Instandhaltung pro Quadratmeter null. Trag die Fläche ein oder stell auf Euro pro Monat um.');
      }
    }
    const maintenanceAnnual = maintenanceMonthly * 12;

    const vacancyRate = clamp(num(inputs.vacancyRate), 0, 100);
    const vacancyMonthly = rentMonthly * vacancyRate / 100;
    const vacancyAnnual = rentAnnual * vacancyRate / 100;

    const taxRate = clamp(num(inputs.taxRate), 0, 100) / 100;
    const renovationDeduction = renovationMode === 'expense' ? renovation : 0;
    const deductibleAnnual = operatingAnnual + renovationDeduction;
    const taxableProfitYear = rentAnnual - interestYear - afaBuildingYear - afaKitchenYear - deductibleAnnual;
    const taxYear = taxableProfitYear * taxRate;
    const profitBeforeTaxYear = taxableProfitYear;
    const profitBeforeTaxMonthly = profitBeforeTaxYear / 12;
    const profitAfterTaxYear = profitBeforeTaxYear - taxYear;
    const profitAfterTaxMonthly = profitAfterTaxYear / 12;

    const runningDeductible = operatingAnnual;
    const normalInterestYear = annuityYear.interestSum;
    const runningProfit = rentAnnual - normalInterestYear - afaBuildingYear - afaKitchenYear - runningDeductible;
    const runningTax = runningProfit * taxRate;

    const cfGrossMonthly = rentMonthly - operatingMonthly - monthlyPayment;
    const cfGrossAnnual = cfGrossMonthly * 12;
    const cfNetMonthly = cfGrossMonthly - runningTax / 12 - maintenanceMonthly - vacancyMonthly;
    const cfNetAnnual = cfNetMonthly * 12;
    const graceProfitMonthly = rentMonthly - interestOnlyPayment - (afaBuildingYear + afaKitchenYear) / 12 - operatingMonthly;
    const graceTaxMonthly = graceProfitMonthly * taxRate;
    const cfGrossDuring = rentMonthly - operatingMonthly - interestOnlyPayment;
    const cfNetDuring = cfGrossDuring - graceTaxMonthly - maintenanceMonthly - vacancyMonthly;
    const renovationTaxShield = renovationMode === 'expense' ? renovation * taxRate : 0;
    const cfYear1Annual = renovationMode === 'expense'
      ? cfNetAnnual - renovation + renovationTaxShield
      : cfNetAnnual;
    const cfYear1Monthly = cfYear1Annual / 12;

    const bewirtAnnual = operatingAnnual + maintenanceAnnual + vacancyAnnual;
    const grossYield = totalCost > 0 ? rentAnnual / totalCost : null;
    const netYield = totalCost > 0 ? (rentAnnual - bewirtAnnual) / totalCost : null;
    const priceFactor = coldRent > 0 ? purchasePrice / (coldRent * 12) : null;
    const equityYield = cashInvested > 0 ? (cfNetAnnual + principalYear) / cashInvested : null;

    if (rentMonthly === 0) warnings.push('Ohne Miete gibt es keinen Cashflow und keine Mietrendite.');

    const result = {
      inputs: inputs,
      stateId: inputs.state,
      purchasePrice: purchasePrice,
      realEstate: realEstate,
      transferTax: transferTax,
      transferRate: transferRate,
      notary: notary,
      notaryRate: notaryRate,
      landRegister: landRegister,
      landRegisterRate: landRegisterRate,
      broker: broker,
      brokerRate: brokerRate,
      acquisitionCosts: acquisitionCosts,
      propertyCost: propertyCost,
      kitchenPrice: kitchenPrice,
      renovation: renovation,
      renovationMode: renovationMode,
      totalCost: totalCost,
      equity: equity,
      equityFollowsCosts: equityFollowsCosts,
      cashInvested: cashInvested,
      loan: loan,
      interestRate: interestRate,
      initialRepayment: initialRepayment,
      fixedYears: fixedYears,
      monthlyPayment: monthlyPayment,
      annualPayment: annualPayment,
      interestYear: interestYear,
      principalYear: principalYear,
      interestFirstMonth: yearOne.firstInterest,
      principalFirstMonth: yearOne.firstPrincipal,
      interestOnlyMonths: interestOnlyMonths,
      interestOnlyPayment: interestOnlyPayment,
      cfGrossDuring: cfGrossDuring,
      cfNetDuring: cfNetDuring,
      cfGrossAfter: cfGrossMonthly,
      cfNetAfter: cfNetMonthly,
      graceProfitMonthly: graceProfitMonthly,
      graceTaxMonthly: graceTaxMonthly,
      remainingDebt: remainingDebt,
      landShare: landShare,
      buildingShare: buildingShare,
      yearBuilt: yearBuilt,
      afaLinearRate: linear.rate,
      afaLinearLabel: linear.label,
      afaRateFollowsYear: afaRateFollowsYear,
      suggestedAfaPercent: suggestedAfaPercent,
      linearAfaPercent: linearAfaPercent,
      degressiveAllowed: allowDegressive,
      useDegressive: useDegressive,
      afaRate: afaRate,
      afaBase: afaBase,
      afaBuildingYear: afaBuildingYear,
      afaKitchenYear: afaKitchenYear,
      afaYear: afaYear,
      rentMonthly: rentMonthly,
      rentAnnual: rentAnnual,
      coldRent: coldRent,
      garageRent: garageRent,
      operatingMonthly: operatingMonthly,
      operatingAnnual: operatingAnnual,
      maintenanceMonthly: maintenanceMonthly,
      maintenanceAnnual: maintenanceAnnual,
      vacancyRate: vacancyRate,
      vacancyMonthly: vacancyMonthly,
      vacancyAnnual: vacancyAnnual,
      bewirtAnnual: bewirtAnnual,
      taxRate: taxRate,
      deductibleAnnual: deductibleAnnual,
      taxableProfitYear: taxableProfitYear,
      taxYear: taxYear,
      profitBeforeTaxYear: profitBeforeTaxYear,
      profitBeforeTaxMonthly: profitBeforeTaxMonthly,
      profitAfterTaxYear: profitAfterTaxYear,
      profitAfterTaxMonthly: profitAfterTaxMonthly,
      runningTax: runningTax,
      renovationTaxShield: renovationTaxShield,
      cfGrossMonthly: cfGrossMonthly,
      cfGrossAnnual: cfGrossAnnual,
      cfNetMonthly: cfNetMonthly,
      cfNetAnnual: cfNetAnnual,
      cfYear1Monthly: cfYear1Monthly,
      cfYear1Annual: cfYear1Annual,
      grossYield: grossYield,
      netYield: netYield,
      priceFactor: priceFactor,
      equityYield: equityYield,
      warnings: warnings,
    };

    if (opts.scenarios !== false) {
      result.rentScenarios = [0, 5, 10, 15, 20].map(function (pct) {
        const next = calculate(Object.assign({}, raw || {}, {
          coldRent: coldRent * (1 + pct / 100),
        }), { scenarios: false });
        return {
          pct: pct,
          label: pct === 0 ? 'Basis' : '+' + pct + ' %',
          rentMonthly: next.rentMonthly,
          cfGrossMonthly: next.cfGrossMonthly,
          cfGrossAnnual: next.cfGrossAnnual,
          cfNetMonthly: next.cfNetMonthly,
          cfNetAnnual: next.cfNetAnnual,
          netYield: next.netYield,
        };
      });
      result.priceScenarios = [0, 5, 10, 15, 20].map(function (pct) {
        const next = calculate(Object.assign({}, raw || {}, {
          purchasePrice: purchasePrice * (1 - pct / 100),
        }), { scenarios: false });
        return {
          pct: pct,
          label: pct === 0 ? 'Basis' : '−' + pct + ' %',
          purchasePrice: next.purchasePrice,
          cfGrossMonthly: next.cfGrossMonthly,
          cfGrossAnnual: next.cfGrossAnnual,
          cfNetMonthly: next.cfNetMonthly,
          cfNetAnnual: next.cfNetAnnual,
          netYield: next.netYield,
        };
      });
    }

    return result;
  }

  /**
   * Alte Speicherstände nur ergänzen. Felder, die eine neuere Version
   * geschrieben hat, bleiben stehen. Nichts wird gelöscht oder auf
   * Werkseinstellung zurückgesetzt.
   */
  function nextObjectName(names) {
    const used = {};
    (names || []).forEach(function (name) {
      const match = /^Objekt (\d+)$/.exec(String(name || '').trim());
      if (match) used[match[1]] = true;
    });
    let n = 1;
    while (used[String(n)]) n += 1;
    return 'Objekt ' + n;
  }

  function migrateStore(raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const incoming = Array.isArray(data.objects) ? data.objects : [];
    const reserved = [];
    incoming.forEach(function (obj) {
      const src = obj && typeof obj === 'object' ? obj : {};
      const name = typeof src.name === 'string' ? src.name.trim() : '';
      if (name) reserved.push(name);
    });
    const taken = reserved.slice();
    const objects = incoming.map(function (obj) {
      const src = obj && typeof obj === 'object' ? obj : {};
      const inputsSrc = src.inputs && typeof src.inputs === 'object' ? src.inputs : {};
      const inputs = Object.assign(defaultInputs(), inputsSrc);
      let name = typeof src.name === 'string' ? src.name.trim() : '';
      if (!name) {
        name = nextObjectName(taken);
        taken.push(name);
      }
      return Object.assign({}, src, {
        id: typeof src.id === 'string' && src.id ? src.id : makeId(),
        name: name,
        inputs: inputs,
        updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : new Date().toISOString(),
      });
    });
    const known = SCHEMA_VERSION;
    const incomingVersion = typeof data.schemaVersion === 'number' ? data.schemaVersion : 0;
    const next = Object.assign({}, data, {
      schemaVersion: incomingVersion > known ? incomingVersion : known,
      objects: objects,
      activeId: data.activeId || null,
    });
    if (!next.activeId || !objects.some(function (o) { return o.id === next.activeId; })) {
      next.activeId = objects.length ? objects[0].id : null;
    }
    return next;
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    STATES: STATES,
    OBJECT_TYPES: OBJECT_TYPES,
    defaultInputs: defaultInputs,
    parseNumber: parseNumber,
    calculate: calculate,
    migrateStore: migrateStore,
    nextObjectName: nextObjectName,
    makeId: makeId,
    afaLinear: afaLinear,
    cents: cents,
  };
});
