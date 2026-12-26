'use strict';
/* DouBudget v1.1.0 — budget par période de paie, 166 devises, données 100 % locales.
   Aucun compte, aucune publicité, aucune connexion bancaire. */
const APP_VERSION = '1.1.0';
const STORE_KEY = 'doubudget.v1';
const AFRICA = ['DZD','MAD','TND','LYD','EGP','MRU','XOF','XAF','NGN','GHS','KES','ETB','ZAR','AOA','BWP','BIF','CVE','KMF','CDF','DJF','ERN','GMD','GNF','LSL','LRD','MGA','MWK','MUR','MZN','NAD','RWF','STN','SCR','SLE','SOS','SSP','SDG','SZL','TZS','UGX','ZMW','ZWG'];
const COUNTRIES = {DZD:'Algérie',MAD:'Maroc',TND:'Tunisie',LYD:'Libye',EGP:'Égypte',MRU:'Mauritanie',
 XOF:'Sénégal Mali Niger Burkina Faso Bénin Togo Côte d’Ivoire Guinée-Bissau',
 XAF:'Cameroun Tchad Congo Gabon Centrafrique Guinée équatoriale',NGN:'Nigeria',GHS:'Ghana',KES:'Kenya',
 ETB:'Éthiopie',ZAR:'Afrique du Sud',AOA:'Angola',BWP:'Botswana',BIF:'Burundi',CVE:'Cap-Vert',
 KMF:'Comores',CDF:'Congo RDC',DJF:'Djibouti',ERN:'Érythrée',GMD:'Gambie',GNF:'Guinée',LSL:'Lesotho',
 LRD:'Liberia',MGA:'Madagascar',MWK:'Malawi',MUR:'Maurice',MZN:'Mozambique',NAD:'Namibie',RWF:'Rwanda',
 STN:'Sao Tomé',SCR:'Seychelles',SLE:'Sierra Leone',SOS:'Somalie',SSP:'Soudan du Sud',SDG:'Soudan',
 SZL:'Eswatini',TZS:'Tanzanie',UGX:'Ouganda',ZMW:'Zambie',ZWG:'Zimbabwe',EUR:'France Europe euro',
 USD:'États-Unis dollar',GBP:'Royaume-Uni livre',CHF:'Suisse',CAD:'Canada',TRY:'Turquie',SAR:'Arabie saoudite',
 AED:'Émirats Dubaï',QAR:'Qatar',KWD:'Koweït',CNY:'Chine yuan',JPY:'Japon yen',INR:'Inde roupie'};
const FAV = ['EUR','DZD','MAD','TND','XOF','USD','GBP'];
const DAY = 86400000;
const FREQUENCIES = [['weekly','Hebdomadaire'],['biweekly','Quinzaine'],['monthly','Mensuel']];
const BILL_CATALOG = ['Loyer','Charges de copropriété','Électricité','Gaz','Eau','Internet / Box',
 'Téléphone mobile','Téléphone conjoint','Assurance habitation','Assurance véhicule','Assurance mobile',
 'Mutuelle santé','Crédit voiture','Crédit immobilier','Crédit consommation','Huissier','Impôts',
 'Taxe foncière','Cantine / école','Garde d’enfants','Abonnements (Netflix, etc.)','Salle de sport',
 'Transport / abonnement','Pension alimentaire'];
const STORE_PRESETS = ['Carrefour','Leclerc','Lidl','Aldi','Auchan','Intermarché','Super U','Casino',
 'Monoprix','Franprix','Picard','Grand Frais','Marché','Boucherie','Boulangerie','Pharmacie','Station-service'];
/* Taux Square (marché parallèle, cash EUR) relevé le 25/12/2026 — indicatif,
   il varie selon le lieu et le moment. Aucune source publique gratuite avec API/CORS
   fiable n'a été trouvée : taux embarqué daté, modifiable, source consultable en un tap.
   Ce n'est pas un taux P2P/USDT. */
const SQUARE_DEFAULT = {buy:275, sell:276, date:'2026-12-25',
  source:'Relevés Square Port-Saïd (voyagerdz, dinarsquare, squarealgerie, devisesdz)',
  url:'https://dinarsquare.com/taux-dinar-devise'};

let rates = Object.assign({}, window.BUNDLED_RATES || {EUR:1});
let ratesInfo = {date: window.BUNDLED_RATES_DATE || '', source:'taux embarqués (hors ligne)'};
let state = loadState();
let tab = 'home';
let editing = {bill:null, envelope:null, expense:null};
let simResult = '', simSub = '';
let setupFrequency = 'biweekly';
let setupBills = null; /* [{name, amount}] pendant l'assistant de configuration */
let setupDraft = {}; /* valeurs saisies, conservées quand on ajoute/enlève une charge */

function defaultState(){
  return {configured:false,
    settings:{income:0, frequency:'biweekly', lastPayday:'', savings:0,
      budgetCurrency:'EUR', displayCurrency:'EUR',
      dzdMode:'official', dzdManualRate:0, square:Object.assign({}, SQUARE_DEFAULT)},
    bills:[], envelopes:[], expenses:[], ratesCache:null};
}
/* Migration v1.0.x -> v1.1 : periodDays/nextPayday deviennent frequency/lastPayday,
   sans perdre aucune donnée. */
function migrateState(s){
  const st = s.settings || (s.settings = {});
  if(!st.frequency){
    st.frequency = st.periodDays === 7 ? 'weekly'
      : (st.periodDays >= 28 && st.periodDays <= 31) ? 'monthly' : 'biweekly';
  }
  if(!st.lastPayday && st.nextPayday){
    const next = parseDate(st.nextPayday);
    if(next) st.lastPayday = isoDate(addStep(next, st.frequency, -1));
  }
  if(!st.dzdMode) st.dzdMode = 'official';
  /* v1.1 : plus de pastilles devises sur l'accueil, l'accueil est dans la devise
     du budget. Réinitialisation unique de l'affichage (le choix reste possible
     ensuite dans l'onglet Devises). */
  if(!st.displayReset11){ st.displayCurrency = st.budgetCurrency || 'EUR'; st.displayReset11 = true; }
  if(!st.square || !(st.square.buy > 0)) st.square = Object.assign({}, SQUARE_DEFAULT);
  delete st.periodDays; delete st.nextPayday;
  return s;
}
function loadState(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if(!raw) return defaultState();
    const s = Object.assign(defaultState(), JSON.parse(raw));
    s.settings = Object.assign(defaultState().settings, s.settings||{});
    migrateState(s);
    if(s.ratesCache && s.ratesCache.rates){
      rates = s.ratesCache.rates;
      ratesInfo = {date:s.ratesCache.date||'', source:s.ratesCache.source||'dernier taux connu'};
    }
    return s;
  }catch(e){ return defaultState(); }
}
function save(){ try{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }catch(e){} }
function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function num(v){ const n = parseFloat(String(v).replace(',','.')); return isFinite(n) ? n : 0; }

const nameFmt = (()=>{ try{ return new Intl.DisplayNames(['fr'],{type:'currency'}); }catch(e){ return null; } })();
function nameOf(c){ try{ return (nameFmt && nameFmt.of(c)) || c; }catch(e){ return c; } }
function fmtCur(amount, cur){
  try{
    return new Intl.NumberFormat('fr-FR',{style:'currency',currency:cur,
      maximumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2}).format(amount);
  }catch(e){ return amount.toFixed(2) + ' ' + cur; }
}
/* Conversion : rates est en base EUR (1 EUR = rates[X] X), taux officiel.
   Pour le dinar algérien, Dou peut choisir le taux Square (parallèle) ou son
   propre taux : EUR -> DZD au taux d'achat, DZD -> EUR au taux de vente. */
