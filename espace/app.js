// Vos Racines : espace client (29/10/2026). Connexion par lien d'accès reçu par e-mail (Firebase Auth, lien généré sur HQ
// et envoyé par l'archiviste), arbres en lecture selon le compte, menu administrateur.
import {FIREBASE, EMULATEURS, CONTACT, VAPID} from './config.js';
import {oublierCouches} from './retour.js';
import {creerArbre, nomComplet} from './arbre.js';
import {ouvrirRelecture, telechargerPdf, etatLivre} from './relecture.js';
import {ouvrirOrientation, joli} from './orientation.js';
import {ouvrirSuivi} from './suivi.js';

const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const params = new URLSearchParams(location.search);
// 01/12/2026 (go de Laurent) : commander des exemplaires reliés une fois le bon à tirer validé. Paiement sur Stripe (39 € l'unité,
// livraison en France comprise, une adresse par commande) ; HQ (tools/archiviste/exemplaires.py) relève le paiement, lance l'impression
// et écrit le suivi dans arbres/<id>.exemplaires (ville seulement).
// 01/12/2026 (Laurent : « rendre l'espace plus chaleureux et accueillant ») : où en est le livre, en cinq étapes.
const frise = m => { const L = m.livre || {}, E = m.exemplaires || [];
  const n = E.some(e => /exp/.test(e.statut || '')) || L.imprime ? 5 : m.validation ? 4 : L.etape === 'bat' ? 3 : L.etape === 'premier_jet' ? 2 : 1;
  const et = ['L’arbre généalogique', 'Le premier jet', 'Le bon à tirer', 'Validé', 'Imprimé'];
  return `<ol class="frise" aria-label="Où en est votre livre">${et.map((t, i) => `<li class="${i + 1 < n ? 'fait' : i + 1 === n ? 'ici' : ''}"${i + 1 === n ? ' aria-current="step"' : ''}><span>${t}</span></li>`).join('')}</ol>`; };
const LIEN_EXEMPLAIRES = 'https://buy.stripe.com/fZueVegCLf0a8RG1UFgYU01';
const blocExemplaires = m => { const E = m.exemplaires || [];
  return `<div class="exemplaires"><p><b>Exemplaires reliés</b> : commandez autant d’exemplaires que vous voulez, pour toute la famille. 39 € l’exemplaire, livraison en France métropolitaine comprise, en deux à trois semaines. Les exemplaires d’une même commande partent à la même adresse : pour en envoyer directement à plusieurs proches, passez une commande par adresse.</p>
    <button class="btn btn-1" data-exemplaires="${esc(m.id)}">Commander des exemplaires</button>
    ${E.length ? `<ul class="ex-liste">${E.map(e => `<li>${esc(dateFr(e.quand))} : ${e.quantite} exemplaire${e.quantite > 1 ? 's' : ''} pour ${esc(e.ville || '?')}, ${esc(e.statut)}${(e.suivi || []).map(u => ` · <a href="${esc(u)}" target="_blank" rel="noopener">suivre le colis</a>`).join('')}</li>`).join('')}</ul>` : ''}</div>`; };
const DEV = params.get('dev');   // ?dev=client ou ?dev=admin : données locales (./dev/arbres), sans Firebase
const LOGO = `<a class="logo" href="./"><img src="../img/sceau-simple.svg?v=paul" alt=""><span>Vos Racines</span></a>`;
const INSTALLEE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
// 18/11/2026 : le service worker est revérifié à chaque ouverture (icônes de notification, nouvelles versions)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(r => r.update()).catch(() => {});
// 30/12/2026 (audit sur téléphone) : l'espace ignorait la taille de police choisie dans les réglages du téléphone. Elle est lue ici
// (env(preferred-text-scale), Chrome sur Android) et agrandit les textes à lire, sans toucher aux pages du livre ni à l'arbre.
function taillePolice() {
  const p = document.createElement('div'); p.style.cssText = 'position:absolute;visibility:hidden;width:calc(100px * env(preferred-text-scale, 1))'; document.body.append(p);
  const v = Math.max(1, Math.min(1.4, (+params.get('police') || p.getBoundingClientRect().width / 100 || 1))); p.remove();
  document.documentElement.style.setProperty('--police', v > 1.04 ? String(Math.round(v * 100) / 100) : '1');
  document.documentElement.classList.toggle('grande-police', v > 1.04);
}
try { taillePolice(); document.addEventListener('visibilitychange', () => { if (!document.hidden) taillePolice(); }); } catch (e) {}
const lire = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const ecrire = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };

