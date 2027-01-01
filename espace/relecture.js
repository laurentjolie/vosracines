// Vos Racines : « Mon livre » (30/10/2026, relecture ; 29/11/2026, écran unique). Toutes les doubles pages, le texte
// sélectionnable et modifiable sur place, chaque image nommée, les commentaires à côté, et les choix du livre (titre, style,
// couverture, mot d'ouverture, quatrième, images, documents) posés avant, dans et après le livre (orientation.js).
// Les pages viennent de Firestore (arbres/{id}/livre/{n}, publiées depuis HQ par publier_livre.py).
import {chargerChoix, blocRecus, joli} from './orientation.js';
import {suivreCouche} from './retour.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const GENRES = [['correction', 'Correction'], ['ambiance', 'Ambiance, ton'], ['creuser', 'À creuser']];
const GLIB = Object.fromEntries(GENRES);
const FONTE = '"Georgia", "Times New Roman", serif';
const ctx = document.createElement('canvas').getContext('2d');

// 02/11/2026 (Laurent, D1) : deux itérations seulement. livre.etape vaut « premier_jet » (le client commente, on refait
// une version) ou « bat » (bon à tirer : encore des modifications possibles, puis « Je valide pour l'impression »).
// La validation (arbres/{id}/validation/bat : qui, quand, version) ferme les commentaires et rend le PDF téléchargeable.
const quandFr = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? String(d) : x.toLocaleString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'}).replace(/^1 /, '1er '); };
const jourFr = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? String(d) : x.toLocaleDateString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric'}).replace(/^1 /, '1er '); };
export function etatLivre(a) {
  const L = a.livre || {}, v = L.version ? ' ' + L.version : '';
  if (L.etape === 'premier_jet') return `premier jet${v}`;
  if (L.etape === 'bat') return a.validation ? `bon à tirer${v} validé le ${quandFr(a.validation.quand)} par ${a.validation.par}${a.validation.version && a.validation.version !== L.version ? ` (validation donnée sur la version ${a.validation.version})` : ''}` : `bon à tirer${v}, en attente de la validation du client`;
  return `version${v}, étape non précisée`;
}
export async function telechargerPdf(meta, S, b) {
  const P = (meta.livre || {}).pdf || {}; if (!P.morceaux) return;
  const lib = b.textContent; b.disabled = true;
  try {
    const parts = await S.pdf(meta.id, P.morceaux, (k, n) => { b.textContent = `Préparation du PDF… ${Math.round(k / n * 100)} %`; });
    const blob = new Blob(parts.map(s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }), {type: 'application/pdf'});
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = P.nom || 'livre.pdf'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    b.textContent = lib;
  } catch (e) { console.error(e); b.textContent = 'Le téléchargement n’a pas marché, réessayer'; }
  b.disabled = false;
}

// planches : la page 1 seule (à droite, comme un livre ouvert), puis 2-3, 4-5...
function planches(n) { const out = [[null, 1]]; for (let p = 2; p <= n; p += 2) out.push([p, p + 1 <= n ? p + 1 : null]); return out; }
const libPlanche = ([g, d]) => g && d ? `Pages ${g} et ${d}` : `Page ${g || d}`;

// 28/11/2026 : « Modifier » un commentaire attend le déploiement des règles Firestore (auteur autorisé à retoucher « texte »)
const MODIF_COMMENTAIRES = true;