function dzdRates(){
  const st = state.settings;
  if(st.dzdMode === 'square' && st.square && st.square.buy > 0)
    return {buy:st.square.buy, sell:st.square.sell > 0 ? st.square.sell : st.square.buy};
  if(st.dzdMode === 'manual' && st.dzdManualRate > 0)
    return {buy:st.dzdManualRate, sell:st.dzdManualRate};
  return null;
}
function toEur(amount, from){
  if(from === 'EUR') return amount;
  const dz = dzdRates();
  if(from === 'DZD' && dz) return amount / dz.sell;
  return rates[from] ? amount / rates[from] : 0;
}
function fromEur(amount, to){
  if(to === 'EUR') return amount;
  const dz = dzdRates();
  if(to === 'DZD' && dz) return amount * dz.buy;
  return rates[to] ? amount * rates[to] : 0;
}
function convert(amount, from, to){
  if(from === to) return amount;
  if(!rates[from] || !rates[to]) return 0;
  return fromEur(toEur(amount, from), to);
}
function fmtBudget(amountInBudget){ /* montant en devise du budget -> devise d'affichage */
  return fmtCur(convert(amountInBudget, state.settings.budgetCurrency, state.settings.displayCurrency),
                state.settings.displayCurrency);
}
function toBudget(amount, currency){ return convert(amount, currency, state.settings.budgetCurrency); }

/* ---------- Période de paie ---------- */
function parseDate(s){ if(!s) return null; const d = new Date(s + 'T00:00:00'); return isNaN(d) ? null : d; }
function isoDate(d){ return d.toISOString().slice(0,10); }
function todayStart(){ const d = new Date(); d.setHours(0,0,0,0); return d; }
/* Dou saisit la date de son DERNIER paiement ; l'app calcule la prochaine paie.
   Fréquences : hebdomadaire (7 j), quinzaine (14 j), mensuel (même jour du mois,
   borné aux mois courts : 31 janv. -> 28/29 févr., puis retour au 31). */
function addStep(date, frequency, steps){
  const d = new Date(date.getTime());
  if(frequency === 'monthly'){
    const anchorDay = d.getDate();
    const target = new Date(d.getFullYear(), d.getMonth() + steps, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(anchorDay, lastDay));
    return target;
  }
  return new Date(d.getTime() + steps * (frequency === 'weekly' ? 7 : 14) * DAY);
}
/* Prochaine paie à partir d'une date de dernier paiement et d'une fréquence.
   Si le dernier paiement est dans le futur, c'est lui la prochaine paie. */
function nextPaydayFrom(last, frequency, today){
  today = today || todayStart();
  if(frequency === 'monthly'){
    const anchorDay = last.getDate();
    const candidate = k => {
      const m = new Date(last.getFullYear(), last.getMonth() + k, 1);
      const lastDay = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      return new Date(m.getFullYear(), m.getMonth(), Math.min(anchorDay, lastDay));
    };
    if(last > today) return {start: candidate(-1), next: candidate(0)};
    let k = (today.getFullYear() - last.getFullYear()) * 12 + (today.getMonth() - last.getMonth());
    while(candidate(k) > today) k--;
    while(candidate(k + 1) <= today) k++;
    return {start: candidate(k), next: candidate(k + 1)};
  }
  let start = new Date(last.getTime()), next = addStep(start, frequency, 1);
  if(start > today){ next = start; start = addStep(next, frequency, -1); return {start, next}; }
  let guard = 0;
  while(next <= today && guard++ < 600){ start = next; next = addStep(start, frequency, 1); }
  return {start, next};
}
function periodInfo(){
  const s = state.settings;
  const frequency = s.frequency || 'biweekly';
  const today = todayStart();
  const last = parseDate(s.lastPayday) || today;
  const {start, next} = nextPaydayFrom(last, frequency, today);
  const periodDays = Math.max(1, Math.round((next - start) / DAY));
  const daysLeft = Math.max(1, Math.round((next - today) / DAY));
  const elapsed = Math.min(periodDays, Math.max(0, Math.round((today - start) / DAY)));
  return {start, next, periodDays, daysLeft, elapsed, frequency};
}
function frequencyLabel(f){
  const found = FREQUENCIES.find(([id]) => id === f);
  return found ? found[1].toLowerCase() : 'quinzaine';
}
function expensesInPeriod(){
  const p = periodInfo();
  return state.expenses.filter(e => {
    const d = parseDate(e.date); return d && d >= p.start && d < p.next;
  });
}
function monthlyBillsTotal(){ return state.bills.reduce((a,b)=>a+(+b.amount||0),0); }
function billsPerPeriod(){
  const f = state.settings.frequency || 'biweekly';
  if(f === 'monthly') return monthlyBillsTotal();
  return monthlyBillsTotal() * 12 * (f === 'weekly' ? 7 : 14) / 365;
}
function budgetSummary(){
  const s = state.settings, p = periodInfo();
  const spent = expensesInPeriod().reduce((a,e)=>a+(+e.converted||0),0);
  const fixed = billsPerPeriod();
  const left = (s.income||0) - (s.savings||0) - fixed - spent;
  const perDay = left / p.daysLeft;
  const projectedSpend = p.elapsed > 0 ? spent / p.elapsed * p.periodDays : spent;
  const forecast = (s.income||0) - (s.savings||0) - fixed - projectedSpend;
  return {spent, fixed, left, perDay, forecast, period:p};
}

/* Détail du calcul en toutes lettres, dans la devise d'affichage.
   Ex. « 1 200 € de paie − 100 € d'épargne − 300 € de charges − 50 € dépensé = 750 € » */
function calcDetailText(sum){
  sum = sum || budgetSummary();
  return fmtBudget(state.settings.income||0) + ' de paie − ' +
    fmtBudget(state.settings.savings||0) + ' d’épargne − ' +
    fmtBudget(sum.fixed) + ' de charges − ' +
    fmtBudget(sum.spent) + ' dépensé = ' + fmtBudget(sum.left);
}

/* ---------- Taux en ligne ---------- */
function refreshRates(){
  const ctrl = ('AbortController' in window) ? new AbortController() : null;
  const timer = ctrl ? setTimeout(()=>ctrl.abort(), 8000) : null;
  fetch('https://open.er-api.com/v6/latest/EUR', ctrl ? {signal:ctrl.signal} : {})
    .then(r => r.json())
    .then(d => {
      if(timer) clearTimeout(timer);
      if(d && d.rates && d.rates.EUR){
        rates = d.rates;
        const date = d.time_last_update_unix
          ? new Date(d.time_last_update_unix*1000).toISOString().slice(0,10) : isoDate(new Date());
        ratesInfo = {date, source:'ExchangeRate-API (en ligne)'};
        state.ratesCache = {rates:d.rates, date, source:ratesInfo.source};
        save(); render();
      }
    })
    .catch(()=>{ if(timer) clearTimeout(timer); /* on garde le dernier taux connu, sans rien inventer */ });
}
function rateNoteText(){
  const d = ratesInfo.date ? new Date(ratesInfo.date+'T00:00:00').toLocaleDateString('fr-FR') : 'date inconnue';
  const dz = state.settings.dzdMode === 'square' ? 'Dinar algérien au taux Square (parallèle), indicatif. '
    : state.settings.dzdMode === 'manual' ? 'Dinar algérien à ton taux personnel. ' : '';
  return dz + 'Taux indicatifs du ' + d + ' — ' + ratesInfo.source + '. ' +
    Object.keys(rates).length + ' devises. Les banques et bureaux de change appliquent leur propre marge. ' +
    'Données 100 % locales sur cet appareil : aucun compte, aucune publicité, aucune connexion bancaire.';
}

/* ---------- Interface ---------- */
const TABS = [['home','⌂','Accueil'],['env','▦','Enveloppes'],['exp','✎','Dépenses'],
              ['cur','◎','Devises'],['set','⚙','Réglages']];
function toast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(t._h); t._h = setTimeout(()=>{ t.style.display='none'; }, 3400);
}
/* Choix de la monnaie du budget : cherchable, Afrique en premier, puis le monde.
   Valeur saisie « CODE — Nom », on ne garde que le code. */
