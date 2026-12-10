// Onglet Présentiel : entraînements récurrents, matchs (championnat importé automatiquement) et événements uniques,
// avec les réponses des joueurs en temps réel.
// Trois présentiels séparés, selon l'équipe choisie sur l'accueil (EQ, global de index.html) :
//   - seniors : commun aux équipes 1 et 2 (un événement vise l'équipe 1, l'équipe 2 ou les deux) ;
//   - -15 garçons (équipe 3) et -13 garçons (équipe 4) : chacun le sien.
// Données partagées dans Firebase (Firestore + connexion coach). Sans configuration : mode démo stocké sur l'appareil.
// Utilise les fonctions globales de index.html : D, EQ, $, esc, cap, team, shortName, playerName, slug, squad, venue, travel, hhmm, kpi.
// Les données des équipes sont chargées ici (data.json, data-2.json…) ; withData() prête temporairement l'une
// d'elles aux fonctions globales qui lisent D.
import { firebaseConfig } from './firebase-config.js';
import { EXOS, CATS, THEMES, AGES } from './exercices.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const TZ = 'Europe/Paris';
const TYPES = { entrainement: { lab: 'Entraînement' }, match: { lab: 'Match' }, evenement: { lab: 'Événement' } };
const JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];          // index = getUTCDay()
const ORDRE_JOURS = [1, 2, 3, 4, 5, 6, 0];
const ST = { p: { lab: 'Présent', ico: '✅' }, i: { lab: 'Incertain', ico: '❔' }, a: { lab: 'Absent', ico: '❌' } };

// Dernières séances de la trêve gardées sur le téléphone : l'encart de l'accueil s'affiche tout de suite, sans attendre Firebase
const TR_CACHE = 'hbc-treve-cache';
const st = { events: {}, joueurs: {}, reps: {}, seances: {}, exos: {}, blessures: {}, mesBl: {},treve: (() => { try { return JSON.parse(localStorage.getItem(TR_CACHE)) || {}; } catch (e) { return {}; } })(), blErr: null, user: null, ready: { e: false, j: false, r: false }, mode: null, err: null };
// Dernière copie du présentiel gardée sur le téléphone : les encarts s'affichent tout de suite au démarrage,
// puis Firebase les remplace dès qu'il répond (les blessures, données de santé, ne sont jamais gardées)
const PRES_CACHE = 'hbc-pres-cache';
(() => { try { const c = JSON.parse(localStorage.getItem(PRES_CACHE)); if (c && c.events && c.joueurs && c.reps) {
  Object.assign(st, { events: c.events, joueurs: c.joueurs, reps: c.reps, seances: c.seances || {}, exos: c.exos || {} }); st.ready = { e: true, j: true, r: true }; } } catch (e) {} })();
let presSaveT = null;
const presSave = () => { clearTimeout(presSaveT); presSaveT = setTimeout(() => { try {
  localStorage.setItem(PRES_CACHE, JSON.stringify({ events: st.events, joueurs: st.joueurs, reps: st.reps, seances: st.seances, exos: st.exos })); } catch (e) {} }, 500); };
// Bilan d'une séance d'entraînement (rempli par le coach) : présents réels et intensité, pour la fatigue des joueurs
const INT = { 1: { lab: 'Légère', ico: '🟢' }, 2: { lab: 'Moyenne', ico: '🟠' }, 3: { lab: 'Intense', ico: '🔴' } };
// Blessures déclarées par le joueur depuis ce téléphone : leurs identifiants secrets sont gardés ici
const MBL_KEY = 'hbc-mes-blessures', MBL_UN = {};
function mblIds() { const v = ls.get(MBL_KEY, []); return Array.isArray(v) ? v : []; }
function mblAdd(id) { const L = mblIds(); if (!L.includes(id)) { L.push(id); ls.set(MBL_KEY, L); } }
function mblForget(id) { ls.set(MBL_KEY, mblIds().filter(x => x !== id)); }
function mblChanged() { if (inPres()) changed(); }
function newBlId() { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', r = crypto.getRandomValues(new Uint8Array(20));
  return 'jb_' + Array.from(r, x => c[x % 62]).join(''); }
// Mes blessures (joueur identifié) : celles déclarées ici, plus celles que le coach voit s'il est connecté
function mesBlessures() { const pid = moi(), o = { ...st.mesBl };
  if (isCoach()) Object.values(st.blessures).forEach(b => { if (b.par === 'joueur') o[b.id] = b; });
  return Object.values(o).filter(b => b.pid === pid).map(b => ({ ...b, enCours: !b.fin })).sort((a, b) => b.debut.localeCompare(a.debut)); }
let api = null, filtre = 'tous', feq = 'auto', passes = false, horizon = 60, formType = 'entrainement', lastHash = '';
const EQS = { '1': 'data.json', '2': 'data-2.json', '3': 'data-3.json', '4': 'data-4.json' };
// Public d'un événement : une équipe ('1'..'4'), les seniors ('seniors' = équipes 1 et 2) ou tout le club ('club').
// Les événements créés avant l'arrivée des jeunes ('tous' ou rien) visent les seniors.
const AUD = { seniors: ['1', '2'], club: Object.keys(EQS) };
const audOf = a => (EQS[a] || AUD[a] ? a : 'seniors');
const audTeams = a => AUD[audOf(a)] || [a];
const EQNOM = { '1': ['Éq. 1', 'Équipe 1'], '2': ['Éq. 2', 'Équipe 2'], '3': ['-15', '-15 garçons'], '4': ['-13', '-13 garçons'],
  seniors: ['Seniors', 'Seniors (équipes 1 et 2)'], club: ['Club', 'Tout le club'] };
// Présentiel en cours : celui du groupe de l'équipe choisie sur l'accueil
const GROUPES = { seniors: { eqs: ['1', '2'], nom: 'Seniors · équipes 1 et 2', choix: ['seniors', '1', '2'] },
  '3': { eqs: ['3'], nom: '-15 garçons · RT Lezay / Brioux', choix: ['3'] },
  '4': { eqs: ['4'], nom: '-13 garçons · RT Lezay / Brioux', choix: ['4'] } };
const grpKey = () => { const e = typeof EQ !== 'undefined' ? EQ : '1'; return e === '3' || e === '4' ? e : 'seniors'; };
const grp = () => GROUPES[grpKey()];
const inGrp = a => audTeams(a).some(q => grp().eqs.includes(q));   // un événement / un joueur appartient au présentiel en cours
const DATA = {};                      // données FFHandball de chaque équipe
let RC = null, LM = {}, lastGrp = null; // caches : effectif, matchs FFHandball (par groupe)
const eqLab = q => EQNOM[audOf(q)][0];
const eqLong = q => EQNOM[audOf(q)][1];
function withData(q, fn) {
  const prev = D, pe = EQ; D = DATA[q]; EQ = q;
  try { return fn(); } finally { D = prev; EQ = pe; }
}

/* ---------- Petits outils ---------- */
const ls = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
// « Qui es-tu ? » est retenu par présentiel (un joueur peut être senior sur un téléphone, -15 sur un autre)
const moiKey = () => (grpKey() === 'seniors' ? 'hbc-moi' : 'hbc-moi-' + grpKey());
const moi = () => ls.get(moiKey());
const estJoueur = () => { const m = moi(); return !!m && m !== '-'; };
const isReady = () => st.ready.e && st.ready.j && st.ready.r;
const isCoach = () => !!st.user;
const splitOcc = occ => { const k = occ.lastIndexOf('_'); return [occ.slice(0, k), occ.slice(k + 1)]; };
// Tous les bilans de séance : ceux rangés dans les événements + l'ancienne collection « seances »
function seancesAll() {
  const o = { ...st.seances };
  Object.values(st.events).forEach(e => Object.entries(e.bilans || {}).forEach(([d, b]) => { o[`${e.id}_${d}`] = b; }));
  return o;
}
const inPres = () => /^#(presentiel|presence-)/.test(location.hash);
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const fmtLong = d => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fmtH = h => (h ? h.replace(':', 'h') : '');
const finSaison = () => { const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7); return `${m >= 7 ? y + 1 : y}-06-30`; };
const setHead = (t, s, back) => { $('#ttl').textContent = t; $('#subttl').textContent = s; $('#back').hidden = !back; };
const dataOk = () => !!DATA['1'];
function toast(m) {
  let txt = typeof m === 'string' ? m : (m && (m.code || m.message)) || 'Erreur';
  if (/permission/i.test(txt)) txt = st.user
    ? `Firebase a refusé l’enregistrement pour ${st.user.email} : cet e-mail doit être celui écrit dans les règles Firestore (estCoach).`
    : 'Action refusée : il faut être connecté comme coach.';
  else if (/invalid-credential|wrong-password|user-not-found|invalid-email/i.test(txt)) txt = 'E-mail ou mot de passe incorrect.';
  else if (/too-many-requests/i.test(txt)) txt = 'Trop d’essais, réessaie dans quelques minutes.';
  else if (/network|unavailable/i.test(txt)) txt = 'Pas de connexion internet.';
  else if (!api && firebaseConfig) txt = 'Connexion en cours, réessaie dans un instant.';   // copie du téléphone affichée, Firebase pas encore prêt
  const el = document.createElement('div'); el.className = 'ptoast'; el.setAttribute('role', 'status'); el.textContent = txt;
  document.body.appendChild(el); setTimeout(() => el.remove(), 3500);
}

/* ---------- Stockage : Firebase ou démo locale ---------- */
async function initFirebase() {
  st.mode = 'firebase';
  const [A, F, U] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-firestore.js'), import(SDK + 'firebase-auth.js')]);
  const app = A.initializeApp(firebaseConfig), db = F.getFirestore(app), auth = U.getAuth(app);
  const fail = e => { st.err = e.message || String(e); changed(); };
  F.onSnapshot(F.collection(db, 'events'), q => { const o = {}; q.forEach(d => { o[d.id] = { ...d.data(), id: d.id }; }); st.events = o; st.ready.e = true; presSave(); changed(true); }, fail);
  F.onSnapshot(F.collection(db, 'joueurs'), q => { const o = {}; q.forEach(d => { o[d.id] = d.data(); }); st.joueurs = o; st.ready.j = true; presSave(); changed(); }, fail);
  F.onSnapshot(F.collection(db, 'reponses'), q => { const o = {}; q.forEach(d => { o[d.id] = d.data().r || {}; }); st.reps = o; st.ready.r = true; presSave(); changed(); }, fail);
  // Bilans de séance : une erreur ici (règles pas encore mises à jour) ne bloque pas le présentiel
  F.onSnapshot(F.collection(db, 'seances'), q => { const o = {}; q.forEach(d => { o[d.id] = d.data(); }); st.seances = o; presSave(); changed(true); }, e => console.warn('seances :', e.message));
  // Exercices créés par le coach (bibliothèque) : une erreur ici (règles pas encore publiées) ne bloque rien
  F.onSnapshot(F.collection(db, 'exercices'), q => { const o = {}; q.forEach(d => { o[d.id] = { ...d.data(), id: d.id }; }); st.exos = o; presSave(); changed(); }, e => console.warn('exercices :', e.message));
  // Défi de la trêve : séances déclarées par les joueurs (classement en direct sur l'accueil)
  F.onSnapshot(F.collection(db, 'treve'), q => { const o = {}; q.forEach(d => { const x = d.data({ serverTimestamps: 'estimate' });
    o[d.id] = { ...x, id: d.id, cree: x.cree && x.cree.toMillis ? x.cree.toMillis() : Date.now() }; }); st.treve = o; ls.set(TR_CACHE, o); trChanged(); }, e => console.warn('treve :', e.message));
  // Blessures : lisibles par le coach seulement (données de santé) → on ne s'abonne qu'une fois connecté
  let unBl = null;
  U.onAuthStateChanged(auth, u => {
    st.user = u ? { email: u.email } : null;
    if (unBl) { unBl(); unBl = null; }
    st.blessures = {}; st.blErr = null;
    if (u) unBl = F.onSnapshot(F.collection(db, 'blessures'), q => { const o = {}; q.forEach(d => { o[d.id] = { ...d.data(), id: d.id }; }); st.blessures = o; st.blErr = null; blChanged(); },
      e => { st.blErr = e.code || e.message; blChanged(); });
    changed();
  });
  const clean = o => JSON.parse(JSON.stringify(o));
  return {
    saveEvent: async (id, data) => {
      data = clean(data); delete data.id;
      if (id) { await F.setDoc(F.doc(db, 'events', id), data); return id; }
      return (await F.addDoc(F.collection(db, 'events'), data)).id;
    },
    deleteEvent: id => F.deleteDoc(F.doc(db, 'events', id)),
    setResp: (occ, pid, v) => F.setDoc(F.doc(db, 'reponses', occ), { r: { [pid]: v } }, { merge: true }),
    setResps: (occ, map) => F.setDoc(F.doc(db, 'reponses', occ), { r: map }, { merge: true }),
    clearResp: (occ, pid) => F.updateDoc(F.doc(db, 'reponses', occ), new F.FieldPath('r', pid), F.deleteField()),
    saveJoueur: (id, data) => F.setDoc(F.doc(db, 'joueurs', id), clean(data), { merge: true }),
    // Bilan rangé dans l'événement lui-même (champ bilans.<date>) : mêmes droits que la modification d'un entraînement,
    // aucune règle Firestore supplémentaire à publier. L'ancienne collection « seances » reste lue si elle existe.
    saveSeance: (occ, data) => { const [eid, d] = splitOcc(occ); return F.updateDoc(F.doc(db, 'events', eid), new F.FieldPath('bilans', d), clean(data)); },
    deleteSeance: async occ => {
      const [eid, d] = splitOcc(occ);
      await F.updateDoc(F.doc(db, 'events', eid), new F.FieldPath('bilans', d), F.deleteField());
      if (st.seances[occ]) await F.deleteDoc(F.doc(db, 'seances', occ)).catch(() => {});
    },
    saveBlessure: async (id, data) => {
      data = clean(data); delete data.id;
      if (id) { await F.setDoc(F.doc(db, 'blessures', id), data); return id; }
      return (await F.addDoc(F.collection(db, 'blessures'), data)).id;
    },
    deleteBlessure: id => F.deleteDoc(F.doc(db, 'blessures', id)),
    // Blessure déclarée par un joueur : document à identifiant secret (jb_…), lisible seulement par lui (il connaît l'identifiant) et le coach
    saveMaBlessure: (id, data) => F.setDoc(F.doc(db, 'blessures', id), clean(data)),
    watchBl: id => { if (MBL_UN[id]) return; MBL_UN[id] = F.onSnapshot(F.doc(db, 'blessures', id),
      d => { if (d.exists()) st.mesBl[id] = { ...d.data(), id }; else { delete st.mesBl[id]; mblForget(id); } mblChanged(); },
      e => console.warn('ma blessure :', e.message)); },
    // Contenu d'une séance : rangé dans l'événement (champ plans.<date>), comme les bilans
    savePlan: (eid, d, data) => F.updateDoc(F.doc(db, 'events', eid), new F.FieldPath('plans', d), clean(data)),
    deletePlan: (eid, d) => F.updateDoc(F.doc(db, 'events', eid), new F.FieldPath('plans', d), F.deleteField()),
    saveExo: (id, data) => { data = clean(data); delete data.id; delete data.perso; return F.setDoc(F.doc(db, 'exercices', id), data); },
    deleteExo: id => F.deleteDoc(F.doc(db, 'exercices', id)),
    addTreve: data => F.addDoc(F.collection(db, 'treve'), { ...clean(data), cree: F.serverTimestamp() }),
    deleteTreve: id => F.deleteDoc(F.doc(db, 'treve', id)),
    login: (e, p) => U.signInWithEmailAndPassword(auth, e, p),
    logout: () => U.signOut(auth)
  };
}
function initDemo() {
  st.mode = 'demo';
  const db = ls.get('hbc-pres-demo', { events: {}, joueurs: {}, reps: {} }); db.seances = db.seances || {}; db.blessures = db.blessures || {}; db.treve = db.treve || {}; db.exos = db.exos || {};
  const sync = () => { st.events = JSON.parse(JSON.stringify(db.events)); st.joueurs = JSON.parse(JSON.stringify(db.joueurs)); st.reps = JSON.parse(JSON.stringify(db.reps)); st.seances = JSON.parse(JSON.stringify(db.seances)); st.exos = JSON.parse(JSON.stringify(db.exos));
    st.blessures = st.user ? JSON.parse(JSON.stringify(db.blessures)) : {};
    st.mesBl = {}; mblIds().forEach(id => { if (db.blessures[id]) st.mesBl[id] = JSON.parse(JSON.stringify(db.blessures[id])); });
    st.treve = JSON.parse(JSON.stringify(db.treve)); st.ready = { e: true, j: true, r: true }; changed(true); blChanged(); trChanged(); };
  const save = () => { ls.set('hbc-pres-demo', db); sync(); };
  st.user = ls.get('hbc-pres-demo-coach') ? { email: 'coach (démo)' } : null;
  sync();
  return {
    saveEvent: async (id, data) => { id = id || 'e' + Date.now().toString(36); db.events[id] = { ...JSON.parse(JSON.stringify(data)), id }; save(); return id; },
    deleteEvent: async id => { delete db.events[id]; save(); },
    setResp: async (occ, pid, v) => { (db.reps[occ] = db.reps[occ] || {})[pid] = v; save(); },
    setResps: async (occ, map) => { db.reps[occ] = { ...(db.reps[occ] || {}), ...JSON.parse(JSON.stringify(map)) }; save(); },
    clearResp: async (occ, pid) => { if (db.reps[occ]) delete db.reps[occ][pid]; save(); },
    saveJoueur: async (id, data) => { db.joueurs[id] = { ...(db.joueurs[id] || {}), ...data }; save(); },
    saveSeance: async (occ, data) => { db.seances[occ] = JSON.parse(JSON.stringify(data)); save(); },
    deleteSeance: async occ => { delete db.seances[occ]; save(); },
    saveBlessure: async (id, data) => { id = id || 'b' + Date.now().toString(36); db.blessures[id] = { ...JSON.parse(JSON.stringify(data)), id }; save(); return id; },
    deleteBlessure: async id => { delete db.blessures[id]; save(); },
    saveMaBlessure: async (id, data) => { db.blessures[id] = { ...JSON.parse(JSON.stringify(data)), id }; save(); },
    watchBl: () => {},
    savePlan: async (eid, d, data) => { const e = db.events[eid]; if (!e) return; (e.plans = e.plans || {})[d] = JSON.parse(JSON.stringify(data)); save(); },
    deletePlan: async (eid, d) => { const e = db.events[eid]; if (e && e.plans) delete e.plans[d]; save(); },
    saveExo: async (id, data) => { const x = JSON.parse(JSON.stringify(data)); delete x.perso; db.exos[id] = { ...x, id }; save(); },
    deleteExo: async id => { delete db.exos[id]; save(); },
    addTreve: async data => { const id = 't' + Date.now().toString(36); db.treve[id] = { ...JSON.parse(JSON.stringify(data)), id, cree: Date.now() }; save(); return id; },
    deleteTreve: async id => { delete db.treve[id]; save(); },
    login: async () => { ls.set('hbc-pres-demo-coach', 1); st.user = { email: 'coach (démo)' }; sync(); changed(); },
    logout: async () => { ls.set('hbc-pres-demo-coach', 0); st.user = null; sync(); changed(); }
  };
}

