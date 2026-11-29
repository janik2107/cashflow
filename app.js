/* VERSION bei jeder Änderung gemeinsam mit sw.js hochzählen. */
const VERSION = 'cf-v5';

(function () {
  'use strict';

  const calc = window.CashflowCalc;
  const STORAGE_KEY = 'immobilien-cashflow';
  const TABS = [
    { id: 'rechner', label: 'Rechner' },
    { id: 'ergebnis', label: 'Ergebnis' },
    { id: 'objekte', label: 'Objekte' },
  ];

  const STEPS = [
    { key: 'state', title: 'In welchem Bundesland liegt das Objekt?', text: 'Davon hängt die Grunderwerbsteuer ab. Den Satz kannst du später noch ändern.' },
    { key: 'purchasePrice', title: 'Was kostet das Objekt?', text: 'Der Kaufpreis ohne Nebenkosten. Notar, Grundbuch und Steuer rechnet die App dazu.' },
    { key: 'coldRent', title: 'Wie hoch ist die Kaltmiete im Monat?', text: 'Nur die Miete, ohne Heiz- und Betriebskosten. Eine Garage kommt später extra dazu.' },
    { key: 'area', title: 'Wie groß ist die Wohnfläche?', text: 'Daraus schätzen wir die Instandhaltung, solange du keinen festen Betrag pro Monat setzt.' },
    { key: 'objectType', title: 'Was für ein Objekt ist es?', text: 'Der Grundstücksanteil lässt sich nicht abschreiben. Der Vorschlag hängt von der Objektart ab.' },
    { key: 'yearBuilt', title: 'Aus welchem Baujahr stammt es?', text: 'Vor 1925 sind es 2,5 % AfA, von 1925 bis 2022 sind es 2 %, ab 2023 sind es 3 %. Im nächsten Schritt kannst du den Satz ändern.' },
    { key: 'afa', title: 'Welchen AfA-Satz soll die Rechnung nutzen?', text: 'Das Baujahr schlägt einen Satz vor. Du kannst ihn überschreiben, zum Beispiel 4 % nach einem Gutachten für eine kürzere Nutzungsdauer.' },
    { key: 'equity', title: 'Wie viel Eigenkapital bringst du mit?', text: 'Standard sind genau die Kaufnebenkosten. Dann entspricht das Darlehen dem Kaufpreis.' },
    { key: 'interestRate', title: 'Welchen Sollzins bietet die Bank?', text: 'Der Nominalzins pro Jahr aus dem Angebot, nicht der Effektivzins.' },
    { key: 'initialRepayment', title: 'Wie hoch ist die anfängliche Tilgung?', text: 'Üblich sind etwa 2 % im Jahr. Zusammen mit dem Zins ergibt das die monatliche Rate.' },
    { key: 'done', title: 'Die Angaben reichen für ein erstes Bild', text: 'Rücklagen, Steuersatz und Extras stehen auf Standardwerten. Unter Erweitert änderst du jeden Posten. Die Zahlen liegen im Tab Ergebnis.' },
  ];

  const ICONS = {
    rechner: '<svg viewBox="0 0 25 25" aria-hidden="true"><rect x="4.2" y="2.8" width="16.6" height="19.4" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 7.6h9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="8.6" cy="12.4" r="1.15" fill="currentColor"/><circle cx="12.5" cy="12.4" r="1.15" fill="currentColor"/><circle cx="16.4" cy="12.4" r="1.15" fill="currentColor"/><circle cx="8.6" cy="16.6" r="1.15" fill="currentColor"/><circle cx="12.5" cy="16.6" r="1.15" fill="currentColor"/><circle cx="16.4" cy="16.6" r="1.15" fill="currentColor"/></svg>',
    ergebnis: '<svg viewBox="0 0 25 25" aria-hidden="true"><rect x="3.5" y="13" width="4.4" height="8" rx="1.2" fill="currentColor"/><rect x="10.3" y="8" width="4.4" height="13" rx="1.2" fill="currentColor"/><rect x="17.1" y="3.5" width="4.4" height="17.5" rx="1.2" fill="currentColor"/></svg>',
    objekte: '<svg viewBox="0 0 25 25" aria-hidden="true"><path d="M7 6.5h12.2a1.8 1.8 0 0 1 1.8 1.8V9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="4" y="8.2" width="15.2" height="12" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  };

  let store = null;
  let corrupt = false;
  let pendingDelete = null;
  let lastResult = null;
  let lastNetText = '';
  let stepAnim = '';
  let listEditing = false;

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
    const existing = store && Array.isArray(store.objects) ? store.objects.map((obj) => obj.name) : [];
    return {
      id: calc.makeId(),
      name: name || calc.nextObjectName(existing),
      updatedAt: new Date().toISOString(),
      inputs: calc.defaultInputs(),
    };
  }

  function freshStore() {
    const obj = createObject('Objekt 1');
    return {
      schemaVersion: calc.SCHEMA_VERSION,
      activeId: obj.id,
      objects: [obj],
      ui: { mode: 'simple', step: 0, tab: 'rechner' },
    };
  }

  function ensureUi() {
    const ui = store.ui && typeof store.ui === 'object' ? store.ui : {};
    if (ui.mode !== 'simple' && ui.mode !== 'advanced') ui.mode = 'simple';
    const step = Number(ui.step);
    ui.step = Number.isFinite(step) ? Math.min(STEPS.length - 1, Math.max(0, Math.round(step))) : 0;
    if (TABS.every((tab) => tab.id !== ui.tab)) ui.tab = 'rechner';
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

  function screenTitle() {
    if (store.ui.tab === 'ergebnis') return 'Ergebnis';
    if (store.ui.tab === 'objekte') return 'Objekte';
    return 'Rechner';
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
      } else if (name === 'afaRateFollowsYear') {
        inputs.afaRateFollowsYear = el.checked;
        if (lastResult) inputs.afaRatePercent = lastResult.suggestedAfaPercent;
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
    } else if (name === 'afaRatePercent') {
      inputs.afaRateFollowsYear = false;
      inputs.afaRatePercent = calc.parseNumber(el.value);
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

  function cellInput(name, label, mode, suffix) {
    const inputs = activeObject().inputs;
    const lockedAfa = name === 'afaRatePercent' && inputs.afaRateFollowsYear !== false;
    const disabled = (name === 'equity' && inputs.equityFollowsCosts) || lockedAfa ? ' disabled' : '';
    let shownNumber = Number(inputs[name]);
    if (lockedAfa) shownNumber = calc.afaLinear(inputs.yearBuilt).rate * 100;
    const shown = formatField(name, shownNumber);
    const unit = suffix === undefined ? '€' : suffix;
    const unitHtml = unit ? `<span class="unit">${escapeHtml(unit)}</span>` : '';
    return `<label class="cell"><span class="cell-label">${escapeHtml(label)}</span><span class="cell-trailing"><input data-field="${name}" inputmode="${mode || 'decimal'}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" value="${escapeHtml(shown)}"${disabled}>${unitHtml}</span></label>`;
  }

  function cellPercent(name, label) {
    return cellInput(name, label, 'decimal', '%');
  }

  function afaCells() {
    const inputs = activeObject().inputs;
    const on = inputs.afaRateFollowsYear !== false;
    const preview = calc.calculate(inputs);
    const degOff = preview.degressiveAllowed ? '' : ' disabled';
    const degOn = inputs.degressiveAfa ? ' checked' : '';
    return `<label class="cell switch-cell"><span class="cell-label">Satz aus dem Baujahr</span><input type="checkbox" data-field="afaRateFollowsYear"${on ? ' checked' : ''}></label>${cellPercent('afaRatePercent', 'AfA-Satz')}<label class="cell switch-cell"><span class="cell-label">Degressiv 5 % im ersten Jahr</span><input type="checkbox" data-field="degressiveAfa"${degOn}${degOff}></label>`;
  }

  function stateCell() {
    const current = activeObject().inputs.state;
    const options = calc.STATES.map((state) => {
      const selected = state.id === current ? ' selected' : '';
      return `<option value="${state.id}"${selected}>${escapeHtml(state.name)} (${formatInput(state.rate)} %)</option>`;
    }).join('');
    return `<label class="cell"><span class="cell-label">Bundesland</span><select data-field="state">${options}</select></label>`;
  }

  function typeCell() {
    const current = activeObject().inputs.objectType;
    const options = Object.keys(calc.OBJECT_TYPES).map((key) => {
      const item = calc.OBJECT_TYPES[key];
      const selected = key === current ? ' selected' : '';
      return `<option value="${key}"${selected}>${escapeHtml(item.label)}</option>`;
    }).join('');
    return `<label class="cell"><span class="cell-label">Objektart</span><select data-field="objectType">${options}</select></label>`;
  }

  function typeSegment() {
    const current = activeObject().inputs.objectType;
    const buttons = Object.keys(calc.OBJECT_TYPES).map((key) => {
      const pressed = key === current ? 'true' : 'false';
      return `<button type="button" data-action="segment" data-key="objectType" data-value="${key}" aria-pressed="${pressed}">${key}</button>`;
    }).join('');
    return `<div class="pad-cell"><div class="segment wrap in-cell" role="group" aria-label="Objektart">${buttons}</div></div>`;
  }

  function segment(name, key, options) {
    const current = activeObject().inputs[key];
    const buttons = options.map((opt) => {
      const pressed = current === opt.value ? 'true' : 'false';
      return `<button type="button" data-action="segment" data-key="${key}" data-value="${escapeHtml(opt.value)}" aria-pressed="${pressed}">${escapeHtml(opt.label)}</button>`;
    }).join('');
    return `<div class="segment" role="group" aria-label="${escapeHtml(name)}">${buttons}</div>`;
  }

  function equityCells() {
    const on = activeObject().inputs.equityFollowsCosts;
    return `<label class="cell switch-cell"><span class="cell-label">Eigenkapital = Kaufnebenkosten</span><input type="checkbox" data-field="equityFollowsCosts"${on ? ' checked' : ''}></label>${cellInput('equity', 'Eigenkapital')}`;
  }

  function modeSwitch() {
    const mode = store.ui.mode;
    return `<div class="segment" role="tablist" aria-label="Modus">
      <button type="button" data-action="mode" data-value="simple" aria-pressed="${mode === 'simple'}">Einfach</button>
      <button type="button" data-action="mode" data-value="advanced" aria-pressed="${mode === 'advanced'}">Erweitert</button>
    </div>`;
  }

  function stepControl(key) {
    if (key === 'state') return `<div class="group">${stateCell()}</div>`;
    if (key === 'purchasePrice') return `<div class="group">${cellInput('purchasePrice', 'Kaufpreis')}</div>`;
    if (key === 'coldRent') return `<div class="group">${cellInput('coldRent', 'Kaltmiete')}</div>`;
    if (key === 'area') return `<div class="group">${cellInput('area', 'Wohnfläche', 'decimal', 'm²')}</div>`;
    if (key === 'objectType') return `<div class="group">${typeSegment()}</div>`;
    if (key === 'yearBuilt') return `<div class="group">${cellInput('yearBuilt', 'Baujahr', 'numeric', '')}</div>`;
    if (key === 'afa') return `<div class="group">${afaCells()}</div>`;
    if (key === 'equity') return `<div class="group">${equityCells()}</div>`;
    if (key === 'interestRate') return `<div class="group">${cellPercent('interestRate', 'Sollzins')}</div>`;
    if (key === 'initialRepayment') return `<div class="group">${cellPercent('initialRepayment', 'Tilgung')}</div>`;
    return '';
  }

  function simpleHTML() {
    const index = store.ui.step;
    const step = STEPS[index];
    const last = index === STEPS.length - 1;
    const motion = stepAnim === 'back' ? 'step-back' : (stepAnim === 'forward' ? 'step-forward' : '');
    return `<div class="${motion}">
      <p class="section-label">Schritt ${index + 1} von ${STEPS.length}</p>
      <h2 class="question">${escapeHtml(step.title)}</h2>
      <p class="question-text">${escapeHtml(step.text)}</p>
      ${stepControl(step.key)}
      <p class="section-foot" data-out="stepHint"></p>
      <div data-out="warnings"></div>
      <div class="wizard-actions">
        <button type="button" class="btn btn-secondary" data-action="prev"${index === 0 ? ' disabled' : ''}>Zurück</button>
        <button type="button" class="btn btn-primary" data-action="next">${last ? 'Alle Angaben' : 'Weiter'}</button>
      </div>
    </div>`;
  }

  function formHTML() {
    const inputs = activeObject().inputs;
    return `
      <h2 class="section-label">Eckdaten</h2>
      <div class="group">
        ${cellInput('purchasePrice', 'Kaufpreis')}
        ${cellInput('coldRent', 'Kaltmiete')}
      </div>
      <p class="section-foot">Kaltmiete ohne Nebenkosten und ohne Garage.</p>
      <p class="section-foot" data-out="costLine"></p>

      <h2 class="section-label">Kaufnebenkosten</h2>
      <div class="group">
        ${stateCell()}
        ${cellPercent('transferTaxRate', 'Grunderwerbsteuer')}
        ${cellPercent('notaryRate', 'Notar')}
        ${cellPercent('landRegisterRate', 'Grundbuch')}
        ${cellPercent('brokerRate', 'Makler inkl. MwSt.')}
      </div>
      <p class="section-foot" data-out="sideCostLine"></p>
      <p class="section-foot">Die Steuer gilt für das Land, in dem das Grundstück liegt, und wird auf volle Euro abgerundet. Notar etwa 1,5 %, Grundbuch etwa 0,5 %. Ein Makler liegt oft bei 3,57 %. Null lassen, wenn niemand vermittelt.</p>

      <h2 class="section-label">Objekt</h2>
      <div class="group">
        ${typeCell()}
        ${cellInput('area', 'Wohnfläche', 'decimal', 'm²')}
        ${cellPercent('landShare', 'Grundstücksanteil')}
        ${cellInput('yearBuilt', 'Baujahr', 'numeric', '')}
        ${afaCells()}
      </div>
      <p class="section-foot" data-out="afaLine"></p>
      <p class="section-foot">Vorschlag Grundstück: ETW 8 %, MFH 18 %, EFH 28 %, DHH 20 %, RHH 15 %. Der AfA-Satz kommt aus dem Baujahr, bis du ihn selbst änderst. Degressiv 5 % gibt es nur für Neubau 2023 bis 2029 und ersetzt den linearen Satz nur im ersten Jahr. Dein linearer Satz bleibt gespeichert.</p>

      <h2 class="section-label">Finanzierung</h2>
      <div class="group">
        ${equityCells()}
        ${cellPercent('interestRate', 'Sollzins')}
        ${cellPercent('initialRepayment', 'Anfängliche Tilgung')}
        ${cellInput('interestOnlyMonths', 'Tilgungsfreie Monate', 'numeric', 'Monate')}
        ${cellInput('fixedYears', 'Zinsbindung', 'numeric', 'Jahre')}
      </div>
      <p class="section-foot" data-out="financeLine"></p>
      <p class="section-foot">Das Darlehen ist Kaufpreis plus Garage plus Nebenkosten, abzüglich Eigenkapital. Küche und Renovierung bleiben außen vor und gelten als bar bezahlt. Einen Anschlusszins nach der Bindung raten wir nicht. Steht bei den tilgungsfreien Monaten eine Zahl über 0, zahlst du so lange nur Zinsen. Die Restschuld bleibt in der Zeit gleich, danach startet die normale Rate.</p>

      <h2 class="section-label">Laufende Kosten</h2>
      <div class="group">${cellInput('operatingMonthly', 'Nicht umlagefähig')}</div>
      <p class="section-foot">Nur das, was der Mieter nicht zahlt: Hausgeld-Anteil, Verwaltung, eigene Versicherungen. Mindert Cashflow und steuerlichen Gewinn.</p>

      <h2 class="section-label">Rücklagen</h2>
      ${segment('Instandhaltung', 'maintenanceMode', [
        { value: 'sqm', label: '€ / m² und Jahr' },
        { value: 'month', label: '€ / Monat' },
      ])}
      <div class="group">
        ${inputs.maintenanceMode === 'month'
          ? cellInput('maintenancePerMonth', 'Instandhaltung')
          : cellInput('maintenancePerSqmYear', 'Instandhaltung', 'decimal', '€/m²')}
        ${cellPercent('vacancyRate', 'Mietausfallwagnis')}
      </div>
      <p class="section-foot">Vorschlag pro Quadratmeter und Jahr: Wohnung 6 €, Mehrfamilienhaus 9 €, Haus 8 €. Mietausfall standardmäßig 8,33 %, etwa eine Monatsmiete im Jahr. Rücklagen sind noch keine Ausgabe und steuerlich noch nicht abziehbar.</p>

      <h2 class="section-label">Steuer</h2>
      <div class="group">${cellPercent('taxRate', 'Grenzsteuersatz')}</div>
      <p class="section-foot">Der Satz, mit dem der nächste Euro versteuert wird, nicht der Durchschnitt. Es zählt der Gewinn, nicht der Cashflow.</p>

      <h2 class="section-label">Extras</h2>
      <div class="group">
        ${cellInput('garageRent', 'Miete Garage')}
        ${cellInput('garagePrice', 'Kaufpreis Garage')}
        ${cellInput('kitchenPrice', 'Kaufpreis Küche')}
        ${cellInput('renovation', 'Renovierung')}
      </div>
      ${segment('Behandlung der Renovierung', 'renovationMode', [
        { value: 'expense', label: 'Sofort abziehen' },
        { value: 'capitalize', label: 'Zur AfA' },
      ])}
      <p class="section-foot">Garage zählt zur Miete. Ihr Kaufpreis erhöht Nebenkosten, Darlehen und AfA-Basis. Die Küche ist Inventar: keine Grunderwerbsteuer, AfA über 10 Jahre, bezahlt aus Eigenkapital.</p>
      <p class="section-foot">Annahme zur Renovierung: Im Standard ist der Betrag im ersten Jahr Erhaltungsaufwand. Er senkt den Gewinn sofort und gilt in der Jahresbetrachtung als Ausgabe. Liegen Arbeiten in den ersten drei Jahren über 15 % des Gebäudeanteils, sind sie oft anschaffungsnahe Herstellungskosten. Dafür „Zur AfA“ wählen.</p>
      <div data-out="warnings"></div>`;
  }

  function assumptionsHTML() {
    return `<h2 class="section-label">Hinweis</h2>
      <details class="group">
        <summary>So rechnen wir</summary>
        <div class="about">
          <p>Nettomietrendite = (Jahreskaltmiete − Bewirtschaftung) ÷ Gesamtkosten. Zur Bewirtschaftung zählen nicht umlagefähige Kosten, Instandhaltung und Mietausfall. Zins und Tilgung bleiben draußen.</p>
          <p>Bruttomietrendite ist die Jahresmiete geteilt durch dieselben Gesamtkosten. Der Kaufpreisfaktor ist der Kaufpreis geteilt durch die Jahreskaltmiete der Wohnung.</p>
          <p>Cashflow brutto = Miete − nicht umlagefähige Kosten − Kreditrate. Cashflow netto zieht davon die Steuer des ersten Jahres und die Rücklagen ab. Der Monat ist ein Zwölftel dieses Jahres.</p>
          <p>Steuerlicher Gewinn = Miete − Zinsen − AfA − abzugsfähige Kosten. Tilgung und Rücklagen sind keine Werbungskosten.</p>
          <p>AfA-Basis = Gebäudeanteil von Kaufpreis, Garage und anteiligen Nebenkosten. Die Küche läuft daneben über zehn Jahre.</p>
          <p>Eigenkapitalrendite = (Cashflow netto + Tilgung) im ersten Jahr ÷ eingesetztes Geld.</p>
          <p>Alles bleibt auf diesem Gerät. Version ${escapeHtml(VERSION)}.</p>
        </div>
      </details>`;
  }

  function heroHTML(result) {
    const net = formatEuro(result.cfNetMonthly);
    const live = lastNetText !== '' && lastNetText !== net ? ' is-live' : '';
    lastNetText = net;
    const phaseNote = result.interestOnlyMonths > 0
      ? 'danach, im normalen Betrieb · ' + formatEuro(result.cfNetAnnual) + ' im Jahr'
      : 'im Monat · ' + formatEuro(result.cfNetAnnual) + ' im Jahr';
    return `<section class="hero">
      <p class="hero-kicker">Cashflow nach Steuern (netto)</p>
      <p class="hero-value${live} ${moneyClass(result.cfNetMonthly)}">${net}</p>
      <p class="hero-sub">${phaseNote}</p>
    </section>
    <p class="section-foot">Mehr AfA senkt den steuerlichen Gewinn und damit die Steuer. Dadurch steigt dieser Cashflow.</p>
    ${graceBlock(result)}
    <div class="metrics">
      <article class="metric"><span>Cashflow brutto</span><b class="${moneyClass(result.cfGrossMonthly)}">${formatEuro(result.cfGrossMonthly)}</b></article>
      <article class="metric"><span>Mietrendite netto</span><b>${formatPercent(result.netYield)}</b></article>
      <article class="metric"><span>Kaufpreisfaktor</span><b>${formatFactor(result.priceFactor)}</b></article>
      <article class="metric"><span>Eigenkapitalrendite</span><b class="${moneyClass(result.equityYield)}">${formatPercent(result.equityYield)}</b></article>
    </div>
    ${profitCard(result)}`;
  }

  function graceBlock(result) {
    if (!result.interestOnlyMonths) return '';
    const label = result.interestOnlyMonths === 1
      ? '1 Monat tilgungsfrei'
      : result.interestOnlyMonths + ' Monate tilgungsfrei';
    return `<h2 class="section-label">${label}</h2>
      <div class="group table-scroll"><table>
        <thead><tr><th></th><th>Während</th><th>Danach</th></tr></thead>
        <tbody>
          <tr><th>Monatsrate</th><td>${formatEuro(result.interestOnlyPayment)}</td><td>${formatEuro(result.monthlyPayment)}</td></tr>
          <tr><th>Cashflow vor Steuern</th><td class="${moneyClass(result.cfGrossDuring)}">${formatEuro(result.cfGrossDuring)}</td><td class="${moneyClass(result.cfGrossAfter)}">${formatEuro(result.cfGrossAfter)}</td></tr>
          <tr class="result"><th>Cashflow nach Steuern</th><td class="${moneyClass(result.cfNetDuring)}">${formatEuro(result.cfNetDuring)}</td><td class="${moneyClass(result.cfNetAfter)}">${formatEuro(result.cfNetAfter)}</td></tr>
        </tbody>
      </table></div>
      <p class="section-foot">Währenddessen zahlst du nur Zinsen, die Schuld bleibt gleich. Der Zins ist voll absetzbar. Danach läuft die normale Rate, der Cashflow ist dann derselbe wie ohne tilgungsfreie Monate.</p>`;
  }

  function profitCard(result) {
    const refund = result.taxYear < -0.004;
    const taxLabel = refund ? 'Steuererstattung' : 'Steuer';
    const taxMonthly = -result.taxYear / 12;
    const taxYearly = -result.taxYear;
    return `<section class="hero">
      <p class="hero-kicker">Steuerlicher Gewinn nach Steuern</p>
      <p class="hero-value ${moneyClass(result.profitAfterTaxMonthly)}">${formatEuro(result.profitAfterTaxMonthly)}</p>
      <p class="hero-sub">im Monat · ${formatEuro(result.profitAfterTaxYear)} im Jahr</p>
    </section>
    <div class="group table-scroll"><table>
      <thead><tr><th></th><th>Monat</th><th>Jahr</th></tr></thead>
      <tbody>
        <tr><th>Steuerlicher Gewinn</th><td class="${moneyClass(result.profitBeforeTaxMonthly)}">${formatEuro(result.profitBeforeTaxMonthly)}</td><td class="${moneyClass(result.profitBeforeTaxYear)}">${formatEuro(result.profitBeforeTaxYear)}</td></tr>
        <tr><th>${taxLabel}</th><td class="${moneyClass(taxMonthly)}">${formatEuro(taxMonthly)}</td><td class="${moneyClass(taxYearly)}">${formatEuro(taxYearly)}</td></tr>
        <tr class="result"><th>Steuerlicher Gewinn nach Steuern</th><td class="${moneyClass(result.profitAfterTaxMonthly)}">${formatEuro(result.profitAfterTaxMonthly)}</td><td class="${moneyClass(result.profitAfterTaxYear)}">${formatEuro(result.profitAfterTaxYear)}</td></tr>
      </tbody>
    </table></div>
    <p class="section-foot">Der steuerliche Gewinn ist Miete minus Zinsen, AfA und abzugsfähige Kosten. Mehr AfA macht ihn kleiner, die Steuer sinkt. Übrig bleibt der steuerliche Gewinn nach Steuern. Die Tilgung zählt hier nicht mit. Dein Geld auf dem Konto ist der Cashflow nach Steuern: da geht die ganze Kreditrate ab, und die gesparte Steuer erhöht ihn.</p>`;
  }

  function row(label, monthly, annual, kind) {
    const cls = kind === 'result' ? ' class="result"' : '';
    return `<tr${cls}><th>${label}</th><td>${formatEuro(monthly)}</td><td>${formatEuro(annual)}</td></tr>`;
  }

  function taxRows(result) {
    const monthly = result.runningTax / 12;
    if (result.runningTax < -0.004) return row('+ Steuerersparnis', -monthly, -result.runningTax);
    return row('− Steuer', monthly, result.runningTax);
  }

  function scenarioTable(title, rows, valueLabel, valueKey) {
    const body = rows.map((rowItem) => `<tr>
      <th>${escapeHtml(rowItem.label)}</th>
      <td>${formatEuro(rowItem[valueKey])}</td>
      <td class="${moneyClass(rowItem.cfGrossMonthly)}">${formatEuro(rowItem.cfGrossMonthly)}</td>
      <td class="${moneyClass(rowItem.cfNetMonthly)}">${formatEuro(rowItem.cfNetMonthly)}</td>
      <td>${formatPercent(rowItem.netYield)}</td>
    </tr>`).join('');
    return `<h2 class="section-label">${title}</h2><div class="group table-scroll"><table>
      <thead><tr><th>Szenario</th><th>${valueLabel}</th><th>Brutto</th><th>Netto</th><th>Rendite</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>`;
  }

  function detailsHTML(result) {
    const year1 = result.renovation > 0 ? `<h2 class="section-label">Erstes Jahr</h2>
      <div class="group table-scroll"><table><tbody>
        <tr><th>Laufender Cashflow netto</th><td>${formatEuro(result.cfNetAnnual)}</td></tr>
        <tr><th>− Renovierung bar</th><td>${formatEuro(result.renovationMode === 'expense' ? result.renovation : 0)}</td></tr>
        <tr><th>+ Steuerersparnis daraus</th><td>${formatEuro(result.renovationTaxShield)}</td></tr>
        <tr class="result"><th>= Jahr 1</th><td>${formatEuro(result.cfYear1Annual)}</td></tr>
      </tbody></table></div>
      <p class="section-foot">${result.renovationMode === 'expense'
        ? 'Der Betrag gilt als Ausgabe und senkt die Steuer. Der laufende Cashflow oben bleibt ohne diese Einmalzahlung.'
        : 'Der Betrag liegt in der AfA-Basis und wird aus Eigenkapital gezahlt.'}</p>` : '';

    return `
      <h2 class="section-label">Cashflow</h2>
      <div class="group table-scroll"><table>
        <thead><tr><th></th><th>Monat</th><th>Jahr</th></tr></thead>
        <tbody>
          ${row('Miete', result.rentMonthly, result.rentAnnual)}
          ${row('− Nicht umlagefähig', result.operatingMonthly, result.operatingAnnual)}
          ${row('− Kreditrate', result.monthlyPayment, result.annualPayment)}
          ${row('= Brutto', result.cfGrossMonthly, result.cfGrossAnnual, 'result')}
          ${taxRows(result)}
          ${row('− Instandhaltung', result.maintenanceMonthly, result.maintenanceAnnual)}
          ${row('− Mietausfall', result.vacancyMonthly, result.vacancyAnnual)}
          ${row('= Netto', result.cfNetMonthly, result.cfNetAnnual, 'result')}
        </tbody>
      </table></div>
      <p class="section-foot">Nettomietrendite: (Jahresmiete ${formatEuro(result.rentAnnual)} − Bewirtschaftung ${formatEuro(result.bewirtAnnual)}) ÷ Gesamtkosten ${formatEuro(result.totalCost)}. Bruttomietrendite ${formatPercent(result.grossYield)}.</p>

      <h2 class="section-label">Steuerlicher Gewinn</h2>
      <div class="group table-scroll"><table>
        <thead><tr><th></th><th>Jahr</th></tr></thead>
        <tbody>
          <tr><th>Miete</th><td>${formatEuro(result.rentAnnual)}</td></tr>
          <tr><th>− Zinsen</th><td>${formatEuro(result.interestYear)}</td></tr>
          <tr><th>− AfA Gebäude</th><td>${formatEuro(result.afaBuildingYear)}</td></tr>
          <tr><th>− AfA Küche</th><td>${formatEuro(result.afaKitchenYear)}</td></tr>
          <tr><th>− Abzugsfähige Kosten</th><td>${formatEuro(result.deductibleAnnual)}</td></tr>
          <tr class="result"><th>= Steuerlicher Gewinn</th><td class="${moneyClass(result.taxableProfitYear)}">${formatEuro(result.taxableProfitYear)}</td></tr>
          <tr><th>${result.taxYear >= 0 ? '− Steuer' : '+ Steuererstattung'}</th><td class="${moneyClass(-result.taxYear)}">${formatEuro(Math.abs(result.taxYear))}</td></tr>
          <tr class="result"><th>= Steuerlicher Gewinn nach Steuern</th><td class="${moneyClass(result.profitAfterTaxYear)}">${formatEuro(result.profitAfterTaxYear)}</td></tr>
          <tr><th>davon im Monat</th><td class="${moneyClass(result.profitAfterTaxMonthly)}">${formatEuro(result.profitAfterTaxMonthly)}</td></tr>
        </tbody>
      </table></div>
      <p class="section-foot">AfA-Basis ${formatEuro(result.afaBase)} · ${escapeHtml(result.useDegressive ? '5 % degressiv im ersten Jahr' : formatInput(result.linearAfaPercent) + ' % linear' + (result.afaRateFollowsYear ? '' : ', eigener Satz'))}. Rücklagen und Tilgung sind keine Werbungskosten.</p>

      <h2 class="section-label">Kauf und Darlehen</h2>
      <div class="group table-scroll"><table><tbody>
        <tr><th>Kaufpreis</th><td>${formatEuro(result.purchasePrice)}</td></tr>
        <tr><th>Grunderwerbsteuer</th><td>${formatEuro(result.transferTax)}</td></tr>
        <tr><th>Notar</th><td>${formatEuro(result.notary)}</td></tr>
        <tr><th>Grundbuch</th><td>${formatEuro(result.landRegister)}</td></tr>
        <tr><th>Makler</th><td>${formatEuro(result.broker)}</td></tr>
        <tr class="result"><th>Gesamtkosten Immobilie</th><td>${formatEuro(result.propertyCost)}</td></tr>
        <tr><th>Eigenkapital</th><td>${formatEuro(result.equity)}</td></tr>
        <tr class="result"><th>Darlehen</th><td>${formatEuro(result.loan)}</td></tr>
        <tr><th>Zins im ersten Jahr</th><td>${formatEuro(result.interestYear)}</td></tr>
        <tr><th>Tilgung im ersten Jahr</th><td>${formatEuro(result.principalYear)}</td></tr>
        <tr><th>Erster Monat</th><td>${formatEuro(result.interestFirstMonth)} Zins · ${formatEuro(result.principalFirstMonth)} Tilgung</td></tr>
        <tr class="result"><th>Restschuld nach ${formatInput(result.fixedYears)} Jahren</th><td>${formatEuro(result.remainingDebt)}</td></tr>
        <tr><th>Eingesetztes Geld</th><td>${formatEuro(result.cashInvested)}</td></tr>
      </tbody></table></div>
      <p class="section-foot">Die Rate bleibt über die Zinsbindung gleich. Innerhalb der Rate sinkt der Zins, die Tilgung steigt.</p>
      ${year1}
      ${scenarioTable('Mietsteigerung', result.rentScenarios, 'Miete', 'rentMonthly')}
      ${scenarioTable('Preisverhandlung', result.priceScenarios, 'Kaufpreis', 'purchasePrice')}
      ${assumptionsHTML()}`;
  }

  function warningsHTML(result) {
    if (!result.warnings.length) return '';
    const lines = result.warnings.map((text) => `<p class="cell">${escapeHtml(text)}</p>`).join('');
    return `<h2 class="section-label">Bitte prüfen</h2><div class="group warn-group">${lines}</div>`;
  }

  function stepHint(result) {
    const step = STEPS[store.ui.step];
    if (!step || store.ui.mode !== 'simple' || store.ui.tab !== 'rechner') return '';
    if (step.key === 'state') return `Grunderwerbsteuer ${formatInput(result.transferRate)} %, das sind ${formatEuro(result.transferTax)}.`;
    if (step.key === 'purchasePrice') return `Mit Nebenkosten liegst du bei ${formatEuro(result.propertyCost)}.`;
    if (step.key === 'coldRent') return `Im Jahr ${formatEuro(result.coldRent * 12)}. Kaufpreisfaktor ${formatFactor(result.priceFactor)}.`;
    if (step.key === 'area') return `Instandhaltung daraus: ${formatEuro(result.maintenanceMonthly)} im Monat.`;
    if (step.key === 'objectType') {
      const label = calc.OBJECT_TYPES[result.inputs.objectType] ? calc.OBJECT_TYPES[result.inputs.objectType].label : '';
      return `${label}. Grundstücksanteil ${formatInput(result.landShare)} %, AfA-Basis ${formatEuro(result.afaBase)}.`;
    }
    if (step.key === 'yearBuilt') return `AfA-Vorschlag: ${result.afaLinearLabel}.`;
    if (step.key === 'afa') {
      const used = result.useDegressive
        ? `Im ersten Jahr gelten 5 % degressiv. Dein linearer Satz ${formatInput(result.linearAfaPercent)} % bleibt gespeichert.`
        : `Verwendet werden ${formatInput(result.linearAfaPercent)} % linear.`;
      return `Vorschlag nach Baujahr: ${formatInput(result.suggestedAfaPercent)} %. ${used}`;
    }
    if (step.key === 'equity') return `Darlehen ${formatEuro(result.loan)}. Rate ${formatEuro(result.monthlyPayment)} im Monat.`;
    if (step.key === 'interestRate' || step.key === 'initialRepayment') {
      return `Kreditrate ${formatEuro(result.monthlyPayment)} im Monat. Im ersten Monat ${formatEuro(result.interestFirstMonth)} Zins und ${formatEuro(result.principalFirstMonth)} Tilgung.`;
    }
    return 'Unten im Tab Ergebnis stehen Cashflow, Rendite und die Aufstellung.';
  }

  function nameField() {
    const obj = activeObject();
    return `<div class="group name-group"><label class="cell stack"><span class="cell-label">Name</span><input class="name-input" data-rename="${escapeHtml(obj.id)}" maxlength="60" placeholder="z. B. ETW Innenstadt" autocomplete="off" autocapitalize="sentences" value="${escapeHtml(obj.name)}" aria-label="Name des Objekts"></label></div>`;
  }

  function listHTML() {
    const editing = listEditing ? ' is-editing' : '';
    const cards = store.objects.map((obj) => {
      const result = calc.calculate(obj.inputs);
      const active = obj.id === store.activeId ? ' is-active' : '';
      const id = escapeHtml(obj.id);
      return `<div class="swipe${active}${editing}" data-id="${id}">
        <div class="swipe-actions">
          <button type="button" data-action="start-rename" data-id="${id}">Umbenennen</button>
          <button type="button" data-action="duplicate" data-id="${id}">Duplizieren</button>
          <button type="button" class="swipe-delete" data-action="ask-delete" data-id="${id}">Löschen</button>
        </div>
        <div class="swipe-front">
          <label class="obj-rename">
            <input class="name-input" data-rename="${id}" maxlength="60" placeholder="z. B. ETW Innenstadt" autocomplete="off" autocapitalize="sentences" value="${escapeHtml(obj.name)}" aria-label="Name">
          </label>
          <button type="button" class="obj-main" data-action="activate" data-id="${id}">
            <span class="obj-title">${escapeHtml(obj.name)}</span>
            <span class="obj-price">Kaufpreis ${formatEuro(result.purchasePrice)}</span>
            <span class="obj-cf ${moneyClass(result.cfNetMonthly)}">${formatEuro(result.cfNetMonthly)}</span>
          </button>
          <div class="edit-actions">
            <button type="button" data-action="start-rename" data-id="${id}">Umbenennen</button>
            <button type="button" data-action="duplicate" data-id="${id}">Duplizieren</button>
            <button type="button" class="danger" data-action="ask-delete" data-id="${id}">Löschen</button>
          </div>
        </div>
      </div>`;
    }).join('');
    const banner = corrupt
      ? '<div class="group warn-group"><p class="cell">Die gespeicherten Daten ließen sich nicht lesen. Es wird nichts überschrieben.</p></div>'
      : '';
    return `${banner}
      <p class="section-foot" style="margin-top:8px">Tippe ein Objekt an, um es zu rechnen. Nach links wischen zeigt Umbenennen, Duplizieren und Löschen. Oder oben auf Bearbeiten.</p>
      ${cards}
      <button type="button" class="add-row" data-action="create">Neues Objekt</button>`;
  }

  function rechnerHTML() {
    return `${nameField()}${formHTML()}`;
  }

  function ergebnisHTML() {
    return `<div data-out="hero"></div>
      <div data-out="warnings"></div>
      <div data-out="details"></div>`;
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

  function syncControls(result) {
    const inputs = activeObject().inputs;
    setControl('equity', formatInput(result.equity), inputs.equityFollowsCosts);
    setControl('transferTaxRate', formatInput(inputs.transferTaxRate));
    setControl('landShare', formatInput(inputs.landShare));
    setControl('maintenancePerSqmYear', formatInput(inputs.maintenancePerSqmYear));
    setControl('afaRatePercent', formatInput(result.afaRateFollowsYear ? result.suggestedAfaPercent : result.linearAfaPercent), result.afaRateFollowsYear);
    const followAfa = document.querySelector('[data-field="afaRateFollowsYear"]');
    if (followAfa && document.activeElement !== followAfa) followAfa.checked = !!inputs.afaRateFollowsYear;
    const follow = document.querySelector('[data-field="equityFollowsCosts"]');
    if (follow && document.activeElement !== follow) follow.checked = !!inputs.equityFollowsCosts;
    const deg = document.querySelector('[data-field="degressiveAfa"]');
    if (deg) {
      deg.disabled = !result.degressiveAllowed;
      if (document.activeElement !== deg) deg.checked = !!inputs.degressiveAfa;
    }
    document.querySelectorAll('[data-action="segment"]').forEach((button) => {
      button.setAttribute('aria-pressed', String(inputs[button.dataset.key]) === button.dataset.value ? 'true' : 'false');
    });
    document.querySelectorAll('[data-action="mode"]').forEach((button) => {
      button.setAttribute('aria-pressed', button.dataset.value === store.ui.mode ? 'true' : 'false');
    });
  }

  function paint() {
    const result = calc.calculate(activeObject().inputs);
    lastResult = result;
    const blocks = {
      warnings: () => warningsHTML(result),
      stepHint: () => stepHint(result),
      costLine: () => `Jahresmiete ${formatEuro(result.coldRent * 12)}.`,
      sideCostLine: () => `Nebenkosten ${formatEuro(result.acquisitionCosts)}. Gesamtkosten mit Küche und Renovierung ${formatEuro(result.totalCost)}.`,
      afaLine: () => {
        const suggest = `Vorschlag nach Baujahr: ${formatInput(result.suggestedAfaPercent)} %.`;
        const used = result.useDegressive
          ? `Im ersten Jahr gelten 5 % degressiv. Dein linearer Satz ${formatInput(result.linearAfaPercent)} % bleibt gespeichert.`
          : `Verwendet: ${formatInput(result.linearAfaPercent)} % linear, das sind ${formatEuro(result.afaBuildingYear)} AfA im Jahr.`;
        return `${suggest} ${used}`;
      },
      financeLine: () => {
        const grace = result.interestOnlyMonths > 0
          ? ` Zuerst ${result.interestOnlyMonths} Monate nur ${formatEuro(result.interestOnlyPayment)} Zins, danach`
          : '';
        return `Darlehen ${formatEuro(result.loan)}.${grace} Rate ${formatEuro(result.monthlyPayment)} im Monat. Restschuld nach ${formatInput(result.fixedYears)} Jahren ${formatEuro(result.remainingDebt)}.`;
      },
      hero: () => heroHTML(result),
      details: () => detailsHTML(result),
    };
    document.querySelectorAll('[data-out]').forEach((el) => {
      const key = el.dataset.out;
      if (key === 'inlineTitle' || key === 'largeTitle') {
        el.textContent = screenTitle();
        return;
      }
      if (key === 'objectLine') {
        el.textContent = store.ui.tab === 'objekte' ? '' : (activeObject().name || '');
        return;
      }
      if (blocks[key]) el.innerHTML = blocks[key]();
    });
    syncControls(result);
    syncVisibility();
  }

  function tabBar() {
    return TABS.map((tab) => {
      const current = tab.id === store.ui.tab ? ' aria-current="page"' : '';
      return `<button type="button" data-action="tab" data-value="${tab.id}"${current}>${ICONS[tab.id]}<span>${tab.label}</span></button>`;
    }).join('');
  }

  function renderShell() {
    document.getElementById('app').innerHTML = `
      <header id="nav" class="nav">
        <div class="nav-row">
          <span class="nav-side left"><button type="button" class="nav-text" data-action="toggle-edit">Bearbeiten</button></span>
          <h1 class="inline-title" data-out="inlineTitle"></h1>
          <span class="nav-side"><span class="version">${escapeHtml(VERSION)}</span><button type="button" class="nav-create" data-action="create" aria-label="Neues Objekt">+</button></span>
        </div>
      </header>
      <main id="scroll">
        <h1 class="large-title" id="largeTitle" data-out="largeTitle"></h1>
        <button type="button" class="large-sub object-jump" data-action="tab" data-value="objekte" data-out="objectLine"></button>
        <div id="view"></div>
      </main>
      <nav class="tabbar" aria-label="Bereiche">${tabBar()}</nav>
      <div id="sheet" class="sheet" hidden></div>`;
    document.getElementById('scroll').addEventListener('scroll', onScroll, { passive: true });
  }

  function onScroll() {
    const scroll = document.getElementById('scroll');
    const nav = document.getElementById('nav');
    if (!scroll || !nav) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    nav.classList.toggle('is-compact', scroll.scrollTop > 28);
    const large = document.getElementById('largeTitle');
    if (!large) return;
    if (reduce) {
      large.style.opacity = '';
      return;
    }
    const fade = Math.max(0, 1 - scroll.scrollTop / 52);
    large.style.opacity = String(fade);
  }

  function renderView() {
    const view = document.getElementById('view');
    const tab = store.ui.tab;
    document.getElementById('app').dataset.tab = tab;
    if (tab === 'objekte') view.innerHTML = listHTML();
    else if (tab === 'ergebnis') view.innerHTML = ergebnisHTML();
    else view.innerHTML = rechnerHTML();
    view.classList.remove('is-entering');
    if (!stepAnim) {
      void view.offsetWidth;
      view.classList.add('is-entering');
    }
    document.querySelectorAll('[data-action="tab"]').forEach((button) => {
      if (button.dataset.value === tab) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    const editBtn = document.querySelector('[data-action="toggle-edit"]');
    if (editBtn) editBtn.textContent = listEditing ? 'Fertig' : 'Bearbeiten';
    const scroll = document.getElementById('scroll');
    if (scroll) scroll.scrollTop = 0;
    stepAnim = '';
    paint();
    onScroll();
  }

  function openDelete(id) {
    const obj = store.objects.find((item) => item.id === id);
    if (!obj) return;
    pendingDelete = id;
    const sheet = document.getElementById('sheet');
    sheet.hidden = false;
    sheet.innerHTML = `<div class="sheet-stack">
      <div class="sheet-group">
        <p>„${escapeHtml(obj.name)}“ wirklich löschen? Die Eingaben sind danach weg.</p>
        <button type="button" class="danger" data-action="confirm-delete">Löschen</button>
      </div>
      <div class="sheet-group">
        <button type="button" data-action="cancel-delete">Abbrechen</button>
      </div>
    </div>`;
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
      paint();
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
    if (action === 'tab') {
      store.ui.tab = button.dataset.value;
      save();
      renderView();
      return;
    }
    if (action === 'mode') {
      store.ui.mode = button.dataset.value === 'advanced' ? 'advanced' : 'simple';
      store.ui.tab = 'rechner';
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
      if (button.dataset.key === 'maintenanceMode') {
        const y = document.getElementById('scroll').scrollTop;
        renderView();
        document.getElementById('scroll').scrollTop = y;
        onScroll();
      } else {
        paint();
      }
      return;
    }
    if (action === 'next') {
      stepAnim = 'forward';
      if (store.ui.step >= STEPS.length - 1) store.ui.mode = 'advanced';
      else store.ui.step += 1;
      save();
      renderView();
      return;
    }
    if (action === 'prev') {
      stepAnim = 'back';
      store.ui.step = Math.max(0, store.ui.step - 1);
      save();
      renderView();
      return;
    }
    if (action === 'create') {
      const obj = createObject('Neues Objekt');
      store.objects.push(obj);
      store.activeId = obj.id;
      store.ui.step = 0;
      store.ui.tab = 'rechner';
      save();
      renderView();
      return;
    }
    if (action === 'activate') {
      const row = button.closest('.swipe');
      if (row && row.classList.contains('is-open')) {
        row.classList.remove('is-open');
        const front = row.querySelector('.swipe-front');
        if (front) front.style.transform = '';
        return;
      }
      store.activeId = button.dataset.id;
      store.ui.tab = 'rechner';
      listEditing = false;
      save();
      renderView();
      return;
    }
    if (action === 'toggle-edit') {
      listEditing = !listEditing;
      store.ui.tab = 'objekte';
      renderView();
      return;
    }
    if (action === 'start-rename') {
      const row = button.closest('.swipe');
      if (!row) return;
      row.classList.add('is-renaming');
      row.classList.remove('is-open');
      const front = row.querySelector('.swipe-front');
      if (front) front.style.transform = '';
      const input = row.querySelector('[data-rename]');
      if (input) input.focus();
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
    }
  }

  function bindSwipe() {
    let gesture = null;
    document.body.addEventListener('touchstart', (event) => {
      const row = event.target.closest('.swipe');
      if (!row || event.touches.length !== 1) {
        gesture = null;
        return;
      }
      gesture = {
        row: row,
        x: event.touches[0].clientX,
        y: event.touches[0].clientY,
        axis: '',
        dx: 0,
      };
    }, { passive: true });
    document.body.addEventListener('touchmove', (event) => {
      if (!gesture || !gesture.row) return;
      const dx = event.touches[0].clientX - gesture.x;
      const dy = event.touches[0].clientY - gesture.y;
      if (!gesture.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (gesture.axis !== 'x') return;
      event.preventDefault();
      gesture.dx = dx;
      const base = gesture.row.classList.contains('is-open') ? -264 : 0;
      const next = Math.min(0, Math.max(-264, base + dx));
      const front = gesture.row.querySelector('.swipe-front');
      if (front) front.style.transform = 'translateX(' + next + 'px)';
    }, { passive: false });
    document.body.addEventListener('touchend', () => {
      if (!gesture || !gesture.row) {
        gesture = null;
        return;
      }
      const row = gesture.row;
      const front = row.querySelector('.swipe-front');
      if (gesture.axis === 'x' && gesture.dx < -48) {
        document.querySelectorAll('.swipe.is-open').forEach((item) => {
          if (item !== row) item.classList.remove('is-open');
        });
        row.classList.add('is-open');
      } else if (gesture.axis === 'x' && gesture.dx > 36) {
        row.classList.remove('is-open');
      }
      if (front) front.style.transform = '';
      gesture = null;
    });
  }

  function boot() {
    load();
    renderShell();
    renderView();
    document.body.addEventListener('input', onInput);
    document.body.addEventListener('change', onInput);
    document.body.addEventListener('click', onClick);
    bindSwipe();
    document.body.addEventListener('focusout', (event) => {
      const rename = event.target.closest && event.target.closest('[data-rename]');
      if (!rename) return;
      const obj = store.objects.find((item) => item.id === rename.dataset.rename);
      if (obj && !String(obj.name).trim()) {
        const others = store.objects.filter((item) => item.id !== obj.id).map((item) => item.name);
        obj.name = calc.nextObjectName(others);
        rename.value = obj.name;
        save();
        paint();
      }
    });
    if ('serviceWorker' in navigator) {
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        reloaded = true;
        window.location.reload();
      });
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      });
    }
  }

  boot();
})();
