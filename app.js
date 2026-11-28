/* VERSION bei jeder Änderung gemeinsam mit sw.js hochzählen. */
const VERSION = 'cf-v1';

(function () {
  'use strict';

  const calc = window.CashflowCalc;
  const STORAGE_KEY = 'immobilien-cashflow';

  const STEPS = [
    { key: 'state', title: 'In welchem Bundesland liegt das Objekt?', text: 'Davon hängt die Grunderwerbsteuer ab. Den Satz kannst du später noch ändern.' },
    { key: 'purchasePrice', title: 'Was kostet das Objekt?', text: 'Der Kaufpreis ohne Nebenkosten. Notar, Grundbuch und Steuer rechnet die App dazu.' },
    { key: 'coldRent', title: 'Wie hoch ist die Kaltmiete im Monat?', text: 'Nur die Miete, ohne Heiz- und Betriebskosten. Eine Garage kommt später extra dazu.' },
    { key: 'area', title: 'Wie groß ist die Wohnfläche?', text: 'Daraus schätzen wir die Instandhaltung, solange du keinen festen Betrag pro Monat setzt.' },
    { key: 'objectType', title: 'Was für ein Objekt ist es?', text: 'Der Grundstücksanteil lässt sich nicht abschreiben. Der Vorschlag hängt von der Objektart ab.' },
    { key: 'yearBuilt', title: 'Aus welchem Baujahr stammt es?', text: 'Vor 1925 sind es 2,5 % AfA, von 1925 bis 2022 sind es 2 %, ab 2023 sind es 3 %.' },
    { key: 'equity', title: 'Wie viel Eigenkapital bringst du mit?', text: 'Standard sind genau die Kaufnebenkosten. Dann entspricht das Darlehen dem Kaufpreis.' },
    { key: 'interestRate', title: 'Welchen Sollzins bietet die Bank?', text: 'Der Nominalzins pro Jahr aus dem Angebot, nicht der Effektivzins.' },
    { key: 'initialRepayment', title: 'Wie hoch ist die anfängliche Tilgung?', text: 'Üblich sind etwa 2 % im Jahr. Zusammen mit dem Zins ergibt das die monatliche Rate.' },
    { key: 'done', title: 'So sieht das erste Ergebnis aus', text: 'Rücklagen, Steuersatz und Extras stehen auf Standardwerten. Unter Erweitert änderst du jeden Posten.' },
  ];

  let store = null;
  let corrupt = false;
  let screen = 'editor';
  let pendingDelete = null;
  let lastResult = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatEuro(value) {
    if (!Number.isFinite(value)) return '–';
    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }

  function formatPercent(ratio) {
    if (!Number.isFinite(ratio)) return '–';
    return new Intl.NumberFormat('de-DE', {
      style: 'percent',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(ratio);
  }

  function formatFactor(value) {
    if (!Number.isFinite(value)) return '–';
    return new Intl.NumberFormat('de-DE', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(value);
  }

  function formatInput(value) {
    if (!Number.isFinite(value)) return '';
    return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(value);
  }

  function moneyClass(value) {
    if (!Number.isFinite(value) || Math.abs(value) < 0.005) return '';
    return value > 0 ? 'pos' : 'neg';
  }

  function createObject(name) {
    return {
      id: calc.makeId(),
      name: name || 'Neues Objekt',
      updatedAt: new Date().toISOString(),
      inputs: calc.defaultInputs(),
    };
  }

  function freshStore() {
    const obj = createObject('Beispiel');
    return {
      schemaVersion: calc.SCHEMA_VERSION,
      activeId: obj.id,
      objects: [obj],
      ui: { mode: 'simple', step: 0 },
    };
  }

  function ensureUi() {
    const ui = store.ui && typeof store.ui === 'object' ? store.ui : {};
    if (ui.mode !== 'simple' && ui.mode !== 'advanced') ui.mode = 'simple';
    const step = Number(ui.step);
    ui.step = Number.isFinite(step) ? Math.min(STEPS.length - 1, Math.max(0, Math.round(step))) : 0;
    store.ui = ui;
  }

  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      corrupt = true;
      store = freshStore();
      return;
    }
    if (!raw) {
      store = freshStore();
      save();
      return;
    }
    try {
      store = calc.migrateStore(JSON.parse(raw));
    } catch (err) {
      corrupt = true;
      store = freshStore();
      return;
    }
    if (!store.objects.length) {
      const obj = createObject('Beispiel');
      store.objects.push(obj);
      store.activeId = obj.id;
    }
    ensureUi();
    save();
  }

  function save() {
    if (corrupt) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (err) {
      /* Speicher voll: Eingaben bleiben für diese Sitzung im Speicher. */
    }
  }

  function activeObject() {
    return store.objects.find((obj) => obj.id === store.activeId) || store.objects[0];
  }

  function setObjectType(value) {
    const inputs = activeObject().inputs;
    const prev = calc.OBJECT_TYPES[inputs.objectType];
    const next = calc.OBJECT_TYPES[value];
    if (prev && next) {
      if (Number(inputs.landShare) === prev.land) inputs.landShare = next.land;
      if (inputs.maintenanceMode !== 'month' && Number(inputs.maintenancePerSqmYear) === prev.maintenance) {
        inputs.maintenancePerSqmYear = next.maintenance;
      }
    }
    inputs.objectType = value;
  }

  function applyField(el) {
    const obj = activeObject();
    const inputs = obj.inputs;
    const name = el.dataset.field;
    if (el.type === 'checkbox') {
      if (name === 'equityFollowsCosts') {
        inputs.equityFollowsCosts = el.checked;
        if (!el.checked && lastResult) inputs.equity = lastResult.equity;
      } else {
        inputs[name] = el.checked;
      }
    } else if (name === 'state') {
      inputs.state = el.value;
      const state = calc.STATES.find((item) => item.id === el.value);
      if (state) inputs.transferTaxRate = state.rate;
    } else if (name === 'objectType') {
      setObjectType(el.value);
    } else if (name === 'renovationMode' || name === 'maintenanceMode') {
      inputs[name] = el.value;
    } else {
      inputs[name] = calc.parseNumber(el.value);
    }
    obj.updatedAt = new Date().toISOString();
    save();
  }

  function formatField(name, value) {
    if (!Number.isFinite(value)) return '';
    if (name === 'yearBuilt') return value ? String(Math.round(value)) : '';
    return formatInput(value);
  }

  function field(name, label, hint, mode, suffix) {
    const inputs = activeObject().inputs;
    const disabled = name === 'equity' && inputs.equityFollowsCosts ? ' disabled' : '';
    const shown = formatField(name, Number(inputs[name]));
    const unit = suffix === undefined ? '€' : suffix;
    const unitHtml = unit ? `<em>${escapeHtml(unit)}</em>` : '';
    const wide = unit.length > 2 ? ' wide-unit' : '';
    return `<label class="field"><span>${escapeHtml(label)}</span><span class="control${wide}"><input data-field="${name}" inputmode="${mode || 'decimal'}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="${escapeHtml(shown)}"${disabled}>${unitHtml}</span>${hint ? `<small>${escapeHtml(hint)}</small>` : ''}</label>`;
  }

  function percentField(name, label, hint) {
    const shown = formatInput(Number(activeObject().inputs[name]));
    return `<label class="field"><span>${escapeHtml(label)}</span><span class="control"><input data-field="${name}" inputmode="decimal" autocomplete="off" value="${escapeHtml(shown)}"><em>%</em></span>${hint ? `<small>${hint}</small>` : ''}</label>`;
  }

  function stateField() {
    const current = activeObject().inputs.state;
    const options = calc.STATES.map((state) => {
      const selected = state.id === current ? ' selected' : '';
      return `<option value="${state.id}"${selected}>${escapeHtml(state.name)} (${formatInput(state.rate)} %)</option>`;
    }).join('');
    return `<label class="field"><span>Bundesland</span><select data-field="state">${options}</select><small>Maßgeblich ist das Land, in dem das Grundstück liegt.</small></label>`;
  }

  function typeField() {
    const current = activeObject().inputs.objectType;
    const options = Object.keys(calc.OBJECT_TYPES).map((key) => {
      const item = calc.OBJECT_TYPES[key];
      const selected = key === current ? ' selected' : '';
      return `<option value="${key}"${selected}>${escapeHtml(item.label)}</option>`;
    }).join('');
    return `<label class="field"><span>Objektart</span><select data-field="objectType">${options}</select></label>`;
  }

  function typeSegment() {
    const current = activeObject().inputs.objectType;
    const buttons = Object.keys(calc.OBJECT_TYPES).map((key) => {
      const pressed = key === current ? 'true' : 'false';
      return `<button type="button" data-action="segment" data-key="objectType" data-value="${key}" aria-pressed="${pressed}">${key}</button>`;
    }).join('');
    return `<div class="segment wrap" role="group" aria-label="Objektart">${buttons}</div>`;
  }

  function equityBlock() {
    const on = activeObject().inputs.equityFollowsCosts ? ' checked' : '';
    return `<label class="switch"><input type="checkbox" data-field="equityFollowsCosts"${on}><span>Eigenkapital deckt genau die Kaufnebenkosten</span></label>${field('equity', 'Eigenkapital', 'Wenn der Schalter an ist, wandert der Betrag mit Notar, Steuer und Makler mit.')}`;
  }

  function stepControl(key) {
    if (key === 'state') return stateField();
    if (key === 'purchasePrice') return field('purchasePrice', 'Kaufpreis');
    if (key === 'coldRent') return field('coldRent', 'Kaltmiete im Monat');
    if (key === 'area') return field('area', 'Wohnfläche', '', 'decimal', 'm²');
    if (key === 'objectType') return typeSegment();
    if (key === 'yearBuilt') return field('yearBuilt', 'Baujahr', '', 'numeric', '');
    if (key === 'equity') return equityBlock();
    if (key === 'interestRate') return percentField('interestRate', 'Sollzins pro Jahr');
    if (key === 'initialRepayment') return percentField('initialRepayment', 'Anfängliche Tilgung pro Jahr');
    return '<p class="hint">Unten stehen Cashflow und Rendite. Die Aufstellung mit Steuer, AfA und Szenarien liegt unter Erweitert.</p>';
  }

  function simpleHTML() {
    const index = store.ui.step;
    const step = STEPS[index];
    const last = index === STEPS.length - 1;
    return `<section class="card wizard">
      <p class="kicker">Schritt ${index + 1} von ${STEPS.length}</p>
      <h2>${escapeHtml(step.title)}</h2>
      <p class="lead">${escapeHtml(step.text)}</p>
      ${stepControl(step.key)}
      <p class="hint" data-out="stepHint"></p>
      <div class="wizard-nav">
        <button type="button" data-action="prev"${index === 0 ? ' disabled' : ''}>Zurück</button>
        <button type="button" class="primary" data-action="next">${last ? 'Alle Angaben' : 'Weiter'}</button>
      </div>
    </section>
    ${last ? '<div data-out="hero"></div><div data-out="warnings"></div>' : ''}`;
  }

  function modeSegment(name, key, options) {
    const current = activeObject().inputs[key];
    const buttons = options.map((opt) => {
      const pressed = current === opt.value ? 'true' : 'false';
      return `<button type="button" data-action="segment" data-key="${key}" data-value="${opt.value}" aria-pressed="${pressed}">${escapeHtml(opt.label)}</button>`;
    }).join('');
    return `<div class="segment" role="group" aria-label="${escapeHtml(name)}">${buttons}</div>`;
  }

  function formHTML() {
    const inputs = activeObject().inputs;
    const degOff = calc.calculate(inputs).degressiveAllowed ? '' : ' disabled';
    const degOn = inputs.degressiveAfa ? ' checked' : '';
    return `
      <section class="card">
        <h2>Eckdaten</h2>
        <p class="lead">Kaufpreis und Kaltmiete reichen für eine erste Rendite. Die Finanzierung steht im Abschnitt darunter.</p>
        ${field('purchasePrice', 'Kaufpreis')}
        ${field('coldRent', 'Kaltmiete im Monat', 'Ohne Nebenkosten, ohne Garage.')}
        <p class="hint" data-out="costLine"></p>
      </section>
      <section class="card">
        <h2>Kaufnebenkosten</h2>
        <p class="lead">Grunderwerbsteuer, Notar, Grundbuch und Makler. Die Steuer hängt vom Bundesland ab und lässt sich überschreiben.</p>
        ${stateField()}
        ${percentField('transferTaxRate', 'Grunderwerbsteuer', 'Wird auf volle Euro abgerundet.')}
        ${percentField('notaryRate', 'Notar', 'Üblich sind etwa 1,5 % vom Kaufpreis.')}
        ${percentField('landRegisterRate', 'Grundbuch', 'Üblich sind etwa 0,5 %.')}
        ${percentField('brokerRate', 'Makler inkl. MwSt.', 'Oft 3,57 %. Null lassen, wenn niemand vermittelt.')}
        <p class="hint" data-out="sideCostLine"></p>
      </section>
      <section class="card">
        <h2>Objekt</h2>
        ${typeField()}
        ${field('area', 'Wohnfläche', 'Wird für die Instandhaltung pro Quadratmeter gebraucht.', 'decimal', 'm²')}
        ${percentField('landShare', 'Grundstücksanteil', 'ETW 8 %, MFH 18 %, EFH 28 %, DHH 20 %, RHH 15 %. Beim Wechsel der Art setzen wir den Vorschlag nur, wenn du ihn nicht geändert hast.')}
        ${field('yearBuilt', 'Baujahr', 'Vierstellig. Steuert den AfA-Satz.', 'numeric', '')}
        <label class="switch"><input type="checkbox" data-field="degressiveAfa"${degOn}${degOff}><span>Degressive AfA 5 % im ersten Jahr</span></label>
        <p class="hint">Nur für Neubau mit Baujahr 2023 bis 2029, wenn Baubeginn oder Kauf in dieses Fenster fällt. Danach 5 % vom restlichen Gebäudewert, bis die lineare AfA günstiger ist. Diese Rechnung zeigt das erste Jahr.</p>
        <p class="hint" data-out="afaLine"></p>
      </section>
      <section class="card">
        <h2>Finanzierung</h2>
        <p class="lead">Das Darlehen ist Gesamtkosten der Immobilie minus Eigenkapital. Küche und Renovierung bleiben außen vor und gelten als bar bezahlt.</p>
        ${equityBlock()}
        ${percentField('interestRate', 'Sollzins pro Jahr')}
        ${percentField('initialRepayment', 'Anfängliche Tilgung pro Jahr')}
        ${field('fixedYears', 'Zinsbindung in Jahren', 'Danach zeigen wir die Restschuld. Einen Anschlusszins raten wir nicht.', 'numeric', 'Jahre')}
        <p class="hint" data-out="financeLine"></p>
      </section>
      <section class="card">
        <h2>Laufende Kosten</h2>
        <p class="lead">Nur das, was der Mieter nicht zahlt: nicht umlagefähiges Hausgeld, Verwaltung, eigene Versicherungen.</p>
        ${field('operatingMonthly', 'Nicht umlagefähig im Monat', 'Mindert den Cashflow und den steuerlichen Gewinn.')}
      </section>
      <section class="card">
        <h2>Rücklagen</h2>
        <p class="lead">Geld, das du beiseitelegst. Es ist noch keine Ausgabe und deshalb steuerlich noch nicht abziehbar.</p>
        ${modeSegment('Instandhaltung', 'maintenanceMode', [
          { value: 'sqm', label: '€ / m² und Jahr' },
          { value: 'month', label: '€ / Monat' },
        ])}
        <div data-show="maintenance-sqm">${field('maintenancePerSqmYear', 'Instandhaltung', 'Vorschlag Wohnung 6 €, Mehrfamilienhaus 9 €, Haus 8 € pro Quadratmeter und Jahr.', 'decimal', '€/m²')}</div>
        <div data-show="maintenance-month">${field('maintenancePerMonth', 'Instandhaltung im Monat')}</div>
        ${percentField('vacancyRate', 'Mietausfallwagnis', 'Anteil der Miete, den du für Leerstand zurücklegst. Standard 8,33 %, etwa eine Monatsmiete im Jahr.')}
      </section>
      <section class="card">
        <h2>Steuer</h2>
        <p class="lead">Es zählt der Gewinn, nicht der Cashflow. Dafür brauchst du deinen persönlichen Grenzsteuersatz.</p>
        ${percentField('taxRate', 'Grenzsteuersatz', 'Der Satz, mit dem der nächste Euro versteuert wird, nicht der Durchschnitt.')}
      </section>
      <section class="card">
        <h2>Extras</h2>
        ${field('garageRent', 'Miete Garage oder Stellplatz im Monat', 'Zählt zur Miete und zur Rendite.')}
        ${field('garagePrice', 'Kaufpreis Garage oder Stellplatz', 'Erhöht Nebenkosten, Darlehen und AfA-Basis, weil er zum Grundstück gehört.')}
        ${field('kitchenPrice', 'Kaufpreis Küche', 'Bewegliches Inventar: keine Grunderwerbsteuer, AfA über 10 Jahre. Du zahlst sie aus Eigenkapital, das Darlehen steigt nicht.')}
        ${field('renovation', 'Renovierung', '')}
        ${modeSegment('Behandlung der Renovierung', 'renovationMode', [
          { value: 'expense', label: 'Sofort abziehen' },
          { value: 'capitalize', label: 'Zur AfA' },
        ])}
        <p class="hint">Annahme: Im Standard ist der Betrag im ersten Jahr Erhaltungsaufwand. Er senkt den Gewinn sofort und gilt in der Jahresbetrachtung als Ausgabe. Liegen Arbeiten in den ersten drei Jahren über 15 % des Gebäudeanteils, sind sie oft anschaffungsnahe Herstellungskosten und gehören in die AfA. Dafür „Zur AfA“ wählen. Der Kaufpreis der Renovierung erhöht das Darlehen nicht.</p>
      </section>`;
  }

  function assumptionsHTML() {
    return `<details class="card">
      <summary>So rechnen wir</summary>
      <p>Nettomietrendite = (Jahreskaltmiete − Bewirtschaftung) ÷ Gesamtkosten. Zur Bewirtschaftung zählen nicht umlagefähige Kosten, Instandhaltung und Mietausfall. Zins und Tilgung bleiben draußen, damit die Zahl die Immobilie beschreibt und nicht die Bank.</p>
      <p>Bruttomietrendite ist die Jahresmiete geteilt durch dieselben Gesamtkosten, ohne Abzüge. Der Kaufpreisfaktor ist der Kaufpreis geteilt durch die Jahreskaltmiete der Wohnung.</p>
      <p>Cashflow brutto = Miete − nicht umlagefähige Kosten − Kreditrate. Cashflow netto zieht davon die Steuer des ersten Jahres und die Rücklagen ab. Monatswerte sind ein Zwölftel des ersten Jahres, deshalb gilt Monat mal zwölf gleich Jahr.</p>
      <p>Steuerlicher Gewinn = Miete − Zinsen − AfA − abzugsfähige Kosten. Tilgung und Rücklagen sind keine Werbungskosten. Ein Verlust erzeugt hier eine Steuerersparnis in Höhe von Verlust mal Grenzsteuersatz.</p>
      <p>AfA-Basis = Gebäudeanteil von Kaufpreis, Garage und anteiligen Nebenkosten. Das Grundstück bleibt außen vor. Die Küche läuft daneben über zehn Jahre.</p>
      <p>Eigenkapitalrendite = (Cashflow netto + Tilgung) im ersten Jahr ÷ eingesetztes Geld. Die Tilgung zählt mit, weil sie die Schuld senkt. Kaufnebenkosten, Küche und Renovierung stecken im eingesetzten Geld.</p>
      <p>Alles bleibt in diesem Browser. Es wird nichts hochgeladen. Version ${escapeHtml(VERSION)}.</p>
    </details>`;
  }

  function advancedHTML() {
    return `<div data-out="hero"></div><div data-out="warnings"></div>${formHTML()}<div data-out="details"></div>${assumptionsHTML()}`;
  }

  function heroHTML(r) {
    return `<div class="hero-grid">
      <article class="stat wide"><span class="label">Cashflow brutto</span><b class="${moneyClass(r.cfGrossMonthly)}">${formatEuro(r.cfGrossMonthly)}</b><span class="sub">im Monat · ${formatEuro(r.cfGrossAnnual)} im Jahr</span></article>
      <article class="stat wide"><span class="label">Cashflow netto</span><b class="${moneyClass(r.cfNetMonthly)}">${formatEuro(r.cfNetMonthly)}</b><span class="sub">im Monat · ${formatEuro(r.cfNetAnnual)} im Jahr, nach Steuer und Rücklagen</span></article>
      <article class="stat"><span class="label">Mietrendite brutto</span><b>${formatPercent(r.grossYield)}</b><span class="sub">Jahresmiete ÷ Gesamtkosten</span></article>
      <article class="stat"><span class="label">Mietrendite netto</span><b>${formatPercent(r.netYield)}</b><span class="sub">nach Bewirtschaftung</span></article>
      <article class="stat"><span class="label">Kaufpreisfaktor</span><b>${formatFactor(r.priceFactor)}</b><span class="sub">Jahre an Kaltmiete</span></article>
      <article class="stat"><span class="label">Eigenkapitalrendite</span><b class="${moneyClass(r.equityYield)}">${formatPercent(r.equityYield)}</b><span class="sub">erstes Jahr, inkl. Tilgung</span></article>
    </div>`;
  }

  function row(label, monthly, annual, kind) {
    const cls = kind === 'result' ? ' class="result"' : '';
    return `<tr${cls}><th>${label}</th><td>${formatEuro(monthly)}</td><td>${formatEuro(annual)}</td></tr>`;
  }

  function taxRows(r) {
    const monthly = r.runningTax / 12;
    if (r.runningTax < -0.004) {
      return row('+ Steuerersparnis', -monthly, -r.runningTax);
    }
    return row('− Steuer', monthly, r.runningTax);
  }

  function scenarioTable(title, rows, valueLabel, valueKey) {
    const body = rows.map((rowItem) => `<tr>
      <th>${escapeHtml(rowItem.label)}</th>
      <td>${formatEuro(rowItem[valueKey])}</td>
      <td class="${moneyClass(rowItem.cfGrossMonthly)}">${formatEuro(rowItem.cfGrossMonthly)}</td>
      <td class="${moneyClass(rowItem.cfNetMonthly)}">${formatEuro(rowItem.cfNetMonthly)}</td>
      <td>${formatPercent(rowItem.netYield)}</td>
    </tr>`).join('');
    return `<section class="card"><h2>${title}</h2><div class="table-scroll"><table>
      <thead><tr><th>Szenario</th><th>${valueLabel}</th><th>CF brutto</th><th>CF netto</th><th>Rendite netto</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div></section>`;
  }

  function detailsHTML(r) {
    const year1 = r.renovation > 0 ? `<section class="card"><h2>Erstes Jahr mit Renovierung</h2>
      <p class="lead">${r.renovationMode === 'expense'
        ? 'Der Betrag gilt als Ausgabe und senkt die Steuer. Beides zusammen steht hier, der laufende Cashflow oben bleibt ohne diese Einmalzahlung.'
        : 'Der Betrag liegt in der AfA-Basis. Eine Extra-Ausgabe im Cashflow gibt es nicht, weil du ihn aus Eigenkapital zahlst.'}</p>
      ${rowTable([
        ['Laufender Cashflow netto', r.cfNetAnnual],
        ['− Renovierung bar', r.renovationMode === 'expense' ? r.renovation : 0],
        ['+ Steuerersparnis daraus', r.renovationTaxShield],
        ['= Jahr 1', r.cfYear1Annual],
      ])}
    </section>` : '';

    return `
      <section class="card">
        <h2>Cashflow</h2>
        <p class="lead">Brutto vor Steuer, netto nach Steuer und Rücklagen. Die Rate enthält Zins und Tilgung.</p>
        <div class="table-scroll"><table>
          <thead><tr><th></th><th>Monat</th><th>Jahr</th></tr></thead>
          <tbody>
            ${row('Miete', r.rentMonthly, r.rentAnnual)}
            ${row('− Nicht umlagefähig', r.operatingMonthly, r.operatingAnnual)}
            ${row('− Kreditrate', r.monthlyPayment, r.annualPayment)}
            ${row('= Cashflow brutto', r.cfGrossMonthly, r.cfGrossAnnual, 'result')}
            ${taxRows(r)}
            ${row('− Instandhaltung', r.maintenanceMonthly, r.maintenanceAnnual)}
            ${row('− Mietausfall', r.vacancyMonthly, r.vacancyAnnual)}
            ${row('= Cashflow netto', r.cfNetMonthly, r.cfNetAnnual, 'result')}
          </tbody>
        </table></div>
        <p class="note">Nettomietrendite: (Jahresmiete ${formatEuro(r.rentAnnual)} − Bewirtschaftung ${formatEuro(r.bewirtAnnual)}) ÷ Gesamtkosten ${formatEuro(r.totalCost)}.</p>
      </section>
      <section class="card">
        <h2>Steuerlicher Gewinn</h2>
        <p class="lead">Sicht des Finanzamts im ersten Jahr. Rücklagen und Tilgung fehlen hier mit Absicht.</p>
        <div class="table-scroll"><table>
          <thead><tr><th></th><th>Jahr</th></tr></thead>
          <tbody>
            <tr><th>Miete</th><td>${formatEuro(r.rentAnnual)}</td></tr>
            <tr><th>− Zinsen</th><td>${formatEuro(r.interestYear)}</td></tr>
            <tr><th>− AfA Gebäude</th><td>${formatEuro(r.afaBuildingYear)}</td></tr>
            <tr><th>− AfA Küche</th><td>${formatEuro(r.afaKitchenYear)}</td></tr>
            <tr><th>− Abzugsfähige Kosten</th><td>${formatEuro(r.deductibleAnnual)}</td></tr>
            <tr class="result"><th>= Gewinn</th><td class="${moneyClass(r.taxableProfitYear)}">${formatEuro(r.taxableProfitYear)}</td></tr>
            <tr class="result"><th>${r.taxYear >= 0 ? 'Steuer' : 'Steuerersparnis'}</th><td>${formatEuro(Math.abs(r.taxYear))}</td></tr>
          </tbody>
        </table></div>
        <p class="note">AfA-Basis ${formatEuro(r.afaBase)} · Satz ${(r.afaRate * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % · ${escapeHtml(r.useDegressive ? 'degressiv, erstes Jahr' : r.afaLinearLabel)}</p>
      </section>
      <section class="card">
        <h2>Kauf und Darlehen</h2>
        <div class="table-scroll"><table>
          <tbody>
            <tr><th>Kaufpreis</th><td>${formatEuro(r.purchasePrice)}</td></tr>
            <tr><th>Grunderwerbsteuer</th><td>${formatEuro(r.transferTax)}</td></tr>
            <tr><th>Notar</th><td>${formatEuro(r.notary)}</td></tr>
            <tr><th>Grundbuch</th><td>${formatEuro(r.landRegister)}</td></tr>
            <tr><th>Makler</th><td>${formatEuro(r.broker)}</td></tr>
            <tr class="result"><th>Gesamtkosten Immobilie</th><td>${formatEuro(r.propertyCost)}</td></tr>
            <tr><th>Eigenkapital</th><td>${formatEuro(r.equity)}</td></tr>
            <tr class="result"><th>Darlehen</th><td>${formatEuro(r.loan)}</td></tr>
            <tr><th>Zins im ersten Jahr</th><td>${formatEuro(r.interestYear)}</td></tr>
            <tr><th>Tilgung im ersten Jahr</th><td>${formatEuro(r.principalYear)}</td></tr>
            <tr><th>Davon im ersten Monat</th><td>${formatEuro(r.interestFirstMonth)} Zins · ${formatEuro(r.principalFirstMonth)} Tilgung</td></tr>
            <tr class="result"><th>Restschuld nach ${formatInput(r.fixedYears)} Jahren</th><td>${formatEuro(r.remainingDebt)}</td></tr>
            <tr><th>Eingesetztes Geld</th><td>${formatEuro(r.cashInvested)}</td></tr>
          </tbody>
        </table></div>
        <p class="note">Die Rate bleibt über die Zinsbindung gleich. Innerhalb der Rate sinkt der Zins, die Tilgung steigt. Einen Zins nach der Bindung rechnen wir nicht.</p>
      </section>
      ${year1}
      ${scenarioTable('Mietsteigerung', r.rentScenarios, 'Miete / Monat', 'rentMonthly')}
      ${scenarioTable('Preisverhandlung', r.priceScenarios, 'Kaufpreis', 'purchasePrice')}`;
  }

  function rowTable(pairs) {
    const body = pairs.map((pair, index) => {
      const last = index === pairs.length - 1 ? ' class="result"' : '';
      return `<tr${last}><th>${pair[0]}</th><td>${formatEuro(pair[1])}</td></tr>`;
    }).join('');
    return `<div class="table-scroll"><table><tbody>${body}</tbody></table></div>`;
  }

  function warningsHTML(r) {
    if (!r.warnings.length) return '';
    return `<ul class="warn-list">${r.warnings.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul>`;
  }

  function stepHint(r) {
    const step = STEPS[store.ui.step];
    if (!step) return '';
    if (step.key === 'state') return `Grunderwerbsteuer ${formatInput(r.transferRate)} %, das sind ${formatEuro(r.transferTax)}.`;
    if (step.key === 'purchasePrice') return `Mit Nebenkosten liegst du bei ${formatEuro(r.propertyCost)}.`;
    if (step.key === 'coldRent') return `Im Jahr ${formatEuro(r.coldRent * 12)}. Kaufpreisfaktor ${formatFactor(r.priceFactor)}.`;
    if (step.key === 'area') return `Instandhaltung daraus: ${formatEuro(r.maintenanceMonthly)} im Monat.`;
    if (step.key === 'objectType') {
      const label = calc.OBJECT_TYPES[r.inputs.objectType] ? calc.OBJECT_TYPES[r.inputs.objectType].label : '';
      return `${label}. Grundstücksanteil ${formatInput(r.landShare)} %, AfA-Basis ${formatEuro(r.afaBase)}.`;
    }
    if (step.key === 'yearBuilt') return `AfA: ${r.afaLinearLabel}.`;
    if (step.key === 'equity') return `Darlehen ${formatEuro(r.loan)}. Rate ${formatEuro(r.monthlyPayment)} im Monat.`;
    if (step.key === 'interestRate' || step.key === 'initialRepayment') {
      return `Kreditrate ${formatEuro(r.monthlyPayment)} im Monat. Im ersten Monat ${formatEuro(r.interestFirstMonth)} Zins und ${formatEuro(r.principalFirstMonth)} Tilgung.`;
    }
    return '';
  }

  function barHTML(r) {
    return `<button type="button" class="bar-btn" data-action="jump-results">
      <span><small>Brutto / Monat</small><strong class="${moneyClass(r.cfGrossMonthly)}">${formatEuro(r.cfGrossMonthly)}</strong></span>
      <span><small>Netto / Monat</small><strong class="${moneyClass(r.cfNetMonthly)}">${formatEuro(r.cfNetMonthly)}</strong></span>
      <span><small>Rendite netto</small><strong>${formatPercent(r.netYield)}</strong></span>
    </button>`;
  }

  function listHTML() {
    const cards = store.objects.map((obj) => {
      const result = calc.calculate(obj.inputs);
      const active = obj.id === store.activeId ? ' active' : '';
      return `<article class="card object${active}">
        <label class="field"><span>Name</span><input data-rename="${escapeHtml(obj.id)}" maxlength="60" autocomplete="off" value="${escapeHtml(obj.name)}"></label>
        <p class="object-meta">Cashflow brutto <strong class="${moneyClass(result.cfGrossMonthly)}">${formatEuro(result.cfGrossMonthly)}</strong> im Monat</p>
        <div class="row-actions">
          <button type="button" data-action="activate" data-id="${escapeHtml(obj.id)}">Öffnen</button>
          <button type="button" data-action="duplicate" data-id="${escapeHtml(obj.id)}">Duplizieren</button>
          <button type="button" class="danger" data-action="ask-delete" data-id="${escapeHtml(obj.id)}">Löschen</button>
        </div>
      </article>`;
    }).join('');
    const banner = corrupt ? '<p class="card warn">Die gespeicherten Daten ließen sich nicht lesen. Es wird nichts überschrieben.</p>' : '';
    return `<div class="list-intro"><h2>Deine Objekte</h2><p class="lead">Alles bleibt auf diesem Gerät. Kein Konto, keine Adresse, die irgendwohin geht.</p></div>${banner}${cards}<button type="button" class="primary block" data-action="create">Neues Objekt</button>`;
  }

  function syncVisibility() {
    const mode = activeObject().inputs.maintenanceMode;
    document.querySelectorAll('[data-show]').forEach((el) => {
      const flag = el.dataset.show;
      let show = true;
      if (flag === 'maintenance-sqm') show = mode !== 'month';
      if (flag === 'maintenance-month') show = mode === 'month';
      el.hidden = !show;
    });
  }

  function setControl(name, value, disabled) {
    const el = document.querySelector(`[data-field="${name}"]`);
    if (!el || document.activeElement === el) {
      if (el && disabled != null && document.activeElement !== el) el.disabled = !!disabled;
      return;
    }
    if (el.type === 'checkbox') el.checked = !!value;
    else if (el.value !== value) el.value = value;
    if (disabled != null) el.disabled = !!disabled;
  }

  function syncControls(r) {
    const inputs = activeObject().inputs;
    setControl('equity', formatInput(r.equity), inputs.equityFollowsCosts);
    setControl('transferTaxRate', formatInput(inputs.transferTaxRate));
    setControl('landShare', formatInput(inputs.landShare));
    setControl('maintenancePerSqmYear', formatInput(inputs.maintenancePerSqmYear));
    const follow = document.querySelector('[data-field="equityFollowsCosts"]');
    if (follow && document.activeElement !== follow) follow.checked = !!inputs.equityFollowsCosts;
    const deg = document.querySelector('[data-field="degressiveAfa"]');
    if (deg) {
      deg.disabled = !r.degressiveAllowed;
      if (document.activeElement !== deg) deg.checked = !!inputs.degressiveAfa;
    }
    document.querySelectorAll('[data-action="segment"]').forEach((button) => {
      const key = button.dataset.key;
      button.setAttribute('aria-pressed', String(inputs[key]) === button.dataset.value ? 'true' : 'false');
    });
  }

  function paint() {
    const result = calc.calculate(activeObject().inputs);
    lastResult = result;
    const blocks = {
      hero: heroHTML(result),
      details: detailsHTML(result),
      warnings: warningsHTML(result),
      stepHint: stepHint(result),
      bar: barHTML(result),
      costLine: `Jahresmiete ${formatEuro(result.coldRent * 12)}.`,
      sideCostLine: `Nebenkosten ${formatEuro(result.acquisitionCosts)}. Gesamtkosten mit Küche und Renovierung ${formatEuro(result.totalCost)}.`,
      afaLine: `AfA-Basis ${formatEuro(result.afaBase)}. Im ersten Jahr ${formatEuro(result.afaYear)} (${result.useDegressive ? '5 % degressiv' : result.afaLinearLabel}).`,
      financeLine: `Darlehen ${formatEuro(result.loan)}. Rate ${formatEuro(result.monthlyPayment)} im Monat. Restschuld nach ${formatInput(result.fixedYears)} Jahren ${formatEuro(result.remainingDebt)}.`,
    };
    document.querySelectorAll('[data-out]').forEach((el) => {
      const key = el.dataset.out;
      if (key === 'title') {
        el.textContent = activeObject().name || 'Cashflow';
        return;
      }
      if (Object.prototype.hasOwnProperty.call(blocks, key)) el.innerHTML = blocks[key];
    });
    syncControls(result);
    syncVisibility();
  }

  function renderShell() {
    const mode = store.ui.mode;
    document.getElementById('app').innerHTML = `
      <header class="top">
        <div class="top-row">
          <button type="button" class="text-btn" data-action="open-list">Objekte</button>
          <div class="titles">
            <p class="eyebrow">Cashflow</p>
            <h1 data-out="title"></h1>
          </div>
          <p class="version">${escapeHtml(VERSION)}</p>
        </div>
        <div class="segment" role="tablist" aria-label="Modus">
          <button type="button" data-action="mode" data-value="simple" aria-pressed="${mode === 'simple'}">Einfach</button>
          <button type="button" data-action="mode" data-value="advanced" aria-pressed="${mode === 'advanced'}">Erweitert</button>
        </div>
      </header>
      <main id="view"></main>
      <div class="bar" data-out="bar"></div>
      <div id="sheet" class="sheet" hidden></div>`;
  }

  function syncChrome() {
    const button = document.querySelector('[data-action="open-list"], [data-action="close-list"]');
    if (button) {
      if (screen === 'list') {
        button.textContent = 'Fertig';
        button.dataset.action = 'close-list';
      } else {
        button.textContent = 'Objekte';
        button.dataset.action = 'open-list';
      }
    }
    document.querySelectorAll('[data-action="mode"]').forEach((item) => {
      item.setAttribute('aria-pressed', item.dataset.value === store.ui.mode ? 'true' : 'false');
    });
    document.getElementById('app').dataset.screen = screen;
  }

  function renderView() {
    const view = document.getElementById('view');
    if (screen === 'list') view.innerHTML = listHTML();
    else if (store.ui.mode === 'advanced') view.innerHTML = advancedHTML();
    else view.innerHTML = simpleHTML();
    syncChrome();
    paint();
  }

  function openDelete(id) {
    const obj = store.objects.find((item) => item.id === id);
    if (!obj) return;
    pendingDelete = id;
    const sheet = document.getElementById('sheet');
    sheet.hidden = false;
    sheet.innerHTML = `<div class="sheet-card"><p>„${escapeHtml(obj.name)}“ wirklich löschen? Die Eingaben sind danach weg.</p>
      <button type="button" class="danger" data-action="confirm-delete">Löschen</button>
      <button type="button" data-action="cancel-delete">Abbrechen</button></div>`;
  }

  function closeSheet() {
    pendingDelete = null;
    const sheet = document.getElementById('sheet');
    sheet.hidden = true;
    sheet.innerHTML = '';
  }

  function onInput(event) {
    const rename = event.target.closest('[data-rename]');
    if (rename) {
      const obj = store.objects.find((item) => item.id === rename.dataset.rename);
      if (!obj) return;
      obj.name = rename.value;
      obj.updatedAt = new Date().toISOString();
      save();
      if (obj.id === store.activeId) {
        const title = document.querySelector('[data-out="title"]');
        if (title) title.textContent = obj.name || 'Cashflow';
      }
      return;
    }
    const fieldEl = event.target.closest('[data-field]');
    if (!fieldEl) return;
    applyField(fieldEl);
    paint();
  }

  function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (action === 'mode') {
      store.ui.mode = button.dataset.value === 'advanced' ? 'advanced' : 'simple';
      screen = 'editor';
      save();
      renderView();
      return;
    }
    if (action === 'segment') {
      const inputs = activeObject().inputs;
      if (button.dataset.key === 'objectType') setObjectType(button.dataset.value);
      else inputs[button.dataset.key] = button.dataset.value;
      activeObject().updatedAt = new Date().toISOString();
      save();
      paint();
      return;
    }
    if (action === 'next') {
      if (store.ui.step >= STEPS.length - 1) {
        store.ui.mode = 'advanced';
      } else {
        store.ui.step += 1;
      }
      save();
      renderView();
      window.scrollTo(0, 0);
      return;
    }
    if (action === 'prev') {
      store.ui.step = Math.max(0, store.ui.step - 1);
      save();
      renderView();
      return;
    }
    if (action === 'open-list') {
      screen = 'list';
      renderView();
      window.scrollTo(0, 0);
      return;
    }
    if (action === 'close-list') {
      screen = 'editor';
      renderView();
      return;
    }
    if (action === 'create') {
      const obj = createObject('Neues Objekt');
      store.objects.push(obj);
      store.activeId = obj.id;
      store.ui.mode = 'simple';
      store.ui.step = 0;
      screen = 'editor';
      save();
      renderView();
      return;
    }
    if (action === 'activate') {
      store.activeId = button.dataset.id;
      screen = 'editor';
      save();
      renderView();
      return;
    }
    if (action === 'duplicate') {
      const src = store.objects.find((item) => item.id === button.dataset.id);
      if (!src) return;
      const copy = {
        id: calc.makeId(),
        name: 'Kopie von ' + src.name,
        updatedAt: new Date().toISOString(),
        inputs: JSON.parse(JSON.stringify(src.inputs)),
      };
      store.objects.push(copy);
      store.activeId = copy.id;
      save();
      renderView();
      return;
    }
    if (action === 'ask-delete') {
      openDelete(button.dataset.id);
      return;
    }
    if (action === 'cancel-delete') {
      closeSheet();
      return;
    }
    if (action === 'confirm-delete') {
      const id = pendingDelete;
      closeSheet();
      store.objects = store.objects.filter((item) => item.id !== id);
      if (!store.objects.length) {
        const obj = createObject('Neues Objekt');
        store.objects.push(obj);
        store.activeId = obj.id;
      } else if (!store.objects.some((item) => item.id === store.activeId)) {
        store.activeId = store.objects[0].id;
      }
      save();
      renderView();
      return;
    }
    if (action === 'jump-results') {
      if (store.ui.mode !== 'advanced') {
        store.ui.mode = 'advanced';
        screen = 'editor';
        save();
        renderView();
      }
      const details = document.querySelector('[data-out="details"]');
      if (details) details.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function boot() {
    load();
    renderShell();
    renderView();
    document.body.addEventListener('input', onInput);
    document.body.addEventListener('change', onInput);
    document.body.addEventListener('click', onClick);
    document.body.addEventListener('focusout', (event) => {
      const rename = event.target.closest && event.target.closest('[data-rename]');
      if (!rename) return;
      const obj = store.objects.find((item) => item.id === rename.dataset.rename);
      if (obj && !String(obj.name).trim()) {
        obj.name = 'Mein Objekt';
        rename.value = obj.name;
        save();
      }
    });
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      });
    }
  }

  boot();
})();
