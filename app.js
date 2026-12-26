'use strict';
/* DouBudget v1.3.0 — budget par période de paie, monnaie choisie à la configuration
   ou dans les Réglages (166 devises), données 100 % locales.
   Aucun compte, aucune publicité, aucune connexion bancaire. */
const APP_VERSION = '1.3.0';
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
let editing = {bill:null, envelope:null, expense:null, payment:null};
let simResult = '', simSub = '';
let setupFrequency = 'biweekly';
let setupPayMode = 'fixed';
let showPayForm = false; /* formulaire « J’ai reçu ma paie » sur l’accueil */
let setupBills = null; /* [{name, amount}] pendant l'assistant de configuration */
let setupDraft = {}; /* valeurs saisies, conservées quand on ajoute/enlève une charge */
let showingSetup = false; /* l'assistant est un écran parmi d'autres, jamais un blocage */
let locked = false; /* verrou PIN/biométrie actif à l'ouverture si activé */
let updateInfo = null; /* {version, url, digest} si une version plus récente existe */
let updateStatus = '';
let dataWarning = ''; /* éléments vraiment invalides écartés au chargement : jamais en silence */
const SECURITY_KEY = 'doubudget.security.v1';
const SETUP_DRAFT_KEY = 'doubudget.setupDraft.v1';
const UPDATE_KEY = 'doubudget.update.v1';
const RELEASE_API = 'https://api.github.com/repos/Yanisimport-bit/doubudget/releases/latest';
const VERSION_JSON_URL = 'https://yanisimport-bit.github.io/doubudget/version.json';
const APK_URL = 'https://github.com/Yanisimport-bit/doubudget/releases/latest/download/DouBudget.apk';

function defaultState(){
  return {configured:false, setupSkipped:false,
    settings:{income:0, frequency:'biweekly', payMode:'fixed', lastPayday:'', savings:0,
      budgetCurrency:'EUR',
      dzdMode:'official', dzdManualRate:0, square:Object.assign({}, SQUARE_DEFAULT)},
    bills:[], envelopes:[], expenses:[], payments:[], ratesCache:null};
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
  /* v1.3 : paie fixe ou variable. Les existants restent en fixe par défaut ;
     l'historique des paies réellement reçues démarre vide. */
  if(!['fixed','variable'].includes(st.payMode)) st.payMode = 'fixed';
  if(!Array.isArray(s.payments)) s.payments = [];
  /* v1.3 : plus d'onglet Devises ni de devise d'affichage séparée. Tout le
     budget vit dans sa monnaie, choisie à la configuration ou dans Réglages.
     L'ancien réglage d'affichage est simplement retiré, sans toucher aux montants. */
  delete st.displayCurrency; delete st.displayReset11;
  if(!st.square || !(st.square.buy > 0)) st.square = Object.assign({}, SQUARE_DEFAULT);
  delete st.periodDays; delete st.nextPayday;
  return s;
}
function loadState(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if(!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const report = {};
    const clean = sanitizeBackup(parsed, report);
    if(report.dropped > 0) dataWarning = report.dropped + ' élément(s) illisible(s) ' +
      'ont été écartés au chargement (données invalides). Tes autres données sont intactes.';
    const s = clean || defaultState();
    migrateState(s);
    if(parsed && isPlainObject(parsed.ratesCache)){
      const v = validateRatesPayload({result:'success', base_code:'EUR',
        rates: parsed.ratesCache.rates});
      if(v){
        rates = v.rates;
        ratesInfo = {date: safeStr(parsed.ratesCache.date, 10),
          source: safeStr(parsed.ratesCache.source, 80) || 'dernier taux connu'};
        s.ratesCache = {rates: v.rates, date: ratesInfo.date, source: ratesInfo.source};
      }
    }
    return s;
  }catch(e){
    /* Données illisibles : on garde une copie brute de secours et on le dit,
       au lieu d'écraser en silence à la prochaine sauvegarde. */
    try{
      const raw = localStorage.getItem(STORE_KEY);
      if(raw) localStorage.setItem(STORE_KEY + '.illisible', raw);
    }catch(_){}
    dataWarning = 'Tes données enregistrées étaient illisibles : une copie de secours ' +
      'a été gardée sur cet appareil et l’application repart d’un état vide.';
    return defaultState();
  }
}
function save(){ try{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }catch(e){} }
function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function num(v){ const n = parseFloat(String(v).replace(',','.')); return isFinite(n) ? n : 0; }

/* ---------- Sécurité : validation des données extérieures ---------- */
/* Tout ce qui vient de l'extérieur (taux en ligne, sauvegarde importée,
   réponse GitHub) est validé strictement avant usage. En cas de doute,
   on rejette et on garde les données locales connues. */
