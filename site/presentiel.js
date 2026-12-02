// Onglet Présentiel commun aux deux équipes : entraînements récurrents, matchs (championnat des équipes 1 et 2
// importés automatiquement) et événements uniques, avec les réponses des joueurs en temps réel.
// Chaque événement vise l'équipe 1, l'équipe 2 ou les deux ('tous') ; chaque joueur appartient à une ou deux équipes.
// Données partagées dans Firebase (Firestore + connexion coach). Sans configuration : mode démo stocké sur l'appareil.
// Utilise les fonctions globales de index.html : D, $, esc, cap, team, shortName, playerName, slug, squad, venue, travel, hhmm, kpi.
// Les données des deux équipes sont chargées ici (data.json, data-2.json) ; withData() prête temporairement l'une
// d'elles aux fonctions globales qui lisent D.
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const TZ = 'Europe/Paris';
const TYPES = { entrainement: { lab: 'Entraînement' }, match: { lab: 'Match' }, evenement: { lab: 'Événement' } };
const JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];          // index = getUTCDay()
const ORDRE_JOURS = [1, 2, 3, 4, 5, 6, 0];
const ST = { p: { lab: 'Présent', ico: '✅' }, i: { lab: 'Incertain', ico: '❔' }, a: { lab: 'Absent', ico: '❌' } };

const st = { events: {}, joueurs: {}, reps: {}, user: null, ready: { e: false, j: false, r: false }, mode: null, err: null };
let api = null, filtre = 'tous', feq = 'auto', passes = false, horizon = 60, formType = 'entrainement', lastHash = '';
const EQS = { '1': 'data.json', '2': 'data-2.json' };
const DATA = {};                      // données FFHandball de chaque équipe
let RC = null, LM = null;             // caches : effectif, matchs FFHandball
const eqLab = q => (q === 'tous' ? 'Club' : 'Éq. ' + q);
const eqLong = q => (q === 'tous' ? 'Les deux équipes' : 'Équipe ' + q);
function withData(q, fn) {
  const prev = D; D = DATA[q];
  try { return fn(); } finally { D = prev; }
}

/* ---------- Petits outils ---------- */
const ls = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const moi = () => ls.get('hbc-moi');
const estJoueur = () => { const m = moi(); return !!m && m !== '-'; };
const isReady = () => st.ready.e && st.ready.j && st.ready.r;
const isCoach = () => !!st.user;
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
  if (/permission/i.test(txt)) txt = "Action refusée : il faut être connecté comme coach.";
  else if (/invalid-credential|wrong-password|user-not-found|invalid-email/i.test(txt)) txt = 'E-mail ou mot de passe incorrect.';
  else if (/too-many-requests/i.test(txt)) txt = 'Trop d’essais, réessaie dans quelques minutes.';
  else if (/network|unavailable/i.test(txt)) txt = 'Pas de connexion internet.';
  const el = document.createElement('div'); el.className = 'ptoast'; el.textContent = txt;
  document.body.appendChild(el); setTimeout(() => el.remove(), 3500);
}