/* ---------- Effectif du présentiel en cours : feuilles de match de ses équipes + ajouts du coach ---------- */
// Chaque joueur : { id, nom, num, eqs: ['1'] | ['2'] | ['1','2'] | ['3'] | ['4'], fdm, masque }
// Joueurs du groupe qui ne sont encore sur aucune feuille de match (blessés, nouveaux), ajoutés d'office.
// Un ajout ou un masquage fait par le coach dans Espace coach > Joueurs reste prioritaire.
const AJOUTS = {
  'gagnaire-noa': { nom: 'GAGNAIRE Noa', equipe: '1' }   // blessé en début de saison, pas encore joué
};
function rosterAll() {
  const g = grpKey();
  if (RC && RC.j === st.joueurs && RC.g === g) return RC.v;
  const base = {};
  grp().eqs.forEach(q => {
    if (!DATA[q]) return;
    let list = []; try { list = withData(q, () => squad().list); } catch (e) {}
    list.forEach(p => {
      const id = slug(p.nom), b = base[id] || (base[id] = { id, nom: p.nom, num: p.num, gk: p.gk, fdm: true, eqs: [] });
      if (!b.eqs.includes(q)) b.eqs.push(q);
      if (q === '1' && p.num) b.num = p.num;
    });
  });
  Object.entries({ ...AJOUTS, ...st.joueurs }).forEach(([id, j]) => {
    // Joueur ajouté par le coach : équipe choisie à l'ajout (anciens ajouts sans équipe : équipe 1)
    const add = j.equipe ? audTeams(j.equipe) : (base[id] ? [] : ['1']);
    const mine = add.filter(q => grp().eqs.includes(q));
    if (!base[id] && !mine.length) return;               // joueur d'un autre présentiel
    const b = base[id] || (base[id] = { id, eqs: [] });
    if (j.nom) b.nom = j.nom; if (j.num) b.num = j.num; b.masque = !!j.masque;
    mine.forEach(q => { if (!b.eqs.includes(q)) b.eqs.push(q); });
    if (!b.nom) b.nom = id;
  });
  // Seniors : un seul groupe, joueurs non rangés par équipe (chacun peut répondre pour n'importe quel match)
  // (b.vrai garde l'équipe réelle : étiquette vue par le coach seul, raison d'absence obligatoire en équipe 1)
  Object.values(base).forEach(b => { b.eqs.sort(); b.vrai = [...b.eqs]; if (SEN()) b.eqs = [...grp().eqs]; });
  const v = Object.values(base).sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'));
  RC = { j: st.joueurs, g, v };
  return v;
}
const roster = () => rosterAll().filter(j => !j.masque);
const nomDe = id => { const j = rosterAll().find(x => x.id === id); return j ? playerName(j.nom) : id; };
const moiJ = () => (estJoueur() ? rosterAll().find(x => x.id === moi()) : null);
const SEN = () => grpKey() === 'seniors';
const eqTags = j => (SEN() ? (isCoach() ? (j.vrai || []) : []) : j.eqs).map(q => `<span class="peq">${eqLab(q)}</span>`).join('');
// Joueurs de l'équipe 1 : une absence doit être justifiée par une vraie raison (des mots, pas juste des chiffres ou des symboles)
const raisonOblig = id => { const j = rosterAll().find(x => x.id === id); return SEN() && !!j && (j.vrai || []).includes('1'); };
const raisonOk = c => { const s = String(c || ''); return (s.match(/\p{L}/gu) || []).length >= 3 && /\p{L}{2,}/u.test(s); };
// Joueurs convoqués pour une séance : ceux de l'équipe visée (ou des deux) ; chez les seniors, tout le groupe.
// Match senior avec feuille de match : seuls comptent la feuille et ceux qui ont répondu (pas de liste « sans réponse »).
const inAud = (j, o) => audTeams(o.equipe).some(q => j.eqs.includes(q));
const concerned = o => (SEN() && o.ffhb && sheetOf(o) ? [] : roster().filter(j => inAud(j, o)));
const meConcerned = o => { const j = moiJ(); return !!j && inAud(j, o); };
// Ce que le joueur doit vraiment voir comme « à répondre » : chez les seniors, les matchs de SON équipe (pas ceux de l'autre),
// tous les entraînements et événements du groupe
const meVise = o => { const j = moiJ(); if (!j) return false;
  if (SEN() && o.type === 'match') return audTeams(o.equipe).some(q => (j.vrai && j.vrai.length ? j.vrai : j.eqs).includes(q));
  return inAud(j, o); };

/* ---------- Occurrences : séances des séries, événements uniques, matchs FFHandball ---------- */
function lezayMatches() {
  const g = grpKey();
  if (LM[g]) return LM[g];
  if (!dataOk()) return [];
  const out = [];
  grp().eqs.forEach(q => { if (DATA[q]) withData(q, () => out.push(...teamMatches(q))); });
  return (LM[g] = out);
}
function teamMatches(q) {
  const me = D.equipeFavorite;
  // Championnat + coupe / challenge des Deux-Sèvres
  const cup = (D.coupe && D.coupe.matchs) || [], cupMot = D.coupe ? String(D.coupe.nom).split(' ')[0] : '';
  return [...D.matchs.filter(m => m.dom === me || m.ext === me), ...cup].map(m => {
    const home = m.dom === me, adv = team(home ? m.ext : m.dom);
    let date, heure = '';
    if (m.date) { const x = new Date(m.date); date = x.toLocaleDateString('sv-SE', { timeZone: TZ }); heure = x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }); }
    else if (m.coupe) { if (!m.jour) return null; date = m.jour; }
    else { const J = (D.journees || []).find(j => j.j === m.j); if (!J) return null; date = J.debut; }
    const V = venue(m), T = travel(m);
    const rdv = T ? (T.home ? `RDV ${hhmm(T.arr)} au gymnase` : T.dep ? `Départ ${hhmm(T.dep)} du gymnase de Lezay` : '') : '';
    return { id: 'ffhb-' + m.id, type: 'match', equipe: q, ffhb: m, date, heure, titre: `${m.coupe ? (m.tour ? cupMot + ' · ' + m.tour : D.coupe.nom) : 'J' + m.j} · ${home ? 'vs' : 'à'} ${shortName(adv ? adv.nom : (home ? m.extNom : m.domNom))}`,
      lieu: V.salle ? cap(V.salle) : '', adresse: V.adresse ? cap(V.adresse) : '', rdv, note: '', annule: false, serie: false };
  }).filter(Boolean);
}
function occurrences(from, to) {
  const out = [];
  for (const e of Object.values(st.events)) {
    if (!inGrp(e.equipe)) continue;                      // événement d'un autre présentiel
    const mk = (d, ex = {}) => ({ id: e.recur ? `${e.id}_${d}` : e.id, ev: e, type: TYPES[e.type] ? e.type : 'evenement', equipe: audOf(e.equipe), date: d,
      heure: ex.heure ?? e.heure, titre: e.titre, lieu: ex.lieu ?? e.lieu, adresse: ex.adresse ?? e.adresse, rdv: ex.rdv ?? e.rdv, note: ex.note ?? e.note,
      annule: !!ex.annule, serie: !!e.recur, modifie: ['heure', 'lieu', 'rdv', 'note'].some(k => ex[k] != null) });
    if (e.recur) {
      const r = e.recur, a = r.debut > from ? r.debut : from, b = r.fin < to ? r.fin : to;
      for (let d = a; d <= b; d = addDays(d, 1)) if ((r.jours || []).includes(dow(d))) out.push(mk(d, (e.exceptions || {})[d]));
    } else if (e.date >= from && e.date <= to) out.push(mk(e.date));
  }
  lezayMatches().forEach(m => { if (m.date >= from && m.date <= to) out.push(m); });
  return out.sort((x, y) => (x.date + (x.heure || '99')).localeCompare(y.date + (y.heure || '99')));
}
function occById(id) {
  if (id.startsWith('ffhb-')) return lezayMatches().find(m => m.id === id) || null;
  const k = id.lastIndexOf('_'), eid = k > 0 ? id.slice(0, k) : id, d = k > 0 ? id.slice(k + 1) : null;
  const e = st.events[eid]; if (!e || !inGrp(e.equipe)) return null;
  const day = d || e.date; if (!day) return null;
  return occurrences(day, day).find(o => o.id === id) || null;
}
/* Matchs de championnat déjà joués : la feuille de match fait foi.
   Sur la feuille = présent, joueur de l'équipe absent de la feuille = absent (commentaires des joueurs conservés). */
const FDM = {};
function sheetOf(o) {
  if (!o || !o.ffhb || o.ffhb.sd == null || o.ffhb.coupe) return null;   // coupe : pas de feuille dans l'historique du championnat
  if (o.id in FDM) return FDM[o.id];
  let ids = null;
  try { withData(o.equipe, () => {
    const me = team(D.equipeFavorite), h = ((me && me.historique) || []).find(x => x.j === o.ffhb.j && Object.keys(x.joueurs || {}).length);
    if (h) ids = new Set(Object.keys(h.joueurs).map(slug));
  }); } catch (e) {}
  return (FDM[o.id] = ids);
}
function repsOf(o) {
  const r = st.reps[o.id] || {}, S = sheetOf(o);
  if (!S) return r;
  // Le commentaire du joueur n'est gardé que s'il va dans le même sens que la feuille (ex. « blessé » pour un absent)
  const out = {}, mk = (id, s) => ({ s, c: (r[id] && r[id].s === s && r[id].c) || '', t: 0, fdm: 1 });
  concerned(o).forEach(j => { out[j.id] = mk(j.id, S.has(j.id) ? 'p' : 'a'); });
  if (SEN()) Object.keys(r).forEach(id => { out[id] = mk(id, S.has(id) ? 'p' : 'a'); });   // a répondu mais pas sur la feuille : absent
  S.forEach(id => { out[id] = mk(id, 'p'); });
  return out;
}
function counts(o) {
  const r = repsOf(o), c = { p: 0, a: 0, i: 0, n: 0 }, ids = new Set(concerned(o).map(j => j.id));
  ids.forEach(id => { const v = r[id]; if (v && c[v.s] != null) c[v.s]++; else c.n++; });
  // renfort : un joueur de l'autre équipe qui répond compte aussi
  Object.entries(r).forEach(([id, v]) => { if (!ids.has(id) && c[v.s] != null && rosterAll().some(j => j.id === id && !j.masque)) c[v.s]++; });
  return c;
}

/* ---------- Morceaux d'interface ---------- */
function respBtns(occ, cur, size, pid) {
  return `<span class="prb ${size}">${['p', 'i', 'a'].map(s => `<button type="button" class="s-${s} ${cur === s ? 'on' : ''}" data-resp="${s}" data-occ="${esc(occ)}"${pid ? ` data-pid="${esc(pid)}"` : ''} aria-pressed="${cur === s}" title="${ST[s].lab}">${ST[s].ico}${size === 'xs' ? '' : ' ' + ST[s].lab}</button>`).join('')}</span>`;
}
function card(o, past) {
  const c = counts(o), r = estJoueur() ? repsOf(o)[moi()] : null, d = new Date(o.date + 'T12:00:00Z');
  return `<div class="pv t-${o.type} ${o.annule ? 'off' : ''}">
    <a class="pvh" href="#presence-${esc(o.id)}">
      <span class="pvd"><i>${JOURS[d.getUTCDay()]}</i><b>${d.getUTCDate()}</b><small>${d.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' })}</small></span>
      <span class="pvi"><span class="pvt"><span class="pvb">${TYPES[o.type].lab}</span>${grp().eqs.length > 1 ? `<span class="peq">${eqLab(o.equipe)}</span>` : ''}${o.heure ? fmtH(o.heure) : 'horaire à venir'}${o.serie ? ' · 🔁' : ''}${o.modifie ? ' · modifié' : ''}</span>
        <b class="pvn">${esc(o.titre || TYPES[o.type].lab)}</b>${o.lieu ? `<span class="note">${esc(o.lieu)}</span>` : ''}</span>
      <span class="pvc">${o.annule ? '<span class="pvx">Annulé</span>' : `<b>${c.p}</b><small>présent${c.p > 1 ? 's' : ''}</small>`}</span></a>
    ${o.annule ? '' : `<div class="pvf"><span class="pvk">✅ ${c.p} · ❔ ${c.i} · ❌ ${c.a} · <span class="note">${c.n} sans réponse</span></span>
      ${estJoueur() && !past && (meConcerned(o) || r) ? respBtns(o.id, r && r.s, 'sm') : r ? `<span class="pmy s-${r.s}">${ST[r.s].ico} ${ST[r.s].lab}</span>` : ''}</div>`}
  </div>`;
}

/* ---------- Bilan de séance (coach) : présents réels + intensité ---------- */
function bilanSection(o, people) {
  if (o.type !== 'entrainement' || o.annule || o.date > today()) return '';
  const B = seancesAll()[o.id], R = st.reps[o.id] || {}, coach = isCoach();
  const presOf = id => (B ? !!(B.pres || {})[id] : !!(R[id] && R[id].s === 'p'));
  if (!coach) {
    if (!B) return '';
    const P = people.filter(j => presOf(j.id));
    return `<section><h2>Bilan de la séance</h2><div class="card"><p class="read" style="margin:0">${INT[B.int].ico} Intensité <b>${INT[B.int].lab.toLowerCase()}</b> · <b>${P.length}</b> présent${P.length > 1 ? 's' : ''}</p>
      <p class="note" style="margin:6px 0 0">${P.map(j => esc(playerName(j.nom))).join(', ') || 'Personne'}</p></div></section>`;
  }
  const P = planOf(o), cur = B ? B.int : P && P.int ? P.int : 2;   // sans bilan : l'intensité prévue dans le contenu de la séance
  // Assiduité : présences sur les 12 derniers bilans de ce groupe (hors cette séance) → les habitués en haut de la liste
  const aud = audOf(o.equipe), past = Object.entries(seancesAll())
    .filter(([id, s]) => id !== o.id && s && s.date && audOf(s.equipe) === aud && s.date <= today())
    .sort((a, b) => b[1].date.localeCompare(a[1].date)).slice(0, 12).map(([, s]) => s.pres || {});
  const nb = id => past.reduce((n, p) => n + (p[id] ? 1 : 0), 0);
  people = people.slice().sort((a, b) => nb(b.id) - nb(a.id) || playerName(a.nom).localeCompare(playerName(b.nom), 'fr'));
  const badge = id => past.length ? `<b class="pbln" title="Présent à ${nb(id)} des ${past.length} dernières séances avec bilan">${nb(id)}/${past.length}</b>` : '';
  return `<section><h2>Bilan de la séance <span class="note">(coach)</span></h2><div class="card" id="pbilan" data-occ="${esc(o.id)}">
    <p class="note" style="margin:0 0 10px">Qui était vraiment là, et à quelle intensité ? Le bilan alimente la fatigue des joueurs (onglet Préparation) en temps réel.${B ? '' : ' Présents pré-cochés d’après les réponses.'}</p>
    <div class="pint">${[1, 2, 3].map(k => `<button type="button" class="${k === cur ? 'on' : ''}" data-int="${k}" aria-pressed="${k === cur}">${INT[k].ico} ${INT[k].lab}</button>`).join('')}</div>
    <div class="pbg">${people.map(j => `<button type="button" class="pblr ${presOf(j.id) ? 'on' : ''}" data-bp="${esc(j.id)}" aria-pressed="${presOf(j.id)}"><span class="pblc">${presOf(j.id) ? '✅' : '⬜'}</span><span>${j.num ? `<i>${esc(j.num)}</i>` : ''}${esc(playerName(j.nom))}</span>${badge(j.id)}</button>`).join('')}</div>
    ${past.length ? `<p class="note" style="margin:6px 0 0">Classés par assiduité : en haut, les joueurs les plus souvent présents sur les ${past.length} dernières séances avec bilan.</p>` : ''}
    <div class="actions"><button type="button" class="btn court" data-act="bilan">${B ? 'Mettre à jour le bilan' : 'Enregistrer le bilan'}</button>${B ? '<button type="button" class="btn ghost pdanger" data-act="bilan-del">Effacer le bilan</button>' : ''}</div>
    ${B ? `<p class="note" style="margin:8px 0 0">✅ Bilan enregistré : ${INT[B.int].lab.toLowerCase()}, ${Object.keys(B.pres || {}).length} présents.</p>` : ''}
  </div></section>`;
}