function isPlainObject(o){ return !!o && typeof o === 'object' && !Array.isArray(o); }
function safeStr(v, max){ return typeof v === 'string' ? v.slice(0, max||200) : ''; }
function safeNum(v, min, max){
  const n = typeof v === 'number' ? v : NaN;
  return isFinite(n) && n >= min && n <= max ? n : null;
}
function safeId(v){
  const s = safeStr(v, 64);
  return /^[A-Za-z0-9_-]+$/.test(s) ? s : uid();
}
function validCurrencyCode(c){ return typeof c === 'string' && /^[A-Z]{3}$/.test(c) && !!rates[c]; }
function validIsoDate(s){
  if(typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseDate(s);
  return !!d && isoDate(d) === s;
}
/* Réponse de l'API des taux : types, bornes, devises attendues, cohérence
   avec les taux embarqués. Une réponse aberrante est rejetée en bloc. */
function validateRatesPayload(d){
  if(!isPlainObject(d) || d.result !== 'success' || d.base_code !== 'EUR') return null;
  if(!isPlainObject(d.rates)) return null;
  const entries = Object.entries(d.rates);
  if(entries.length < 100 || entries.length > 300) return null;
  const clean = {};
  for(const [code, value] of entries){
    if(!/^[A-Z]{3}$/.test(code)) return null;
    const v = safeNum(value, 1e-6, 1e7);
    if(v === null) return null;
    clean[code] = v;
  }
  if(clean.EUR !== 1) return null;
  for(const c of ['DZD','MAD','TND','XOF','XAF','USD','GBP','CHF'])
    if(!clean[c]) return null;
  const bundled = window.BUNDLED_RATES || {};
  for(const c of ['USD','GBP','DZD','MAD','TND']){
    if(bundled[c] && (clean[c] / bundled[c] < 0.1 || clean[c] / bundled[c] > 10)) return null;
  }
  let date = '';
  if(typeof d.time_last_update_unix === 'number' && isFinite(d.time_last_update_unix)){
    const dt = new Date(d.time_last_update_unix * 1000);
    if(!isNaN(dt) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) date = dt.toISOString().slice(0,10); /* date UTC du relevé */
  }
  return {rates: clean, date};
}
/* Sauvegarde importée : schéma strict, tailles bornées, aucun champ inconnu
   conservé, jamais de réglages de sécurité importés (le PIN reste local). */
function sanitizeBackup(data, report){
  if(report) report.dropped = 0;
  if(!isPlainObject(data) || !isPlainObject(data.settings)) return null;
  const st = data.settings;
  const freq = ['weekly','biweekly','monthly'].includes(st.frequency) ? st.frequency : 'biweekly';
  const settings = {
    income: safeNum(st.income, 0, 1e9) ?? 0,
    frequency: freq,
    lastPayday: validIsoDate(st.lastPayday) ? st.lastPayday : '',
    payMode: ['fixed','variable'].includes(st.payMode) ? st.payMode : 'fixed',
    savings: safeNum(st.savings, 0, 1e9) ?? 0,
    budgetCurrency: validCurrencyCode(st.budgetCurrency) ? st.budgetCurrency : 'EUR',
    dzdMode: ['official','square','manual'].includes(st.dzdMode) ? st.dzdMode : 'official',
    dzdManualRate: safeNum(st.dzdManualRate, 0, 1e6) ?? 0,
    square: Object.assign({}, SQUARE_DEFAULT)
  };
  if(isPlainObject(st.square)){
    const buy = safeNum(st.square.buy, 1, 1e6), sell = safeNum(st.square.sell, 1, 1e6);
    if(buy && sell) settings.square = {buy, sell,
      date: validIsoDate(st.square.date) ? st.square.date : SQUARE_DEFAULT.date,
      source: safeStr(st.square.source, 160) || SQUARE_DEFAULT.source,
      url: SQUARE_DEFAULT.url};
  }
  const cleanList = (list, max, fn) => {
    if(!Array.isArray(list)) return [];
    const out = list.slice(0, max).map(fn).filter(Boolean);
    if(report) report.dropped += Math.min(list.length, max) - out.length;
    return out;
  };
  if(report && st.lastPayday && !validIsoDate(st.lastPayday)) report.dropped++;
  const bills = cleanList(data.bills, 200, b => isPlainObject(b) ? {
    id: safeId(b.id), name: safeStr(b.name, 120) || 'Charge',
    amount: safeNum(b.amount, 0, 1e9) ?? 0,
    day: Math.min(31, Math.max(1, Math.round(safeNum(b.day, -1e6, 1e6) ?? 1)))} : null);
  const envelopes = cleanList(data.envelopes, 100, e => isPlainObject(e) ? {
    id: safeId(e.id), name: safeStr(e.name, 120) || 'Enveloppe',
    amount: safeNum(e.amount, 0, 1e9) ?? 0} : null);
  const envIds = new Set(envelopes.map(e => e.id));
  const expenses = cleanList(data.expenses, 10000, e => {
    if(!isPlainObject(e)) return null;
    const amount = safeNum(e.amount, 0, 1e9);
    if(amount === null || !validIsoDate(e.date)) return null;
    const currency = validCurrencyCode(e.currency) ? e.currency : settings.budgetCurrency;
    return {id: safeId(e.id), amount, currency,
      converted: safeNum(e.converted, -1e9, 1e9) ?? amount,
      envelopeId: envIds.has(e.envelopeId) ? e.envelopeId : '',
      date: e.date, note: safeStr(e.note, 300), store: safeStr(e.store, 120)};
  });
  const payments = cleanList(data.payments, 1000, pay => {
    if(!isPlainObject(pay)) return null;
    const amount = safeNum(pay.amount, 0, 1e9);
    if(amount === null || amount <= 0 || !validIsoDate(pay.date)) return null;
    return {id: safeId(pay.id), amount, date: pay.date, note: safeStr(pay.note, 300)};
  });
  return {configured: data.configured === true || settings.income > 0,
    setupSkipped: data.setupSkipped === true,
    settings, bills, envelopes, expenses, payments, ratesCache: null};
}

/* ---------- Verrouillage : PIN optionnel + biométrie optionnelle ---------- */
/* Le PIN est un verrou d'accès, pas un chiffrement : les données restent
   dans le stockage local de l'appareil, protégées par le verrouillage du
   téléphone lui-même. Le PIN n'est jamais stocké en clair (PBKDF2 salé). */
function loadSecurity(){
  try{
    const raw = localStorage.getItem(SECURITY_KEY);
    if(!raw) return {pinSalt:'', pinHash:'', iterations:0, biometric:false, webauthnCredId:'',
      failed:0, lockUntil:0};
    const s = JSON.parse(raw);
    return {pinSalt: safeStr(s.pinSalt, 64), pinHash: safeStr(s.pinHash, 128),
      iterations: safeNum(s.iterations, 0, 2000000) ?? 0,
      biometric: s.biometric === true,
      webauthnCredId: safeStr(s.webauthnCredId, 512),
      failed: safeNum(s.failed, 0, 1000) ?? 0,
      lockUntil: safeNum(s.lockUntil, 0, 1e15) ?? 0};
  }catch(e){ return {pinSalt:'', pinHash:'', iterations:0, biometric:false, webauthnCredId:'', failed:0, lockUntil:0}; }
}
let security = loadSecurity();
function saveSecurity(){ try{ localStorage.setItem(SECURITY_KEY, JSON.stringify(security)); }catch(e){} }
function pinEnabled(){ return !!(security.pinSalt && security.pinHash); }
function bytesToB64(bytes){
  let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
function b64ToBytes(b64){
  const bin = atob(b64); const out = new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function hashPin(pin, saltB64, iterations){
  const enc = new TextEncoder();
  if(window.crypto && crypto.subtle && crypto.subtle.deriveBits){
    const key = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      {name:'PBKDF2', salt: b64ToBytes(saltB64), iterations, hash:'SHA-256'}, key, 256);
    return bytesToB64(new Uint8Array(bits));
  }
  /* Repli sans WebCrypto (contexte non sécurisé) : hachage itéré, jamais en clair. */
  let h = saltB64 + ':' + String(pin);
  for(let i=0;i<iterations;i++){
    let x = 0x811c9dc5;
    for(let j=0;j<h.length;j++){ x ^= h.charCodeAt(j); x = Math.imul(x, 0x01000193) >>> 0; }
    h = x.toString(16) + ':' + saltB64 + ':' + String(pin);
  }
  return h;
}
async function setPin(pin){
  const salt = new Uint8Array(16);
  if(window.crypto && crypto.getRandomValues) crypto.getRandomValues(salt);
  else for(let i=0;i<16;i++) salt[i] = Math.floor(Math.random()*256);
  security.pinSalt = bytesToB64(salt);
  security.iterations = 120000;
  security.pinHash = await hashPin(pin, security.pinSalt, security.iterations);
  security.failed = 0; security.lockUntil = 0;
  saveSecurity();
}
function clearPin(){
  security.pinSalt = ''; security.pinHash = ''; security.iterations = 0;
  security.biometric = false; security.webauthnCredId = '';
  security.failed = 0; security.lockUntil = 0;
  saveSecurity();
}
async function verifyPin(pin){
  if(!pinEnabled()) return true;
  const now = Date.now();
  if(security.lockUntil > now) return false;
  const hash = await hashPin(pin, security.pinSalt, security.iterations || 120000);
  if(hash === security.pinHash){
    security.failed = 0; security.lockUntil = 0; saveSecurity();
    return true;
  }
  security.failed = (security.failed || 0) + 1;
  /* Délai progressif après 3 échecs : 30 s, 1 min, 2 min, 5 min max. */
  if(security.failed >= 3){
    const delay = Math.min(300000, 30000 * Math.pow(2, security.failed - 3));
    security.lockUntil = now + delay;
  }
  saveSecurity();
  return false;
}
/* Biométrie : le téléphone gère empreinte/visage, l'app ne reçoit qu'un oui/non.
   Android APK : pont natif (BiometricPrompt). PWA : WebAuthn si disponible. */
function nativePlugin(){
  try{
    if(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() &&
       Capacitor.Plugins && Capacitor.Plugins.DouNative) return Capacitor.Plugins.DouNative;
  }catch(e){}
  return null;
}
function isNativeApp(){ return !!nativePlugin() ||
  !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); }
async function biometricAvailable(){
  const native = nativePlugin();
  if(native && native.biometricAvailable){
    try{ const r = await native.biometricAvailable(); return !!(r && r.available); }
    catch(e){ return false; }
  }
  try{
    if(window.PublicKeyCredential &&
       PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable)
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  }catch(e){}
  return false;
}
async function biometricEnroll(){
  const native = nativePlugin();
  if(native && native.biometricAuthenticate){
    const r = await native.biometricAuthenticate();
    return !!(r && r.success);
  }
  if(!window.PublicKeyCredential || !navigator.credentials) return false;
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const cred = await navigator.credentials.create({publicKey: {
    challenge, rp: {name: 'DouBudget'},
    user: {id: new TextEncoder().encode('doubudget-local-user'),
           name: 'DouBudget', displayName: 'DouBudget'},
    pubKeyCredParams: [{type:'public-key', alg:-7}, {type:'public-key', alg:-257}],
    authenticatorSelection: {authenticatorAttachment:'platform', userVerification:'required',
                             residentKey:'preferred'},
    timeout: 60000, attestation: 'none'}});
  if(!cred || !cred.rawId) return false;
  security.webauthnCredId = bytesToB64(new Uint8Array(cred.rawId));
  saveSecurity();
  return true;
}
async function biometricUnlock(){
  const native = nativePlugin();
  if(native && native.biometricAuthenticate){
    try{ const r = await native.biometricAuthenticate(); return !!(r && r.success); }
    catch(e){ return false; }
  }
  if(!security.webauthnCredId || !navigator.credentials) return false;
  try{
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const assertion = await navigator.credentials.get({publicKey: {
      challenge, timeout: 60000, userVerification: 'required',
      allowCredentials: [{type:'public-key', id: b64ToBytes(security.webauthnCredId)}]}});
    return !!assertion;
  }catch(e){ return false; }
}

/* ---------- Mise à jour intégrée ---------- */
function compareVersions(a, b){
  const pa = String(a).replace(/^v/i,'').split('.').map(n => parseInt(n,10) || 0);
  const pb = String(b).replace(/^v/i,'').split('.').map(n => parseInt(n,10) || 0);
  for(let i=0;i<Math.max(pa.length,pb.length);i++){
    if((pa[i]||0) !== (pb[i]||0)) return (pa[i]||0) > (pb[i]||0) ? 1 : -1;
  }
  return 0;
}
function loadPendingUpdate(){
  try{
    const raw = localStorage.getItem(UPDATE_KEY);
    if(!raw) return;
    const u = JSON.parse(raw);
    if(u && typeof u.version === 'string' && compareVersions(u.version, APP_VERSION) > 0)
      updateInfo = {version: u.version.slice(0,20),
        url: typeof u.url === 'string' ? u.url : APK_URL,
        digest: typeof u.digest === 'string' && /^[0-9a-f]{64}$/i.test(u.digest) ? u.digest : ''};
  }catch(e){}
}
function storePendingUpdate(){
  try{
    if(updateInfo) localStorage.setItem(UPDATE_KEY, JSON.stringify(
      Object.assign({lastCheck: Date.now()}, updateInfo)));
    else localStorage.setItem(UPDATE_KEY, JSON.stringify({lastCheck: Date.now()}));
  }catch(e){}
}
async function fetchJsonTimeout(url, ms){
  const ctrl = ('AbortController' in window) ? new AbortController() : null;
  const timer = ctrl ? setTimeout(()=>ctrl.abort(), ms || 8000) : null;
  try{
    const r = await fetch(url, Object.assign({cache:'no-store'},
      ctrl ? {signal: ctrl.signal} : {}));
    if(!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { if(timer) clearTimeout(timer); }
}
/* Vérifie la dernière release GitHub (et version.json en repli pour la PWA).
   Échec/hors-ligne : silencieux, l'app n'est jamais bloquée. */
async function checkForUpdate(manual){
  if(!manual){
    try{
      const raw = localStorage.getItem(UPDATE_KEY);
      const last = raw ? (JSON.parse(raw).lastCheck || 0) : 0;
      if(Date.now() - last < 6 * 3600 * 1000) return updateInfo;
    }catch(e){}
  }
  if(manual){ updateStatus = 'Recherche d’une mise à jour…'; render(); }
  let found = null;
  try{
    const rel = await fetchJsonTimeout(RELEASE_API, 8000);
    const version = String((rel && rel.tag_name) || '').replace(/^v/i,'');
    if(/^\d+\.\d+\.\d+$/.test(version) && compareVersions(version, APP_VERSION) > 0){
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const asset = assets.find(a => a && a.name === 'DouBudget.apk');
      const url = asset && typeof asset.browser_download_url === 'string' &&
        asset.browser_download_url.startsWith(
          'https://github.com/Yanisimport-bit/doubudget/releases/download/')
        ? asset.browser_download_url : APK_URL;
      const digest = asset && typeof asset.digest === 'string'
        ? asset.digest.replace(/^sha256:/,'') : '';
      found = {version, url,
        digest: /^[0-9a-f]{64}$/i.test(digest) ? digest.toLowerCase() : ''};
    }
  }catch(e){ /* repli version.json ci-dessous */ }
  if(!found){
    try{
      const v = await fetchJsonTimeout(VERSION_JSON_URL + '?t=' + Date.now(), 8000);
      const version = v && typeof v.version === 'string' ? v.version : '';
      if(/^\d+\.\d+\.\d+$/.test(version) && compareVersions(version, APP_VERSION) > 0)
        found = {version, url: APK_URL, digest: ''};
    }catch(e){ /* hors-ligne : silence */ }
  }
  if(found){ updateInfo = found; }
  else if(manual && !updateInfo){ /* rien de plus récent, ou injoignable */ }
  else if(!found && updateInfo && compareVersions(updateInfo.version, APP_VERSION) <= 0) updateInfo = null;
  storePendingUpdate();
  if(manual) updateStatus = updateInfo
    ? 'Version ' + updateInfo.version + ' disponible.'
    : 'Tu as déjà la dernière version (' + APP_VERSION + '), ou la vérification n’a pas abouti (connexion ?).';
  render();
  return updateInfo;
}
async function applyUpdate(){
  if(!updateInfo) return;
  const native = nativePlugin();
  if(native && native.downloadAndInstall){
    updateStatus = 'Téléchargement de la version ' + updateInfo.version + '…';
    render();
    try{
      const can = native.canInstall ? await native.canInstall() : {allowed:true};
      if(can && can.allowed === false){
        updateStatus = 'Autorise « Installer des applications inconnues » pour DouBudget ' +
          'dans l’écran qui va s’ouvrir, puis appuie à nouveau sur Mettre à jour.';
        render();
        if(native.openInstallSettings) await native.openInstallSettings();
        return;
      }
      await native.downloadAndInstall({url: updateInfo.url, sha256: updateInfo.digest || ''});
      updateStatus = 'Confirme l’installation : tes données seront conservées.';
    }catch(e){
      updateStatus = 'Mise à jour impossible pour le moment : ' +
        (e && e.message ? e.message : 'réessaie plus tard') +
        '. Tu peux aussi utiliser le code Downloader 1065302.';
    }
    render();
    return;
  }
  /* PWA iPhone/navigateur : purge du cache de l'app (pas des données), rechargement. */
  updateStatus = 'Installation de la version ' + updateInfo.version + '…';
  render();
  try{
    if('serviceWorker' in navigator){
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.update().catch(()=>{})));
    }
    if(window.caches){
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('doubudget-')).map(k => caches.delete(k)));
    }
  }catch(e){}
  try{ localStorage.removeItem(UPDATE_KEY); }catch(e){}
  location.replace(location.pathname + '?maj=' + Date.now());
}
function updateBannerHtml(){
  if(!updateInfo) return '';
  return '<div class="card update-banner" role="alert">' +
    '<div class="label">Mise à jour disponible</div>' +
    '<div class="update-title">DouBudget ' + esc(updateInfo.version) + ' est prêt ' +
    '<span class="muted">(tu es en ' + APP_VERSION + ')</span></div>' +
    '<button class="cta" id="doUpdateBtn">Mettre à jour maintenant</button>' +
    (updateStatus ? '<p class="muted" style="margin:8px 0 0">' + esc(updateStatus) + '</p>' : '') +
    '<p class="muted" style="margin:6px 0 0">Tes données restent sur ton téléphone et sont conservées.</p></div>';
}
function bindUpdateBanner(){
  const b = document.getElementById('doUpdateBtn');
  if(b) b.onclick = () => applyUpdate();
}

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
function fmtBudget(amountInBudget){ /* toujours la monnaie du budget, sans conversion d'affichage */
  return fmtCur(amountInBudget, state.settings.budgetCurrency);
}