function currencyPickerHtml(id, selected){
  const af = AFRICA.filter(c => rates[c]);
  const world = Object.keys(rates).sort().filter(c => !AFRICA.includes(c));
  const opt = c => '<option value="'+c+' — '+esc(nameOf(c))+'"></option>';
  return '<input id="'+id+'" type="text" list="'+id+'List" autocomplete="off" ' +
    'placeholder="Chercher ta monnaie : euro, dinar, dirham…" value="'+selected+' — '+esc(nameOf(selected))+'">' +
    '<datalist id="'+id+'List">' + af.map(opt).join('') + world.map(opt).join('') + '</datalist>';
}
function readCurrencyPicker(id, fallback){
  const el = document.getElementById(id);
  const code = el ? String(el.value).trim().slice(0,3).toUpperCase() : '';
  return rates[code] ? code : fallback;
}
function currencyOptions(selected){
  return Object.keys(rates).sort().map(c =>
    '<option value="'+c+'"'+(c===selected?' selected':'')+'>'+c+' — '+esc(nameOf(c))+'</option>').join('');
}
function renderNav(){
  document.getElementById('bottomNav').innerHTML = TABS.map(([id,ic,lab]) =>
    '<button data-tab="'+id+'" class="'+(tab===id?'on':'')+'"><span class="ic">'+ic+'</span>'+lab+'</button>').join('');
  document.querySelectorAll('#bottomNav [data-tab]').forEach(b =>
    b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo({top:0}); });
}
function render(){
  renderNav();
  document.getElementById('rateNote').textContent = rateNoteText();
  const main = document.getElementById('main');
  if(!state.configured){ main.innerHTML = setupHtml(); bindSetup(); return; }
  if(tab==='home'){ main.innerHTML = homeHtml(); bindHome(); }
  else if(tab==='env'){ main.innerHTML = envHtml(); bindEnv(); }
  else if(tab==='exp'){ main.innerHTML = expHtml(); bindExp(); }
  else if(tab==='cur'){ main.innerHTML = curHtml(); bindCur(); }
  else { main.innerHTML = setHtml(); bindSet(); }
}

/* Boutons de fréquence cliquables (pas de case numérique). */
function frequencyButtonsHtml(idPrefix, current){
  return '<div class="segmented" role="group" aria-label="Fréquence de la paie">' +
    FREQUENCIES.map(([id,lab]) =>
      '<button type="button" class="seg'+(id===current?' on':'')+'" data-freq="'+id+'" id="'+idPrefix+id+'">'+lab+'</button>').join('') +
    '</div>';
}
function bindFrequencyButtons(idPrefix, onPick){
  FREQUENCIES.forEach(([id]) => {
    const b = document.getElementById(idPrefix+id);
    if(b) b.onclick = () => {
      FREQUENCIES.forEach(([other]) => {
        const el = document.getElementById(idPrefix+other);
        if(el) el.classList.toggle('on', other === id);
      });
      onPick(id);
    };
  });
}
function billCatalogOptions(excludeNames){
  const taken = (excludeNames||[]).map(n => norm(n));
  return BILL_CATALOG.filter(n => !taken.includes(norm(n)))
    .map(n => '<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');
}

/* ----- Assistant de configuration (premier lancement, aucun chiffre personnel prérempli) ----- */
const SETUP_BILLS_DEFAULT = ['Loyer','Électricité','Internet / Box','Téléphone mobile',
  'Assurance habitation','Assurance véhicule','Mutuelle santé'];
