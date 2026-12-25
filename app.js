'use strict';
/* DouBudget v1.0.1 — budget par période de paie, 166 devises, données 100 % locales.
   Aucun compte, aucune publicité, aucune connexion bancaire. */
const APP_VERSION = '1.0.1';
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

let rates = Object.assign({}, window.BUNDLED_RATES || {EUR:1});
let ratesInfo = {date: window.BUNDLED_RATES_DATE || '', source:'taux embarqués (hors ligne)'};
let state = loadState();
let tab = 'home';
let editing = {bill:null, envelope:null, expense:null};
let simResult = '', simSub = '';

function defaultState(){
  return {configured:false,
    settings:{income:0, periodDays:14, nextPayday:'', savings:0, budgetCurrency:'EUR', displayCurrency:'EUR'},
    bills:[], envelopes:[], expenses:[], ratesCache:null};
}
function loadState(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if(!raw) return defaultState();
    const s = Object.assign(defaultState(), JSON.parse(raw));
    s.settings = Object.assign(defaultState().settings, s.settings||{});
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
/* Conversion : rates est en base EUR (1 EUR = rates[X] X). */
function convert(amount, from, to){
  if(!rates[from] || !rates[to]) return 0;
  return amount / rates[from] * rates[to];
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
/* Prochaine paie effective : si la date stockée est passée, on avance par périodes. */
function effectivePayday(){
  const s = state.settings;
  let next = parseDate(s.nextPayday);
  const today = todayStart();
  if(!next){ next = new Date(today.getTime() + (s.periodDays||14)*DAY); return next; }
  const step = Math.max(1, s.periodDays||14) * DAY;
  while(next <= today) next = new Date(next.getTime() + step);
  return next;
}
function periodInfo(){
  const s = state.settings;
  const periodDays = Math.max(1, s.periodDays || 14);
  const next = effectivePayday();
  const start = new Date(next.getTime() - periodDays*DAY);
  const today = todayStart();
  const daysLeft = Math.max(1, Math.round((next - today)/DAY));
  const elapsed = Math.min(periodDays, Math.max(0, Math.round((today - start)/DAY)));
  return {start, next, periodDays, daysLeft, elapsed};
}
function expensesInPeriod(){
  const p = periodInfo();
  return state.expenses.filter(e => {
    const d = parseDate(e.date); return d && d >= p.start && d < p.next;
  });
}
function monthlyBillsTotal(){ return state.bills.reduce((a,b)=>a+(+b.amount||0),0); }
function billsPerPeriod(){
  return monthlyBillsTotal() * 12 * Math.max(1,state.settings.periodDays||14) / 365;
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
  return 'Taux indicatifs du ' + d + ' — ' + ratesInfo.source + '. ' +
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
function currencyOptions(selected){
  return Object.keys(rates).sort().map(c =>
    '<option value="'+c+'"'+(c===selected?' selected':'')+'>'+c+' — '+esc(nameOf(c))+'</option>').join('');
}
function renderPills(){
  const disp = state.settings.displayCurrency;
  const list = [...new Set([disp, ...FAV])].filter(c => rates[c]);
  document.getElementById('pills').innerHTML =
    list.map(c => '<button class="pill'+(c===disp?' on':'')+'" data-cur="'+c+'">'+c+'</button>').join('') +
    '<button class="pill all" id="pillAll">Toutes ('+Object.keys(rates).length+')</button>';
  document.querySelectorAll('#pills [data-cur]').forEach(b =>
    b.onclick = () => { state.settings.displayCurrency = b.dataset.cur; save(); render(); });
  document.getElementById('pillAll').onclick = openSheet;
}
function renderNav(){
  document.getElementById('bottomNav').innerHTML = TABS.map(([id,ic,lab]) =>
    '<button data-tab="'+id+'" class="'+(tab===id?'on':'')+'"><span class="ic">'+ic+'</span>'+lab+'</button>').join('');
  document.querySelectorAll('#bottomNav [data-tab]').forEach(b =>
    b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo({top:0}); });
}
function render(){
  renderPills(); renderNav();
  document.getElementById('rateNote').textContent = rateNoteText();
  const main = document.getElementById('main');
  if(!state.configured){ main.innerHTML = setupHtml(); bindSetup(); return; }
  if(tab==='home'){ main.innerHTML = homeHtml(); bindHome(); }
  else if(tab==='env'){ main.innerHTML = envHtml(); bindEnv(); }
  else if(tab==='exp'){ main.innerHTML = expHtml(); bindExp(); }
  else if(tab==='cur'){ main.innerHTML = curHtml(); bindCur(); }
  else { main.innerHTML = setHtml(); bindSet(); }
}

/* ----- Assistant de configuration (premier lancement, aucun chiffre personnel prérempli) ----- */
const SETUP_BILLS = ['Loyer / logement','Internet','Téléphones','Assurances','Voiture','Électricité','Mutuelle / santé','Autre charge'];
const SETUP_ENVS = ['Courses','Carburant','Famille','Maison','Loisirs','Imprévus'];
function setupHtml(){
  const in14 = isoDate(new Date(todayStart().getTime() + 14*DAY));
  return '<h2>Bienvenue dans DouBudget</h2>' +
  '<p class="setup-intro">Ton budget par période de paie, dans toutes les devises du monde. ' +
  'Réponds à ces quelques questions : tout reste sur ton téléphone, sans compte et sans publicité.</p>' +
  '<div class="card">' +
  '<label class="flabel">Devise de ton budget</label><select id="suCur">'+currencyOptions('EUR')+'</select>' +
  '<label class="flabel">Combien tu reçois à chaque paie ?</label><input id="suIncome" type="number" inputmode="decimal" placeholder="Ex. 1200">' +
  '<label class="flabel">Tous les combien de jours ?</label><input id="suPeriod" type="number" inputmode="numeric" value="14">' +
  '<label class="flabel">Date de ta prochaine paie</label><input id="suNext" type="date" value="'+in14+'">' +
  '<label class="flabel">Épargne à protéger à chaque paie</label><input id="suSavings" type="number" inputmode="decimal" placeholder="Ex. 100">' +
  '</div>' +
  '<h3>Tes charges fixes par mois (laisse vide si ça ne te concerne pas)</h3><div class="card">' +
  SETUP_BILLS.map((n,i)=>'<label class="flabel">'+n+'</label><input type="number" inputmode="decimal" placeholder="0" id="suBill'+i+'">').join('') +
  '</div>' +
  '<h3>Tes enveloppes par période (modifiable ensuite)</h3><div class="card">' +
  SETUP_ENVS.map((n,i)=>'<label class="flabel">'+n+'</label><input type="number" inputmode="decimal" placeholder="0" id="suEnv'+i+'">').join('') +
  '</div>' +
  '<h3>Vérifie bien tes montants</h3><div class="card recap" id="suRecap"></div>' +
  '<button class="cta" id="suStart">C’est juste, commencer</button>' +
  '<p class="note">Tu pourras tout modifier ensuite dans Réglages, Enveloppes et Prélèvements.</p>';
}
function setupValues(){
  const period = Math.max(1, Math.round(num(document.getElementById('suPeriod').value)) || 14);
  const monthly = SETUP_BILLS.reduce((a,_,i)=>a+Math.max(0,num(document.getElementById('suBill'+i).value)),0);
  const envTotal = SETUP_ENVS.reduce((a,_,i)=>a+Math.max(0,num(document.getElementById('suEnv'+i).value)),0);
  return {cur:document.getElementById('suCur').value,
    income:num(document.getElementById('suIncome').value), period,
    next:document.getElementById('suNext').value,
    savings:Math.max(0,num(document.getElementById('suSavings').value)),
    monthly, envTotal, fixedPerPeriod: monthly*12*period/365};
}
function updateSetupRecap(){
  const v = setupValues();
  const f = a => fmtCur(a, v.cur);
  const left = v.income - v.savings - v.fixedPerPeriod;
  const nextStr = v.next ? new Date(v.next+'T00:00:00').toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'}) : '—';
  document.getElementById('suRecap').innerHTML =
    '<div class="kv"><span>Paie</span><b>'+f(v.income)+' tous les '+v.period+' jours</b></div>' +
    '<div class="kv"><span>Prochaine paie</span><b>'+nextStr+'</b></div>' +
    '<div class="kv"><span>Épargne protégée</span><b>'+f(v.savings)+' par période</b></div>' +
    '<div class="kv"><span>Charges fixes</span><b>'+f(v.monthly)+' / mois</b></div>' +
    '<div class="kv"><span>Part des charges par période</span><b>'+f(v.fixedPerPeriod)+'</b></div>' +
    (v.envTotal>0 ? '<div class="kv"><span>Total des enveloppes</span><b>'+f(v.envTotal)+' par période</b></div>' : '') +
    '<div class="kv"><span>Reste estimé par période</span><b>'+f(left)+'</b></div>' +
    '<div class="kv"><span>Soit par jour</span><b>'+f(left/v.period)+'</b></div>' +
    '<p class="muted" style="margin:10px 0 0">Relis bien chaque montant : une faute de frappe ' +
    '(par exemple un chiffre en trop sur la paie) fausserait tout le budget. ' +
    'Tu pourras quand même tout corriger ensuite dans Réglages.</p>' +
    (v.income>0 && left<0 ? '<p class="warn-text">Attention : avec ces montants, les charges et l’épargne dépassent la paie.</p>' : '');
}
function bindSetup(){
  document.querySelectorAll('#main input, #main select').forEach(el => {
    el.addEventListener('input', updateSetupRecap);
    el.addEventListener('change', updateSetupRecap);
  });
  updateSetupRecap();
  document.getElementById('suStart').onclick = () => {
    const income = num(document.getElementById('suIncome').value);
    if(income <= 0){ toast('Entre le montant de ta paie pour commencer'); return; }
    const cur = document.getElementById('suCur').value;
    state.settings = {income, periodDays: Math.max(1, Math.round(num(document.getElementById('suPeriod').value)) || 14),
      nextPayday: document.getElementById('suNext').value || isoDate(new Date(todayStart().getTime()+14*DAY)),
      savings: Math.max(0, num(document.getElementById('suSavings').value)),
      budgetCurrency: cur, displayCurrency: cur};
    state.bills = SETUP_BILLS.map((n,i)=>({id:uid(), name:n, amount:num(document.getElementById('suBill'+i).value), day:1}))
      .filter(b => b.amount > 0);
    state.envelopes = SETUP_ENVS.map((n,i)=>({id:uid(), name:n, amount:num(document.getElementById('suEnv'+i).value)}));
    state.configured = true; save(); tab='home'; render();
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
      '<span class="row"><span class="label">Paie · '+p.periodDays+' jours</span>' +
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
function expenseFormHtml(prefix){
  const today = isoDate(todayStart());
  return '<input id="'+prefix+'Amount" type="number" inputmode="decimal" placeholder="Montant">' +
  '<label class="flabel">Devise de la dépense</label><select id="'+prefix+'Cur">'+currencyOptions(state.settings.displayCurrency)+'</select>' +
  '<label class="flabel">Enveloppe</label><select id="'+prefix+'Env">' +
    state.envelopes.map(e=>'<option value="'+e.id+'">'+esc(e.name)+'</option>').join('') +
    '<option value="">Sans enveloppe</option></select>' +
  '<label class="flabel">Date</label><input id="'+prefix+'Date" type="date" value="'+today+'">' +
  '<label class="flabel">Note (optionnel)</label><input id="'+prefix+'Note" type="text" placeholder="Ex. courses au marché">' +
  '<button class="cta" id="'+prefix+'Add">Ajouter la dépense</button>';
}
function readExpenseForm(prefix){
  const amount = num(document.getElementById(prefix+'Amount').value);
  const currency = document.getElementById(prefix+'Cur').value;
  const envelopeId = document.getElementById(prefix+'Env').value;
  const date = document.getElementById(prefix+'Date').value || isoDate(todayStart());
  const note = document.getElementById(prefix+'Note').value.trim();
  if(amount <= 0){ toast('Entre un montant'); return null; }
  return {amount, currency, envelopeId, date, note, converted: toBudget(amount, currency)};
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
    '<br><span class="muted">'+esc(envName(e.envelopeId))+' · '+
    new Date(e.date+'T00:00:00').toLocaleDateString('fr-FR')+
    (e.note ? ' · '+esc(e.note) : '')+'</span></span>' +
    '<span class="item-actions"><button class="cta small ghost" data-edit-exp="'+e.id+'">Modifier</button>' +
    '<button class="cta small danger" data-del-exp="'+e.id+'">Supprimer</button></span></div>').join('');
  const ed = editing.expense ? state.expenses.find(e=>e.id===editing.expense) : null;
  let form = expenseFormHtml('e');
  if(ed){
    form = '<label class="flabel">Montant</label><input id="eAmount" type="number" inputmode="decimal" value="'+ed.amount+'">' +
    '<label class="flabel">Devise</label><select id="eCur">'+currencyOptions(ed.currency)+'</select>' +
    '<label class="flabel">Enveloppe</label><select id="eEnv">' +
      state.envelopes.map(x=>'<option value="'+x.id+'"'+(x.id===ed.envelopeId?' selected':'')+'>'+esc(x.name)+'</option>').join('') +
      '<option value=""'+(!ed.envelopeId?' selected':'')+'>Sans enveloppe</option></select>' +
    '<label class="flabel">Date</label><input id="eDate" type="date" value="'+ed.date+'">' +
    '<label class="flabel">Note</label><input id="eNote" type="text" value="'+esc(ed.note||'')+'">' +
    '<button class="cta" id="eAdd">Enregistrer</button><button class="cta ghost" id="eCancel">Annuler</button>';
  }
  return '<h2>'+(ed?'Modifier la dépense':'Ajouter une dépense')+'</h2><div class="card">'+form+'</div>' +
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
function curHtml(){
  const quick = ['DZD','MAD','TND','XOF','XAF','NGN','EGP','USD','GBP'].filter(c=>rates[c]);
  return '<h2>Convertisseur mondial</h2><div class="card">' +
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
  '<button class="cta" id="curAll">Voir toutes les devises ('+Object.keys(rates).length+')</button>' +
  '<p class="note">Touche une devise en haut de l’écran pour afficher tout ton budget dans cette devise. ' +
  'La devise du budget elle-même se change dans Réglages.</p>';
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
    '<label class="flabel">Devise du budget</label><select id="setCur">'+currencyOptions(s.budgetCurrency)+'</select>' +
    '<label class="flabel">Montant de chaque paie</label><input id="setIncome" type="number" inputmode="decimal" value="'+s.income+'">' +
    '<label class="flabel">Tous les combien de jours ?</label><input id="setPeriod" type="number" inputmode="numeric" value="'+s.periodDays+'">' +
    '<label class="flabel">Prochaine paie</label><input id="setNext" type="date" value="'+esc(s.nextPayday)+'">' +
    '<label class="flabel">Épargne protégée par période</label><input id="setSavings" type="number" inputmode="decimal" value="'+s.savings+'">' +
    '<button class="cta" id="setSave">Enregistrer</button>' +
    '<p class="muted">Changer la devise du budget convertit tous les montants enregistrés au taux du jour.</p></div>' +

  '<h2>Charges fixes mensuelles</h2><div class="card"><div class="list">' +
    (billRows || '<p class="muted">Aucune charge fixe enregistrée.</p>') + '</div>' +
    '<div class="kv"><span>Total mensuel</span><b>'+fmtBudget(monthlyBillsTotal())+'</b></div>' +
    '<div class="kv"><span>Part par période de '+s.periodDays+' jours</span><b>'+fmtBudget(billsPerPeriod())+'</b></div></div>' +
  '<h3>'+(ed?'Modifier la charge':'Nouvelle charge fixe')+'</h3><div class="card">' +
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
function bindSet(){
  document.getElementById('setSave').onclick = () => {
    const s = state.settings;
    const newCur = document.getElementById('setCur').value;
    if(newCur !== s.budgetCurrency){
      const conv = v => convert(v, s.budgetCurrency, newCur);
      s.income = conv(s.income); s.savings = conv(s.savings);
      state.bills.forEach(b => b.amount = conv(b.amount));
      state.envelopes.forEach(e => e.amount = conv(e.amount));
      state.expenses.forEach(e => e.converted = convert(e.amount, e.currency, newCur));
      s.budgetCurrency = newCur; s.displayCurrency = newCur;
    }
    s.income = Math.max(0, num(document.getElementById('setIncome').value));
    s.periodDays = Math.max(1, Math.round(num(document.getElementById('setPeriod').value)) || 14);
    s.nextPayday = document.getElementById('setNext').value || s.nextPayday;
    s.savings = Math.max(0, num(document.getElementById('setSavings').value));
    save(); render(); toast('Réglages enregistrés');
  };
  document.getElementById('billSave').onclick = () => {
    const name = document.getElementById('billName').value.trim();
    const amount = Math.max(0, num(document.getElementById('billAmount').value));
    const day = Math.min(31, Math.max(1, Math.round(num(document.getElementById('billDay').value)) || 1));
    if(!name){ toast('Donne un nom à la charge'); return; }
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
      save(); tab='home'; render(); toast('Sauvegarde importée ✓');
    }).catch(()=>toast('Fichier illisible : ce n’est pas une sauvegarde DouBudget'));
  };
  document.getElementById('exportCsv').onclick = () => {
    const head = 'date;enveloppe;note;montant;devise;montant_budget;devise_budget\n';
    const lines = [...state.expenses].sort((a,b)=>a.date.localeCompare(b.date)).map(e =>
      [e.date, envName(e.envelopeId), (e.note||'').replace(/;/g,','), e.amount, e.currency,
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
  get rates(){ return rates; }, get state(){ return state; }, version: APP_VERSION};