/* ---------- Période de paie ---------- */
function parseDate(s){
  if(typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if(!m) return null;
  const d = new Date(+m[1], +m[2]-1, +m[3]); /* minuit LOCAL, jamais UTC */
  return (d.getFullYear() === +m[1] && d.getMonth() === +m[2]-1 && d.getDate() === +m[3]) ? d : null;
}
/* Date locale AAAA-MM-JJ. NE JAMAIS utiliser toISOString() ici : en UTC+1
   (Paris), minuit local tombe la veille en UTC, ce qui décalait toutes les
   dates d'un jour, faisait rejeter des dates valides au chargement et
   disparaître les dépenses. Bug corrigé en 1.2.1. */
function isoDate(d){
  const pad = n => String(n).padStart(2,'0');
  return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate());
}
function todayIso(){ return isoDate(todayStart()); }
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
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + steps * (frequency === 'weekly' ? 7 : 14)); /* jours calendaires, insensible aux changements d’heure */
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
/* Paies réellement reçues dans la période en cours. En mode variable, leur
   total remplace le montant habituel ; sans aucune réception saisie pour la
   période, le budget utilise le montant habituel, libellé « estimé ». */
function paymentsInPeriod(p){
  p = p || periodInfo();
  return (state.payments || []).filter(pay => {
    const d = parseDate(pay.date); return d && d >= p.start && d < p.next;
  });
}
function incomeInfo(p){
  const s = state.settings;
  const expected = s.income || 0;
  if(s.payMode !== 'variable')
    return {used:expected, expected, received:0, estimated:false, diff:0, count:0};
  const list = paymentsInPeriod(p);
  const received = list.reduce((a,pay)=>a+(+pay.amount||0),0);
  if(list.length && received > 0)
    return {used:received, expected, received, estimated:false,
            diff:received-expected, count:list.length};
  return {used:expected, expected, received:0, estimated:true, diff:0, count:0};
}
function incomeDiffText(info){
  info = info || incomeInfo();
  if(state.settings.payMode !== 'variable') return '';
  if(info.estimated)
    return 'Paie estimée : ' + fmtBudget(info.expected) +
      ' (montant habituel). Dès que tu saisis la paie réellement reçue, ' +
      'le reste à vivre sera recalculé sur le montant réel.';
  const base = 'Paie reçue : ' + fmtBudget(info.received) +
    (info.count > 1 ? ' en ' + info.count + ' versements' : '');
  if(Math.abs(info.diff) < 0.005) return base + ', comme d’habitude.';
  return base + ', soit ' + fmtBudget(Math.abs(info.diff)) +
    (info.diff < 0 ? ' de moins' : ' de plus') +
    ' que d’habitude (' + fmtBudget(info.expected) + ').';
}
/* Enregistre une paie reçue. La première réception d'une période démarre la
   période à sa date (l'ancre lastPayday suit) ; les versements suivants dans
   la même période s'additionnent sans déplacer la période. */
function recordPayment(amount, dateStr, note){
  const pay = {id:uid(), amount, date:dateStr, note:note || ''};
  const p = periodInfo();
  const existing = paymentsInPeriod(p);
  const d = parseDate(dateStr);
  const anchor = parseDate(state.settings.lastPayday);
  if(d && !(existing.length && d >= p.start && d < p.next)){
    if(!anchor || d > anchor) state.settings.lastPayday = dateStr;
    else if(d < p.start && d >= addStep(p.start, p.frequency, -1) && !existing.length)
      state.settings.lastPayday = dateStr; /* reçue en avance sur la période estimée */
  }
  state.payments = state.payments || [];
  state.payments.unshift(pay);
  save();
  return pay;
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
  const income = incomeInfo(p);
  const spent = expensesInPeriod().reduce((a,e)=>a+(+e.converted||0),0);
  const fixed = billsPerPeriod();
  const left = income.used - (s.savings||0) - fixed - spent;
  const perDay = left / p.daysLeft;
  const projectedSpend = p.elapsed > 0 ? spent / p.elapsed * p.periodDays : spent;
  const forecast = income.used - (s.savings||0) - fixed - projectedSpend;
  return {spent, fixed, left, perDay, forecast, period:p, income};
}

/* Détail du calcul en toutes lettres, dans la monnaie du budget.
   Ex. « 1 200 € de paie − 100 € d'épargne − 300 € de charges − 50 € dépensé = 750 € » */
function calcDetailText(sum){
  sum = sum || budgetSummary();
  const payLabel = state.settings.payMode === 'variable'
    ? (sum.income.estimated ? ' de paie estimée − ' : ' de paie reçue − ')
    : ' de paie − ';
  return fmtBudget(sum.income.used) + payLabel +
    fmtBudget(state.settings.savings||0) + ' d’épargne − ' +
    fmtBudget(sum.fixed) + ' de charges − ' +
    fmtBudget(sum.spent) + ' dépensé = ' + fmtBudget(sum.left);
}

/* ---------- Taux en ligne (uniquement pour changer de monnaie) ---------- */
/* Aucun appel réseau au quotidien : les taux ne servent qu'au moment où
   l'utilisateur change la monnaie du budget dans les Réglages. Le reste du
   temps, l'app fonctionne avec les taux embarqués/derniers connus, sans
   rien inventer. Réponse aberrante = rejetée, dernier taux connu conservé. */
async function refreshRates(){
  const ctrl = ('AbortController' in window) ? new AbortController() : null;
  const timer = ctrl ? setTimeout(()=>ctrl.abort(), 8000) : null;
  try{
    const r = await fetch('https://open.er-api.com/v6/latest/EUR',
      ctrl ? {signal:ctrl.signal} : {});
    const v = validateRatesPayload(await r.json());
    if(!v) return false;
    rates = v.rates;
    ratesInfo = {date: v.date || isoDate(new Date()), source:'ExchangeRate-API (en ligne)'};
    state.ratesCache = {rates:v.rates, date:ratesInfo.date, source:ratesInfo.source};
    save();
    return true;
  }catch(e){ return false; }
  finally{ if(timer) clearTimeout(timer); }
}
function ratesDateText(){
  return ratesInfo.date
    ? new Date(ratesInfo.date+'T00:00:00').toLocaleDateString('fr-FR')
    : 'date inconnue';
}
function footerNoteText(){
  return 'Budget en ' + state.settings.budgetCurrency + ' — ' + nameOf(state.settings.budgetCurrency) +
    '. La monnaie se choisit à la configuration et se change uniquement dans Réglages. ' +
    'Données 100 % locales sur cet appareil : aucun compte, aucune publicité, aucune connexion bancaire.';
}