const SETUP_ENVS = ['Courses','Carburant','Famille','Maison','Loisirs','Imprévus'];
function setupHtml(){
  if(!setupBills) setupBills = SETUP_BILLS_DEFAULT.map(name => ({name, amount:''}));
  const today = isoDate(todayStart());
  return '<h2>Bienvenue dans DouBudget</h2>' +
  '<p class="setup-intro">Ton budget par période de paie, dans toutes les devises du monde. ' +
  'Réponds à ces quelques questions : tout reste sur ton téléphone, sans compte et sans publicité.</p>' +
  '<div class="card">' +
   '<label class="flabel">Ta monnaie (celle de ton budget)</label>' + currencyPickerHtml('suCur', setupDraft.suCur || 'EUR') +
  '<label class="flabel">Combien tu reçois à chaque paie ?</label><input id="suIncome" type="number" inputmode="decimal" placeholder="Ex. 1200" value="'+esc(setupDraft.suIncome||'')+'">' +
  '<label class="flabel">Tu es payé comment ?</label>' + frequencyButtonsHtml('suFreq-', setupFrequency) +
  '<label class="flabel">Date de ton dernier paiement</label><input id="suLast" type="date" value="'+esc(setupDraft.suLast || today)+'">' +
  '<p class="muted" style="margin:4px 2px 0">Donne juste la date du dernier paiement reçu : ' +
  'l’application calcule elle-même la date de la prochaine paie.</p>' +
  '<label class="flabel">Épargne à protéger à chaque paie</label><input id="suSavings" type="number" inputmode="decimal" placeholder="Ex. 100" value="'+esc(setupDraft.suSavings||'')+'">' +
  '</div>' +
  '<h3>Tes charges fixes par mois</h3><div class="card">' +
  '<p class="muted" style="margin-top:0">Remplis celles qui te concernent, enlève les autres, ' +
  'et ajoute les tiennes depuis la liste ou avec ton propre nom.</p>' +
  setupBills.map((b,i) =>
    '<div class="bill-row"><span class="bill-name">'+esc(b.name)+'</span>' +
    '<input type="number" inputmode="decimal" placeholder="0" id="suBill'+i+'" value="'+esc(b.amount)+'">' +
    '<button type="button" class="cta small danger" data-su-del-bill="'+i+'" aria-label="Enlever '+esc(b.name)+'">✕</button></div>').join('') +
  '<label class="flabel">Ajouter une charge depuis la liste</label>' +
  '<div class="add-row"><select id="suBillCatalog">'+billCatalogOptions(setupBills.map(b=>b.name))+'</select>' +
  '<button type="button" class="cta small" id="suBillAddCatalog">+ Ajouter</button></div>' +
  '<label class="flabel">Ou avec ton propre nom</label>' +
  '<div class="add-row"><input id="suBillFree" type="text" placeholder="Ex. Assurance habitation">' +
  '<button type="button" class="cta small" id="suBillAddFree">+ Ajouter</button></div>' +
  '</div>' +
  '<h3>Tes enveloppes par période (modifiable ensuite)</h3><div class="card">' +
  SETUP_ENVS.map((n,i)=>'<label class="flabel">'+n+'</label><input type="number" inputmode="decimal" placeholder="0" id="suEnv'+i+'" value="'+esc(setupDraft['suEnv'+i]||'')+'">').join('') +
  '</div>' +
  '<h3>Vérifie bien tes montants</h3><div class="card recap" id="suRecap"></div>' +
  '<button class="cta" id="suStart">C’est juste, commencer</button>' +
  '<p class="note">Tu pourras tout modifier ensuite dans Réglages, Enveloppes et Dépenses.</p>';
}
function syncSetupBillsFromDom(){
  if(!setupBills) return;
  setupBills.forEach((b,i) => {
    const el = document.getElementById('suBill'+i);
    if(el) b.amount = el.value;
  });
  ['suIncome','suLast','suSavings'].forEach(id => {
    const el = document.getElementById(id);
    if(el) setupDraft[id] = el.value;
  });
  if(document.getElementById('suCur')) setupDraft.suCur = readCurrencyPicker('suCur', setupDraft.suCur || 'EUR');
  SETUP_ENVS.forEach((_,i) => {
    const el = document.getElementById('suEnv'+i);
    if(el) setupDraft['suEnv'+i] = el.value;
  });
}
function setupValues(){
  syncSetupBillsFromDom();
  const frequency = setupFrequency;
  const monthly = setupBills.reduce((a,b)=>a+Math.max(0,num(b.amount)),0);
  const envTotal = SETUP_ENVS.reduce((a,_,i)=>{
    const el = document.getElementById('suEnv'+i);
    return a + (el ? Math.max(0,num(el.value)) : 0);
  },0);
  const last = document.getElementById('suLast').value;
  const lastDate = parseDate(last);
  const period = lastDate ? nextPaydayFrom(lastDate, frequency) : null;
  const periodDays = period ? Math.max(1, Math.round((period.next-period.start)/DAY)) : 14;
  const fixedPerPeriod = frequency === 'monthly' ? monthly
    : monthly * 12 * (frequency === 'weekly' ? 7 : 14) / 365;
  return {cur:readCurrencyPicker('suCur', setupDraft.suCur || 'EUR'),
    income:num(document.getElementById('suIncome').value), frequency, last,
    next: period ? period.next : null, periodDays,
    savings:Math.max(0,num(document.getElementById('suSavings').value)),
    monthly, envTotal, fixedPerPeriod};
}
function updateSetupRecap(){
  const el = document.getElementById('suRecap'); if(!el) return;
  const v = setupValues();
  const f = a => fmtCur(a, v.cur);
  const left = v.income - v.savings - v.fixedPerPeriod;
  const nextStr = v.next ? v.next.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'}) : '—';
  el.innerHTML =
    '<div class="kv"><span>Paie</span><b>'+f(v.income)+' · '+frequencyLabel(v.frequency)+'</b></div>' +
    '<div class="kv"><span>Prochaine paie (calculée)</span><b>'+nextStr+'</b></div>' +
    '<div class="kv"><span>Épargne protégée</span><b>'+f(v.savings)+' par période</b></div>' +
    '<div class="kv"><span>Charges fixes</span><b>'+f(v.monthly)+' / mois</b></div>' +
    '<div class="kv"><span>Part des charges par période</span><b>'+f(v.fixedPerPeriod)+'</b></div>' +
    (v.envTotal>0 ? '<div class="kv"><span>Total des enveloppes</span><b>'+f(v.envTotal)+' par période</b></div>' : '') +
    '<div class="kv"><span>Reste estimé par période</span><b>'+f(left)+'</b></div>' +
    '<div class="kv"><span>Soit par jour</span><b>'+f(left/v.periodDays)+'</b></div>' +
    '<p class="muted" style="margin:10px 0 0">Relis bien chaque montant : une faute de frappe ' +
    '(par exemple un chiffre en trop sur la paie) fausserait tout le budget. ' +
    'Tu pourras quand même tout corriger ensuite dans Réglages.</p>' +
    (v.income>0 && left<0 ? '<p class="warn-text">Attention : avec ces montants, les charges et l’épargne dépassent la paie.</p>' : '');
}
function addSetupBill(name){
  syncSetupBillsFromDom();
  name = String(name||'').trim();
  if(!name){ toast('Écris le nom de la charge'); return; }
  if(setupBills.some(b => norm(b.name) === norm(name))){
    toast('« '+name+' » est déjà dans ta liste'); return;
  }
  setupBills.push({name, amount:''});
  render();
  const input = document.getElementById('suBill'+(setupBills.length-1));
  if(input){ input.focus(); input.scrollIntoView({block:'center'}); }
}
function bindSetup(){
  bindFrequencyButtons('suFreq-', id => { setupFrequency = id; updateSetupRecap(); });
  document.querySelectorAll('#main input, #main select').forEach(el => {
    el.addEventListener('input', updateSetupRecap);
    el.addEventListener('change', updateSetupRecap);
  });
  document.querySelectorAll('[data-su-del-bill]').forEach(b => b.onclick = () => {
    syncSetupBillsFromDom();
    setupBills.splice(+b.dataset.suDelBill, 1);
    render();
  });
  document.getElementById('suBillAddCatalog').onclick = () =>
    addSetupBill(document.getElementById('suBillCatalog').value);
  document.getElementById('suBillAddFree').onclick = () =>
    addSetupBill(document.getElementById('suBillFree').value);
  updateSetupRecap();
  document.getElementById('suStart').onclick = () => {
    const v = setupValues();
    if(v.income <= 0){ toast('Entre le montant de ta paie pour commencer'); return; }
    if(!v.last){ toast('Donne la date de ton dernier paiement'); return; }
    state.settings = {income:v.income, frequency:v.frequency, lastPayday:v.last,
      savings:v.savings, budgetCurrency:v.cur, displayCurrency:v.cur,
      dzdMode:'official', dzdManualRate:0, square:Object.assign({}, SQUARE_DEFAULT)};
    state.bills = setupBills
      .map(b => ({id:uid(), name:b.name, amount:Math.max(0,num(b.amount)), day:1}))
      .filter(b => b.amount > 0);
    state.envelopes = SETUP_ENVS.map((n,i)=>({id:uid(), name:n,
      amount:Math.max(0,num(document.getElementById('suEnv'+i).value))}));
    state.configured = true; setupBills = null; setupDraft = {}; save(); tab='home'; render();
    toast('C’est prêt ! Bon budget, Dou.');
  };
}

/* ----- Accueil ----- */
function homeHtml(){
  const s = state.settings, sum = budgetSummary(), p = sum.period;
  const nextStr = p.next.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'});
  return '<div class="card hero'+(sum.left<0?' negative':'')+'">' +
    '<div class="label">Tu peux dépenser, par jour</div>' +
    '<div class="big">'+fmtBudget(sum.perDay)+'</div>' +
    '<div class="sub">Il reste <b>'+fmtBudget(sum.left)+'</b> pour '+p.daysLeft+' jour'+(p.daysLeft>1?'s':'')+
    ', jusqu’à ta prochaine paie ('+nextStr+'). Charges fixes et épargne déjà mises de côté.</div>' +
    '<div class="calc-detail">'+esc(calcDetailText(sum))+'</div></div>' +
  '<div class="grid">' +
    '<button type="button" class="mini tappable" id="payCard" aria-label="Modifier le montant de la paie">' +
      '<span class="row"><span class="label">Paie · '+frequencyLabel(p.frequency)+'</span>' +
      '<span class="edit-hint">Modifier ›</span></span>' +
      '<span class="v">'+fmtBudget(s.income)+'</span></button>' +
    '<div class="mini"><div class="label">Épargne protégée</div><div class="v">'+fmtBudget(s.savings)+'</div></div>' +
    '<div class="mini"><div class="label">Charges fixes / période</div><div class="v">'+fmtBudget(sum.fixed)+'</div>' +
      '<div class="muted">'+fmtBudget(monthlyBillsTotal())+' par mois</div></div>' +
    '<div class="mini"><div class="label">Dépensé cette période</div><div class="v">'+fmtBudget(sum.spent)+'</div></div>' +
  '</div>' +
  '<div class="card"><div class="label">Prévision de fin de période</div>' +
    '<div class="kv"><span>Si tu continues au même rythme</span><b>'+fmtBudget(sum.forecast)+'</b></div>' +
    '<div class="muted">'+(sum.forecast>=0
      ? 'Tu finirais la période dans le vert, épargne intacte.'
      : 'Attention : à ce rythme, il manquerait '+fmtBudget(-sum.forecast)+' en fin de période.')+'</div></div>' +
  '<h2>Je peux me le permettre ?</h2><div class="card">' +
    '<div class="muted">Prix de l’achat, en '+esc(s.displayCurrency)+'</div>' +
    '<input id="simAmount" type="number" inputmode="decimal" placeholder="Ex. 50">' +
    '<button class="cta" id="simBtn">Vérifier</button>' +
    (simResult ? '<div class="result">'+esc(simResult)+'</div><div class="sub" style="text-align:center">'+esc(simSub)+'</div>' : '') +
  '</div>' +
  '<h2>Ajout rapide d’une dépense</h2><div class="card">' + expenseFormHtml('q') + '</div>';
}
/* Enseignes : celles déjà utilisées par Dou d'abord (les plus fréquentes/récentes),
   puis la liste des enseignes françaises. Saisie libre toujours possible. */