// ---------------------------------------------------------------- source de données
// 09/11/2026 : ce qu'un lien de partage montre : les personnes et les familles de la version client, sans actes ni registre
const vivantsDe = xs => new Set(xs.flatMap(x => Object.entries(x.personnes || {}).filter(([, p]) => p.v).map(([k]) => k)));
function allege(x, viv = vivantsDe([x])) {
  const P = {};
  for (const [k, p] of Object.entries(x.personnes || {})) { const q = {...p}; delete q.ac; delete q.no; delete q.src;
    // une personne vivante : son nom et sa place dans l'arbre, rien d'autre (promesse de la page Confidentialité)
    if (q.v) { for (const c of ['na', 'ba', 'de', 'me', 'so', 'ra', 'pep']) delete q[c]; if (q.li) q.li = {niv: 'famille', pq: 'Lien connu de la famille.'}; }
    P[k] = q; }
  return {personnes: P, familles: (x.familles || []).map(f => viv.has(f.h) || viv.has(f.w) ? {...f, mar: null} : f)};
}
// 26/12/2026 (Corentin : « une page d'erreur à la première connexion, il suffit de recharger », « la page reste bloquée sur Chargement ») :
// une lecture qui échoue, ou qui ne répond pas en 25 secondes, recharge la page une fois d'elle-même ; si cela recommence dans les
// deux minutes, l'erreur remonte et s'affiche. Sans sessionStorage, pas de rechargement : il pourrait tourner en rond.
const aRecharge = () => { try { return Date.now() - (+sessionStorage.getItem('vr-recharge') || 0) < 12e4; } catch (e) { return true; } };
// 30/12/2026 (audit sur téléphone) : sans réseau, on le dit tout de suite, au lieu d'attendre 25 secondes puis de recharger
const horsLigne = () => navigator.onLine === false;
async function tenir(lecture) {
  let t;
  try { if (horsLigne()) { lecture.catch(() => {}); throw new Error('hors ligne'); } return await Promise.race([lecture, new Promise((_, ko) => { t = setTimeout(() => ko(new Error('pas de réponse')), aRecharge() ? 6e4 : 25e3); })]); }
  catch (e) {
    if (DEV || horsLigne() || aRecharge()) throw e;
    try { sessionStorage.setItem('vr-recharge', String(Date.now())); } catch (x) { throw e; }
    console.warn(e); location.reload(); return new Promise(() => {});
  } finally { clearTimeout(t); }
}
// Un navigateur refuse d'ouvrir une adresse « data: » dans un onglet (page blanche) : l'image devient une adresse « blob: », qu'il ouvre.
function enBlob(d) {
  const m = /^data:(image\/[\w.+-]+);base64,/.exec(d || ''); if (!m) return d;
  return URL.createObjectURL(new Blob([Uint8Array.from(atob(d.slice(m[0].length)), c => c.charCodeAt(0))], {type: m[1]}));
}
let S;   // {connexion, onUtilisateur, demanderLien, entrerParLien, estLien, compte, arbres, arbre, comptes, majCompte, sortir}
async function sourceFirebase() {
  const fb = await import('./vendor/firebase.js');
  const app = fb.initializeApp(FIREBASE), auth = fb.getAuth(app), db = fb.getFirestore(app);
  if (EMULATEURS) { fb.connectAuthEmulator(auth, `http://${location.hostname}:9099`, {disableWarnings: true}); fb.connectFirestoreEmulator(db, location.hostname, 8080); }
  await fb.setPersistence(auth, fb.browserLocalPersistence);
  const morceaux = async (id, quoi) => {
    const qs = await fb.getDocs(fb.collection(db, 'arbres', id, quoi));
    if (qs.empty && qs.metadata.fromCache) throw new Error('hors ligne');   // sans réseau, Firestore rend une liste vide au lieu d'une erreur
    // 02/11/2026 (chantier 3) : a_valider = recherches familiales à valider, présentes dans la version admin seulement
    const out = {personnes: {}, familles: [], actes: [], registre: {}, a_valider: [], lieux: {}};
    qs.docs.sort((a, b) => +a.id - +b.id).forEach(d => { let x = d.data(); if (typeof x.d === 'string') x = JSON.parse(x.d); Object.assign(out.personnes, x.personnes || {}); out.familles.push(...(x.familles || [])); out.actes.push(...(x.actes || [])); Object.assign(out.registre, x.registre || {}); out.a_valider.push(...(x.a_valider || [])); Object.assign(out.lieux, x.lieux || {}); });
    return out;
  };
  return {
    onUtilisateur: cb => fb.onAuthStateChanged(auth, async u => {
      if (!u) return cb(null);
      const t = await tenir(u.getIdTokenResult()).catch(() => ({claims: {}}));
      cb({email: (u.email || '').toLowerCase(), admin: !!t.claims.admin});
    }),
    demanderLien: email => fb.addDoc(fb.collection(db, 'demandes_acces'), {email, cree: fb.serverTimestamp()}),
    inscrire: (email, inscription) => fb.addDoc(fb.collection(db, 'demandes_acces'), {email, cree: fb.serverTimestamp(), inscription}),   // 17/11/2026 parcours gratuit
    estLien: (lien = location.href) => fb.isSignInWithEmailLink(auth, lien),
    entrerParLien: (email, lien = location.href) => fb.signInWithEmailLink(auth, email, lien),
    compte: async email => { const d = await fb.getDoc(fb.doc(db, 'comptes', email)); return d.exists() ? d.data() : {arbres: []}; },
    meta: async id => { const d = await fb.getDoc(fb.doc(db, 'arbres', id)); return d.exists() ? {id, ...d.data()} : null; },
    tousArbres: async () => (await fb.getDocs(fb.collection(db, 'arbres'))).docs.map(d => ({id: d.id, ...d.data()})),
    arbre: async (id, version) => { const m = await S.meta(id); return {...m, ...(await morceaux(id, version)), racine: '@1'}; },
    comptes: async () => (await fb.getDocs(fb.collection(db, 'comptes'))).docs.map(d => ({email: d.id, ...d.data()})),
    majCompte: async (email, arbres, avant) => {
      await fb.setDoc(fb.doc(db, 'comptes', email), {arbres, maj: fb.serverTimestamp()}, {merge: true});
      for (const id of arbres.filter(a => !avant.includes(a))) await fb.updateDoc(fb.doc(db, 'arbres', id), {lecteurs: fb.arrayUnion(email)});
      for (const id of avant.filter(a => !arbres.includes(a))) await fb.updateDoc(fb.doc(db, 'arbres', id), {lecteurs: fb.arrayRemove(email)});
    },
    envoyerLienA: email => fb.addDoc(fb.collection(db, 'demandes_acces'), {email, cree: fb.serverTimestamp(), par: 'admin'}),
    image: async (id, nom) => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'images', nom)); return d.exists() ? enBlob(d.data().d) : null; },
    sortir: () => fb.signOut(auth),
    // 30/10 : relecture du livre
    page: async (id, n) => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'livre', String(n))); return d.exists() ? JSON.parse(d.data().d) : null; },
    retours: async (id, email) => {
      const c = fb.collection(db, 'arbres', id, 'retours');
      const qs = await fb.getDocs(email ? fb.query(c, fb.where('auteur', '==', email)) : c);
      return qs.docs.map(d => { const x = d.data(); return {...x, id: d.id, cree: x.cree && x.cree.toDate ? x.cree.toDate().toISOString() : x.cree}; });
    },
    // 28/11/2026 (Laurent) : l'auteur modifie son commentaire tant qu'il n'est pas traité ; « modifie » date la retouche
    modifierRetour: (id, rid, texte) => fb.updateDoc(fb.doc(db, 'arbres', id, 'retours', rid), {texte, modifie: fb.serverTimestamp()}),
    ajouterRetour: async (id, r) => (await fb.addDoc(fb.collection(db, 'arbres', id, 'retours'), {...r, auteur: U.email, cree: fb.serverTimestamp(), statut: 'ouvert'})).id,
    majRetour: (id, rid, x) => fb.updateDoc(fb.doc(db, 'arbres', id, 'retours', rid), x),
    supprimerRetour: (id, rid) => fb.deleteDoc(fb.doc(db, 'arbres', id, 'retours', rid)),
    ouvrirRelecture: (id, oui) => fb.updateDoc(fb.doc(db, 'arbres', id), {relecture: !!oui}),
    // 02/11/2026 (D1) : validation du bon à tirer par le client, puis PDF téléchargeable (morceaux base64 publiés depuis HQ)
    validation: async id => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'validation', 'bat')); if (!d.exists()) return null; const x = d.data(); return {...x, quand: x.quand && x.quand.toDate ? x.quand.toDate().toISOString() : x.quand}; },
    pushConnu: async id => (await fb.getDoc(fb.doc(db, 'push', id))).exists(),
    abonnerPush: (id, sub) => fb.setDoc(fb.doc(db, 'push', id), {sub: JSON.stringify(sub), par: U.email, ua: navigator.userAgent.slice(0, 160), cree: fb.serverTimestamp()}),   // 18/11/2026
    valider: (id, version) => fb.setDoc(fb.doc(db, 'arbres', id, 'validation', 'bat'), {par: U.email, quand: fb.serverTimestamp(), version}),
    // 28/11/2026 (Lucile : pas de bouton pour dire qu'elle a fini de relire le premier jet) : « J'ai fini ma relecture » au premier jet,
    // un document par version (validation/premier_jet_V1) ; HQ lance alors la passe vers le bon à tirer sans attendre.
    finiPremierJet: async (id, version) => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'validation', 'premier_jet_' + version)); if (!d.exists()) return null; const x = d.data(); return {...x, quand: x.quand && x.quand.toDate ? x.quand.toDate().toISOString() : x.quand}; },
    // 28/11/2026 : lectures (qui ouvre quoi, jusqu'où il feuillette) ; jamais pour l'administrateur
    lu: (id, quoi, planche, planches) => { if (U.admin) return Promise.resolve(); const x = {email: U.email, derniere: fb.serverTimestamp(), vue: quoi};
      if (planche == null) x.jours = fb.arrayUnion(new Date().toISOString().slice(0, 10)); else { x.planche = planche; x.planches = planches; x.vues = fb.arrayUnion(planche); }
      // 22/12/2026 (Laurent : combien de temps un client a lu son livre) : l'heure de chaque ouverture et de chaque double page, par jour ;
      // le temps de lecture d'un jour = de la première à la dernière heure notée ce jour-là
      x.temps = {[new Date().toISOString().slice(0, 10)]: {[planche == null ? 'o' + Date.now() % 1e7 : 'p' + planche]: fb.serverTimestamp()}};
      return fb.setDoc(fb.doc(db, 'arbres', id, 'lectures', U.email), x, {merge: true}).catch(e => console.warn('lecture', e)); },
    lectures: async (depuis, ids) => (await Promise.all(ids.map(async id => (await fb.getDocs(fb.collection(db, 'arbres', id, 'lectures'))).docs.map(d => { const x = d.data();
      const temps = {}; for (const [j, m] of Object.entries(x.temps || {})) temps[j] = Object.values(m || {}).map(t => t && t.toDate ? t.toDate().getTime() : +new Date(t)).filter(Boolean);
      return {...x, temps, arbre: id, derniere: x.derniere && x.derniere.toDate ? x.derniere.toDate().toISOString() : ''}; }).filter(x => x.derniere >= depuis.toISOString())))).flat(),
    finirPremierJet: (id, version) => fb.setDoc(fb.doc(db, 'arbres', id, 'validation', 'premier_jet_' + version), {par: U.email, quand: fb.serverTimestamp(), version}),
    // 29/11/2026 (Laurent : l'étape « remarques en attente » n'était pas claire) : au bon à tirer, « J'ai fini : corrigez le livre »
    // (validation/fin_V2) ; HQ lance alors la correction sans attendre le calme.
    finiRelecture: async (id, version) => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'validation', 'fin_' + version)); if (!d.exists()) return null; const x = d.data(); return {...x, quand: x.quand && x.quand.toDate ? x.quand.toDate().toISOString() : x.quand}; },
    finirRelecture: (id, version) => fb.setDoc(fb.doc(db, 'arbres', id, 'validation', 'fin_' + version), {par: U.email, quand: fb.serverTimestamp(), version}),
    // 10/11/2026 (Laurent : une seule réouverture sans son accord) : on note la réouverture, puis on retire la validation
    reouvert: async id => (await fb.getDoc(fb.doc(db, 'arbres', id, 'validation', 'reouverture'))).exists(),
    devalider: async id => {
      await fb.setDoc(fb.doc(db, 'arbres', id, 'validation', 'reouverture'), {par: U.email, quand: fb.serverTimestamp()});
      await fb.deleteDoc(fb.doc(db, 'arbres', id, 'validation', 'bat'));
    },
    pdf: async (id, n, progres) => { const out = []; for (let k = 0; k < n; k++) { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'pdf', String(k))); if (!d.exists()) throw new Error('morceau ' + k + ' absent'); out.push(d.data().d); if (progres) progres(k + 1, n); } return out; },
    // 30/10 : orientation du livre (premier jet -> BAT)
    ouvrirOrientationClient: (id, oui) => fb.updateDoc(fb.doc(db, 'arbres', id), {orientation: !!oui}),
    proposition: async id => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'proposition', '0')); return d.exists() ? JSON.parse(d.data().d) : null; },
    choix: async (id, email) => { const d = await fb.getDoc(fb.doc(db, 'arbres', id, 'choix', email)); return d.exists() ? d.data() : null; },
    tousChoix: async id => (await fb.getDocs(fb.collection(db, 'arbres', id, 'choix'))).docs.map(d => ({email: d.id, ...d.data()})),
    enregistrerChoix: (id, email, x) => fb.setDoc(fb.doc(db, 'arbres', id, 'choix', email), {...x, maj: fb.serverTimestamp()}),
    mesDepots: async (id, email) => (await fb.getDocs(email ? fb.query(fb.collection(db, 'arbres', id, 'depots'), fb.where('auteur', '==', email)) : fb.collection(db, 'arbres', id, 'depots'))).docs.map(d => ({id: d.id, ...d.data()})),
    deposer: async (id, m, parts) => {
      const ref = await fb.addDoc(fb.collection(db, 'arbres', id, 'depots'), {...m, auteur: U.email, morceaux: parts.length, note: '', cree: fb.serverTimestamp(), complet: false});
      for (const [k, d] of parts.entries()) await fb.setDoc(fb.doc(db, 'arbres', id, 'depots', ref.id, 'm', String(k)), {d});
      await fb.updateDoc(ref, {complet: true}); return ref.id;
    },
    supprimerDepot: (id, did) => fb.deleteDoc(fb.doc(db, 'arbres', id, 'depots', did)),
    // 02/11 : suivi de l'archiviste (administrateur)
    // 02/11/2026 (audit UX, G5) : chaque dossier garde l'heure de sa dernière écriture par HQ (champ maj du document)
    // 09/11/2026 (retour de Benjamin) : partage de l'arbre par un lien, sans compte, sans le livre ni les actes
    // 26/12/2026 (Laurent, ok) : « Pour qui ? », facultatif, rangé dans une fiche que seul l'auteur du lien peut lire (partages/{j}/prive/note),
    // et les ouvertures du lien (partages/{j}/ouvertures) : l'heure seulement, rien sur la personne qui l'ouvre.
    partager: async (meta, jours = 30, pour = '') => {
      const a = new Uint8Array(18); crypto.getRandomValues(a);
      const j = Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
      const qs = await fb.getDocs(fb.collection(db, 'arbres', meta.id, 'client'));
      const bruts = qs.docs.sort((x, y) => +x.id - +y.id).map(d => { let x = d.data(); if (typeof x.d === 'string') x = JSON.parse(x.d); return x; });
      const viv = vivantsDe(bruts), morceaux = bruts.map(x => allege(x, viv));
      await fb.setDoc(fb.doc(db, 'partages', j), {arbre: meta.id, par: U.email, titre: meta.titre || '', sous_titre: meta.sous_titre || '', cree: fb.serverTimestamp(),
        expire: new Date(Date.now() + jours * 86400000), morceaux: morceaux.length});
      for (const [k, x] of morceaux.entries()) await fb.setDoc(fb.doc(db, 'partages', j, 'client', String(k)), {d: JSON.stringify(x)});
      if (pour) await fb.setDoc(fb.doc(db, 'partages', j, 'prive', 'note'), {pour: pour.slice(0, 60)}).catch(e => console.warn('pour qui', e));
      return j;
    },
    mesPartages: async id => {
      const l = (await fb.getDocs(fb.query(fb.collection(db, 'partages'), fb.where('par', '==', U.email)))).docs
        .map(d => ({j: d.id, ...d.data()})).filter(x => x.arbre === id && x.expire && x.expire.toDate() > new Date());
      return Promise.all(l.map(async x => { try {
        const [n, o] = await Promise.all([fb.getDoc(fb.doc(db, 'partages', x.j, 'prive', 'note')), fb.getDocs(fb.collection(db, 'partages', x.j, 'ouvertures'))]);
        return {...x, pour: n.exists() ? n.data().pour : '', ouvertures: o.docs.map(d => d.data().quand && d.data().quand.toDate()).filter(Boolean).sort((a, b) => a - b)};
      } catch (e) { console.warn('suivi du partage', e); return x; } }));
    },
    ouvertPartage: j => { const d = new Date(), a = new Uint8Array(1); crypto.getRandomValues(a);   // sous la date du jour (vérifiée par les règles), 256 au plus
      return fb.setDoc(fb.doc(db, 'partages', j, 'ouvertures', `${d.toISOString().slice(0, 10)}-${a[0].toString(16).padStart(2, '0')}`), {quand: fb.serverTimestamp()}).catch(() => {}); },
    arreterPartage: async j => {
      for (const d of (await fb.getDocs(fb.collection(db, 'partages', j, 'client'))).docs) await fb.deleteDoc(d.ref);   // l'arbre d'abord : le lien ne montre plus rien
      try { await fb.deleteDoc(fb.doc(db, 'partages', j, 'prive', 'note')); for (const d of (await fb.getDocs(fb.collection(db, 'partages', j, 'ouvertures'))).docs) await fb.deleteDoc(d.ref); }
      catch (e) { console.warn('suivi du partage', e); }
      await fb.deleteDoc(fb.doc(db, 'partages', j));
    },
    partage: async j => {
      const p = await fb.getDoc(fb.doc(db, 'partages', j)); if (!p.exists()) return null;
      const m = p.data(), out = {personnes: {}, familles: [], actes: [], registre: {}, a_valider: []};
      (await fb.getDocs(fb.collection(db, 'partages', j, 'client'))).docs.sort((a, b) => +a.id - +b.id)
        .forEach(d => { const x = JSON.parse(d.data().d); Object.assign(out.personnes, x.personnes || {}); out.familles.push(...(x.familles || [])); });
      return {...out, titre: m.titre, sous_titre: m.sous_titre, expire: m.expire && m.expire.toDate(), racine: '@1'};
    },
    // 18/11/2026 : visites du site (mesure d'audience de la page d'accueil), lecture admin
    visites: async depuis => (await fb.getDocs(fb.query(fb.collection(db, 'visites'), fb.where('cree', '>=', depuis)))).docs.map(d => { const x = d.data(); return {id: d.id, src: x.src || '', ref: x.ref || '', cree: x.cree && x.cree.toDate ? x.cree.toDate().toISOString() : ''}; }),
    suivis: async () => { const ds = (await fb.getDocs(fb.collection(db, 'suivi'))).docs; const v = ds.find(d => d.id === '_ventes'); try { window.__ventes = v ? JSON.parse(v.data().d) : []; } catch (e) { window.__ventes = []; } return ds.filter(d => !d.id.startsWith('_')).map(d => ({...JSON.parse(d.data().d), maj: d.data().maj || ''})); },   // 11/12/2026 : ventes d'exemplaires (suivi/_ventes) pour les compteurs
    afaire: async () => { const d = await fb.getDoc(fb.doc(db, 'suivi', '_afaire')); return d.exists() ? {...JSON.parse(d.data().d), maj: d.data().maj || ''} : null; },   // 18/12/2026 : accueil de l'admin
    travail: async () => { const d = await fb.getDoc(fb.doc(db, 'suivi', '_travail')); return d.exists() ? {...JSON.parse(d.data().d), maj: d.data().maj || ''} : null; },
    // 07/12/2026 (Laurent : voir les livres imprimés et leur livraison) : commandes Lulu relues par HQ (impressions.py)
    impressions: async () => { const d = await fb.getDoc(fb.doc(db, 'suivi', '_impression')); return d.exists() ? {...JSON.parse(d.data().d), maj: d.data().maj || ''} : null; },
    // 22/12/2026 (Laurent : les derniers paiements en clair à l'accueil) : sessions Stripe payées, relues par HQ (paiements.py)
    paiements: async () => { const d = await fb.getDoc(fb.doc(db, 'suivi', '_paiements')); return d.exists() ? {...JSON.parse(d.data().d), maj: d.data().maj || ''} : null; },
    // 29/11/2026 (Laurent : « une file d'attente des tickets… pour ne rien oublier ») : la file des chantiers, tenue sur HQ
    chantiers: async () => { const d = await fb.getDoc(fb.doc(db, 'suivi', '_chantiers')); return d.exists() ? {...JSON.parse(d.data().d), maj: d.data().maj || ''} : null; },
    demanderChantier: texte => fb.addDoc(fb.collection(db, 'chantiers_demandes'), {texte, par: U.email, quand: fb.serverTimestamp()}),
    // 09/11 : une pièce jointe de mail (pj/{id}, morceaux base64) rendue en Blob
    pj: async id => {
      const m = await fb.getDoc(fb.doc(db, 'pj', id)); if (!m.exists()) throw new Error('pièce pas encore publiée par HQ (dix minutes au plus)');
      const x = m.data(), qs = await fb.getDocs(fb.collection(db, 'pj', id, 'm'));
      const b64 = qs.docs.sort((a, b) => +a.id - +b.id).map(d => d.data().d).join('');
      const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return {...x, blob: new Blob([u], {type: x.type || 'application/octet-stream'})};
    },
  };
}
// 29/11/2026 : l'état d'essai (commentaires, choix, dépôts, validation) survit au rafraîchissement de la page (sessionStorage,
// donc un nouvel onglet repart de zéro). « &cas= » essaie d'autres situations : premier-jet, sans-livre, choix-fermes, lecteur
// (l'administrateur est aussi lecteur du livre) ; plusieurs cas se séparent par une virgule.
const CAS = (params.get('cas') || '').split(',').filter(Boolean), CLE_DEV = `vr-dev-${DEV}-${CAS.join('+')}`;
let devRetours = [], devChoix = null, devDepots = [], devValidation = {}, devMeta = {};
try { const x = JSON.parse(sessionStorage.getItem(CLE_DEV) || 'null'); if (x) { devRetours = x.retours || []; devChoix = x.choix || null; devDepots = x.depots || []; devValidation = x.validation || {}; devMeta = x.meta || {}; } } catch (e) {}
const devGarder = () => { try { sessionStorage.setItem(CLE_DEV, JSON.stringify({retours: devRetours, choix: devChoix, depots: devDepots, validation: devValidation, meta: devMeta})); } catch (e) {} };
async function sourceDev() {   // données locales pour essayer l'interface sans Firebase
  const idx = await (await fetch('dev/arbres/index.json')).json();
  for (const a of idx.arbres) {
    if (CAS.includes('premier-jet') && a.livre) { a.livre.etape = 'premier_jet'; a.livre.version = 'V1'; delete a.livre.pdf; }
    if (CAS.includes('sans-livre')) { delete a.livre; a.relecture = false; }
    if (CAS.includes('choix-fermes')) { a.orientation = false; a.proposition = false; }
    Object.assign(a, devMeta[a.id] || {});
  }
  const comptes = {};
  for (const a of idx.arbres) for (const e of a.lecteurs || []) (comptes[e] = comptes[e] || {arbres: []}).arbres.push(a.id);
  const user = DEV === 'admin' ? {email: 'laurentjolie@gmail.com', admin: true} : {email: (idx.arbres.find(a => a.livre && (a.lecteurs || []).length) || {lecteurs: []}).lecteurs[0] || 'client@exemple.fr', admin: false};
  // 02/12/2026 (audit UX) : « &cas=lien » ouvre la page du lien d'accès reçu par e-mail, « &cas=lien,lien-expire » un lien périmé ;
  // « &cas=pdf » un PDF d'essai d'un seul morceau (dev/pdf) ; le partage de l'arbre marche aussi en local.
  if (CAS.includes('pdf')) for (const a of idx.arbres) if (a.livre) a.livre.pdf = {nom: 'livre-essai.pdf', taille: 600, morceaux: 1};
  let connecte = lire('vr-dev-sortie') || (CAS.includes('lien') && !CAS.includes('session')) ? null : user, rappel = null, lienPris = false;
  if (CAS.includes('lecteur')) for (const a of idx.arbres) a.lecteurs = [...(a.lecteurs || []), user.email];
  const majMeta = (id, x) => { const a = idx.arbres.find(y => y.id === id); if (a) Object.assign(a, x); devMeta[id] = {...(devMeta[id] || {}), ...x}; devGarder(); };
  const partages = (() => { try { return JSON.parse(sessionStorage.getItem(CLE_DEV + '-partages') || '[]'); } catch (e) { return []; } })();
  const garderPartages = () => { try { sessionStorage.setItem(CLE_DEV + '-partages', JSON.stringify(partages)); } catch (e) {} };
  return {
    onUtilisateur: cb => { rappel = cb; cb(connecte); },
    demanderLien: async () => {}, inscrire: async () => {}, estLien: () => CAS.includes('lien') && !lienPris,
    entrerParLien: async () => { if (CAS.includes('lien-expire')) throw Object.assign(new Error('lien expiré'), {code: 'auth/invalid-action-code'}); lienPris = true; const memeSession = connecte === user; connecte = user; ecrire('vr-dev-sortie', null); if (!memeSession) setTimeout(() => rappel && rappel(user), 0); },
    partager: async (meta, jours = 30, pour = '') => { const j = 'essai' + Math.random().toString(36).slice(2, 8); partages.push({j, arbre: meta.id, pour, ouvertures: [], cree: Date.now(), expire: Date.now() + jours * 864e5}); garderPartages(); return j; },
    mesPartages: async id => partages.filter(x => x.arbre === id).map(x => ({...x, ouvertures: (x.ouvertures || []).map(t => new Date(t)), cree: {toDate: () => new Date(x.cree)}, expire: {toDate: () => new Date(x.expire)}})),
    ouvertPartage: async j => { const x = partages.find(y => y.j === j); if (x) { (x.ouvertures = x.ouvertures || []).push(Date.now()); garderPartages(); } },
    arreterPartage: async j => { const k = partages.findIndex(x => x.j === j); if (k >= 0) partages.splice(k, 1); garderPartages(); },
    partage: async j => { if (j === 'expire') return null; const a = idx.arbres[0]; return {...allege(await (await fetch(`dev/arbres/${a.id}.client.json`)).json()), titre: a.titre, sous_titre: a.sous_titre, expire: new Date(Date.now() + 30 * 864e5), racine: '@1'}; },
    compte: async e => ({...(comptes[e] || {arbres: []}), ...(CAS.includes('prenom-long') ? {prenom: 'Marie-Emmanuelle'} : {}), ...(CAS.includes('a-confirmer') ? {inscription: {pourqui: 'moi'}} : {}),
      ...(CAS.includes('achat') ? {lien_livre: Object.fromEntries(idx.arbres.map(a => [a.id, 'https://buy.stripe.com/essai']))} : {})}),   // « &cas=achat » : bouton d'achat
    meta: async id => idx.arbres.find(a => a.id === id),
    tousArbres: async () => idx.arbres,
    arbre: async (id, v) => ({...(await (await fetch(`dev/arbres/${id}.${v}.json`)).json()), racine: '@1'}),
    comptes: async () => { try { const r = await fetch('dev/comptes.json'); if (r.ok) return await r.json(); } catch (e) {} return Object.entries(comptes).map(([email, c]) => ({email, ...c})); },
    majCompte: async (email, arbres) => { comptes[email] = {arbres}; },
    envoyerLienA: async () => {},
    image: async (id, nom) => `dev/arbres/images/${id}/${nom}`,
    sortir: async () => { ecrire('vr-dev-sortie', '1'); location.reload(); },
    page: async (id, n) => (await fetch(`dev/livre/${id}/${n}.json`)).json(),
    retours: async (id, email) => devRetours.filter(x => !email || x.auteur === email).map(x => ({...x})),
    modifierRetour: async (id, rid, texte) => { const x = devRetours.find(y => y.id === rid); if (x) x.texte = texte; devGarder(); },
    ajouterRetour: async (id, r) => { const x = {...r, id: 'r' + Date.now() + Math.random().toString(36).slice(2, 6), auteur: user.email, cree: new Date().toISOString(), statut: 'ouvert'}; devRetours.push(x); devGarder(); return x.id; },
    majRetour: async (id, rid, x) => { const r = devRetours.find(y => y.id === rid); if (r) Object.assign(r, x); devGarder(); },
    supprimerRetour: async (id, rid) => { devRetours = devRetours.filter(x => x.id !== rid); devGarder(); },
    ouvrirRelecture: async (id, oui) => majMeta(id, {relecture: !!oui}),
    validation: async id => devValidation[id] || null,
    lu: async () => {}, lectures: async () => [],
    finiPremierJet: async (id, version) => devValidation[id + ':pj:' + version] || null,
    finirPremierJet: async (id, version) => { devValidation[id + ':pj:' + version] = {par: user.email, quand: new Date().toISOString(), version}; devGarder(); },
    finiRelecture: async (id, version) => devValidation[id + ':fin:' + version] || null,
    finirRelecture: async (id, version) => { devValidation[id + ':fin:' + version] = {par: user.email, quand: new Date().toISOString(), version}; devGarder(); },
    valider: async (id, version) => { devValidation[id] = {par: user.email, quand: new Date().toISOString(), version}; devGarder(); },
    reouvert: async id => !!(devValidation[id + ':r']),
    devalider: async id => { devValidation[id + ':r'] = true; delete devValidation[id]; devGarder(); },
    pdf: async (id, n, progres) => { const out = []; for (let k = 0; k < n; k++) { out.push(await (await fetch(`dev/pdf/${id}/${k}.txt`)).text()); if (progres) progres(k + 1, n); } return out; },
    ouvrirOrientationClient: async (id, oui) => majMeta(id, {orientation: !!oui}),
    proposition: async id => { const a = idx.arbres.find(y => y.id === id); if (!a || !(a.proposition || a.orientation)) return null; try { return await (await fetch(`dev/proposition/${id}.json`)).json(); } catch (e) { return null; } },
    choix: async () => devChoix, tousChoix: async () => devChoix ? [{email: user.email, ...devChoix}] : [],
    enregistrerChoix: async (id, e, x) => { devChoix = x; devGarder(); },
    mesDepots: async () => [...devDepots],
    deposer: async (id, m, parts) => { const x = {...m, id: 'd' + Date.now(), auteur: user.email, complet: true}; devDepots.push(x); devGarder(); return x.id; },
    supprimerDepot: async (id, did) => { devDepots = devDepots.filter(x => x.id !== did); devGarder(); },
    suivis: async () => { try { window.__ventes = await (await fetch('dev/ventes.json')).json(); } catch (e) { window.__ventes = []; } try { return await (await fetch('dev/suivi.json')).json(); } catch (e) { return []; } },
    paiements: async () => { try { return await (await fetch('dev/paiements.json')).json(); } catch (e) { return null; } },
    visites: async () => { try { return await (await fetch('dev/visites.json')).json(); } catch (e) { return []; } },
    travail: async () => { try { return await (await fetch('dev/travail.json')).json(); } catch (e) { return null; } },
    afaire: async () => { try { return await (await fetch('dev/afaire.json')).json(); } catch (e) { return null; } },
    chantiers: async () => { try { return await (await fetch('dev/chantiers.json')).json(); } catch (e) { return null; } },
    impressions: async () => { try { return await (await fetch('dev/impression.json')).json(); } catch (e) { return null; } },
    demanderChantier: async () => {},
  };
}