/* ---------- Interface ---------- */
const TABS = [['home','⌂','Accueil'],['env','▦','Enveloppes'],['exp','✎','Dépenses'],
              ['set','⚙','Réglages']];
function norm(s){ return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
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
function renderNav(){
  document.getElementById('bottomNav').innerHTML = TABS.map(([id,ic,lab]) =>
    '<button data-tab="'+id+'" class="'+(tab===id?'on':'')+'"><span class="ic">'+ic+'</span>'+lab+'</button>').join('');
  document.querySelectorAll('#bottomNav [data-tab]').forEach(b =>
    b.onclick = () => { if(locked) return; tab = b.dataset.tab; showingSetup = false;
      render(); window.scrollTo({top:0}); });
}
function dataWarningHtml(){
  return dataWarning ? '<div class="card warn-card" role="alert"><div class="label">Données</div>' +
    '<p class="warn-text" style="margin-top:6px">'+esc(dataWarning)+'</p>' +
    '<button class="cta ghost" id="dataWarningOk">J’ai compris</button></div>' : '';
}
function bindDataWarning(){
  const b = document.getElementById('dataWarningOk');
  if(b) b.onclick = () => { dataWarning = ''; render(); };
}
function render(){
  renderNav();
  document.getElementById('footerNote').textContent = footerNoteText();
  const main = document.getElementById('main');
  if(locked){ main.innerHTML = lockHtml(); bindLock(); return; }
  if(showingSetup){ main.innerHTML = dataWarningHtml() + updateBannerHtml() + setupHtml(); bindDataWarning(); bindUpdateBanner(); bindSetup(); return; }
  if(tab==='home'){ main.innerHTML = dataWarningHtml() + updateBannerHtml() + homeHtml(); bindDataWarning(); bindUpdateBanner(); bindHome(); }
  else if(tab==='env'){ main.innerHTML = dataWarningHtml() + envHtml(); bindDataWarning(); bindEnv(); }
  else if(tab==='exp'){ main.innerHTML = dataWarningHtml() + expHtml(); bindDataWarning(); bindExp(); }
  else { main.innerHTML = dataWarningHtml() + setHtml(); bindDataWarning(); bindSet(); }
}
/* Écran de verrouillage PIN / biométrie (optionnel, activé dans Réglages). */
function lockHtml(){
  const wait = security.lockUntil > Date.now()
    ? Math.ceil((security.lockUntil - Date.now()) / 1000) : 0;
  return '<div class="card lock-card"><div class="lock-icon" aria-hidden="true">🔒</div>' +
  '<h2 style="text-align:center;margin-top:6px">DouBudget est verrouillé</h2>' +
  '<p class="muted" style="text-align:center">Entre ton code PIN pour ouvrir ton budget.</p>' +
  (security.biometric ? '<button class="cta" id="lockBio">Déverrouiller avec empreinte / visage</button>' : '') +
  '<label class="flabel">Code PIN</label>' +
  '<input id="lockPin" type="password" inputmode="numeric" autocomplete="off" ' +
  'placeholder="••••" maxlength="12">' +
  '<button class="cta" id="lockBtn">Ouvrir</button>' +
  (wait ? '<p class="warn-text">Trop d’essais : réessaie dans ' + wait + ' s.</p>' : '') +
  '<p class="muted" style="margin-top:14px">Code oublié ? Il n’y a pas de porte dérobée : ' +
  'la seule solution est de réinitialiser les données de l’application sur cet appareil.</p>' +
  '<button class="cta ghost" id="lockReset">J’ai oublié mon code</button></div>';
}
function bindLock(){
  const unlock = () => { locked = false; render(); };
  const bio = document.getElementById('lockBio');
  if(bio) bio.onclick = async () => {
    if(await biometricUnlock()) unlock();
    else toast('Biométrie non reconnue : utilise ton code PIN');
  };
  const tryPin = async () => {
    const pin = document.getElementById('lockPin').value;
    if(!pin){ toast('Entre ton code PIN'); return; }
    if(await verifyPin(pin)) unlock();
    else { render(); toast(security.lockUntil > Date.now()
      ? 'Trop d’essais, attends un peu' : 'Code incorrect'); }
  };
  document.getElementById('lockBtn').onclick = tryPin;
  document.getElementById('lockPin').addEventListener('keydown', e => {
    if(e.key === 'Enter') tryPin();
  });
  document.getElementById('lockReset').onclick = () => {
    if(confirm('Réinitialiser DouBudget sur cet appareil ? Paie, charges, enveloppes, ' +
        'dépenses et code PIN seront effacés. Sans sauvegarde exportée, c’est irréversible.') &&
       confirm('Tu es sûr ? C’est la seule façon de rouvrir l’application sans le code.')){
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem(SECURITY_KEY);
      localStorage.removeItem(SETUP_DRAFT_KEY);
      security = loadSecurity();
      state = defaultState(); locked = false; showingSetup = true; tab = 'home';
      setupBills = null; setupDraft = {};
      render(); toast('Application réinitialisée');
    }
  };
  if(security.biometric && bio) setTimeout(() => bio.click(), 350);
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
function payModeButtonsHtml(idPrefix, current){
  return '<div class="segmented" role="group" aria-label="Type de paie">' +
    [['fixed','Paie fixe'],['variable','Paie variable']].map(([id,lab]) =>
      '<button type="button" class="seg'+(id===current?' on':'')+'" data-paymode="'+id+'" id="'+idPrefix+id+'">'+lab+'</button>').join('') +
    '</div>';
}
function bindPayModeButtons(idPrefix, onPick){
  ['fixed','variable'].forEach(id => {
    const b = document.getElementById(idPrefix+id);
    if(b) b.onclick = () => {
      ['fixed','variable'].forEach(other => {
        const el = document.getElementById(idPrefix+other);
        if(el) el.classList.toggle('on', other === id);
      });
      onPick(id);
    };
  });
}
/* Formulaire « J’ai reçu ma paie » : montant réel + date de réception.
   Utilisé sur l’accueil et dans les Réglages (historique modifiable là-bas). */
function payFormHtml(prefix, ed){
  const today = isoDate(todayStart());
  return '<label class="flabel">Montant réellement reçu ('+esc(state.settings.budgetCurrency)+')</label>' +
    '<input id="'+prefix+'PayAmount" type="number" inputmode="decimal" placeholder="Montant reçu" value="'+(ed?ed.amount:'')+'">' +
    '<label class="flabel">Date de réception</label>' +
    '<input id="'+prefix+'PayDate" type="date" value="'+esc(ed?ed.date:today)+'">' +
    '<button type="button" class="cta" id="'+prefix+'PaySave">' +
      (ed ? 'Enregistrer la paie reçue' : 'J’ai reçu ma paie') + '</button>' +
    (ed ? '<button type="button" class="cta ghost" id="'+prefix+'PayCancel">Annuler</button>' : '');
}
function bindPayForm(prefix){
  const btn = document.getElementById(prefix+'PaySave');
  if(!btn) return;
  btn.onclick = () => {
    const amount = num(document.getElementById(prefix+'PayAmount').value);
    const date = document.getElementById(prefix+'PayDate').value || isoDate(todayStart());
    if(amount <= 0){ toast('Entre le montant réellement reçu'); return; }
    if(!validIsoDate(date)){ toast('Date invalide : vérifie le jour choisi'); return; }
    if(editing.payment){
      const old = (state.payments||[]).find(x=>x.id===editing.payment);
      if(old){
        const wasAnchor = state.settings.lastPayday === old.date;
        old.amount = amount; old.date = date;
        if(wasAnchor) state.settings.lastPayday = date;
      }
      editing.payment = null; save(); render(); toast('Paie reçue modifiée');
      return;
    }
    recordPayment(amount, date);
    showPayForm = false; render();
    toast('Paie reçue enregistrée : ' + fmtBudget(amount) +
      ' — reste à vivre ' + fmtBudget(budgetSummary().left));
  };
  const cancel = document.getElementById(prefix+'PayCancel');
  if(cancel) cancel.onclick = () => { editing.payment = null; render(); };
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
function loadSetupDraft(){
  try{
    const raw = localStorage.getItem(SETUP_DRAFT_KEY);
    if(!raw) return;
    const d = JSON.parse(raw);
    if(!isPlainObject(d)) return;
    if(isPlainObject(d.draft)) setupDraft = d.draft;
    if(Array.isArray(d.bills) && d.bills.length)
      setupBills = d.bills.slice(0,50).map(b => ({name: safeStr(b && b.name,120) || 'Charge',
        amount: safeStr(b && b.amount, 32)}));
    if(['weekly','biweekly','monthly'].includes(d.frequency)) setupFrequency = d.frequency;
    if(['fixed','variable'].includes(d.payMode)) setupPayMode = d.payMode;
  }catch(e){}
}
function persistSetupDraft(){
  try{ localStorage.setItem(SETUP_DRAFT_KEY, JSON.stringify(
    {draft: setupDraft, bills: setupBills, frequency: setupFrequency, payMode: setupPayMode})); }catch(e){}
}
function setupHtml(){
  if(!setupBills){ loadSetupDraft(); }
  if(!setupBills) setupBills = SETUP_BILLS_DEFAULT.map(name => ({name, amount:''}));
  const today = isoDate(todayStart());
  return '<h2>Bienvenue dans DouBudget</h2>' +
  '<p class="setup-intro">Ton budget par période de paie, dans la monnaie de ton choix parmi toutes celles du monde. ' +
  'Réponds à ces quelques questions : tout reste sur ton téléphone, sans compte et sans publicité.</p>' +
  '<div class="card">' +
   '<label class="flabel">Ta monnaie (celle de ton budget)</label>' + currencyPickerHtml('suCur', setupDraft.suCur || 'EUR') +
  '<label class="flabel">Ta paie est fixe ou variable ?</label>' + payModeButtonsHtml('suPayMode-', setupPayMode) +
  '<p class="muted" style="margin:4px 2px 0">Variable : le montant change d’une paie à l’autre. ' +
  'Tu donneras le montant habituel, puis à chaque paie tu saisiras le montant réellement reçu ' +
  'et le budget se recalculera dessus.</p>' +
  '<label class="flabel">Montant habituel à chaque paie</label><input id="suIncome" type="number" inputmode="decimal" placeholder="Ex. 1200" value="'+esc(setupDraft.suIncome||'')+'">' +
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
  '<button class="cta ghost" id="suSkip">Passer pour l’instant, configurer plus tard</button>' +
  '<p class="note">Tu peux naviguer dans toute l’application sans terminer la configuration : ' +
  'tes saisies sont gardées et tu pourras reprendre quand tu veux. ' +
  'Tu pourras aussi tout modifier ensuite dans Réglages, Enveloppes et Dépenses.</p>';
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
  persistSetupDraft();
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
  return {cur:readCurrencyPicker('suCur', setupDraft.suCur || 'EUR'), payMode:setupPayMode,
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
    '<div class="kv"><span>Paie '+(v.payMode==='variable'?'variable, habituellement':'fixe')+'</span><b>'+f(v.income)+' · '+frequencyLabel(v.frequency)+'</b></div>' +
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
  bindPayModeButtons('suPayMode-', id => { setupPayMode = id; updateSetupRecap(); });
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
  document.getElementById('suSkip').onclick = () => {
    syncSetupBillsFromDom();
    state.setupSkipped = true; save();
    showingSetup = false; tab = 'home'; render(); window.scrollTo({top:0});
    toast('Pas de souci : tu configureras quand tu veux');
  };
  document.getElementById('suStart').onclick = () => {
    const v = setupValues();
    if(v.income <= 0){ toast('Entre le montant de ta paie pour commencer'); return; }
    if(!v.last){ toast('Donne la date de ton dernier paiement'); return; }
    state.settings = {income:v.income, frequency:v.frequency, payMode:v.payMode, lastPayday:v.last,
      savings:v.savings, budgetCurrency:v.cur,
      dzdMode: state.settings.dzdMode || 'official',
      dzdManualRate: state.settings.dzdManualRate || 0,
      square: state.settings.square || Object.assign({}, SQUARE_DEFAULT)};
    state.bills = setupBills
      .map(b => ({id:uid(), name:b.name, amount:Math.max(0,num(b.amount)), day:1}))
      .filter(b => b.amount > 0);
    state.envelopes = SETUP_ENVS.map((n,i)=>({id:uid(), name:n,
      amount:Math.max(0,num(document.getElementById('suEnv'+i).value))}));
    state.configured = true; state.setupSkipped = false;
    setupBills = null; setupDraft = {};
    try{ localStorage.removeItem(SETUP_DRAFT_KEY); }catch(e){}
    save(); showingSetup = false; tab='home'; render();
    toast('C’est prêt ! Bon budget, Dou.');
  };
}

/* ----- Accueil ----- */
function homeHtml(){
  const s = state.settings;
  if(!state.configured || !(s.income > 0)){
    return '<div class="card hero"><div class="label">Bienvenue dans DouBudget</div>' +
    '<div class="big" style="font-size:30px">Ton budget n’est pas encore configuré</div>' +
    '<div class="sub">Donne ta paie, ta fréquence et tes charges : l’application calculera ' +
    'combien tu peux dépenser par jour, épargne protégée. Tu peux aussi naviguer librement ' +
    'dans les onglets et configurer plus tard.</div>' +
    '<button class="cta" id="homeSetupBtn" style="margin-top:16px">Configurer mon budget</button></div>' +
    '<div class="card"><div class="label">En attendant</div>' +
    '<p class="muted" style="margin:8px 0 0">Les onglets Enveloppes, Dépenses et Réglages ' +
    'fonctionnent déjà. Aucun chiffre n’est inventé : le reste par jour apparaîtra dès que ta paie sera saisie.</p></div>';
  }
  const sum = budgetSummary(), p = sum.period;
  const nextStr = p.next.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'});
  return '<div class="card hero reste-a-vivre'+(sum.left<0?' negative':'')+'">' +
    '<div class="label">Reste à vivre</div>' +
    '<div class="big">'+fmtBudget(sum.left)+'</div>' +
    '<div class="sub">Soit <b>'+fmtBudget(sum.perDay)+' par jour</b> pendant '+p.daysLeft+' jour'+(p.daysLeft>1?'s':'')+
    ', jusqu’à ta prochaine paie ('+nextStr+'). Paie moins épargne, charges fixes ' +
    'et dépenses déjà faites : chaque dépense ajoutée fait baisser ce reste.</div>' +
    (incomeDiffText(sum.income) ? '<div class="sub" style="margin-top:8px">'+esc(incomeDiffText(sum.income))+'</div>' : '') +
    '<div class="calc-detail">'+esc(calcDetailText(sum))+'</div></div>' +
  (s.payMode === 'variable'
    ? '<div class="card"><div class="label">Paie variable</div>' +
      (showPayForm ? payFormHtml('h')
        : '<button type="button" class="cta" id="homePayBtn">J’ai reçu ma paie</button>' +
          '<p class="muted">Saisis le montant réellement reçu : la période démarre à la date ' +
          'de réception et le reste à vivre se recalcule sur le montant réel. ' +
          'Plusieurs versements dans la même période s’additionnent.</p>') + '</div>'
    : '') +
  '<div class="grid">' +
    '<button type="button" class="mini tappable" id="payCard" aria-label="Modifier le montant de la paie">' +
      '<span class="row"><span class="label">Paie '+(s.payMode==='variable'
        ? (sum.income.estimated ? 'estimée' : 'reçue') : 'fixe')+' · '+frequencyLabel(p.frequency)+'</span>' +
      '<span class="edit-hint">Modifier ›</span></span>' +
      '<span class="v">'+fmtBudget(sum.income.used)+'</span></button>' +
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
    '<div class="muted">Prix de l’achat, en '+esc(s.budgetCurrency)+'</div>' +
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
  const budgetCur = state.settings.budgetCurrency;
  /* Ancienne dépense en devise étrangère : on affiche son montant converti
     dans la monnaie du budget. Si l'utilisateur enregistre sans changer ce
     montant, l'original est conservé tel quel (voir readExpenseForm). */
  const foreign = ed && ed.currency && ed.currency !== budgetCur;
  const shownAmount = ed ? (foreign ? ed.converted : ed.amount) : '';
  return '<label class="flabel">Montant ('+esc(budgetCur)+')</label>' +
  '<input id="'+prefix+'Amount" type="number" inputmode="decimal" placeholder="Montant" value="'+shownAmount+'">' +
  (foreign ? '<p class="muted">Ancienne dépense en '+esc(ed.currency)+' ('+
    fmtCur(ed.amount, ed.currency)+') : le montant ci-dessus est sa valeur en '+
    esc(budgetCur)+'. Si tu ne le changes pas, l’original est conservé.</p>' : '') +
  '<label class="flabel">Magasin / enseigne (optionnel)</label>' +
  '<input id="'+prefix+'Store" type="text" list="'+prefix+'StoreList" autocomplete="off" ' +
  'placeholder="Ex. Carrefour, ou appuie sur un magasin ci-dessous" value="'+(ed?esc(ed.store||''):'')+'">' +
  '<datalist id="'+prefix+'StoreList">' +
    storeOptions().map(n=>'<option value="'+esc(n)+'"></option>').join('') + '</datalist>' +
  '<div class="store-chips" role="group" aria-label="Choisir un magasin">' +
    storeOptions().slice(0,18).map(n=>'<button type="button" class="store-chip'+
      (ed && norm(ed.store||'')===norm(n)?' on':'')+'" data-store-chip="'+prefix+
      '" data-store="'+esc(n)+'">'+esc(n)+'</button>').join('') + '</div>' +
  '<label class="flabel">Enveloppe</label><select id="'+prefix+'Env">' +
    state.envelopes.map(e=>'<option value="'+e.id+'"'+(ed&&ed.envelopeId===e.id?' selected':'')+'>'+esc(e.name)+'</option>').join('') +
    '<option value=""'+(ed&&!ed.envelopeId?' selected':'')+'>Sans enveloppe</option></select>' +
  '<label class="flabel">Date</label><input id="'+prefix+'Date" type="date" value="'+esc(ed?ed.date:today)+'">' +
  '<label class="flabel">Note (optionnel)</label><input id="'+prefix+'Note" type="text" placeholder="Ex. courses au marché" value="'+(ed?esc(ed.note||''):'')+'">' +
  '<button class="cta" id="'+prefix+'Add">'+(ed?'Enregistrer la dépense':'Ajouter la dépense')+'</button>' +
  (ed ? '<button class="cta ghost" id="'+prefix+'Cancel">Annuler</button>' : '');
}
function bindStoreChips(prefix){
  document.querySelectorAll('[data-store-chip="'+prefix+'"]').forEach(b => b.onclick = () => {
    const input = document.getElementById(prefix+'Store');
    if(input) input.value = b.dataset.store;
    document.querySelectorAll('[data-store-chip="'+prefix+'"]').forEach(x =>
      x.classList.toggle('on', x === b));
  });
}
function expenseInCurrentPeriod(dateStr){
  const d = parseDate(dateStr); if(!d) return false;
  const p = periodInfo();
  return d >= p.start && d < p.next;
}
/* Dépense hors période : on prévient clairement au lieu de la laisser
   silencieusement hors du reste à vivre. Renvoie false si l'utilisateur
   préfère corriger la date (le formulaire reste rempli). */
function confirmExpensePeriod(e){
  if(expenseInCurrentPeriod(e.date)) return true;
  const p = periodInfo();
  const fmt = d => d.toLocaleDateString('fr-FR',{day:'numeric',month:'long'});
  const lastDay = new Date(p.next.getFullYear(), p.next.getMonth(), p.next.getDate()-1);
  return confirm('Attention : cette dépense est datée du ' +
    parseDate(e.date).toLocaleDateString('fr-FR') + ', hors de la période en cours ' +
    '(du ' + fmt(p.start) + ' au ' + fmt(lastDay) + ').\n\n' +
    'Elle sera gardée dans l’historique, mais elle ne sera pas déduite du reste à vivre ' +
    'ni de son enveloppe pour cette période.\n\n' +
    'OK = l’ajouter quand même. Annuler = corriger la date.');
}
function readExpenseForm(prefix, ed){
  const amount = num(document.getElementById(prefix+'Amount').value);
  const budgetCur = state.settings.budgetCurrency;
  const envelopeId = document.getElementById(prefix+'Env').value;
  const date = document.getElementById(prefix+'Date').value || isoDate(todayStart());
  const note = document.getElementById(prefix+'Note').value.trim();
  const storeEl = document.getElementById(prefix+'Store');
  const store = storeEl ? storeEl.value.trim() : '';
  if(amount <= 0){ toast('Entre un montant'); return null; }
  if(!validIsoDate(date)){ toast('Date invalide : vérifie le jour choisi'); return null; }
  /* Ancienne dépense étrangère modifiée sans changer le montant converti :
     on garde montant/devise/converti d'origine, aucune double conversion.
     Montant changé = nouvelle dépense dans la monnaie du budget. */
  if(ed && ed.currency && ed.currency !== budgetCur &&
     Math.abs(amount - (+ed.converted || 0)) < 0.005)
    return {amount:ed.amount, currency:ed.currency, envelopeId, date, note, store,
            converted:ed.converted};
  return {amount, currency:budgetCur, envelopeId, date, note, store, converted:amount};
}
function bindHome(){
  const setupBtn = document.getElementById('homeSetupBtn');
  if(setupBtn){ setupBtn.onclick = () => { showingSetup = true; render(); window.scrollTo({top:0}); }; return; }
  document.getElementById('payCard').onclick = () => {
    tab = 'set'; render(); window.scrollTo({top:0});
    const income = document.getElementById('setIncome');
    if(income){ income.focus(); income.select(); }
  };
  document.getElementById('simBtn').onclick = () => {
    const a = num(document.getElementById('simAmount').value);
    if(a <= 0){ toast('Entre le prix de l’achat'); return; }
    const sum = budgetSummary();
    const cost = a;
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
  const homePayBtn = document.getElementById('homePayBtn');
  if(homePayBtn) homePayBtn.onclick = () => { showPayForm = true; render(); };
  bindPayForm('h');
  bindStoreChips('q');
  document.getElementById('qAdd').onclick = () => {
    const e = readExpenseForm('q'); if(!e) return;
    if(!confirmExpensePeriod(e)) return;
    state.expenses.unshift(Object.assign({id:uid()}, e)); save(); render();
    toast('Dépense ajoutée : ' + fmtBudget(e.converted) +
          ' — reste à vivre ' + fmtBudget(budgetSummary().left));
  };
}

/* ----- Enveloppes ----- */
function envelopeSpent(id){
  return expensesInPeriod().filter(e=>e.envelopeId===id).reduce((a,e)=>a+(+e.converted||0),0);
}
function envHtml(){
  const rows = state.envelopes.map(e => {
    const spent = envelopeSpent(e.id);
    const pct = e.amount > 0 ? Math.min(100, spent/e.amount*100) : (spent > 0 ? 100 : 0);
    const reste = e.amount > 0
      ? 'Reste '+fmtBudget(e.amount-spent)
      : (spent > 0 ? 'Dépensé '+fmtBudget(spent)+' · budget à définir (reste '+fmtBudget(-spent)+')'
                   : 'Budget à définir');
    return '<div class="env"><div class="row"><b>'+esc(e.name)+'</b><span>'+fmtBudget(spent)+' / '+fmtBudget(e.amount)+'</span></div>' +
      '<div class="bar"><i class="'+(pct>85?'warn':'')+'" style="width:'+pct+'%"></i></div>' +
      '<div class="row" style="margin-top:6px"><span class="muted">'+reste+'</span>' +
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
    '<div><span><b>'+fmtBudget(e.converted)+'</b>' +
    (e.currency && e.currency !== state.settings.budgetCurrency
      ? ' <span class="muted">(ancienne dépense : '+fmtCur(e.amount, e.currency)+')</span>' : '') +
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
  bindStoreChips('e');
  document.getElementById('eAdd').onclick = () => {
    const old = editing.expense ? state.expenses.find(x=>x.id===editing.expense) : null;
    const e = readExpenseForm('e', old); if(!e) return;
    if(!confirmExpensePeriod(e)) return;
    if(editing.expense){
      if(old) Object.assign(old, e);
      editing.expense = null; toast('Dépense modifiée');
    } else {
      state.expenses.unshift(Object.assign({id:uid()}, e));
      toast('Dépense ajoutée : ' + fmtBudget(e.converted) +
            ' — reste à vivre ' + fmtBudget(budgetSummary().left));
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

/* ----- Dinar algérien : réglage discret, dans Réglages uniquement -----
   Il n'y a plus d'écran convertisseur. Ce choix ne sert qu'au moment de
   changer la monnaie du budget entre euro et dinar algérien : taux officiel,
   taux Square (parallèle) ou taux personnel. Le réglage de Dou est conservé. */
function dzdDetailHtml(){
  const st = state.settings, sq = st.square || SQUARE_DEFAULT;
  const official = rates.DZD ? fmtCur(rates.DZD,'DZD') : '—';
  const sqDate = sq.date ? new Date(sq.date+'T00:00:00').toLocaleDateString('fr-FR') : '';
  if(st.dzdMode === 'square'){
    return '<div class="kv"><span>Achat (tu vends tes euros)</span><b>1 € = '+fmtCur(sq.buy,'DZD')+'</b></div>' +
      '<div class="kv"><span>Vente (tu achètes des euros)</span><b>1 € = '+fmtCur(sq.sell,'DZD')+'</b></div>' +
      '<p class="muted">Taux Square relevé le '+sqDate+' — '+esc(sq.source||'')+'. ' +
      'Indicatif : il varie selon le lieu et le moment. Ce n’est pas un taux P2P/USDT.</p>' +
      '<label class="flabel">Corriger le taux d’achat (DZD pour 1 €)</label>' +
      '<input id="sqBuy" type="number" inputmode="decimal" value="'+sq.buy+'">' +
      '<label class="flabel">Corriger le taux de vente (DZD pour 1 €)</label>' +
      '<input id="sqSell" type="number" inputmode="decimal" value="'+sq.sell+'">' +
      '<button type="button" class="cta ghost" id="sqSave">Enregistrer mon taux Square</button>' +
      '<a class="cta ghost link-btn" href="'+esc(sq.url||SQUARE_DEFAULT.url)+'" target="_blank" rel="noopener noreferrer">Voir le taux du jour</a>';
  }
  if(st.dzdMode === 'manual'){
    return '<label class="flabel">Mon taux (DZD pour 1 €)</label>' +
      '<input id="dzdManual" type="number" inputmode="decimal" placeholder="Ex. 278" value="'+(st.dzdManualRate||'')+'">' +
      '<button type="button" class="cta ghost" id="dzdManualSave">Enregistrer mon taux</button>' +
      '<p class="muted">Ton taux personnel, gardé sur cet appareil. Il servira si tu changes ' +
      'la monnaie du budget entre euro et dinar algérien.</p>';
  }
  return '<p class="muted">Taux officiel actuel : 1 € = '+official+' (taux du '+ratesDateText()+'). ' +
    'En Algérie, les échanges entre particuliers se font surtout au marché parallèle (Square), ' +
    'avec un taux très différent : choisis « Taux Square » si c’est celui que tu utilises ' +
    'quand tu changes entre euro et dinar.</p>';
}
function dzdSettingsHtml(){
  const st = state.settings;
  const relevant = st.budgetCurrency === 'EUR' || st.budgetCurrency === 'DZD';
  return '<div id="dzdSettings"'+(relevant ? '' : ' style="display:none"')+'>' +
    '<label class="flabel">Dinar algérien, si tu changes entre euro et dinar</label>' +
    '<div class="segmented" role="group" aria-label="Taux du dinar algérien">' +
    [['official','Taux officiel'],['square','Taux Square'],['manual','Mon taux']].map(([id,lab]) =>
      '<button type="button" class="seg'+(st.dzdMode===id?' on':'')+'" data-dzd-mode="'+id+'">'+lab+'</button>').join('') +
    '</div><div id="dzdDetail">' + dzdDetailHtml() + '</div></div>';
}
function bindDzdDetail(){
  const sqSave = document.getElementById('sqSave');
  if(sqSave) sqSave.onclick = () => {
    const buy = num(document.getElementById('sqBuy').value);
    const sell = num(document.getElementById('sqSell').value);
    if(buy <= 0 || sell <= 0){ toast('Entre un taux d’achat et un taux de vente'); return; }
    state.settings.square = {buy, sell, date: isoDate(todayStart()),
      source:'Taux saisi par Dou', url:(state.settings.square||{}).url || SQUARE_DEFAULT.url};
    save(); toast('Taux Square enregistré : achat '+buy+' / vente '+sell);
  };
  const manualSave = document.getElementById('dzdManualSave');
  if(manualSave) manualSave.onclick = () => {
    const v = num(document.getElementById('dzdManual').value);
    if(v <= 0){ toast('Entre ton taux en dinars pour 1 €'); return; }
    state.settings.dzdManualRate = v; save();
    toast('Ton taux est enregistré : 1 € = '+v+' DZD');
  };
}
function bindDzdSettings(){
  document.querySelectorAll('[data-dzd-mode]').forEach(b => b.onclick = () => {
    state.settings.dzdMode = b.dataset.dzdMode; save();
    document.querySelectorAll('[data-dzd-mode]').forEach(x =>
      x.classList.toggle('on', x === b));
    const detail = document.getElementById('dzdDetail');
    if(detail){ detail.innerHTML = dzdDetailHtml(); bindDzdDetail(); }
    toast(b.dataset.dzdMode === 'square' ? 'Dinar au taux Square (parallèle)'
      : b.dataset.dzdMode === 'manual' ? 'Dinar à ton taux personnel' : 'Dinar au taux officiel');
  });
  bindDzdDetail();
  /* Le bloc n'apparaît que si la monnaie actuelle ou celle choisie dans le
     menu est l'euro ou le dinar algérien. */
  const picker = document.getElementById('setCur');
  const box = document.getElementById('dzdSettings');
  if(picker && box){
    const toggle = () => {
      const picked = readCurrencyPicker('setCur', state.settings.budgetCurrency);
      const relevant = ['EUR','DZD'].includes(state.settings.budgetCurrency) ||
        ['EUR','DZD'].includes(picked);
      box.style.display = relevant ? '' : 'none';
    };
    picker.addEventListener('input', toggle);
    picker.addEventListener('change', toggle);
  }
}

/* Historique des paies reçues (Réglages) : saisie, modification, suppression.
   En mode fixe, la section explique simplement comment passer en variable. */
function payHistoryHtml(){
  const s = state.settings;
  if(s.payMode !== 'variable'){
    return '<h2>Paies reçues</h2><div class="card">' +
      '<p class="muted" style="margin-top:0">Ta paie est en mode fixe : le budget utilise ' +
      'le montant habituel ci-dessus. Si ton salaire change d’une paie à l’autre, choisis ' +
      '« Paie variable » ci-dessus puis enregistre : tu pourras alors saisir chaque montant ' +
      'réellement reçu et le budget se recalculera dessus.</p></div>';
  }
  const ed = editing.payment ? (state.payments||[]).find(x=>x.id===editing.payment) : null;
  const list = [...(state.payments||[])].sort((a,b)=> b.date.localeCompare(a.date));
  const rows = list.map(pay =>
    '<div><span><b>'+fmtBudget(pay.amount)+'</b><br><span class="muted">reçue le '+
    new Date(pay.date+'T00:00:00').toLocaleDateString('fr-FR')+
    (pay.note ? ' · '+esc(pay.note) : '')+'</span></span>' +
    '<span class="item-actions"><button class="cta small ghost" data-edit-pay="'+pay.id+'">Modifier</button>' +
    '<button class="cta small danger" data-del-pay="'+pay.id+'">Supprimer</button></span></div>').join('');
  const info = incomeInfo();
  return '<h2>Paies reçues</h2><div class="card">' +
    (incomeDiffText(info) ? '<p class="muted" style="margin-top:0">'+esc(incomeDiffText(info))+'</p>' : '') +
    payFormHtml('s', ed) +
    '<div class="list" style="margin-top:10px">' +
    (rows || '<p class="muted">Aucune paie reçue saisie pour le moment : le budget utilise ' +
      'le montant habituel, libellé « estimé ».</p>') + '</div></div>';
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
    '<label class="flabel">Ta paie est fixe ou variable ?</label>' + payModeButtonsHtml('setPayMode-', s.payMode) +
    '<label class="flabel">Montant habituel à chaque paie</label><input id="setIncome" type="number" inputmode="decimal" value="'+s.income+'">' +
    '<label class="flabel">Tu es payé comment ?</label>' + frequencyButtonsHtml('setFreq-', s.frequency) +
    '<label class="flabel">Date de ton dernier paiement</label><input id="setLast" type="date" value="'+esc(s.lastPayday)+'">' +
    '<p class="muted" style="margin:4px 2px 0">Prochaine paie calculée : <b id="setNextComputed">' +
      periodInfo().next.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})+'</b></p>' +
    '<label class="flabel">Épargne protégée par période</label><input id="setSavings" type="number" inputmode="decimal" value="'+s.savings+'">' +
    '<button class="cta" id="setSave">Enregistrer</button>' +
    '<p class="muted">Changer la monnaie du budget convertit tous les montants enregistrés au taux du moment, avec une confirmation avant. Rien n’est effacé.</p>' +
    dzdSettingsHtml() + '</div>' +

  payHistoryHtml() +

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

  (!state.configured
    ? '<h2>Configuration</h2><div class="card"><p class="muted" style="margin-top:0">' +
      'Ton budget n’est pas encore configuré. Reprends l’assistant quand tu veux, ' +
      'tes saisies sont gardées.</p>' +
      '<button class="cta" id="resumeSetup">Terminer la configuration</button></div>'
    : '') +

  '<h2>Mise à jour de l’application</h2><div class="card">' +
    '<div class="kv"><span>Version installée</span><b>v' + APP_VERSION + '</b></div>' +
    (updateInfo ? '<div class="kv"><span>Nouvelle version</span><b>v' + esc(updateInfo.version) + '</b></div>' : '') +
    (updateInfo
      ? '<button class="cta" id="setDoUpdate">Mettre à jour vers ' + esc(updateInfo.version) + '</button>'
      : '<button class="cta ghost" id="setCheckUpdate">Rechercher une mise à jour</button>') +
    (updateStatus ? '<p class="muted">' + esc(updateStatus) + '</p>' : '') +
    '<p class="muted">L’application vérifie toute seule à l’ouverture et t’annonce les nouvelles ' +
    'versions sur l’accueil, y compris les correctifs de sécurité. Tes données sont conservées.</p></div>' +

  '<h2>Sécurité</h2><div class="card" id="securityCard">' +
    '<div class="kv"><span>Code PIN</span><b>' + (pinEnabled() ? 'Activé' : 'Désactivé') + '</b></div>' +
    '<div class="kv"><span>Empreinte / visage</span><b id="bioState">' +
      (security.biometric ? 'Activé' : 'Désactivé') + '</b></div>' +
    '<p class="muted">Optionnel : un code PIN pour ouvrir DouBudget, en plus du verrouillage ' +
    'de ton téléphone. C’est un verrou d’accès, pas un chiffrement : tes données restent sur ' +
    'cet appareil, sans compte ni serveur. Le code n’est jamais enregistré en clair.</p>' +
    (pinEnabled()
      ? '<label class="flabel">Code PIN actuel</label>' +
        '<input id="pinCurrent" type="password" inputmode="numeric" autocomplete="off" maxlength="12">' +
        '<label class="flabel">Nouveau code PIN (4 à 12 chiffres)</label>' +
        '<input id="pinNew" type="password" inputmode="numeric" autocomplete="off" maxlength="12">' +
        '<button class="cta ghost" id="pinChange">Changer le code PIN</button>' +
        '<button class="cta ghost" id="bioToggle">' +
          (security.biometric ? 'Désactiver empreinte / visage' : 'Activer empreinte / visage') + '</button>' +
        '<button class="cta danger" id="pinDisable">Désactiver le code PIN</button>'
      : '<label class="flabel">Choisis un code PIN (4 à 12 chiffres)</label>' +
        '<input id="pinNew" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="••••">' +
        '<label class="flabel">Répète le code PIN</label>' +
        '<input id="pinConfirm" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="••••">' +
        '<button class="cta" id="pinEnable">Activer le code PIN</button>') +
    '<p class="muted" id="bioNote"></p></div>' +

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
function csvCell(v){
  let t = String(v).replace(/;/g, ',').replace(/[\r\n]+/g, ' ');
  if(/^[=+\-@]/.test(t)) t = "'" + t;
  return t;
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
let setPayMode = null;

function validPinFormat(pin){ return /^\d{4,12}$/.test(String(pin||'')); }
async function bindSecuritySettings(){
  const note = document.getElementById('bioNote');
  const bioBtn = document.getElementById('bioToggle');
  if(bioBtn && !security.biometric){
    const available = await biometricAvailable();
    if(!available){
      bioBtn.disabled = true; bioBtn.style.opacity = '.45';
      if(note) note.textContent = 'Empreinte / visage non disponible sur cet appareil ou ce navigateur : le code PIN reste ton verrou.';
    } else if(note) note.textContent = 'Ton téléphone gère l’empreinte ou le visage : DouBudget ne reçoit qu’un oui ou un non, rien ne sort de l’appareil. Le code PIN reste toujours utilisable en secours.';
  }
  const enable = document.getElementById('pinEnable');
  if(enable) enable.onclick = async () => {
    const pin = document.getElementById('pinNew').value;
    const confirmPin = document.getElementById('pinConfirm').value;
    if(!validPinFormat(pin)){ toast('Code PIN : 4 à 12 chiffres'); return; }
    if(pin !== confirmPin){ toast('Les deux codes ne correspondent pas'); return; }
    await setPin(pin); render(); toast('Code PIN activé 🔒');
  };
  const change = document.getElementById('pinChange');
  if(change) change.onclick = async () => {
    const current = document.getElementById('pinCurrent').value;
    const pin = document.getElementById('pinNew').value;
    if(!(await verifyPin(current))){ toast('Code actuel incorrect'); return; }
    if(!validPinFormat(pin)){ toast('Nouveau code : 4 à 12 chiffres'); return; }
    await setPin(pin); render(); toast('Code PIN changé');
  };
  const disable = document.getElementById('pinDisable');
  if(disable) disable.onclick = async () => {
    const current = document.getElementById('pinCurrent').value;
    if(!(await verifyPin(current))){ toast('Entre ton code actuel pour désactiver'); return; }
    if(!confirm('Désactiver le code PIN et la biométrie ?')) return;
    clearPin(); render(); toast('Code PIN désactivé');
  };
  if(bioBtn) bioBtn.onclick = async () => {
    if(security.biometric){
      security.biometric = false; security.webauthnCredId = ''; saveSecurity();
      render(); toast('Empreinte / visage désactivé'); return;
    }
    try{
      if(await biometricEnroll()){
        security.biometric = true; saveSecurity(); render();
        toast('Empreinte / visage activé');
      } else toast('Activation biométrique refusée ou indisponible');
    }catch(e){ toast('Activation biométrique annulée'); }
  };
}
function bindSet(){
  setFrequency = state.settings.frequency;
  setPayMode = state.settings.payMode;
  const resume = document.getElementById('resumeSetup');
  if(resume) resume.onclick = () => { showingSetup = true; render(); window.scrollTo({top:0}); };
  const checkBtn = document.getElementById('setCheckUpdate');
  if(checkBtn) checkBtn.onclick = () => checkForUpdate(true);
  const doBtn = document.getElementById('setDoUpdate');
  if(doBtn) doBtn.onclick = () => applyUpdate();
  bindSecuritySettings();
  bindDzdSettings();
  const updateNextComputed = () => {
    const last = parseDate(document.getElementById('setLast').value);
    const el = document.getElementById('setNextComputed');
    if(last && el) el.textContent = nextPaydayFrom(last, setFrequency).next
      .toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'});
  };
  bindFrequencyButtons('setFreq-', id => { setFrequency = id; updateNextComputed(); });
  bindPayModeButtons('setPayMode-', id => { setPayMode = id; });
  bindPayForm('s');
  document.querySelectorAll('[data-edit-pay]').forEach(b => b.onclick = () => {
    editing.payment = b.dataset.editPay; render(); window.scrollTo({top:0});
  });
  document.querySelectorAll('[data-del-pay]').forEach(b => b.onclick = () => {
    const pay = (state.payments||[]).find(x=>x.id===b.dataset.delPay);
    if(pay && confirm('Supprimer cette paie reçue de '+fmtBudget(pay.amount)+' ? ' +
        'Si c’était la seule de la période, le budget repassera sur le montant habituel estimé.')){
      state.payments = state.payments.filter(x=>x.id!==pay.id);
      if(editing.payment === pay.id) editing.payment = null;
      save(); render(); toast('Paie reçue supprimée');
    }
  });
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
  document.getElementById('setSave').onclick = async () => {
    const s = state.settings;
    const newCur = readCurrencyPicker('setCur', s.budgetCurrency);
    const enteredIncome = Math.max(0, num(document.getElementById('setIncome').value));
    const enteredSavings = Math.max(0, num(document.getElementById('setSavings').value));
    if(newCur !== s.budgetCurrency){
      /* Seul moment où les taux en ligne sont demandés. Si le réseau échoue,
         on convertit au dernier taux connu, en le disant dans la confirmation. */
      const fresh = await refreshRates();
      const dzNote = (['EUR','DZD'].includes(s.budgetCurrency) && ['EUR','DZD'].includes(newCur) &&
          s.dzdMode !== 'official')
        ? '\n\nPour le dinar, ton réglage actuel sera utilisé (' +
          (s.dzdMode === 'square' ? 'taux Square' : 'ton taux personnel') + ').' : '';
      if(!confirm('Changer la monnaie du budget de '+s.budgetCurrency+' vers '+newCur+' ?\n\n' +
         'Tous tes montants enregistrés (paie, épargne, charges, enveloppes, dépenses) ' +
         'seront convertis au taux ' + (fresh ? 'du moment' : 'connu du ' + ratesDateText() +
         ' (connexion indisponible)') + '. Tes données ne sont pas effacées.' + dzNote)){
        render(); return;
      }
      const conv = v => convert(v, s.budgetCurrency, newCur);
      /* Paie/épargne : si le champ n'a pas été retouché, on convertit
         l'ancien montant ; s'il a été modifié, on le prend tel quel,
         déjà exprimé dans la nouvelle monnaie. */
      s.income = Math.abs(enteredIncome - s.income) < 0.005 ? conv(s.income) : enteredIncome;
      s.savings = Math.abs(enteredSavings - s.savings) < 0.005 ? conv(s.savings) : enteredSavings;
      state.bills.forEach(b => b.amount = conv(b.amount));
      state.envelopes.forEach(e => e.amount = conv(e.amount));
      state.expenses.forEach(e => e.converted = convert(e.amount, e.currency, newCur));
      (state.payments||[]).forEach(pay => pay.amount = conv(pay.amount));
      s.budgetCurrency = newCur;
    } else {
      s.income = enteredIncome;
      s.savings = enteredSavings;
    }
    s.frequency = setFrequency || s.frequency;
    s.payMode = setPayMode || s.payMode;
    s.lastPayday = document.getElementById('setLast').value || s.lastPayday;
    if(s.income > 0 && s.lastPayday){ state.configured = true; state.setupSkipped = false; }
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
    if(!confirm('Ce fichier contient tout ton budget (paie, charges, dépenses). ' +
        'Garde-le en lieu sûr, comme un document personnel, et ne l’envoie qu’à toi-même.\n\nExporter ?')) return;
    const {ratesCache, ...exportable} = state;
    download('doubudget-sauvegarde.json', JSON.stringify(exportable, null, 2), 'application/json');
    toast('Sauvegarde exportée — garde-la en lieu sûr');
  };
  document.getElementById('importJson').onchange = ev => {
    const file = ev.target.files && ev.target.files[0];
    if(!file) return;
    if(file.size > 2 * 1024 * 1024){ toast('Fichier trop gros : ce n’est pas une sauvegarde DouBudget'); return; }
    file.text().then(txt => {
      const report = {};
      const clean = sanitizeBackup(JSON.parse(txt), report);
      if(!clean) throw new Error('format');
      if(!confirm('Remplacer toutes les données actuelles par cette sauvegarde ? ' +
          'Ton code PIN, lui, ne change pas.' +
          (report.dropped > 0 ? '\n\nAttention : ' + report.dropped +
            ' élément(s) illisible(s) de ce fichier seront écartés.' : ''))) return;
      state = clean;
      migrateState(state);
      save(); showingSetup = false; tab='home'; render(); toast('Sauvegarde importée ✓');
    }).catch(()=>toast('Fichier illisible : ce n’est pas une sauvegarde DouBudget'));
  };
  document.getElementById('exportCsv').onclick = () => {
    const head = 'date;magasin;enveloppe;note;montant;devise;montant_budget;devise_budget\n';
    const lines = [...state.expenses].sort((a,b)=>a.date.localeCompare(b.date)).map(e =>
      [e.date, csvCell(e.store||''), csvCell(envName(e.envelopeId)), csvCell(e.note||''), e.amount, e.currency,
       Math.round(e.converted*100)/100, state.settings.budgetCurrency].join(';'));
    download('doubudget-depenses.csv', '﻿' + head + lines.join('\n'), 'text/csv;charset=utf-8');
    toast('Dépenses exportées en CSV');
  };
  document.getElementById('resetAll').onclick = () => {
    if(confirm('Tout effacer ? Paie, charges, enveloppes et dépenses seront supprimées de cet appareil.') &&
       confirm('Tu es sûr ? Sans sauvegarde exportée, c’est irréversible.')){
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem(SECURITY_KEY);
      localStorage.removeItem(SETUP_DRAFT_KEY);
      security = loadSecurity();
      state = defaultState(); editing = {bill:null, envelope:null, expense:null, payment:null};
      setupBills = null; setupDraft = {};
      showingSetup = true; tab='home'; render(); toast('Tout est effacé. On recommence proprement.');
    }
  };
}

/* ---------- Démarrage : affichage immédiat ---------- */
document.getElementById('versionBadge').textContent = 'v' + APP_VERSION;
locked = pinEnabled();
showingSetup = !state.configured && !state.setupSkipped;
loadPendingUpdate();
render();
/* Pas d'appel taux au démarrage : ils ne servent qu'au changement de monnaie. */
checkForUpdate(false);
if('serviceWorker' in navigator && /^https?:$/.test(location.protocol)){
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    /* Nouveau service worker actif : un rechargement propre, données intactes,
       pour ne plus rester bloqué sur une ancienne version en cache. */
    if(swReloaded || locked) return;
    swReloaded = true;
    try{
      if(sessionStorage.getItem('doubudget.swReload') === APP_VERSION) return;
      sessionStorage.setItem('doubudget.swReload', APP_VERSION);
    }catch(e){}
    location.reload();
  });
  navigator.serviceWorker.register('sw.js')
    .then(reg => reg.update().catch(()=>{}))
    .catch(()=>{});
}
/* Re-verrouillage si l'app reste en arrière-plan plus d'une minute. */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if(document.hidden) hiddenAt = Date.now();
  else if(pinEnabled() && hiddenAt && Date.now() - hiddenAt > 60000 && !locked){
    locked = true; render();
  }
});
/* Exposé pour les tests automatisés (aucune donnée personnelle). */
window.DouBudget = {convert, budgetSummary, periodInfo, billsPerPeriod, monthlyBillsTotal, calcDetailText,
  nextPaydayFrom, addStep, migrateState, usedStores, storeTotalsInPeriod, dzdRates,
  validateRatesPayload, sanitizeBackup, compareVersions, hashPin, verifyPin, setPin, clearPin,
  isoDate, parseDate, validIsoDate, todayIso, expenseInCurrentPeriod, envelopeSpent,
  pinEnabled, biometricAvailable, checkForUpdate, TABS, expenseFormHtml, readExpenseForm,
  dzdSettingsHtml, setHtml, payHistoryHtml, refreshRates, incomeInfo, incomeDiffText, paymentsInPeriod, recordPayment,
  get rates(){ return rates; }, get state(){ return state; },
  get updateInfo(){ return updateInfo; }, version: APP_VERSION};