function usedStores(){
  const stats = {};
  state.expenses.forEach(e => {
    const name = (e.store||'').trim(); if(!name) return;
    const key = norm(name);
    if(!stats[key]) stats[key] = {name, count:0, last:''};
    stats[key].count++;
    if(e.date > stats[key].last) stats[key].last = e.date;
  });
  return Object.values(stats).sort((a,b) => b.count-a.count || b.last.localeCompare(a.last))
    .map(x => x.name);
}
function storeOptions(){
  const used = usedStores();
  const rest = STORE_PRESETS.filter(n => !used.some(u => norm(u) === norm(n)));
  return [...used, ...rest];
}
function storeTotalsInPeriod(){
  const totals = {};
  expensesInPeriod().forEach(e => {
    const name = (e.store||'').trim(); if(!name) return;
    if(!totals[name]) totals[name] = {name, total:0, count:0};
    totals[name].total += (+e.converted||0); totals[name].count++;
  });
  return Object.values(totals).sort((a,b) => b.total-a.total);
}
function expenseFormHtml(prefix, ed){
  const today = isoDate(todayStart());
  return '<input id="'+prefix+'Amount" type="number" inputmode="decimal" placeholder="Montant">' +
  '<label class="flabel">Devise de la dépense</label><select id="'+prefix+'Cur">'+currencyOptions(state.settings.displayCurrency)+'</select>' +
  '<label class="flabel">Enveloppe</label><select id="'+prefix+'Env">' +
    state.envelopes.map(e=>'<option value="'+e.id+'">'+esc(e.name)+'</option>').join('') +
    '<option value="">Sans enveloppe</option></select>' +
  '<label class="flabel">Date</label><input id="'+prefix+'Date" type="date" value="'+esc(setupDraft.suLast || today)+'">' +
  '<label class="flabel">Note (optionnel)</label><input id="'+prefix+'Note" type="text" placeholder="Ex. courses au marché">' +
  '<button class="cta" id="'+prefix+'Add">Ajouter la dépense</button>';
}
function readExpenseForm(prefix){
  const amount = num(document.getElementById(prefix+'Amount').value);
  const currency = document.getElementById(prefix+'Cur').value;
  const envelopeId = document.getElementById(prefix+'Env').value;
  const date = document.getElementById(prefix+'Date').value || isoDate(todayStart());
  const note = document.getElementById(prefix+'Note').value.trim();
  const storeEl = document.getElementById(prefix+'Store');
  const store = storeEl ? storeEl.value.trim() : '';
  if(amount <= 0){ toast('Entre un montant'); return null; }
  return {amount, currency, envelopeId, date, note, store, converted: toBudget(amount, currency)};
}
function bindHome(){
  document.getElementById('payCard').onclick = () => {
    tab = 'set'; render(); window.scrollTo({top:0});
    const income = document.getElementById('setIncome');
    if(income){ income.focus(); income.select(); }
  };
  document.getElementById('simBtn').onclick = () => {
    const a = num(document.getElementById('simAmount').value);
    if(a <= 0){ toast('Entre le prix de l’achat'); return; }
    const sum = budgetSummary();
    const cost = toBudget(a, state.settings.displayCurrency);
    const leftAfter = sum.left - cost;
    if(leftAfter >= 0){
      simResult = 'Oui, c’est possible ✓';
      simSub = 'Après cet achat : ' + fmtBudget(leftAfter / sum.period.daysLeft) +
               ' par jour, épargne toujours protégée.';
    } else {
      simResult = 'Attention, ça dépasse';
      simSub = 'Il manquerait ' + fmtBudget(-leftAfter) +
               ' sur la période, ou il faudrait toucher à l’épargne.';
    }
    render();
  };
  document.getElementById('qAdd').onclick = () => {
    const e = readExpenseForm('q'); if(!e) return;
    state.expenses.unshift(Object.assign({id:uid()}, e)); save(); render();
    toast('Dépense ajoutée : ' + fmtCur(e.amount, e.currency) +
          (e.currency !== state.settings.budgetCurrency ? ' ('+fmtBudget(e.converted)+')' : ''));
  };
}

/* ----- Enveloppes ----- */
function envelopeSpent(id){
  return expensesInPeriod().filter(e=>e.envelopeId===id).reduce((a,e)=>a+(+e.converted||0),0);
}
function envHtml(){
  const rows = state.envelopes.map(e => {
    const spent = envelopeSpent(e.id);
    const pct = e.amount > 0 ? Math.min(100, spent/e.amount*100) : 0;
    return '<div class="env"><div class="row"><b>'+esc(e.name)+'</b><span>'+fmtBudget(spent)+' / '+fmtBudget(e.amount)+'</span></div>' +
      '<div class="bar"><i class="'+(pct>85?'warn':'')+'" style="width:'+pct+'%"></i></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">Reste '+fmtBudget(Math.max(0,e.amount-spent))+'</span>' +
      '<span class="item-actions"><button class="cta small ghost" data-edit-env="'+e.id+'">Modifier</button>' +
      '<button class="cta small danger" data-del-env="'+e.id+'">Supprimer</button></span></div></div>';
  }).join('');
  const ed = editing.envelope ? state.envelopes.find(e=>e.id===editing.envelope) : null;
  return '<h2>Enveloppes de la période</h2><div class="card">' +
    (rows || '<p class="muted">Aucune enveloppe pour le moment.</p>') + '</div>' +
  '<h3>'+(ed ? 'Modifier l’enveloppe' : 'Nouvelle enveloppe')+'</h3><div class="card">' +
    '<label class="flabel">Nom</label><input id="envName" type="text" value="'+(ed?esc(ed.name):'')+'" placeholder="Ex. Courses">' +
    '<label class="flabel">Budget par période ('+esc(state.settings.budgetCurrency)+')</label>' +
    '<input id="envAmount" type="number" inputmode="decimal" value="'+(ed?ed.amount:'')+'" placeholder="0">' +
    '<button class="cta" id="envSave">'+(ed?'Enregistrer':'Ajouter l’enveloppe')+'</button>' +
    (ed ? '<button class="cta ghost" id="envCancel">Annuler</button>' : '') + '</div>';
}
function bindEnv(){
  document.getElementById('envSave').onclick = () => {
    const name = document.getElementById('envName').value.trim();
    const amount = Math.max(0, num(document.getElementById('envAmount').value));
    if(!name){ toast('Donne un nom à l’enveloppe'); return; }
    if(editing.envelope){
      const e = state.envelopes.find(x=>x.id===editing.envelope);
      if(e){ e.name = name; e.amount = amount; }
      editing.envelope = null;
    } else state.envelopes.push({id:uid(), name, amount});
    save(); render(); toast('Enveloppe enregistrée');
  };
  const cancel = document.getElementById('envCancel');
  if(cancel) cancel.onclick = () => { editing.envelope = null; render(); };
  document.querySelectorAll('[data-edit-env]').forEach(b => b.onclick = () => { editing.envelope = b.dataset.editEnv; render(); });
  document.querySelectorAll('[data-del-env]').forEach(b => b.onclick = () => {
    const e = state.envelopes.find(x=>x.id===b.dataset.delEnv);
    if(e && confirm('Supprimer l’enveloppe « '+e.name+' » ? Les dépenses restent dans l’historique.')){
      state.envelopes = state.envelopes.filter(x=>x.id!==e.id);
      state.expenses.forEach(x=>{ if(x.envelopeId===e.id) x.envelopeId=''; });
      save(); render();
    }
  });
}