/* ---------- Vues ---------- */
function viewSetup() {
  setHead('Présentiel', 'Pas encore activé', false);
  $('#app').innerHTML = `<section><div class="card">
    <h3 class="pdt">Le présentiel n'est pas encore activé</h3>
    <p class="read">Pour que les joueurs répondent aux convocations et voient les réponses des autres en direct, le coach doit relier l'appli à une base Firebase gratuite (voir le guide GUIDE-PRESENTIEL.md).</p>
    <p class="note">En attendant, tu peux essayer l'onglet en mode démo : tout reste sur ce téléphone, personne d'autre ne voit tes essais.</p>
    <button class="btn court wide" type="button" data-act="demo">Essayer en mode démo</button></div></section>`;
}
function viewList() {
  const t = today(), coach = isCoach();
  setHead('Présentiel', grp().nom + (passes ? ' · passés' : ''), false);
  if (lastGrp !== grpKey()) { lastGrp = grpKey(); feq = 'auto'; }
  const multi = grp().eqs.length > 1;                    // filtres d'équipe seulement chez les seniors
  // Filtre d'équipe : par défaut, un joueur voit ce qui le concerne ; sinon tout le présentiel
  const fe = !multi || feq === 'auto' || feq === 'moi' ? 'tout' : feq;   // filtre sur l'équipe du match, pas sur le joueur
  const okEq = o => fe === 'tout' || (fe === 'moi' ? meConcerned(o) : audTeams(o.equipe).includes(fe));
  const occ = (passes ? occurrences(addDays(t, -365), addDays(t, -1)).reverse() : occurrences(t, addDays(t, horizon))).filter(o => (filtre === 'tous' || o.type === filtre) && okEq(o));
  const months = []; occ.forEach(o => { const k = o.date.slice(0, 7); let g = months.find(x => x.k === k); if (!g) months.push(g = { k, l: [] }); g.l.push(o); });
  const chip = (k, l) => `<button type="button" class="pchip ${filtre === k ? 'on' : ''}" data-filtre="${k}">${l}</button>`;
  const echip = (k, l) => `<button type="button" class="pchip eq ${fe === k ? 'on' : ''}" data-feq="${k}">${l}</button>`;
  $('#app').innerHTML = `
  <section class="pbar">
    <a class="pme" href="${moiJ() ? '#presence-espace' : '#presence-moi'}"><span class="pmei">👤</span><span>${estJoueur() ? `Je suis <b>${esc(nomDe(moi()))}</b> ${moiJ() ? eqTags(moiJ()) : ''}` : moi() === '-' ? 'Je consulte sans répondre' : '<b>Qui es-tu ?</b> Choisis ton nom pour répondre'}</span><span class="pmeg">${moiJ() ? 'Mon espace ›' : 'Changer ›'}</span></a>
    ${multi ? `<div class="pchips">${echip('tout', 'Toutes équipes')}${grp().eqs.map(q => echip(q, EQNOM[q][1])).join('')}</div>` : ''}
    <div class="pchips">${chip('tous', 'Tout')}${chip('entrainement', 'Entraînements')}${chip('match', 'Matchs')}${chip('evenement', 'Événements')}</div>
    <div class="pseg"><button type="button" class="${passes ? '' : 'on'}" data-passes="0">À venir</button><button type="button" class="${passes ? 'on' : ''}" data-passes="1">Passés</button></div>
  </section>
  ${coach ? `<section class="pcoach"><a class="btn court" href="#presence-nouveau">＋ Nouvel événement</a><a class="btn ghost" href="#presence-joueurs">Joueurs</a><a class="btn ghost" href="#presence-blessures">🩹 Blessures${blGrp().filter(b => b.enCours).length ? ` (${blGrp().filter(b => b.enCours).length})` : ''}</a><a class="btn ghost" href="#presence-exercices">📋 Exercices</a></section>` : ''}
  ${months.length ? months.map(g => `<section><h3 class="pmonth">${new Date(g.k + '-15T12:00:00Z').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h3>
    <div class="plist">${g.l.map(o => card(o, passes)).join('')}</div></section>`).join('')
    : `<div class="card"><p class="empty">${passes ? 'Aucun événement passé.' : `Rien de prévu dans les ${horizon} prochains jours.`}${coach && !passes ? ' Crée un entraînement récurrent avec « Nouvel événement ».' : ''}</p></div>`}
  ${passes ? '' : `<button type="button" class="btn ghost wide" data-act="plus">Afficher plus loin</button><div style="margin-top:12px">${allAgendaCard()}</div>`}
  <p class="pfoot"><a href="#presence-stats">📊 Statistiques de présence</a><span>·</span><a href="#presence-exercices">📋 Exercices</a><span>·</span><a href="#presence-coach">${coach ? 'Espace coach ✓' : 'Espace coach'}</a></p>
  ${st.mode === 'demo' ? '<p class="note" style="text-align:center">Mode démo : les données restent sur cet appareil.</p>' : ''}`;
}
// « Ajouter à mon agenda » : séance, match ou événement (1 h 30, événement 2 h ; sans horaire = journée entière)
function occEvent(o) {
  const lien = 'Ma réponse : ' + location.origin + location.pathname + '#presence-' + o.id;
  // Match de championnat : même évènement que le bouton de l'accueil (début au rendez-vous, même identifiant, pas de doublon)
  // (sauf si le coach a changé l'horaire dans le présentiel)
  if (o.ffhb && window.matchEvent) {
    const q = audOf(o.equipe), mid = String(o.id).replace(/^ffhb-/, '');
    const e = DATA[q] && withData(q, () => { const m = D.matchs.find(x => String(x.id) === mid);
      return m && m.date && hhmm(new Date(m.date)).replace('h', ':') === o.heure ? matchEvent(m) : null; });
    if (e) return { ...e, desc: e.desc + (o.note ? '\n' + o.note : '') + '\n' + lien };
  }
  const debut = o.heure ? parisDate(o.date, o.heure) : null, min = o.type === 'evenement' ? 120 : 90;
  const ico = { match: '🤾', entrainement: '🏋️', evenement: '📌' }[o.type] || '📌';
  const desc = [`${TYPES[o.type].lab} · ${eqLong(o.equipe)}`, o.rdv ? 'Rendez-vous : ' + o.rdv : '', o.note || '', lien].filter(Boolean).join('\n');
  return { uid: `hbc-${o.id}@hbc-lezay`, titre: `${ico} ${o.titre || TYPES[o.type].lab}${grp().eqs.length > 1 ? ` (${eqLab(o.equipe)})` : ''}`,
    debut, fin: debut ? new Date(debut.getTime() + min * 6e4) : null, jour: o.date, lieu: [o.lieu, o.adresse].filter(Boolean).join(', '), desc };
}
// « Tout ajouter à mon agenda » : tous les matchs et séances à venir jusqu'à la fin de la saison, en un seul fichier.
// Joueur identifié : ce qui le concerne (seniors : matchs de son équipe réelle + ceux où il a dit venir) ; sinon tout le groupe.
function allAgendaList() {
  const t = today(), y = +t.slice(0, 4), fin = (+t.slice(5, 7) >= 7 ? y + 1 : y) + '-06-30';
  const j = moiJ(), pid = moi();
  return occurrences(t, fin).filter(o => {
    if (o.annule) return false;
    if (!j) return true;
    const r = repsOf(o)[pid];
    if (r && r.s === 'a') return false;                    // il a déjà dit qu'il ne vient pas
    if (r) return true;
    if (SEN() && o.type === 'match') return audTeams(o.equipe).some(q => (j.vrai || j.eqs).includes(q));
    return inAud(j, o);
  });
}
function allAgendaCard() {
  if (!window.agendaBtn) return '';
  const L = allAgendaList(); if (!L.length) return '';
  const nm = L.filter(o => o.type === 'match').length, ns = L.length - nm;
  const det = [nm ? `${nm} match${nm > 1 ? 's' : ''}` : '', ns ? `${ns} entraînement${ns > 1 ? 's' : ''} et événement${ns > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
  return `<div class="card agd-all">${agendaBtn('allp' + grpKey() + (moi() || ''), L.map(occEvent), 'hbc-saison', 'Tout ajouter à mon agenda')}
    <p class="note" style="margin:6px 0 0">${det} d'ici la fin de la saison${moiJ() ? ', ceux qui te concernent' : ''}. Si le programme change, touche à nouveau le bouton : les évènements déjà ajoutés sont mis à jour.</p></div>`;
}
// Équipe 1 : séance où le joueur a touché ❌ sans raison (coché en attente jusqu'à « Valider »)
let absAttente = null;
// Page à retrouver après le choix du nom (« Qui es-tu ? » ouvert depuis Mon espace, le défi trêve, l'accueil…)
let retourMoi = null;
addEventListener('hashchange', e => { if (location.hash !== '#presence-moi') return;
  const o = (String(e.oldURL).match(/#.*$/) || [''])[0]; if (o && o !== '#presence-moi') retourMoi = o; });
addEventListener('hashchange', () => { if (absAttente && location.hash !== '#presence-' + absAttente) absAttente = null; });
function viewDetail(id) {
  const o = occById(id);
  if (!o) { setHead('Présentiel', '', true); $('#app').innerHTML = '<div class="card"><p class="empty">Cet événement n’existe plus (supprimé ou modifié).</p><a class="btn ghost" href="#presentiel">Retour au présentiel</a></div>'; return; }
  const R = repsOf(o), fdm = !!sheetOf(o), mine = estJoueur() ? R[moi()] : null, past = o.date < today(), coach = isCoach() && !fdm;
  setHead(TYPES[o.type].lab, fmtLong(o.date), true);
  // Convoqués (équipe visée) + renforts d'une autre équipe qui ont répondu
  const groups = { p: [], i: [], a: [], n: [] }, conc = concerned(o), cids = new Set(conc.map(j => j.id));
  const people = [...conc, ...roster().filter(j => !cids.has(j.id) && R[j.id])];
  people.forEach(j => { const v = R[j.id]; (v && groups[v.s] ? groups[v.s] : groups.n).push({ j, v, renfort: !SEN() && !cids.has(j.id) }); });
  const q = o.adresse || o.lieu, maps = q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
  const row = (lb, vl) => vl ? `<div class="row"><span class="lb">${lb}</span><span class="vl">${vl}</span></div>` : '';
  const grp = (k, lab) => `<div class="pg s-${k}"><div class="pgh">${lab} <b>${groups[k].length}</b></div>${groups[k].length ? groups[k].map(({ j, v, renfort }) => `<div class="prow2">
      <span class="prn">${j.num ? `<i>${esc(j.num)}</i>` : ''}<span>${esc(playerName(j.nom))}${j.id === moi() ? ' <b class="pyou">moi</b>' : ''}${SEN() || audTeams(o.equipe).length > 1 || renfort ? ' ' + eqTags(j) : ''}${renfort ? ' <span class="note">renfort</span>' : ''}${v && v.c ? `<span class="note"> — ${esc(v.c)}</span>` : ''}</span></span>
      ${coach && !o.annule ? respBtns(o.id, v && v.s, 'xs', j.id) : ''}</div>`).join('') : '<p class="note" style="margin:4px 0 0">Personne</p>'}</div>`;
  const e = o.ev, d = o.serie ? o.date : null;
  const actions = coach && e ? `<section><h2>Coach</h2><div class="card pacts">
      ${o.serie ? `<button type="button" class="btn ghost" data-act="annuler" data-eid="${esc(e.id)}" data-date="${d}">${o.annule ? 'Rétablir cette séance' : 'Annuler cette séance'}</button>
        <a class="btn ghost" href="#presence-exc-${esc(o.id)}">Modifier cette séance</a>
        <a class="btn ghost" href="#presence-edit-${esc(e.id)}">Modifier toute la série</a>
        <button type="button" class="btn ghost pdanger" data-act="supprimer" data-eid="${esc(e.id)}">Supprimer toute la série</button>`
      : `<a class="btn ghost" href="#presence-edit-${esc(e.id)}">Modifier</a><button type="button" class="btn ghost pdanger" data-act="supprimer" data-eid="${esc(e.id)}">Supprimer</button>`}
      <p class="note" style="margin:6px 0 0;flex-basis:100%">Touchez ✅ ❔ ❌ à côté d'un nom pour répondre à la place d'un joueur.</p></div></section>` : '';
  $('#app').innerHTML = `
  <section class="card pdet t-${o.type}">
    <span class="pvb">${TYPES[o.type].lab}</span> <span class="peq">${eqLong(o.equipe)}</span>${o.serie ? '<span class="note"> · 🔁 chaque semaine</span>' : ''}${o.modifie ? '<span class="note"> · séance modifiée</span>' : ''}
    <h3 class="pdt">${esc(o.titre || TYPES[o.type].lab)}</h3>
    ${o.annule ? '<p class="pvx big">Séance annulée</p>' : ''}
    <div class="infos">
      ${row('Quand', `${esc(fmtLong(o.date))}${o.heure ? ' · ' + fmtH(o.heure) : ' · horaire à venir'}`)}
      ${row('Rendez-vous', o.rdv ? esc(o.rdv) : '')}
      ${row('Lieu', o.lieu || o.adresse ? `${esc(o.lieu || '')}${o.adresse ? `<br><span class="note">${esc(o.adresse)}</span>` : ''}` : '')}
      ${row('Note', o.note ? esc(o.note) : '')}
    </div>
    <div class="actions">${maps ? `<a class="btn" href="${maps}" target="_blank" rel="noopener">Itinéraire</a>` : ''}${o.ffhb && o.ffhb.url ? `<a class="btn ghost" href="${esc(o.ffhb.url)}" target="_blank" rel="noopener">Détail FFHandball</a>` : ''}</div>
    ${!o.annule && !past && window.agendaBtn ? `<div class="actions">${agendaBtn('o' + o.id, [occEvent(o)], 'hbc-' + o.date)}</div>` : ''}
  </section>
  ${fdm ? `<section><div class="card"><p class="read" style="margin:0">📋 Présences remplies automatiquement d’après la <b>feuille de match</b> : sur la feuille = présent, sinon absent.</p>${o.ffhb.pdf ? `<a class="btn ghost" style="margin-top:8px" href="${esc(o.ffhb.pdf)}" target="_blank" rel="noopener">Voir la feuille de match</a>` : ''}</div></section>`
  : o.annule ? '' : `<section><h2>Ma réponse</h2><div class="card">${estJoueur()
    ? `<p class="note" style="margin:0 0 10px">Je réponds pour <b>${esc(nomDe(moi()))}</b>${past ? ' (événement passé)' : ''}${meConcerned(o) ? '' : ` · cet événement est pour : ${eqLong(o.equipe).toLowerCase()}. Tu peux quand même répondre si tu viens en renfort`}</p>${respBtns(o.id, absAttente === o.id ? 'a' : mine && mine.s, 'lg')}
       ${absAttente === o.id ? '<p class="pattente">❌ Absent : écris la raison de ton absence puis touche <b>Valider</b> pour l’enregistrer.</p>' : raisonOblig(moi()) ? '<p class="note" style="margin:10px 0 0">❌ Absent : indique la raison ci-dessous (obligatoire).</p>' : ''}
       <div class="pcomr"><input id="pcom" maxlength="120" placeholder="${raisonOblig(moi()) ? 'Raison de l’absence, blessé, en retard…' : 'Commentaire : blessé, en retard…'}" value="${esc((mine && mine.c) || '')}"><button type="button" class="btn ${absAttente === o.id ? 'court' : 'ghost'}" data-act="com" data-occ="${esc(o.id)}">${absAttente === o.id ? 'Valider' : 'OK'}</button></div>`
    : `<a class="btn court" href="#presence-moi">Choisir mon nom pour répondre</a>`}</div></section>`}
  ${planSection(o)}
  ${bilanSection(o, people)}
  <section><h2>Réponses</h2><div class="card plists">${grp('p', '✅ Présents')}${grp('i', '❔ Incertains')}${grp('a', '❌ Absents')}${grp('n', '⏳ Sans réponse')}</div></section>
  ${actions}`;
}
function viewMoi() {
  setHead('Qui es-tu ?', grp().nom, true);
  const R = roster();
  $('#app').innerHTML = `<section>
    <input id="psearch" class="pinput" placeholder="Rechercher un nom…" autocomplete="off">
    <div class="card plist2">${R.length ? R.map(j => `<button type="button" class="pmrow ${j.id === moi() ? 'on' : ''}" data-moi="${esc(j.id)}" data-q="${esc(String(j.nom).toLowerCase())}"><span class="sqn">${esc(j.num ?? '–')}</span><span>${esc(playerName(j.nom))} ${eqTags(j)}</span>${j.id === moi() ? '<b class="pyou">moi</b>' : ''}</button>`).join('') : '<p class="empty">Aucun joueur pour l’instant.</p>'}</div>
    <button type="button" class="btn ghost wide" data-moi="-">Je ne suis pas joueur (je consulte seulement)</button>
    <p class="note" style="margin-top:10px">Tu n'es pas dans la liste ? Demande au coach de t'ajouter (Espace coach > Joueurs). Ton choix est retenu sur ce téléphone.</p></section>`;
}
function viewCoach() {
  setHead('Espace coach', st.user ? 'Connecté' : 'Connexion', true);
  if (st.user) {
    $('#app').innerHTML = `<section><div class="card"><p class="read" style="margin:0">Connecté avec <b>${esc(st.user.email)}</b>.</p>
      <p class="note">Tu peux créer, modifier et supprimer des événements, gérer la liste des joueurs et répondre à la place d'un joueur.</p>
      <div class="actions"><a class="btn court" href="#presence-nouveau">＋ Nouvel événement</a><a class="btn ghost" href="#presence-joueurs">Joueurs</a><a class="btn ghost" href="#presence-blessures">🩹 Blessures</a><a class="btn ghost" href="#presence-exercices">📋 Exercices</a><button type="button" class="btn ghost" data-act="logout">Se déconnecter</button></div></div></section>`;
    return;
  }
  $('#app').innerHTML = `<section><form class="card pform" id="plogin">
    <label>E-mail<input class="pinput" type="email" name="email" autocomplete="username" required></label>
    <label>Mot de passe<input class="pinput" type="password" name="pass" autocomplete="current-password" required></label>
    <button class="btn court wide" type="submit">Se connecter</button>
    <p class="note" style="margin:0">${st.mode === 'demo' ? 'Mode démo : n’importe quel e-mail et mot de passe fonctionnent.' : 'Le compte coach se crée dans la console Firebase (voir le guide).'}</p></form></section>`;
}
function viewJoueurs() {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  setHead('Joueurs', 'Liste utilisée pour le présentiel', true);
  const R = rosterAll();
  $('#app').innerHTML = `<section><form class="card pform" id="pjform">
      <div class="p2"><label style="flex:2">Nom<input class="pinput" name="nom" placeholder="NOM Prénom" required></label><label style="flex:1">N°<input class="pinput" name="num" inputmode="numeric" maxlength="3"></label></div>
      <input type="hidden" name="equipe" value="${grpKey()}">
      <button class="btn court wide" type="submit">Ajouter le joueur</button></form></section>
    <section><h2>Effectif (${R.filter(j => !j.masque).length})</h2><div class="card plist2">${R.map(j => `<div class="pmrow ${j.masque ? 'masked' : ''}"><span class="sqn">${esc(j.num ?? '–')}</span>
      <span>${esc(playerName(j.nom))} ${eqTags(j)}<span class="note"> · ${j.fdm ? 'feuilles de match' : 'ajouté'}${j.masque ? ' · masqué' : ''}</span></span>
      <button type="button" class="btn ghost psm" data-mask="${esc(j.id)}" data-v="${j.masque ? 0 : 1}">${j.masque ? 'Afficher' : 'Masquer'}</button></div>`).join('')}</div>
    <p class="note" style="margin-top:8px">${SEN() ? 'Les joueurs vus sur les feuilles de match de l’équipe 1 ou 2 apparaissent automatiquement, sans distinction d’équipe : chacun peut répondre pour tous les matchs. Masque' : 'Les joueurs vus sur les feuilles de match apparaissent automatiquement. Masque'} ceux qui ne sont plus dans le groupe.</p></section>`;
}
function viewForm(eid) {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  const e = eid ? st.events[eid] : null;
  if (eid && !e) { setHead('Présentiel', '', true); $('#app').innerHTML = '<div class="card"><p class="empty">Événement introuvable.</p></div>'; return; }
  const type = e ? (e.type || 'evenement') : formType, rec = e ? !!e.recur : type === 'entrainement';
  const defTitre = { entrainement: 'Entraînement', match: '', evenement: '' }[type];
  setHead(e ? 'Modifier' : 'Nouvel événement', e ? (e.recur ? 'Toute la série' : TYPES[type].lab) : '', true);
  const v = k => esc((e && e[k]) || '');
  $('#app').innerHTML = `<section><form class="card pform" id="pform" data-eid="${esc(eid || '')}" data-type="${type}">
    ${e ? '' : `<div class="pseg wide">${Object.keys(TYPES).map(k => `<button type="button" class="${k === type ? 'on' : ''}" data-ftype="${k}">${TYPES[k].lab}</button>`).join('')}</div>`}
    ${grp().choix.length > 1
      ? `<label>Pour<select class="pinput" name="equipe">${grp().choix.map(q => `<option value="${q}" ${(e ? audOf(e.equipe) : (type === 'match' ? '1' : 'seniors')) === q ? 'selected' : ''}>${eqLong(q)}</option>`).join('')}</select></label>`
      : `<input type="hidden" name="equipe" value="${grp().choix[0]}"><p class="note" style="margin:0">Pour : <b>${esc(eqLong(grp().choix[0]))}</b></p>`}
    <label>${type === 'match' ? 'Match' : 'Titre'}<input class="pinput" name="titre" value="${e ? v('titre') : defTitre}" placeholder="${type === 'match' ? 'ex. Amical vs Niort' : type === 'evenement' ? 'ex. Soirée du club' : 'Entraînement'}" required></label>
    <label class="pchk"><input type="checkbox" name="recur" ${rec ? 'checked' : ''}> Se répète chaque semaine</label>
    <div class="pf-one" ${rec ? 'hidden' : ''}><label>Date<input class="pinput" type="date" name="date" value="${(e && e.date) || today()}"></label></div>
    <div class="pf-rec" ${rec ? '' : 'hidden'}>
      <div class="pjours">${ORDRE_JOURS.map(j => `<label><input type="checkbox" name="jours" value="${j}" ${((e && e.recur && e.recur.jours) || []).includes(j) ? 'checked' : ''}><span>${JOURS[j]}</span></label>`).join('')}</div>
      <div class="p2"><label>Du<input class="pinput" type="date" name="debut" value="${(e && e.recur && e.recur.debut) || today()}"></label><label>Au<input class="pinput" type="date" name="fin" value="${(e && e.recur && e.recur.fin) || finSaison()}"></label></div>
    </div>
    <div class="p2"><label>Heure<input class="pinput" type="time" name="heure" value="${(e && e.heure) || (type === 'entrainement' ? '20:30' : '')}"></label><label>Rendez-vous<input class="pinput" name="rdv" value="${v('rdv')}" placeholder="ex. 20h15 au gymnase"></label></div>
    <label>Lieu<input class="pinput" name="lieu" value="${e ? v('lieu') : 'Gymnase de Lezay'}"></label>
    <label>Adresse <span class="note">(facultatif)</span><input class="pinput" name="adresse" value="${v('adresse')}"></label>
    <label>Note <span class="note">(facultatif)</span><textarea class="pinput" name="note" rows="2">${v('note')}</textarea></label>
    <button class="btn court wide" type="submit">${e ? 'Enregistrer' : 'Créer'}</button>
    <a class="btn ghost wide" href="${e ? '#presentiel' : '#presentiel'}">Annuler</a></form></section>`;
}
function viewExc(occId) {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  const o = occById(occId); if (!o || !o.serie) { location.hash = 'presentiel'; return; }
  setHead('Modifier la séance', fmtLong(o.date), true);
  $('#app').innerHTML = `<section><form class="card pform" id="pform" data-exc="${esc(occId)}">
    <p class="note" style="margin:0">Seule la séance du <b>${esc(fmtLong(o.date))}</b> est modifiée. Le reste de la série ne change pas.</p>
    <div class="p2"><label>Heure<input class="pinput" type="time" name="heure" value="${esc(o.heure || '')}"></label><label>Rendez-vous<input class="pinput" name="rdv" value="${esc(o.rdv || '')}"></label></div>
    <label>Lieu<input class="pinput" name="lieu" value="${esc(o.lieu || '')}"></label>
    <label>Note<textarea class="pinput" name="note" rows="2">${esc(o.note || '')}</textarea></label>
    <button class="btn court wide" type="submit">Enregistrer</button>
    ${o.modifie ? `<button type="button" class="btn ghost wide" data-act="reset-exc" data-occ="${esc(occId)}">Revenir aux réglages de la série</button>` : ''}
    <a class="btn ghost wide" href="#presence-${esc(occId)}">Annuler</a></form></section>`;
}
/* ---------- Mon espace joueur : prochains rendez-vous, présences, forme, stats et défi trêve sur une seule page ---------- */
// Stats et forme du joueur dans chaque équipe du présentiel où il apparaît sur les feuilles de match (fonctions de index.html)
function espaceStats() {
  const out = [];
  grp().eqs.forEach(q => { if (!DATA[q]) return;
    try { withData(q, () => {
      const S = squad(), p = S.list.find(x => slug(x.nom) === moi()); if (!p) return;
      const me = team(D.equipeFavorite), T = me && me.prochain ? nextT(me.prochain) : new Date();
      const field = S.list.filter(x => x.buts > 0).sort((a, b) => b.buts - a.buts);
      out.push({ q, p, F: fatigueOf(p.nom, T), rk: p.buts > 0 ? field.findIndex(x => x.nom === p.nom) + 1 : 0, nb: field.length, joues: S.hs.length, prochain: me && me.prochain });
    }); } catch (e) { console.warn('mon espace :', e); }
  });
  return out.sort((a, b) => b.p.mj - a.p.mj);
}
// Mon espace › Ma blessure : déclaration, retour prévu et évolution, suivis en direct par le coach
function espBlessure() {
  const MB = mesBlessures(), cur = MB.filter(b => b.enCours), old = MB.filter(b => !b.enCours).slice(0, 3), t = today();
  const prog = b => { if (!b.retour) return ''; const tot = Math.max(1, dJ(b.debut, b.retour)), done = Math.min(tot, Math.max(0, dJ(b.debut, t)));
    return `<span class="blbar"><i style="width:${Math.round(done / tot * 100)}%"></i></span>`; };
  const card = b => { const sv = (b.suivi || []).map((s, i) => ({ ...s, i })).sort((x, y) => y.d.localeCompare(x.d) || y.i - x.i);
    return `<div class="blc ${b.retour && b.retour < t ? 'late' : ''}">
      <div class="blh"><b>${esc(b.nature)}</b><span class="note">depuis le ${fmtC(b.debut)} (${jours(Math.max(0, dJ(b.debut, t)))})</span></div>
      <span>${blRetour(b)}</span>${prog(b)}
      ${b.notes ? `<span class="note">${esc(b.notes)}</span>` : ''}
      <div class="pgh" style="margin-top:6px">Évolution</div>
      ${sv.length ? `<div class="blsv">${sv.map(s => `<div class="prow2"><span><b>${fmtC(s.d)}</b> · ${esc(s.txt)}</span><button type="button" class="btn ghost psm pdanger" data-act="mbl-suivi-del" data-id="${esc(b.id)}" data-i="${s.i}" aria-label="Supprimer ce point">✕</button></div>`).join('')}</div>` : '<p class="note" style="margin:0">Aucun point pour l’instant : dis comment ça évolue (douleur, kiné, reprise…).</p>'}
      <form class="mbl-add" data-mbl="${esc(b.id)}"><input class="pinput" name="stxt" placeholder="Comment ça va aujourd’hui ?" maxlength="160" required><button class="btn court psm" type="submit">Ajouter</button></form>
      <div class="pacts"><a class="btn ghost psm" href="#presence-ma-blessure-${esc(b.id)}">Modifier</a><button type="button" class="btn court psm" data-act="mbl-fin" data-id="${esc(b.id)}">✅ Je suis rétabli</button></div></div>`; };
  return `<section><h2>🩹 Ma blessure</h2>
    ${cur.length ? `<div class="blist">${cur.map(card).join('')}</div>`
      : `<div class="card"><p class="note" style="margin:0 0 10px">Tu t’es blessé ? Déclare-le ici : le coach est prévenu tout de suite et tu pourras indiquer ton évolution jusqu’à ton retour.</p>
        <a class="btn ghost wide" href="#presence-ma-blessure">🩹 Déclarer une blessure</a></div>`}
    ${old.length ? `<div class="card plist2" style="margin-top:10px">${old.map(b => `<a class="pmrow" href="#presence-ma-blessure-${esc(b.id)}"><span><b>${esc(b.nature)}</b><br><span class="note">${fmtC(b.debut)} → ${fmtC(b.fin)} · ${jours(dJ(b.debut, b.fin))}</span></span><span class="pmeg">Voir ›</span></a>`).join('')}</div>` : ''}
    <p class="note" style="margin:8px 0 0">🔒 Visible seulement par toi et le coach, et seulement sur ce téléphone : garde la même appli pour la suivre.</p></section>`;
}
// Enregistre une blessure du joueur (mêmes champs que celles du coach, marquée « par: joueur »)
async function mblSave(id, b) {
  const data = { pid: b.pid, nom: b.nom, equipe: b.equipe || grpKey(), nature: b.nature, debut: b.debut, retour: b.retour || '', fin: b.fin || '',
    notes: b.notes || '', suivi: (b.suivi || []).map(s => ({ d: s.d, txt: s.txt })), maj: Date.now(), par: 'joueur' };
  try { await api.saveMaBlessure(id, data); }
  catch (e) { if (/permission/i.test(String(e && (e.code || e.message)))) throw new Error('Enregistrement refusé par Firebase : préviens le coach (règles des blessures à mettre à jour).'); throw e; }
  mblAdd(id); st.mesBl[id] = { ...data, id }; api.watchBl(id);
}
function viewMaBlessureForm(id) {
  const j = estJoueur() ? moiJ() : null;
  if (!j) { location.hash = 'presence-espace'; return; }
  const b = id ? mesBlessures().find(x => x.id === id) : null;
  if (id && !b) { setHead('Ma blessure', '', true); $('#app').innerHTML = '<div class="card"><p class="empty">Blessure introuvable sur ce téléphone.</p><a class="btn ghost" href="#presence-espace">Retour à Mon espace</a></div>'; return; }
  setHead(b ? 'Ma blessure' : 'Déclarer une blessure', playerName(j.nom), true);
  const v = k => esc((b && b[k]) || '');
  $('#app').innerHTML = `<section><form class="card pform" id="pmbform" data-id="${esc(id || '')}">
    <label>Blessure<input class="pinput" name="nature" list="blnat" value="${v('nature')}" placeholder="ex. Entorse cheville droite" maxlength="80" required></label>
    <datalist id="blnat">${NATURES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="p2"><label>Blessé le<input class="pinput" type="date" name="debut" value="${(b && b.debut) || today()}" max="${today()}" required></label><label>Retour prévu<input class="pinput" type="date" name="retour" value="${v('retour')}"></label></div>
    <div class="blw"><span class="note">Indisponible environ :</span>${[1, 2, 3, 4, 6, 8, 12].map(n => `<button type="button" class="pchip eq" data-blw="${n}">${n} sem.</button>`).join('')}</div>
    ${b ? `<label>Retour effectif <span class="note">(vide tant que tu es blessé)</span><input class="pinput" type="date" name="fin" value="${v('fin')}"></label>` : ''}
    <label>Détails <span class="note">(facultatif : comment c’est arrivé, médecin, kiné, examens…)</span><textarea class="pinput" name="notes" rows="2" maxlength="500">${v('notes')}</textarea></label>
    <button class="btn court wide" type="submit">${b ? 'Enregistrer' : 'Déclarer ma blessure'}</button>
    <a class="btn ghost wide" href="#presence-espace">Annuler</a>
    <p class="note" style="margin:0">🔒 Seuls toi et le coach la voyez.</p></form></section>`;
}
function viewEspace() {
  const j = estJoueur() ? moiJ() : null;
  if (!j) {
    setHead('Mon espace', grp().nom.split(' · ')[0], false);
    $('#app').innerHTML = `<div class="card"><p class="empty" style="margin-bottom:12px">Choisis ton nom pour retrouver tes présences, ta forme, tes stats${SEN() ? ' et ton défi trêve' : ''} sur une seule page.</p>
      <a class="btn court wide" href="#presence-moi">👤 Qui es-tu ?</a></div>
      ${allAgendaCard()}`;
    return;
  }
  setHead('Mon espace', playerName(j.nom), false);
  const t = today(), pid = moi();
  // Prochains rendez-vous (30 jours), avec réponse rapide
  const next = occurrences(t, addDays(t, 30)).filter(o => !o.annule && (meVise(o) || repsOf(o)[pid])).slice(0, 4);
  const sansRep = enAttente();
  // Présences, comparées au reste du groupe (assiduité aux entraînements)
  const { E, M } = presPassees(), pe = presOf(E, j), pm = presOf(M, j);
  const pc = x => (x.t ? Math.round(100 * x.p / x.t) : null);
  const tauxE = roster().map(x => ({ id: x.id, r: pc(presOf(E, x)) })).filter(x => x.r != null).sort((a, b) => b.r - a.r);
  const rangE = tauxE.findIndex(x => x.id === pid) + 1, moyE = tauxE.length ? Math.round(tauxE.reduce((s, x) => s + x.r, 0) / tauxE.length) : null;
  const S = espaceStats();
  const fr1 = v => String(Math.round(v * 10) / 10).replace('.', ',');
  const statCard = s => { const p = s.p, eff = p.buts + p.tirs ? Math.round(100 * p.buts / (p.buts + p.tirs)) : null;
    const sv = p.arrets ? Math.round(100 * p.arrets / (p.arrets + p.arrEst)) : null;
    return `<section><h2>📊 Mes stats${S.length > 1 ? ' · ' + EQNOM[s.q][1] : ''}</h2><div class="sc">
      ${kpi('Matchs joués', `${p.mj}<small> / ${s.joues}</small>`, 'd’après les feuilles de match')}
      ${p.fd ? kpi('Buts', p.buts, `${fr1(p.buts / (p.mj || 1))} par match${s.rk ? ` · ${s.rk === 1 ? '1er' : s.rk + 'e'} buteur sur ${s.nb}` : ''}`) : ''}
      ${p.fd && eff != null ? kpi('Efficacité au tir', `${eff}<small> %</small>`, `${p.buts} buts sur ${p.buts + p.tirs} tirs`) : ''}
      ${p.fd && p.b7 ? kpi('Buts sur 7 m', p.b7, `${Math.round(100 * p.b7 / (p.buts || 1))} % de mes buts`) : ''}
      ${p.gb ? kpi('Arrêts', p.arrets, `${fr1(p.arrets / (p.mj || 1))} par match${sv != null ? ` · ≈ ${sv} % d’arrêts` : ''}`) : ''}
      ${kpi('Discipline', `${p.deuxMin}<small> × 2 min</small>`, `${p.avert} avertissement${p.avert > 1 ? 's' : ''}`)}
    </div>${s.q === EQ ? `<a class="btn ghost wide" style="margin-top:10px" href="#joueur-${esc(slug(p.nom))}">Voir ma fiche complète ›</a>` : `<p class="note" style="margin:8px 0 0">Fiche complète : choisis « ${EQNOM[s.q][1]} » sur l’accueil.</p>`}</section>`; };
  const F = S[0] && S[0].F;
  const forme = F ? `<section><h2>💪 Ma forme</h2><div class="card esp-f"><div class="esp-fh"><span class="esp-fi">${FAT[F.st][0]}</span><div><b>${FAT[F.st][1]}</b>
      <span class="note">${F.why ? esc(F.why.charAt(0).toUpperCase() + F.why.slice(1)) : 'Charge normale, rien à signaler.'}</span></div></div>
      <p class="note" style="margin:10px 0 0">${F.n14} match${F.n14 > 1 ? 's' : ''} sur les 14 derniers jours${F.seances.n14 ? ` · ${F.seances.m14}/${F.seances.n14} entraînement${F.seances.n14 > 1 ? 's' : ''}` : ''}${F.rest != null ? ` · dernier match il y a ${F.rest} jour${F.rest > 1 ? 's' : ''}` : ''}${S[0].prochain ? ` · calculé pour le prochain match (J${S[0].prochain.j})` : ''}.</p></div></section>` : '';
  // Défi de la trêve (seniors)
  const trv = (() => { if (!SEN()) return ''; const L = trList().filter(x => x.pid === pid); if (!trOn() && !L.length) return '';
    const R = trRank(), i = R.findIndex(p => p.pid === pid), me = R[i] || { s: 0, r: 0, ok: false, min: 0 };
    return `<section><h2>🏃 Défi trêve</h2><div class="card trcard" style="margin:0"><div class="trme" style="margin-top:0">${trBar(me.s, 'Sorties', '🏃')}${trBar(me.r, 'Renfo', '💪')}${me.ok ? '<p class="trbravo">✅ Objectif atteint, bravo !</p>' : ''}</div>
      <p class="note" style="margin:8px 0">${i >= 0 ? `${i === 0 ? '🥇 1er' : i + 1 + 'e'} au classement sur ${R.length} · ${me.min} min d’effort` : 'Pas encore de séance déclarée.'}</p>
      ${L.length ? trFeed(L, 10) : ''}
      ${today() <= TREVE.fin ? `<a class="btn court wide" href="#presence-treve-new">＋ J'ai fait ma séance</a>` : ''}${trCircBtn()}</div></section>`; })();
  const ent = S[0] ? S[0].p : null;
  $('#app').innerHTML = `
  <section class="phero"><span class="pnum">${esc(j.num ?? (ent && ent.num) ?? '–')}</span><div style="min-width:0"><div class="lbl">${ent ? (ent.fd && ent.gb ? 'Joueur de champ et gardien' : ent.gk ? 'Gardien' : 'Joueur de champ') : 'Joueur'}</div>
    <div class="pname">${esc(playerName(j.nom))}</div><div class="pmeta">${esc(grp().nom.split(' · ')[0])}</div></div></section>
  <section><h2>📅 Mes prochains rendez-vous</h2>
    ${sansRep ? `<p class="pattente" style="margin:0 0 10px">⏳ ${sansRep} réponse${sansRep > 1 ? 's' : ''} en attente sur les 2 prochaines semaines : dis au coach si tu viens.</p>` : ''}
    ${next.length ? `<div class="plist">${next.map(o => card(o, false)).join('')}</div>` : '<div class="card"><p class="empty">Rien de prévu dans les 30 prochains jours.</p></div>'}
    <a class="btn ghost wide" style="margin-top:10px" href="#presentiel">Tout le présentiel ›</a>
    <div style="margin-top:12px">${allAgendaCard()}</div></section>
  <section><h2>✅ Mes présences</h2><div class="sc">
    ${kpi('Entraînements', pe.t ? `${pc(pe)}<small> %</small>` : '–', pe.t ? `${pe.p} sur ${pe.t}${moyE != null ? ` · moyenne du groupe ${moyE} %` : ''}` : 'aucun entraînement passé')}
    ${kpi('Matchs', pm.t ? `${pm.p}<small> / ${pm.t}</small>` : '–', pm.t ? `${pc(pm)} % de présence` : 'aucun match passé')}
    ${rangE ? kpi('Assiduité', `${rangE === 1 ? '1er' : rangE + 'e'}<small> / ${tauxE.length}</small>`, 'aux entraînements dans le groupe') : ''}
  </div></section>
  ${forme}
  ${espBlessure()}
  ${S.map(statCard).join('') || '<section><h2>📊 Mes stats</h2><div class="card"><p class="empty">Pas encore de match sur les feuilles de match cette saison.</p></div></section>'}
  ${trv}
  <p class="note" style="text-align:center"><a href="#presence-moi">Ce n’est pas toi ? Changer de nom</a></p>`;
}
// Séances passées (non annulées) et calcul des présences d'un joueur : page Statistiques et page Mon espace
function presPassees() {
  const t = today(), occ = occurrences(addDays(t, -400), addDays(t, -1)).filter(o => !o.annule);
  return { E: occ.filter(o => o.type === 'entrainement'), M: occ.filter(o => o.type === 'match') };
}
// Pour chaque joueur, seules comptent les séances de son équipe (ou des deux) ; un renfort présent compte en plus
// Matchs seniors : comptés par week-end (un joueur des deux équipes n'a qu'un match possible par week-end)
const wk = d => Math.floor((Date.parse(d + 'T12:00:00Z') / 864e5 + 3) / 7);
function presOf(list, j) {
    let p = 0, n = 0, t = 0; const W = {};
    list.forEach(o => { const v = repsOf(o)[j.id];
      if (SEN() && o.type === 'match') { const c = !!v || audTeams(o.equipe).some(q => (j.vrai || []).includes(q)); if (!c) return;
        const w = W[wk(o.date)] || (W[wk(o.date)] = { p: 0, n: 0 }); if (v) { w.n = 1; if (v.s === 'p') w.p = 1; } return; }
      const c = inAud(j, o); if (c) t++; if (v) { n++; if (v.s === 'p') { p++; if (!c) t++; } } });
    Object.values(W).forEach(w => { t++; p += w.p; n += w.n; });
    return { p, n, t };
}
function viewStats() {
  setHead('Présence', grp().nom, true);
  const { E, M } = presPassees(), f = presOf;
  const rows = roster().map(j => ({ j, e: f(E, j), m: f(M, j) })).sort((a, b) => b.e.p - a.e.p || b.m.p - a.m.p || String(a.j.nom).localeCompare(String(b.j.nom), 'fr'));
  const moyE = E.length ? E.reduce((s, o) => s + counts(o).p, 0) / E.length : 0;
  const cell = x => x.t ? `<span class="pst"><b>${x.p}</b>/${x.t}<i style="--w:${(x.p / x.t * 100).toFixed(0)}%"></i></span>` : '<span class="note">–</span>';
  $('#app').innerHTML = `<section><div class="sc">
      ${kpi('Entraînements passés', E.length, E.length ? `${String(Math.round(moyE * 10) / 10).replace('.', ',')} présents en moyenne` : 'aucun pour l’instant')}
      ${kpi('Matchs passés', M.length, 'championnat et matchs ajoutés')}
    </div></section>
    <section><h2>Par joueur</h2><div class="card"><div class="pstat"><div class="h l">Joueur</div><div class="h">Entraîn.</div><div class="h">Matchs</div>
      ${rows.map(r => `<div class="l">${esc(playerName(r.j.nom))}${r.j.id === moi() ? ' <b class="pyou">moi</b>' : ''} ${eqTags(r.j)}</div><div>${cell(r.e)}</div><div>${cell(r.m)}</div>`).join('')}</div>
      <p class="note" style="margin:10px 0 0">Présences sur les événements passés et non annulés. Une absence de réponse compte comme une absence.</p></div></section>`;
}

/* ---------- Blessures (coach seulement) ----------
   Une blessure : { pid, nom, equipe (présentiel), nature, debut, retour (prévu), fin (retour effectif, vide = toujours blessé),
   notes, suivi: [{ d, txt }] }. Les dates sont au format AAAA-MM-JJ. */
const NATURES = ['Entorse cheville', 'Entorse genou', 'Ligaments croisés', 'Ménisque', 'Déchirure ischio-jambiers', 'Élongation', 'Contracture', 'Tendinite',
  'Épaule (luxation)', 'Doigt / main', 'Poignet', 'Dos / lombaires', 'Commotion', 'Fracture', 'Pubalgie', 'Maladie'];
const dJ = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const fmtC = d => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const saison = () => { const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7), a = m >= 7 ? y : y - 1; return [`${a}-07-01`, `${a + 1}-06-30`]; };
const jours = n => `${n} jour${n > 1 ? 's' : ''}`;
function blAll() { return Object.values(st.blessures).map(b => ({ ...b, enCours: !b.fin })); }
function blGrp() { return blAll().filter(b => !b.equipe || b.equipe === grpKey()); }
function blRetour(b) {
  const t = today();
  if (b.fin) return `De retour le ${fmtC(b.fin)} · absent ${jours(dJ(b.debut, b.fin))}${b.retour ? ` (prévu : ${jours(Math.max(0, dJ(b.debut, b.retour)))})` : ''}`;
  if (!b.retour) return 'Date de retour inconnue';
  const r = dJ(t, b.retour);
  return r > 0 ? `Retour prévu le <b>${fmtC(b.retour)}</b> · dans ${jours(r)}` : r === 0 ? 'Retour prévu <b>aujourd’hui</b>' : `⚠️ Retour prévu le ${fmtC(b.retour)}, dépassé de ${jours(-r)}`;
}
function blRulesHelp() {
  return `<div class="card"><p class="read" style="margin:0">🔒 Firebase refuse la lecture des blessures : il manque la règle dans la console.</p>
    <p class="note">Console Firebase › Firestore Database › <b>Règles</b> : colle ce bloc à côté des autres, puis <b>Publier</b>. Les blessures restent visibles par toi seul.</p>
    <pre class="pcode">match /blessures/{id} {
  allow read, write: if estCoach();
}</pre><p class="note">Pour que les joueurs puissent aussi déclarer leur blessure, colle plutôt le fichier firestore.rules complet du dépôt.</p></div>`;
}
function viewBlessures() {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  setHead('Blessures', grp().nom, true);
  if (st.blErr) { $('#app').innerHTML = `<section>${blRulesHelp()}</section>`; return; }
  const t = today(), [s0, s1] = saison(), L = blGrp(), cur = L.filter(b => b.enCours).sort((a, b) => (a.retour || '9').localeCompare(b.retour || '9'));
  const sais = L.filter(b => b.debut >= s0 || !b.fin || b.fin >= s0);
  const past = sais.filter(b => !b.enCours).sort((a, b) => b.debut.localeCompare(a.debut));
  const joursSais = sais.reduce((n, b) => n + Math.max(0, dJ(b.debut < s0 ? s0 : b.debut, b.fin || t)), 0);
  const prog = b => { if (!b.retour) return ''; const tot = Math.max(1, dJ(b.debut, b.retour)), done = Math.min(tot, Math.max(0, dJ(b.debut, t)));
    return `<span class="blbar" title="${Math.round(done / tot * 100)} % de l'indisponibilité prévue"><i style="width:${Math.round(done / tot * 100)}%"></i></span>`; };
  const last = b => { const s = (b.suivi || []).map((x, i) => ({ ...x, i })).sort((x, y) => y.d.localeCompare(x.d) || y.i - x.i)[0]; return s ? `<span class="note">📝 ${fmtC(s.d)} : ${esc(s.txt)}</span>` : ''; };
  const curCard = b => `<div class="blc ${b.retour && b.retour < t ? 'late' : ''}">
      <div class="blh"><b>${esc(playerName(b.nom))}</b><span class="note">${esc(b.nature)}</span></div>
      ${b.par === 'joueur' ? `<span class="note">📱 Déclarée par le joueur${b.maj ? ` · mise à jour ${ilya(b.maj)}` : ''}</span>` : ''}
      <span class="note">Depuis le ${fmtC(b.debut)} (${jours(Math.max(0, dJ(b.debut, t)))})</span>
      <span>${blRetour(b)}</span>${prog(b)}${last(b)}
      <div class="pacts"><a class="btn ghost psm" href="#presence-blessure-${esc(b.id)}">Mettre à jour</a><button type="button" class="btn court psm" data-act="bl-fin" data-id="${esc(b.id)}">✅ De retour aujourd’hui</button></div></div>`;
  // Frise de la saison : une ligne par joueur blessé, un segment par blessure
  const W = dJ(s0, s1), pos = d => Math.min(100, Math.max(0, dJ(s0, d) / W * 100));
  const byP = {}; sais.forEach(b => (byP[b.pid] || (byP[b.pid] = { nom: b.nom, L: [] })).L.push(b));
  const months = Array.from({ length: 12 }, (_, i) => `${(i < 6 ? s0 : s1).slice(0, 4)}-${String(((6 + i) % 12) + 1).padStart(2, '0')}-01`);
  const frise = Object.values(byP).sort((a, b) => b.L.reduce((n, x) => n + dJ(x.debut, x.fin || t), 0) - a.L.reduce((n, x) => n + dJ(x.debut, x.fin || t), 0)).map(p => `<div class="blf-r"><span class="blf-n">${esc(playerName(p.nom))}</span><span class="blf-t">${p.L.map(b => {
      const a = pos(b.debut), z = pos(b.fin || (b.retour && b.retour > t ? b.retour : t)), w = Math.max(1.2, z - a);
      return `<a href="#presence-blessure-${esc(b.id)}" class="blf-s ${b.enCours ? 'on' : ''}" style="left:${a}%;width:${w}%" title="${esc(b.nature)} · ${fmtC(b.debut)} → ${b.fin ? fmtC(b.fin) : b.retour ? 'prévu ' + fmtC(b.retour) : 'en cours'}"></a>`; }).join('')}<i class="blf-today" style="left:${pos(t)}%"></i></span></div>`).join('');
  $('#app').innerHTML = `
  <section class="pcoach"><a class="btn court" href="#presence-blessure-new">＋ Déclarer une blessure</a></section>
  <section><div class="sc">
    ${kpi('Blessés en ce moment', cur.length, cur.length ? `retour le plus proche : ${cur[0].retour ? fmtC(cur[0].retour) : 'inconnu'}` : 'personne 🎉')}
    ${kpi('Blessures cette saison', sais.length, `${jours(joursSais)} d’indisponibilité cumulée`)}
  </div></section>
  <section><h2>En cours</h2>${cur.length ? `<div class="blist">${cur.map(curCard).join('')}</div>` : '<div class="card"><p class="empty" style="margin:0">Aucun joueur blessé.</p></div>'}</section>
  ${sais.length ? `<section><h2>La saison</h2><div class="card blf nb-skip"><div class="blf-r blf-m"><span class="blf-n"></span><span class="blf-t">${months.map((m, i) => `<i style="left:${pos(m)}%">${['J', 'A', 'S', 'O', 'N', 'D', 'J', 'F', 'M', 'A', 'M', 'J'][i]}</i>`).join('')}</span></div>${frise}
    <p class="note" style="margin:8px 0 0">De juillet à juin. En rouge : blessure en cours (jusqu’au retour prévu), en gris : terminée. Le trait marque aujourd’hui. Touchez un segment pour l’ouvrir.</p></div></section>` : ''}
  ${past.length ? `<section><h2>Historique</h2><div class="card plist2">${past.map(b => `<a class="pmrow" href="#presence-blessure-${esc(b.id)}"><span><b>${esc(playerName(b.nom))}</b> · ${esc(b.nature)}<br><span class="note">${fmtC(b.debut)} → ${fmtC(b.fin)} · ${blRetour(b).replace(/^De retour le [^·]+· /, '')}</span></span><span class="pmeg">Modifier ›</span></a>`).join('')}</div></section>` : ''}
  <p class="note">🔒 Visible par toi seul (une blessure déclarée par un joueur 📱 est aussi visible par lui, sur son téléphone). Les blessés sont signalés par 🩹 à côté de leur nom dans toute l’appli quand tu es connecté.</p>`;
}
function viewBlessureForm(id) {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  const b = id ? st.blessures[id] : null;
  if (id && !b) { setHead('Blessure', '', true); $('#app').innerHTML = st.blErr ? `<section>${blRulesHelp()}</section>` : '<div class="card"><p class="empty">Blessure introuvable.</p><a class="btn ghost" href="#presence-blessures">Retour</a></div>'; return; }
  setHead(b ? 'Modifier la blessure' : 'Déclarer une blessure', b ? playerName(b.nom) : grp().nom, true);
  const R = roster().slice().sort((x, y) => playerName(x.nom).localeCompare(playerName(y.nom), 'fr'));
  if (b && !R.some(j => j.id === b.pid)) R.unshift({ id: b.pid, nom: b.nom });
  const v = k => esc((b && b[k]) || ''), suivi = ((b && b.suivi) || []).map((s, i) => ({ ...s, i })).sort((x, y) => y.d.localeCompare(x.d) || y.i - x.i);
  $('#app').innerHTML = `<section><form class="card pform" id="pbform" data-id="${esc(id || '')}">
    <label>Joueur<select class="pinput" name="pid" required><option value="">Choisir…</option>${R.map(j => `<option value="${esc(j.id)}" ${b && b.pid === j.id ? 'selected' : ''}>${esc(playerName(j.nom))}</option>`).join('')}</select></label>
    <label>Blessure<input class="pinput" name="nature" list="blnat" value="${v('nature')}" placeholder="ex. Entorse cheville droite" maxlength="80" required></label>
    <datalist id="blnat">${NATURES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="p2"><label>Blessé le<input class="pinput" type="date" name="debut" value="${(b && b.debut) || today()}" required></label><label>Retour prévu<input class="pinput" type="date" name="retour" value="${v('retour')}"></label></div>
    <div class="blw"><span class="note">Indisponible environ :</span>${[1, 2, 3, 4, 6, 8, 12].map(n => `<button type="button" class="pchip eq" data-blw="${n}">${n} sem.</button>`).join('')}</div>
    ${b ? `<label>Retour effectif <span class="note">(laisser vide s’il est toujours blessé)</span><input class="pinput" type="date" name="fin" value="${v('fin')}"></label>` : ''}
    <label>Notes <span class="note">(facultatif : soins, kiné, examens…)</span><textarea class="pinput" name="notes" rows="2" maxlength="500">${v('notes')}</textarea></label>
    ${b ? `<div><div class="pgh">Évolution</div>
      ${suivi.length ? `<div class="blsv">${suivi.map(s => `<div class="prow2"><span><b>${fmtC(s.d)}</b> · ${esc(s.txt)}</span><button type="button" class="btn ghost psm pdanger" data-act="bl-suivi-del" data-i="${s.i}" aria-label="Supprimer ce point">✕</button></div>`).join('')}</div>` : '<p class="note" style="margin:4px 0 8px">Aucun point d’évolution pour l’instant.</p>'}
      <div class="p2"><label style="flex:1">Date<input class="pinput" type="date" name="sd" value="${today()}"></label><label style="flex:2">Nouveau point<input class="pinput" name="stxt" placeholder="ex. reprise course, plus de douleur" maxlength="160"></label></div></div>` : ''}
    <button class="btn court wide" type="submit">${b ? 'Enregistrer' : 'Déclarer la blessure'}</button>
    ${b ? '<button type="button" class="btn ghost wide pdanger" data-act="bl-del">Supprimer cette blessure</button>' : ''}
    <a class="btn ghost wide" href="#presence-blessures">Annuler</a></form></section>`;
}

/* ---------- Routeur et rafraîchissement ---------- */
/* ---------- Défi « Course / Renfo » de la trêve de fin d'année (seniors) ----------
   Chaque joueur déclare ses séances (sortie cardio ou circuit de renfo) ; classement en direct pour tous.
   Objectif : 3 sorties (course, vélo, natation…) et 3 circuits de renfo pendant la trêve. */
const TREVE = { debut: '2026-12-14', fin: '2027-01-03', affDebut: '2026-12-01', affFin: '2027-01-17', obj: 3, annulMin: 30 };
const SPORTS = { course: ['🏃', 'Course'], velo: ['🚴', 'Vélo'], natation: ['🏊', 'Natation'], marche: ['🥾', 'Marche / rando'], autre: ['⚡', 'Autre cardio'], renfo: ['💪', 'Circuit renfo'] };
const trOn = () => grpKey() === 'seniors' && today() >= TREVE.affDebut && today() <= TREVE.affFin;
const trList = () => Object.values(st.treve).filter(x => x.date >= TREVE.debut && x.date <= TREVE.fin).sort((a, b) => b.cree - a.cree);
const trJours = (a, b) => dJ(a, b) + 1;
function trRank() {
  const P = {};
  trList().forEach(x => {
    const p = P[x.pid] || (P[x.pid] = { pid: x.pid, nom: x.nom, s: 0, r: 0, min: 0, km: 0, last: 0 });
    if (x.cat === 'renfo') p.r++; else p.s++;
    p.min += +x.duree || 0; p.km += +x.dist || 0; p.last = Math.max(p.last, x.cree || 0);
  });
  return Object.values(P).map(p => ({ ...p, pts: Math.min(p.s, TREVE.obj) + Math.min(p.r, TREVE.obj), ok: p.s >= TREVE.obj && p.r >= TREVE.obj }))
    .sort((a, b) => b.pts - a.pts || (b.s + b.r) - (a.s + a.r) || b.min - a.min || a.last - b.last);
}
const ilya = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 24 * 60 ? `il y a ${Math.round(m / 60)} h` : `le ${fmtLong(new Date(t).toLocaleDateString('sv-SE', { timeZone: TZ })).replace(/^\w+ /, '')}`; };
const trDesc = x => `${x.circuit ? `Full Body ${x.circuit}` :SPORTS[x.sport] ? SPORTS[x.sport][1] : 'Sortie'} ·${x.duree} min${x.dist ? ` · ${String(x.dist).replace('.', ',')} km` : ''}`;
const trCanDel = x => isCoach() || (x.pid === moi() && Date.now() - x.cree < TREVE.annulMin * 6e4);
function trFeed(L, n) {
  return `<ul class="trfeed">${L.slice(0, n).map(x => `<li class="${Date.now() - x.cree < 2 * 36e5 ? 'live' : ''}"><i>${(SPORTS[x.sport] || SPORTS.autre)[0]}</i>
    <span><b>${esc(playerName(x.nom))}</b> ${x.cat === 'renfo' ? (x.circuit ? `a fait le circuit ${x.circuit}` : 'a fait un circuit renfo') : 'a fait une sortie'}<small>${esc(trDesc(x))} · ${ilya(x.cree)}${x.lien ? ` · <a href="${esc(x.lien)}" target="_blank" rel="noopener">Strava ↗</a>` : ''}</small></span>
    ${trCanDel(x) && inPres() ? `<button type="button" class="trdel" data-act="tr-del" data-id="${esc(x.id)}" aria-label="Supprimer cette séance">✕</button>` : ''}</li>`).join('') || '<li class="trnone">Personne n’a encore déclaré de séance. À toi d’ouvrir le bal !</li>'}</ul>`;
}
const trBar = (v, lab, ico) => `<div class="trp"><span>${ico} ${lab}</span><span class="trpb">${[...Array(TREVE.obj)].map((_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</span><b>${v}/${TREVE.obj}</b></div>`;
function trRows(R, n) {
  return `<ol class="trrank">${R.slice(0, n).map((p, i) => `<li class="${p.pid === moi() ? 'me' : ''} ${p.ok ? 'ok' : ''}"><span class="trr">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
    <span class="trn"><b>${esc(playerName(p.nom))}</b><small>🏃 ${p.s} · 💪 ${p.r} · ${p.min} min${p.km ? ` · ${Math.round(p.km)} km` : ''}</small></span>
    <span class="trs">${p.ok ? '✅' : `${p.pts}/${2 * TREVE.obj}`}</span></li>`).join('')}</ol>`;
}
/* Circuits training de la trêve (images dans site/circuits) : visionneuse avec onglets Circuit 1, 2, 3 */
const CIRCUITS = [1, 2, 3].map(n => ({ n, src: `circuits/full-body-${n}.png`, titre: `Full Body ${n}` }));
const trCircBtn = () => `<button type="button" class="btn ghost wide trcirc" data-circuits="1">📋 Circuits training <small>Full Body 1 · 2 · 3</small></button>`;
function openCircuits(n) {
  document.querySelectorAll('.trc-ov').forEach(o => o.remove());
  const ov = document.createElement('div'); ov.className = 'rk-ov trc-ov';
  ov.innerHTML = `<div class="rk-sh trc-sh" role="dialog" aria-modal="true" aria-labelledby="trc-t"><div class="rk-grab"></div>
    <div class="rk-hd"><h3 id="trc-t">Circuits training</h3><button type="button" class="rk-x" aria-label="Fermer">×</button></div>
    <div class="trc-tabs" role="tablist">${CIRCUITS.map(c => `<button type="button" role="tab" data-c="${c.n}">Circuit ${c.n}</button>`).join('')}</div>
    <p class="trc-info">4 tours · 40" effort / 20" récup · ≈ 24 min. Fais les 3 circuits pendant la trêve !</p>
    <div class="trc-img"><img alt="" decoding="async"></div>
    <div class="trc-nav"><button type="button" class="btn ghost" data-step="-1">‹ Précédent</button><a class="btn ghost" target="_blank" rel="noopener">Plein écran ↗</a><button type="button" class="btn ghost" data-step="1">Suivant ›</button></div></div>`;
  let cur = n || 1;
  const img = ov.querySelector('.trc-img img'), full = ov.querySelector('.trc-nav a');
  const show = k => { cur = (k + 2) % 3 + 1; const c = CIRCUITS[cur - 1];
    img.src = c.src; img.alt = `${c.titre} : circuit training, 6 exercices`; full.href = c.src;
    ov.querySelectorAll('[data-c]').forEach(b => { const on = +b.dataset.c === cur; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); };
  const prevFocus = document.activeElement;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prevFocus && prevFocus.focus && prevFocus.focus(); };
  const onKey = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(cur + 1); else if (e.key === 'ArrowLeft') show(cur - 1); };
  ov.addEventListener('click', e => { const t = e.target;
    if (t === ov || t.closest('.rk-x')) return close();
    const c = t.closest('[data-c]'); if (c) return show(+c.dataset.c);
    const s = t.closest('[data-step]'); if (s) return show(cur + +s.dataset.step); });
  // Glisser l'image vers la gauche / la droite pour changer de circuit
  let x0 = null; const box = ov.querySelector('.trc-img');
  box.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); });
  document.addEventListener('keydown', onKey); document.body.style.overflow = 'hidden';
  document.body.appendChild(ov); show(cur); ov.querySelector('.rk-x').focus();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-circuits]'); if (b) { e.preventDefault(); openCircuits(+b.dataset.circuits); } });
addEventListener('hashchange', () => document.querySelectorAll('.trc-ov').forEach(o => o.remove()));
const trPeriode = () => `du ${fmtLong(TREVE.debut).replace(/^\w+ /, '')} au ${fmtLong(TREVE.fin).replace(/^\w+ /, '')}`;
// Encart de l'accueil (index.html l'affiche pour les équipes 1 et 2)
function treveHome() {
  if (!trOn()) return '';
  const t = today(), L = trList(), R = trRank(), me = estJoueur() ? R.find(p => p.pid === moi()) || { s: 0, r: 0, ok: false } : null;
  const avant = t < TREVE.debut, apres = t > TREVE.fin;
  const etat = avant ? `Début lundi ${fmtLong(TREVE.debut).replace(/^\w+ /, '')} · dans ${dJ(t, TREVE.debut)} jour${dJ(t, TREVE.debut) > 1 ? 's' : ''}`
    : apres ? 'Défi terminé : classement final' : `Jour ${trJours(TREVE.debut, t)} sur ${trJours(TREVE.debut, TREVE.fin)} · encore ${dJ(t, TREVE.fin) + 1} jour${dJ(t, TREVE.fin) ? 's' : ''}`;
  const nbOk = R.filter(p => p.ok).length;
  return `<section class="trcard"><div class="trhd"><span class="trico">🏃‍♂️</span><div><h2>Course / Renfo trêve fin d'année</h2>
      <p>${etat}</p></div></div>
    <p class="trobj">Objectif : <b>${TREVE.obj} sorties</b> (course, vélo, natation…) et <b>${TREVE.obj} circuits de renfo</b> ${trPeriode()}.</p>
    ${me ? `<div class="trme">${trBar(me.s, 'Sorties', '🏃')}${trBar(me.r, 'Renfo', '💪')}${me.ok ? '<p class="trbravo">✅ Objectif atteint, bravo ! Chaque séance en plus compte pour le classement.</p>' : ''}</div>
      ${apres ? '' : `<a class="btn court wide" href="#presence-treve-new">＋ J'ai fait ma séance</a>`}`
      : `<a class="btn ghost wide" href="#presence-moi">Qui es-tu ? Choisis ton nom pour déclarer tes séances</a>`}
    ${trCircBtn()}
    ${L.length ? `<h3>⚡ En direct</h3>${trFeed(L, 4)}<h3>🏆 Classement${nbOk ? ` · ${nbOk} objectif${nbOk > 1 ? 's' : ''} atteint${nbOk > 1 ? 's' : ''}` : ''}</h3>${trRows(R, 5)}` : avant ? '' : trFeed(L, 1)}
    <a class="trall" href="#presence-treve">Tout le classement et les séances ›</a></section>`;
}
function trRefreshHome() {
  espRefreshHome();
  const box = document.getElementById('treve-home'); if (!box) return;
  box.innerHTML = treveHome();
}
// Réponses que le joueur doit encore donner (14 prochains jours) : même compte sur l'accueil et dans Mon espace
function enAttente() {
  const t = today(), pid = moi(); if (!pid) return 0;
  return occurrences(t, addDays(t, 14)).filter(o => !o.annule && meVise(o) && !repsOf(o)[pid] && !(SEN() && o.ffhb && sheetOf(o))).length;
}
// Accueil : raccourci vers Mon espace pour un joueur identifié (réponses en attente signalées)
function espaceHome() {
  if (!moiJ() || !isReady()) return '';
  // (Mon espace a son onglet : l'encart n'apparaît que s'il reste des réponses à donner)
  const att = enAttente();
  if (!att) return '';
  return `<a class="plancard home-esp" href="#presence-espace"><span class="pcico" aria-hidden="true">⏳</span><span class="pctx"><b>${att} réponse${att > 1 ? 's' : ''} en attente</b>
    <span class="pcsub">Dis au coach si tu viens · Mon espace</span></span><span class="pcgo" aria-hidden="true">›</span></a>`;
}
function espRefreshHome() {
  const box = document.getElementById('esp-home'); if (!box) return;
  try { box.innerHTML = espaceHome(); } catch (e) { console.warn('mon espace :', e); box.innerHTML = ''; }
}
function viewTreve() {
  setHead('Défi trêve', trPeriode(), true);
  const L = trList(), R = trRank(), mine = L.filter(x => x.pid === moi());
  const tot = L.reduce((a, x) => ({ min: a.min + (+x.duree || 0), km: a.km + (+x.dist || 0) }), { min: 0, km: 0 });
  const sans = roster().filter(j => !R.some(p => p.pid === j.id));
  $('#app').innerHTML = `<section class="trcard"><p class="trobj" style="margin-top:0">Objectif : <b>${TREVE.obj} sorties</b> et <b>${TREVE.obj} circuits de renfo</b>. Classement : objectif d'abord (sur ${2 * TREVE.obj}), puis nombre de séances, puis minutes.</p>
      <div class="sc" style="margin-top:12px">${kpi('Séances', L.length, 'déclarées')}${kpi('Joueurs', R.length, `dont ${R.filter(p => p.ok).length} objectif atteint`)}${kpi('Minutes', tot.min, 'd’effort cumulées')}${kpi('Kilomètres', Math.round(tot.km), 'en sorties')}</div>
      ${today() <= TREVE.fin ? `<a class="btn court wide" href="#presence-treve-new" style="margin-top:12px">＋ J'ai fait ma séance</a>` : ''}
      ${trCircBtn()}</section>
    <section><h2>🏆 Classement</h2><div class="card">${R.length ? trRows(R, 99) : '<p class="empty">Aucune séance pour l’instant.</p>'}
      ${sans.length ? `<p class="note" style="margin:10px 0 0">Pas encore de séance : ${sans.map(j => esc(playerName(j.nom))).join(', ')}.</p>` : ''}</div></section>
    ${mine.length ? `<section><h2>Mes séances</h2><div class="card">${trFeed(mine, 99)}<p class="note" style="margin:8px 0 0">Une erreur ? Tu peux supprimer une séance pendant ${TREVE.annulMin} minutes après l’avoir déclarée${isCoach() ? '' : ' ; ensuite, demande au coach'}.</p></div></section>` : ''}
    <section><h2>⚡ Toutes les séances</h2><div class="card">${trFeed(L, 200)}</div></section>`;
}
function viewTreveForm() {
  setHead('Ma séance', 'Défi trêve', true);
  if (!estJoueur()) { location.hash = 'presence-moi'; return; }
  const t = today(), d = t < TREVE.debut ? TREVE.debut : t > TREVE.fin ? TREVE.fin : t;
  $('#app').innerHTML = `<section><form id="ptform" class="card pform" autocomplete="off">
    <p class="note" style="margin:0">Séance de <b>${esc(nomDe(moi()))}</b></p>
    <div class="trcat"><label><input type="radio" name="cat" value="sortie" checked><span>🏃 Sortie</span></label><label><input type="radio" name="cat" value="renfo"><span>💪 Circuit renfo</span></label></div>
    <div class="tr-renfo" hidden><span class="pgh" style="margin:0">Quel circuit as-tu fait ?</span>
      <div class="trcat trc3">${CIRCUITS.map(c => `<label><input type="radio" name="circuit" value="${c.n}"><span>Circuit ${c.n}<small>${c.titre}</small></span></label>`).join('')}</div>
      ${trCircBtn()}</div>
    <label class="tr-sortie">Sport<select class="pinput" name="sport">${Object.entries(SPORTS).filter(([k]) => k !== 'renfo').map(([k, v]) => `<option value="${k}">${v[0]} ${v[1]}</option>`).join('')}</select></label>
    <div class="p2"><label style="flex:1">Date<input class="pinput" type="date" name="date" value="${d}" min="${TREVE.debut}" max="${TREVE.fin < t ? TREVE.fin : t}" required></label>
      <label style="flex:1">Durée (min)<input class="pinput" type="number" name="duree" inputmode="numeric" min="5" max="600" step="1" placeholder="ex. 40" required></label></div>
    <label class="tr-sortie">Distance (km, facultatif)<input class="pinput" type="text" name="dist" inputmode="decimal" pattern="[0-9]+([.,][0-9]+)?" maxlength="6" placeholder="ex. 7,5"></label>
    <label>Lien Strava (facultatif)<input class="pinput" type="url" name="lien" placeholder="https://www.strava.com/activities/…"></label>
    <p class="note" style="margin:0">Le lien permet aux autres de voir ta séance sur Strava. Ta séance apparaît tout de suite dans le classement de l’accueil.</p>
    <button type="submit" class="btn court wide">Valider ma séance</button>
    <a class="btn ghost wide" href="#presence-treve">Annuler</a></form></section>`;
}
document.addEventListener('change', ev => {
  const f = ev.target.closest('#ptform'); if (!f) return;
  // Circuit choisi : durée pré-remplie (≈ 24 min) si le joueur ne l'a pas encore saisie
  if (ev.target.name === 'circuit') { const d = f.querySelector('[name=duree]'); if (!d.value) d.value = 24; return; }
  if (ev.target.name !== 'cat') return;
  f.querySelectorAll('.tr-sortie').forEach(x => { x.hidden = ev.target.value === 'renfo'; });
  f.querySelectorAll('.tr-renfo').forEach(x => { x.hidden = ev.target.value !== 'renfo'; });
});

/* ---------- Séances : bibliothèque d'exercices, générateur et contenu des entraînements ---------- */
// Contenu d'une séance : { duree, themes:[cat], int:1..3, joueurs, items:[{ id, min }], note, visible, maj }
const planOf = o => (o && o.ev && o.ev.plans && o.ev.plans[o.date]) || null;
const ageGrp = () => ({ '3': 'u15', '4': 'u13' }[grpKey()] || 'sen');
const allExos = () => [...EXOS, ...Object.values(st.exos).map(x => ({ ...x, perso: true }))];
const exoById = id => allExos().find(x => x.id === id) || null;
const exoIco = x => (CATS[x && x.cat] || CATS.jeu).ico;
const exoAges = x => (x.ages || []).map(a => AGES[a]).filter(Boolean).join(' · ');
const exoMeta = x => `${x.d[0] === x.d[1] ? x.d[0] : x.d[0] + '-' + x.d[1]} min · ${x.j > 1 ? `dès ${x.j} joueurs` : 'individuel'} · ${INT[x.int || 2].ico} ${INT[x.int || 2].lab.toLowerCase()}`;
// Exercices des 3 dernières séances préparées de ce groupe : le générateur les évite pour varier
function recentExoIds(avant) {
  const L = [];
  Object.values(st.events).forEach(e => { if (!inGrp(e.equipe)) return; Object.entries(e.plans || {}).forEach(([d, p]) => { if (d < avant) L.push([d, p]); }); });
  return new Set(L.sort((a, b) => b[0].localeCompare(a[0])).slice(0, 3).flatMap(([, p]) => (p.items || []).map(i => i.id)));
}
// Tirage au sort pondéré : intensité proche de celle voulue, exercices récents évités s'il y a le choix
function pickExo(cands, used, p) {
  let c = cands.filter(x => !used.has(x.id)); if (!c.length) return null;
  const neuf = c.filter(x => !p.avoid.has(x.id)); if (neuf.length) c = neuf;
  const w = c.map(x => 1 / (1 + 2 * Math.abs((x.int || 2) - p.int)));
  let r = Math.random() * w.reduce((s, v) => s + v, 0);
  for (let i = 0; i < c.length; i++) { r -= w[i]; if (r <= 0) return c[i]; }
  return c[c.length - 1];
}
// Générateur : échauffement, corps de séance sur les thèmes choisis (du plus analytique au plus proche du match),
// jeu à thème, retour au calme ; durées ajustées pour tomber pile sur la durée voulue
function genPlan(p) {
  const pool = allExos().filter(x => (x.ages || []).includes(p.age) && (x.j || 1) <= Math.max(1, p.joueurs));
  const of = cat => pool.filter(x => x.cat === cat), used = new Set(), r5 = v => Math.max(5, Math.round(v / 5) * 5);
  const D = p.duree, warm = Math.max(10, r5(D * 0.17)), calme = D <= 75 ? 5 : 10, jeu = D >= 60 ? r5(D * 0.22) : 0, corps = D - warm - calme - jeu;
  const themes = p.themes.length ? p.themes : ['manip', 'tir'];
  const n = corps <= 20 ? 1 : corps <= 35 ? 2 : corps <= 50 ? 3 : 4;
  const blocs = [];
  const add = (cat, min, bloc) => { const x = pickExo(of(cat), used, p); if (x) { used.add(x.id); blocs.push({ x, min, bloc }); return true; } return false; };
  add('echauffement', warm, 0);
  const corpsL = [];
  for (let i = 0; i < n; i++) { const cat = themes[i % themes.length], x = pickExo(of(cat), used, p) || pickExo(pool.filter(y => THEMES.includes(y.cat)), used, p); if (x) { used.add(x.id); corpsL.push(x); } }
  corpsL.sort((a, b) => (a.niv || 1) - (b.niv || 1));
  // Minutes du corps de séance : au prorata de la durée habituelle de chaque exercice
  const mid = x => (x.d[0] + x.d[1]) / 2, tot = corpsL.reduce((s, x) => s + mid(x), 0) || 1;
  corpsL.forEach(x => blocs.push({ x, min: r5(corps * mid(x) / tot), bloc: 1 }));
  if (jeu) add('jeu', jeu, 2);
  add('calme', calme, 3);
  // Arrondis : l'écart restant va sur le plus long exercice du corps de séance
  const ecart = D - blocs.reduce((s, b) => s + b.min, 0), big = blocs.filter(b => b.bloc === 1).sort((a, b) => b.min - a.min)[0] || blocs[0];
  if (big) big.min = Math.max(5, big.min + ecart);
  return blocs.map(b => ({ id: b.x.id, min: b.min }));
}
const planTotal = P => (P.items || []).reduce((s, i) => s + (+i.min || 0), 0);
function planText(o, P) {
  const L = [`📋 *Séance du ${fmtLong(o.date)}*${o.heure ? ' · ' + fmtH(o.heure) : ''}`, `${eqLong(o.equipe)} · ${planTotal(P)} min · ${INT[P.int || 2].ico} ${INT[P.int || 2].lab.toLowerCase()}`, ''];
  (P.items || []).forEach(i => { const x = exoById(i.id); L.push(`• ${i.min}' ${x ? exoIco(x) + ' ' + x.t : 'Exercice supprimé'}`); });
  if (P.note) L.push('', '📝 ' + P.note);
  L.push('', `Détail des exercices : ${location.origin}${location.pathname}#presence-${o.id}`);
  return L.join('\n');
}
// Encart « Contenu de la séance » dans le détail d'un entraînement
function planSection(o) {
  if (!o.ev || o.type !== 'entrainement') return '';
  const P = planOf(o), coach = isCoach();
  if (!P) return coach && !o.annule ? `<section><h2>📋 Contenu de la séance</h2><div class="card">
      <p class="note" style="margin:0 0 10px">Pas encore de contenu. Le générateur propose une séance complète selon la durée, les thèmes et le nombre de joueurs ; tu ajustes ensuite chaque exercice.</p>
      <div class="actions" style="margin:0"><a class="btn court" href="#presence-plan-${esc(o.id)}">🎲 Préparer la séance</a><a class="btn ghost" href="#presence-exercices">📋 Exercices</a></div></div></section>` : '';
  if (!coach && P.visible === false) return '';
  return `<section><h2>📋 Contenu de la séance${coach && P.visible === false ? ' <span class="note">(caché aux joueurs)</span>' : ''}</h2><div class="card">
    <p class="note" style="margin:0 0 8px">${planTotal(P)} min · ${INT[P.int || 2].ico} intensité ${INT[P.int || 2].lab.toLowerCase()}${(P.themes || []).length ? ' · ' + P.themes.map(c => CATS[c] ? CATS[c].lab.toLowerCase() : c).join(', ') : ''}</p>
    <div class="plx-l">${(P.items || []).map(i => { const x = exoById(i.id);
      return x ? `<a class="plx" href="#presence-exo-${esc(x.id)}"><b class="plm">${i.min}'</b><span class="plt">${exoIco(x)} ${esc(x.t)}</span><span class="pmeg">›</span></a>` : `<div class="plx"><b class="plm">${i.min}'</b><span class="plt note">Exercice supprimé</span></div>`; }).join('')}</div>
    ${P.note ? `<p class="read" style="margin:10px 0 0">📝 ${esc(P.note)}</p>` : ''}
    ${coach ? `<div class="actions"><a class="btn ghost" href="#presence-plan-${esc(o.id)}">Modifier</a><button type="button" class="btn ghost" data-act="plan-share" data-occ="${esc(o.id)}">📲 Partager</button></div>` : ''}
  </div></section>`;
}
// Brouillon de séance en cours d'édition (gardé en mémoire tant qu'on n'a pas enregistré)
let draft = null;
function draftFor(o) {
  if (draft && draft.occ === o.id) return draft;
  const P = planOf(o), c = counts(o);
  draft = P ? { occ: o.id, ...JSON.parse(JSON.stringify(P)), visible: P.visible !== false }
    : { occ: o.id, duree: { u13: 75, u15: 90, sen: 90 }[ageGrp()], themes: [], int: 2, joueurs: c.p || concerned(o).length || 12, items: [], note: '', visible: true };
  draft.themes = draft.themes || []; draft.items = draft.items || [];
  return draft;
}
function viewPlan(occId) {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  const o = occById(occId);
  if (!o || !o.ev || o.type !== 'entrainement') { setHead('Séance', '', true); $('#app').innerHTML = '<div class="card"><p class="empty">Séance introuvable.</p><a class="btn ghost" href="#presentiel">Retour au présentiel</a></div>'; return; }
  const P = draftFor(o), saved = !!planOf(o), tot = planTotal(P);
  setHead('Préparer la séance', fmtLong(o.date) + (o.heure ? ' · ' + fmtH(o.heure) : ''), true);
  const chip = (attr, v, on, lab) => `<button type="button" class="pchip eq ${on ? 'on' : ''}" ${attr}="${v}" aria-pressed="${on}">${lab}</button>`;
  const opts = Object.entries(CATS).map(([k, c]) => `<optgroup label="${c.ico} ${esc(c.lab)}">${allExos().filter(x => x.cat === k).map(x => `<option value="${esc(x.id)}">${esc(x.t)}${(x.ages || []).includes(ageGrp()) ? '' : ' (autre catégorie d\'âge)'}</option>`).join('')}</optgroup>`).join('');
  $('#app').innerHTML = `
  <section><div class="card pform" id="pplan">
    <div class="pgh">Durée</div><div class="pchips wrap">${[45, 60, 75, 90, 105, 120].map(d => chip('data-pl-duree', d, P.duree === d, d + ' min')).join('')}</div>
    <div class="pgh">Thèmes <span class="note">(1 à 3)</span></div><div class="pchips wrap">${THEMES.map(k => chip('data-pl-theme', k, P.themes.includes(k), CATS[k].ico + ' ' + CATS[k].lab)).join('')}</div>
    <div class="pgh">Intensité</div><div class="pint">${[1, 2, 3].map(k => `<button type="button" class="${k === P.int ? 'on' : ''}" data-pl-int="${k}" aria-pressed="${k === P.int}">${INT[k].ico} ${INT[k].lab}</button>`).join('')}</div>
    <label>Joueurs attendus<input class="pinput" id="pl-joueurs" type="number" min="1" max="40" inputmode="numeric" value="${P.joueurs || ''}"></label>
    <p class="note" style="margin:0">D'après les réponses au présentiel. Les exercices qui demandent plus de joueurs sont écartés.</p>
    <button type="button" class="btn court wide" data-act="plan-gen">🎲 ${P.items.length ? 'Autre proposition' : 'Générer la séance'}</button>
  </div></section>
  ${P.items.length ? `<section><h2>Déroulé <span class="note">${tot} / ${P.duree} min</span></h2><div class="card">
    <div class="plx-l">${P.items.map((i, k) => { const x = exoById(i.id);
      return `<div class="plx ed"><span class="plmm"><button type="button" class="btn ghost psm" data-pl-min="${k}" data-v="-5" aria-label="Moins 5 minutes">−</button><b class="plm">${i.min}'</b><button type="button" class="btn ghost psm" data-pl-min="${k}" data-v="5" aria-label="Plus 5 minutes">+</button></span>
        <a class="plt" href="#presence-exo-${esc(i.id)}">${x ? `${exoIco(x)} ${esc(x.t)}<span class="note">${esc(CATS[x.cat].lab)}</span>` : '<span class="note">Exercice supprimé</span>'}</a>
        <span class="plb">${k ? `<button type="button" class="btn ghost psm" data-pl-up="${k}" aria-label="Monter">↑</button>` : ''}<button type="button" class="btn ghost psm" data-pl-swap="${k}" aria-label="Autre exercice du même type" title="Autre exercice du même type">🔁</button><button type="button" class="btn ghost psm pdanger" data-pl-del="${k}" aria-label="Retirer">✕</button></span></div>`; }).join('')}</div>
    ${tot !== P.duree ? `<p class="note" style="margin:8px 0 0">${tot > P.duree ? `⚠️ ${tot - P.duree} min de trop` : `${P.duree - tot} min encore libres`} par rapport à la durée choisie.</p>` : ''}
    <div class="p2" style="margin-top:10px"><select class="pinput" id="pl-add" aria-label="Exercice à ajouter"><option value="">＋ Ajouter un exercice…</option>${opts}</select></div>
  </div></section>
  <section><div class="card pform">
    <label>Note pour la séance <span class="note">(facultatif)</span><textarea class="pinput" id="pl-note" rows="2" maxlength="300" placeholder="ex. Travail sur la relance du gardien">${esc(P.note || '')}</textarea></label>
    <label class="pchk"><input type="checkbox" id="pl-vis" ${P.visible ? 'checked' : ''}> Visible par les joueurs</label>
    <button type="button" class="btn court wide" data-act="plan-save">${saved ? 'Enregistrer les modifications' : 'Enregistrer la séance'}</button>
    ${saved ? '<button type="button" class="btn ghost wide pdanger" data-act="plan-del">Effacer le contenu de la séance</button>' : ''}
    <a class="btn ghost wide" href="#presence-${esc(o.id)}" data-act="plan-cancel">Annuler</a>
  </div></section>` : `<div class="card"><p class="empty">Choisis la durée et les thèmes, puis touche « Générer la séance ».</p></div>`}`;
}
// Bibliothèque : filtres par famille et par catégorie d'âge
let exoCat = 'tous', exoAge = null;
function viewExos() {
  if (exoAge === null) exoAge = ageGrp();
  setHead('Exercices', `${allExos().length} exercices`, true);
  const L = allExos().filter(x => (exoCat === 'tous' || x.cat === exoCat) && (exoAge === 'tous' || (x.ages || []).includes(exoAge)));
  const chip = (attr, v, cur, lab) => `<button type="button" class="pchip eq ${cur === v ? 'on' : ''}" ${attr}="${v}">${lab}</button>`;
  $('#app').innerHTML = `
  <section class="pbar">
    <div class="pchips">${chip('data-xage', 'tous', exoAge, 'Tous âges')}${Object.entries(AGES).map(([k, l]) => chip('data-xage', k, exoAge, l)).join('')}</div>
    <div class="pchips">${chip('data-xcat', 'tous', exoCat, 'Tout')}${Object.entries(CATS).map(([k, c]) => chip('data-xcat', k, exoCat, c.ico + ' ' + c.lab)).join('')}</div>
    <input id="pxsearch" class="pinput" placeholder="Rechercher un exercice…" autocomplete="off">
  </section>
  ${isCoach() ? '<section class="pcoach"><a class="btn court" href="#presence-exo-new">＋ Créer un exercice</a></section>' : ''}
  <section><div class="card plist2">${L.length ? L.map(x => `<a class="pmrow" href="#presence-exo-${esc(x.id)}" data-q="${esc((x.t + ' ' + x.but + ' ' + (CATS[x.cat] || {}).lab).toLowerCase())}">
      <span class="pxi">${exoIco(x)}</span><span><b>${esc(x.t)}</b>${x.perso ? ' <span class="peq">perso</span>' : ''}<br><span class="note">${exoMeta(x)}</span></span><span class="pmeg">›</span></a>`).join('') : '<p class="empty">Aucun exercice avec ces filtres.</p>'}</div></section>`;
}
function viewExo(id) {
  const x = exoById(id);
  if (!x) { setHead('Exercice', '', true); $('#app').innerHTML = '<div class="card"><p class="empty">Exercice introuvable.</p><a class="btn ghost" href="#presence-exercices">Tous les exercices</a></div>'; return; }
  setHead('Exercice', (CATS[x.cat] || CATS.jeu).lab, true);
  const li = a => (a || []).filter(Boolean).map(s => `<li>${esc(s)}</li>`).join('');
  $('#app').innerHTML = `<section class="card pdet">
    <span class="pvb">${exoIco(x)} ${esc((CATS[x.cat] || CATS.jeu).lab)}</span>${x.perso ? ' <span class="peq">créé par le coach</span>' : ''}
    <h3 class="pdt">${esc(x.t)}</h3>
    <div class="infos">
      <div class="row"><span class="lb">Durée</span><span class="vl">${x.d[0] === x.d[1] ? x.d[0] : x.d[0] + ' à ' + x.d[1]} min</span></div>
      <div class="row"><span class="lb">Joueurs</span><span class="vl">${x.j > 1 ? `${x.j} minimum` : 'Individuel ou à plusieurs'}</span></div>
      <div class="row"><span class="lb">Intensité</span><span class="vl">${INT[x.int || 2].ico} ${INT[x.int || 2].lab}</span></div>
      <div class="row"><span class="lb">Pour</span><span class="vl">${esc(exoAges(x))}</span></div>
      ${x.mat ? `<div class="row"><span class="lb">Matériel</span><span class="vl">${esc(x.mat)}</span></div>` : ''}
    </div></section>
  ${x.but ? `<section><h2>Objectif</h2><div class="card"><p class="read" style="margin:0">${esc(x.but)}</p></div></section>` : ''}
  ${x.desc ? `<section><h2>Organisation</h2><div class="card"><p class="read" style="margin:0">${esc(x.desc)}</p></div></section>` : ''}
  ${(x.cons || []).length ? `<section><h2>Consignes</h2><div class="card"><ul class="pxul">${li(x.cons)}</ul></div></section>` : ''}
  ${(x.var || []).length ? `<section><h2>Évolutions</h2><div class="card"><ul class="pxul">${li(x.var)}</ul></div></section>` : ''}
  ${isCoach() && x.perso ? `<section class="pcoach"><a class="btn ghost" href="#presence-exo-edit-${esc(x.id)}">Modifier</a><button type="button" class="btn ghost pdanger" data-act="exo-del" data-id="${esc(x.id)}">Supprimer</button></section>` : ''}
  <a class="btn ghost wide" href="#presence-exercices">Tous les exercices</a>`;
}
function viewExoForm(id) {
  if (!isCoach()) { location.hash = 'presence-coach'; return; }
  const x = id ? st.exos[id] : null;
  if (id && !x) { location.hash = 'presence-exercices'; return; }
  setHead(x ? 'Modifier l’exercice' : 'Nouvel exercice', '', true);
  const v = k => esc((x && x[k]) || ''), ages = (x && x.ages) || [ageGrp()];
  $('#app').innerHTML = `<section><form class="card pform" id="pxform" data-id="${esc(id || '')}">
    <label>Titre<input class="pinput" name="t" value="${v('t')}" maxlength="80" required></label>
    <label>Famille<select class="pinput" name="cat">${Object.entries(CATS).map(([k, c]) => `<option value="${k}" ${(x ? x.cat : 'manip') === k ? 'selected' : ''}>${c.ico} ${esc(c.lab)}</option>`).join('')}</select></label>
    <div class="pgh">Pour</div><div class="pjours">${Object.entries(AGES).map(([k, l]) => `<label><input type="checkbox" name="ages" value="${k}" ${ages.includes(k) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="p2"><label>Durée mini<input class="pinput" name="dmin" type="number" min="3" max="60" value="${x ? x.d[0] : 10}"></label><label>Durée maxi<input class="pinput" name="dmax" type="number" min="3" max="60" value="${x ? x.d[1] : 15}"></label></div>
    <div class="p2"><label>Joueurs minimum<input class="pinput" name="j" type="number" min="1" max="20" value="${x ? x.j : 4}"></label>
      <label>Intensité<select class="pinput" name="int">${[1, 2, 3].map(k => `<option value="${k}" ${(x ? x.int : 2) === k ? 'selected' : ''}>${INT[k].ico} ${INT[k].lab}</option>`).join('')}</select></label></div>
    <label>Niveau<select class="pinput" name="niv">${[[1, 'Analytique (geste isolé)'], [2, 'Situation (opposition réduite)'], [3, 'Jeu (proche du match)']].map(([k, l]) => `<option value="${k}" ${(x ? x.niv : 2) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Matériel<input class="pinput" name="mat" value="${v('mat')}" maxlength="120"></label>
    <label>Objectif<textarea class="pinput" name="but" rows="2" maxlength="300">${v('but')}</textarea></label>
    <label>Organisation<textarea class="pinput" name="desc" rows="4" maxlength="1000" required>${v('desc')}</textarea></label>
    <label>Consignes <span class="note">(une par ligne)</span><textarea class="pinput" name="cons" rows="3" maxlength="600">${esc(((x && x.cons) || []).join('\n'))}</textarea></label>
    <label>Évolutions <span class="note">(une par ligne)</span><textarea class="pinput" name="var" rows="3" maxlength="600">${esc(((x && x.var) || []).join('\n'))}</textarea></label>
    <button class="btn court wide" type="submit">${x ? 'Enregistrer' : 'Créer l’exercice'}</button>
    <a class="btn ghost wide" href="${x ? '#presence-exo-' + esc(id) : '#presence-exercices'}">Annuler</a></form></section>`;
}

function render() {
  const h = location.hash;
  if (h !== lastHash) { lastHash = h; window.scrollTo(0, 0); }
  if (!dataOk()) { $('#app').innerHTML = '<p class="empty">Chargement…</p>'; return; }
  // Firebase pas encore connecté : la copie gardée sur le téléphone est affichée en attendant (sinon « Connexion… »)
  if (!api && firebaseConfig && !st.err) { if (!isReady()) { setHead('Présentiel', 'Connexion…', false); $('#app').innerHTML = '<p class="empty">Chargement du présentiel…</p>'; return; } }
  else if (!api) { if (st.err) { setHead('Présentiel', '', false); $('#app').innerHTML = `<div class="card"><p class="empty">${esc(st.err)}</p></div>`; } else viewSetup(); return; }
  if (st.err) { setHead('Présentiel', 'Erreur', false); $('#app').innerHTML = `<div class="card"><p class="empty">Impossible de lire les données du présentiel : ${esc(st.err)}</p></div>`; return; }
  if (!isReady()) { setHead('Présentiel', 'Connexion…', false); $('#app').innerHTML = '<p class="empty">Chargement du présentiel…</p>'; return; }
  let m;
  if (h === '#presentiel') return viewList();
  if (h === '#presence-moi') return viewMoi();
  if (h === '#presence-espace') return viewEspace();
  if (h === '#presence-ma-blessure') return viewMaBlessureForm(null);
  if ((m = h.match(/^#presence-ma-blessure-(.+)$/))) return viewMaBlessureForm(decodeURIComponent(m[1]));
  if (h === '#presence-coach') return viewCoach();
  if (h === '#presence-stats') return viewStats();
  if (h === '#presence-joueurs') return viewJoueurs();
  if (h === '#presence-blessures') return viewBlessures();
  if (h === '#presence-treve') return viewTreve();
  if (h === '#presence-treve-new') return viewTreveForm();
  if (h === '#presence-blessure-new') return viewBlessureForm(null);
  if ((m = h.match(/^#presence-blessure-(.+)$/))) return viewBlessureForm(decodeURIComponent(m[1]));
  if (h === '#presence-exercices') return viewExos();
  if (h === '#presence-exo-new') return viewExoForm(null);
  if ((m = h.match(/^#presence-exo-edit-(.+)$/))) return viewExoForm(decodeURIComponent(m[1]));
  if ((m = h.match(/^#presence-exo-(.+)$/))) return viewExo(decodeURIComponent(m[1]));
  if ((m = h.match(/^#presence-plan-(.+)$/))) return viewPlan(decodeURIComponent(m[1]));
  if (h === '#presence-nouveau') return viewForm(null);
  if ((m = h.match(/^#presence-edit-(.+)$/))) return viewForm(decodeURIComponent(m[1]));
  if ((m = h.match(/^#presence-exc-(.+)$/))) return viewExc(decodeURIComponent(m[1]));
  if ((m = h.match(/^#presence-(.+)$/))) return viewDetail(decodeURIComponent(m[1]));
}
// Blessures reçues : pastilles 🩹 à jour partout, et la page Blessures se redessine
function blChanged() {
  try { window.refreshNameFlags && window.refreshNameFlags(); } catch (e) {}
  try { if (!inPres() && window.onSeances) window.onSeances(); } catch (e) {}   // Ma compo : liste des blessés à jour
  if (inPres()) changed();
}
// Séances de la trêve reçues : encart de l'accueil et pages du défi à jour en direct
function trChanged() { if (inPres()) changed(); else trRefreshHome(); }
setInterval(() => { if (!inPres()) trRefreshHome(); }, 60000);   // « il y a 5 min » reste juste
// Données reçues : on redessine, sauf pendant une saisie (pour ne pas effacer ce qui est tapé)
let lastUser = null;
function changed(seances) {
  // Nouveaux bilans de séance : la fatigue (onglet Préparation) se met à jour tout de suite
  if (seances && !inPres()) { try { window.onSeances && window.onSeances(); } catch (e) {} }
  // Connexion / déconnexion du coach : le reste de l'appli se redessine (pronostics des jeunes réservés au coach)
  const u = st.user ? String(st.user.email) : '';
  if (u !== lastUser) {
    lastUser = u;
    try { if (typeof setTab === 'function') setTab(); if (!inPres() && typeof route === 'function') route(); } catch (e) {}
  }
  if (!inPres()) { trRefreshHome(); return; }
  const a = document.activeElement;
  if (a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if (document.querySelector('#pform') || document.querySelector('#pbform') || document.querySelector('#ptform') || document.querySelector('#pxform') || document.querySelector('#pbilan.dirty')) return;
  render();
}

/* ---------- Actions ---------- */
document.addEventListener('click', async ev => {
  if (!inPres()) return;
  const b = ev.target.closest('button,[data-moi]'); if (!b) return;
  const ds = b.dataset;
  try {
    if (ds.resp) {
      const pid = ds.pid || moi(), occ = ds.occ;
      if (!pid || pid === '-') { location.hash = 'presence-moi'; return; }
      const cur = (st.reps[occ] || {})[pid];
      // Re-toucher le choix déjà fait le retire (joueur pour lui-même, coach pour n'importe quel joueur) : retour « sans réponse »
      if (!ds.pid && absAttente === occ && ds.resp === 'a') { absAttente = null; return render(); }
      if (cur && cur.s === ds.resp && !(ds.resp === 'a' && absAttente === occ)) { if (!ds.pid) absAttente = null; return void await api.clearResp(occ, pid); }
      const box = document.getElementById('pcom');
      const c = !ds.pid && box ? box.value.trim() : (cur && cur.c) || '';
      // Équipe 1 : pas d'absence sans raison. ❌ reste coché en attente, le joueur n'a plus qu'à écrire et valider sa raison
      // (le coach qui répond à la place d'un joueur n'est pas bloqué)
      if (ds.resp === 'a' && !ds.pid && raisonOblig(pid) && !raisonOk(c)) {
        absAttente = occ;
        if (!box) location.hash = 'presence-' + occ; else render();
        setTimeout(() => { const x = document.getElementById('pcom'); if (x) x.focus(); }, 200);
        toast('Écris la raison de ton absence puis touche Valider.'); return;
      }
      if (!ds.pid) absAttente = null;
      return void await api.setResp(occ, pid, { s: ds.resp, c, t: Date.now() });
    }
    // Nom choisi : retour à la page d'où l'on venait (Mon espace, défi trêve, une séance…), sinon le présentiel
    if (ds.moi) { ls.set(moiKey(), ds.moi);
      const r = retourMoi && !(ds.moi === '-' && /^#presence-(espace|treve-new)$/.test(retourMoi)) ? retourMoi : '#presentiel';
      retourMoi = null; if (r === location.hash) changed(); else location.hash = r.slice(1); return; }
    if (ds.filtre) { filtre = ds.filtre; return viewList(); }
    if (ds.feq) { feq = ds.feq; return viewList(); }
    if (ds.passes != null) { passes = ds.passes === '1'; return viewList(); }
    if (ds.ftype) { formType = ds.ftype; return viewForm(null); }
    if (ds.mask) { await api.saveJoueur(ds.mask, { masque: ds.v === '1' }); return; }
    // Blessure : durée rapide → date de retour prévue = date de blessure + n semaines
    if (ds.blw) { const f = b.closest('#pbform, #pmbform'), d = f.querySelector('[name=debut]').value || today(); f.querySelector('[name=retour]').value = addDays(d, 7 * +ds.blw); return; }
    // Bilan de séance : choix locaux jusqu'à « Enregistrer » (la carte est marquée « dirty » pour ne pas être redessinée)
    if (ds.int) { const box = b.closest('#pbilan'); box.classList.add('dirty'); box.querySelectorAll('[data-int]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); return; }
    // Bibliothèque d'exercices : filtres
    if (ds.xcat) { exoCat = ds.xcat; return viewExos(); }
    if (ds.xage) { exoAge = ds.xage; return viewExos(); }
    // Préparation de séance : réglages et déroulé (brouillon en mémoire, redessiné sur place)
    if (draft && (ds.plDuree || ds.plTheme || ds.plInt || ds.plMin || ds.plUp || ds.plSwap || ds.plDel)) {
      const P = draft, y = scrollY;
      if (ds.plDuree) P.duree = +ds.plDuree;
      else if (ds.plTheme) { const t = ds.plTheme; if (P.themes.includes(t)) P.themes = P.themes.filter(x => x !== t); else if (P.themes.length < 3) P.themes.push(t); else { toast('3 thèmes au maximum.'); return; } }
      else if (ds.plInt) P.int = +ds.plInt;
      else if (ds.plMin) { const i = P.items[+ds.plMin]; i.min = Math.max(5, Math.min(60, i.min + +ds.v)); }
      else if (ds.plUp) { const k = +ds.plUp; [P.items[k - 1], P.items[k]] = [P.items[k], P.items[k - 1]]; }
      else if (ds.plDel) P.items.splice(+ds.plDel, 1);
      else if (ds.plSwap) {
        const k = +ds.plSwap, cur = exoById(P.items[k].id); if (!cur) return;
        const cands = allExos().filter(x => x.cat === cur.cat && (x.ages || []).includes(ageGrp()) && !P.items.some(i => i.id === x.id) && (x.j || 1) <= Math.max(1, P.joueurs || 1));
        const x = pickExo(cands, new Set(), { int: P.int, avoid: new Set() });
        if (!x) { toast('Pas d’autre exercice de ce type pour ce groupe.'); return; }
        P.items[k] = { id: x.id, min: P.items[k].min };
      }
      viewPlan(P.occ); window.scrollTo(0, y); return;
    }
    if (ds.bp) { const on = !b.classList.contains('on'); b.closest('#pbilan').classList.add('dirty'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.querySelector('.pblc').textContent = on ? '✅' : '⬜'; return; }
    switch (ds.act) {
      case 'demo': ls.set('hbc-pres-demo-on', 1); api = initDemo(); return render();
      case 'plus': horizon += 60; return viewList();
      case 'logout': await api.logout(); return;
      case 'bilan': {
        const box = b.closest('#pbilan'), occ = box.dataset.occ, o = occById(occ); if (!o) return;
        const pres = {}; box.querySelectorAll('.pblr.on').forEach(x => { pres[x.dataset.bp] = 1; });
        const int = +((box.querySelector('[data-int].on') || {}).dataset || {}).int || 2;
        await api.saveSeance(occ, { date: o.date, equipe: audOf(o.equipe), int, pres, maj: Date.now() });
        // Les présences de la séance suivent le bilan : coché = présent, décoché = absent (commentaires conservés)
        const R = st.reps[occ] || {}, t = Date.now(), map = {};
        box.querySelectorAll('[data-bp]').forEach(x => { const id = x.dataset.bp, s = pres[id] ? 'p' : 'a', cur = R[id];
          if (!cur || cur.s !== s) map[id] = { s, c: (cur && cur.c) || '', t }; });
        if (Object.keys(map).length) await api.setResps(occ, map);
        const nP = Object.keys(pres).length, nA = box.querySelectorAll('[data-bp]').length - nP;
        box.classList.remove('dirty'); toast(`Bilan enregistré : ${nP} présent${nP > 1 ? 's' : ''}, ${nA} absent${nA > 1 ? 's' : ''}, séance ${INT[int].lab.toLowerCase()}`); render(); return;
      }
      case 'plan-gen': {
        const P = draft; if (!P) return;
        const o = occById(P.occ); if (!o) return;
        P.items = genPlan({ duree: P.duree, themes: P.themes, int: P.int, joueurs: P.joueurs || 12, age: ageGrp(), avoid: recentExoIds(o.date) });
        viewPlan(P.occ); setTimeout(() => { const s = document.querySelector('.plx-l'); s && s.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 50); return;
      }
      case 'plan-save': {
        const P = draft; if (!P) return;
        const o = occById(P.occ); if (!o || !o.ev) return;
        const data = { duree: P.duree, themes: P.themes, int: P.int, joueurs: +P.joueurs || 0, items: P.items.map(i => ({ id: i.id, min: i.min })), note: (P.note || '').trim(), visible: !!P.visible, maj: Date.now() };
        await api.savePlan(o.ev.id, o.date, data);
        draft = null; toast('📋 Séance enregistrée'); location.hash = 'presence-' + o.id; return;
      }
      case 'plan-del': {
        const P = draft; if (!P) return;
        const o = occById(P.occ); if (!o || !o.ev) return;
        if (!confirm('Effacer le contenu de cette séance ?')) return;
        await api.deletePlan(o.ev.id, o.date); draft = null; toast('Contenu effacé'); location.hash = 'presence-' + o.id; return;
      }
      case 'plan-share': {
        const o = occById(ds.occ), P = planOf(o); if (!P) return;
        window.open('https://wa.me/?text=' + encodeURIComponent(planText(o, P)), '_blank', 'noopener'); return;
      }
      case 'exo-del': {
        const x = st.exos[ds.id]; if (!x) return;
        if (!confirm(`Supprimer l’exercice « ${x.t} » ? Les séances qui l’utilisent afficheront « Exercice supprimé ».`)) return;
        await api.deleteExo(x.id); toast('Exercice supprimé'); location.hash = 'presence-exercices'; return;
      }
      case 'bilan-del': {
        if (!confirm('Effacer le bilan de cette séance ?')) return;
        await api.deleteSeance(b.closest('#pbilan').dataset.occ); render(); return;
      }
      case 'tr-del': {
        const x = st.treve[ds.id]; if (!x) return;
        if (!trCanDel(x)) { toast(`Plus de ${TREVE.annulMin} minutes : demande au coach de la supprimer.`); return; }
        if (!confirm(`Supprimer la séance « ${trDesc(x)} » de ${playerName(x.nom)} ?`)) return;
        await api.deleteTreve(x.id); toast('Séance supprimée'); return;
      }
      case 'mbl-fin': {
        const x = mesBlessures().find(y => y.id === ds.id); if (!x) return;
        if (!confirm('Tu es rétabli et tu reprends ? Le coach sera prévenu.')) return;
        await mblSave(x.id, { ...x, fin: today(), suivi: [...(x.suivi || []), { d: today(), txt: 'Rétabli, reprise' }] }); toast('💪 Bon retour !'); changed(); return;
      }
      case 'mbl-suivi-del': {
        const x = mesBlessures().find(y => y.id === ds.id); if (!x) return;
        await mblSave(x.id, { ...x, suivi: (x.suivi || []).filter((_, i) => i !== +ds.i) }); changed(); return;
      }
      case 'bl-fin': {
        const x = st.blessures[ds.id]; if (!x) return;
        await api.saveBlessure(x.id, { ...x, fin: today(), maj: Date.now() }); toast(`${playerName(x.nom)} est de retour`); return;
      }
      case 'bl-del': {
        const id = b.closest('#pbform').dataset.id, x = st.blessures[id];
        if (!confirm(`Supprimer définitivement la blessure « ${x.nature} » de ${playerName(x.nom)} ?`)) return;
        b.closest('#pbform').remove(); await api.deleteBlessure(id); location.hash = 'presence-blessures'; return;
      }
      case 'bl-suivi-del': {
        const f = b.closest('#pbform'), x = st.blessures[f.dataset.id]; if (!x) return;
        const suivi = (x.suivi || []).filter((_, i) => i !== +ds.i);
        await api.saveBlessure(x.id, { ...x, suivi, maj: Date.now() }); f.remove(); viewBlessureForm(x.id); return;
      }
      case 'com': {
        const occ = ds.occ, att = absAttente === occ, cur = att ? { s: 'a' } : (st.reps[occ] || {})[moi()], c = document.getElementById('pcom').value.trim();
        if (!cur) { toast('Choisis d’abord Présent, Incertain ou Absent.'); return; }
        if (cur.s === 'a' && raisonOblig(moi()) && !raisonOk(c)) { toast('La raison de l’absence doit contenir des mots.'); document.getElementById('pcom').focus(); return; }
        absAttente = null;
        await api.setResp(occ, moi(), { ...cur, c, t: Date.now() }); if (att) { document.activeElement.blur(); toast('Absence enregistrée'); render(); return; } document.activeElement.blur(); toast('Commentaire enregistré'); render(); return;
      }
      case 'annuler': {
        const e = st.events[ds.eid], ex = { ...(e.exceptions || {}) }, x = { ...(ex[ds.date] || {}) };
        x.annule = !x.annule; if (!x.annule) delete x.annule;
        if (Object.keys(x).length) ex[ds.date] = x; else delete ex[ds.date];
        await api.saveEvent(e.id, { ...e, exceptions: ex }); return;
      }
      case 'reset-exc': {
        const o = occById(ds.occ), e = st.events[o.ev.id], ex = { ...(e.exceptions || {}) }, x = ex[o.date] && ex[o.date].annule ? { annule: true } : null;
        if (x) ex[o.date] = x; else delete ex[o.date];
        await api.saveEvent(e.id, { ...e, exceptions: ex }); location.hash = 'presence-' + o.id; return;
      }
      case 'supprimer': {
        const e = st.events[ds.eid];
        if (!confirm(`Supprimer « ${e.titre || TYPES[e.type].lab} »${e.recur ? ' et toutes ses séances' : ''} ? Cette action est définitive.`)) return;
        await api.deleteEvent(e.id); location.hash = 'presentiel'; return;
      }
    }
  } catch (err) { toast(err); }
});
document.addEventListener('change', ev => {
  const f = ev.target.closest('#pform'); if (!f || ev.target.name !== 'recur') return;
  f.querySelector('.pf-one').hidden = ev.target.checked; f.querySelector('.pf-rec').hidden = !ev.target.checked;
});
// Préparation de séance : champs gardés dans le brouillon sans redessiner (la saisie n'est pas interrompue)
document.addEventListener('input', ev => {
  const t = ev.target;
  if (draft && t.id === 'pl-joueurs') draft.joueurs = Math.max(0, Math.min(40, +t.value || 0));
  else if (draft && t.id === 'pl-note') draft.note = t.value;
  else if (t.id === 'pxsearch') { const q = t.value.trim().toLowerCase(); document.querySelectorAll('.pmrow[data-q]').forEach(r => { r.hidden = q && !r.dataset.q.includes(q); }); }
});
document.addEventListener('change', ev => {
  const t = ev.target; if (!draft) return;
  if (t.id === 'pl-vis') draft.visible = t.checked;
  else if (t.id === 'pl-add' && t.value) { const x = exoById(t.value); if (!x) return; const y = scrollY;
    draft.items.push({ id: x.id, min: Math.round((x.d[0] + x.d[1]) / 2 / 5) * 5 || 5 }); viewPlan(draft.occ); window.scrollTo(0, y); }
});
// En quittant la préparation (ailleurs que vers le détail d'un exercice), le brouillon non enregistré est abandonné
addEventListener('hashchange', () => { if (draft && !/^#presence-(plan|exo)-/.test(location.hash)) draft = null; });
document.addEventListener('input', ev => {
  if (ev.target.id !== 'psearch') return;
  const q = ev.target.value.trim().toLowerCase();
  document.querySelectorAll('.pmrow[data-q]').forEach(r => { r.hidden = q && !r.dataset.q.includes(q); });
});
document.addEventListener('submit', async ev => {
  const f = ev.target; if (!['pform', 'plogin', 'pjform', 'pbform', 'ptform', 'pmbform', 'pxform'].includes(f.id) && !f.dataset.mbl) return;
  ev.preventDefault();
  const F = new FormData(f), g = k => String(F.get(k) || '').trim(), btn = f.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    if (f.id === 'ptform') {
      const j = moiJ(); if (!j) { location.hash = 'presence-moi'; return; }
      const cat = g('cat') === 'renfo' ? 'renfo' : 'sortie', date = g('date'), duree = Math.round(+g('duree').replace(',', '.'));
      const dist = cat === 'renfo' ? 0 : Math.round((+g('dist').replace(',', '.') || 0) * 10) / 10, lien = g('lien');
      if (!date || date < TREVE.debut || date > TREVE.fin) { toast(`La date doit être comprise ${trPeriode()}.`); return; }
      if (date > today()) { toast('Cette date est dans le futur.'); return; }
      if (!(duree >= 5 && duree <= 600)) { toast('Indique une durée entre 5 et 600 minutes.'); return; }
      if (!(dist >= 0 && dist <= 300)) { toast('Distance trop grande.'); return; }
      if (lien && !/^https:\/\/([\w-]+\.)?strava\.(com|app\.link)\//i.test(lien)) { toast('Le lien doit être un lien Strava (https://www.strava.com/…).'); return; }
      const circuit = +(f.querySelector('[name=circuit]:checked') || {}).value || 0;
      if (cat === 'renfo' && !circuit) { toast('Choisis le circuit que tu as fait (1, 2 ou 3).'); return; }
      const sport = cat === 'renfo' ? 'renfo' : (SPORTS[g('sport')] ? g('sport') : 'autre');
      const x = { pid: j.id, nom: j.nom, cat, sport, duree, dist, lien: lien.slice(0, 290), date };
      if (circuit) x.circuit = circuit;
      // Règles Firebase pas encore mises à jour (champ « circuit » refusé) : la séance est enregistrée sans le numéro
      try { await api.addTreve(x); } catch (err) { if (!circuit || !/permission/i.test(String(err && (err.code || err.message)))) throw err; delete x.circuit; await api.addTreve(x); }
      f.remove(); toast(cat === 'renfo' ? `💪 Circuit ${circuit} enregistré, bravo !` : `${SPORTS[sport][0]} Sortie enregistrée, bravo !`);
      location.hash = 'accueil'; return;
    }
    // Coach : exercice de la bibliothèque créé ou modifié
    if (f.id === 'pxform') {
      const ages = F.getAll('ages').filter(a => AGES[a]);
      if (!ages.length) { toast('Coche au moins une catégorie d’âge.'); return; }
      let d0 = Math.round(+g('dmin') || 10), d1 = Math.round(+g('dmax') || d0); if (d1 < d0) [d0, d1] = [d1, d0];
      const lines = k => g(k).split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 12);
      const id = f.dataset.id || 'x' + Date.now().toString(36);
      const data = { t: g('t'), cat: CATS[g('cat')] ? g('cat') : 'manip', niv: [1, 2, 3].includes(+g('niv')) ? +g('niv') : 2, ages,
        d: [Math.max(3, d0), Math.min(60, d1)], j: Math.max(1, Math.min(20, Math.round(+g('j') || 1))), int: [1, 2, 3].includes(+g('int')) ? +g('int') : 2,
        mat: g('mat'), but: g('but'), desc: g('desc'), cons: lines('cons'), var: lines('var'), maj: Date.now() };
      await api.saveExo(id, data);
      f.remove(); toast(f.dataset.id ? 'Exercice modifié' : 'Exercice ajouté à la bibliothèque'); location.hash = 'presence-exo-' + id; return;
    }
    if (f.id === 'plogin') { await api.login(g('email'), String(F.get('pass') || '')); location.hash = 'presentiel'; return; }
    // Joueur : nouveau point d'évolution de sa blessure (depuis Mon espace)
    if (f.dataset.mbl) {
      const x = mesBlessures().find(y => y.id === f.dataset.mbl), txt = g('stxt'); if (!x || !txt) return;
      await mblSave(x.id, { ...x, suivi: [...(x.suivi || []), { d: today(), txt: txt.slice(0, 160) }] }); toast('Évolution enregistrée, le coach la voit'); changed(); return;
    }
    // Joueur : déclaration ou modification de sa blessure
    if (f.id === 'pmbform') {
      const j = moiJ(); if (!j) return;
      const id = f.dataset.id || newBlId(), old = f.dataset.id ? mesBlessures().find(y => y.id === id) : null;
      const debut = g('debut'), retour = g('retour'), fin = g('fin');
      if (!g('nature')) { toast('Indique ta blessure.'); return; }
      if (!debut || debut > today()) { toast('Indique la date de ta blessure (pas dans le futur).'); return; }
      if (retour && retour < debut) { toast('Le retour prévu est avant la blessure.'); return; }
      if (fin && fin < debut) { toast('Le retour effectif est avant la blessure.'); return; }
      await mblSave(id, { ...(old || {}), pid: j.id, nom: j.nom, equipe: (old && old.equipe) || grpKey(), nature: g('nature'), debut, retour, fin, notes: g('notes'), suivi: (old && old.suivi) || [] });
      f.remove(); toast(old ? 'Blessure mise à jour' : '🩹 Blessure déclarée, le coach est prévenu. Bon rétablissement !'); location.hash = 'presence-espace'; return;
    }
    if (f.id === 'pbform') {
      const id = f.dataset.id || null, old = id ? st.blessures[id] : null, pid = g('pid');
      const j = roster().find(x => x.id === pid) || (old && old.pid === pid ? { nom: old.nom } : null);
      if (!j) { toast('Choisis le joueur.'); return; }
      const debut = g('debut'), retour = g('retour'), fin = g('fin');
      if (!debut) { toast('Indique la date de la blessure.'); return; }
      if (retour && retour < debut) { toast('Le retour prévu est avant la blessure.'); return; }
      if (fin && fin < debut) { toast('Le retour effectif est avant la blessure.'); return; }
      const suivi = ((old && old.suivi) || []).slice();
      if (g('stxt')) suivi.push({ d: g('sd') || today(), txt: g('stxt') });
      const data = { pid, nom: j.nom, equipe: (old && old.equipe) || grpKey(), nature: g('nature'), debut, retour, fin, notes: g('notes'), suivi, maj: Date.now(), par: old && old.par };
      await api.saveBlessure(id, data);
      f.remove(); toast(id ? 'Blessure mise à jour' : `Blessure de ${playerName(j.nom)} enregistrée`); location.hash = 'presence-blessures'; return;
    }
    if (f.id === 'pjform') {
      const nom = g('nom').replace(/\s+/g, ' '); if (!nom) return;
      await api.saveJoueur(slug(nom), { nom, num: g('num') || null, equipe: g('equipe') || '1', masque: false }); f.reset(); toast('Joueur ajouté'); viewJoueurs(); return;
    }
    if (f.dataset.exc) {
      const o = occById(f.dataset.exc), e = st.events[o.ev.id], ex = { ...(e.exceptions || {}) }, x = { ...(ex[o.date] || {}) };
      ['heure', 'rdv', 'lieu', 'note'].forEach(k => { const val = g(k); if (val !== String(e[k] || '')) x[k] = val; else delete x[k]; });
      if (Object.keys(x).length) ex[o.date] = x; else delete ex[o.date];
      await api.saveEvent(e.id, { ...e, exceptions: ex });
      f.remove(); location.hash = 'presence-' + o.id; return;
    }
    const eid = f.dataset.eid || null, old = eid ? st.events[eid] : null, type = f.dataset.type;
    const data = { type, equipe: audOf(g('equipe')), titre: g('titre') || TYPES[type].lab, heure: g('heure'), rdv: g('rdv'), lieu: g('lieu'), adresse: g('adresse'), note: g('note'), maj: Date.now() };
    if (F.get('recur')) {
      const jours = F.getAll('jours').map(Number), debut = g('debut'), fin = g('fin');
      if (!jours.length) { toast('Choisis au moins un jour de la semaine.'); return; }
      if (!debut || !fin || fin < debut) { toast('Vérifie les dates de début et de fin.'); return; }
      if (fin > addDays(debut, 400)) { toast('Une série ne peut pas dépasser 13 mois.'); return; }
      data.recur = { jours, debut, fin }; data.exceptions = (old && old.exceptions) || {};
    } else {
      data.date = g('date'); if (!data.date) { toast('Choisis une date.'); return; }
    }
    if (old && old.bilans) data.bilans = old.bilans;   // ne pas perdre les bilans de séance en modifiant l'événement
    if (old && old.plans) data.plans = old.plans;      // ni le contenu des séances préparées
    const id = await api.saveEvent(eid, data);
    f.remove(); toast(eid ? 'Modifications enregistrées' : 'Événement créé');
    location.hash = data.recur ? 'presentiel' : 'presence-' + id;
  } catch (err) { toast(err); }
  finally { if (btn.isConnected) btn.disabled = false; }
});

/* ---------- Démarrage ---------- */
// Bilans de séance lus par index.html pour la fatigue : [{ date:'AAAA-MM-JJ', equipe, int:1|2|3, pres:{ idJoueur:1 } }]
window.PRES = { route: render, isCoach: () => isCoach(), seances: () => Object.entries(seancesAll()).map(([id, s]) => ({ id, ...s })),
  // Blessures (vide si le coach n'est pas connecté) et données de l'équipe 1 (brûlage) pour index.html
  blessures: () => blAll(), data1: () => DATA['1'] || null,
  // Encart du défi de la trêve sur l'accueil (seniors)
  treveHome: () => { try { return treveHome(); } catch (e) { console.warn('treve :', e); return ''; } },
  espaceHome: () => { try { return espaceHome(); } catch (e) { return ''; } } };
trRefreshHome();   // encart de la trêve affiché dès le chargement (séances mémorisées), sans attendre le reste
(async () => {
  // Copie des données des équipes gardée par le téléphone (service worker) : encarts affichés sans attendre le réseau
  if ('caches' in window) await Promise.all(Object.entries(EQS).map(([q, f]) => caches.match(new URL(f, location.href).href)
    .then(r => (r ? r.json() : null)).then(j => { if (j && DATA[q] === undefined) DATA[q] = j; }).catch(() => {})))
    .then(() => { if (inPres()) render(); else trRefreshHome(); }).catch(() => {});
  // Données FFHandball des équipes (matchs et joueurs des feuilles de match) et connexion Firebase en parallèle
  const data =Promise.all(Object.entries(EQS).map(([q, f]) => fetch(f + '?t=' + Date.now(), { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null)).then(j => { DATA[q] = j; }).catch(() => { DATA[q] = null; })))
    .then(() => { RC = null; LM = {}; try { window.refreshNameFlags && window.refreshNameFlags(); } catch (e) {} });
  const conn = (async () => {
    try {
      if (firebaseConfig) api = await initFirebase();
      else if (ls.get('hbc-pres-demo-on')) api = initDemo();
      if (api) mblIds().forEach(id => api.watchBl(id));   // blessures déclarées depuis ce téléphone, suivies en direct
    } catch (e) { st.err = 'Connexion à Firebase impossible : ' + (e.message || e); }
    if (!inPres()) trRefreshHome();
  })();
  await Promise.all([data, conn]);
  if (inPres()) render(); else trRefreshHome();
})();