// ---------------------------------------------------------------- écrans de connexion
function ecranConnexion(erreur = '', valeur = lire('vr-email') || '') {
  document.title = 'Votre espace · Vos Racines';
  $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}
    ${params.get('abonnement') === 'merci' ? '<p class="note-ok" role="status">Merci, votre abonnement est enregistré. Notre archiviste vous écrit par e-mail pour la suite.</p>' : ''}
    <h1>Votre espace Vos Racines</h1>
    <p class="sous">Retrouvez ici l’arbre de votre famille et votre livre.</p>
    <form novalidate>
      <label class="etiq" for="email">Votre adresse e-mail</label>
      <p class="aide" id="aide-email">Celle à laquelle nous vous écrivons pour votre livre.</p>
      <input id="email" type="email" autocomplete="email" inputmode="email" aria-describedby="aide-email err" value="${esc(valeur)}" ${erreur ? 'class="erreur" aria-invalid="true"' : ''}>
      <p class="msg-erreur" id="err" role="alert">${esc(erreur)}</p>
      <button class="btn btn-1" type="submit">Recevoir mon lien d’accès</button>
    </form>
    <p class="petit" style="margin-top:12px">Pas de mot de passe à retenir. Nous vous envoyons un e-mail avec un bouton ; il suffit de cliquer dessus pour entrer.</p>
    <div class="pied-porte">Pas encore client ? <a href="#inscription" id="vers-inscription">Commencer gratuitement</a></div>
    <div class="pied-porte">Une difficulté ? Écrivez-nous à <a href="mailto:${CONTACT}">${CONTACT}</a>, nous vous répondons rapidement.</div>
  </div></main>`;
  const f = $app.querySelector('form'), inp = $app.querySelector('#email');
  $app.querySelector('#vers-inscription').onclick = e => { e.preventDefault(); history.replaceState(history.state, '', '#inscription'); ecranInscription(); };   // 25/12/2026
  if (!valeur) inp.focus();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = inp.value.trim().toLowerCase();
    if (!v) return ecranConnexion('Indiquez votre adresse e-mail pour recevoir le lien.', v);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return ecranConnexion('Cette adresse ne semble pas complète. Vérifiez qu’elle contient bien un @ et un point, par exemple marie.dupont@orange.fr.', v);
    // 02/11/2026 : sur un clavier AZERTY (Mac surtout), les chiffres sans la touche Maj donnent « &é"'(-è_çà ».
    // paul.jolie92@ devenait paul.jolieçé@ : aucun e-mail ne pouvait partir. On le dit, et on propose la bonne adresse.
    if (/[^\x21-\x7e]/.test(v)) {
      const AZ = {'&': '1', 'é': '2', '"': '3', "'": '4', '(': '5', '§': '6', 'è': '7', '!': '8', 'ç': '9', 'à': '0'};
      const [l, d] = v.split('@'); const propose = l.replace(/[&é"'(§è!çà]/g, c => AZ[c]) + '@' + d;
      const ok = /^[\x21-\x7e]+$/.test(propose);
      return ecranConnexion(ok ? `Une adresse e-mail ne peut pas contenir d’accent ni de « ç ». Vouliez-vous écrire ${propose} ? Sur un clavier français, les chiffres s’obtiennent avec la touche Maj.`
                               : 'Une adresse e-mail ne peut pas contenir d’accent, de « ç » ni d’espace. Vérifiez-la, par exemple marie.dupont@orange.fr.', ok ? propose : v);
    }
    f.querySelector('button').disabled = true;
    try { await S.demanderLien(v); } catch (err) { console.warn(err); }
    ecrire('vr-email', v); ecranEnvoye(v);
  });
}
// 17/11/2026 (parcours gratuit, feu vert de Laurent) : on commence sans payer ; le lien reçu par e-mail confirme l'adresse,
// puis l'archiviste écrit. L'arbre généalogique s'ouvre à une dizaine d'ancêtres ; la suite (recherches complètes, livre) est payante.
function ecranInscription(erreur = '', v = {}) {
  document.title = 'Commencer gratuitement · Vos Racines';
  $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}
    <h1>Commencer gratuitement</h1>
    <p class="sous">Nous commençons l’arbre généalogique de votre famille, sans engagement. Dès qu’il compte une dizaine d’ancêtres sur quatre générations, il s’ouvre dans votre espace.</p>
    <form novalidate>
      <label class="etiq" for="prenom">Votre prénom</label>
      <input id="prenom" type="text" autocomplete="given-name" maxlength="60" value="${esc(v.prenom || '')}">
      <label class="etiq" for="email">Votre adresse e-mail</label>
      <input id="email" type="email" autocomplete="email" inputmode="email" maxlength="190" value="${esc(v.email || lire('vr-email') || '')}" ${erreur ? 'class="erreur" aria-invalid="true"' : ''}>
      <fieldset class="choix"><legend class="etiq">Pour qui ?</legend>
        <label><input type="radio" name="pourqui" value="moi" ${v.pourqui !== 'offrir' ? 'checked' : ''}> Ma famille</label>
        <label><input type="radio" name="pourqui" value="offrir" ${v.pourqui === 'offrir' ? 'checked' : ''}> La famille d’un proche, pour lui offrir</label>
      </fieldset>
      <div id="dest" ${v.pourqui === 'offrir' ? '' : 'hidden'}><label class="etiq" for="dest_prenom">Son prénom</label>
        <input id="dest_prenom" type="text" maxlength="40" value="${esc(v.dest_prenom || '')}"></div>
      <label class="etiq" for="connu">Comment nous avez-vous connus ? <span class="petit">(facultatif)</span></label>
      <input id="connu" type="text" maxlength="120" value="${esc(v.connu || '')}">
      <p class="msg-erreur" id="err" role="alert">${esc(erreur)}</p>
      <button class="btn btn-1" type="submit">Commencer</button>
    </form>
    <p class="petit" style="margin-top:12px">Vous recevez un e-mail de confirmation. Ensuite, notre archiviste vous écrit pour rassembler ce que vous savez de la famille. Pour aller plus loin (les recherches complètes et le livre, 49 €), vous déciderez une fois l’arbre vu.</p>
    <div class="pied-porte">Déjà client ? <a href="./">Entrer dans mon espace</a></div>
  </div></main>`;
  const f = $app.querySelector('form'), val = () => ({prenom: f.querySelector('#prenom').value.trim(), email: f.querySelector('#email').value.trim().toLowerCase(),
    pourqui: (f.querySelector('input[name=pourqui]:checked') || {}).value || 'moi', dest_prenom: f.querySelector('#dest_prenom').value.trim(), connu: f.querySelector('#connu').value.trim()});
  f.querySelectorAll('input[name=pourqui]').forEach(r => r.onchange = () => { $app.querySelector('#dest').hidden = val().pourqui !== 'offrir'; });
  f.addEventListener('submit', async e => {
    e.preventDefault(); const x = val();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email) || /[^\x21-\x7e]/.test(x.email)) return ecranInscription('Cette adresse e-mail ne semble pas complète (sans accent ni espace, avec un @ et un point).', x);
    f.querySelector('button').disabled = true;
    try { await S.inscrire(x.email, {prenom: x.prenom.slice(0, 60), pourqui: x.pourqui, dest_prenom: x.pourqui === 'offrir' ? x.dest_prenom.slice(0, 40) : '', connu: x.connu.slice(0, 120)}); }
    catch (err) { console.warn(err); return ecranInscription('L’inscription n’a pas pu partir. Réessayez dans un instant, ou écrivez-nous.', x); }
    ecrire('vr-email', x.email); ecranEnvoye(x.email, true);
  });
}
function ecranEnvoye(email, inscription = false, renvoye = false) {
  $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}
    <h1>Regardez votre boîte mail</h1>
    ${renvoye ? '<p class="note-ok" role="status">C’est fait : un nouvel e-mail vient de partir.</p>' : ''}
    ${inscription ? `<p>Un e-mail de confirmation vient de partir à <b>${esc(email)}</b>. Ouvrez-le et cliquez sur « Confirmer mon inscription » : notre archiviste vous écrit juste après.</p>`
      : `<p>Si l’adresse <b>${esc(email)}</b> est bien celle de votre livre, un e-mail de Vos Racines vient de partir. Ouvrez-le et cliquez sur le bouton « Ouvrir mon espace » : il vous fera entrer directement. Ce lien ne sert qu’une fois.</p>`}
    <div class="encart"><b>Vous ne voyez rien ?</b>L’e-mail peut mettre une ou deux minutes à arriver. Vérifiez aussi le dossier « Courrier indésirable » ou « Spam ». Si vous n’avez toujours rien, vous pouvez demander un nouveau lien.</div>
    ${INSTALLEE ? `<form id="coller" novalidate><label class="etiq" for="lien">Vous utilisez l’application : dans l’e-mail, copiez le lien du bouton (appui long sur « Ouvrir mon espace », puis « Copier le lien ») et collez-le ici.</label>
      <input id="lien" type="url" inputmode="url" autocomplete="off" placeholder="https://…">
      <p class="msg-erreur" role="alert"></p><button class="btn btn-1" type="submit">Entrer avec ce lien</button></form>` : ''}
    <div class="rangee"><button class="btn" id="renvoi" disabled>Renvoyer le lien</button><button class="btn-lien" id="autre">Utiliser une autre adresse</button></div>
    <div class="pied-porte">Toujours bloqué ? <a href="mailto:${CONTACT}">${CONTACT}</a></div>
  </div></main>`;
  const r = $app.querySelector('#renvoi'); let n = 60;
  const t = setInterval(() => { if (!r.isConnected) { clearInterval(t); return; } n--; r.textContent = n > 0 ? `Renvoyer le lien (dans ${n} s)` : 'Renvoyer le lien'; if (n <= 0) { r.disabled = false; clearInterval(t); } }, 1000);
  r.textContent = `Renvoyer le lien (dans ${n} s)`;
  r.onclick = async () => { r.disabled = true; clearInterval(t); try { await S.demanderLien(email); } catch (e) {} ecranEnvoye(email, inscription, true); };
  $app.querySelector('#autre').onclick = () => { clearInterval(t); ecrire('vr-email', null); ecranConnexion(); };
  const fc = $app.querySelector('#coller');
  if (fc) fc.addEventListener('submit', async e => {
    e.preventDefault();
    const lien = fc.querySelector('#lien').value.trim(), m = fc.querySelector('.msg-erreur');
    if (!S.estLien(lien)) { m.textContent = 'Ce n’est pas le bon lien : copiez celui du bouton « Ouvrir mon espace » dans l’e-mail.'; return; }
    try { await S.entrerParLien(email, lien); clearInterval(t); }
    catch (err) { console.warn(err); m.textContent = 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.'; }
  });
}
// 26/12/2026 : ouvre l'espace après le clic, si la session est déjà celle de cette adresse : Firebase ne prévient pas quand la même personne se reconnecte.
let quitterLien = () => {};
function ecranEntrer(erreur = '', saisir = false, valeur = '') {   // page ouverte depuis l'e-mail : on ne consomme le lien qu'au clic (les antivirus « visitent » les liens)
  // 02/11/2026 : l'adresse retenue sur cet appareil peut être fausse (faute de frappe, autre personne, autre demande) :
  // on peut toujours la changer, et un refus repasse à la saisie au lieu de reproposer la même adresse.
  const connu = saisir ? '' : (lire('vr-email') || '');
  $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}
    <h1>Bienvenue</h1>
    <form novalidate>
      ${connu ? `<p class="sous">Vous entrez avec l’adresse <b>${esc(connu)}</b>. <button type="button" class="btn-lien" id="pas-moi">Ce n’est pas mon adresse</button></p>` : `<p class="sous">Pour votre sécurité, confirmez l’adresse e-mail à laquelle vous avez reçu ce lien.</p>
      <label class="etiq" for="email">Votre adresse e-mail</label><input id="email" type="email" autocomplete="email" inputmode="email" value="${esc(valeur)}"${erreur ? ' class="erreur" aria-invalid="true"' : ''}>`}
      <p class="msg-erreur" role="alert">${esc(erreur)}</p>
      <button class="btn btn-1" type="submit">Ouvrir mon espace</button>
    </form></div></main>`;
  const pm = $app.querySelector('#pas-moi'); if (pm) pm.onclick = () => { ecrire('vr-email', null); ecranEntrer('', true); };
  $app.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = (connu || $app.querySelector('#email').value).trim().toLowerCase();
    // 02/12/2026 (audit UX) : champ vide ou adresse incomplète, on le dit ici, sans consommer le lien ni parler d'un lien périmé
    if (!email) return ecranEntrer('Indiquez l’adresse e-mail à laquelle vous avez reçu ce lien.', true);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ecranEntrer('Cette adresse ne semble pas complète : vérifiez qu’elle contient bien un @ et un point, par exemple marie.dupont@orange.fr.', true, email);
    // 26/12/2026 (Corentin) : l'entrée prend quelques secondes sur un téléphone ; sans signe, on recliquait, et le second clic trouvait le lien déjà servi
    const bt = $app.querySelector('form [type=submit]'); bt.disabled = true; bt.textContent = 'Ouverture…';
    try {
      await S.entrerParLien(email); ecrire('vr-email', email);
      history.replaceState(null, '', location.pathname); quitterLien(email);
    } catch (err) {
      const c = String(err && err.code || '');
      if (/invalid-email/.test(c)) { ecrire('vr-email', null); return ecranEntrer(`Ce lien a été envoyé à une autre adresse que ${email}. Indiquez l’adresse qui a reçu l’e-mail.`, true); }
      // 26/12/2026 : un vieux lien ne ferme pas la porte à qui est déjà connecté, sauf s'il devait confirmer une inscription
      if (U && U.email === email) { const k = await S.compte(email).catch(() => ({}));
        if (!k.inscription || k.inscription_traitee) { history.replaceState(null, '', location.pathname); return quitterLien(email); } }
      ecranExpire(email);
    }
  });
}
function ecranExpire(email) {
  history.replaceState(null, '', location.pathname);
  $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}
    <h1>Ce lien n’est plus valable</h1>
    <p>Pour protéger votre espace, un lien d’accès ne sert qu’une fois, pendant une durée limitée. Ce n’est pas grave : demandez-en un nouveau, il arrivera tout de suite.</p>
    <button class="btn btn-1" id="nouveau" style="width:100%">Recevoir un nouveau lien</button>
    <div class="pied-porte">Une difficulté ? <a href="mailto:${CONTACT}">${CONTACT}</a></div></div></main>`;
  $app.querySelector('#nouveau').onclick = () => ecranConnexion('', email || lire('vr-email') || '');
}

// ---------------------------------------------------------------- espace connecté
let U = null, vuComme = null, arbreActif = null;
// 16/11/2026 (Laurent) : « précédent » revient à la page précédente au lieu de quitter l'appli.
// Chaque page s'inscrit dans l'historique ; popstate la reconstruit.
let restauration = false, cleCourante = null;
const cleEtat = st => st && st.p ? [st.p, st.id || '', st.v || '', st.o || '', st.vc || ''].join('|') : null;
// 28/11/2026 (Laurent : « passer facilement de l'arbre à la relecture du livre, et inversement ») : en quittant l'un pour
// l'autre, on retrouve l'arbre dans la même forme (roue, frise…) et le livre à la même double page.
const memArbre = {}, memLivre = {};
function retenir() {
  const st = history.state || {};
  if (st.p === 'arbre' && st.ar) memArbre[st.id + '|' + st.v] = st.ar;
  if (st.p === 'accueil' || st.p === 'admin') noterHaut();
  if (st.p === 'relire' && st.pl != null) memLivre[st.id] = {planche: st.pl, z: st.z, anc: st.anc, off: st.off};
}
// 30/12/2026 (audit sur téléphone) : en revenant à l'accueil ou à l'administration, on retrouve la page là où on l'avait laissée.
try { history.scrollRestoration = 'manual'; } catch (e) {}
let hautK = 0;
function noterHaut() { clearTimeout(hautK); const st = history.state || {}; if (st.p === 'accueil' || st.p === 'admin') try { history.replaceState({...st, y: Math.round(scrollY)}, ''); } catch (e) {} }
addEventListener('scroll', () => { clearTimeout(hautK); if (!restauration) hautK = setTimeout(noterHaut, 250); }, {passive: true});
function reprendreHaut(y) {   // la page se remplit au fil des lectures : on réessaie un court moment, et on s'arrête au premier geste
  if (!y) return; let n = 0, stop = false; const fin = () => { stop = true; }; ['touchstart', 'wheel', 'keydown'].forEach(t => addEventListener(t, fin, {once: true, passive: true}));
  const f = () => { if (stop) return; scrollTo(0, y); if (Math.abs(scrollY - y) > 2 && n++ < 12) setTimeout(f, 150); }; f();
}
function marquer(etat) {
  etat = {...etat, vc: vuComme || ''};
  if (!restauration) retenir();
  if (!restauration && etat.p === 'arbre' && memArbre[etat.id + '|' + etat.v]) etat.ar = memArbre[etat.id + '|' + etat.v];
  const k = cleEtat(etat);
  if (restauration) { cleCourante = k; return; }
  if (k === cleCourante) return;
  if (!restauration && etat.id && ['relire', 'arbre', 'orienter'].includes(etat.p) && S.lu && !vuComme) S.lu(etat.id, etat.p);
  oublierCouches();
  if (cleCourante === null) history.replaceState(etat, ''); else history.pushState(etat, '');
  cleCourante = k;
}
let ignorerPop = 0;
function fermerMenu() {
  document.querySelectorAll('.menu-compte ul:not([hidden])').forEach(u => { u.hidden = true; const bt = u.parentElement.querySelector('button'); if (bt) bt.setAttribute('aria-expanded', 'false'); });
  if (!(history.state && history.state.menu)) return Promise.resolve();
  return new Promise(ok => { ignorerPop = ok; history.back(); setTimeout(() => { if (ignorerPop === ok) { ignorerPop = 0; ok(); } }, 500); });
}
document.addEventListener('click', e => { if (!e.target.closest('.menu-compte') && document.querySelector('.menu-compte ul:not([hidden])')) fermerMenu(); });
addEventListener('popstate', async e => {
  if (ignorerPop) { const ok = ignorerPop; ignorerPop = 0; ok(); return; }
  const mo = document.querySelector('.menu-compte ul:not([hidden])');
  if (mo) { mo.hidden = true; const bt = mo.parentElement.querySelector('button'); if (bt) bt.setAttribute('aria-expanded', 'false'); return; }
  const st = e.state || {};
  if (cleEtat(st) === cleCourante) { const f = document.querySelector('.fiche:not([hidden]) .fermer'); if (f && !st.fiche) f.click(); return; }
  if (!st.p || !U || restauration) return;
  await restaurer(st);
});
// 28/11/2026 (Laurent : « quand je rafraîchis la page, je reviens au début de mon interface administrateur ») : l'état de la page
// (history.state) survit au rechargement ; au démarrage on rouvre la même page, et en relecture la même double page.
async function restaurer(st) {
  restauration = true;
  try {
    if (U && !U.prenom) U.prenom = U.admin ? 'Laurent' : ((await S.compte(U.email).catch(() => null)) || {}).prenom || '';   // 30/12/2026 : page rechargée, « Bonjour Laurent » devenait « Mon compte »
    vuComme = st.vc || null;
    if (st.p === 'admin') { await pageAdmin(st.o); reprendreHaut(st.y); }
    else if (st.p === 'accueil') { arbreActif = null; await accueil(); reprendreHaut(st.y); }
    else if (st.p === 'arbre') await ouvrirArbre(st.id, st.v);
    else {
      const m = await S.meta(st.id); if (!m) { restauration = false; return accueil(); }
      if (m.livre && m.livre.etape === 'bat') m.validation = await S.validation(st.id).catch(() => null);
      // 29/11/2026 : « relire » et « orienter » (anciens états d'historique) rouvrent le même écran « Mon livre »
      if (st.p === 'relire' || st.p === 'orienter') await livre(m, !!st.adm, st.p === 'relire' ? {planche: st.pl, z: st.z, anc: st.anc, off: st.off} : null);
      else if (st.p === 'partage') await pagePartage(m);
      else { restauration = false; return accueil(); }
    }
  } catch (x) { console.error(x); restauration = false; return accueil(); } finally { restauration = false; }
}
const ICONE_LIVRE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 6.5C10 5 7 4.6 3.5 5v13c3.5-.4 6.5 0 8.5 1.5 2-1.5 5-1.9 8.5-1.5V5C17 4.6 14 5 12 6.5z"/><path d="M12 6.5v13"/></svg>';
const ICONE_ARBRE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="9" y="15" width="6" height="5" rx="1"/><rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="4" width="6" height="5" rx="1"/><path d="M6 9v2.5h12V9M12 11.5V15"/></svg>';
function barre(titre = '', selecteur = '', bascule = '') {
  const prenom = U.prenom || '';
  return `<header class="barre">${LOGO}<div class="titre-livre">${joli(titre)}</div>${selecteur}${bascule}
    <div class="menu-compte" style="min-width:0"><button style="display:flex;align-items:center;gap:.3em;max-width:100%" aria-expanded="false" aria-haspopup="true"><span style="overflow:hidden;text-overflow:ellipsis">${prenom ? 'Bonjour ' + esc(prenom) : 'Mon compte'}</span> ▾</button>
    <ul hidden>