/* ----- Dépenses / historique ----- */
function envName(id){
  const e = state.envelopes.find(x=>x.id===id); return e ? e.name : 'Sans enveloppe';
}
function expHtml(){
  const list = [...state.expenses].sort((a,b)=> b.date.localeCompare(a.date));
  const rows = list.map(e =>
    '<div><span><b>'+fmtCur(e.amount, e.currency)+'</b>' +
    (e.currency !== state.settings.budgetCurrency ? ' <span class="muted">('+fmtBudget(e.converted)+')</span>' : '') +
    '<br><span class="muted">'+(e.store ? '<b>'+esc(e.store)+'</b> · ' : '')+esc(envName(e.envelopeId))+' · '+
    new Date(e.date+'T00:00:00').toLocaleDateString('fr-FR')+
    (e.note ? ' · '+esc(e.note) : '')+'</span></span>' +
    '<span class="item-actions"><button class="cta small ghost" data-edit-exp="'+e.id+'">Modifier</button>' +
    '<button class="cta small danger" data-del-exp="'+e.id+'">Supprimer</button></span></div>').join('');
  const ed = editing.expense ? state.expenses.find(e=>e.id===editing.expense) : null;
  const form = expenseFormHtml('e', ed);
  const totals = storeTotalsInPeriod();
  const totalsHtml = totals.length
    ? '<h2>Dépensé par magasin, cette période</h2><div class="card"><div class="list">' +
      totals.map(t=>'<div><span><b>'+esc(t.name)+'</b> <span class="muted">('+t.count+' fois)</span></span>' +
        '<b>'+fmtBudget(t.total)+'</b></div>').join('') + '</div></div>'
    : '';
  return '<h2>'+(ed?'Modifier la dépense':'Ajouter une dépense')+'</h2><div class="card">'+form+'</div>' + totalsHtml +
  '<h2>Historique</h2><div class="card"><div class="list">' +
    (rows || '<p class="muted">Aucune dépense enregistrée pour le moment.</p>') + '</div></div>';
}
function bindExp(){
  document.getElementById('eAdd').onclick = () => {
    const e = readExpenseForm('e'); if(!e) return;
    if(editing.expense){
      const old = state.expenses.find(x=>x.id===editing.expense);
      if(old) Object.assign(old, e);
      editing.expense = null; toast('Dépense modifiée');
    } else {
      state.expenses.unshift(Object.assign({id:uid()}, e));
      toast('Dépense ajoutée : ' + fmtCur(e.amount, e.currency));
    }
    save(); render();
  };
  const cancel = document.getElementById('eCancel');
  if(cancel) cancel.onclick = () => { editing.expense = null; render(); };
  document.querySelectorAll('[data-edit-exp]').forEach(b => b.onclick = () => { editing.expense = b.dataset.editExp; render(); window.scrollTo({top:0}); });
  document.querySelectorAll('[data-del-exp]').forEach(b => b.onclick = () => {
    if(confirm('Supprimer cette dépense ?')){
      state.expenses = state.expenses.filter(x=>x.id!==b.dataset.delExp);
      save(); render(); toast('Dépense supprimée');
    }
  });
}

/* ----- Devises / convertisseur ----- */
function dzdCardHtml(){
  const st = state.settings, sq = st.square || SQUARE_DEFAULT;
  const official = rates.DZD ? fmtCur(rates.DZD,'DZD') : '—';
  const sqDate = sq.date ? new Date(sq.date+'T00:00:00').toLocaleDateString('fr-FR') : '';
  let detail = '';
  if(st.dzdMode === 'square'){
    detail = '<div class="kv"><span>Achat (tu vends tes euros)</span><b>1 € = '+fmtCur(sq.buy,'DZD')+'</b></div>' +
      '<div class="kv"><span>Vente (tu achètes des euros)</span><b>1 € = '+fmtCur(sq.sell,'DZD')+'</b></div>' +
      '<p class="muted">Taux Square relevé le '+sqDate+' — '+esc(sq.source||'')+'. ' +
      'Indicatif : il varie selon le lieu et le moment. Ce n’est pas un taux P2P/USDT.</p>' +
      '<label class="flabel">Corriger le taux d’achat (DZD pour 1 €)</label>' +
      '<input id="sqBuy" type="number" inputmode="decimal" value="'+sq.buy+'">' +
      '<label class="flabel">Corriger le taux de vente (DZD pour 1 €)</label>' +
      '<input id="sqSell" type="number" inputmode="decimal" value="'+sq.sell+'">' +
      '<button class="cta ghost" id="sqSave">Enregistrer mon taux Square</button>' +
      '<a class="cta ghost link-btn" href="'+esc(sq.url||SQUARE_DEFAULT.url)+'" target="_blank" rel="noopener">Voir le taux du jour</a>';
  } else if(st.dzdMode === 'manual'){
    detail = '<label class="flabel">Mon taux (DZD pour 1 €)</label>' +
      '<input id="dzdManual" type="number" inputmode="decimal" placeholder="Ex. 278" value="'+(st.dzdManualRate||'')+'">' +
      '<button class="cta ghost" id="dzdManualSave">Enregistrer mon taux</button>' +
      '<p class="muted">Ton taux personnel, gardé sur cet appareil, utilisé pour toutes les conversions euro ↔ dinar.</p>';
  } else {
    detail = '<p class="muted">Taux officiel actuel : 1 € = '+official+'. ' +
      'En Algérie, les échanges entre particuliers se font surtout au marché parallèle (Square), ' +
      'avec un taux très différent : choisis « Taux Square » si c’est celui que tu utilises.</p>';
  }
  return '<h2>Dinar algérien : quel taux ?</h2><div class="card">' +
    '<div class="segmented" role="group" aria-label="Taux du dinar algérien">' +
    [['official','Taux officiel'],['square','Taux Square'],['manual','Mon taux']].map(([id,lab]) =>
      '<button type="button" class="seg'+(st.dzdMode===id?' on':'')+'" data-dzd-mode="'+id+'">'+lab+'</button>').join('') +
    '</div>' + detail + '</div>';
}
function curHtml(){
  const quick = ['DZD','MAD','TND','XOF','XAF','NGN','EGP','USD','GBP'].filter(c=>rates[c]);
  return dzdCardHtml() +
  '<h2>Convertisseur mondial</h2><div class="card">' +
    '<input id="convAmount" type="number" inputmode="decimal" value="100">' +
    '<div class="conv"><select id="convFrom">'+currencyOptions('EUR')+'</select>' +
    '<button class="swap" id="convSwap" aria-label="Inverser">⇄</button>' +
    '<select id="convTo">'+currencyOptions('DZD')+'</select></div>' +
    '<div class="result" id="convResult"></div>' +
    '<div class="sub" id="convRate" style="text-align:center"></div></div>' +
  '<div class="card"><div class="label">Repères rapides · 100 '+esc(state.settings.budgetCurrency)+'</div><div class="list">' +
    quick.map(c=>'<div><span>'+c+' — '+esc(nameOf(c))+'</span><b>'+
      fmtCur(convert(100, state.settings.budgetCurrency, c), c)+'</b></div>').join('') +
  '</div></div>' +
  '<h2>Afficher mon budget dans une autre devise</h2><div class="card">' +
  '<label class="flabel">Devise d’affichage</label>' +
  '<select id="displayCur">'+currencyOptions(state.settings.displayCurrency)+'</select>' +
  '<button class="cta ghost" id="curAll">Choisir parmi les '+Object.keys(rates).length+' devises (Afrique d’abord)</button>' +
  '<p class="muted">Par défaut, ton budget s’affiche dans sa propre devise ('+
    esc(state.settings.budgetCurrency)+'). Change ici seulement si tu veux le voir converti, ' +
    'par exemple en dinars au taux Square. La devise du budget elle-même se change dans Réglages.</p></div>';
}
function bindCur(){
  const upd = () => {
    const a = num(document.getElementById('convAmount').value);
    const f = document.getElementById('convFrom').value, t = document.getElementById('convTo').value;
    document.getElementById('convResult').textContent =
      fmtCur(a,f) + ' = ' + fmtCur(convert(a,f,t), t);
    document.getElementById('convRate').textContent =
      '1 ' + f + ' = ' + fmtCur(convert(1,f,t), t);
  };
  ['convAmount','convFrom','convTo'].forEach(id =>
    document.getElementById(id).addEventListener('input', upd));
  document.getElementById('convSwap').onclick = () => {
    const f = document.getElementById('convFrom'), t = document.getElementById('convTo');
    const v = f.value; f.value = t.value; t.value = v; upd();
  };
  document.getElementById('curAll').onclick = openSheet;
  document.getElementById('displayCur').onchange = ev => {
    state.settings.displayCurrency = ev.target.value; save(); render();
    toast('Budget affiché en ' + ev.target.value + ' — ' + nameOf(ev.target.value));
  };
  document.querySelectorAll('[data-dzd-mode]').forEach(b => b.onclick = () => {
    state.settings.dzdMode = b.dataset.dzdMode; save(); render();
    toast(b.dataset.dzdMode === 'square' ? 'Dinar au taux Square (parallèle)'
      : b.dataset.dzdMode === 'manual' ? 'Dinar à ton taux personnel' : 'Dinar au taux officiel');
  });
  const sqSave = document.getElementById('sqSave');
  if(sqSave) sqSave.onclick = () => {
    const buy = num(document.getElementById('sqBuy').value);
    const sell = num(document.getElementById('sqSell').value);
    if(buy <= 0 || sell <= 0){ toast('Entre un taux d’achat et un taux de vente'); return; }
    state.settings.square = {buy, sell, date: isoDate(todayStart()),
      source:'Taux saisi par Dou', url:(state.settings.square||{}).url || SQUARE_DEFAULT.url};
    save(); render(); toast('Taux Square enregistré : achat '+buy+' / vente '+sell);
  };
  const manualSave = document.getElementById('dzdManualSave');
  if(manualSave) manualSave.onclick = () => {
    const v = num(document.getElementById('dzdManual').value);
    if(v <= 0){ toast('Entre ton taux en dinars pour 1 €'); return; }
    state.settings.dzdManualRate = v; save(); render();
    toast('Ton taux est enregistré : 1 € = '+v+' DZD');
  };
  upd();
}