/* ---------- Stockage : Firebase ou démo locale ---------- */
async function initFirebase() {
  st.mode = 'firebase';
  const [A, F, U] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-firestore.js'), import(SDK + 'firebase-auth.js')]);
  const app = A.initializeApp(firebaseConfig), db = F.getFirestore(app), auth = U.getAuth(app);
  const fail = e => { st.err = e.message || String(e); changed(); };
  F.onSnapshot(F.collection(db, 'events'), q => { const o = {}; q.forEach(d => { o[d.id] = { ...d.data(), id: d.id }; }); st.events = o; st.ready.e = true; changed(); }, fail);
  F.onSnapshot(F.collection(db, 'joueurs'), q => { const o = {}; q.forEach(d => { o[d.id] = d.data(); }); st.joueurs = o; st.ready.j = true; changed(); }, fail);
  F.onSnapshot(F.collection(db, 'reponses'), q => { const o = {}; q.forEach(d => { o[d.id] = d.data().r || {}; }); st.reps = o; st.ready.r = true; changed(); }, fail);
  U.onAuthStateChanged(auth, u => { st.user = u ? { email: u.email } : null; changed(); });
  const clean = o => JSON.parse(JSON.stringify(o));
  return {
    saveEvent: async (id, data) => {
      data = clean(data); delete data.id;
      if (id) { await F.setDoc(F.doc(db, 'events', id), data); return id; }
      return (await F.addDoc(F.collection(db, 'events'), data)).id;
    },
    deleteEvent: id => F.deleteDoc(F.doc(db, 'events', id)),
    setResp: (occ, pid, v) => F.setDoc(F.doc(db, 'reponses', occ), { r: { [pid]: v } }, { merge: true }),
    clearResp: (occ, pid) => F.updateDoc(F.doc(db, 'reponses', occ), new F.FieldPath('r', pid), F.deleteField()),
    saveJoueur: (id, data) => F.setDoc(F.doc(db, 'joueurs', id), clean(data), { merge: true }),
    login: (e, p) => U.signInWithEmailAndPassword(auth, e, p),
    logout: () => U.signOut(auth)
  };
}
function initDemo() {
  st.mode = 'demo';
  const db = ls.get('hbc-pres-demo', { events: {}, joueurs: {}, reps: {} });
  const sync = () => { st.events = JSON.parse(JSON.stringify(db.events)); st.joueurs = JSON.parse(JSON.stringify(db.joueurs)); st.reps = JSON.parse(JSON.stringify(db.reps)); st.ready = { e: true, j: true, r: true }; changed(); };
  const save = () => { ls.set('hbc-pres-demo', db); sync(); };
  st.user = ls.get('hbc-pres-demo-coach') ? { email: 'coach (démo)' } : null;
  sync();
  return {
    saveEvent: async (id, data) => { id = id || 'e' + Date.now().toString(36); db.events[id] = { ...JSON.parse(JSON.stringify(data)), id }; save(); return id; },
    deleteEvent: async id => { delete db.events[id]; save(); },
    setResp: async (occ, pid, v) => { (db.reps[occ] = db.reps[occ] || {})[pid] = v; save(); },
    clearResp: async (occ, pid) => { if (db.reps[occ]) delete db.reps[occ][pid]; save(); },
    saveJoueur: async (id, data) => { db.joueurs[id] = { ...(db.joueurs[id] || {}), ...data }; save(); },
    login: async () => { ls.set('hbc-pres-demo-coach', 1); st.user = { email: 'coach (démo)' }; changed(); },
    logout: async () => { ls.set('hbc-pres-demo-coach', 0); st.user = null; changed(); }
  };
}

/* ---------- Effectif : joueurs des feuilles de match des deux équipes + ajouts du coach ---------- */
// Chaque joueur : { id, nom, num, eqs: ['1'] | ['2'] | ['1','2'], fdm, masque }
function rosterAll() {
  if (RC && RC.j === st.joueurs) return RC.v;
  const base = {};
  Object.keys(EQS).forEach(q => {
    if (!DATA[q]) return;
    let list = []; try { list = withData(q, () => squad().list); } catch (e) {}
    list.forEach(p => {
      const id = slug(p.nom), b = base[id] || (base[id] = { id, nom: p.nom, num: p.num, gk: p.gk, fdm: true, eqs: [] });
      if (!b.eqs.includes(q)) b.eqs.push(q);
      if (q === '1' && p.num) b.num = p.num;
    });
  });
  Object.entries(st.joueurs).forEach(([id, j]) => {
    const b = base[id] || (base[id] = { id, eqs: [] });
    if (j.nom) b.nom = j.nom; if (j.num) b.num = j.num; b.masque = !!j.masque;
    const add = j.equipe === 'tous' ? ['1', '2'] : j.equipe ? [j.equipe] : (b.fdm ? [] : ['1']);
    add.forEach(q => { if (!b.eqs.includes(q)) b.eqs.push(q); });
    if (!b.nom) b.nom = id;
  });
  Object.values(base).forEach(b => b.eqs.sort());
  const v = Object.values(base).sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'));
  RC = { j: st.joueurs, v };
  return v;
}
const roster = () => rosterAll().filter(j => !j.masque);
const nomDe = id => { const j = rosterAll().find(x => x.id === id); return j ? playerName(j.nom) : id; };
const moiJ = () => (estJoueur() ? rosterAll().find(x => x.id === moi()) : null);
const eqTags = j => j.eqs.map(q => `<span class="peq">${eqLab(q)}</span>`).join('');
// Joueurs convoqués pour une séance : ceux de l'équipe visée (ou des deux)
const concerned = o => roster().filter(j => o.equipe === 'tous' || j.eqs.includes(o.equipe));
const meConcerned = o => { const j = moiJ(); return !!j && (o.equipe === 'tous' || j.eqs.includes(o.equipe)); };

