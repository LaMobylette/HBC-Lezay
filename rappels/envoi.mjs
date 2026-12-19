// Rappels push du présentiel, envoyés chaque soir vers 18h (heure de Paris) par GitHub Actions (.github/workflows/rappels.yml).
//  - Joueur abonné : la veille d'un match de son équipe (s'il n'a pas dit « absent »),
//    et pour les entraînements, matchs et événements des 2 prochains jours auxquels il n'a pas encore répondu.
//    Un seul message par jour au maximum.
//  - Coach abonné : le point des réponses pour les rendez-vous du lendemain.
// Lit Firestore avec un compte de service (secret GitHub FIREBASE_SA) et les données FFHandball de site/data*.json.
// Options : --test (envoie même si déjà fait aujourd'hui), --sec (simulation : affiche les messages sans rien envoyer),
//           --essai (envoie une notification d'essai à chaque téléphone abonné, sans toucher aux rappels du soir),
//           --auto (passage programmé : envoie les messages du coach en attente, et les rappels du soir au premier passage après 18h).
// Messages du coach : collection « annonces » (Espace coach > Notifications), envoyés au premier passage après leur heure.
// Textes des rappels : document config/rappels_<groupe> (seniors, 3, 4), sinon les textes d'origine (TXT_DEF).
// Le dépôt est public : les journaux n'affichent jamais de nom de joueur (abonnés numérotés #1, #2…).
// Le bilan sort aussi en annotation GitHub (lisible sans connexion sur la page du passage).
import fs from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const SITE = 'https://lamobylette.github.io/HBC-Lezay/';
const TZ = 'Europe/Paris';
const ARGS = process.argv.slice(2), TEST = ARGS.includes('--test'), SEC = ARGS.includes('--sec'), ESSAI = ARGS.includes('--essai');
const AUTO = ARGS.includes('--auto');   // passage programmé : messages du coach à chaque fois, rappels du soir au premier passage entre 18h et 21h
// Bilan : annotation GitHub (visible sur la page du passage, même sans être connecté) ou simple ligne en local
const bilan = (s, warn) => console.log(process.env.GITHUB_ACTIONS ? `::${warn ? 'warning' : 'notice'} title=Rappels push::${s}` : s);
const EQS = { '1': 'data.json', '2': 'data-2.json', '3': 'data-3.json', '4': 'data-4.json' };
const AUD = { seniors: ['1', '2'], club: Object.keys(EQS) };
const audOf = a => (EQS[a] || AUD[a] ? a : 'seniors');
const audTeams = a => AUD[audOf(a)] || [a];
const grpOfTeam = q => (q === '3' || q === '4' ? q : 'seniors');
const TYPES = { entrainement: 'Entraînement', match: 'Match', evenement: 'Événement' };
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const fmtH = h => (h ? h.replace(':', 'h') : '');
const hhmm = d => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).replace(':', 'h');
const cap = w => String(w || '').toLowerCase().replace(/(^|[\s\-\/'(])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const shortName = n => cap(n).replace(/\b(Union Sportive|Handball|Territoire)\b/g, '').replace(/\bHbc\b/g, 'HBC').replace(/\bHb\b/g, 'HB').replace(/\bRt\b/g, 'RT')
  .replace(/\b([A-Z])\.([a-z])\./g, (m, a, b) => a + '.' + b.toUpperCase() + '.').replace(/\s+/g, ' ').trim();
const jourDe = (d, t) => (d === t ? 'aujourd’hui' : d === addDays(t, 1) ? 'demain' : JOURS[dow(d)]);

/* ---------- Matchs FFHandball (même calcul de rendez-vous que l'appli) ---------- */
function travel(D, q, m) {
  if (!m.date) return null;
  const me = D.equipeFavorite, home = m.dom === me;
  const I = D.infos && D.infos[m.id], V = I && I.salle ? I : (D.salles && D.salles[m.dom]) || {}, O = D.salles && D.salles[me];
  const avance = q === '1' ? (home ? 75 : 90) : 60, ko = new Date(m.date), arr = new Date(ko.getTime() - avance * 6e4);
  if (home) return `RDV ${hhmm(arr)} au gymnase`;
  if (!O || !O.lat || !V.lat) return `Arrivée ${hhmm(arr)} sur place`;
  const R = 6371, rad = x => x * Math.PI / 180, la1 = rad(+O.lat), la2 = rad(+V.lat), dla = la2 - la1, dlo = rad(+V.lng - +O.lng);
  const km = Math.round(2 * R * Math.asin(Math.sqrt(Math.sin(dla / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dlo / 2) ** 2)) * 1.3);
  const mins = Math.ceil((km / 70 * 60 + 10) / 5) * 5;
  return `Départ ${hhmm(new Date(arr.getTime() - mins * 6e4))} du gymnase de Lezay`;
}
function ffhbMatches() {
  const out = [];
  for (const [q, f] of Object.entries(EQS)) {
    let D; try { D = JSON.parse(fs.readFileSync(new URL('../site/' + f, import.meta.url), 'utf8')); } catch (e) { continue; }
    const me = D.equipeFavorite, cup = (D.coupe && D.coupe.matchs) || [], cupMot = D.coupe ? String(D.coupe.nom).split(' ')[0] : '';
    for (const m of [...D.matchs.filter(x => x.dom === me || x.ext === me), ...cup]) {
      if (m.sd != null || !m.date) continue;
      const home = m.dom === me, adv = home ? m.extNom : m.domNom;
      const x = new Date(m.date);
      out.push({ id: 'ffhb-' + m.id, type: 'match', equipe: q, date: x.toLocaleDateString('sv-SE', { timeZone: TZ }),
        heure: x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }),
        titre: `${m.coupe ? (m.tour ? cupMot + ' · ' + m.tour : cupMot) : 'J' + m.j} ${home ? 'vs' : 'à'} ${shortName(adv)}`, rdv: travel(D, q, m) || '' });
    }
  }
  return out;
}
/* ---------- Séances, matchs ajoutés et événements du présentiel ---------- */
function eventOccurrences(events, from, to) {
  const out = [];
  for (const e of events) {
    const mk = (d, ex = {}) => ({ id: e.recur ? `${e.id}_${d}` : e.id, type: TYPES[e.type] ? e.type : 'evenement', equipe: audOf(e.equipe), date: d,
      heure: ex.heure ?? e.heure, titre: e.titre || TYPES[e.type] || 'Événement', rdv: ex.rdv ?? e.rdv ?? '', annule: !!ex.annule });
    if (e.recur) {
      const r = e.recur, a = r.debut > from ? r.debut : from, b = r.fin < to ? r.fin : to;
      for (let d = a; d <= b; d = addDays(d, 1)) if ((r.jours || []).includes(dow(d))) out.push(mk(d, (e.exceptions || {})[d]));
    } else if (e.date >= from && e.date <= to) out.push(mk(e.date));
  }
  return out.filter(o => !o.annule);
}
const occLabel = (o, t) => `${o.type === 'match' ? '🤾 ' + o.titre : o.type === 'entrainement' ? '🏋️ Entraînement' : '📌 ' + o.titre} ${jourDe(o.date, t)}${o.heure ? ' ' + fmtH(o.heure) : ''}`;

// Textes des rappels : ceux d'origine, remplaçables par le coach (Espace coach > Notifications, document config/rappels_<groupe>)
// Mots remplacés : {prenom} {match} {heure} {rdv} {liste}
const TXT_DEF = {
  match: { t: '🤾 Demain : {match}', b: 'Coup d’envoi {heure} · {rdv}' },
  relance: { t: '⏳ Tu viens ?', b: 'Réponds au présentiel : {liste}' },
  coach: { t: '📋 Réponses pour demain' }
};
const prenomDe = nom => String(nom || '').split(/\s+/).filter(w => /[a-zà-ÿ]/.test(w)).join(' ');
function fill(tpl, def, v) {
  // Mot vide ({rdv} sans rendez-vous, {prenom} inconnu) : on retire aussi le « · » ou la virgule qui l'accompagnait
  const s = String(tpl || def).replace(/\{(\w+)\}/g, (m, k) => (k in v ? (v[k] || '\u0000') : m))
    .replace(/\s*·\s*\u0000|\u0000\s*·\s*/g, '').replace(/\s*\u0000\s*,?/g, ' ')
    .replace(/[ \t]{2,}/g, ' ').replace(/ +\n|\n +/g, '\n').trim();
  return s || String(def).replace(/\{(\w+)\}/g, (m, k) => v[k] || '').trim();
}
const txtDe = (cfg, grp, k) => ({ ...TXT_DEF[k], ...(((cfg[grp] || {})[k]) || {}) });

async function main() {
  const sa = process.env.FIREBASE_SA;
  if (!sa) { bilan('Secret FIREBASE_SA absent : rappels pas encore configurés, rien à faire.', true); return; }
  initializeApp({ credential: cert(JSON.parse(sa)) });
  const db = getFirestore(), fcm = getMessaging();
  const t = today(), demain = addDays(t, 1), fin = addDays(t, 2);
  const heure = +new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', timeZone: TZ }).slice(0, 2);

  const [abQ, cfgQ, anQ] = await Promise.all([db.collection('abonnements').get(), db.collection('config').get(), db.collection('annonces').get()]);
  const abos = abQ.docs.map((d, i) => ({ id: d.id, n: i + 1, ...d.data() })).filter(a => a.token);
  const qui = a => `${a.role === 'coach' ? 'coach' : 'joueur'} #${a.n} (${a.grp === '3' ? '-15' : a.grp === '4' ? '-13' : 'seniors'})`;
  const cfg = {}; cfgQ.docs.forEach(d => { if (d.id.startsWith('rappels_')) cfg[d.id.slice(8)] = d.data(); });

  // Envoi d'une liste de messages (simulation : affichés seulement)
  const envoyer = async (msgs, tag) => {
    let ok = 0, ko = 0;
    for (const m of msgs) {
      const url = SITE + m.url;
      if (SEC) { console.log(`[${qui(m.a)}] ${m.title} | ${m.body.replace(/\n/g, ' / ')} | ${url}`); continue; }
      try {
        await fcm.send({ token: m.a.token, webpush: { headers: { Urgency: 'high', TTL: '43200' }, data: { title: m.title, body: m.body, url, tag: m.tag || tag } } });
        ok++; console.log(`Envoyé : ${qui(m.a)}`);
      } catch (e) {
        ko++;
        // Téléphone désabonné ou appli désinstallée : on oublie l'abonnement
        const oubli = /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(e.code || '');
        if (oubli) await db.collection('abonnements').doc(m.a.id).delete().catch(() => {});
        bilan(`Échec pour ${qui(m.a)} : ${e.code || e.message}${oubli ? ' (abonnement supprimé : réactiver les rappels sur ce téléphone)' : ''}`, true);
      }
    }
    return { ok, ko };
  };

  // 1) Messages du coach en attente (Espace coach > Notifications) : partent au premier passage après leur heure d'envoi
  const now = Date.now();
  for (const d of anQ.docs) {
    const an = d.data();
    if (an.statut !== 'attente' || !(an.envoi <= now)) continue;
    if (now - an.envoi > 864e5) { if (!SEC) await d.ref.update({ statut: 'expire' }); bilan('Message du coach trop ancien (plus de 24 h de retard) : pas envoyé.', true); continue; }
    const eqs = Array.isArray(an.eqs) ? an.eqs : [];
    const cibles = abos.filter(a => a.role !== 'coach' && (a.grp || 'seniors') === an.grp && (!eqs.length || (a.eqs || []).some(q => eqs.includes(q))));
    const msgs = cibles.map(a => ({ a, title: fill(an.titre, '📣 Message du coach', { prenom: prenomDe(a.nom) }), body: fill(an.texte, ' ', { prenom: prenomDe(a.nom) }), url: '#presentiel', tag: 'hbc-msg-' + d.id }));
    const r = await envoyer(msgs);
    if (!SEC) await d.ref.update({ statut: 'envoye', envoyes: r.ok, echecs: r.ko, envoyeLe: Date.now() });
    bilan(`Message du coach (${an.grp === '3' ? '-15' : an.grp === '4' ? '-13' : 'seniors'}) : ${cibles.length} téléphone(s) visé(s), ${r.ok} envoyé(s), ${r.ko} échec(s).`, r.ko > 0 || !cibles.length);
  }

  // 2) Rappels du soir : à 18h (passages automatiques), ou à la demande (lancement à la main)
  // GitHub espace les passages programmés (souvent 40 à 100 min, pas 10) : on accepte tout passage de 18h à 21h, le journal rappels/<date> évite les doublons
  if (AUTO && (heure < 18 || heure > 21)) return;
  const logRef = db.collection('rappels').doc(t);
  if (!TEST && !SEC && !ESSAI && (await logRef.get()).exists) { if (!AUTO) bilan(`Rappels du ${t} déjà envoyés.`); return; }

  const [evQ, repQ] = await Promise.all([db.collection('events').get(), db.collection('reponses').get()]);
  const reps = {}; repQ.docs.forEach(d => { reps[d.id] = d.data().r || {}; });
  const occs = [...eventOccurrences(evQ.docs.map(d => ({ id: d.id, ...d.data() })), demain, fin), ...ffhbMatches().filter(o => o.date >= demain && o.date <= fin)]
    .sort((a, b) => (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')));
  console.log(`${abos.length} abonnement(s), ${occs.length} rendez-vous du ${demain} au ${fin}.`);

  const msgs = [];
  if (ESSAI) for (const a of abos) msgs.push({ a, title: '🔔 Essai des rappels HBC Lezay',
    body: a.role === 'coach' ? 'Ça marche ! Chaque soir vers 18h : le point des réponses du lendemain.' : 'Ça marche ! Tu recevras les rappels vers 18h la veille des matchs et quand tu n’as pas répondu.', url: '#presence-espace', tag: 'hbc-essai' });
  for (const a of ESSAI ? [] : abos) {
    const grp = a.grp || 'seniors', eqs = Array.isArray(a.eqs) ? a.eqs : [];
    const mine = occs.filter(o => audTeams(o.equipe).some(q => grpOfTeam(q) === grp));   // rendez-vous du présentiel de l'abonné
    if (a.role === 'coach') {
      const L = mine.filter(o => o.date === demain);
      if (!L.length) continue;
      const lignes = L.map(o => { const r = Object.values(reps[o.id] || {}), n = s => r.filter(x => x && x.s === s).length;
        return `${occLabel(o, t)} : ✅ ${n('p')} · ❔ ${n('i')} · ❌ ${n('a')}`; });
      msgs.push({ a, title: fill(txtDe(cfg, grp, 'coach').t, TXT_DEF.coach.t, {}), body: lignes.join('\n'), url: L.length === 1 ? '#presence-' + L[0].id : '#presentiel' });
      continue;
    }
    if (!a.pid) continue;
    const pourMoi = mine.filter(o => audTeams(o.equipe).some(q => eqs.includes(q)));
    const rep = o => (reps[o.id] || {})[a.pid];
    const match = pourMoi.find(o => o.type === 'match' && o.date === demain && !(rep(o) && rep(o).s === 'a'));
    const sansRep = pourMoi.filter(o => !rep(o) && o !== match);
    const liste = sansRep.map(o => occLabel(o, t)).join(', '), prenom = prenomDe(a.nom);
    if (match) {
      const T = txtDe(cfg, grp, 'match'), v = { prenom, match: match.titre, heure: fmtH(match.heure), rdv: match.rdv || '', liste };
      const extra = sansRep.length && !/\{liste\}/.test(T.t + T.b) ? `\nTu n'as pas encore répondu : ${liste}` : (!rep(match) ? '\nDis au coach si tu viens.' : '');
      msgs.push({ a, title: fill(T.t, TXT_DEF.match.t, v), body: fill(T.b, TXT_DEF.match.b, v) + extra, url: '#presence-' + match.id });
    } else if (sansRep.length) {
      const T = txtDe(cfg, grp, 'relance'), v = { prenom, liste, match: '', heure: '', rdv: '' };
      msgs.push({ a, title: fill(T.t, TXT_DEF.relance.t, v), body: fill(T.b, TXT_DEF.relance.b, v), url: sansRep.length === 1 ? '#presence-' + sansRep[0].id : '#presentiel' });
    }
  }

  const { ok, ko } = await envoyer(msgs, 'hbc-' + t);
  const sans = abos.filter(a => !msgs.some(m => m.a === a)).map(qui);
  if (!SEC && !ESSAI) await logRef.set({ envoyes: ok, echecs: ko, quand: new Date().toISOString() });
  bilan(`${ESSAI ? 'Essai' : SEC ? 'Simulation (rien envoyé)' : 'Rappels'} : ${abos.length} téléphone(s) abonné(s), ${occs.length} rendez-vous du ${demain} au ${fin}, `
    + `${msgs.length} message(s) préparé(s), ${ok} envoyé(s), ${ko} échec(s).${sans.length ? ` Rien à rappeler pour : ${sans.join(', ')}.` : ''}`, ko > 0 || !abos.length);
}
main().catch(e => { console.error(e); process.exit(1); });