/* ----- Sélecteur de devises (Afrique d'abord) ----- */
function norm(s){ return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
function openSheet(){ document.getElementById('sheet').classList.add('on'); renderCurrencies(); }
function closeSheet(){ document.getElementById('sheet').classList.remove('on'); }
function curButton(c){
  return '<button class="cur" data-pick="'+c+'"><span><b>'+c+'</b><small>'+esc(nameOf(c))+
    (COUNTRIES[c] ? ' · '+esc(COUNTRIES[c].split(' ')[0]) : '')+'</small></span>' +
    '<span>1 '+esc(state.settings.budgetCurrency)+' = '+
    fmtCur(convert(1, state.settings.budgetCurrency, c), c)+'</span></button>';
}
function renderCurrencies(){
  const q = norm(document.getElementById('curSearch').value || '');
  const match = c => !q || norm(c+' '+nameOf(c)+' '+(COUNTRIES[c]||'')).includes(q);
  const af = AFRICA.filter(c => rates[c] && match(c));
  const world = Object.keys(rates).sort().filter(c => !AFRICA.includes(c) && match(c));
  document.getElementById('curList').innerHTML =
    (af.length ? '<div class="group">Afrique ('+af.length+')</div>' + af.map(curButton).join('') : '') +
    (world.length ? '<div class="group">Reste du monde ('+world.length+')</div>' + world.map(curButton).join('') : '') +
    (!af.length && !world.length ? '<p class="muted">Aucune devise trouvée.</p>' : '');
  document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
    state.settings.displayCurrency = b.dataset.pick; save(); closeSheet(); render();
    toast('Budget affiché en ' + b.dataset.pick + ' — ' + nameOf(b.dataset.pick));
  });
}