${U.admin ? `<li><button data-m="admin">Administration</button></li>
      <li><button data-m="moi">Mon espace client</button></li>
      <li><button data-m="notif">${'Notification' in window && Notification.permission === 'granted' ? 'Notifications : actives' : 'Activer les notifications'}</button></li>` : `<li><button data-m="livres">Vos livres</button></li>
      <li><a href="mailto:${CONTACT}">Nous écrire</a></li>`}
      <li><button data-m="sortir">Se déconnecter de cet appareil</button></li>
      <li class="info">Connecté avec ${esc(U.email)}</li>
    </ul></div></header>
    ${vuComme ? `<div class="bandeau-admin"><span>${vuComme === U.email ? 'Vous voyez votre espace comme le voit un client.' : `Vous voyez l’espace de <b>${esc(vuComme)}</b>.`}</span> <button class="btn-lien" data-m="revenir">Revenir à l’administration</button></div>` : ''}`;
}
// 02/12/2026 (audit UX) : un bandeau fixe sous la barre (« Vous voyez l'espace de… », lien de partage) poussait par-dessus la
// recherche et les boutons de l'arbre généalogique ; sa hauteur réelle (une ou deux lignes) décale maintenant ces outils.
function caler() {
  const b = $app.querySelector('.bandeau-admin:not(.statique)');
  document.body.style.setProperty('--bandeau', b ? b.offsetHeight + 'px' : '0px');
  if (b && !caler.ro && 'ResizeObserver' in window) { caler.ro = new ResizeObserver(() => { const x = $app.querySelector('.bandeau-admin:not(.statique)'); document.body.style.setProperty('--bandeau', x ? x.offsetHeight + 'px' : '0px'); }); }
  if (caler.ro) { caler.ro.disconnect(); if (b) caler.ro.observe(b); }
}
function brancherBarre() {
  caler();
  // 28/11/2026 (Lucile : le logo doit ramener à « Vos livres ») : sans rechargement, donc sans restaurer la page quittée
  $app.querySelectorAll('.barre .logo').forEach(l => l.onclick = e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); arbreActif = null; accueil(); });
  const m = $app.querySelector('.menu-compte'); if (!m) return;
  const b = m.querySelector('button'), ul = m.querySelector('ul');
  // 22/12/2026 (Laurent : « quand j'ouvre le menu et que je clique sur précédent, je voudrais que ça me ramène à l'interface et pas
  // que ça me fasse quitter l'application ») : ouvrir le menu ajoute une étape à l'historique, « précédent » le referme.
  b.onclick = () => { if (ul.hidden) { ul.hidden = false; b.setAttribute('aria-expanded', 'true'); history.pushState({...(history.state || {}), menu: 1}, ''); } else fermerMenu(); };
  $app.querySelectorAll('[data-m]').forEach(x => x.onclick = async () => {
    const a = x.dataset.m;
    if (a === 'notif') return activerNotifications(x);   // 18/11/2026 (Laurent : dans le menu, plus discret)
    await fermerMenu();
    if (a === 'sortir') { await S.sortir(); ecrire('vr-email', null); ecranConnexion(); }
    if (a === 'livres') { arbreActif = null; accueil(); }
    if (a === 'revenir' || a === 'admin') { vuComme = null; arbreActif = null; accueil(); }
    // 22/12/2026 (Laurent : « voir mon compte comme si j'étais un utilisateur particulier ») : son propre espace, vu comme un client
    if (a === 'moi') { vuComme = U.email; arbreActif = null; accueil(); }
  });
  const sel = $app.querySelector('#choix-arbre');
  if (sel) sel.onchange = () => ouvrirArbre(sel.value, sel.selectedOptions[0].dataset.v);
}
// 25/12/2026 : l'arbre gratuit est ouvert, la personne veut le livre : le bouton est là, plus seulement dans le mail. Le lien vient de HQ
// (comptes/<adresse>.lien_livre.<arbre>, comptes_clients.py) ; il rattache le paiement à l'arbre déjà commencé et disparaît une fois payé.
// 26/12/2026 : HQ ne voit le paiement qu'au bout de quelques minutes, une heure au pire. Au retour de la page Merci, le bouton de cet arbre se
// cache donc tout de suite, 24 heures : personne ne doit payer deux fois.
const lireJson = k => { try { return JSON.parse(lire(k) || 'null') || {}; } catch (e) { return {}; } };
const vientDeMerci = () => { try { const r = new URL(document.referrer); return r.origin === location.origin && /\/merci(\.html)?$/.test(r.pathname); } catch (e) { return false; } };
{ const c = lireJson('vr_commande'); if (c.g && c.a && vientDeMerci()) ecrire('vr_paye', JSON.stringify({a: c.a, t: c.t})); }
const vientDePayer = id => { const p = lireJson('vr_paye'); return p.a === id && Date.now() - p.t < 864e5; };
const lienAchat = (cpt, id) => { const u = ((cpt && cpt.lien_livre) || {})[id]; return /^https:\/\/buy\.stripe\.com\//.test(u || '') && !vientDePayer(id) ? u : ''; };
function brancherAchat(cpt) {   // la page Merci lit vr_commande : la bonne adresse, et pas le texte d'une nouvelle commande
  const p = ((cpt && cpt.inscription) || {}).pourqui === 'offrir' ? 'offrir' : 'moi';
  $app.querySelectorAll('[data-achat]').forEach(a => a.addEventListener('click', () => ecrire('vr_commande', JSON.stringify({t: Date.now(), p, g: 1, a: a.dataset.achat}))));
}
async function accueil() {
  if (U.admin && !vuComme) { U.prenom = U.prenom || 'Laurent'; return pageAdmin('accueil'); }
  const email = vuComme || U.email;
  // 26/12/2026 : une lecture en panne laissait « Un instant… » pour toujours, ou annonçait « Votre arbre n'est pas encore en ligne »
  let c, metas;
  try {
    c = await tenir(S.compte(email));
    metas = (await tenir(Promise.all((c.arbres || []).map(id => S.meta(id).catch(e => { if (e && e.code === 'permission-denied') return null; throw e; }))))).filter(Boolean);
  } catch (e) { console.error(e);
    if (horsLigne()) { $app.innerHTML = barre() + '<main class="page"><p><b>Pas de connexion internet.</b> Votre espace s’ouvrira tout seul dès qu’elle reviendra.</p></main>'; brancherBarre(); addEventListener('online', () => setTimeout(accueil, 500), {once: true}); return; }
    $app.innerHTML = barre() + `<main class="page"><p>Votre espace n’a pas pu s’ouvrir. Réessayez dans un instant, ou écrivez-nous à <a href="mailto:${CONTACT}">${CONTACT}</a>.</p></main>`; brancherBarre(); return; }
  if (!vuComme) U.prenom = c.prenom || '';
  // 02/11/2026 (D1) : un bon à tirer validé donne le PDF, même si la relecture a été refermée
  await Promise.all(metas.filter(m => m.livre && m.livre.etape === 'bat').map(async m => { m.validation = await S.validation(m.id).catch(() => null); }));
  const pdfPret = m => m.validation && m.livre && m.livre.pdf && m.livre.pdf.morceaux > 0;
  // 29/11/2026 (Laurent : « une unique interface pour feuilleter le livre et l'orienter ») : un seul bouton pour le livre,
  // et une phrase qui dit où il en est.
  const libLivre = m => m.validation ? 'Revoir mon livre validé' : 'Ouvrir mon livre';
  const ouEnEst = m => { const L = m.livre || {}, v = L.version ? ' ' + L.version : '';
    if (!pagesLivre(m)) return 'Votre livre se prépare : choisissez déjà son titre, son style et sa couverture.';
    if (L.etape === 'bat') return m.validation ? '' : `Bon à tirer${v} : à relire une dernière fois, puis à valider.`;
    if (L.etape === 'premier_jet') return `Premier jet${v} : à feuilleter et à commenter.`;
    return 'Votre livre est prêt à feuilleter.'; };
  // 02/12/2026 (audit UX, et NOTES-INTERFACE point 9) : quand le livre attend la personne (bon à tirer à valider, premier jet à
  // lire), il passe en premier et en bouton principal, avec la phrase qui dit quoi faire juste au-dessus ; sinon l'arbre reste devant.
  // Un seul bouton principal par carte : le PDF quand il est prêt, sinon l'action attendue.
  const aFaire = m => { const L = m.livre || {}; return pagesLivre(m) && ((L.etape === 'bat' && !m.validation) || L.etape === 'premier_jet'); };
  const boutons = m => {
    const princ = pdfPret(m) ? 'pdf' : accesLivre(m) && aFaire(m) ? 'livre' : 'arbre';
    const achat = accesLivre(m) ? '' : lienAchat(c, m.id);
    const b = {
      achat: achat ? `<a class="btn btn-2" data-achat="${esc(m.id)}" href="${esc(achat)}">Continuer et écrire le livre, 49 €</a>` : '',
      arbre: `<button class="btn ${princ === 'arbre' ? 'btn-1' : ''}" data-o="${esc(m.id)}">Ouvrir l’arbre généalogique</button>`,
      livre: accesLivre(m) && !(m.validation && m.validation.cadeau) ? `<button class="btn ${princ === 'livre' ? 'btn-1' : m.validation ? '' : 'btn-2'}" data-livre="${esc(m.id)}">${ICONE_LIVRE}${libLivre(m)}</button>` : '',
      feuil: pdfPret(m) && m.livre.pages > 0 ? `<button class="btn btn-1" data-feuil="${esc(m.id)}">${ICONE_LIVRE}Feuilleter mon livre</button>` : '',   // 03/12 : fusion avec l'audit UX
      pdf: pdfPret(m) ? `<button class="btn ${pdfPret(m) && m.livre.pages > 0 ? '' : 'btn-1'}" data-pdf="${esc(m.id)}">Télécharger le livre (PDF)</button>` : '',
      partager: !vuComme ? `<button class="btn" data-partager="${esc(m.id)}">Partager l’arbre</button>` : '',
      actes: m.n_actes > 0 ? `<button class="btn" data-actes="${esc(m.id)}">Dossier des actes (${m.n_actes})</button>` : ''};   // 18/12/2026 : actes reçus par mail
    return (princ === 'livre' ? ['livre', 'arbre', 'actes', 'partager'] : princ === 'pdf' ? ['feuil', 'pdf', 'livre', 'arbre', 'actes', 'partager'] : ['arbre', 'achat', 'livre', 'actes', 'partager']).map(k => b[k]).join('');
  };
  if (metas.length === 1 && !vuComme && !accesLivre(metas[0]) && !pdfPret(metas[0]) && !(metas[0].n_actes > 0)) return ouvrirArbre(metas[0].id, 'client');
  marquer({p: 'accueil'});
  document.title = 'Vos livres · Vos Racines';
  $app.innerHTML = barre() + `<main class="page accueil-espace">
    <div class="bienvenue"><img src="../img/sceau-simple.svg?v=paul" alt="" width="64" height="64"><div><h1>${U.prenom ? 'Bonjour ' + esc(U.prenom) : 'Bonjour'}, et bienvenue chez vous</h1>
      <p>${metas.length && metas.every(m => m.validation && m.validation.cadeau) ? 'Votre livre et votre arbre généalogique sont ici, à feuilleter quand vous voulez.' : 'C’est ici que l’histoire de votre famille prend forme : l’arbre généalogique d’abord, puis le livre, que nous relisons ensemble. Prenez votre temps, tout se garde.'}</p></div></div>
    <h2 class="titre-livres">${metas.length > 1 ? 'Vos livres' : 'Votre livre'}</h2>
    ${params.get('exemplaires') === 'merci' ? '<p class="etat-livre valide">Merci, votre commande d’exemplaires est bien reçue. Vous recevez une confirmation par e-mail, puis le lien de suivi dès l’expédition.</p>' : ''}
    ${metas.length ? `<div class="grille">${metas.map(m => `<article class="livre"><h2>${joli(m.titre)}</h2><p class="st">${joli(m.sous_titre || '')}</p>${m.validation && m.validation.cadeau ? '' : frise(m)}
      <div class="chiffres"><div><b>${m.n_ancetres || 0}</b><span>ancêtres</span></div><div><b>${m.n_personnes || 0}</b><span>personnes</span></div><div><b>${m.generations || 0}</b><span>générations</span></div></div>
      ${accesLivre(m) && aFaire(m) ? `<p class="etat-livre attend">${esc(ouEnEst(m))}</p>` : ''}
      <div class="rangee">${boutons(m)}</div>
      ${accesLivre(m) && ouEnEst(m) && !aFaire(m) ? `<p class="etat-livre">${esc(ouEnEst(m))}</p>` : ''}
      ${pdfPret(m) && !vuComme ? blocExemplaires(m) : ''}
      <p class="maj">${m.validation && !m.validation.cadeau ? `Validé le ${esc(dateFr(m.validation.quand))} · mis` : 'Mis'} à jour le ${esc(dateFr(m.maj))}</p></article>`).join('')}</div>`
    : c.inscription ? `<p><b>Votre inscription est confirmée.</b> Notre archiviste vous écrit par e-mail pour rassembler ce que vous savez de la famille. Votre arbre généalogique apparaîtra ici dès qu’il comptera une dizaine d’ancêtres.</p><p>Une question ? <a href="mailto:${CONTACT}">${CONTACT}</a></p>`
    : `<p>Votre arbre n’est pas encore en ligne. Nous vous écrirons dès qu’il le sera. Une question ? <a href="mailto:${CONTACT}">${CONTACT}</a></p>`}
    ${metas.length ? `<p class="mot-fin">Un souvenir, une photo, une question ? Écrivez-nous à <a href="mailto:${CONTACT}">${CONTACT}</a> : nous lisons tout et nous vous répondons.</p>` : ''}</main>`;
  brancherBarre();
  $app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => ouvrirArbre(b.dataset.o, 'client'));
  brancherAchat(c);
  $app.querySelectorAll('[data-actes]').forEach(b => b.onclick = () => dossierActes(metas.find(m => m.id === b.dataset.actes)));
  $app.querySelectorAll('[data-livre]').forEach(b => b.onclick = () => livre(metas.find(m => m.id === b.dataset.livre), false));
  $app.querySelectorAll('[data-pdf]').forEach(b => b.onclick = () => telechargerPdf(metas.find(m => m.id === b.dataset.pdf), S, b));
  $app.querySelectorAll('[data-feuil]').forEach(b => b.onclick = async () => { const m = metas.find(x => x.id === b.dataset.feuil);
    const {ouvrirFeuilleter} = await import('./feuilleter.js'); ouvrirFeuilleter(m, S, {pdf: bt => telechargerPdf(m, S, bt)}); });
  $app.querySelectorAll('[data-exemplaires]').forEach(b => b.onclick = () => { const m = metas.find(x => x.id === b.dataset.exemplaires);
    location.href = LIEN_EXEMPLAIRES + '?client_reference_id=' + encodeURIComponent('ex-' + m.id) + '&prefilled_email=' + encodeURIComponent(U.email || '') + '&locale=fr'; });
  $app.querySelectorAll('[data-partager]').forEach(b => b.onclick = () => pagePartage(metas.find(m => m.id === b.dataset.partager)));
}

// 09/11/2026 (retour de Benjamin : « cela m'aurait été utile de pouvoir partager l'arbre pour demander une vérification ») :
// un lien en lecture seule, sans compte, valable 30 jours, sans le livre ni les actes ; arrêt possible à tout moment.
async function pagePartage(meta) {
  marquer({p: 'partage', id: meta.id});
  arbreActif = {id: meta.id, version: 'partage'};
  document.title = `Partager ${meta.titre} · Vos Racines`;
  const lienDe = j => `${location.origin}${location.pathname}?partage=${j}`;
  const COMPTE_DEPUIS = new Date('2026-12-26T12:00:00+01:00');   // les ouvertures d'avant n'ont pas été comptées
  const ouvertures = x => { if (!x.ouvertures) return ''; const o = x.ouvertures, n = o.length; return !n ? (x.cree && x.cree.toDate && x.cree.toDate() < COMPTE_DEPUIS ? 'aucune ouverture depuis le 26 décembre' : 'pas encore ouvert') : `ouvert ${n === 1 ? 'une fois' : n + ' fois'}, ${n === 1 ? '' : 'la dernière '}le ${esc(dateFr(o[n - 1]))}`; };
  const rendre = async (nouveau = '') => {
    const liste = await S.mesPartages(meta.id).catch(() => []);
    $app.innerHTML = barre(meta.titre) + `<main class="page partage"><h1>Partager l’arbre</h1>
      <p>Pour faire vérifier les premières générations par un proche, envoyez-lui un lien : il verra l’arbre en lecture seule, sans créer de compte.</p>
      <ul class="petit"><li>Le lien montre l’arbre seulement : ni le livre, ni les actes, ni vos choix.</li><li>Les personnes vivantes y apparaissent sans date ni lieu.</li><li>Toute personne qui a le lien peut voir l’arbre pendant 30 jours (un an pour le lien d’un carton) ; vous pouvez l’arrêter quand vous voulez.</li>${meta.livre ? '<li>Si le livre est une surprise, choisissez bien à qui vous envoyez le lien : le titre de l’arbre s’affiche.</li>' : ''}</ul>
      ${nouveau ? `<div class="note" role="status"><label for="pt-lien"><b>Votre lien est prêt.</b> Envoyez-le à la personne de votre choix :</label><input id="pt-lien" readonly value="${esc(lienDe(nouveau))}">
        <div class="rangee pt-envoi">${navigator.share ? '<button class="btn btn-1" id="pt-partager">Envoyer…</button>' : ''}<a class="btn${navigator.share ? '' : ' btn-1'}" id="pt-mail" href="mailto:?subject=${encodeURIComponent(`L’arbre généalogique : ${meta.titre || ''}`)}&body=${encodeURIComponent(`Bonjour,\n\nVoici l’arbre généalogique de notre famille, préparé par Vos Racines. Pouvez-vous jeter un œil aux premières générations et me dire si vous voyez une erreur ?\n\n${lienDe(nouveau)}\n\nLe lien est valable 30 jours, sans compte à créer.`)}">Envoyer par e-mail</a><button class="btn" id="pt-copier">Copier le lien</button></div></div>` : ''}
      <label class="pt-pour" for="pt-pour">Pour qui ? <span class="petit">(facultatif, jamais montré à qui ouvre le lien)</span><input id="pt-pour" maxlength="60" autocomplete="off" placeholder="Mamie, mon frère Paul…"></label>
      <div class="rangee"><button class="btn${nouveau || liste.length ? '' : ' btn-1'}" id="pt-creer">${nouveau || liste.length ? 'Créer un autre lien' : 'Créer un lien de partage'}</button><button class="btn" id="pt-retour">Retour à mes livres</button></div>
      <h2>Un carton à imprimer</h2>
      <p>Pour ceux qui préfèrent le papier : une feuille A4 à imprimer et plier en deux, avec un code à scanner qui ouvre l’arbre sur le téléphone. À glisser dans une enveloppe. Le lien du carton reste valable un an.</p>
      <div class="rangee"><button class="btn" id="pt-carton">Préparer le carton</button></div>
      ${liste.length ? `<h2>Liens en cours</h2><ul class="pt-liste">${liste.map(x => `<li><span class="pt-qui"><b>${esc(x.pour || (x.cree && x.cree.toDate ? 'Lien du ' + dateFr(x.cree.toDate()) : 'Lien …' + x.j.slice(-6)))}</b><span class="petit">${ouvertures(x)}${x.ouvertures ? ' · ' : ''}valable jusqu’au ${esc(dateFr(x.expire.toDate()))}</span></span> <button class="btn" data-copier="${esc(x.j)}">Copier</button> <button class="btn" data-arreter="${esc(x.j)}">Arrêter ce partage</button></li>`).join('')}</ul>` : ''}</main>`;
    brancherBarre();
    $app.querySelector('#pt-retour').onclick = () => accueil();
    // 04/12/2026 (Laurent, idée reprise de Branchette) : un carton A4 à plier en deux, avec un QR code vers un lien d'un an
    $app.querySelector('#pt-carton').onclick = async e => { const bt = e.target; bt.disabled = true; bt.textContent = 'Préparation du carton…';
      try { const j = await S.partager(meta, 365, 'Carton imprimé'); if (j) ecrire('vr_mien_' + j, '1'); await carton(meta, lienDe(j), new Date(Date.now() + 365 * 864e5)); rendre(); }
      catch (x) { console.error(x); bt.disabled = false; bt.textContent = 'Le carton n’a pas pu être préparé, réessayer'; } };
    $app.querySelector('#pt-creer').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Création du lien…';
      try { const j = await S.partager(meta, 30, ($app.querySelector('#pt-pour').value || '').trim()); ecrire('vr_mien_' + j, '1'); rendre(j); } catch (x) { console.error(x); e.target.disabled = false; e.target.textContent = 'Le lien n’a pas pu être créé, réessayer'; } };
    const copier = async (t, b) => { try { await navigator.clipboard.writeText(t); b.textContent = 'Copié'; } catch (x) { const i = $app.querySelector('#pt-lien'); if (i) i.select(); } };
    const c = $app.querySelector('#pt-copier'); if (c) c.onclick = () => copier(lienDe(nouveau), c);
    const sh = $app.querySelector('#pt-partager'); if (sh) sh.onclick = () => navigator.share({title: `L’arbre généalogique : ${meta.titre || ''}`, text: 'Voici l’arbre généalogique de notre famille (lien valable 30 jours, sans compte à créer) :', url: lienDe(nouveau)}).catch(() => {});
    $app.querySelectorAll('[data-copier]').forEach(b => b.onclick = () => copier(lienDe(b.dataset.copier), b));
    // 02/12/2026 (audit UX) : arrêter un partage se confirme d'un second clic (le lien envoyé cesse de marcher pour tout le monde)
    $app.querySelectorAll('[data-arreter]').forEach(b => b.onclick = async () => {
      if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = 'Confirmer : arrêter ce lien'; b.classList.add('btn-1'); return; }
      b.disabled = true; try { await S.arreterPartage(b.dataset.arreter); rendre(); } catch (x) { console.error(x); b.disabled = false; b.textContent = 'L’arrêt n’a pas marché, réessayer'; } });
  };
  rendre();
}

// 04/12/2026 : le carton à imprimer (A4 à l'italienne, plié en deux : à droite la face, à gauche le dos). Le QR code est tracé
// en SVG par vendor/qrcode.js (qrcode-generator 1.4.4, Kazuhiko Arase, licence MIT), chargé seulement ici.
const chargerQR = () => window.qrcode ? Promise.resolve(window.qrcode) : new Promise((ok, ko) => {
  const sc = document.createElement('script'); sc.src = 'vendor/qrcode.js'; sc.onload = () => ok(window.qrcode); sc.onerror = ko; document.head.appendChild(sc); });
async function qrSVG(texte) {
  const Q = await chargerQR(), q = Q(0, 'M'); q.addData(texte); q.make();
  const n = q.getModuleCount(), m = 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg class="ct-qr" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" role="img" aria-label="Code à scanner"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#2A231D"/></svg>`;
}
async function carton(meta, lien, jusqua) {
  const qr = await qrSVG(lien), court = lien.replace(/^https?:\/\//, '');
  const z = document.createElement('div'); z.id = 'carton'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', 'Carton à imprimer');
  z.innerHTML = `<div class="ct-outils"><button class="btn btn-1" id="ct-imprimer">Imprimer</button><button class="btn" id="ct-fermer">Fermer</button>
      <span class="ct-aide">A4 à l’italienne, sans marges si possible ; puis pliez la feuille en deux le long des pointillés.</span></div>
    <div class="ct-cadre"><div class="ct-feuille">
      <section class="ct-dos"><p>Cet arbre généalogique a été réalisé par <b>Vos Racines</b>, à partir des registres paroissiaux et d’état civil.</p>
        <p>Le code ouvre l’arbre en lecture seule, sans compte à créer${jusqua ? `, jusqu’au ${esc(dateFr(jusqua))}` : ''}.</p><p class="ct-site">vosracines.fr</p></section>
      <section class="ct-face"><p class="ct-sur">L’arbre généalogique</p><h1>${esc(meta.titre || 'de notre famille')}</h1>${meta.sous_titre ? `<p class="ct-sous">${esc(meta.sous_titre)}</p>` : ''}
        ${qr}<p class="ct-mode">Scannez ce code avec l’appareil photo de votre téléphone</p><p class="ct-lien">${esc(court)}</p></section>
    </div></div>`;
  document.body.appendChild(z); document.body.classList.add('avec-carton');
  const ajuster = () => { const f = z.querySelector('.ct-feuille'), c = z.querySelector('.ct-cadre'); f.style.transform = ''; const k = Math.min(1, (c.clientWidth - 16) / f.offsetWidth);
    f.style.transform = `scale(${k})`; c.style.height = (f.offsetHeight * k + 16) + 'px'; };
  const fermer = () => { removeEventListener('resize', ajuster); z.remove(); document.body.classList.remove('avec-carton'); };
  addEventListener('resize', ajuster); ajuster();
  z.querySelector('#ct-imprimer').onclick = () => window.print();
  z.querySelector('#ct-fermer').onclick = fermer;
  return new Promise(ok => z.querySelector('#ct-fermer').addEventListener('click', ok));
}

// Page publique d'un lien de partage : pas de connexion, l'arbre en lecture seule
async function ouvrirPartage(j) {
  $app.innerHTML = '<div class="chargement">Chargement de l’arbre…</div>';
  let d = null;
  try { d = await S.partage(j); } catch (e) { console.error(e); }
  if (!d) { $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}<h1>Ce lien n’est plus valable</h1><p>Le partage a été arrêté ou a expiré. Demandez un nouveau lien à la personne qui vous l’a envoyé.</p></div></main>`; return; }
  // une ouverture par lien et par visite ; pas celles de l'auteur du lien, sur l'appareil où il l'a créé
  let vu = lire('vr_mien_' + j); try { vu = vu || sessionStorage.getItem('vr_vu_' + j); sessionStorage.setItem('vr_vu_' + j, '1'); } catch (e) {}
  if (!vu && S.ouvertPartage) S.ouvertPartage(j);
  document.title = `${d.titre} · Vos Racines`;
  $app.innerHTML = `<header class="barre">${LOGO}<span class="titre-livre">${esc(d.titre)}</span></header>
    <div class="bandeau-admin bandeau-partage"><span>Arbre partagé en lecture seule${d.expire ? `, jusqu’au ${esc(dateFr(d.expire))}` : ''}. Réalisé par <a href="https://vosracines.fr" target="_blank" rel="noopener">Vos Racines</a>.</span></div><div id="arbre"></div>`;
  caler();
  creerArbre(document.getElementById('arbre'), d, {admin: false, image: null, partage: true});
}
// 29/11/2026 (Laurent : « il faut une unique interface pour feuilleter le livre et l'orienter : il ne faut pas deux endroits
// différents ») : « Mon livre » réunit la relecture et l'orientation. Les pages quand elles sont publiées et ouvertes, les choix
// (titre, style, couverture, mot d'ouverture, quatrième…) avant, dans et après elles ; sans pages, les choix seuls.
const pagesLivre = m => !!(m && m.livre && m.livre.pages > 0 && (m.relecture || m.orientation || (U && U.admin)));
const accesLivre = m => !!m && (pagesLivre(m) || !!m.orientation || !!(U && U.admin && m.proposition));
async function livre(meta, admin, pos = null) {
  marquer({p: 'relire', id: meta.id, adm: !!admin});
  pos = pos || memLivre[meta.id] || {};
  arbreActif = {id: meta.id, version: 'relecture'};
  document.title = `Mon livre : ${meta.titre} · Vos Racines`;
  const vArbre = admin && U.admin && !vuComme ? 'admin' : 'client';
  const bascule = `<button class="btn bascule" data-bascule title="Voir l’arbre généalogique">${ICONE_ARBRE}<span class="lib-long">L’arbre généalogique</span><span class="lib-court">L’arbre</span></button>`;
  if (pagesLivre(meta)) {
    $app.innerHTML = barre(meta.titre, '', bascule) + '<div id="relecture"></div>';
    ouvrirRelecture(document.getElementById('relecture'), meta, S, U, {admin, ...pos});
  } else {
    $app.innerHTML = barre(meta.titre, '', bascule) + '<main class="page"><div id="orientation"></div></main>';
    ouvrirOrientation(document.getElementById('orientation'), meta, S, U, {admin}).catch(e => { console.error(e); document.getElementById('orientation').innerHTML = `<p>Cette page n’a pas pu s’ouvrir. Réessayez dans un instant, ou écrivez-nous à <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`; });
  }
  brancherBarre();
  $app.querySelector('[data-bascule]').onclick = () => ouvrirArbre(meta.id, vArbre);
}
const relecture = livre;
const dateFr = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? d : x.toLocaleDateString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric'}).replace(/^1 /, '1er '); };

// 18/12/2026 (Laurent) : dossier des actes. Chaque acte envoyé par mail (abonnement « Un ancêtre par semaine ») y entre :
// liste JSON dans arbres/<id>/images/_actes, image dans arbres/<id>/images/<img>, écrits depuis HQ (tools/archiviste/abonnements.py).
async function dossierActes(meta) {
  marquer({p: 'actes', id: meta.id});
  document.title = `Dossier des actes : ${meta.titre} · Vos Racines`;
  $app.innerHTML = '<div class="chargement">Chargement des actes…</div>';
  let L = [];
  try { let v = (await S.image(meta.id, '_actes')) || '[]'; if (!v.trim().startsWith('[')) v = await (await fetch(v)).text(); L = JSON.parse(v); } catch (e) { console.error(e); }
  L.sort((a, b) => (b.le || '').localeCompare(a.le || ''));
  $app.innerHTML = barre() + `<main class="page dossier-actes"><button class="btn" data-retour>← Retour</button>
    <h1>Dossier des actes</h1><p class="st">${esc(meta.titre)} : ${L.length} acte${L.length > 1 ? 's' : ''} reçu${L.length > 1 ? 's' : ''}, du plus récent au plus ancien.</p>
    ${L.length ? L.map((x, i) => `<article class="acte"><p class="maj">Reçu le ${esc(dateFr(x.le))}</p><h2>${esc(x.titre)}</h2>
      <figure><img data-img="${esc(x.img)}" alt="Image de l’acte : ${esc(x.titre)}" loading="lazy"></figure>
      <p class="histoire">${esc(x.histoire || '').replace(/\n+/g, '</p><p class="histoire">')}</p>
      <details><summary>Transcription et explication</summary><pre class="texte-acte">${esc(x.texte || '')}</pre></details></article>`).join('')
    : '<p>Les actes que nous vous envoyons par mail viendront se ranger ici.</p>'}</main>`;
  brancherBarre();
  $app.querySelector('[data-retour]').onclick = () => accueil();
  for (const im of $app.querySelectorAll('img[data-img]')) S.image(meta.id, im.dataset.img).then(u => { if (u) im.src = u; }).catch(() => {});
}

async function ouvrirArbre(id, version) {
  marquer({p: 'arbre', id, v: version});
  arbreActif = {id, version};
  $app.innerHTML = '<div class="chargement">Chargement de l’arbre…</div>';
  let d;
  try { d = await tenir(S.arbre(id, version)); } catch (e) { console.error(e); $app.innerHTML = barre() + `<main class="page"><p>Cet arbre n’a pas pu être ouvert. Réessayez dans un instant, ou écrivez-nous à <a href="mailto:${CONTACT}">${CONTACT}</a>.</p></main>`; brancherBarre(); return; }
  document.title = `${d.titre} · Vos Racines`;
  let sel = '';
  if (U.admin && !vuComme) {
    const tous = (await S.tousArbres()).filter(a => !a.remplace_par || a.id === id);   // 28/12/2026 (Laurent) : un brouillon remplacé par son livre prêtait à confusion
    sel = `<label class="cache-visuel" for="choix-arbre">Choisir un arbre</label><select id="choix-arbre">${tous.map(a => ['admin', 'client'].map(v => `<option value="${esc(a.id)}" data-v="${v}" ${a.id === id && v === version ? 'selected' : ''}>${esc(a.titre)}${v === 'client' ? ' (vue client)' : ''}</option>`).join('')).join('')}</select>`;
  }
  const m = await S.meta(id).catch(() => null), livreOk = accesLivre(m);
  const libLivre = 'Mon livre';
  const cpt = livreOk || (U.admin && !vuComme) ? null : await S.compte(vuComme || U.email).catch(() => null), achat = lienAchat(cpt, id);
  $app.innerHTML = barre(d.titre, sel, livreOk ? `<button class="btn bascule" data-bascule title="Ouvrir mon livre">${ICONE_LIVRE}<span class="lib-long">${libLivre}</span><span class="lib-court">${libLivre}</span></button>`
    : achat ? `<a class="btn btn-1 bascule" data-achat="${esc(id)}" href="${esc(achat)}"><span class="lib-long">Continuer et écrire le livre, 49 €</span><span class="lib-court">Le livre, 49 €</span></a>` : '') + '<div id="arbre"></div>';
  brancherBarre();
  brancherAchat(cpt);
  if (livreOk) $app.querySelector('[data-bascule]').onclick = async () => {
    if (m.livre && m.livre.etape === 'bat' && !('validation' in m)) m.validation = await S.validation(id).catch(() => null);
    relecture(m, U.admin && !vuComme);
  };
  creerArbre(document.getElementById('arbre'), d, {admin: U.admin && version === 'admin', image: nom => S.image(id, nom)});
}

// ---------------------------------------------------------------- administration
// 02/11/2026 (Laurent) : l'administration part des clients, plus des arbres. Les adresses Gmail qui ne diffèrent
// que par des points (lu.ouvry et luouvry) sont la même boîte : une seule ligne.
const cleEmail = e => {
  let [l, d] = String(e || '').trim().toLowerCase().split('@');
  if (!d) return l || '';
  if (d === 'googlemail.com') d = 'gmail.com';
  if (d === 'gmail.com') l = l.split('+')[0].replace(/\./g, '');
  return l + '@' + d;
};
// 16/12/2026 (Laurent : « voir la liste des derniers signup ») : inscriptions gratuites du site (comptes.inscription), les plus récentes d'abord.
// État : « confirmée » quand la personne a cliqué le lien et que HQ a créé sa commande (inscription_traitee), sinon « lien pas encore cliqué ».
// Un clic sur l'adresse filtre la liste des clients sur cette personne.
function dessinerInscrits(el, comptes) {
  const L = comptes.filter(c => c.inscription && c.inscription.demande).sort((a, b) => String(b.inscription.demande).localeCompare(String(a.inscription.demande)));
  if (!L.length) { el.innerHTML = ''; return; }
  const quand = t => { const d = new Date(String(t).replace(' ', 'T')); return isNaN(d) ? esc(String(t).slice(0, 16)) : d.toLocaleString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}); };
  const pour = i => i.pourqui === 'offrir' ? `cadeau${i.dest_prenom ? ' pour ' + esc(i.dest_prenom) : ''}` : i.pourqui === 'reunion' ? 'deux familles' : 'pour soi';
  const ligne = c => `<tr><td>${quand(c.inscription.demande)}</td><td>${esc(c.inscription.prenom || c.prenom || '')}</td><td><button class="btn-lien" data-insc="${esc(c.email)}">${esc(c.email)}</button></td><td>${pour(c.inscription)}</td><td>${c.inscription_traitee ? 'confirmée' : '<i>lien pas encore cliqué</i>'}</td></tr>`;
  const tete = '<thead><tr><th>Quand</th><th>Prénom</th><th>Adresse</th><th>Pour qui</th><th>État</th></tr></thead>';
  const N = 10, conf = L.filter(c => c.inscription_traitee).length;
  el.innerHTML = `<h2 class="sv-h2">Dernières inscriptions</h2>
    <p class="vs-tete"><b>${L.length}</b> inscription${L.length > 1 ? 's' : ''} gratuite${L.length > 1 ? 's' : ''} depuis le site, dont <b>${conf}</b> confirmée${conf > 1 ? 's' : ''}.</p>
    <table class="adm-visites adm-inscrits">${tete}<tbody>${L.slice(0, N).map(ligne).join('')}</tbody></table>
    ${L.length > N ? `<details class="vs-detail"><summary>Voir les ${L.length - N} plus anciennes</summary><table class="adm-visites adm-inscrits">${tete}<tbody>${L.slice(N).map(ligne).join('')}</tbody></table></details>` : ''}`;
}
// 18/11/2026 (conseil de Paul après 500 flyers) : visiteurs uniques de la page d'accueil et adresses reçues, jour par jour.
// 22/12/2026 (Laurent : « le nombre de personnes qui sont venues sur le site, le trafic et combien de personnes ont créé un compte,
// en fonction du temps ») : sur la période choisie à l'accueil ; au-delà de 45 jours, une barre par semaine.
const DEBUT_MESURE = '2026-11-18';
const PERIODES = [['7', '7 jours'], ['30', '30 jours'], ['tout', 'Depuis le début']];
let periode = PERIODES.some(p => p[0] === lire('vr-periode')) ? lire('vr-periode') : '30';
const jourParis = d => new Intl.DateTimeFormat('fr-CA', {timeZone: 'Europe/Paris'}).format(d);   // AAAA-MM-JJ
const debutDe = p => p === 'tout' ? null : jourParis(new Date(Date.now() - (+p - 1) * 864e5));   // premier jour de la période, aujourd'hui compris
const libPeriode = p => p === 'tout' ? 'depuis le début' : `sur ${p} jours`;
function dessinerVisites(el, visites, comptes) {
  const d0 = debutDe(periode), DEB = d0 && d0 > DEBUT_MESURE ? d0 : DEBUT_MESURE, V = {}, A = {}, F = {}, src = {};
  const nomSrc = x => ({direct: 'accès direct', 'com.google.android.googlequicksearchbox': 'Google (appli)', 'com.google.android.gm': 'Gmail'}[x]
    || (/(^|\.)google\./.test(x) ? 'Google' : /facebook/.test(x) ? 'Facebook' : /instagram/.test(x) ? 'Instagram' : /flyer|bal|qr|papier/.test(x) ? 'flyer' : x));
  for (const v of visites) { const j = String(v.id).slice(0, 10); if (j < DEB) continue; V[j] = (V[j] || 0) + 1; if (/flyer|bal|qr|papier/.test(v.src)) F[j] = (F[j] || 0) + 1; const k = nomSrc(v.src || 'direct'); src[k] = (src[k] || 0) + 1; }
  for (const c of comptes) { const d = c.inscription && c.inscription.demande; if (d) { const j = String(d).slice(0, 10); if (j >= DEB) A[j] = (A[j] || 0) + 1; } }
  const jours = []; for (let t = Date.now(); jours.length < 800; t -= 864e5) { const j = jourParis(new Date(t)); if (j < DEB) break; jours.unshift(j); }
  const lib = (j, long) => new Date(j + 'T12:00:00').toLocaleDateString('fr-FR', long ? {weekday: 'short', day: 'numeric', month: 'short'} : {day: 'numeric', month: 'numeric'});
  // une case par jour, ou par semaine (du lundi au dimanche) au-delà de 45 jours
  let cases;
  if (jours.length <= 45) cases = jours.map(j => ({j: [j], court: lib(j), long: lib(j, 1)}));
  else { cases = []; for (const j of jours) { const d = new Date(j + 'T12:00:00'); if (!cases.length || d.getDay() === 1) cases.push({j: []}); cases[cases.length - 1].j.push(j); }
    cases.forEach(c => { c.court = lib(c.j[0]); c.long = 'semaine du ' + lib(c.j[0], 1); }); }
  const somme = (k, c) => c.j.reduce((n, j) => n + (k[j] || 0), 0);
  cases.forEach(c => { c.v = somme(V, c); c.a = somme(A, c); c.f = somme(F, c); });
  const TV = cases.reduce((n, c) => n + c.v, 0), TA = cases.reduce((n, c) => n + c.a, 0);
  const pct = (a, v) => v ? (100 * a / v).toLocaleString('fr-FR', {maximumFractionDigits: 1}) + '\u00a0%' : '';
  const sources = Object.entries(src).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, n]) => `${esc(s)} ${n}`).join(' · ');
  const W = Math.round(Math.max(320, Math.min(640, el.clientWidth || 640))), H = 210, G = 30, B = 26, HAUT = 18, n = cases.length, pw = W - G - 6, slot = pw / n;
  const bw = Math.max(3, Math.min(22, slot * 0.36)), max = Math.max(4, ...cases.map(c => c.v), ...cases.map(c => c.a));
  const pas = max <= 5 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : max <= 60 ? 10 : 25, haut = Math.ceil(max / pas) * pas;
  const Y = v => H - B - v / haut * (H - B - HAUT);
  const ecrireVal = n <= 16;   // valeurs au-dessus des barres seulement quand elles ont la place
  const barre = (x, v, cl) => { if (!v) return ''; const y = Y(v), h = H - B - y, r = Math.min(4, bw / 2, h);
    return `<path class="${cl}" d="M${x.toFixed(1)} ${H - B} V${(y + r).toFixed(1)} Q${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)} H${(x + bw - r).toFixed(1)} Q${(x + bw).toFixed(1)} ${y.toFixed(1)} ${(x + bw).toFixed(1)} ${(y + r).toFixed(1)} V${H - B}Z"/>`
      + (ecrireVal ? `<text class="vs-val" x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}">${v}</text>` : ''); };
  let grille = ''; for (let v = pas; v <= haut; v += pas) grille += `<line class="vs-grille" x1="${G}" x2="${W - 6}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="vs-axe" x="${G - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>`;
  const tous = n <= 10 ? 1 : Math.ceil(n / 7);
  const groupes = cases.map((c, k) => { const x0 = G + k * slot + slot / 2 - bw - 1;
    return `<g class="vs-jour" data-k="${k}"><rect class="vs-cible" x="${(G + k * slot).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${H}"/>${barre(x0, c.v, 'vs-v')}${barre(x0 + bw + 2, c.a, 'vs-a')}`
      + ((n - 1 - k) % tous ? '' : `<text class="vs-axe" x="${(G + k * slot + slot / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(c.court)}</text>`) + '</g>'; }).join('');
  el.innerHTML = `<h2 class="sv-h2">Visites du site et comptes créés</h2>
    <p class="vs-tete"><b>${TV}</b> visiteur${TV > 1 ? 's' : ''} et <b>${TA}</b> compte${TA > 1 ? 's' : ''} créé${TA > 1 ? 's' : ''} ${d0 && d0 >= DEBUT_MESURE ? libPeriode(periode) : 'depuis le 18/11 (début de la mesure)'}${TV ? ` : taux de transformation <b>${pct(TA, TV)}</b>` : ''}</p>
    <p class="vs-legende"><span><i class="vs-v"></i>Visiteurs du site (page d’accueil)</span><span><i class="vs-a"></i>Comptes créés (inscription gratuite)</span></p>
    <div class="vs-graphe"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visiteurs et comptes créés ${esc(libPeriode(periode))}">${grille}<line class="vs-base" x1="${G}" x2="${W - 6}" y1="${H - B}" y2="${H - B}"/>${groupes}</svg><div class="vs-bulle" hidden></div></div>
    ${sources ? `<p class="petit">D’où viennent les visiteurs : ${sources}.</p>` : ''}
    <details class="vs-detail"><summary>Voir le tableau</summary><table class="adm-visites"><thead><tr><th>${jours.length > 45 ? 'Semaine' : 'Jour'}</th><th>Visiteurs</th><th>dont flyer</th><th>Comptes</th><th>Taux</th></tr></thead><tbody>
    ${cases.slice().reverse().map(c => `<tr><td>${esc(c.long)}</td><td>${c.v}</td><td>${c.f}</td><td>${c.a}</td><td>${pct(c.a, c.v)}</td></tr>`).join('')}
    </tbody></table></details>`;
  const g = el.querySelector('.vs-graphe'), bulle = g.querySelector('.vs-bulle'), svg = g.querySelector('svg');
  g.querySelectorAll('.vs-jour').forEach(gr => {
    const k = +gr.dataset.k, c = cases[k];
    const montrer = () => { g.querySelectorAll('.vs-jour').forEach(x => x.classList.toggle('actif', x === gr));
      bulle.innerHTML = `<b>${esc(c.long)}</b><br>${c.v} visiteur${c.v > 1 ? 's' : ''}${c.f ? `, dont ${c.f} flyer` : ''}<br>${c.a} compte${c.a > 1 ? 's' : ''} créé${c.a > 1 ? 's' : ''}${c.v ? ` · taux ${pct(c.a, c.v)}` : ''}`;
      bulle.hidden = false; const r = svg.getBoundingClientRect(), cx = (G + (k + .5) * slot) / W * r.width;
      bulle.style.left = Math.max(0, Math.min(r.width - bulle.offsetWidth, cx - bulle.offsetWidth / 2)) + 'px'; };
    gr.addEventListener('pointerenter', montrer); gr.addEventListener('pointerdown', montrer);
  });
  g.addEventListener('pointerleave', () => { bulle.hidden = true; g.querySelectorAll('.vs-jour').forEach(x => x.classList.remove('actif')); });
}
// 16/11/2026 (Laurent) : en haut de l'admin, les indicateurs dans le temps (cumul jour par jour).
// Inscriptions = commandes reçues (codes promo compris) ; clients = commandes payées avec un montant ; livres finis = bons à tirer validés ;
// chiffre d'affaires = montants payés (Stripe, en centimes dans commande.json). Une petite courbe par indicateur, pas d'axe double.
// 22/12/2026 (Laurent : « sélectionner une temporalité, une semaine, trente jours, depuis le début, et que les graphes soient faits en
// fonction ») : sur 7 ou 30 jours, le grand chiffre est ce qui s'est passé pendant la période et la courbe part de zéro ; le total reste dessous.
function dessinerKpis(el, suivis, arbres) {
  const jour = d => { const t = typeof d === 'number' ? (d < 1e12 ? d * 1000 : d) : Date.parse(d); return isNaN(t) ? null : new Date(new Date(t).toDateString()).getTime(); };
  const paye = x => x.paiement === 'paid' && (+x.montant || 0) > 0;
  // 11/12/2026 : les exemplaires comptent dans le chiffre d'affaires (net des remboursements) ; un acheteur d'exemplaires qui n'a pas payé de livre compte une fois parmi les clients payants
  const ventes = (window.__ventes || []).filter(x => (+x.montant || 0) > 0);
  const dejaPayants = new Set(suivis.filter(paye).map(x => String(x.email || x.offreur_email || '').toLowerCase()));
  const vus = new Set(); const ventesPremieres = ventes.slice().sort((a, b) => String(a.quand).localeCompare(String(b.quand))).filter(x => { const e = String(x.email || '').toLowerCase(); if (!e || dejaPayants.has(e) || vus.has(e)) return false; vus.add(e); return true; });
  const series = [
    ['Inscriptions', suivis.map(x => [jour(x.cree), 1]), v => String(v)],
    ['Clients payants', [...suivis.filter(paye).map(x => [jour(x.cree), 1]), ...ventesPremieres.map(x => [jour(x.quand), 1])], v => String(v)],
    ['Livres finis', arbres.filter(a => a.validation && a.validation.quand).map(a => [jour(a.validation.quand), 1]), v => String(v)],
    ['Chiffre d’affaires', [...suivis.filter(paye).map(x => [jour(x.cree), (+x.montant || 0) / 100]), ...ventes.map(x => [jour(x.quand), +x.montant || 0])], v => v.toLocaleString('fr-FR', {maximumFractionDigits: 0}) + ' €'],
  ].map(([t, ev, f]) => [t, ev.filter(e => e[0] !== null), f]);
  const tous = series.flatMap(s => s[1].map(e => e[0])); if (!tous.length) { el.hidden = true; return; }
  const J = 864e5, fin = jour(Date.now()), d0 = debutDe(periode);
  const debut = d0 ? jour(d0 + 'T12:00:00') : Math.min(...tous) - J, n = Math.round((fin - debut) / J) + 1;
  const W = 300, H = 64, X = i => i / Math.max(1, n - 1) * W;
  const date = i => new Date(debut + i * J + J / 2).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
  el._cum = [];
  el.innerHTML = series.map(([t, ev, f], k) => {
    let avant = 0; const pas = new Array(n).fill(0);
    ev.forEach(e => { const i = Math.round((e[0] - debut) / J); if (i < 0) avant += e[1]; else if (i < n) pas[i] += e[1]; });   // arrondi : les changements d'heure font des jours de 23 ou 25 h
    const cum = []; let c = 0; for (let i = 0; i < n; i++) { c += pas[i]; cum.push(c); }
    const periodeVal = cum[n - 1], total = avant + periodeVal;
    const max = Math.max(1, ...cum), Y = v => H - 3 - v / max * (H - 8);
    let d = `M0 ${Y(cum[0]).toFixed(1)}`; cum.forEach((v, i) => { if (i) d += ` H${X(i).toFixed(1)} V${Y(v).toFixed(1)}`; });
    const sem = cum[n - 1] - cum[Math.max(0, n - 8)];
    el._cum[k] = cum;
    const grand = d0 ? (periodeVal ? '+' + f(periodeVal) : '0') : f(total);
    const sous = d0 ? `${f(total)} au total` : (sem ? '+' + f(sem) + ' en 7 jours' : 'rien en 7 jours');
    return `<figure class="kpi" data-k="${k}"><figcaption>${esc(t)}</figcaption><b>${esc(grand)}</b><span class="petit">${esc(sous)}</span>
      <div class="kpi-g"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(t)} ${esc(libPeriode(periode))} : ${esc(grand)}">
        <path d="${d} V${H} H0Z" class="kpi-aire"/><path d="${d}" class="kpi-ligne"/><line class="kpi-curseur" x1="0" x2="0" y1="0" y2="${H}" hidden/></svg>
        <div class="kpi-bulle" hidden></div></div><div class="kpi-axe petit"><span>${esc(date(0))}</span><span>aujourd’hui</span></div></figure>`;
  }).join('');
  el.querySelectorAll('.kpi').forEach(fg => {
    const k = +fg.dataset.k, g = fg.querySelector('.kpi-g'), svg = g.querySelector('svg'), cur = svg.querySelector('.kpi-curseur'), bulle = g.querySelector('.kpi-bulle'), f = series[k][2];
    const montrer = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left) / r.width * (n - 1))));
      cur.setAttribute('x1', X(i)); cur.setAttribute('x2', X(i)); cur.hidden = false; bulle.hidden = false;
      bulle.textContent = `${date(i)} : ${d0 ? '+' : ''}${f(el._cum[k][i])}`; const px = i / Math.max(1, n - 1) * r.width; bulle.style.left = Math.max(0, Math.min(r.width - bulle.offsetWidth, px - bulle.offsetWidth / 2)) + 'px'; };
    g.addEventListener('pointermove', montrer); g.addEventListener('pointerdown', montrer);
    g.addEventListener('pointerleave', () => { cur.hidden = true; bulle.hidden = true; });
  });
}
// 22/12/2026 (Laurent : « la liste des derniers paiements, en clair, avec qui il a fait, le montant et ce qu'il a acheté ») :
// paiements Stripe de la période (sans les commandes à 0 € par code promo, comptées à part) ; un clic sur le nom ouvre ses échanges.
function dessinerPaiements(el, P, suivis) {
  const d0 = debutDe(periode), dans = q => !d0 || String(q).slice(0, 10) >= d0;
  const tous = (P && P.paiements) || [];
  const L = tous.filter(x => x.montant > 0 && dans(x.quand));
  const promo = tous.filter(x => !(x.montant > 0) && x.remise > 0 && dans(x.quand)).length, essais = tous.filter(x => x.essai && dans(x.quand)).length;
  const parEmail = new Map(); suivis.forEach(s => (s.emails || []).forEach(e => parEmail.set(String(e).toLowerCase(), s)));
  const ventes = window.__ventes || [];
  const eur = v => v.toLocaleString('fr-FR', {minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2}) + '\u00a0€';
  const quand = t => { const d = new Date(t); return isNaN(d) ? esc(String(t).slice(0, 16)) : d.toLocaleString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}); };
  const total = L.reduce((n, x) => n + x.montant, 0);
  const rembDe = x => { const v = ventes.find(y => String(y.quand).slice(0, 16) === String(x.quand).slice(0, 16)); return v ? Math.max(0, Math.round((x.montant - v.montant) * 100) / 100) : 0; };
  const rembTotal = L.reduce((n, x) => n + rembDe(x), 0);
  const memeNom = (a, b) => { const n = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return !a || !b || n(b).includes(n(a).split(' ')[0]) || n(a).includes(n(b).split(' ')[0]); };
  const li = x => { const s = parEmail.get(x.email), client = s && s.client, nom = (client || x.nom || x.email || 'Client') + (client && x.nom && !memeNom(client, x.nom) && !String(x.email).includes(String(x.nom).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().split(' ').pop()) ? ` (payé par ${x.nom})` : '');
    const v = ventes.find(y => String(y.quand).slice(0, 16) === String(x.quand).slice(0, 16)), remb = v ? Math.round((x.montant - v.montant) * 100) / 100 : 0;
    const cle = s && (s.emails || [])[0] ? cleEmail(s.emails[0]) : '';
    return `<li class="pai"><div class="pai-l1"><b class="pai-m">${eur(x.montant)}</b><span>${esc(x.quoi)}</span></div>
      <div class="pai-l2 petit">${cle ? `<button class="btn-lien" data-suivi="${esc(cle)}">${esc(nom)}</button>` : `<b>${esc(nom)}</b>`}${x.ville ? ' · ' + esc(x.ville) : ''} · ${quand(x.quand)}${remb > 0 ? ` · <b>${eur(remb)} remboursés</b>` : ''}</div></li>`; };
  const N = 8, dernier = tous.find(x => x.montant > 0);
  el.innerHTML = `<h2 class="sv-h2">Derniers paiements</h2>` + (!P ? '<p class="petit">Pas encore de données : HQ les envoie dans les dix minutes.</p>'
    : (L.length ? `<p class="vs-tete"><b>${L.length}</b> paiement${L.length > 1 ? 's' : ''} ${libPeriode(periode)}, <b>${eur(total)}</b> encaissés${rembTotal ? `, dont ${eur(rembTotal)} remboursés depuis` : ''}.</p><ul class="pai-liste">${L.slice(0, N).map(li).join('')}</ul>${L.length > N ? `<details class="vs-detail"><summary>Voir les ${L.length - N} autres</summary><ul class="pai-liste">${L.slice(N).map(li).join('')}</ul></details>` : ''}`
      : `<p>Aucun paiement ${libPeriode(periode)}${dernier ? ` ; le dernier date du ${quand(dernier.quand)}` : ''}.</p>`)
    + (promo || essais ? `<p class="petit">Aussi ${libPeriode(periode)} : ${[promo ? `${promo} commande${promo > 1 ? 's' : ''} avec un code promo (0 €)` : '', essais ? `${essais} abonnement${essais > 1 ? 's' : ''} en essai gratuit` : ''].filter(Boolean).join(' et ')}.</p>` : ''));
}
// 17/11/2026 (Laurent) : en haut de l'admin, les deux ou trois arbres sur lesquels l'archiviste travaille, et la file ; pas le détail.
function blocTravail(t) {
  if (!t) return '';
  const h = x => String(x || '').slice(11, 16);
  const ligne = e => e.quoi === 'recherche' ? `<li><b>${esc(e.arbre || e.qui)}</b>${e.arbre && e.qui && !e.arbre.includes(e.qui) ? ` <span class="petit">(${esc(e.qui)})</span>` : ''}<span class="petit">${e.passe ? ` · passe ${esc(e.passe)} sur ${esc(e.sur)}` : ''}${e.depuis ? ` · depuis ${esc(h(e.depuis))}` : ''}</span></li>`
    : e.quoi === 'livre' ? `<li><b>Livre : ${esc(e.livre)}</b> <span class="petit">(nouvelle version)</span></li>` : `<li><b>${esc(e.qui)}</b></li>`;
  const suite = (t.file || []).slice(0, 4).map(e => `<li>${esc(e.arbre || e.qui)}${e.arbre && e.qui && !e.arbre.includes(e.qui) ? ` <span class="petit">(${esc(e.qui)})</span>` : ''}${e.reprise ? ` <span class="petit">· vers ${esc(e.reprise)}</span>` : ''}</li>`).join('');
  return `<section class="travail"><div><h2>En ce moment</h2>${(t.en_cours || []).length ? `<ul>${t.en_cours.map(ligne).join('')}</ul>` : '<p class="petit">L’archiviste ne cherche rien en ce moment.</p>'}</div>
    <div><h2>Ensuite</h2>${suite ? `<ol>${suite}</ol>` : '<p class="petit">Rien en attente.</p>'}${(t.sommeil || []).length ? `<p class="petit">En sommeil, en attente de faits nouveaux : ${t.sommeil.map(e => esc(e.arbre || e.qui)).join(', ')}</p>` : ''}${(t.plafond || []).length ? `<p class="petit">Plafond de passes atteint pour cette version : ${t.plafond.map(e => esc(e.arbre || e.qui)).join(', ')}</p>` : ''}</div>
    <p class="petit maj-travail">Mis à jour à ${esc(h(t.maj))}</p></section>`;
}
// 18/11/2026 (Laurent : notifications dans l'appli Vos Racines) : abonnement Web Push de cet appareil, gardé dans Firestore
// (collection « push », administrateur seul) ; HQ envoie avec notifier.py. Sur iPhone, l'application doit être installée.
async function activerNotifications(b, muet = false) {
  const dire = t => { if (b) b.textContent = t; };
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return dire('Notifications impossibles ici (sur iPhone : installer l’application d’abord)');
    if (muet && Notification.permission !== 'granted') return;
    if (await Notification.requestPermission() !== 'granted') return dire('Notifications refusées dans le navigateur');
    const reg = await navigator.serviceWorker.ready;
    const cle = Uint8Array.from(atob(VAPID.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const idDe = async j => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(j.endpoint)))].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
    let sub = await reg.pushManager.getSubscription();
    // 02/01/2027 : abonnement expiré le 30/12 sans que rien ne le dise. HQ efface un abonnement mort : si celui de l'appareil n'est plus
    // chez nous, on en prend un neuf. Appelé en silence à l'ouverture de l'accueil de l'administration.
    if (sub && S.pushConnu) { if (await S.pushConnu(await idDe(sub.toJSON()))) { if (muet) return; } else { await sub.unsubscribe(); sub = null; } }
    sub = sub || await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: cle});
    const j = sub.toJSON();
    await S.abonnerPush(await idDe(j), j);
    dire('Notifications : actives sur cet appareil');
  } catch (e) { console.warn(e); dire('Échec : ' + (e.message || e)); }
}
// 22/12/2026 (Laurent : « je m'y perds un peu avec les différents onglets », et « Impressions » ne s'affichait pas sur son téléphone
// en portrait) : les cinq onglets, décrits ici seulement ; « Archiviste » devient « Échanges » (mails des clients et des mairies,
// et ce que l'archiviste fait en ce moment).
const ONGLETS = [['accueil', 'Accueil'], ['clients', 'Clients'], ['archiviste', 'Échanges'], ['impressions', 'Impressions'], ['chantiers', 'Chantiers']];
const rail = c => `<nav class="rail" aria-label="Administration">${ONGLETS.map(([k, l]) => `<button data-t="${k}"${k === c ? ' aria-current="true"' : ''}>${l}</button>`).join('')}</nav>`;
// 29/11/2026 : onglet « Chantiers » : la file tenue sur HQ (projets/vosracines/tickets), une seule lecture ; une demande d'une ligne
// part dans chantiers_demandes, HQ en fait un ticket (rangé ensuite par Cowork).
// 02/01/2027 (Laurent : « mets des boutons sur l'interface admin pour que je puisse répondre, avec un moyen de répondre en texte libre ») :
// un ticket qui porte « question » s'affiche ici et à l'accueil ; la réponse repart par chantiers_demandes (« [0026] texte »).
const repondues = () => { try { return JSON.parse(localStorage.getItem('vr-repondues') || '[]'); } catch (e) { return []; } };
const questionsDe = C => C ? ['pour-laurent', 'attente', 'a-faire', 'bloque', 'en-cours'].flatMap(k => C[k] || []).filter(t => t.question && !repondues().includes(t.id + t.cree)) : [];
function blocQuestions(L) {
  if (!L.length) return '';
  return `<section class="qs"><h2 class="sv-h2">Questions pour toi <span class="petit" id="qs-n">${L.length}</span></h2>${L.map(t => `<article class="qs-c" data-q="${esc(t.id)}" data-cle="${esc(t.id + t.cree)}">
    <h3>${esc(t.titre)}</h3><p>${esc(t.question)}</p>${/^https:\/\//.test(t.lien || '') ? `<p><a href="${esc(t.lien)}" target="_blank" rel="noopener noreferrer">${esc(t.lien_texte || 'Ouvrir')}</a></p>` : ''}
    <div class="qs-b">${String(t.choix || '').split('|').map(c => c.trim()).filter(Boolean).map(c => `<button class="btn" data-rep="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <form class="qs-f"><textarea rows="2" maxlength="4000" aria-label="Réponse libre" placeholder="Ou réponds avec tes mots"></textarea><button class="btn btn-1" type="submit">Envoyer</button></form></article>`).join('')}</section>`;
}
function brancherQuestions() {
  $app.querySelectorAll('.qs-c').forEach(a => {
    const envoyer = async t => { if (!t) return; const id = a.dataset.q, tout = a.querySelectorAll('button,textarea'); tout.forEach(x => x.disabled = true);
      try { const m = []; for (let i = 0; i < t.length; i += 480) m.push(t.slice(i, i + 480)); let k = 0; for (const x of m) { await S.demanderChantier(`[${id}${k++ ? '+' : ''}] ${x}`); }
        ecrire('vr-repondues', JSON.stringify([...repondues(), a.dataset.cle].slice(-80))); a.innerHTML = `<p class="qs-ok">✓ Bien reçu : « ${esc(t.length > 120 ? t.slice(0, 120) + '…' : t)} »</p>`;
        const n = $app.querySelector('#qs-n'); if (n) n.textContent = $app.querySelectorAll('.qs-f').length || ''; }
      catch (e) { console.error(e); tout.forEach(x => x.disabled = false); a.querySelector('.qs-f').insertAdjacentHTML('afterend', '<p class="qs-ko">Pas enregistré, réessaie dans un instant.</p>'); } };
    a.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => envoyer(b.dataset.rep));
    a.querySelector('form').onsubmit = ev => { ev.preventDefault(); envoyer(a.querySelector('textarea').value.trim()); };
  });
}
// 02/01/2027 (Laurent : « j'ai l'impression que l'interface admin ne se met pas à jour automatiquement ») : la page ouverte se relit toutes
// les deux minutes et au retour sur l'appli, sauf si une réponse est en cours d'écriture ; la position dans la page est gardée.
const relire = {t: 0, page: null};
function autoRelire(page) {
  relire.page = page; relire.t = Date.now(); if (relire.pose) return; relire.pose = true;
  const essai = mini => { if (document.hidden || !relire.page || !$app.querySelector('.accueil-admin,.chantiers') || Date.now() - relire.t < mini) return;
    if ([...$app.querySelectorAll('textarea,input')].some(x => x === document.activeElement || (x.type !== 'radio' && x.value))) return;
    const y = scrollY; relire.t = Date.now(); Promise.resolve(relire.page(true)).then(() => scrollTo(0, y)).catch(() => {}); };
  setInterval(() => essai(115000), 20000); document.addEventListener('visibilitychange', () => essai(15000)); addEventListener('focus', () => essai(15000));
}
async function pageChantiers(muet) {
  autoRelire(pageChantiers);
  document.title = 'Chantiers · Vos Racines';
  const SECTIONS = [['en-cours', 'En cours'], ['a-faire', 'À faire, dans l’ordre'], ['attente', 'En attente d’une réponse'], ['bloque', 'Bloqué'], ['fait', 'Fait récemment']];
  const QUI = {hq: 'HQ', cowork: 'Claude', laurent: 'Toi', archives: 'Archives'};
  let C = null; try { C = await S.chantiers(); } catch (e) { console.warn(e); if (muet === true) return; }
  const Q = questionsDe(C), lim = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  if (C) { for (const k of Object.keys(C)) if (Array.isArray(C[k])) C[k] = C[k].filter(t => !Q.includes(t) && !(k === 'fait' && String(t.fini || t.cree || '').slice(0, 10) < lim)); }
  const ligne = (t, sec) => `<li class="ch-t"><div class="ch-l1"><span class="ch-id">${esc(t.id || '')}</span><b>${esc(t.titre || '')}</b><span class="ch-qui">${esc(QUI[t.qui] || t.qui || '')}</span></div>
    ${t.demande ? `<div class="ch-dem">${esc(t.demande)}</div>` : ''}<div class="ch-meta">${esc([sec === 'en-cours' && t.debut ? 'depuis ' + t.debut : '', sec === 'fait' && t.fini ? 'fini ' + t.fini : '', t.tentatives && t.tentatives !== '0' ? t.tentatives + ' tentative(s)' : '', 'créé ' + (t.cree || '')].filter(Boolean).join(' · '))}</div></li>`;
  $app.innerHTML = barre() + `<main class="page large"><div class="admin">
    ${rail('chantiers')}
    <section class="chantiers"><h1>Chantiers</h1>
      ${blocQuestions(Q)}
      <form class="ch-ajout" id="ch-form"><label class="etiq" for="ch-txt">Une demande, une idée, un défaut : une ligne suffit</label>
        <div class="rangee"><input id="ch-txt" type="text" required maxlength="500" placeholder="Ex. : sur la carte, afficher le nom des communes au survol"><button class="btn btn-1" type="submit">Ajouter</button></div>
        <p class="note-ok" id="ch-ok" role="status"></p></form>
      ${C ? SECTIONS.map(([k, lib]) => (C[k] || []).length ? `<h2 class="sv-h2">${lib} <small>(${C[k].length})</small></h2><ol class="ch-liste">${C[k].map(t => ligne(t, k)).join('')}</ol>` : '').join('') + `<p class="petit">Mis à jour par HQ le ${esc(String(C.maj || '').slice(0, 16).replace('T', ' à '))}.</p>` : '<p>La file n’est pas encore publiée par HQ.</p>'}
    </section></div></main>`;
  brancherBarre();
  $app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => pageAdmin(b.dataset.t));
  brancherQuestions();
  const f = $app.querySelector('#ch-form');
  f.onsubmit = async ev => { ev.preventDefault(); const i = f.querySelector('#ch-txt'), t = i.value.trim(); if (!t) return;
    try { await S.demanderChantier(t); i.value = ''; f.querySelector('#ch-ok').textContent = 'Merci, c’est noté : HQ en fait un ticket dans les cinq minutes.'; }
    catch (e) { console.error(e); f.querySelector('#ch-ok').textContent = 'Pas enregistré, réessayez dans un instant.'; } };
}
// 07/12/2026 (Laurent : « sur mon interface admin, j'aimerais voir les livres commandés sous forme papier et où ils en sont de la livraison »)
async function pageImpressions() {
  document.title = 'Impressions · Vos Racines';
  let I = null, arbres = [];
  try { [I, arbres] = await Promise.all([S.impressions ? S.impressions() : null, S.tousArbres().catch(() => [])]); } catch (e) { console.warn(e); }
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const j = d => { if (!d) return ''; const x = new Date(String(d).slice(0, 10) + 'T12:00:00'); return x.getDate() + ' ' + MOIS[x.getMonth()]; };
  const fourchette = ([a, b] = []) => !a ? '' : (!b || a === b) ? 'le ' + j(a) : 'entre le ' + j(a) + ' et le ' + j(b);
  const COUL = {SHIPPED: 'sv-ok', IN_PRODUCTION: 'sv-rep', PRODUCTION_READY: 'sv-rep', PRODUCTION_DELAYED: 'sv-att', CREATED: 'sv-att', UNPAID: 'sv-att', PAYMENT_IN_PROGRESS: 'sv-att'};
  const pourQui = ref => { const m = String(ref || '').match(/^(.*?)-(V\d+)(?:-.*)?$/); const a = m && arbres.find(x => x.id === m[1]);
    return a ? [a.sous_titre || '', m[2]].filter(Boolean).join(' · ') : ''; };
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const etat = c => c.code === 'SHIPPED' && c.arrivee && c.arrivee[1] && c.arrivee[1] < aujourdhui ? 'Expédiée, sans doute livrée' : c.etat;
  const cmd = c => `<li class="sv-d"><span class="sv-badge ${COUL[c.code] || 'sv-off'}">${esc(etat(c))}${c.change ? `<small>depuis le ${esc(j(c.change))}</small>` : ''}</span>
    <div class="sv-quoi"><b>${c.code === 'SHIPPED' ? 'Arrivée prévue ' : 'Livraison prévue '}${esc(fourchette(c.arrivee))}</b>
      <div class="petit">Commande Lulu n° ${esc(c.id)}, passée le ${esc(j(c.cree))} · pour ${esc(c.pour)}, ${esc(c.ville)} · ${esc(c.envoi)}${c.total ? ` · ${esc(String(c.total).replace('.', ','))} € TTC` : ''}</div>
      <ul style="list-style:none;padding:0;margin:10px 0 0;display:grid;gap:8px">${(c.lignes || []).map(l => `<li style="display:flex;gap:10px;align-items:center">
        ${l.vignette ? `<img src="${esc(l.vignette)}" alt="" width="40" height="56" loading="lazy" style="object-fit:cover;border-radius:3px;border:1px solid var(--line);flex:none">` : ''}
        <div><b>${esc(l.titre)}</b>${pourQui(l.ref) ? ` <span class="petit">(${esc(pourQui(l.ref))})</span>` : ''}
          <div class="petit">${esc(l.qte)} exemplaire${l.qte > 1 ? 's' : ''}, ${esc(l.format)}${l.suivi ? ` · <a href="${esc(l.suivi)}" target="_blank" rel="noopener">suivre le colis${l.colis ? ' ' + esc(l.colis) : ''}</a>` : ''}</div></div></li>`).join('')}</ul></div></li>`;
  const C = (I && I.commandes) || [];
  const enCours = C.filter(c => !['SHIPPED', 'CANCELED', 'REJECTED'].includes(c.code)), parties = C.filter(c => c.code === 'SHIPPED'), autres = C.filter(c => ['CANCELED', 'REJECTED'].includes(c.code));
  const bloc = (t, L) => L.length ? `<h2 class="sv-h2">${t} <small>(${L.length})</small></h2><ul class="sv-dem">${L.map(cmd).join('')}</ul>` : '';
  $app.innerHTML = barre() + `<main class="page large"><div class="admin">
    ${rail('impressions')}
    <section><h1>Impressions</h1>
      ${I ? (C.length ? bloc('En préparation', enCours) + bloc('Expédiées', parties) + bloc('Annulées ou refusées', autres) : '<p>Aucune commande d’impression.</p>')
          + `<p class="petit">Commandes chez l’imprimeur Lulu, relues par HQ toutes les dix minutes ; dernier changement le ${esc(j(I.maj))} à ${esc(String(I.maj || '').slice(11, 16).replace(':', ' h '))}.</p>` : '<p>Pas encore de données : HQ les envoie dans les dix minutes.</p>'}
    </section></div></main>`;
  brancherBarre();
  $app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => pageAdmin(b.dataset.t));
}
// 18/12/2026 (Laurent : « mon interface admin n'est pas très actionnable ») : accueil de l'administration (afaire.py sur HQ, suivi/_afaire).
// 22/12/2026 (Laurent, deuxième version) : d'abord les chiffres sur la période choisie, puis les derniers paiements, les dernières
// inscriptions, où en est chaque client, et enfin les sujets à traiter. Chaque information n'est qu'à un seul endroit.
async function pageAccueil(muet) {
  if (muet !== true) activerNotifications(null, true);
  autoRelire(pageAccueil);
  marquer({p: 'admin', o: 'accueil'});
  document.title = 'Accueil · Administration · Vos Racines';
  if (muet !== true) $app.innerHTML = barre() + '<main class="page large"><div class="chargement">Chargement…</div></main>';
  const Cq = S.chantiers ? await S.chantiers().catch(() => null) : null;
  const [A, suivis, arbres, comptes, P, visites] = await Promise.all([S.afaire ? S.afaire().catch(() => null) : null, S.suivis ? S.suivis().catch(() => []) : [], S.tousArbres().catch(() => []), S.comptes().catch(() => []),
    S.paiements ? S.paiements().catch(e => { console.warn(e); return null; }) : null, S.visites ? S.visites(new Date(DEBUT_MESURE + 'T00:00:00+01:00')).catch(e => { console.warn(e); return []; }) : []]);
  await Promise.all(arbres.filter(a => a.livre && a.livre.etape === 'bat').map(async a => { a.validation = await S.validation(a.id).catch(() => null); }));
  const parRef = new Map(suivis.map(s => [s.ref, s]));
  const cleDe = ref => { const s = parRef.get(ref); return s && (s.emails || [])[0] ? cleEmail(s.emails[0]) : ''; };
  const arbre = id => arbres.find(a => a.id === id);
  const age = h => h == null ? '' : h < 1 ? 'à l’instant' : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} j`;
  const PRIO = {1: 'Urgent', 2: 'À traiter', 3: 'À suivre', 4: 'Pour info'};
  const ICONE = {message: '✉', bloque: '⛔', courrier: '📮', livre: '📕', bat: '📗', avis: '★', mairie: '🏛', collecte: '…', filtre: '🔒'};
  const debloques = (() => { try { return JSON.parse(localStorage.getItem('vr-debloques') || '[]'); } catch (e) { return []; } })();   // 02/01/2027 : filtres anti-spam déjà ouverts depuis cet appareil
  const items = ((A && A.afaire) || []).filter(x => !(x.lien && debloques.includes(x.lien)));
  const boutons = x => [/^https:\/\/app\./.test(x.lien || '') ? `<a class="btn" data-debloque href="${esc(x.lien)}" target="_blank" rel="noopener noreferrer">Débloquer</a><button class="btn" data-debloque-ok="${esc(x.lien)}">C’est déjà fait</button>` : '',
    x.ref && cleDe(x.ref) ? `<button class="btn" data-suivi="${esc(cleDe(x.ref))}">Échanges</button>` : '',
    x.arbre && arbre(x.arbre) && arbre(x.arbre).livre ? `<button class="btn" data-rl="${esc(x.arbre)}">Livre</button>` : '',
    x.arbre && arbre(x.arbre) ? `<button class="btn" data-o="${esc(x.arbre)}" data-v="admin">Arbre</button>` : ''].join('');
  const groupes = [1, 2, 3, 4].map(p => {
    const L = items.filter(x => x.prio === p); if (!L.length) return '';
    const types = [...new Set(L.map(x => x.type))];   // les points du même type se replient au-delà de cinq
    return `<section class="af-groupe af-p${p}"><h3 class="sv-h2">${PRIO[p]} <span class="petit">${L.length}</span></h3>${types.map(t => {
      const T = L.filter(x => x.type === t), vis = T.slice(0, 5), reste = T.slice(5);
      const li = x => `<li class="af-item"${x.de ? ` data-de="${esc(x.de)}"` : ''}><span class="af-ic" aria-hidden="true">${ICONE[x.type] || '•'}</span><div class="af-txt"><b>${esc(x.titre)}</b>${x.detail || x.client ? `<span class="petit">${x.client ? esc(x.client) + (x.detail ? ' · ' : '') : ''}${esc(x.detail || '')}</span>` : ''}</div><span class="af-age petit">${esc(age(x.age_h))}</span><span class="af-bt">${boutons(x)}</span></li>`;
      return `<ul class="af-liste">${vis.map(li).join('')}</ul>${reste.length ? `<details class="af-plus"><summary>${reste.length} de plus</summary><ul class="af-liste">${reste.map(li).join('')}</ul></details>` : ''}`;
    }).join('')}</section>`;
  }).join('');
  const NOMS = {collecte: 'Collecte', recherche: 'Recherche', premier_jet: 'Premier jet', bat: 'Bon à tirer', valide: 'Validé', abonnes: 'Abonnés', sommeil: 'En sommeil', arretes: 'Arrêtés'};
  const E = (A && A.etapes) || {};
  const colonnes = Object.keys(NOMS).filter(k => (E[k] || []).length).map(k => `<div class="et-col"><h3>${NOMS[k]} <span class="petit">${E[k].length}</span></h3>${E[k].map(c => `<button class="et-chip${c.gratuit ? ' gratuit' : ''}" ${cleDe(c.ref) ? `data-suivi="${esc(cleDe(c.ref))}"` : ''} title="${esc(c.depuis ? 'depuis le ' + c.depuis : '')}">${esc(c.client)}${c.cadeau ? ' 🎁' : ''}</button>`).join('')}</div>`).join('');
  $app.innerHTML = barre() + `<main class="page large"><div class="admin">
    ${rail('accueil')}
    <section class="accueil-admin">
      ${blocQuestions(questionsDe(Cq))}
      <div class="ac-tete"><h1>Les chiffres</h1><div class="choix-periode" role="group" aria-label="Période des chiffres">${PERIODES.map(([k, l]) => `<button data-per="${k}" aria-pressed="${k === periode}">${l}</button>`).join('')}</div></div>
      <div class="kpis" id="kpis"></div>
      <div class="visites" id="visites"></div>
      <div class="paiements" id="paiements"></div>
      <div class="inscrits" id="inscrits"></div>
      <h2 class="sv-h2">Où en est chaque client</h2><p class="petit">Un clic ouvre ses échanges. En gris : parcours gratuit. 🎁 : cadeau.</p><div class="etapes-admin">${colonnes || '<p class="petit">Pas encore calculé par HQ.</p>'}</div>
      <h2 class="sv-h2">Sujets à traiter${items.length ? ` <span class="petit">${items.length}</span>` : ''}</h2>
      ${A ? (items.length ? groupes : '<p>Rien en attente.</p>') + `<p class="petit">Calculé sur HQ le ${esc(dateFr(A.maj || ''))}${A.maj ? ' à ' + esc(String(A.maj).slice(11, 16)) : ''} (toutes les dix minutes).</p>` : '<p>La liste n’est pas encore publiée par HQ.</p>'}
    </section></div></main>`;
  brancherBarre(); brancherQuestions();
  const versEchanges = racine => racine.querySelectorAll('[data-suivi]').forEach(b => b.onclick = () => { pageAdmin.client = b.dataset.suivi; pageAdmin('archiviste'); });
  const dessiner = () => {
    try { dessinerKpis($app.querySelector('#kpis'), suivis, arbres); } catch (e) { console.warn(e); }
    try { dessinerVisites($app.querySelector('#visites'), visites, comptes); } catch (e) { console.warn(e); }
    try { const el = $app.querySelector('#paiements'); dessinerPaiements(el, P, suivis); versEchanges(el); } catch (e) { console.warn(e); }
  };
  dessiner();
  try { dessinerInscrits($app.querySelector('#inscrits'), comptes); } catch (e) { console.warn(e); }
  $app.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { periode = b.dataset.per; ecrire('vr-periode', periode);
    $app.querySelectorAll('[data-per]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); dessiner(); });
  $app.querySelectorAll('[data-insc]').forEach(b => b.onclick = () => { pageAdmin.filtre = b.dataset.insc; pageAdmin('clients'); });
  $app.querySelectorAll('[data-debloque],[data-debloque-ok]').forEach(b => b.onclick = () => {   // retiré tout de suite, et HQ le sait
    const li = b.closest('.af-item'); debloques.push(b.dataset.debloqueOk || b.getAttribute('href')); ecrire('vr-debloques', JSON.stringify(debloques.slice(-60)));
    if (li.dataset.de && S.demanderChantier) S.demanderChantier('[filtre] ' + li.dataset.de).catch(e => console.warn(e));
    setTimeout(() => li.remove(), b.dataset.debloqueOk ? 0 : 400); });
  $app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => pageAdmin(b.dataset.t));
  versEchanges($app);
  $app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => ouvrirArbre(b.dataset.o, b.dataset.v));
  $app.querySelectorAll('[data-rl]').forEach(b => b.onclick = () => livre(arbres.find(a => a.id === b.dataset.rl), true));
}

async function pageAdmin(onglet) {
  if (onglet === 'arbres') onglet = 'clients';
  if (!onglet || onglet === 'accueil') return pageAccueil();
  marquer({p: 'admin', o: onglet});
  if (onglet === 'chantiers') return pageChantiers();
  if (onglet === 'impressions') return pageImpressions();
  document.title = 'Administration · Vos Racines';
  const [arbres, comptes, suivis, travail] = await Promise.all([S.tousArbres(), S.comptes(), S.suivis ? S.suivis().catch(() => []) : [], onglet === 'archiviste' && S.travail ? S.travail().catch(() => null) : null]);
  // 02/11/2026 (D1) : étape du livre et validation du bon à tirer, visibles dans l'onglet Clients
  await Promise.all(arbres.filter(a => a.livre && a.livre.etape === 'bat').map(async a => { a.validation = await S.validation(a.id).catch(() => null); }));
  // un client = toutes ses adresses (comptes de l'espace, adresses des commandes), regroupées par boîte réelle
  const G = new Map();
  const groupe = e => { const k = cleEmail(e); if (!G.has(k)) G.set(k, {cle: k, emails: new Set(), arbres: new Set(), noms: new Set(), commandes: []}); return G.get(k); };
  for (const c of comptes) { const g = groupe(c.email); g.emails.add(c.email); (c.arbres || []).forEach(a => g.arbres.add(a)); if (c.prenom) g.noms.add(String(c.prenom).trim()); }
  for (const s of suivis) {
    const em = (s.emails || [])[0]; if (!em) continue;
    const g = groupe(em); (s.emails || []).forEach(e => { if (cleEmail(e) === g.cle) g.emails.add(e); });
    g.commandes.push(s); if (s.client) g.noms.add(String(s.client).trim()); (s.arbres || []).forEach(a => g.arbres.add(a));
  }
  for (const a of arbres) for (const e of a.lecteurs || []) { const g = groupe(e); g.emails.add(e); g.arbres.add(a.id); }
  // 17/11/2026 (Laurent : « ré-attribuer les arbres sans client ») : l'arbre de travail d'une commande (cmd-<prénom>-<6 derniers caractères de la commande>)
  // va au client de cette commande, même quand il n'en est pas lecteur (il voit l'arbre de son livre).
  for (const a of arbres) {
    const m = /^cmd-.*-([a-z0-9]{6})$/.exec(a.id); if (!m) continue;
    const s = suivis.find(x => String(x.court || '').toLowerCase() === m[1]); const em = s && (s.emails || [])[0];
    if (em) groupe(em).arbres.add(a.id);
  }
  const clients = [...G.values()].map(g => ({...g, emails: [...g.emails], arbres: [...g.arbres], nom: [...g.noms].sort((x, y) => y.length - x.length)[0] || ''}))
    .sort((a, b) => (b.commandes.length ? 1 : 0) - (a.commandes.length ? 1 : 0) || a.cle.localeCompare(b.cle));
  // 21/11/2026 (Laurent) : deux clients au même prénom se distinguent par les premières lettres du nom de famille (« Stéphane M. », « Stéphane C. »)
  const sansAcc = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const premierMot = t => String(t || '').trim().split(/[\s,]+/)[0];
  const familleDe = c => { const f = c.commandes.map(s => s.famille).find(Boolean); if (f) return f;
    const pr = sansAcc(premierMot(c.nom));
    for (const e of c.emails) { const t = sansAcc(e.split('@')[0]).split(/[._+-]/).map(x => x.replace(/\d+$/, ''));
      if (t.length < 2) continue;
      const r = t.filter(x => x.length > 1 && x !== pr && !pr.startsWith(x)); if (r.length) return r[0][0].toUpperCase() + r[0].slice(1); }
    return ''; };
  const parPrenom = new Map();
  for (const c of clients) { const p = sansAcc(premierMot(c.nom)); if (p) { if (!parPrenom.has(p)) parPrenom.set(p, []); parPrenom.get(p).push(c); } }
  for (const L of parPrenom.values()) { if (L.length < 2) continue;
    const F = L.map(familleDe);
    L.forEach((c, i) => { const f = F[i]; if (!f) return; const autres = F.filter((x, j) => j !== i && x).map(sansAcc);
      let k = 1; while (k < f.length && autres.some(x => x.startsWith(sansAcc(f.slice(0, k))))) k++;
      c.nom = `${premierMot(c.nom)} ${f.slice(0, k)}${k < f.length ? '.' : ''}`; }); }
  const avecClient = new Set(clients.flatMap(c => c.arbres));
  const orphelins = arbres.filter(a => !avecClient.has(a.id));
  const titre = id => (arbres.find(a => a.id === id) || {}).titre || id;
  // 16/11/2026 (Laurent) : une ligne par fiche ; le détail et les actions passent dans le menu « ⋯ » (21/11 : « Ouvrir » aussi)
  const court = a => { if (!a) return 'aucun arbre'; const L = a.livre || {}, v = L.version ? ' ' + L.version : '';
    if (L.etape === 'bat') return a.validation ? `BAT${v} validé` : `BAT${v} à valider`;
    if (L.etape === 'premier_jet') return `premier jet${v}`;
    return `${a.n_ancetres || 0} ancêtre${a.n_ancetres > 1 ? 's' : ''}`; };
  const actionsArbre = (a, seul) => `<div class="adm-info"><b>${esc(a.titre)}</b> ${esc(a.sous_titre || '')} · ${a.n_ancetres || 0} ancêtres${a.maj ? ' · ' + esc(new Date(a.maj).toLocaleDateString('fr-FR')) : ''}${a.livre ? `<br>Livre : ${esc(etatLivre(a))}` : ''}</div>
    <button data-o="${esc(a.id)}" data-v="admin">Ouvrir</button><button data-o="${esc(a.id)}" data-v="client">Vue client</button>${a.livre || a.proposition || a.orientation ? `<button data-rl="${esc(a.id)}">Livre${[a.livre && a.relecture ? 'relecture ouverte' : '', a.orientation ? 'choix ouverts' : ''].filter(Boolean).length ? ` (${[a.livre && a.relecture ? 'relecture ouverte' : '', a.orientation ? 'choix ouverts' : ''].filter(Boolean).join(', ')})` : ''}</button>` : ''}`;
  const ligne = (nom, sousTitre, a, valide, menu, f, ferme) => `<li class="adm-client" data-f="${esc(f)}"><div class="adm-ligne">
      <span class="adm-nom"><b>${esc(nom)}</b> <span class="petit${valide ? ' valide' : ''}">${esc(sousTitre)}</span>${ferme ? ' <span class="petit"><i>(pas ouvert)</i></span>' : ''}</span>
      <details class="adm-menu"><summary class="btn" aria-label="Autres actions">⋯</summary><div class="adm-pop">${menu}</div></details></div></li>`;
  const ligneClient = c => { const as = c.arbres.map(id => arbres.find(x => x.id === id)).filter(Boolean), a = as[0];
    const ferme = a && !(a.lecteurs || []).some(e => cleEmail(e) === c.cle);
    const menu = `<div class="adm-info">${c.emails.map(esc).join('<br>')}${c.commandes.length ? `<br>${c.commandes.length} commande${c.commandes.length > 1 ? 's' : ''}` : ''}</div>
      ${c.commandes.length ? `<button data-suivi="${esc(c.cle)}">Échanges</button>` : ''}<button data-mod="${esc(c.cle)}">Accès</button><button data-lien="${esc(c.emails[0])}">Envoyer un lien</button><button data-comme="${esc(c.emails[0])}">Voir comme ce client</button>
      ${as.map((x, k) => '<hr>' + actionsArbre(x, k === 0)).join('')}`;
    // 17/11/2026 (Laurent) : un cadeau se lit « livre d'Hélène : BAT à valider », et chaque arbre du client a son état
    const pourDe = x => { const s = c.commandes.find(k => (k.arbres || []).includes(x.id) && k.pour && !String(c.nom || '').toLowerCase().startsWith(String(k.pour).toLowerCase())); if (!s) return '';
      const p = String(s.pour).trim(); return `livre ${/^[aeiouyhâàéèêëîïôöûüÉÈÊÂÎÔÛ]/i.test(p) ? "d'" : 'de '}${p} : `; };
    // 17/11/2026 (Laurent) : passes de recherche par version (comptées depuis le 02/11), y compris la version en cours
    const P = c.commandes.map(k => k.passes).filter(x => x && x.par_version);
    const passesCourt = P.map(x => `${x.par_version[x.version] || 0}/${x.plafond} passes (V${x.version}${x.en_cours ? ', en cours' : ''})`).join(' · ');
    const passesDetail = P.map(x => 'Passes : ' + Object.keys(x.par_version).sort((u, v) => u - v).map(v => `V${v} ${x.par_version[v]}${+v === x.version ? `/${x.plafond}${x.en_cours ? ' en cours' : ''}` : ''}`).join(' · ')).join('<br>');
    const menuP = passesDetail ? menu.replace('</div>', `<br>${passesDetail}<br><span class="petit">comptées depuis le 02/11</span></div>`) : menu;
    return ligne(c.nom || c.emails[0], (as.length ? as.map(x => pourDe(x) + court(x)).join(' · ') : court(a)) + (passesCourt ? ' · ' + passesCourt : ''), a, a && a.validation, menuP,
      (c.nom + ' ' + c.emails.join(' ') + ' ' + c.arbres.map(titre).join(' ')).toLowerCase(), ferme); };
  $app.innerHTML = barre() + `<main class="page large"><div class="admin">
    ${rail(onglet)}
    <section>${onglet === 'archiviste' ? `<h1>Échanges</h1>${blocTravail(travail)}<div id="suivi"></div>` : `<h1>Clients</h1>
      <div class="outils"><label class="cache-visuel" for="filtre">Rechercher</label><input id="filtre" type="search" placeholder="Nom, adresse, titre…"></div><p class="petit" id="filtre-vide" hidden>Aucun client ne correspond.</p>
      <ul class="adm-clients">${clients.map(ligneClient).join('')}</ul>
      ${orphelins.length ? `<h2 class="sv-h2">Arbres sans client</h2><ul class="adm-clients">${orphelins.map(a => ligne(a.titre, court(a), a, a.validation, actionsArbre(a, true), (a.titre + ' ' + (a.sous_titre || '')).toLowerCase())).join('')}</ul>` : ''}
      <div class="lectures" id="lectures"></div>
      <form class="form-compte" id="fc" hidden><b>Modifier un accès</b>
        <label class="etiq" for="fc-email">Adresse e-mail du client</label><input id="fc-email" type="email" required>
        <div class="cases">${arbres.map(a => `<label><input type="checkbox" value="${esc(a.id)}"> ${esc(a.titre)}</label>`).join('')}</div>
        <div class="rangee"><button class="btn btn-1" type="submit">Enregistrer</button><label><input type="checkbox" id="fc-lien"> envoyer aussi un lien d’accès</label><span class="note-ok" id="fc-ok" role="status"></span></div></form>`}</section></div></main>`;
  brancherBarre();
  const le = $app.querySelector('#lectures');
  // 22/12/2026 : temps de lecture = pour chaque jour, de la première à la dernière heure notée (mesure en place depuis le 22/12)
  const tempsLecture = T => { const j = Object.entries(T || {}).filter(([, v]) => v.length > 1).map(([, v]) => Math.max(...v) - Math.min(...v));
    if (!j.length) return '<span class="petit">pas encore mesuré</span>'; const mn = Math.max(1, Math.round(j.reduce((a, b) => a + b, 0) / 6e4));
    return `${mn < 60 ? mn + ' min' : Math.floor(mn / 60) + ' h ' + String(mn % 60).padStart(2, '0')}${j.length > 1 ? ` <span class="petit">en ${j.length} jours</span>` : ''}`; };
  if (le && S.lectures) S.lectures(new Date(Date.now() - 14 * 864e5), arbres.map(a => a.id)).then(L => {
    const titre = id => (arbres.find(a => a.id === id) || {}).titre || id, quoi = {relire: 'livre', arbre: 'arbre', orienter: 'orientation'};
    L.sort((a, b) => b.derniere.localeCompare(a.derniere));
    le.innerHTML = `<h2 class="sv-h2">Lectures des 14 derniers jours</h2>` + (L.length ? `<div class="defile"><table class="adm-visites"><thead><tr><th>Qui</th><th>Livre</th><th>Dernière fois</th><th>Jours d’ouverture</th><th>Doubles pages vues</th><th>Temps de lecture</th></tr></thead><tbody>${L.map(x => `<tr><td>${esc(x.email)}</td><td>${esc(titre(x.arbre))}</td><td>${esc(new Date(x.derniere).toLocaleString('fr-FR', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))} (${esc(quoi[x.vue] || x.vue || '')})</td><td>${(x.jours || []).length}</td><td>${x.planches ? `${(x.vues || []).length} sur ${x.planches}` : '·'}</td><td>${tempsLecture(x.temps)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="petit">Aucune lecture notée pour l’instant (mesure en place depuis le 28/11).</p>');
  }).catch(e => { console.warn(e); le.innerHTML = ''; });
  $app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => pageAdmin(b.dataset.t));
  // un seul menu « ⋯ » ouvert à la fois ; il se referme après une action ou un clic ailleurs
  const menus = [...$app.querySelectorAll('.adm-menu')];
  menus.forEach(d => { d.addEventListener('toggle', () => { if (d.open) { menus.forEach(x => { if (x !== d) x.open = false; }); d.classList.remove('haut'); const r = d.querySelector('.adm-pop').getBoundingClientRect(); if (r.bottom > innerHeight - 8 && r.top - 52 > innerHeight - r.top) d.classList.add('haut'); } });
    d.querySelectorAll('.adm-pop button').forEach(b => b.addEventListener('click', () => setTimeout(() => { if (b.dataset.lien === undefined) d.open = false; }, 0))); });
  if (!pageAdmin.fermeMenus) { pageAdmin.fermeMenus = true; document.addEventListener('click', e => { if (!e.target.closest('.adm-menu')) document.querySelectorAll('.adm-menu[open]').forEach(x => x.open = false); }); }
  $app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => ouvrirArbre(b.dataset.o, b.dataset.v));
  $app.querySelectorAll('[data-rl]').forEach(b => b.onclick = () => livre(arbres.find(a => a.id === b.dataset.rl), true));
  if (onglet === 'archiviste') ouvrirSuivi(document.getElementById('suivi'), S, arbres, {cleEmail, client: pageAdmin.client}).catch(e => { document.getElementById('suivi').innerHTML = `<p>Impossible de charger le suivi : ${esc(e.message || e)}</p>`; });
  pageAdmin.client = null;
  $app.querySelectorAll('[data-suivi]').forEach(b => b.onclick = () => { pageAdmin.client = b.dataset.suivi; pageAdmin('archiviste'); });
  const fl = $app.querySelector('#filtre');
  if (fl) fl.oninput = () => { const q = sansAcc(fl.value).trim(); let n = 0; $app.querySelectorAll('[data-f]').forEach(li => { li.hidden = !sansAcc(li.dataset.f).includes(q); if (!li.hidden) n++; });
    const v = $app.querySelector('#filtre-vide'); if (v) v.hidden = n > 0; };
  // 30/12/2026 (audit sur téléphone) : toucher la ligne ouvre le menu du client ; avant, Chrome proposait une recherche Google sur le mot touché
  $app.querySelectorAll('.adm-nom').forEach(s => s.onclick = e => { const d = s.parentElement.querySelector('.adm-menu'); if (!d || String(getSelection())) return; e.stopPropagation(); d.open = !d.open; });
  if (fl && pageAdmin.filtre) { fl.value = pageAdmin.filtre; fl.oninput(); } pageAdmin.filtre = null;   // 22/12/2026 : clic sur une inscription de l'accueil
  $app.querySelectorAll('[data-insc]').forEach(b => b.onclick = () => { if (!fl) return; fl.value = b.dataset.insc; fl.oninput(); fl.scrollIntoView({behavior: 'smooth', block: 'start'}); });
  const fc = $app.querySelector('#fc');
  if (fc) {
    fc.onsubmit = async e => {
      e.preventDefault();
      const email = fc.querySelector('#fc-email').value.trim().toLowerCase(); if (!email) return;
      const choisis = [...fc.querySelectorAll('.cases input:checked')].map(i => i.value);
      const avant = (comptes.find(c => c.email === email) || {}).arbres || [];
      await S.majCompte(email, choisis, avant);
      if (fc.querySelector('#fc-lien').checked) await S.envoyerLienA(email);
      pageAdmin('clients');
    };
    $app.querySelectorAll('[data-mod]').forEach(b => b.onclick = () => {
      const c = clients.find(x => x.cle === b.dataset.mod);
      const compte = comptes.find(x => cleEmail(x.email) === c.cle) || {email: c.emails[0], arbres: c.arbres};
      fc.querySelector('#fc-email').value = compte.email;
      fc.querySelectorAll('.cases input').forEach(i => i.checked = (compte.arbres || []).includes(i.value));
      fc.hidden = false; fc.scrollIntoView({behavior: 'smooth'});
    });
    $app.querySelectorAll('[data-lien]').forEach(b => b.onclick = async () => { b.disabled = true; await S.envoyerLienA(b.dataset.lien); b.textContent = 'Lien envoyé'; });
    $app.querySelectorAll('[data-comme]').forEach(b => b.onclick = () => { vuComme = b.dataset.comme; accueil(); });
  }
}

// ---------------------------------------------------------------- démarrage
(async () => {
  try { S = DEV ? await sourceDev() : await tenir(sourceFirebase()); }
  catch (e) { console.error(e); $app.innerHTML = `<main class="porte"><div class="carte-porte">${LOGO}<h1>Un souci technique</h1><p>L’espace est momentanément indisponible. Réessayez dans quelques minutes, ou écrivez-nous à <a href="mailto:${CONTACT}">${CONTACT}</a>.</p></div></main>`; return; }
  // 03/12/2026 : mesure du parcours (../mesure.js, PostHog sans cookie) : chaque geste de l'espace qui écrit quelque chose
  // (commentaire, validation, choix, dépôt, partage, connexion) et chaque ouverture ou double page lue devient un événement.
  if (!DEV) for (const k of Object.keys(S)) {
    if (typeof S[k] !== 'function' || !/^(lu|ajouterRetour|modifierRetour|supprimerRetour|majRetour|valider|devalider|finirPremierJet|finirRelecture|enregistrerChoix|deposer|supprimerDepot|partager|inscrire|demanderLien|entrerParLien|sortir|abonnerPush|pdf)$/.test(k)) continue;
    const f = S[k];
    S[k] = function (...a) {
      try {
        const id = typeof a[0] === 'string' ? a[0] : undefined;
        if (k === 'lu') window.vrMesure(a[2] == null ? 'espace_ouverture' : 'espace_double_page', {arbre: id, vue: a[1], planche: a[2], planches: a[3]});
        else window.vrMesure('espace_' + k, {arbre: id, genre: a[1] && a[1].genre, page: a[1] && a[1].page});
      } catch (e) {}
      return f.apply(this, a);
    };
  }
  if (params.get('partage')) return ouvrirPartage(params.get('partage'));
  quitterLien = email => { if (U && U.email === email) { premier = false; accueil(); } };
  if (S.estLien()) { ecranEntrer(); }
  let premier = true;
  S.onUtilisateur(u => {
    U = u;
    if (u && u.admin) ecrire('vr-admin', '1');   // 18/11/2026 : les visites de l'administrateur ne sont pas comptées
    try {   // 03/12/2026 : l'administrateur n'est pas mesuré ; un client l'est sous une empreinte de son adresse, jamais l'adresse elle-même
      if (u && u.admin && window.posthog && window.posthog.opt_out_capturing) window.posthog.opt_out_capturing();
      else if (u && u.email && window.posthog && crypto.subtle) crypto.subtle.digest('SHA-256', new TextEncoder().encode('vr:' + u.email.toLowerCase())).then(h => {
        const x = [...new Uint8Array(h)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
        window.posthog.register({espace: true, utilisateur: x}); window.vrMesure('espace_connecte', {});
      });
    } catch (e) {}
    if (!u) { if (!S.estLien()) (location.hash === '#inscription' ? ecranInscription() : ecranConnexion()); return; }
    if (S.estLien()) return;   // 26/12/2026 : session déjà ouverte, mais la page vient d'un mail : on attend le clic, qui confirme l'inscription
    if (premier) { premier = false; const st = history.state; if (st && st.p && st.p !== 'accueil' && !S.estLien()) restaurer(st); else accueil(); }
    else if (!arbreActif) accueil();
  });
})();