/* ---------- Occurrences : séances des séries, événements uniques, matchs FFHandball ---------- */
function lezayMatches() {
  if (LM) return LM;
  if (!dataOk()) return [];
  const out = [];
  Object.keys(EQS).forEach(q => { if (DATA[q]) withData(q, () => out.push(...teamMatches(q))); });
  return (LM = out);
}
function teamMatches(q) {
  const me = D.equipeFavorite;
  return D.matchs.filter(m => m.dom === me || m.ext === me).map(m => {
    const home = m.dom === me, adv = team(home ? m.ext : m.dom);
    let date, heure = '';
    if (m.date) { const x = new Date(m.date); date = x.toLocaleDateString('sv-SE', { timeZone: TZ }); heure = x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }); }
    else { const J = (D.journees || []).find(j => j.j === m.j); if (!J) return null; date = J.debut; }
    const V = venue(m), T = travel(m);
    const rdv = T ? (T.home ? `RDV ${hhmm(T.arr)} au gymnase` : T.dep ? `Départ ${hhmm(T.dep)} du gymnase de Lezay` : '') : '';
    return { id: 'ffhb-' + m.id, type: 'match', equipe: q, ffhb: m, date, heure, titre: `J${m.j} · ${home ? 'vs' : 'à'} ${shortName(adv.nom)}`,
      lieu: V.salle ? cap(V.salle) : '', adresse: V.adresse ? cap(V.adresse) : '', rdv, note: '', annule: false, serie: false };
  }).filter(Boolean);
}
function occurrences(from, to) {
  const out = [];
  for (const e of Object.values(st.events)) {
    const mk = (d, ex = {}) => ({ id: e.recur ? `${e.id}_${d}` : e.id, ev: e, type: TYPES[e.type] ? e.type : 'evenement', equipe: ['1', '2'].includes(e.equipe) ? e.equipe : 'tous', date: d,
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
  const e = st.events[eid]; if (!e) return null;
  const day = d || e.date; if (!day) return null;
  return occurrences(day, day).find(o => o.id === id) || null;
}
function counts(o) {
  const r = st.reps[o.id] || {}, c = { p: 0, a: 0, i: 0, n: 0 }, ids = new Set(concerned(o).map(j => j.id));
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
  const c = counts(o), r = estJoueur() ? (st.reps[o.id] || {})[moi()] : null, d = new Date(o.date + 'T12:00:00Z');
  return `<div class="pv t-${o.type} ${o.annule ? 'off' : ''}">
    <a class="pvh" href="#presence-${esc(o.id)}">
      <span class="pvd"><i>${JOURS[d.getUTCDay()]}</i><b>${d.getUTCDate()}</b><small>${d.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' })}</small></span>
      <span class="pvi"><span class="pvt"><span class="pvb">${TYPES[o.type].lab}</span><span class="peq">${eqLab(o.equipe)}</span>${o.heure ? fmtH(o.heure) : 'horaire à venir'}${o.serie ? ' · 🔁' : ''}${o.modifie ? ' · modifié' : ''}</span>
        <b class="pvn">${esc(o.titre || TYPES[o.type].lab)}</b>${o.lieu ? `<span class="note">${esc(o.lieu)}</span>` : ''}</span>
      <span class="pvc">${o.annule ? '<span class="pvx">Annulé</span>' : `<b>${c.p}</b><small>présent${c.p > 1 ? 's' : ''}</small>`}</span></a>
    ${o.annule ? '' : `<div class="pvf"><span class="pvk">✅ ${c.p} · ❔ ${c.i} · ❌ ${c.a} · <span class="note">${c.n} sans réponse</span></span>
      ${estJoueur() && !past && (meConcerned(o) || r) ? respBtns(o.id, r && r.s, 'sm') : r ? `<span class="pmy s-${r.s}">${ST[r.s].ico} ${ST[r.s].lab}</span>` : ''}</div>`}
  </div>`;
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
  setHead('Présentiel', passes ? 'Événements passés' : 'Entraînements, matchs et événements', false);
  // Filtre d'équipe : par défaut, un joueur voit ce qui le concerne ; sinon tout le club
  const fe = feq === 'auto' ? (moiJ() ? 'moi' : 'tout') : feq;
  const okEq = o => fe === 'tout' || (fe === 'moi' ? meConcerned(o) : (o.equipe === fe || o.equipe === 'tous'));
  const occ = (passes ? occurrences(addDays(t, -365), addDays(t, -1)).reverse() : occurrences(t, addDays(t, horizon))).filter(o => (filtre === 'tous' || o.type === filtre) && okEq(o));
  const months = []; occ.forEach(o => { const k = o.date.slice(0, 7); let g = months.find(x => x.k === k); if (!g) months.push(g = { k, l: [] }); g.l.push(o); });
  const chip = (k, l) => `<button type="button" class="pchip ${filtre === k ? 'on' : ''}" data-filtre="${k}">${l}</button>`;
  const echip = (k, l) => `<button type="button" class="pchip eq ${fe === k ? 'on' : ''}" data-feq="${k}">${l}</button>`;
  $('#app').innerHTML = `
  <section class="pbar">
    <a class="pme" href="#presence-moi"><span class="pmei">👤</span><span>${estJoueur() ? `Je suis <b>${esc(nomDe(moi()))}</b> ${moiJ() ? eqTags(moiJ()) : ''}` : moi() === '-' ? 'Je consulte sans répondre' : '<b>Qui es-tu ?</b> Choisis ton nom pour répondre'}</span><span class="pmeg">Changer ›</span></a>
    <div class="pchips">${moiJ() ? echip('moi', 'Pour moi') : ''}${echip('tout', 'Tout le club')}${echip('1', 'Équipe 1')}${echip('2', 'Équipe 2')}</div>
    <div class="pchips">${chip('tous', 'Tout')}${chip('entrainement', 'Entraînements')}${chip('match', 'Matchs')}${chip('evenement', 'Événements')}</div>
    <div class="pseg"><button type="button" class="${passes ? '' : 'on'}" data-passes="0">À venir</button><button type="button" class="${passes ? 'on' : ''}" data-passes="1">Passés</button></div>
  </section>
  ${coach ? `<section class="pcoach"><a class="btn court" href="#presence-nouveau">＋ Nouvel événement</a><a class="btn ghost" href="#presence-joueurs">Joueurs</a></section>` : ''}
  ${months.length ? months.map(g => `<section><h3 class="pmonth">${new Date(g.k + '-15T12:00:00Z').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h3>
    <div class="plist">${g.l.map(o => card(o, passes)).join('')}</div></section>`).join('')
    : `<div class="card"><p class="empty">${passes ? 'Aucun événement passé.' : `Rien de prévu dans les ${horizon} prochains jours.`}${coach && !passes ? ' Crée un entraînement récurrent avec « Nouvel événement ».' : ''}</p></div>`}
  ${passes ? '' : `<button type="button" class="btn ghost wide" data-act="plus">Afficher plus loin</button>`}
  <p class="pfoot"><a href="#presence-stats">📊 Statistiques de présence</a><span>·</span><a href="#presence-coach">${coach ? 'Espace coach ✓' : 'Espace coach'}</a></p>
  ${st.mode === 'demo' ? '<p class="note" style="text-align:center">Mode démo : les données restent sur cet appareil.</p>' : ''}`;
}
function viewDetail(id) {
  const o = occById(id);
  if (!o) { setHead('Présentiel', '', true); $('#app').innerHTML = '<div class="card"><p class="empty">Cet événement n’existe plus (supprimé ou modifié).</p><a class="btn ghost" href="#presentiel">Retour au présentiel</a></div>'; return; }
  const R = st.reps[o.id] || {}, mine = estJoueur() ? R[moi()] : null, past = o.date < today(), coach = isCoach();
  setHead(TYPES[o.type].lab, fmtLong(o.date), true);
  // Convoqués (équipe visée) + renforts d'une autre équipe qui ont répondu
  const groups = { p: [], i: [], a: [], n: [] }, conc = concerned(o), cids = new Set(conc.map(j => j.id));
  const people = [...conc, ...roster().filter(j => !cids.has(j.id) && R[j.id])];
  people.forEach(j => { const v = R[j.id]; (v && groups[v.s] ? groups[v.s] : groups.n).push({ j, v, renfort: !cids.has(j.id) }); });
  const q = o.adresse || o.lieu, maps = q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
  const row = (lb, vl) => vl ? `<div class="row"><span class="lb">${lb}</span><span class="vl">${vl}</span></div>` : '';
  const grp = (k, lab) => `<div class="pg s-${k}"><div class="pgh">${lab} <b>${groups[k].length}</b></div>${groups[k].length ? groups[k].map(({ j, v, renfort }) => `<div class="prow2">
      <span class="prn">${j.num ? `<i>${esc(j.num)}</i>` : ''}<span>${esc(playerName(j.nom))}${j.id === moi() ? ' <b class="pyou">moi</b>' : ''}${o.equipe === 'tous' || renfort ? ' ' + eqTags(j) : ''}${renfort ? ' <span class="note">renfort</span>' : ''}${v && v.c ? `<span class="note"> — ${esc(v.c)}</span>` : ''}</span></span>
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
    <div class="actions">${maps ? `<a class="btn" href="${maps}" target="_blank" rel="noopener">Itinéraire</a>` : ''}${o.ffhb ? `<a class="btn ghost" href="${esc(o.ffhb.url)}" target="_blank" rel="noopener">Détail FFHandball</a>` : ''}</div>
  </section>
  ${o.annule ? '' : `<section><h2>Ma réponse</h2><div class="card">${estJoueur()
    ? `<p class="note" style="margin:0 0 10px">Je réponds pour <b>${esc(nomDe(moi()))}</b>${past ? ' (événement passé)' : ''}${meConcerned(o) ? '' : ` · tu n'es pas dans l'${eqLong(o.equipe).toLowerCase()} : tu peux quand même répondre si tu viens en renfort`}</p>${respBtns(o.id, mine && mine.s, 'lg')}
       <div class="pcomr"><input id="pcom" maxlength="120" placeholder="Commentaire : blessé, en retard…" value="${esc((mine && mine.c) || '')}"><button type="button" class="btn ghost" data-act="com" data-occ="${esc(o.id)}">OK</button></div>`
    : `<a class="btn court" href="#presence-moi">Choisir mon nom pour répondre</a>`}</div></section>`}
  <section><h2>Réponses</h2><div class="card plists">${grp('p', '✅ Présents')}${grp('i', '❔ Incertains')}${grp('a', '❌ Absents')}${grp('n', '⏳ Sans réponse')}</div></section>
  ${actions}`;
}
function viewMoi() {
  setHead('Qui es-tu ?', 'Choisis ton nom une seule fois', true);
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
      <div class="actions"><a class="btn court" href="#presence-nouveau">＋ Nouvel événement</a><a class="btn ghost" href="#presence-joueurs">Joueurs</a><button type="button" class="btn ghost" data-act="logout">Se déconnecter</button></div></div></section>`;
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
      <label>Équipe<select class="pinput" name="equipe"><option value="1">Équipe 1</option><option value="2">Équipe 2</option><option value="tous">Les deux équipes</option></select></label>
      <button class="btn court wide" type="submit">Ajouter le joueur</button></form></section>
    <section><h2>Effectif (${R.filter(j => !j.masque).length})</h2><div class="card plist2">${R.map(j => `<div class="pmrow ${j.masque ? 'masked' : ''}"><span class="sqn">${esc(j.num ?? '–')}</span>
      <span>${esc(playerName(j.nom))} ${eqTags(j)}<span class="note"> · ${j.fdm ? 'feuilles de match' : 'ajouté'}${j.masque ? ' · masqué' : ''}</span></span>
      <button type="button" class="btn ghost psm" data-mask="${esc(j.id)}" data-v="${j.masque ? 0 : 1}">${j.masque ? 'Afficher' : 'Masquer'}</button></div>`).join('')}</div>
    <p class="note" style="margin-top:8px">Les joueurs vus sur les feuilles de match de l'équipe 1 ou 2 apparaissent automatiquement, avec leur(s) équipe(s). Masque ceux qui ne sont plus dans le groupe.</p></section>`;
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
    <label>Pour<select class="pinput" name="equipe">${['tous', '1', '2'].map(q => `<option value="${q}" ${((e && e.equipe) || (type === 'match' ? '1' : 'tous')) === q ? 'selected' : ''}>${eqLong(q)}</option>`).join('')}</select></label>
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
function viewStats() {
  setHead('Présence', 'Statistiques de la saison', true);
  const t = today(), occ = occurrences(addDays(t, -400), addDays(t, -1)).filter(o => !o.annule);
  const E = occ.filter(o => o.type === 'entrainement'), M = occ.filter(o => o.type === 'match');
  // Pour chaque joueur, seules comptent les séances de son équipe (ou des deux) ; un renfort présent compte en plus
  const f = (list, j) => { let p = 0, n = 0, t = 0; list.forEach(o => { const v = (st.reps[o.id] || {})[j.id], c = o.equipe === 'tous' || j.eqs.includes(o.equipe); if (c) t++; if (v) { n++; if (v.s === 'p') { p++; if (!c) t++; } } }); return { p, n, t }; };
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

/* ---------- Routeur et rafraîchissement ---------- */
function render() {
  const h = location.hash;
  if (h !== lastHash) { lastHash = h; window.scrollTo(0, 0); }
  if (!dataOk()) { $('#app').innerHTML = '<p class="empty">Chargement…</p>'; return; }
  if (!api) { if (st.err) { setHead('Présentiel', '', false); $('#app').innerHTML = `<div class="card"><p class="empty">${esc(st.err)}</p></div>`; } else viewSetup(); return; }
  if (st.err) { setHead('Présentiel', 'Erreur', false); $('#app').innerHTML = `<div class="card"><p class="empty">Impossible de lire les données du présentiel : ${esc(st.err)}</p></div>`; return; }
  if (!isReady()) { setHead('Présentiel', 'Connexion…', false); $('#app').innerHTML = '<p class="empty">Chargement du présentiel…</p>'; return; }
  let m;
  if (h === '#presentiel') return viewList();
  if (h === '#presence-moi') return viewMoi();
  if (h === '#presence-coach') return viewCoach();
  if (h === '#presence-stats') return viewStats();
  if (h === '#presence-joueurs') return viewJoueurs();
  if (h === '#presence-nouveau') return viewForm(null);
  if ((m = h.match(/^#presence-edit-(.+)$/))) return viewForm(decodeURIComponent(m[1]));
  if ((m = h.match(/^#presence-exc-(.+)$/))) return viewExc(decodeURIComponent(m[1]));
  if ((m = h.match(/^#presence-(.+)$/))) return viewDetail(decodeURIComponent(m[1]));
}
// Données reçues : on redessine, sauf pendant une saisie (pour ne pas effacer ce qui est tapé)
function changed() {
  if (!inPres()) return;
  const a = document.activeElement;
  if (a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if (document.querySelector('#pform')) return;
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
      if (cur && cur.s === ds.resp && !ds.pid) return void await api.clearResp(occ, pid);
      const box = document.getElementById('pcom');
      const c = !ds.pid && box ? box.value.trim() : (cur && cur.c) || '';
      return void await api.setResp(occ, pid, { s: ds.resp, c, t: Date.now() });
    }
    if (ds.moi) { ls.set('hbc-moi', ds.moi); location.hash = 'presentiel'; return; }
    if (ds.filtre) { filtre = ds.filtre; return viewList(); }
    if (ds.feq) { feq = ds.feq; return viewList(); }
    if (ds.passes != null) { passes = ds.passes === '1'; return viewList(); }
    if (ds.ftype) { formType = ds.ftype; return viewForm(null); }
    if (ds.mask) { await api.saveJoueur(ds.mask, { masque: ds.v === '1' }); return; }
    switch (ds.act) {
      case 'demo': ls.set('hbc-pres-demo-on', 1); api = initDemo(); return render();
      case 'plus': horizon += 60; return viewList();
      case 'logout': await api.logout(); return;
      case 'com': {
        const occ = ds.occ, cur = (st.reps[occ] || {})[moi()], c = document.getElementById('pcom').value.trim();
        if (!cur) { toast('Choisis d’abord Présent, Incertain ou Absent.'); return; }
        await api.setResp(occ, moi(), { ...cur, c, t: Date.now() }); document.activeElement.blur(); toast('Commentaire enregistré'); render(); return;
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
document.addEventListener('input', ev => {
  if (ev.target.id !== 'psearch') return;
  const q = ev.target.value.trim().toLowerCase();
  document.querySelectorAll('.pmrow[data-q]').forEach(r => { r.hidden = q && !r.dataset.q.includes(q); });
});
document.addEventListener('submit', async ev => {
  const f = ev.target; if (!['pform', 'plogin', 'pjform'].includes(f.id)) return;
  ev.preventDefault();
  const F = new FormData(f), g = k => String(F.get(k) || '').trim(), btn = f.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    if (f.id === 'plogin') { await api.login(g('email'), String(F.get('pass') || '')); location.hash = 'presentiel'; return; }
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
    const data = { type, equipe: g('equipe') || 'tous', titre: g('titre') || TYPES[type].lab, heure: g('heure'), rdv: g('rdv'), lieu: g('lieu'), adresse: g('adresse'), note: g('note'), maj: Date.now() };
    if (F.get('recur')) {
      const jours = F.getAll('jours').map(Number), debut = g('debut'), fin = g('fin');
      if (!jours.length) { toast('Choisis au moins un jour de la semaine.'); return; }
      if (!debut || !fin || fin < debut) { toast('Vérifie les dates de début et de fin.'); return; }
      if (fin > addDays(debut, 400)) { toast('Une série ne peut pas dépasser 13 mois.'); return; }
      data.recur = { jours, debut, fin }; data.exceptions = (old && old.exceptions) || {};
    } else {
      data.date = g('date'); if (!data.date) { toast('Choisis une date.'); return; }
    }
    const id = await api.saveEvent(eid, data);
    f.remove(); toast(eid ? 'Modifications enregistrées' : 'Événement créé');
    location.hash = data.recur ? 'presentiel' : 'presence-' + id;
  } catch (err) { toast(err); }
  finally { if (btn.isConnected) btn.disabled = false; }
});

/* ---------- Démarrage ---------- */
window.PRES = { route: render };
(async () => {
  // Données FFHandball des deux équipes (matchs et joueurs des feuilles de match)
  await Promise.all(Object.entries(EQS).map(([q, f]) => fetch(f + '?t=' + Date.now(), { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null)).then(j => { DATA[q] = j; }).catch(() => { DATA[q] = null; })));
  RC = null; LM = null;
  try {
    if (firebaseConfig) api = await initFirebase();
    else if (ls.get('hbc-pres-demo-on')) api = initDemo();
  } catch (e) { st.err = 'Connexion à Firebase impossible : ' + (e.message || e); }
  if (inPres()) render();
})();