/* ----- Réglages : paie, charges fixes, sauvegarde ----- */
function setHtml(){
  const s = state.settings;
  const billRows = state.bills.map(b =>
    '<div><span><b>'+esc(b.name)+'</b><br><span class="muted">le '+b.day+' du mois</span></span>' +
    '<span class="item-actions"><b>'+fmtBudget(b.amount)+'</b>' +
    '<button class="cta small ghost" data-edit-bill="'+b.id+'">Modifier</button>' +
    '<button class="cta small danger" data-del-bill="'+b.id+'">Supprimer</button></span></div>').join('');
  const ed = editing.bill ? state.bills.find(b=>b.id===editing.bill) : null;
  return '<h2>Ma paie et mon épargne</h2><div class="card">' +
     '<label class="flabel">Monnaie du budget</label>' + currencyPickerHtml('setCur', s.budgetCurrency) +
    '<label class="flabel">Montant de chaque paie</label><input id="setIncome" type="number" inputmode="decimal" value="'+s.income+'">' +
    '<label class="flabel">Tu es payé comment ?</label>' + frequencyButtonsHtml('setFreq-', s.frequency) +
    '<label class="flabel">Date de ton dernier paiement</label><input id="setLast" type="date" value="'+esc(s.lastPayday)+'">' +
    '<p class="muted" style="margin:4px 2px 0">Prochaine paie calculée : <b id="setNextComputed">' +
      periodInfo().next.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})+'</b></p>' +
    '<label class="flabel">Épargne protégée par période</label><input id="setSavings" type="number" inputmode="decimal" value="'+s.savings+'">' +
    '<button class="cta" id="setSave">Enregistrer</button>' +
    '<p class="muted">Changer la monnaie du budget convertit tous les montants enregistrés au taux du moment, avec une confirmation avant. Rien n’est effacé.</p></div>' +

  '<h2>Charges fixes mensuelles</h2><div class="card"><div class="list">' +
    (billRows || '<p class="muted">Aucune charge fixe enregistrée.</p>') + '</div>' +
    '<div class="kv"><span>Total mensuel</span><b>'+fmtBudget(monthlyBillsTotal())+'</b></div>' +
     '<div class="kv"><span>Part par période ('+frequencyLabel(s.frequency)+')</span><b>'+fmtBudget(billsPerPeriod())+'</b></div></div>' +
  '<h3>Ajouter une charge</h3><div class="card">' +
    '<label class="flabel">Depuis la liste des charges possibles</label>' +
    '<div class="add-row"><select id="billCatalog">'+billCatalogOptions(state.bills.map(b=>b.name))+'</select>' +
    '<button type="button" class="cta small" id="billAddCatalog">+ Ajouter</button></div>' +
    '<p class="muted">La charge est ajoutée à la liste, ensuite touche « Modifier » pour saisir son montant. ' +
    'Ou crée la tienne avec ton propre nom ci-dessous.</p></div>' +
  '<h3>'+(ed?'Modifier la charge':'Nouvelle charge fixe (nom libre)')+'</h3><div class="card">' +
    '<label class="flabel">Nom</label><input id="billName" type="text" value="'+(ed?esc(ed.name):'')+'" placeholder="Ex. Loyer">' +
    '<label class="flabel">Montant par mois ('+esc(s.budgetCurrency)+')</label>' +
    '<input id="billAmount" type="number" inputmode="decimal" value="'+(ed?ed.amount:'')+'" placeholder="0">' +
    '<label class="flabel">Jour du prélèvement (1 à 31)</label>' +
    '<input id="billDay" type="number" inputmode="numeric" min="1" max="31" value="'+(ed?ed.day:1)+'">' +
    '<button class="cta" id="billSave">'+(ed?'Enregistrer':'Ajouter la charge')+'</button>' +
    (ed ? '<button class="cta ghost" id="billCancel">Annuler</button>' : '') + '</div>' +

  '<h2>Sauvegarde de mes données</h2><div class="card">' +
    '<button class="cta ghost" id="exportJson">Exporter la sauvegarde (JSON)</button>' +
    '<label class="flabel">Importer une sauvegarde JSON</label>' +
    '<input id="importJson" type="file" accept="application/json,.json">' +
    '<button class="cta ghost" id="exportCsv">Exporter les dépenses (CSV)</button>' +
    '<p class="muted">Tes données vivent uniquement sur cet appareil. Exporte une sauvegarde de temps en temps, ' +
    'surtout avant de changer de téléphone.</p></div>' +

  '<h2>Zone sensible</h2><div class="card">' +
    '<button class="cta danger" id="resetAll">Tout effacer et recommencer</button>' +
    '<p class="muted">Efface paie, charges, enveloppes et dépenses de cet appareil. Irréversible sans sauvegarde exportée.</p></div>' +

  '<p class="note">DouBudget v'+APP_VERSION+' — gratuit, sans publicité, sans compte, sans connexion bancaire. ' +
  'Sur iPhone : bouton Partager de Safari → « Sur l’écran d’accueil » pour installer l’application.</p>';
}
function download(filename, content, type){
  const blob = new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 4000);
}
let setFrequency = null;
function bindSet(){
  setFrequency = state.settings.frequency;
  const updateNextComputed = () => {
    const last = parseDate(document.getElementById('setLast').value);
    const el = document.getElementById('setNextComputed');
    if(last && el) el.textContent = nextPaydayFrom(last, setFrequency).next
      .toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'});
  };
  bindFrequencyButtons('setFreq-', id => { setFrequency = id; updateNextComputed(); });
  document.getElementById('setLast').addEventListener('change', updateNextComputed);
  document.getElementById('billAddCatalog').onclick = () => {
    const name = document.getElementById('billCatalog').value;
    if(!name) return;
    if(state.bills.some(b => norm(b.name) === norm(name))){
      toast('« '+name+' » est déjà dans tes charges'); return;
    }
    const bill = {id:uid(), name, amount:0, day:1};
    state.bills.push(bill); editing.bill = bill.id; save(); render();
    const amount = document.getElementById('billAmount');
    if(amount){ amount.focus(); amount.scrollIntoView({block:'center'}); }
    toast('« '+name+' » ajoutée : saisis son montant');
  };
  document.getElementById('setSave').onclick = () => {
    const s = state.settings;
    const newCur = readCurrencyPicker('setCur', s.budgetCurrency);
    if(newCur !== s.budgetCurrency &&
       !confirm('Changer la monnaie du budget de '+s.budgetCurrency+' vers '+newCur+' ?\n\n' +
         'Tous tes montants enregistrés (paie, épargne, charges, enveloppes, dépenses) ' +
         'seront convertis au taux du moment. Tes données ne sont pas effacées.')){
      render(); return;
    }
    if(newCur !== s.budgetCurrency){
      const conv = v => convert(v, s.budgetCurrency, newCur);
      s.income = conv(s.income); s.savings = conv(s.savings);
      state.bills.forEach(b => b.amount = conv(b.amount));
      state.envelopes.forEach(e => e.amount = conv(e.amount));
      state.expenses.forEach(e => e.converted = convert(e.amount, e.currency, newCur));
      s.budgetCurrency = newCur; s.displayCurrency = newCur;
    }
    s.income = Math.max(0, num(document.getElementById('setIncome').value));
    s.frequency = setFrequency || s.frequency;
    s.lastPayday = document.getElementById('setLast').value || s.lastPayday;
    s.savings = Math.max(0, num(document.getElementById('setSavings').value));
    save(); render(); toast('Réglages enregistrés');
  };
  document.getElementById('billSave').onclick = () => {
    const name = document.getElementById('billName').value.trim();
    const amount = Math.max(0, num(document.getElementById('billAmount').value));
    const day = Math.min(31, Math.max(1, Math.round(num(document.getElementById('billDay').value)) || 1));
    if(!name){ toast('Donne un nom à la charge'); return; }
    const duplicate = state.bills.some(b => norm(b.name) === norm(name) && b.id !== editing.bill);
    if(duplicate && !confirm('« '+name+' » existe déjà dans tes charges. L’ajouter quand même ?')) return;
    if(editing.bill){
      const b = state.bills.find(x=>x.id===editing.bill);
      if(b){ b.name=name; b.amount=amount; b.day=day; }
      editing.bill = null;
    } else state.bills.push({id:uid(), name, amount, day});
    save(); render(); toast('Charge enregistrée');
  };
  const cancel = document.getElementById('billCancel');
  if(cancel) cancel.onclick = () => { editing.bill = null; render(); };
  document.querySelectorAll('[data-edit-bill]').forEach(b => b.onclick = () => { editing.bill = b.dataset.editBill; render(); });
  document.querySelectorAll('[data-del-bill]').forEach(b => b.onclick = () => {
    const bill = state.bills.find(x=>x.id===b.dataset.delBill);
    if(bill && confirm('Supprimer la charge « '+bill.name+' » ?')){
      state.bills = state.bills.filter(x=>x.id!==bill.id); save(); render();
    }
  });
  document.getElementById('exportJson').onclick = () => {
    download('doubudget-sauvegarde.json', JSON.stringify(state, null, 2), 'application/json');
    toast('Sauvegarde exportée');
  };
  document.getElementById('importJson').onchange = ev => {
    const file = ev.target.files && ev.target.files[0];
    if(!file) return;
    file.text().then(txt => {
      const data = JSON.parse(txt);
      if(!data || !data.settings) throw new Error('format');
      if(!confirm('Remplacer toutes les données actuelles par cette sauvegarde ?')) return;
      state = Object.assign(defaultState(), data);
      state.settings = Object.assign(defaultState().settings, data.settings);
      migrateState(state);
      save(); tab='home'; render(); toast('Sauvegarde importée ✓');
    }).catch(()=>toast('Fichier illisible : ce n’est pas une sauvegarde DouBudget'));
  };
  document.getElementById('exportCsv').onclick = () => {
    const head = 'date;magasin;enveloppe;note;montant;devise;montant_budget;devise_budget\n';
    const lines = [...state.expenses].sort((a,b)=>a.date.localeCompare(b.date)).map(e =>
      [e.date, (e.store||'').replace(/;/g,','), envName(e.envelopeId), (e.note||'').replace(/;/g,','), e.amount, e.currency,
       Math.round(e.converted*100)/100, state.settings.budgetCurrency].join(';'));
    download('doubudget-depenses.csv', '﻿' + head + lines.join('\n'), 'text/csv;charset=utf-8');
    toast('Dépenses exportées en CSV');
  };
  document.getElementById('resetAll').onclick = () => {
    if(confirm('Tout effacer ? Paie, charges, enveloppes et dépenses seront supprimées de cet appareil.') &&
       confirm('Tu es sûr ? Sans sauvegarde exportée, c’est irréversible.')){
      localStorage.removeItem(STORE_KEY);
      state = defaultState(); editing = {bill:null, envelope:null, expense:null};
      tab='home'; render(); toast('Tout est effacé. On recommence proprement.');
    }
  };
}

/* ---------- Démarrage : affichage immédiat, taux ensuite ---------- */
document.getElementById('versionBadge').textContent = 'v' + APP_VERSION;
document.getElementById('sheetClose').onclick = closeSheet;
document.getElementById('sheet').addEventListener('click', e => { if(e.target.id==='sheet') closeSheet(); });
document.getElementById('curSearch').addEventListener('input', renderCurrencies);
render();
refreshRates();
if('serviceWorker' in navigator && /^https?:$/.test(location.protocol)){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
/* Exposé pour les tests automatisés (aucune donnée personnelle). */
window.DouBudget = {convert, budgetSummary, periodInfo, billsPerPeriod, monthlyBillsTotal, calcDetailText,
  nextPaydayFrom, addStep, migrateState, usedStores, storeTotalsInPeriod, dzdRates,
  get rates(){ return rates; }, get state(){ return state; }, version: APP_VERSION};