// ---------- 29/11/2026 : le texte d'une page, pour le modifier sur place
const norm = t => String(t ?? '').replace(/[\s  ]+/g, ' ').trim();
const cleMot = t => norm(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
const OUVERTURES = new Set(['avantpropos', 'motdouverture', 'preface', 'dedicace', 'enguisedepreface']);
// lignes d'un même paragraphe recollées : le trait d'union de coupure (U+2010, posé par la mise en page) disparaît
// 03/12/2026 (Lucile : les traits d'union de coupure restaient dans le texte à modifier) : un trait d'union en fin de ligne est une
// coupure, qu'on retire, sauf devant une majuscule (Saint-Vit, Bas-Dauphiné) ou après un premier élément de mot composé (belle-maman).
const COMPOSE = /(?:^|[\s'’(])(arrière|grand|grands|grande|grandes|petit|petits|petite|petites|beau|beaux|belle|belles|demi|sous|vice|ex|non|après|avant|contre|mi|semi|porte|garde|chef|soi|peut|est|sont|dit|ci|là|au|états|nord|sud|franc|franche|haute?s?|basse?s?)-$/i;
const joindre = ls => ls.reduce((s, l) => { const t = String(l.t).trim(); if (!s) return t; if (/[‐\u00ad]$/.test(s)) return s.slice(0, -1) + t;
  if (/[a-zà-ÿ]-$/i.test(s)) return /^[A-ZÀ-Ý]/.test(t) || COMPOSE.test(s) ? s + t : s.slice(0, -1) + t; return s + ' ' + t; }, '').replace(/[‐\u00ad]$/, '');
function paragraphes(ls, col) {
  const out = []; let cur = null, prec = null;
  for (const l of ls) {
    const suite = cur && prec && Math.abs(l.x - col.x0) < 0.012 && prec.x <= col.x0 + 0.06 && Math.abs(l.sz - prec.sz) < 0.002 && (l.y - prec.y) < prec.h * 1.9;
    if (suite) cur.push(l); else { cur = [l]; out.push(cur); }
    prec = l;
  }
  return out.map(joindre);
}
// Modèle d'une page : ses lignes (place, taille, étirement), la colonne de texte, et les deux blocs « à part » :
// le titre de la couverture (page 1) et le mot d'ouverture (la page qui porte « Avant-propos »).
function modele(n, p) {
  const ratio = p.h / p.w;
  const lignes = (p.l || []).map(([x, y, w, h, sz, t], i) => {
    const fs = sz * ratio * 100;   // en cqw (pourcentage de la largeur de la page)
    ctx.font = `${fs * 10}px ${FONTE}`; const mes = ctx.measureText(String(t)).width || 1;
    return {i, x, y, w, h, sz, t: String(t), fs, sx: (w * 1000) / mes};
  });
  const contenu = lignes.filter(l => l.y >= 0.065 && l.y <= 0.93 && norm(l.t));
  let col = contenu.length ? {x0: Math.min(...contenu.map(l => l.x)), x1: Math.max(...contenu.map(l => l.x + l.w))} : {x0: 0.1, x1: 0.9};
  if (col.x1 - col.x0 < 0.55) col = {x0: Math.min(col.x0, 0.1), x1: Math.max(col.x1, 0.9)};
  for (const l of lignes) {
    const c = l.x + l.w / 2, pleine = l.w > 0.8 * (col.x1 - col.x0);
    l.al = !pleine && Math.abs(c - 0.5) < 0.025 && l.x > col.x0 + 0.03 ? 'c' : !pleine && Math.abs(l.x + l.w - col.x1) < 0.015 && l.x > col.x0 + 0.08 ? 'd' : 'g';
  }
  const m = {n, ratio, lignes, col, titre: null, mot: null, special: new Map()};
  if (n === 1 && contenu.length) {
    const max = Math.max(...contenu.map(l => l.sz)), g = contenu.filter(l => l.sz >= max * 0.85).sort((a, b) => a.y - b.y), autres = contenu.filter(l => l.sz < max * 0.85);
    if (g.length <= 4 && (!autres.length || max >= 1.4 * Math.max(...autres.map(l => l.sz)))) { m.titre = {lignes: g, texte: joindre(g)}; g.forEach(l => m.special.set(l.i, 'titre')); }
  }
  const chapeau = n <= 14 ? contenu.filter(l => OUVERTURES.has(cleMot(l.t))).sort((a, b) => a.y - b.y)[0] : null;
  if (chapeau) {
    const ls = contenu.filter(l => l.y > chapeau.y + chapeau.h * 0.5).sort((a, b) => a.y - b.y || a.x - b.x);
    const cm = ls.length ? {x0: Math.min(...ls.map(l => l.x)), x1: Math.max(...ls.map(l => l.x + l.w))} : col;
    m.mot = {lignes: ls, col: cm.x1 - cm.x0 > 0.5 ? cm : col, texte: ls.length ? paragraphes(ls, cm).join('\n\n') : '', chapeau};
    ls.forEach(l => m.special.set(l.i, 'mot'));
  }
  return m;
}
const TEXTE_CORR = v => `Remplacer par : « ${v} »`;
const lireCorr = t => { const m = /^Remplacer par : «\s?([\s\S]*?)\s?»$/.exec(String(t || '').trim()); return m ? m[1] : null; };

export function ouvrirRelecture(el, meta, S, U, opt = {}) {
  const N = (meta.livre || {}).pages || 0, PL = planches(N);
  const admin = !!opt.admin;
  const L = meta.livre || {}, etape = L.etape || '';
  const tactile = () => matchMedia('(pointer:coarse)').matches;
  // 03/12/2026 (Laurent : « pourquoi me parle-t-on d'image 7.1 que je ne vois pas ? ») : « 7.1 » est un nom interne ; on dit « Page 7, image 1 »
  const libImage = ref => { const [pg, i] = String(ref).split('.'); return i ? `Page ${pg}, image ${i}` : `Image ${ref}`; };
  let retours = [], courante = Math.min(Math.max(0, opt.planche | 0), PL.length - 1), ref = null, C = null, pageMot = 0;
  // 28/11/2026 (Laurent) : la double page, le zoom et le commentaire en cours survivent au rafraîchissement de la page.
  let luT = 0, luN = -1; const noterVue = () => { if (!S.lu || admin || courante === luN) return; const t = Date.now(); if (t - luT < 4000) { clearTimeout(noterVue.k); noterVue.k = setTimeout(noterVue, 4000); return; } luT = t; luN = courante; S.lu(meta.id, 'relire', courante, PL.length); };
  const memo = () => { noterVue(); const st = history.state || {}; if (!el.isConnected || st.p !== 'relire' || st.id !== meta.id) return; const r = repere() || {}; try { history.replaceState({...(history.state || {}), pl: courante, z, anc: r.anc, off: r.off}, ''); } catch (e) {} };
  const CLE_BROUILLON = 'vr-brouillon-' + meta.id;
  let validation = 'validation' in meta ? meta.validation : undefined;   // undefined : pas encore lue
  let finiPJ;   // premier jet : undefined = pas lu, 0 = lecture en cours, null = pas fini, objet = fini
  let finiBat;  // 29/11 : bon à tirer, « J'ai fini : corrigez le livre » (validation/fin_<V>), mêmes valeurs
  const verrou = () => !admin && !!validation;   // livre validé : plus de commentaire du client
  // 28/11/2026 (Laurent : « ce n'est pas clair pour moi comment le valider ») : l'administrateur qui est aussi lecteur du livre
  // (il l'offre à sa famille) suit le même parcours de validation qu'un client.
  const lecteur = !admin || (meta.lecteurs || []).map(x => String(x).toLowerCase()).includes(String(U.email || '').toLowerCase());
  const titreEtape = etape === 'bat' ? 'Bon à tirer' : etape === 'premier_jet' ? 'Premier jet' : 'Mon livre';
  const veutChoix = admin ? !!(meta.proposition || meta.orientation) : !!meta.orientation;
  el.innerHTML = `<div class="relecture">
    <div class="rl-tete"><div class="rl-titre"><h1>${titreEtape}${etape && L.version ? ` <span class="rl-v">${esc(L.version)}</span>` : ''}</h1><p class="petit">${joli(meta.titre)} · ${N} pages${!etape && L.version ? ` · version ${esc(L.version)}` : ''}</p></div>
      <p class="rl-aide"><span class="rl-aide-t"></span> <button type="button" class="btn-lien rl-plus" aria-expanded="false" aria-controls="rl-mode">Mode d’emploi</button></p>
      <div class="rl-zoom" role="group" aria-label="Taille des pages"><button type="button" data-z="-" aria-label="Rapetisser les pages">−</button><span class="rl-z">100 %</span><button type="button" data-z="+" aria-label="Agrandir les pages">+</button><button type="button" data-z="1">Ajuster</button></div>
      ${admin ? `<div class="rl-admin"><label class="rl-ouvrir"><input type="checkbox" data-ouvrir="relecture" ${meta.relecture ? 'checked' : ''}> Relecture ouverte au client</label>${veutChoix ? `<label class="rl-ouvrir"><input type="checkbox" data-ouvrir="choix" ${meta.orientation ? 'checked' : ''}> Choix ouverts au client</label>` : ''}</div>` : ''}
      <button type="button" class="rl-reduire" aria-expanded="true" title="Réduire ou déplier l’en-tête">Réduire l’en-tête</button>
      <div class="rl-etape-zone" aria-live="polite"></div></div>
    <div class="rl-chg" role="region" aria-label="Ce qui a changé dans cette version" hidden></div>
    <div class="rl-mode" id="rl-mode" role="region" aria-label="Mode d’emploi" hidden></div>
    <div class="rl-corps">
      <nav class="rl-nav" aria-label="Sommaire du livre"><button type="button" class="rl-nav-bt" aria-expanded="true" aria-controls="rl-nav-liste" title="Rentrer ou sortir le sommaire"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg><span>Sommaire</span></button>
        <ol class="rl-nav-liste" id="rl-nav-liste"><li><button type="button" data-nav="1"><span class="t">Couverture</span><span class="n">1</span></button></li></ol></nav>
      <div class="rl-pages" tabindex="-1"><div class="rl-amont" data-anc="amont"></div>${PL.map((pl, k) => `<section class="planche" data-pl="${k}" data-anc="pl-${k}" aria-label="${libPlanche(pl)}"><h2 class="rl-lib">${libPlanche(pl)}</h2><div class="pl-pages">${pl.map(n => n ? `<div class="pg" data-n="${n}" style="aspect-ratio:148/210"><span class="pg-num">${n}</span></div>` : '<div class="pg vide" aria-hidden="true"></div>').join('')}</div></section>`).join('')}<div class="rl-aval" data-anc="aval"></div><section class="rl-fin" data-anc="fin" aria-live="polite"></section></div>
      <div class="rl-poignee" role="separator" aria-orientation="vertical" aria-label="Largeur du cadre des commentaires (glisser, ou flèches du clavier)" tabindex="0"></div>
      <aside class="rl-notes" aria-label="Commentaires">
        <button type="button" class="rl-notes-x btn">Fermer</button>
        <h2 class="rl-ici"></h2>
        <form class="rl-form"><div class="rl-ref" hidden></div>
          <fieldset class="rl-genre"><legend class="cache-visuel">Type de remarque</legend>${GENRES.map(([k, l], i) => `<label><input type="radio" name="genre" value="${k}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
          <label class="cache-visuel" for="rl-texte">Votre commentaire</label>
          <textarea id="rl-texte" rows="4" placeholder="Votre remarque sur cette double page…"></textarea>
          <button class="btn btn-1" type="submit">Ajouter le commentaire</button><span class="note-ok" role="status"></span></form>
        <div class="rl-liste"></div>
        <label class="rl-tous"><input type="checkbox"> Voir tous les commentaires du livre</label>
      </aside></div>
    <div class="rl-actions" role="toolbar" aria-label="Que faire de ce texte ?" hidden><button type="button" class="rl-modifier">Modifier ce texte</button><button type="button" class="rl-citer">Commenter ce passage</button></div>
    <div class="rl-bulle" role="tooltip" hidden></div>
    <div class="rl-modale" hidden></div>
    <p class="cache-visuel rl-annonce" role="status" aria-live="polite"></p>
    <button class="rl-mobile btn btn-1">Commentaires</button></div>`;
  const pagesEl = el.querySelector('.rl-pages'), notes = el.querySelector('.rl-notes'), form = el.querySelector('.rl-form'),
        txt = el.querySelector('#rl-texte'), refEl = el.querySelector('.rl-ref'), liste = el.querySelector('.rl-liste'),
        tous = el.querySelector('.rl-tous input'), actions = el.querySelector('.rl-actions'), citer = el.querySelector('.rl-citer'),
        btModifier = el.querySelector('.rl-modifier'), bulle = el.querySelector('.rl-bulle'), rel = el.querySelector('.relecture');
  const annoncer = t => { const a = el.querySelector('.rl-annonce'); a.textContent = ''; setTimeout(() => { a.textContent = t; }, 30); };

  // ---------- pages, chargées à l'approche
  const charge = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { charge.unobserve(e.target); remplir(e.target); } }), {rootMargin: '1200px 0px'});
  el.querySelectorAll('.pg[data-n]').forEach(p => charge.observe(p));
  const cachePages = new Map(), lirePage = n => { if (!cachePages.has(n)) cachePages.set(n, S.page(meta.id, n).catch(e => { cachePages.delete(n); throw e; })); return cachePages.get(n); };
  const modeles = new Map(), pageDiv = n => el.querySelector(`.pg[data-n="${n}"]`);
  async function remplir(div) {
    const n = +div.dataset.n;
    let p; try { p = await lirePage(n); } catch (e) { div.insertAdjacentHTML('beforeend', '<span class="petit pg-err">Page indisponible</span>'); return; }
    if (!p) return;
    div.style.aspectRatio = `${p.w}/${p.h}`; div.querySelector('.pg-num')?.remove();
    const m = modele(n, p); modeles.set(n, m);
    div.insertAdjacentHTML('afterbegin', `<img src="${p.i}" alt="Page ${n}" draggable="false"><div class="pg-texte">${m.lignes.map(l =>
      `<span data-i="${l.i}" style="left:${l.x * 100}%;top:${l.y * 100}%;font-size:${l.fs}cqw;transform:scaleX(${l.sx.toFixed(3)})">${marquer(l, p.c)}</span>`).join(' ')}</div>${(p.im || []).map(([x, y, w, h, nom]) => `<button class="pg-img${(p.ci || []).includes(nom) ? ' neuve' : ''}" data-img="${esc(nom)}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%" aria-label="${esc(libImage(nom))} : la commenter"><span>Commenter cette image</span></button>`).join('')}${liensSommaire(p)}`);
    div.querySelectorAll('[data-sommaire]').forEach(b => b.onclick = e => { e.stopPropagation(); aller(+b.dataset.sommaire); });
    majPage(n); if (n === pageMot) majBlocMot();
  }
  // 28/11/2026 (Laurent) : le sommaire est cliquable. Sur la page qui porte le titre « Sommaire », chaque numéro de page et ce qui
  // est sur la même ligne (numéro de chapitre, titre, points de conduite) forment un lien vers cette page.
  function entreesSommaire(p) {
    const L = p.l || [];
    return L.filter(l => /^\d{1,3}$/.test(String(l[5]).trim()) && +l[5] >= 1 && +l[5] <= N).map(l => {
      const cy = l[1] + l[3] / 2, rang = L.filter(m => m !== l && Math.abs(m[1] + m[3] / 2 - cy) < Math.max(l[3], 0.008) * 0.7).sort((a, b) => a[0] - b[0]);
      const num = rang.filter(m => /^[IVXLC]+$/.test(String(m[5]).trim())).map(m => String(m[5]).trim()).join(' ');
      const titre = rang.filter(m => !/^[IVXLC]+$/.test(String(m[5]).trim())).map(m => String(m[5]).replace(/[ . …]+$/, '').trim()).filter(Boolean).join(' ');
      return {n: +l[5], num, titre};
    }).filter(e => e.titre).sort((a, b) => a.n - b.n);
  }
  function liensSommaire(p) {
    const L = p.l || []; if (!L.some(l => /^\s*sommaire\s*$/i.test(l[5]))) return '';
    return L.filter(l => /^\d{1,3}$/.test(String(l[5]).trim()) && +l[5] >= 1 && +l[5] <= N).map(l => {
      const cy = l[1] + l[3] / 2, rang = L.filter(m => Math.abs(m[1] + m[3] / 2 - cy) < Math.max(l[3], 0.008) * 0.7);
      const x0 = Math.min(...rang.map(m => m[0])), x1 = Math.max(...rang.map(m => m[0] + m[2])), y0 = Math.min(...rang.map(m => m[1])), y1 = Math.max(...rang.map(m => m[1] + m[3]));
      const titre = rang.filter(m => m !== l && !/^[IVXLC]+$/.test(String(m[5]).trim())).map(m => String(m[5]).replace(/[ . ]+$/, '')).join(' ');
      return `<button class="pg-lien" data-sommaire="${+l[5]}" style="left:${(x0 * 100 - 0.6).toFixed(2)}%;top:${(y0 * 100 - 0.3).toFixed(2)}%;width:${((x1 - x0) * 100 + 1.2).toFixed(2)}%;height:${((y1 - y0) * 100 + 0.6).toFixed(2)}%" aria-label="Aller à la page ${+l[5]}${titre ? ' : ' + esc(titre) : ''}" title="Aller à la page ${+l[5]}"></button>`;
    }).join('');
  }

  // ---------- 28/12/2026 (Corentin : « voir facilement et rapidement le diff du livre ») : les pages portent, calculés à la publication
  // (hq/comparer_versions.py), le texte nouveau (c), les images nouvelles (ci) et le nombre de passages retirés (r) depuis la dernière version lue.
  function marquer(l, c) {
    const M = (c || []).filter(x => x[0] === l.i); if (!M.length) return esc(l.t);
    let s = '', k = 0; M.forEach(([, a, b]) => { s += esc(l.t.slice(k, a)) + `<mark>${esc(l.t.slice(a, b))}</mark>`; k = b; }); return s + esc(l.t.slice(k));
  }
  const chg = L.chg && (L.chg.pages || []).length ? L.chg : null, barreChg = el.querySelector('.rl-chg');
  let chgOn = false, chgK = -1;
  function majBarreChg() {
    if (!chg) return; const bascule = barreChg.hidden === chgOn; barreChg.hidden = !chgOn; rel.classList.toggle('voir-chg', chgOn);
    if (bascule) dessinerNav();   // le sommaire dit combien de pages ont changé dans chaque chapitre
    el.querySelectorAll('[data-chg]').forEach(b => { b.setAttribute('aria-pressed', chgOn); b.classList.toggle('actif', chgOn); });
    if (!chgOn) return;
    const P = chg.pages, n = P[chgK];
    barreChg.innerHTML = `<div class="rl-chg-nav"><button type="button" data-chg-va="-1" aria-label="Changement précédent" ${chgK <= 0 ? 'disabled' : ''}>‹</button><b>Page ${n}</b><span class="petit">${chgK + 1} sur ${P.length}</span><button type="button" data-chg-va="1" aria-label="Changement suivant" ${chgK >= P.length - 1 ? 'disabled' : ''}>›</button></div>
      <p class="rl-chg-t"></p><div class="rl-chg-pages" role="group" aria-label="Pages modifiées">${P.map((p, i) => `<button type="button" data-chg-p="${i}"${i === chgK ? ' class="ici" aria-current="true"' : ''} aria-label="Page ${p}">${p}</button>`).join('')}</div><button type="button" class="rl-chg-x" data-chg-ferme aria-label="Ne plus montrer les changements">×</button>`;
    barreChg.querySelectorAll('[data-chg-va]').forEach(b => b.onclick = () => { const v = +b.dataset.chgVa, vues = pagesDe(courante);
      // après un défilement à la main, on repart de la double page affichée
      let k = chgK + v; if (!vues.includes(P[chgK])) { const s = P.findIndex(p => p > Math.max(...vues)); k = v > 0 ? (s < 0 ? P.length - 1 : s) : Math.max(0, P.filter(p => p < Math.min(...vues)).length - 1); }
      allerChg(k); const n2 = barreChg.querySelector(`[data-chg-va="${v}"]`); (n2 && !n2.disabled ? n2 : barreChg.querySelector('[data-chg-ferme]')).focus({preventScroll: true}); });
    // 28/12/2026 (Laurent : « voir facilement à quelles pages il y a des changements ») : toutes les pages modifiées, en une ligne qui défile
    barreChg.querySelectorAll('[data-chg-p]').forEach(b => b.onclick = () => allerChg(+b.dataset.chgP));
    const bande = barreChg.querySelector('.rl-chg-pages'), ici = bande.querySelector('.ici'); if (ici) bande.scrollLeft = ici.offsetLeft - bande.offsetLeft - bande.clientWidth / 2 + ici.offsetWidth / 2;
    barreChg.querySelector('[data-chg-ferme]').onclick = () => { chgOn = false; majBarreChg(); };
    lirePage(n).then(p => { const t = barreChg.querySelector('.rl-chg-t'); if (!t || P[chgK] !== n || !p) return;
      const q = []; if ((p.c || []).length) q.push('Le texte nouveau est surligné.'); if ((p.ci || []).length) q.push(p.ci.length > 1 ? 'Les images nouvelles sont encadrées.' : 'L’image nouvelle est encadrée.');
      if (p.r) q.push(p.r > 1 ? `${p.r} passages ont été retirés ou remplacés.` : 'Un passage a été retiré ou remplacé.');
      t.textContent = q.join(' '); }).catch(() => {});
  }
  function allerChg(k) { chgK = Math.max(0, Math.min(chg.pages.length - 1, k)); majBarreChg(); const pg = pageDiv(chg.pages[chgK]), pl = pg && pg.closest('.planche');
    if (pg && pg.offsetTop > pl.querySelector('.pg').offsetTop + 40) pg.scrollIntoView({behavior: 'smooth', block: 'start'}); else aller(chg.pages[chgK]);   // téléphone : les deux pages sont l'une sous l'autre
    annoncer(`Page ${chg.pages[chgK]}, changement ${chgK + 1} sur ${chg.pages.length}`); }
  function basculerChg() { if (chgOn) { chgOn = false; majBarreChg(); return; } chgOn = true;
    const ici = pagesDe(courante)[0] || 1, k = courante ? chg.pages.findIndex(n => n >= ici) : 0; allerChg(k < 0 ? chg.pages.length - 1 : k); }

  // ---------- zoom (01/11, Laurent) : boutons, Ctrl ou ⌘ + molette, touches + et - ; le texte sélectionnable suit (unités cqw)
  let z = 1;
  function zoomer(nz, cx) {
    nz = Math.max(0.5, Math.min(3, Math.round(nz * 4) / 4)); if (nz === z) return;
    const r = pagesEl.getBoundingClientRect(), fx = (pagesEl.scrollLeft + (cx ?? r.width / 2)) / pagesEl.scrollWidth, fy = (pagesEl.scrollTop + r.height / 2) / pagesEl.scrollHeight;
    z = nz; pagesEl.style.setProperty('--z', z); el.querySelector('.rl-z').textContent = Math.round(z * 100) + ' %';
    pagesEl.classList.toggle('zoome', z > 1); memo();
    pagesEl.scrollLeft = fx * pagesEl.scrollWidth - (cx ?? r.width / 2); pagesEl.scrollTop = fy * pagesEl.scrollHeight - r.height / 2;
  }
  el.querySelector('.rl-zoom').addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (!b) return; zoomer(b.dataset.z === '+' ? z + 0.25 : b.dataset.z === '-' ? z - 0.25 : 1); });
  pagesEl.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomer(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - pagesEl.getBoundingClientRect().left); }, {passive: false});
  const surTouche = e => { if (!el.isConnected) { removeEventListener('keydown', surTouche); return; } if (e.target.matches('textarea, input, select, [contenteditable]')) return; if (e.key === '+' || e.key === '=') zoomer(z + 0.25); if (e.key === '-') zoomer(z - 0.25); };
  addEventListener('keydown', surTouche);

  // ---------- 01/12/2026 (Laurent : « se déplacer en cliquant avec la souris et en bougeant ») : la main qui attrape.
  // À la souris, appuyer hors du texte (marges, blancs, entre les lignes) puis bouger déplace le livre dans tous les sens ;
  // la touche Espace maintenue ou le bouton du milieu permettent de l'attraper n'importe où, même sur le texte.
  // Sur le texte sans Espace, rien ne change : on sélectionne pour commenter ou modifier.
  let main = null, espace = false;
  const surEspace = e => { if (!el.isConnected) { removeEventListener('keydown', surEspace); removeEventListener('keyup', surEspace); return; }
    if (e.key !== ' ' || e.target.matches('textarea, input, select, button, [contenteditable]')) return;
    if (e.type === 'keydown') { e.preventDefault(); if (!espace) { espace = true; pagesEl.classList.add('attrape'); } } else { espace = false; pagesEl.classList.remove('attrape'); } };
  addEventListener('keydown', surEspace); addEventListener('keyup', surEspace);
  pagesEl.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || editeur) return;
    const milieu = e.button === 1;
    if (!milieu && e.button !== 0) return;
    if (!milieu && !espace && e.target.closest('.pg-texte span, button, a, input, textarea, select, .pg-corr, .pg-img, .pg-edit, [contenteditable]')) return;
    if (!e.target.closest('.planche') && !milieu && !espace && e.target !== pagesEl) return;
    main = {x: e.clientX, y: e.clientY, l: pagesEl.scrollLeft, t: pagesEl.scrollTop, id: e.pointerId, bouge: false};
    if (milieu || espace) e.preventDefault();
  });
  pagesEl.addEventListener('pointermove', e => {
    if (!main || e.pointerId !== main.id) return;
    const dx = e.clientX - main.x, dy = e.clientY - main.y;
    if (!main.bouge) { if (Math.hypot(dx, dy) < 4) return; main.bouge = true; pagesEl.classList.add('glisse-livre'); try { pagesEl.setPointerCapture(main.id); } catch (_) {} getSelection()?.removeAllRanges(); masquerActions(); }
    pagesEl.scrollLeft = main.l - dx; pagesEl.scrollTop = main.t - dy; e.preventDefault();
  });
  const finMain = e => { if (!main || (e && e.pointerId !== main.id)) return; const b = main.bouge; main = null; pagesEl.classList.remove('glisse-livre');
    if (b) { const stop = ev => { ev.stopPropagation(); ev.preventDefault(); }; pagesEl.addEventListener('click', stop, {capture: true, once: true}); setTimeout(() => pagesEl.removeEventListener('click', stop, {capture: true}), 0); } };
  pagesEl.addEventListener('pointerup', finMain); pagesEl.addEventListener('pointercancel', finMain);
  pagesEl.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });

  // ---------- planche courante, et repère de défilement (le rafraîchissement rouvre le même endroit, choix compris)
  const vis = new Map();
  const suit = new IntersectionObserver(es => {
    es.forEach(e => vis.set(+e.target.dataset.pl, e.intersectionRatio));
    let best = courante, r = 0; vis.forEach((v, k) => { if (v > r) { r = v; best = k; } });   // aucune planche à l'écran (choix, fin du livre) : on garde la dernière vue
    if (best !== courante) { courante = best; afficher(); memo(); majNavIci(); }
  }, {threshold: [0, 0.25, 0.5, 0.75, 1]});
  function repere() {
    const haut = pagesEl.getBoundingClientRect().top;
    for (const s of pagesEl.children) { const r = s.getBoundingClientRect(); if (r.height > 1 && r.bottom > haut + 40 && s.dataset.anc) return {anc: s.dataset.anc, off: Math.max(0, Math.min(1, (haut - r.top) / r.height))}; }
    return null;
  }
  function allerRepere(anc, off = 0, doux = false) {
    const s = anc && pagesEl.querySelector(`[data-anc="${anc}"]`); if (!s) return false;
    const r = s.getBoundingClientRect(), haut = pagesEl.getBoundingClientRect().top;
    pagesEl.scrollTo({top: pagesEl.scrollTop + r.top - haut + (off || 0) * r.height - (off ? 0 : 8), behavior: doux ? 'smooth' : 'auto'}); return true;
  }
  // garder la même planche sous les yeux quand un bloc s'insère au-dessus
  function garderPosition(f) {
    const haut = pagesEl.getBoundingClientRect().top, a = [...pagesEl.querySelectorAll('.planche')].find(s => s.getBoundingClientRect().bottom > haut + 1), avant = a ? a.getBoundingClientRect().top : 0;
    f(); if (a && pagesEl.scrollTop > 0) pagesEl.scrollTop += a.getBoundingClientRect().top - avant;
  }
  if (opt.z && opt.z !== 1) zoomer(+opt.z);
  if (!(opt.anc && allerRepere(opt.anc, opt.off)) && courante) el.querySelector(`.planche[data-pl="${courante}"]`)?.scrollIntoView({block: 'start'});
  el.querySelectorAll('.planche').forEach(s => suit.observe(s));
  let ancIci = 'amont', memoK = 0;
  pagesEl.addEventListener('scroll', () => { masquerActions(); bulle.hidden = true; finAppui(); clearTimeout(memoK); memoK = setTimeout(() => { const r = repere(); if (r && r.anc !== ancIci) { ancIci = r.anc;
    // 02/12/2026 (audit UX) : arrivé d'un saut aux choix d'après le livre ou à la fin, le cadre des commentaires disait « Page 1 » :
    // il suit maintenant la dernière page (avant le livre : la couverture)
    const k = ['aval', 'fin'].includes(ancIci) ? PL.length - 1 : ancIci === 'amont' ? 0 : -1;
    if (k >= 0 && k !== courante && ![...vis.values()].some(v => v > 0)) { courante = k; afficher(); }
    majNavIci(); } memo(); }, 160); }, {passive: true});

  // ---------- références : passage sélectionné ou image
  function poserRef(r) {
    ref = r;
    refEl.hidden = !r;
    refEl.innerHTML = r ? `<span>${r.ref ? esc(libImage(r.ref)) : `Page ${r.page}`}${r.citation ? ` : « ${esc(r.citation.slice(0, 220))}${r.citation.length > 220 ? '…' : ''} »` : ''}</span><button type="button" aria-label="Retirer la référence">×</button>` : '';
    if (r) refEl.querySelector('button').onclick = () => poserRef(null);
  }
  function selectionCourante() {
    const s = getSelection(); if (!s || s.isCollapsed) return null;
    const t = s.toString().replace(/\s+/g, ' ').trim(); if (t.length < 2) return null;
    const noeud = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    const pg = noeud && noeud.closest('.pg[data-n]'); if (!pg || noeud.closest('.pg-edit')) return null;
    return {page: +pg.dataset.n, citation: t, rect: s.getRangeAt(0).getBoundingClientRect(), span: noeud.closest('.pg-texte span')};
  }
  // La petite barre flottante : « Modifier ce texte » et « Commenter ce passage », après une sélection ou un simple clic sur une ligne.
  let actionsMode = '';
  function montrerActions(x, y, mode, T, citation, page) {
    const peutModifier = T && modifiable(T), peutCommenter = !verrou();
    if (!peutModifier && !peutCommenter) { masquerActions(); return; }
    actionsMode = mode; actions.hidden = false; btModifier.hidden = !peutModifier; citer.hidden = !peutCommenter;
    btModifier.textContent = T && T.type === 'titre' ? 'Modifier le titre' : T && T.type === 'mot' ? 'Modifier le mot d’ouverture' : 'Modifier ce texte';
    citer.textContent = mode === 'selection' ? 'Commenter ce passage' : 'Commenter cette ligne';
    const w = actions.offsetWidth || 320, h = actions.offsetHeight || 44;
    actions.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`; actions.style.top = `${y - h - 10 < 64 ? y + 22 : y - h - 10}px`;
    btModifier.onclick = () => { masquerActions(); getSelection().removeAllRanges(); ouvrirEditeur(T); };
    citer.onclick = () => { poserRef({page, citation}); masquerActions(); getSelection().removeAllRanges(); ouvrirMobile(); txt.focus(); };
  }
  let visee = null;
  function masquerActions() { actions.hidden = true; actionsMode = ''; if (visee) { visee.classList.remove('visee'); visee = null; } }
  const majCiter = () => {
    const s = selectionCourante();
    if (!s) { if (actionsMode === 'selection') masquerActions(); return; }
    montrerActions(s.rect.left, s.rect.top, 'selection', s.span ? cibleDe(s.span) : null, s.citation, s.page);
  };
  const surSelection = () => { if (!el.isConnected) { document.removeEventListener('selectionchange', surSelection); return; } setTimeout(majCiter, 10); };
  document.addEventListener('selectionchange', surSelection);

  // ---------- commentaires
  const pagesDe = k => PL[k].filter(Boolean);
  // 03/12/2026 (Laurent : « les commentaires restent, mais il faut un petit label qui montre qu'il a été pris en compte, ou qu'il
  // est en cours ») : Reçu (en attente de la prochaine version), En cours (la version qui le reprend se construit), Pris en compte
  // dans la Vn, ou Pas retenu avec la raison donnée par la passe (voir retours_auto.py, VERDICTS-<version>.json).
  function etiquette(r) {
    if (r.statut === 'fait' && r.pas_retenu) return `<span class="rl-etat non">Pas retenu</span>`;
    if (r.statut === 'fait') return `<span class="rl-etat pris">Pris en compte${r.traite ? ` dans la ${esc(r.traite)}` : ''}</span>`;
    if (r.en_cours) return `<span class="rl-etat cours">En cours${typeof r.en_cours === 'string' ? ` : ${esc(r.en_cours)} en préparation` : ''}</span>`;
    return `<span class="rl-etat recu" title="Il sera repris dans la prochaine version du livre">Reçu</span>`;
  }
  function carte(r) {
    const quand = r.cree ? new Date(r.cree).toLocaleDateString('fr-FR', {day: 'numeric', month: 'long'}).replace(/^1 /, '1er ') : '';
    return `<article class="rl-com ${r.statut === 'fait' ? 'fait' : ''}" data-r="${esc(r.id)}">
      <p class="rl-com-ref">${r.genre && r.genre !== 'correction' ? `<span class="rl-badge ${esc(r.genre)}">${esc(GLIB[r.genre] || '')}</span> ` : ''}<button class="btn-lien" data-aller="${r.page}">${r.ref ? esc(libImage(r.ref)) : `Page ${r.page}`}</button>${r.citation ? ` : « ${esc(r.citation.length > 260 ? r.citation.slice(0, 260) + '…' : r.citation)} »` : ''}</p>
      <p class="rl-com-txt">${esc(r.texte)}</p>
      <p class="petit">${etiquette(r)} ${admin ? esc(r.auteur) + ' · ' : ''}${esc(quand)}</p>
      ${r.statut === 'fait' && r.pas_retenu ? `<p class="rl-com-rep"><b>Pourquoi :</b> ${esc(r.pas_retenu)}</p>` : ''}
      ${r.reponse ? `<p class="rl-com-rep"><b>Réponse de Vos Racines :</b> ${esc(r.reponse)}</p>` : ''}
      ${admin ? `<form class="rl-rep" data-rep="${esc(r.id)}"><label class="cache-visuel" for="rep-${esc(r.id)}">Réponse au client</label><input id="rep-${esc(r.id)}" type="text" maxlength="500" value="${esc(r.reponse || '')}" placeholder="Répondre au client (une ligne)"><button class="btn" type="submit">${r.reponse ? 'Modifier la réponse' : 'Répondre'}</button></form>` : ''}
      <div class="rangee">${admin ? `<button class="btn" data-fait="${esc(r.id)}">${r.statut === 'fait' ? 'Rouvrir' : 'Marquer corrigé'}</button>` : ''}${MODIF_COMMENTAIRES && r.auteur === U.email && r.statut !== 'fait' && !verrou() && S.modifierRetour ? `<button class="btn-lien" data-modif="${esc(r.id)}">Modifier</button>` : ''}${admin || r.auteur === U.email ? `<button class="btn-lien" data-suppr="${esc(r.id)}">Supprimer</button>` : ''}</div></article>`;
  }
  const quandMs = r => { const c = r.cree; if (!c) return Date.now(); const t = c.toMillis ? c.toMillis() : c.seconds ? c.seconds * 1000 : new Date(c).getTime(); return isFinite(t) ? t : 0; };
  function afficher() {
    const ps = pagesDe(courante);
    el.querySelector('.rl-ici').textContent = libPlanche(PL[courante]);
    txt.placeholder = `Votre remarque sur ${ps.length > 1 ? 'cette double page' : 'cette page'}…`;
    const L = (tous.checked ? retours : retours.filter(r => ps.includes(r.page))).sort((a, b) => quandMs(b) - quandMs(a) || b.page - a.page);   // 03/12/2026 (Laurent) : les plus récents en haut
    liste.innerHTML = L.length ? L.map(carte).join('') : `<p class="petit">${tous.checked ? 'Aucun commentaire pour l’instant.' : 'Aucun commentaire sur ces pages.'}</p>`;
    el.querySelector('.rl-mobile').textContent = `Commentaires (${retours.filter(r => ps.includes(r.page)).length})`;
    majCompte();
  }
  // après tout changement des commentaires : la liste, et les lignes corrigées dans les pages
  function majRetours(pages) { afficher(); (pages || [...modeles.keys()]).forEach(majPage); }
  liste.addEventListener('click', async e => {
    const a = e.target.closest('[data-aller]'); if (a) { aller(+a.dataset.aller); return; }
    // 28/11/2026 (Laurent : « pouvoir modifier un commentaire une fois qu'on l'a créé ») : édition en place, tant qu'il n'est pas traité
    const md = e.target.closest('[data-modif]');
    if (md) {
      const r = retours.find(x => x.id === md.dataset.modif), art = md.closest('.rl-com'), p = art && art.querySelector('.rl-com-txt'); if (!r || !p) return;
      p.outerHTML = `<form class="rl-modif"><label class="cache-visuel" for="m-${esc(r.id)}">Modifier le commentaire</label><textarea id="m-${esc(r.id)}" rows="4" maxlength="4900">${esc(r.texte)}</textarea>
        <div class="rangee"><button class="btn btn-1" type="submit">Enregistrer</button><button class="btn" type="button" data-annul>Annuler</button></div><p class="msg-erreur" role="alert"></p></form>`;
      md.hidden = true;
      const f = art.querySelector('.rl-modif'), ta = f.querySelector('textarea'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      f.querySelector('[data-annul]').onclick = () => afficher();
      ta.addEventListener('keydown', ev => { if (ev.key === 'Escape') afficher(); });
      f.onsubmit = async ev => {
        ev.preventDefault(); const t = ta.value.trim(); if (!t) { ta.focus(); return; }
        const b = f.querySelector('[type=submit]'); b.disabled = true;
        try { await S.modifierRetour(meta.id, r.id, t); r.texte = t; majRetours([r.page]); }
        catch (err) { console.error(err); b.disabled = false; f.querySelector('.msg-erreur').textContent = 'La modification n’a pas été enregistrée. Réessayez dans un instant.'; }
      };
      return;
    }
    const f = e.target.closest('[data-fait]');
    if (f) { const r = retours.find(x => x.id === f.dataset.fait); r.statut = r.statut === 'fait' ? 'ouvert' : 'fait'; await S.majRetour(meta.id, r.id, {statut: r.statut}); majRetours([r.page]); return; }
    const s = e.target.closest('[data-suppr]');
    if (s && confirmer(s)) { const r = retours.find(x => x.id === s.dataset.suppr); await S.supprimerRetour(meta.id, s.dataset.suppr); retours = retours.filter(x => x.id !== s.dataset.suppr); majRetours(r ? [r.page] : null); }
  });
  // 02/11/2026 (audit UX, F3) : l'administrateur répond sous chaque commentaire (champ « reponse », déjà permis par firestore.rules)
  liste.addEventListener('submit', async e => {
    const f = e.target.closest('[data-rep]'); if (!f) return;
    e.preventDefault();
    const r = retours.find(x => x.id === f.dataset.rep); if (!r) return;
    const v = f.querySelector('input').value.trim().slice(0, 500), b = f.querySelector('button'); b.disabled = true;
    try { await S.majRetour(meta.id, r.id, {reponse: v}); r.reponse = v; afficher(); }
    catch (err) { console.error(err); b.disabled = false; b.textContent = 'L’envoi n’a pas marché, réessayer'; }
  });
  function confirmer(b) { if (b.dataset.ok) return true; b.dataset.ok = 1; b.textContent = 'Confirmer la suppression'; return false; }
  tous.onchange = afficher;
  try { const b = sessionStorage.getItem(CLE_BROUILLON); if (b && !txt.value) txt.value = b; } catch (e) {}
  txt.addEventListener('input', () => { try { txt.value.trim() ? sessionStorage.setItem(CLE_BROUILLON, txt.value) : sessionStorage.removeItem(CLE_BROUILLON); } catch (e) {} });
  form.onsubmit = async e => {
    e.preventDefault();
    const t = txt.value.trim(); if (!t) { txt.focus(); return; }
    const genre = (form.querySelector('input[name=genre]:checked') || {}).value || 'correction';
    const r = {page: ref ? ref.page : pagesDe(courante)[0], ref: ref && ref.ref || '', citation: ref && ref.citation ? ref.citation.slice(0, 1000) : '', texte: t, genre};
    const b = form.querySelector('button[type=submit]'); b.disabled = true;
    try { const id = await S.ajouterRetour(meta.id, r); retours.push({...r, id, auteur: U.email, cree: new Date().toISOString(), statut: 'ouvert'}); txt.value = ''; try { sessionStorage.removeItem(CLE_BROUILLON); } catch (e) {} poserRef(null); form.querySelector('.note-ok').textContent = 'Merci, c’est noté.'; setTimeout(() => form.querySelector('.note-ok').textContent = '', 2500); majRetours([r.page]); }
    catch (err) { console.error(err); form.querySelector('.note-ok').textContent = 'L’envoi n’a pas marché. Réessayez dans un instant.'; }
    b.disabled = false;
  };
  function aller(n) { const pg = pageDiv(n); if (pg) pg.closest('.planche').scrollIntoView({behavior: 'smooth', block: 'start'}); }

  // ---------- 29/11/2026 (Laurent : « modifier directement le texte avec la souris qui clique à l'endroit, un champ de texte
  // éditable ») : chaque ligne d'une page se modifie sur place. Double-clic (ou appui long), ou un clic puis « Modifier ce texte ».
  // Le titre de la couverture et le mot d'ouverture sont des champs à part entière : un seul clic les ouvre.
  // Une ligne corrigée devient un commentaire « correction » (citation = l'ancienne ligne, texte « Remplacer par : « … » ») ;
  // le titre et le mot d'ouverture s'enregistrent dans les choix du livre quand ils sont ouverts, sinon en commentaire aussi.
  const viaChoix = T => (T.type === 'titre' || T.type === 'mot') && !!C && C.dispo;
  // 05/12/2026 (Laurent : le mot de Grany « pas pris en compte » alors que le livre l'était) : un titre ou un mot enregistré AVANT la
  // dernière version du livre a déjà été repris (ou corrigé) par cette version ; la page montre alors le texte imprimé, pas l'ancien.
  // Un champ changé pendant cette visite reste montré tel quel.
  const frais = new Set();
  const perime = champ => {
    if (frais.has(champ)) return false;
    try { const c = C && C.choix && C.choix.maj; const t = !c ? 0 : c.toMillis ? c.toMillis() : c.seconds ? c.seconds * 1000 : c instanceof Date ? c.getTime() : Date.parse(c);
      const l = Date.parse((meta.livre || {}).maj || ''); return !!(t && l && t < l); } catch (e) { return false; }
  };
  const modifiable = T => viaChoix(T) || !verrou();
  const cleT = T => T.type === 'ligne' ? 'l:' + T.i : T.type;
  function cibleDe(span) {
    const pg = span.closest('.pg[data-n]'); if (!pg) return null;
    const n = +pg.dataset.n, m = modeles.get(n), i = +span.dataset.i; if (!m) return null;
    const sp = m.special.get(i); return sp ? {type: sp, n} : {type: 'ligne', n, i};
  }
  const cibleDeCle = (n, k) => k === 'titre' || k === 'mot' ? {type: k, n} : {type: 'ligne', n, i: +k.slice(2)};
  // Où en est chaque cible d'une page : le texte imprimé, le texte courant s'il a été changé, et d'où vient le changement.
  function etatsPage(n) {
    const m = modeles.get(n), out = new Map(); if (!m) return out;
    const rs = retours.filter(r => r.page === n && r.citation && !r.ref && (r.genre || 'correction') === 'correction' && r.statut !== 'fait').sort((a, b) => String(a.cree).localeCompare(String(b.cree)));
    const prises = new Map(); let rTitre = null, rMot = null;
    for (const r of rs) {
      const c = norm(r.citation);
      if (m.titre && !rTitre && c === norm(m.titre.texte)) { rTitre = r; continue; }
      if (m.mot && !rMot && m.mot.texte && c === norm(m.mot.texte.slice(0, 1000))) { rMot = r; continue; }
      const l = m.lignes.find(l => !prises.has(l.i) && !m.special.has(l.i) && (l.t === r.citation || norm(l.t) === c)); if (l) prises.set(l.i, r);
    }
    const deRetour = (imprime, r) => ({imprime, courant: lireCorr(r.texte), source: 'retour', r, mien: r.auteur === U.email});
    const tc = C && C.dispo && !perime('titre') ? C.titreChoisi() : null;
    if (m.titre) {
      const imp = m.titre.texte;
      out.set('titre', tc && norm(tc.titre) !== norm(imp) ? {imprime: imp, courant: tc.titre, source: 'choix', mien: true} : rTitre ? deRetour(imp, rTitre) : {imprime: imp, courant: null});
    }
    if (m.mot) {
      const imp = m.mot.texte, cm = C && C.dispo && !perime('mot') ? String(C.choix.mot || '').trim() : '';
      out.set('mot', cm && norm(cm) !== norm(imp) ? {imprime: imp, courant: cm, source: 'choix', mien: true} : rMot ? deRetour(imp, rMot) : {imprime: imp, courant: null});
    }
    for (const [i, r] of prises) out.set('l:' + i, deRetour(m.lignes[i].t, r));
    // le sous-titre suit la proposition de titre choisie, quand elle en change
    if (n === 1 && tc && !tc.libre && tc.sous_titre && meta.sous_titre) {
      const l = m.lignes.find(l => !m.special.has(l.i) && norm(l.t) === norm(meta.sous_titre));
      if (l && !out.has('l:' + l.i) && norm(tc.sous_titre) !== norm(l.t)) out.set('l:' + l.i, {imprime: l.t, courant: tc.sous_titre, source: 'proposition', mien: true});
    }
    return out;
  }
  const etatCible = T => etatsPage(T.n).get(cleT(T)) || {imprime: T.type === 'ligne' ? ((modeles.get(T.n) || {lignes: []}).lignes[T.i] || {t: ''}).t : '', courant: null};
  // Couleurs de la page autour d'un bloc : le fond (pour un champ opaque) et l'encre, lus dans l'image de la page.
  const cacheCouleurs = new Map();
  async function couleurs(div, b) {
    const k = div.dataset.n + ':' + [b.x, b.y, b.w, b.h].map(v => v.toFixed(3)).join(',');
    if (cacheCouleurs.has(k)) return cacheCouleurs.get(k);
    const img = div.querySelector('img'); if (!img) return null;
    try { if (!img.complete || !img.naturalWidth) await img.decode(); } catch (e) { return null; }
    const W = img.naturalWidth, H = img.naturalHeight; if (!W || !H) return null;
    const mx = 0.012, x0 = Math.max(0, Math.floor((b.x - mx) * W)), y0 = Math.max(0, Math.floor((b.y - mx * 0.7) * H)), x1 = Math.min(W, Math.ceil((b.x + b.w + mx) * W)), y1 = Math.min(H, Math.ceil((b.y + b.h + mx * 0.7) * H));
    const k2 = Math.min(1, 220 / Math.max(x1 - x0, y1 - y0)), w = Math.max(4, Math.round((x1 - x0) * k2)), h = Math.max(4, Math.round((y1 - y0) * k2));
    let d; try { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h); d = g.getImageData(0, 0, w, h).data; } catch (e) { return null; }
    const seaux = new Map();
    const voir = (x, y) => { const o = (y * w + x) * 4, cle = (d[o] >> 4) << 8 | (d[o + 1] >> 4) << 4 | d[o + 2] >> 4; const s = seaux.get(cle) || [0, 0, 0, 0]; s[0]++; s[1] += d[o]; s[2] += d[o + 1]; s[3] += d[o + 2]; seaux.set(cle, s); };
    for (let x = 0; x < w; x++) { voir(x, 0); voir(x, h - 1); } for (let y = 0; y < h; y++) { voir(0, y); voir(w - 1, y); }
    const s = [...seaux.values()].sort((a, b) => b[0] - a[0])[0], f = [s[1] / s[0], s[2] / s[0], s[3] / s[0]].map(Math.round);
    let loin = 0, e = null;
    for (let o = 0; o < d.length; o += 4) { const dist = Math.abs(d[o] - f[0]) + Math.abs(d[o + 1] - f[1]) + Math.abs(d[o + 2] - f[2]); if (dist > loin) { loin = dist; e = [d[o], d[o + 1], d[o + 2]]; } }
    const clair = f[0] * 0.3 + f[1] * 0.59 + f[2] * 0.11 > 140;
    const out = {fond: `rgb(${f.join(',')})`, encre: loin > 150 && e ? `rgb(${e.join(',')})` : clair ? '#2E2117' : '#FFF8EC'};
    cacheCouleurs.set(k, out); return out;
  }
  const teindre = (div, noeud, b) => couleurs(div, b).then(c => { if (c && noeud.isConnected) { noeud.style.setProperty('--fond', c.fond); noeud.style.setProperty('--encre', c.encre); } });
  const pc = v => (v * 100).toFixed(3) + '%';
  const boiteDe = ls => { const x = Math.min(...ls.map(l => l.x)), y = Math.min(...ls.map(l => l.y)), x1 = Math.max(...ls.map(l => l.x + l.w)), y1 = Math.max(...ls.map(l => l.y + l.h)); return {x, y, w: x1 - x, h: y1 - y}; };
  const moyenne = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  // interligne (sans unité) déduit du pas entre deux lignes imprimées
  const interligne = (ls, m, defaut) => { const c = ls.filter((l, k) => k && Math.abs(l.sz - ls[k - 1].sz) < 0.002 && l.y > ls[k - 1].y); if (!c.length) return defaut; const pas = Math.min(...c.map(l => l.y - ls[ls.indexOf(l) - 1].y)); return Math.max(1, Math.min(2.2, pas * m.ratio * 100 / c[0].fs)); };
  function zoneMot(m) {
    const ls = m.mot.lignes, col = m.mot.col;
    if (!ls.length) { const y = m.mot.chapeau.y + m.mot.chapeau.h + 0.05; return {x: col.x0, y, w: col.x1 - col.x0, h: 0.3, fs: 0.017 * m.ratio * 100, sx: 0.85, il: 1.4}; }
    const b = boiteDe(ls), corps = ls.filter(l => l.w > 0.5 * (col.x1 - col.x0)), base = corps.length ? corps : ls;
    return {x: col.x0, y: b.y, w: col.x1 - col.x0, h: b.h, fs: moyenne(base.map(l => l.fs)), sx: moyenne(base.map(l => l.sx)), il: interligne(base, m, 1.4), retrait: corps.length ? Math.max(0, Math.max(...corps.map(l => l.x)) - col.x0) : 0};
  }
  function zoneTitre(m) {
    const ls = m.titre.lignes, b = boiteDe(ls), c = b.x + b.w / 2, w = Math.min(0.92, Math.max(b.w + 0.16, 0.6));
    return {x: Math.max(0.04, Math.min(0.96 - w, c - w / 2)), y: b.y, w, h: b.h, fs: Math.max(...ls.map(l => l.fs)), sx: moyenne(ls.map(l => l.sx)), il: interligne(ls, m, 1.1)};
  }
  // 03/12/2026 (Lucile : la mise en gras disparaissait) : **texte** s'affiche en gras, et la passe du livre l'imprime en gras
  const gras = h => h.replace(/\*\*([^*\n][^*]*?)\*\*/g, '<b>$1</b>');
  const texteMot = t => { const ps = String(t).split(/\n\s*\n/).map(x => x.trim()).filter(Boolean); return ps.map((p, k) => `<p class="${ps.length > 1 && k === 0 && p.length < 60 ? 'salut' : ps.length > 1 && k === ps.length - 1 && p.length < 40 ? 'signe' : ''}">${gras(esc(p)).replace(/\n/g, '<br>')}</p>`).join(''); };
  const ICONE_CRAYON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
  // Redessine sur une page ce qui a été modifié (lignes surlignées, nouveau titre, nouveau mot d'ouverture) et les crayons.
  function majPage(n) {
    const div = pageDiv(n), m = modeles.get(n); if (!div || !m) return;
    div.querySelectorAll('.pg-corr, .pg-crayon, .pg-zone').forEach(x => x.remove());
    const E = etatsPage(n), html = [];
    for (const [k, e] of E) {
      const T = cibleDeCle(n, k), peut = modifiable(T) && (e.mien !== false || !e.r);
      if (T.type !== 'ligne') {
        const g = T.type === 'titre' ? zoneTitre(m) : zoneMot(m), lib = T.type === 'titre' ? 'le titre' : 'le mot d’ouverture';
        if (modifiable(T)) {
          html.push(`<div class="pg-zone" data-zone="${k}" style="left:${pc(g.x - 0.012)};top:${pc(g.y - 0.01)};width:${pc(g.w + 0.024)};height:${pc(g.h + 0.02)}"></div>`);
          html.push(`<button type="button" class="pg-crayon" data-cible="${k}" style="left:${pc(Math.min(0.985, g.x + g.w + 0.012))};top:${pc(Math.max(0.05, g.y - 0.014))}" aria-label="Modifier ${lib}" title="Modifier ${lib}">${ICONE_CRAYON}<span>Modifier</span></button>`);
        }
        if (e.courant != null) html.push(`<div class="pg-corr pg-corr-bloc ${T.type}" role="button" tabindex="0" data-cible="${k}" style="left:${pc(g.x - 0.01)};top:${pc(g.y - 0.008)};width:${pc(g.w + 0.02)};min-height:${pc(g.h + 0.016)};font-size:${g.fs.toFixed(3)}cqw;--sx:${g.sx.toFixed(3)};--il:${g.il.toFixed(2)};--retrait:${((g.retrait || 0) * 100 / g.sx).toFixed(2)}cqw" aria-label="${T.type === 'titre' ? 'Titre' : 'Mot d’ouverture'} modifié${peut ? ' : cliquer pour le modifier encore' : ''}"><div class="pg-corr-t">${T.type === 'titre' ? esc(e.courant) : texteMot(e.courant)}</div></div>`);
        continue;
      }
      const l = m.lignes[T.i]; if (!l) continue;
      const nv = e.courant, pad = 0.006;
      ctx.font = `${l.fs * 10}px ${FONTE}`;
      const nat = nv != null ? (ctx.measureText(nv).width || 1) / 1000 * l.sx : l.w;
      const dispo = l.al === 'g' ? Math.max(l.w, (m.col.x1 > l.x + l.w ? m.col.x1 : 0.96) - l.x) : l.al === 'd' ? Math.max(l.w, l.x + l.w - Math.min(m.col.x0, 0.06)) : 0.92;
      const wv = Math.min(nat, dispo), sx = nat > dispo ? l.sx * dispo / nat : l.sx, w = Math.max(l.w, wv) + 2 * pad;
      const x = l.al === 'g' ? l.x - pad : l.al === 'd' ? l.x + l.w + pad - w : Math.max(0.01, Math.min(0.99 - w, l.x + l.w / 2 - w / 2));
      html.push(`<div class="pg-corr al-${l.al}${nv == null ? ' libre' : ''}${e.mien === false ? ' autre' : ''}" role="button" tabindex="0" data-cible="${k}" style="left:${pc(x)};top:${pc(l.y - l.h * 0.12)};width:${pc(w)};height:${pc(l.h * 1.24)};font-size:${l.fs}cqw;--sx:${sx.toFixed(3)}" aria-label="Ligne corrigée${nv != null ? ' : ' + esc(nv) : ''}${peut ? '. Cliquer pour la modifier encore' : ''}">${nv != null ? `<span class="pg-corr-t">${esc(nv)}</span>` : ''}</div>`);
    }
    if (!html.length) return;
    div.insertAdjacentHTML('beforeend', html.join(''));
    div.querySelectorAll('.pg-corr').forEach(c => { const T = cibleDeCle(n, c.dataset.cible), l = T.type === 'ligne' ? m.lignes[T.i] : null; teindre(div, c, l ? l : T.type === 'titre' ? boiteDe(m.titre.lignes) : zoneMot(m)); });
  }
  const majPages = () => [...modeles.keys()].forEach(majPage);
  function montrerCommentaire(r) {
    aller(r.page); ouvrirMobile();
    setTimeout(() => { if (!pagesDe(courante).includes(r.page) && !tous.checked) { tous.checked = true; afficher(); } const c = liste.querySelector(`[data-r="${CSS.escape(r.id)}"]`); if (c) { c.scrollIntoView({block: 'nearest'}); c.classList.add('vise'); setTimeout(() => c.classList.remove('vise'), 2200); } }, 500);
  }
  // bulle « avant / après » d'une ligne corrigée
  function montrerBulle(c) {
    const pg = c.closest('.pg[data-n]'); if (!pg || editeur) return;
    const n = +pg.dataset.n, T = cibleDeCle(n, c.dataset.cible), e = etatsPage(n).get(c.dataset.cible); if (!e) return;
    const avant = e.imprime.length > 180 ? e.imprime.slice(0, 180) + '…' : e.imprime, peut = modifiable(T) && e.mien !== false;
    bulle.innerHTML = `<b>${e.source === 'retour' ? (e.mien ? 'Votre correction, enregistrée' : `Correction de ${esc(e.r.auteur)}`) : e.source === 'proposition' ? 'Sous-titre du titre choisi' : T.type === 'titre' ? 'Votre titre, enregistré' : 'Votre texte, enregistré'}</b>
      ${e.courant == null && e.r ? `<span>${esc(e.r.texte.length > 200 ? e.r.texte.slice(0, 200) + '…' : e.r.texte)}</span>` : ''}<span><i>Dans le livre :</i> « ${esc(avant)} »</span>${peut ? `<span class="rl-bulle-plus">${tactile() ? 'Touchez' : 'Cliquez'} pour modifier encore ou annuler votre modification.</span>` : e.r ? '<span class="rl-bulle-plus">Cliquez pour voir le commentaire.</span>' : ''}`;
    bulle.hidden = false;
    const r = c.getBoundingClientRect(), w = bulle.offsetWidth, h = bulle.offsetHeight;
    bulle.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`; bulle.style.top = `${r.bottom + h + 12 > innerHeight ? Math.max(64, r.top - h - 8) : r.bottom + 8}px`;
  }
  pagesEl.addEventListener('pointerover', e => { const c = e.target.closest('.pg-corr'); if (c && e.pointerType !== 'touch') montrerBulle(c); const sp = e.target.closest('.pg-texte span'); const T = sp && cibleDe(sp); if (T && T.type !== 'ligne') sp.closest('.pg').querySelector(`.pg-zone[data-zone="${T.type}"]`)?.classList.add('survol'); });
  pagesEl.addEventListener('pointerout', e => { if (e.target.closest('.pg-corr')) bulle.hidden = true; if (e.target.closest('.pg-texte span')) pagesEl.querySelectorAll('.pg-zone.survol').forEach(zc => zc.classList.remove('survol')); });
  pagesEl.addEventListener('focusin', e => { const c = e.target.closest('.pg-corr'); if (c) montrerBulle(c); });
  pagesEl.addEventListener('focusout', e => { if (e.target.closest('.pg-corr')) bulle.hidden = true; });

  // ---------- le champ posé par-dessus la page
  let editeur = null, ignoreClic = 0;
  function petiteNote(div, g, texte, cls = '', action = null) {
    const t = document.createElement('div'); t.className = 'pg-toast ' + cls; t.setAttribute('role', 'status'); t.textContent = texte;
    if (action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'pg-toast-bt'; b.textContent = action.lib; b.onclick = ev => { ev.stopPropagation(); t.remove(); action.fn(); }; t.append(' ', b); }
    t.style.left = pc(Math.max(0.02, Math.min(0.7, g.x))); t.style.top = pc(Math.max(0.005, g.y - 0.055));
    div.append(t); annoncer(texte); setTimeout(() => t.remove(), action ? 9000 : 3600);
  }
  // 03/12/2026 (Lucile : « il faut un moyen d'annuler une modification, que Ctrl+Z marche et qu'il y ait un bouton ») : chaque
  // modification enregistrée entre dans un historique ; « Annuler » (dans la note qui suit l'enregistrement), Ctrl+Z hors d'un champ,
  // ou « Annuler ma modification » dans l'éditeur la défont, l'une après l'autre.
  const historique = [];
  const zoneDe = (T, m) => T.type === 'ligne' ? m.lignes[T.i] : T.type === 'titre' ? zoneTitre(m) : zoneMot(m);
  async function annulerDerniere() {
    const h = historique.pop(); if (!h) { annoncer('Rien à annuler.'); return false; }
    const {T, avant} = h, e = etatCible(T);
    try { await enregistrerCible(T, avant == null ? e.imprime : avant, e); } catch (x) { console.error(x); historique.push(h); annoncer('L’annulation n’a pas pu être enregistrée.'); return false; }
    majRetours([T.n]); if (T.type === 'mot') majBlocMot();
    const div = pageDiv(T.n), m = modeles.get(T.n);
    if (div && m) { div.scrollIntoView({block: 'nearest'}); petiteNote(div, zoneDe(T, m), avant == null ? 'Modification annulée : le texte du livre est revenu.' : 'Modification annulée.', 'neutre'); } else annoncer('Modification annulée.');
    return true;
  }
  document.addEventListener('keydown', function annulerTouche(ev) {
    if (!el.isConnected) { document.removeEventListener('keydown', annulerTouche); return; }
    if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || String(ev.key).toLowerCase() !== 'z') return;
    if (ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable]')) return;   // dans un champ : l'annulation du navigateur
    if (!historique.length || editeur) return;
    ev.preventDefault(); annulerDerniere();
  });
  function ouvrirEditeur(T) {
    if (!T || !modifiable(T)) return;
    if (editeur) { if (editeur.T.n === T.n && cleT(editeur.T) === cleT(T)) { editeur.ta.focus(); return; } validerEditeur(); }
    const div = pageDiv(T.n), m = modeles.get(T.n); if (!div || !m) return;
    const e = etatCible(T); if (e.r && e.mien === false) { montrerCommentaire(e.r); return; }
    masquerActions(); bulle.hidden = true;
    // le champ garde la taille du texte imprimé, sans descendre sous une taille lisible (16 px au doigt : pas de zoom forcé sur iPhone)
    const multi = T.type === 'mot', minPx = tactile() || innerWidth <= 900 ? 16 : multi ? 15 : 14, largeur = div.clientWidth || 400;
    let g, al, boite;
    if (T.type === 'ligne') {
      const l = m.lignes[T.i], serre = l.fs / 100 * largeur < minPx - 0.5, c0 = Math.min(m.col.x0, l.x), c1 = Math.max(m.col.x1, l.x + l.w); al = l.al; boite = l;
      if (serre) g = al === 'c' ? {x: 0.04, w: 0.92} : {x: c0, w: c1 - c0};
      else if (al === 'g') g = {x: l.x, w: Math.max(l.w, (m.col.x1 > l.x + l.w ? m.col.x1 : 0.95) - l.x)};
      else if (al === 'd') { const x = Math.min(l.x, Math.max(m.col.x0, l.x + l.w - 0.6)); g = {x, w: l.x + l.w - x}; }
      else { const w = Math.min(0.92, Math.max(l.w + 0.1, 0.5)); g = {x: Math.max(0.03, Math.min(0.97 - w, l.x + l.w / 2 - w / 2)), w}; }
      g = {...g, y: l.y, h: l.h, fs: l.fs, sx: l.sx, il: 1.2};
    } else if (T.type === 'titre') { g = zoneTitre(m); al = 'c'; boite = boiteDe(m.titre.lignes); }
    else { g = zoneMot(m); al = 'g'; boite = g; }
    const lib = T.type === 'titre' ? 'Le titre du livre' : multi ? 'Le mot d’ouverture' : `Texte de la page ${T.n}`;
    const ed = document.createElement('div'); ed.className = `pg-edit al-${al}${multi ? ' multi' : ''} ${T.type}`;
    ed.style.cssText = `left:${pc(g.x)};top:${pc(g.y)};width:${pc(g.w)};--fs:max(${g.fs.toFixed(3)}cqw, ${minPx}px);--sx:${Math.max(0.6, Math.min(1.15, g.sx)).toFixed(3)};--il:${(g.il || 1.2).toFixed(2)}`;
    // les boutons : sous le champ d'une ligne ; au-dessus du mot d'ouverture, et ils suivent le défilement (texte long)
    const outils = `<div class="pg-edit-outils"><button type="button" class="btn btn-1" data-ok>Enregistrer</button><button type="button" class="btn" data-non title="Fermer sans enregistrer (Échap)">Fermer</button>${e.courant != null && e.mien !== false ? '<button type="button" class="btn" data-orig title="Remettre le texte du livre et enregistrer">Annuler ma modification</button>' : ''}${multi ? '<button type="button" class="btn pg-gras" data-gras title="Mettre en gras le texte sélectionné (il s’écrit **ainsi**)"><b>G</b> Gras</button>' : ''}<span class="pg-edit-aide" id="pg-edit-aide">${multi ? 'Écrivez librement, puis « Enregistrer ».' : 'Entrée pour enregistrer, Échap pour annuler.'}</span><p class="msg-erreur" role="alert"></p></div>`;
    ed.innerHTML = `<label class="cache-visuel" for="pg-edit-champ">${lib}</label>${multi ? `<div class="pg-edit-haut">${outils}</div>` : ''}
      <textarea id="pg-edit-champ" rows="1" maxlength="${multi ? 3900 : T.type === 'titre' ? 190 : 600}" spellcheck="true" lang="fr" autocapitalize="sentences" enterkeyhint="${multi ? 'enter' : 'done'}" aria-describedby="pg-edit-aide"></textarea>${multi ? '' : outils}`;
    const ta = ed.querySelector('textarea'), depart = e.courant != null ? e.courant : e.imprime;
    ta.value = depart;
    div.classList.add('edition'); div.append(ed); teindre(div, ed, boite);
    const hMin = multi || T.type === 'titre' ? (g.h + 0.012) * (div.clientHeight || 560) : 0;   // le champ couvre tout l'ancien texte
    const ajuster = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight + 2, hMin) + 'px'; };
    ajuster();
    const dehors = ev => { if (!ed.contains(ev.target) && !ev.target.closest('.rl-modale')) validerEditeur(); };
    editeur = {T, ed, ta, div, g, depart, e, fermer() { document.removeEventListener('pointerdown', dehors, true); ed.remove(); div.classList.remove('edition'); editeur = null; }};
    setTimeout(() => document.addEventListener('pointerdown', dehors, true), 0);
    ta.addEventListener('input', ajuster);
    ta.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); annulerEditeur(); }
      else if (ev.key === 'Enter' && (!multi ? !ev.shiftKey : (ev.ctrlKey || ev.metaKey))) { ev.preventDefault(); validerEditeur(); }
    });
    ed.querySelector('[data-ok]').onclick = () => validerEditeur();
    ed.querySelector('[data-non]').onclick = () => annulerEditeur();
    const bo = ed.querySelector('[data-orig]');
    if (bo) bo.onclick = async () => { const E = editeur; if (!E) return; bo.disabled = true;
      try { const avant = E.e.courant; await enregistrerCible(T, E.e.imprime, E.e); historique.push({T, avant}); E.fermer(); majRetours([T.n]); if (T.type === 'mot') majBlocMot();
        petiteNote(div, g, 'Modification annulée : le texte du livre est revenu.', 'neutre', {lib: 'Rétablir', fn: annulerDerniere}); }
      catch (x) { console.error(x); bo.disabled = false; } };
    const bg = ed.querySelector('[data-gras]');
    if (bg) { bg.onpointerdown = ev => ev.preventDefault(); bg.onclick = () => { const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, sel = v.slice(a, b);
      const insere = txt => { ta.focus(); ta.setSelectionRange(a, b); if (!document.execCommand || !document.execCommand('insertText', false, txt)) ta.setRangeText(txt, a, b, 'end'); };   // execCommand : Ctrl+Z défait le gras
      if (/^\*\*[\s\S]*\*\*$/.test(sel)) { insere(sel.slice(2, -2)); ta.setSelectionRange(a, b - 4); }
      else { const t = sel || 'texte en gras'; insere('**' + t + '**'); ta.setSelectionRange(a + 2, a + 2 + t.length); }
      ta.dispatchEvent(new Event('input')); }; }
    ta.focus({preventScroll: true}); if (multi) ta.setSelectionRange(0, 0); else ta.setSelectionRange(ta.value.length, ta.value.length);
    // le champ et ses boutons restent visibles (clavier du téléphone, bas de l'écran)
    requestAnimationFrame(() => { const r = ed.getBoundingClientRect(), o = ed.querySelector('.pg-edit-outils').getBoundingClientRect(), z0 = pagesEl.getBoundingClientRect(); if (o.bottom > z0.bottom - 8 && !multi) pagesEl.scrollTop += o.bottom - z0.bottom + 16; else if (r.top < z0.top + 8) pagesEl.scrollTop -= z0.top + 16 - r.top; });
  }
  function annulerEditeur() { if (!editeur) return; const {T, div} = editeur; editeur.fermer(); div.querySelector(`[data-cible="${cleT(T)}"]`)?.focus({preventScroll: true}); }
  async function validerEditeur() {
    const E = editeur; if (!E || E.enCours) return;
    const {T, ta, ed, div, g} = E, multi = T.type === 'mot';
    const v = multi ? ta.value.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : norm(ta.value);
    if (!v) { E.fermer(); petiteNote(div, g, 'Texte vide : rien n’a été changé.', 'neutre'); return; }
    if (v === (multi ? String(E.depart).trim() : norm(E.depart))) { E.fermer(); return; }
    E.enCours = true; ed.classList.add('attente'); ed.querySelectorAll('button').forEach(b => b.disabled = true); ta.readOnly = true;
    try {
      const avant = E.e.courant != null ? E.e.courant : null;
      await enregistrerCible(T, v, E.e); historique.push({T, avant});
      E.fermer(); majRetours([T.n]); petiteNote(div, g, 'Enregistré.', '', {lib: 'Annuler (Ctrl+Z)', fn: annulerDerniere});
      if (T.type === 'mot') majBlocMot();
    } catch (err) {
      console.error(err); E.enCours = false; ed.classList.remove('attente'); ed.querySelectorAll('button').forEach(b => b.disabled = false); ta.readOnly = false;
      ed.querySelector('.msg-erreur').textContent = 'Ce n’est pas enregistré. Réessayez dans un instant ; si cela recommence, écrivez-nous.'; ta.focus();
    }
  }
  async function enregistrerCible(T, v, e) {
    if (viaChoix(T)) {
      const pareil = norm(v) === norm(e.imprime);
      if (T.type === 'titre') { const p = pareil ? C.P.titres.find(t => norm(t.titre) === norm(v)) : null; await C.definir('titre', pareil ? (p ? p.id : '') : 'libre:' + v.slice(0, 190)); }
      else { frais.add('mot'); await C.definir('mot', pareil ? '' : v.slice(0, 3900)); }
      return;
    }
    const ancien = e.imprime, texte = TEXTE_CORR(v), r = e.r && e.mien ? e.r : null;
    if (norm(v) === norm(ancien)) { if (r) { await S.supprimerRetour(meta.id, r.id); retours = retours.filter(x => x.id !== r.id); } return; }
    if (r && MODIF_COMMENTAIRES && S.modifierRetour) { await S.modifierRetour(meta.id, r.id, texte); r.texte = texte; return; }
    if (r) { await S.supprimerRetour(meta.id, r.id); retours = retours.filter(x => x.id !== r.id); }
    const x = {page: T.n, ref: '', citation: String(ancien).slice(0, 1000), texte, genre: 'correction'};
    const id = await S.ajouterRetour(meta.id, x); retours.push({...x, id, auteur: U.email, cree: new Date().toISOString(), statut: 'ouvert'});
  }
  // clics dans les pages : image à commenter, ligne déjà corrigée, crayon, ligne de texte
  pagesEl.addEventListener('click', e => {
    if (e.target.closest('.pg-edit')) return;
    const b = e.target.closest('.pg-img[data-img]');
    if (b) { if (verrou()) return; const pg = b.closest('.pg'); poserRef({page: +pg.dataset.n, ref: b.dataset.img}); ouvrirMobile(); txt.focus(); return; }
    if (Date.now() - ignoreClic < 700) return;
    const cr = e.target.closest('.pg-crayon, .pg-corr');
    if (cr) { const pg = cr.closest('.pg[data-n]'), n = +pg.dataset.n, T = cibleDeCle(n, cr.dataset.cible), et = etatsPage(n).get(cr.dataset.cible);
      if (et && et.r && (et.mien === false || !modifiable(T))) montrerCommentaire(et.r); else ouvrirEditeur(T); return; }
    const sp = e.target.closest('.pg-texte span'); if (!sp) return;
    const s = getSelection(); if (s && !s.isCollapsed && s.toString().trim().length > 1) return;   // une sélection : la barre s'en occupe
    const T = cibleDe(sp); if (!T) return;
    // 29/11 soir (Laurent : « quand je sélectionne du texte, ça m'oblige à le changer… je voudrais pouvoir le commenter ») : plus d'éditeur ouvert d'office, la barre propose toujours les deux
    const m = modeles.get(T.n), l = m && m.lignes[T.i];
    montrerActions(e.clientX - 60, e.clientY, 'clic', T, l ? l.t : sp.textContent, T.n);
    if (!actions.hidden) { visee = sp; sp.classList.add('visee'); }   // on voit quelle ligne est visée (utile au doigt, les lignes sont fines)
  });
  pagesEl.addEventListener('dblclick', e => {
    const sp = e.target.closest('.pg-texte span'); if (!sp || e.target.closest('.pg-edit')) return;
    // 29/11 soir : le double clic sélectionne le mot (la barre propose « Modifier » et « Commenter ») au lieu d'ouvrir l'éditeur
  });
  pagesEl.addEventListener('keydown', e => { const c = e.target.closest && e.target.closest('.pg-corr'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); c.click(); } });
  // appui long (téléphone, tablette) : ouvre le champ ; le clavier vient quand le doigt se lève
  let appui = null;
  function finAppui() { if (appui) { clearTimeout(appui.k); appui = null; } }
  pagesEl.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return; const sp = e.target.closest('.pg-texte span'); if (!sp) return;
    const T = cibleDe(sp); if (!T || !modifiable(T)) return;
    // 29/11 soir : l'appui long laisse le téléphone sélectionner le texte ; la barre « Modifier / Commenter » vient avec la sélection
    finAppui();
  });
  pagesEl.addEventListener('pointermove', e => { if (appui && Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > 10) finAppui(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => pagesEl.addEventListener(t, finAppui));
  pagesEl.addEventListener('touchend', () => { if (editeur && Date.now() - ignoreClic < 1500) editeur.ta.focus({preventScroll: true}); });
  const surAilleurs = e => { if (!el.isConnected) { document.removeEventListener('pointerdown', surAilleurs, true); return; } if (!actions.hidden && actionsMode === 'clic' && !actions.contains(e.target)) masquerActions(); };
  document.addEventListener('pointerdown', surAilleurs, true);

  // ---------- 28/11/2026 (Laurent : « toujours accès au menu à gauche pour naviguer, qu'on peut sortir ou rentrer ») :
  // le sommaire du livre (lu sur sa page « Sommaire ») reste à gauche ; le chapitre en cours est surligné.
  const nav = el.querySelector('.rl-nav'), navBt = nav.querySelector('.rl-nav-bt'), navListe = nav.querySelector('.rl-nav-liste');
  const etroit = () => innerWidth <= 900;
  let navOuvert = innerWidth >= 1500; try { const v = localStorage.getItem('vr-nav-livre'); if (v && !etroit()) navOuvert = v === '1'; } catch (e) {}
  function majNavOuvert() { nav.classList.toggle('ferme', !navOuvert); navBt.setAttribute('aria-expanded', String(navOuvert)); el.querySelector('.rl-corps').classList.toggle('nav-ferme', !navOuvert); }
  navBt.onclick = () => { navOuvert = !navOuvert; majNavOuvert(); if (!etroit()) try { localStorage.setItem('vr-nav-livre', navOuvert ? '1' : '0'); } catch (e) {} };
  nav.addEventListener('click', e => { const b = e.target.closest('[data-nav], [data-nav-anc]'); if (!b) return; if (b.dataset.navAnc) allerRepere(b.dataset.navAnc, 0, true); else aller(+b.dataset.nav); if (etroit()) { navOuvert = false; majNavOuvert(); } });
  majNavOuvert();

  // 28/11/2026 (Lucile : « trop d'espace au-dessus du livre », et un cadre des commentaires de largeur réglable) :
  // l'en-tête se réduit d'un clic (mémorisé), et la séparation entre les pages et les commentaires se fait glisser.
  // 29/11/2026 (Laurent : « réduire les deux encarts du haut en un seul ») : une seule barre porte le titre, la consigne,
  // le zoom et le bouton d'étape ; réduite, elle ne garde que le titre, le zoom et le bouton.
  const corps = el.querySelector('.rl-corps'), btR = el.querySelector('.rl-reduire');
  let compact = true; try {   // 04/12/2026 (épuration) : en-tête réduit par défaut partout ; le lecteur le déplie s'il veut
  const v = localStorage.getItem('vr-rl-compact'); if (v) compact = v === '1'; } catch (e) {}
  function majCompact() { rel.classList.toggle('compacte', compact); btR.textContent = compact ? 'Déplier l’en-tête' : 'Réduire l’en-tête'; btR.setAttribute('aria-expanded', String(!compact)); }
  btR.onclick = () => { compact = !compact; majCompact(); try { localStorage.setItem('vr-rl-compact', compact ? '1' : '0'); } catch (e) {} };
  majCompact();
  const modeEl = el.querySelector('.rl-mode'), btPlus = el.querySelector('.rl-plus');
  function majMode(ouvert) { modeEl.hidden = !ouvert; btPlus.setAttribute('aria-expanded', String(ouvert)); }
  btPlus.onclick = () => majMode(modeEl.hidden);
  modeEl.addEventListener('click', e => { if (e.target.closest('[data-fermer]')) { majMode(false); btPlus.focus(); } });
  modeEl.addEventListener('keydown', e => { if (e.key === 'Escape') { majMode(false); btPlus.focus(); } });
  const poignee = el.querySelector('.rl-poignee');
  const largeur = w => { const r = corps.getBoundingClientRect(); w = Math.round(Math.max(260, Math.min(w, r.width * 0.6, 900))); corps.style.setProperty('--notes-w', w + 'px'); return w; };
  try { const w = +localStorage.getItem('vr-rl-notes-w'); if (w) largeur(w); } catch (e) {}
  const garder = w => { try { localStorage.setItem('vr-rl-notes-w', String(w)); } catch (e) {} };
  poignee.addEventListener('pointerdown', e => {
    e.preventDefault(); poignee.setPointerCapture(e.pointerId); rel.classList.add('glisse');
    const bouge = ev => largeur(corps.getBoundingClientRect().right - ev.clientX);
    const fin = ev => { poignee.removeEventListener('pointermove', bouge); poignee.removeEventListener('pointerup', fin); rel.classList.remove('glisse'); garder(largeur(corps.getBoundingClientRect().right - ev.clientX)); };
    poignee.addEventListener('pointermove', bouge); poignee.addEventListener('pointerup', fin);
  });
  poignee.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault();
    const w = notes.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 30 : -30); garder(largeur(w));
  });
  let entreesNav = [], navChoix = false;
  function majNavIci() {
    const ps = pagesDe(courante), haut = Math.max(...ps), hors = ['amont', 'aval', 'fin'].includes(ancIci) ? ancIci : '';
    let ici = null; entreesNav.forEach(x => { if (x.n <= haut) ici = x.n; });
    navListe.querySelectorAll('[data-nav], [data-nav-anc]').forEach(b => { const on = hors ? b.dataset.navAnc === hors : +b.dataset.nav === ici; b.classList.toggle('ici', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  }
  function dessinerNav() {
    const finLib = etape === 'bat' || etape === 'premier_jet' ? (validation || finiPJ ? 'Validation' : 'Vous avez fini ?') : '';
    navListe.innerHTML = (navChoix ? `<li><button type="button" class="hors" data-nav-anc="amont"><span class="t">Avant le livre : titre, style</span></button></li>` : '')
      + entreesNav.map((x, i) => { const fin = (entreesNav[i + 1] || {n: N + 1}).n, k = chgOn ? chg.pages.filter(p => p >= x.n && p < fin).length : 0;
        return `<li><button type="button" data-nav="${x.n}">${x.num ? `<span class="num">${esc(x.num)}</span>` : ''}<span class="t">${joli(x.titre)}${k ? ` <span class="rl-chg-n">${k} page${k > 1 ? 's' : ''} modifiée${k > 1 ? 's' : ''}</span>` : ''}</span><span class="n">${x.n}</span></button></li>`; }).join('')
      + (navChoix ? `<li><button type="button" class="hors" data-nav-anc="aval"><span class="t">Après le livre : images, documents</span></button></li>` : '')
      + (finLib ? `<li><button type="button" class="hors" data-nav-anc="fin"><span class="t">${finLib}</span></button></li>` : '');
    majNavIci();
  }
  // 30/12/2026 (audit sur téléphone) : le bouton « retour » referme le sommaire, les commentaires ou le mode d'emploi, sans quitter le livre
  suivreCouche(nav, () => !nav.classList.contains('ferme'), () => { navOuvert = false; majNavOuvert(); }, etroit);
  suivreCouche(notes, () => notes.classList.contains('ouvert'), () => notes.classList.remove('ouvert'), etroit);
  suivreCouche(modeEl, () => !modeEl.hidden, () => majMode(false), etroit);
  const sommaireLu = (async () => {
    let somm = 0, entrees = [];
    for (let n = 2; n <= Math.min(N, 14) && !entrees.length; n++) {
      const p = await lirePage(n).catch(() => null); if (!p) continue;
      if ((p.l || []).some(l => /^\s*sommaire\s*$/i.test(l[5]))) {
        somm = n; entrees = entreesSommaire(p);
        const suite = n < N ? await lirePage(n + 1).catch(() => null) : null;   // un sommaire sur deux pages
        if (suite && !(suite.l || []).some(l => /^\s*sommaire\s*$/i.test(l[5]))) { const e2 = entreesSommaire(suite); if (e2.length >= 3) entrees = entrees.concat(e2); }
      }
    }
    if (!entrees.length) for (let n = 10; n < N; n += 10) entrees.push({n, num: '', titre: 'Page ' + n});   // livre sans sommaire lisible
    entreesNav = [{n: 1, num: '', titre: 'Couverture'}, ...(somm ? [{n: somm, num: '', titre: 'Sommaire'}] : []), ...entrees.filter(x => x.n > (somm || 1)), ...(N > 1 ? [{n: N, num: '', titre: 'Dernière page'}] : [])];
    entreesNav = entreesNav.filter((x, i, a) => a.findIndex(y => y.n === x.n && y.titre === x.titre) === i);
    dessinerNav();
  })();
  // la page du mot d'ouverture : la première, parmi les dix premières, qui porte « Avant-propos »
  const motCherche = (async () => { for (let n = 2; n <= Math.min(N, 10); n++) { const p = await lirePage(n).catch(() => null); if (p && (p.l || []).some(l => l[1] >= 0.065 && l[1] <= 0.93 && OUVERTURES.has(cleMot(l[5])))) return n; } return 0; })();

  // ---------- mobile : le panneau des commentaires s'ouvre par-dessus
  const mob = el.querySelector('.rl-mobile');
  function ouvrirMobile() { if (innerWidth < 900) notes.classList.add('ouvert'); }
  mob.onclick = () => notes.classList.toggle('ouvert');
  notes.addEventListener('click', e => { if (e.target === notes || e.target.closest('.rl-notes-x')) { notes.classList.remove('ouvert'); mob.focus({preventScroll: true}); } });

  // ---------- 29/11/2026 : les choix du livre, avant, dans et après les pages (un seul écran pour feuilleter et orienter)
  const CLE_PLIS = 'vr-plis-' + meta.id;
  let plis = {}; try { plis = JSON.parse(localStorage.getItem(CLE_PLIS) || '{}') || {}; } catch (e) {}
  const blocMot = n => `<section class="ch-bloc ch-situ ch-mot" data-bloc="mot" data-anc="mot"><div class="ch-fixe"><div class="ch-fixe-t"><h3 class="ch-t">Le mot d’ouverture</h3><span class="ch-ok" role="status"></span></div>
      <p class="ch-ici">Il est à la page ${n}, juste au-dessus.</p>
      <p>Ces quelques lignes ouvrent le livre. Pour les changer, prenez le bouton ci-dessous ou le petit crayon dans la page : le texte devient un champ où vous écrivez directement. Nous refaisons ensuite la mise en page.</p>
      <div class="rangee"><button type="button" class="btn btn-2" data-mot-modifier>${ICONE_CRAYON} Modifier le mot d’ouverture</button><button type="button" class="btn-lien" data-mot-origine hidden>Revenir au texte du livre</button></div></div></section>`;
  function majBlocMot() {
    const b = pagesEl.querySelector('.ch-mot'); if (!b || !pageMot) return;
    const e = etatsPage(pageMot).get('mot'), change = !!(e && e.courant != null && e.mien !== false);
    b.querySelector('[data-mot-origine]').hidden = !change; b.hidden = !modifiable({type: 'mot', n: pageMot});
  }
  const choixPrets = Promise.all([veutChoix ? chargerChoix(meta, S, U, {livre: true}).catch(e => { console.error(e); return null; }) : null, motCherche, admin && veutChoix ? blocRecus(meta, S, U).catch(() => '') : '']).then(([c, nMot, recus]) => {
    if (!el.isConnected) return;
    C = c; pageMot = nMot;
    // 06/12/2026 : l'écoute des changements se déclenchait aussi à l'affichage des blocs, et l'ancien mot de Grany revenait. On ne
    // marque « récent » qu'un enregistrement réel : la date du choix est alors celle de maintenant.
    if (C && C.sauver) { const s0 = C.sauver; C.sauver = async (...a) => { const r = await s0(...a); if (C.choix) C.choix.maj = new Date(); return r; }; }
    const ok = !!C && C.dispo, bat = etape === 'bat';
    const ouvert = nom => nom in plis ? !!plis[nom] : false;
    garderPosition(() => {
      const amont = pagesEl.querySelector('.rl-amont'), aval = pagesEl.querySelector('.rl-aval');
      if (ok) {
        const premier = bat ? '' : ['titre', 'theme'].find(n => !C.repondu(n)) || '';
        amont.innerHTML = `<h2 class="rl-lib">Avant de feuilleter : deux choix</h2>${recus || ''}${['titre', 'theme'].map(n => C.bloc(n, {ouvert: n in plis ? !!plis[n] : n === premier})).join('')}${!pageMot ? C.bloc('mot', {ouvert: ouvert('mot')}) : ''}`;
        pagesEl.querySelector('.planche[data-pl="0"]').insertAdjacentHTML('afterend', `<div class="rl-situ" data-anc="couv">${C.bloc('couverture', {situ: 'La page 1, juste au-dessus, est la couverture.', ouvert: ouvert('couverture')})}</div>`);
        pagesEl.querySelector(`.planche[data-pl="${PL.length - 1}"]`).insertAdjacentHTML('afterend', `<div class="rl-situ" data-anc="quat">${C.bloc('quatrieme', {situ: `La page ${N}, juste au-dessus, est la quatrième de couverture : le dos du livre.`, ouvert: ouvert('quatrieme')})}</div>`);
        aval.innerHTML = `<h2 class="rl-lib">Après le livre : pour l’enrichir</h2>${['images', 'documents', 'creuser', 'annexe'].map(n => C.bloc(n, {ouvert: ouvert(n)})).join('')}`;
        navChoix = true;
      } else if (admin && recus) amont.innerHTML = recus;
      if (pageMot) { const pl = pageDiv(pageMot)?.closest('.planche'); if (pl) pl.insertAdjacentHTML('afterend', `<div class="rl-situ" data-anc="motb">${blocMot(pageMot)}</div>`); }
    });
    if (C) {
      C.attacher(pagesEl);
      C.ecouter(champ => { if (champ === 'titre') majPage(1); if (champ === 'mot' && pageMot) { majPage(pageMot); majBlocMot(); } });
    }
    pagesEl.addEventListener('toggle', e => { const b = e.target.closest && e.target.closest('[data-bloc]'); if (!b || e.target.tagName !== 'DETAILS') return; plis[b.dataset.bloc] = e.target.open; try { localStorage.setItem(CLE_PLIS, JSON.stringify(plis)); } catch (x) {} }, true);
    pagesEl.addEventListener('click', e => {
      if (e.target.closest('[data-mot-modifier]')) { const d = pageDiv(pageMot); if (d) { d.scrollIntoView({block: 'center', behavior: 'auto'}); setTimeout(() => ouvrirEditeur({type: 'mot', n: pageMot}), 60); } }
      const o = e.target.closest('[data-mot-origine]');
      if (o) { const et = etatsPage(pageMot).get('mot'); o.disabled = true;
        (et && et.source === 'choix' ? C.definir('mot', '') : et && et.r ? S.supprimerRetour(meta.id, et.r.id).then(() => { retours = retours.filter(x => x.id !== et.r.id); }) : Promise.resolve())
          .then(() => { majRetours([pageMot]); majBlocMot(); }).catch(x => console.error(x)).finally(() => { o.disabled = false; }); }
    });
    majPages(); majBlocMot(); sommaireLu.then(dessinerNav); majEtape();
    if (opt.anc && !/^pl-/.test(opt.anc)) allerRepere(opt.anc, opt.off);
  });

  // ---------- étape du livre (02/11/2026, D1) : premier jet, bon à tirer, validation pour l'impression.
  // 29/11/2026 : le bouton d'étape est dans la barre du haut ET dans le bloc « Vous avez fini ? » à la fin du livre ; la
  // confirmation s'ouvre au milieu de l'écran. La validation ne touche pas aux choix (titre, couverture), qui restent ouverts.
  const zone = el.querySelector('.rl-etape-zone'), finEl = el.querySelector('.rl-fin'), modale = el.querySelector('.rl-modale');
  function demander({titre, texte, oui, non, principal = 'oui', action, erreur}, declencheur) {
    modale.innerHTML = `<div class="rl-confirmer" role="alertdialog" aria-modal="true" aria-labelledby="rl-conf-t" aria-describedby="rl-conf-d"><p id="rl-conf-t"><b>${titre}</b></p><p id="rl-conf-d">${texte}</p>
      <div class="rangee">${principal === 'oui' ? `<button class="btn btn-1" data-oui>${oui}</button><button class="btn" data-non>${non}</button>` : `<button class="btn btn-1" data-non>${non}</button><button class="btn" data-oui>${oui}</button>`}</div><p class="msg-erreur" role="alert"></p></div>`;
    modale.hidden = false;
    const bo = modale.querySelector('[data-oui]'), bn = modale.querySelector('[data-non]');
    const fermer = () => { modale.hidden = true; modale.innerHTML = ''; if (declencheur && declencheur.isConnected) declencheur.focus(); };
    bn.onclick = fermer; bn.focus();
    modale.onclick = e => { if (e.target === modale) fermer(); };
    modale.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); fermer(); } if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === bo ? bn : bo).focus(); } };
    bo.onclick = async () => { bo.disabled = true; try { await action(); fermer(); } catch (err) { console.error(err); bo.disabled = false; modale.querySelector('.msg-erreur').textContent = erreur; } };
  }
  const mesOuverts = () => retours.filter(r => r.auteur === U.email && r.statut !== 'fait').length;
  function demanderValidation(b) {
    const ouverts = mesOuverts();
    // 10/11/2026 : des commentaires en attente ne se valident pas « par-dessus » : on corrige d'abord, puis on valide la version corrigée
    // 29/11/2026 (Laurent : « pas clair cette étape ») : avec des remarques en attente, on propose d'abord « J'ai fini : corrigez le livre »
    // (HQ lance la correction sans attendre) ; valider sans ces corrections reste possible, en petit.
    if (ouverts) { demanderFinBat(b, ouverts); return; }
    demander({titre: 'Avez-vous fini votre relecture ?',
      texte: 'En validant, vous nous dites que vous n’avez plus de remarque, et votre livre est terminé tel que vous le voyez : vous pourrez télécharger le PDF et, si vous le souhaitez, commander des exemplaires reliés. Si une remarque vous revient ensuite, vous pourrez rouvrir votre relecture une fois, tant qu’aucun exemplaire n’est commandé.',
      oui: 'Oui, j’ai fini : je valide mon livre', non: 'Pas encore'}, b);
    brancherValider();
  }
  function brancherValider() {
    modale.querySelector('[data-oui]').onclick = async e => {
      e.target.disabled = true;
      try {
        await S.valider(meta.id, L.version || '');
        validation = (await S.validation(meta.id).catch(() => null)) || {par: U.email, quand: new Date().toISOString(), version: L.version || ''};
        meta.validation = validation; poserRef(null); masquerActions(); notes.classList.remove('ouvert'); if (editeur && !viaChoix(editeur.T)) editeur.fermer();
        modale.hidden = true; modale.innerHTML = ''; majEtape(); afficher(); annoncer('Livre validé.');
      } catch (err) { console.error(err); e.target.disabled = false; modale.querySelector('.msg-erreur').textContent = 'La validation n’a pas été enregistrée. Réessayez dans un instant ; si cela recommence, écrivez-nous.'; }
    };
  }
  function demanderFinBat(b, n) {
    const les = n === 1 ? 'la' : 'les', rq = n === 1 ? 'votre remarque' : `vos ${n} remarques`;
    if (finiBat) { demander({titre: `Nous corrigeons ${rq}`, texte: `Vous nous avez dit le ${esc(quandFr(finiBat.quand))} que vous aviez fini : nous ${les} prenons en compte et vous envoyons la version corrigée, que vous n’aurez plus qu’à valider.`, oui: 'D’accord', non: 'Fermer', action: async () => {}}, b); return; }
    demander({titre: `Vous avez ${n === 1 ? 'une remarque' : `${n} remarques`} en attente`,
      texte: `Avant de terminer le livre, nous devons d’abord ${les} corriger. <b>Vous avez fini votre relecture ?</b> Dites-le-nous : nous corrigeons tout de suite et vous envoyons la version corrigée, que vous n’aurez plus qu’à valider. Sinon, continuez : vous pouvez encore ajouter des remarques.`,
      oui: 'J’ai fini : corrigez le livre', non: 'Pas encore, je continue ma relecture', erreur: 'Ce n’est pas enregistré. Réessayez dans un instant ; si cela recommence, écrivez-nous.',
      action: async () => { await S.finirRelecture(meta.id, L.version || ''); finiBat = {par: U.email, quand: new Date().toISOString(), version: L.version || ''}; majEtape(); annoncer('Relecture terminée : nous corrigeons le livre.'); }}, b);
    const r = modale.querySelector('.rangee');
    r.insertAdjacentHTML('afterend', '<p class="petit rl-sans"><button type="button" class="rl-lien" data-sans>Valider quand même, sans ces corrections (elles ne seront pas faites)</button></p>');
    modale.querySelector('[data-sans]').onclick = () => { demander({titre: 'Valider sans ces corrections ?', texte: `Le livre sera terminé tel que vous le voyez, sans ${rq}.`, oui: 'Oui, je valide sans ces corrections', non: 'Non, revenir'}, b); brancherValider(); };
  }
  function demanderFinPJ(b) {
    demander({titre: 'Vous avez fini de lire ce premier jet ?', texte: 'Nous reprenons tout de suite vos commentaires et vos corrections, et nous vous envoyons le bon à tirer : c’est lui que vous validerez.',
      oui: 'Oui, j’ai fini', non: 'Pas encore', erreur: 'Ce n’est pas enregistré. Réessayez dans un instant ; si cela recommence, écrivez-nous.',
      action: async () => { await S.finirPremierJet(meta.id, L.version || ''); finiPJ = {par: U.email, quand: new Date().toISOString(), version: L.version || ''}; majEtape(); annoncer('Relecture du premier jet terminée.'); }}, b);
  }
  function majCompte() {
    // 29/11/2026 : avec des remarques en attente, les deux boutons disent « J'ai fini ma relecture » (la confirmation propose la correction)
    const n0 = mesOuverts();
    zone.querySelectorAll('[data-valider]').forEach(x => x.innerHTML = n0 ? '<span>J’ai fini<span class="rl-long"> ma relecture</span></span>' : '<span>Je valide<span class="rl-long"> mon livre</span><span class="rl-court"> le livre</span></span>');
    finEl.querySelectorAll('[data-valider]').forEach(x => x.textContent = n0 ? 'J’ai fini ma relecture' : 'Je valide mon livre');
    const c = finEl.querySelector('.rl-fin-etat'); if (!c) return;
    const n = n0;
    c.textContent = n ? `Vous avez ${n === 1 ? 'une remarque ou correction' : `${n} remarques ou corrections`} en attente : nous ${n === 1 ? 'la' : 'les'} corrigeons d’abord et vous envoyons la version corrigée, que vous validerez ensuite.` : 'Vous n’avez aucune remarque en attente.';
    c.classList.toggle('attente', !!n);
  }
  // 02/12/2026 (audit UX) : au premier jet, rien ne se « valide » : on ne parle pas de validation
  const choixLibres = () => !(C && C.dispo) ? '' : etape === 'premier_jet' ? '<p class="petit">Vos choix (titre, style, couverture, quatrième) s’enregistrent à part : vous pouvez les finir avant ou après.</p>'
    : '<p class="petit">La validation porte sur le texte et les images du livre. Vos choix (titre, style, couverture, quatrième) s’enregistrent à part : vous pouvez les finir avant ou après.</p>';
  function majEtape() {
    form.hidden = verrou(); pagesEl.classList.toggle('corrigeable', !verrou());
    let ferme = notes.querySelector('.rl-ferme');
    const cad = !!(validation && validation.cadeau && !admin);   // 01/01/2027 : livre reçu en cadeau, déjà relu et imprimé : on le lit, on ne le valide pas
    if (verrou() && !ferme) { notes.insertAdjacentHTML('afterbegin', cad ? '<p class="rl-ferme">Un nom ou une date vous semble faux ? Écrivez à <a href="mailto:archiviste@vosracines.fr">archiviste@vosracines.fr</a>, nous corrigerons la version en ligne.</p>' : '<p class="rl-ferme">Vous avez validé ce livre. Vos commentaires restent visibles ci-dessous ; pour en ajouter, rouvrez votre relecture (bouton « Reprendre ma relecture », à la fin du livre), tant qu’aucun exemplaire n’est commandé.</p>'); }
    if (!verrou() && ferme) ferme.remove();
    const geste = tactile() ? 'touchez' : 'cliquez sur', Geste = geste[0].toUpperCase() + geste.slice(1);
    let haut = '', bas = '', consigne = `${Geste} un texte pour le corriger, ou laissez un commentaire.`;
    const pdf = L.pdf && L.pdf.morceaux > 0, peutValider = lecteur && !!meta.relecture;   // la règle Firestore exige la relecture ouverte, même pour un administrateur lecteur
    if (etape === 'premier_jet') {
      // 28/11/2026 (Lucile ne trouvait pas comment dire qu'elle avait fini) : au premier jet, un lecteur dit « J'ai fini ma relecture » ;
      // ses commentaires partent alors tout de suite en correction et la version suivante est le bon à tirer.
      consigne = `Feuilletez à votre rythme : ${geste} un texte pour le corriger, ou laissez un commentaire.`;
      if (finiPJ === undefined && S.finiPremierJet) { finiPJ = 0; S.finiPremierJet(meta.id, L.version || '').then(v => { finiPJ = v || null; majEtape(); }).catch(() => { finiPJ = null; majEtape(); }); }
      if (finiPJ) {
        consigne = admin && !lecteur ? 'Le client a fini sa relecture du premier jet.' : 'Relecture terminée : nous préparons le bon à tirer. Vous pouvez encore feuilleter le livre.';
        haut = `<button type="button" class="rl-pastille valide" data-vers-fin title="Voir le détail, à la fin du livre">Relecture terminée</button>`;
        bas = `<h2>Relecture terminée</h2><p><b>Relecture du premier jet terminée</b> le ${esc(quandFr(finiPJ.quand))}${admin ? ` par ${esc(finiPJ.par)}` : ''}. ${admin && !lecteur ? 'La passe vers le bon à tirer est lancée.' : 'Merci ! Nous préparons le bon à tirer avec vos commentaires et vous prévenons dès qu’il est prêt.'}</p>${choixLibres()}`;
      } else if (finiPJ === null && lecteur && S.finirPremierJet) {
        haut = `<button class="btn btn-1" data-fini-pj><span>J’ai fini<span class="rl-long"> ma relecture</span></span></button>`;
        bas = `<h2>Vous avez fini ?</h2><p>Quand vous nous dites que vous avez fini, nous reprenons tout de suite vos commentaires et vos corrections, et nous préparons le <b>bon à tirer</b> : la version que vous relirez une dernière fois, que vous pourrez encore faire corriger, puis valider.</p>
          <p class="petit">Rien ne presse : prenez le temps de tout feuilleter.</p>${choixLibres()}
          <button class="btn btn-1 rl-fin-bt" data-fini-pj>J’ai fini ma relecture</button>`;
      } else if (finiPJ === null) bas = `<h2>Fin du premier jet</h2><p>Premier jet ${esc(L.version || '')} : le client dit ici quand il a fini sa relecture (bouton « J’ai fini ma relecture »).</p>`;
    } else if (etape === 'bat' && validation !== undefined) {
      if (cad) {
        consigne = 'Bonne lecture !';
        haut = pdf ? `<button class="btn btn-1" data-pdf><span><span class="rl-long">Télécharger le </span>PDF</span></button>` : '';
        bas = pdf ? `<h2>Votre livre</h2><p>Il reste ici, et vous pouvez aussi le garder chez vous.</p><button class="btn btn-1 rl-fin-bt" data-pdf>Télécharger le livre (PDF)</button>` : '';
      } else if (validation) {
        consigne = admin ? 'Livre validé par le client.' : 'Livre validé : il n’est plus modifiable.' + (C && C.dispo ? ' Vos choix (titre, couverture) restent ouverts.' : '');
        haut = `<button type="button" class="rl-pastille valide" data-vers-fin title="Voir le détail, à la fin du livre">Validé<span class="rl-long"> le ${esc(jourFr(validation.quand))}</span></button>${pdf ? `<button class="btn btn-1" data-pdf><span><span class="rl-long">Télécharger le </span>PDF</span></button>` : ''}`;
        bas = `<h2>${admin && !lecteur ? 'Livre validé' : 'Votre livre est validé'}</h2><p><b>Livre validé</b> le ${esc(quandFr(validation.quand))}${admin || validation.par !== U.email ? ` par ${esc(validation.par)}` : ''}${admin && validation.version && validation.version !== L.version ? ` (sur la version ${esc(validation.version)}, différente de la version publiée)` : ''}. ${admin && !lecteur ? 'Le client peut télécharger le PDF.' : 'Le texte n’est plus modifiable.'}</p>
          ${pdf ? `<button class="btn btn-1 rl-fin-bt" data-pdf>Télécharger le livre (PDF)</button>` : `<p class="petit">${admin ? 'Aucun PDF publié pour ce livre : relancer publier_livre.py avec --etape bat.' : 'Le PDF n’est pas encore disponible : nous vous écrivons dès qu’il l’est.'}</p>`}
          <div class="rl-reouv-zone"></div>${choixLibres()}`;
      } else if (!peutValider) {
        consigne = 'Bon à tirer : en attente de la validation du client.';
        haut = `<span class="rl-pastille" title="En attente de la validation du client">En attente du client</span>`;
        bas = `<h2>Validation</h2><p><b>Bon à tirer ${esc(L.version || '')}</b> : en attente de la validation du client. Le client voit ici, et dans la barre du haut, le bouton « Je valide mon livre ».</p>`;
      } else if (finiBat === undefined && S.finiRelecture) { finiBat = 0; S.finiRelecture(meta.id, L.version || '').then(v => { finiBat = v || null; majEtape(); }).catch(() => { finiBat = null; majEtape(); }); }
      else if (finiBat && mesOuverts()) {
        consigne = 'Relecture terminée : nous corrigeons le livre. Vous pouvez encore ajouter une remarque.';
        haut = `<span class="rl-pastille valide">Correction en cours</span>`;
        bas = `<h2>Relecture terminée</h2><p><b>Merci !</b> Vous nous avez dit le ${esc(quandFr(finiBat.quand))} que vous aviez fini. Nous corrigeons le livre avec vos remarques et vous prévenons dès que la version corrigée est prête : vous n’aurez plus qu’à la valider.</p>${choixLibres()}`;
      } else {
        consigne = `Dernière relecture : ${geste} un texte pour le corriger, puis validez quand tout vous convient.`;
        haut = mesOuverts() ? `<button class="btn btn-1" data-valider><span>J’ai fini<span class="rl-long"> ma relecture</span></span></button>` : `<button class="btn btn-1" data-valider><span>Je valide<span class="rl-long"> mon livre</span><span class="rl-court"> le livre</span></span></button>`;
        bas = `<h2>Vous avez fini ?</h2><p class="rl-fin-etat"></p>
          <div class="rl-fin-quoi"><p><b>Ce qui se passe quand vous validez</b></p><ol><li>Vous nous dites que le livre vous convient tel que vous le voyez.</li><li>Il est terminé : vous pouvez télécharger le PDF et, si vous le souhaitez, commander des exemplaires reliés (39 € l’exemplaire).</li><li>Si une remarque vous revient ensuite, vous pourrez rouvrir votre relecture une fois, tant qu’aucun exemplaire n’est commandé.</li></ol></div>
          <p>Encore quelque chose à changer ? Ne validez pas tout de suite : corrigez le texte dans la page ou laissez un commentaire, nous vous envoyons la version corrigée.</p>${choixLibres()}
          <button class="btn btn-1 rl-fin-bt" data-valider>${mesOuverts() ? 'J’ai fini ma relecture' : 'Je valide mon livre'}</button>`;
      }
    } else if (etape !== 'bat' && C && C.dispo) bas = `<h2>C’est tout pour l’instant</h2><p>Vos choix et vos remarques sont enregistrés au fur et à mesure : il n’y a rien à valider ici. Nous vous écrivons dès que la suite est prête.</p>`;
    if (chg) haut = `<button type="button" class="rl-pastille rl-chg-bt${chgOn ? ' actif' : ''}" data-chg aria-pressed="${chgOn}" title="Montrer ce qui a changé${chg.de ? ` depuis la ${esc(chg.de)}` : ''}">Ce qui a changé<span class="rl-long">${chg.de ? ` depuis la ${esc(chg.de)}` : ''}</span></button>` + haut;
    zone.innerHTML = haut; zone.querySelectorAll('[data-chg]').forEach(b => b.onclick = basculerChg); finEl.innerHTML = bas ? `<div class="rl-fin-int${validation || finiPJ ? ' valide' : ''}">${bas}</div>` : ''; finEl.hidden = !bas;
    el.querySelector('.rl-aide-t').textContent = consigne;
    modeEl.innerHTML = cad ? `<div class="rl-mode-int"><button type="button" class="rl-mode-x" data-fermer aria-label="Fermer le mode d’emploi">×</button><p>Feuilletez votre livre à votre rythme. Le bouton « Télécharger le PDF » vous permet de le garder sur votre appareil.</p></div>` : `<div class="rl-mode-int"><button type="button" class="rl-mode-x" data-fermer aria-label="Fermer le mode d’emploi">×</button>
      <p><b>${etape === 'bat' ? 'Bon à tirer.' : etape === 'premier_jet' ? 'Premier jet.' : 'Votre livre.'}</b> ${etape === 'bat' ? 'C’est la dernière relecture : signalez ce qu’il faut encore changer, nous le corrigeons. Prenez le temps de tout relire, et validez seulement quand tout vous convient ; le PDF vous est alors remis.' : etape === 'premier_jet' ? 'Découvrez-le au calme, en prenant votre temps. Vos commentaires nous servent à préparer le bon à tirer : la version que vous relirez, que vous pourrez encore faire corriger, puis valider.' : 'Feuilletez-le et dites-nous ce que vous en pensez.'}</p>
      <ul><li><b>Corriger un texte :</b> ${tactile() ? 'touchez' : 'cliquez sur'} la ligne, puis « Modifier ce texte ». Un champ s’ouvre à sa place : écrivez, puis Entrée. La ligne corrigée reste surlignée et votre correction apparaît dans les commentaires.</li>
      <li><b>Le titre et le mot d’ouverture</b> se modifient dans la page, avec le petit crayon « Modifier » posé à côté.</li>
      <li><b>Laisser une remarque :</b> écrivez-la dans le cadre « Commentaires ». Pour viser une phrase, ${tactile() ? 'touchez sa ligne, puis « Commenter cette ligne »' : 'sélectionnez-la, puis « Commenter ce passage »'} ; pour une image, ${tactile() ? 'touchez' : 'cliquez sur'} « Commenter cette image ».</li>
      ${veutChoix ? '<li><b>Vos choix</b> (titre, style, couverture, quatrième, images, documents) sont avant la première page, sous la couverture et après la dernière page. Chacun s’enregistre tout seul.</li>' : ''}
      ${etape === 'bat' && peutValider && !validation ? '<li><b>Valider :</b> bouton « Je valide mon livre », en haut, ou à la fin du livre.</li>' : etape === 'premier_jet' && lecteur && !finiPJ ? '<li><b>Quand vous avez fini :</b> bouton « J’ai fini ma relecture », en haut, ou à la fin du livre.</li>' : ''}</ul></div>`;
    el.querySelectorAll('[data-valider]').forEach(b => b.onclick = () => demanderValidation(b));
    el.querySelectorAll('[data-fini-pj]').forEach(b => b.onclick = () => demanderFinPJ(b));
    el.querySelectorAll('.rl-etape-zone [data-pdf], .rl-fin [data-pdf]').forEach(b => b.onclick = () => telechargerPdf(meta, S, b));
    el.querySelectorAll('[data-vers-fin]').forEach(b => b.onclick = () => allerRepere('fin', 0, true));
    majCompte(); dessinerNav(); majPages(); majBlocMot();
    // 10/11/2026 (retour de la maman de Laurent : une remarque lui est revenue après la validation) : tant que
    // l'impression n'est pas lancée (livre.imprime), la personne qui a validé peut rouvrir sa relecture, commenter,
    // puis valider à nouveau la version corrigée.
    // 10/11/2026 (Laurent) : une seule réouverture sans son accord ; au-delà, on écrit à l'archiviste (escalade)
    const zr = finEl.querySelector('.rl-reouv-zone');
    if (zr && validation && !L.imprime && S.devalider && validation.par === U.email && lecteur) (S.reouvert ? S.reouvert(meta.id) : Promise.resolve(false)).catch(() => true).then(deja => {
      if (!zr.isConnected || zr.firstChild) return;
      if (deja) { zr.innerHTML = `<p class="petit rl-reouv">Une remarque vous revient ? Répondez simplement au dernier mail de l’archiviste : nous verrons ensemble s’il faut rouvrir la relecture.</p>`; return; }
      zr.innerHTML = `<p class="petit">Une remarque vous revient ? Tant qu’aucun exemplaire n’est commandé, vous pouvez rouvrir votre relecture une fois.</p>
        <button class="btn" data-rouvrir>Reprendre ma relecture</button><p class="msg-erreur" role="alert"></p>`;
      zr.querySelector('[data-rouvrir]').onclick = async e => {
        e.target.disabled = true;
        try { await S.devalider(meta.id); validation = null; meta.validation = null; majEtape(); afficher(); }
        catch (err) { console.error(err); e.target.disabled = false; zr.querySelector('.msg-erreur').textContent = 'La relecture n’a pas pu être rouverte. Réessayez dans un instant ; si cela recommence, écrivez-nous.'; }
      };
    });
  }
  if (etape === 'bat' && validation === undefined) S.validation(meta.id).then(v => { validation = v || null; majEtape(); }).catch(e => { console.error(e); validation = null; majEtape(); });
  majEtape();

  if (admin) el.querySelectorAll('.rl-ouvrir input').forEach(i => i.onchange = async e => {
    const oui = e.target.checked;
    try { if (i.dataset.ouvrir === 'choix') { await S.ouvrirOrientationClient(meta.id, oui); meta.orientation = oui; } else { await S.ouvrirRelecture(meta.id, oui); meta.relecture = oui; majEtape(); } }
    catch (err) { console.error(err); e.target.checked = !oui; }
  });
  S.retours(meta.id, admin ? null : U.email).then(x => { retours = x; majRetours(); majBlocMot(); }).catch(e => { console.error(e); afficher(); });
  afficher();
  return choixPrets;
}
