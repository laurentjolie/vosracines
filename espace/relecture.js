// Vos Racines : relecture du livre (30/10/2026). Toutes les doubles pages, le texte sélectionnable, chaque image nommée,
// et les commentaires à côté. Les pages viennent de Firestore (arbres/{id}/livre/{n}, publiées depuis HQ par publier_livre.py).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const GENRES = [['correction', 'Correction'], ['ambiance', 'Ambiance, ton'], ['creuser', 'À creuser']];
const GLIB = Object.fromEntries(GENRES);
const FONTE = '"Georgia", "Times New Roman", serif';
const ctx = document.createElement('canvas').getContext('2d');

// 02/11/2026 (Laurent, D1) : deux itérations seulement. livre.etape vaut « premier_jet » (le client commente, on refait
// une version) ou « bat » (bon à tirer : encore des modifications possibles, puis « Je valide pour l'impression »).
// La validation (arbres/{id}/validation/bat : qui, quand, version) ferme les commentaires et rend le PDF téléchargeable.
const quandFr = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? String(d) : x.toLocaleString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'}); };
export function etatLivre(a) {
  const L = a.livre || {}, v = L.version ? ' ' + L.version : '';
  if (L.etape === 'premier_jet') return `premier jet${v}`;
  if (L.etape === 'bat') return a.validation ? `bon à tirer${v} validé pour l’impression le ${quandFr(a.validation.quand)} par ${a.validation.par}${a.validation.version && a.validation.version !== L.version ? ` (validation donnée sur la version ${a.validation.version})` : ''}` : `bon à tirer${v}, en attente de la validation du client`;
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

export function ouvrirRelecture(el, meta, S, U, opt = {}) {
  const N = (meta.livre || {}).pages || 0, PL = planches(N);
  const admin = !!opt.admin;
  const L = meta.livre || {}, etape = L.etape || '';
  let retours = [], courante = Math.min(Math.max(0, opt.planche | 0), PL.length - 1), ref = null;
  // 28/11/2026 (Laurent) : la double page, le zoom et le commentaire en cours survivent au rafraîchissement de la page.
  let luT = 0, luN = -1; const noterVue = () => { if (!S.lu || admin || courante === luN) return; const t = Date.now(); if (t - luT < 4000) { clearTimeout(noterVue.k); noterVue.k = setTimeout(noterVue, 4000); return; } luT = t; luN = courante; S.lu(meta.id, 'relire', courante, PL.length); };
  const memo = () => { noterVue(); const st = history.state || {}; if (!el.isConnected || st.p !== 'relire' || st.id !== meta.id) return; try { history.replaceState({...(history.state || {}), pl: courante, z}, ''); } catch (e) {} };
  const CLE_BROUILLON = 'vr-brouillon-' + meta.id;
  let validation = 'validation' in meta ? meta.validation : undefined;   // undefined : pas encore lue
  let finiPJ;   // premier jet : undefined = pas lu, 0 = lecture en cours, null = pas fini, objet = fini
  const verrou = () => !admin && !!validation;   // livre validé : plus de commentaire du client
  const titreEtape = etape === 'bat' ? 'Relire le bon à tirer' : etape === 'premier_jet' ? 'Feuilleter le premier jet' : 'Relire le livre';
  el.innerHTML = `<div class="relecture">
    <div class="rl-tete"><div><h1>${titreEtape}</h1><p class="petit">${esc(meta.titre)} · version ${esc(L.version || '')} · ${N} pages</p></div>
      <p class="rl-aide">Écrivez votre remarque sur la page affichée, dans le cadre « Commentaires ». Pour viser une phrase précise, vous pouvez aussi la sélectionner, ou toucher le numéro d’une image.</p>
      <div class="rl-zoom" role="group" aria-label="Taille des pages"><button type="button" data-z="-" aria-label="Rapetisser">−</button><span class="rl-z">100 %</span><button type="button" data-z="+" aria-label="Agrandir">+</button><button type="button" data-z="1">Ajuster</button></div>
      ${admin ? `<label class="rl-ouvrir"><input type="checkbox" ${meta.relecture ? 'checked' : ''}> Relecture ouverte au client</label>` : ''}
      <button type="button" class="rl-reduire" aria-expanded="true" title="Réduire ou déplier l’en-tête">Réduire l’en-tête</button></div>
    <div class="rl-etape-zone" aria-live="polite"></div>
    <div class="rl-corps">
      <nav class="rl-nav" aria-label="Sommaire du livre"><button type="button" class="rl-nav-bt" aria-expanded="true" aria-controls="rl-nav-liste" title="Rentrer ou sortir le sommaire"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg><span>Sommaire</span></button>
        <ol class="rl-nav-liste" id="rl-nav-liste"><li><button type="button" data-nav="1"><span class="t">Couverture</span><span class="n">1</span></button></li></ol></nav>
      <div class="rl-pages">${PL.map((pl, k) => `<section class="planche" data-pl="${k}" aria-label="${libPlanche(pl)}"><h2 class="rl-lib">${libPlanche(pl)}</h2><div class="pl-pages">${pl.map(n => n ? `<div class="pg" data-n="${n}" style="aspect-ratio:148/210"><span class="pg-num">${n}</span></div>` : '<div class="pg vide" aria-hidden="true"></div>').join('')}</div></section>`).join('')}</div>
      <div class="rl-poignee" role="separator" aria-orientation="vertical" aria-label="Largeur du cadre des commentaires (glisser, ou flèches du clavier)" tabindex="0"></div>
      <aside class="rl-notes" aria-label="Commentaires">
        <h2 class="rl-ici"></h2>
        <form class="rl-form"><div class="rl-ref" hidden></div>
          <fieldset class="rl-genre"><legend class="cache-visuel">Type de remarque</legend>${GENRES.map(([k, l], i) => `<label><input type="radio" name="genre" value="${k}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
          <label class="cache-visuel" for="rl-texte">Votre commentaire</label>
          <textarea id="rl-texte" rows="4" placeholder="Votre remarque sur cette double page…"></textarea>
          <button class="btn btn-1" type="submit">Ajouter le commentaire</button><span class="note-ok" role="status"></span></form>
        <div class="rl-liste"></div>
        <label class="rl-tous"><input type="checkbox"> Voir tous les commentaires du livre</label>
      </aside></div>
    <button class="rl-citer" hidden>Commenter ce passage</button>
    <button class="rl-mobile btn btn-1">Commentaires</button></div>`;
  const pagesEl = el.querySelector('.rl-pages'), notes = el.querySelector('.rl-notes'), form = el.querySelector('.rl-form'),
        txt = el.querySelector('#rl-texte'), refEl = el.querySelector('.rl-ref'), liste = el.querySelector('.rl-liste'),
        tous = el.querySelector('.rl-tous input'), citer = el.querySelector('.rl-citer');

  // ---------- pages, chargées à l'approche
  const charge = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { charge.unobserve(e.target); remplir(e.target); } }), {rootMargin: '1200px 0px'});
  el.querySelectorAll('.pg[data-n]').forEach(p => charge.observe(p));
  const cachePages = new Map(), lirePage = n => { if (!cachePages.has(n)) cachePages.set(n, S.page(meta.id, n).catch(e => { cachePages.delete(n); throw e; })); return cachePages.get(n); };
  async function remplir(div) {
    const n = +div.dataset.n;
    let p; try { p = await lirePage(n); } catch (e) { div.insertAdjacentHTML('beforeend', '<span class="petit pg-err">Page indisponible</span>'); return; }
    if (!p) return;
    div.style.aspectRatio = `${p.w}/${p.h}`; div.querySelector('.pg-num')?.remove();
    const ratio = p.h / p.w;
    div.insertAdjacentHTML('afterbegin', `<img src="${p.i}" alt="Page ${n}" draggable="false"><div class="pg-texte">${(p.l || []).map(([x, y, w, h, sz, t]) => {
      const fs = sz * ratio * 100;   // en cqw (pourcentage de la largeur de la page)
      ctx.font = `${fs * 10}px ${FONTE}`; const mes = ctx.measureText(t).width || 1, sx = (w * 1000) / mes;
      return `<span style="left:${x * 100}%;top:${y * 100}%;font-size:${fs}cqw;transform:scaleX(${sx.toFixed(3)})">${esc(t)}</span>`;
    }).join(' ')}</div>${(p.im || []).map(([x, y, w, h, nom]) => `<button class="pg-img" data-img="${esc(nom)}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%" aria-label="Image ${esc(nom)} : la commenter"><span>Image ${esc(nom)}</span></button>`).join('')}${liensSommaire(p)}`);
    div.querySelectorAll('[data-sommaire]').forEach(b => b.onclick = e => { e.stopPropagation(); aller(+b.dataset.sommaire); });
  }
  // 28/11/2026 (Laurent) : le sommaire est cliquable. Sur la page qui porte le titre « Sommaire », chaque numéro de page et ce qui
  // est sur la même ligne (numéro de chapitre, titre, points de conduite) forment un lien vers cette page.
  function entreesSommaire(p) {
    const L = p.l || [];
    return L.filter(l => /^\d{1,3}$/.test(String(l[5]).trim()) && +l[5] >= 1 && +l[5] <= N).map(l => {
      const cy = l[1] + l[3] / 2, rang = L.filter(m => m !== l && Math.abs(m[1] + m[3] / 2 - cy) < Math.max(l[3], 0.008) * 0.7).sort((a, b) => a[0] - b[0]);
      const num = rang.filter(m => /^[IVXLC]+$/.test(String(m[5]).trim())).map(m => String(m[5]).trim()).join(' ');
      const titre = rang.filter(m => !/^[IVXLC]+$/.test(String(m[5]).trim())).map(m => String(m[5]).replace(/[ .\u202f\u2026]+$/, '').trim()).filter(Boolean).join(' ');
      return {n: +l[5], num, titre};
    }).filter(e => e.titre).sort((a, b) => a.n - b.n);
  }
  function liensSommaire(p) {
    const L = p.l || []; if (!L.some(l => /^\s*sommaire\s*$/i.test(l[5]))) return '';
    return L.filter(l => /^\d{1,3}$/.test(String(l[5]).trim()) && +l[5] >= 1 && +l[5] <= N).map(l => {
      const cy = l[1] + l[3] / 2, rang = L.filter(m => Math.abs(m[1] + m[3] / 2 - cy) < Math.max(l[3], 0.008) * 0.7);
      const x0 = Math.min(...rang.map(m => m[0])), x1 = Math.max(...rang.map(m => m[0] + m[2])), y0 = Math.min(...rang.map(m => m[1])), y1 = Math.max(...rang.map(m => m[1] + m[3]));
      const titre = rang.filter(m => m !== l && !/^[IVXLC]+$/.test(String(m[5]).trim())).map(m => String(m[5]).replace(/[ .\u202f]+$/, '')).join(' ');
      return `<button class="pg-lien" data-sommaire="${+l[5]}" style="left:${(x0 * 100 - 0.6).toFixed(2)}%;top:${(y0 * 100 - 0.3).toFixed(2)}%;width:${((x1 - x0) * 100 + 1.2).toFixed(2)}%;height:${((y1 - y0) * 100 + 0.6).toFixed(2)}%" aria-label="Aller à la page ${+l[5]}${titre ? ' : ' + esc(titre) : ''}" title="Aller à la page ${+l[5]}"></button>`;
    }).join('');
  }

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
  addEventListener('keydown', e => { if (e.target.matches('textarea, input')) return; if (e.key === '+' || e.key === '=') zoomer(z + 0.25); if (e.key === '-') zoomer(z - 0.25); });

  // ---------- planche courante
  const vis = new Map();
  const suit = new IntersectionObserver(es => {
    es.forEach(e => vis.set(+e.target.dataset.pl, e.intersectionRatio));
    let best = courante, r = -1; vis.forEach((v, k) => { if (v > r) { r = v; best = k; } });
    if (best !== courante) { courante = best; afficher(); memo(); majNavIci(); }
  }, {threshold: [0, 0.25, 0.5, 0.75, 1]});
  if (opt.z && opt.z !== 1) zoomer(+opt.z);
  if (courante) el.querySelector(`.planche[data-pl="${courante}"]`)?.scrollIntoView({block: 'start'});
  el.querySelectorAll('.planche').forEach(s => suit.observe(s));

  // ---------- références : passage sélectionné ou image
  function poserRef(r) {
    ref = r;
    refEl.hidden = !r;
    refEl.innerHTML = r ? `<span>${r.ref ? `Image ${esc(r.ref)}` : `Page ${r.page}`}${r.citation ? ` : « ${esc(r.citation.slice(0, 220))}${r.citation.length > 220 ? '…' : ''} »` : ''}</span><button type="button" aria-label="Retirer la référence">×</button>` : '';
    if (r) refEl.querySelector('button').onclick = () => poserRef(null);
  }
  function selectionCourante() {
    const s = getSelection(); if (!s || s.isCollapsed) return null;
    const t = s.toString().replace(/\s+/g, ' ').trim(); if (t.length < 2) return null;
    const pg = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.pg[data-n]');
    return pg ? {page: +pg.dataset.n, citation: t, rect: s.getRangeAt(0).getBoundingClientRect()} : null;
  }
  const majCiter = () => {
    const s = selectionCourante();
    if (!s || verrou()) { citer.hidden = true; return; }
    citer.hidden = false; citer.style.left = `${Math.min(innerWidth - 220, Math.max(8, s.rect.left))}px`; citer.style.top = `${Math.max(8, s.rect.top - 48)}px`;
    citer.onclick = () => { poserRef({page: s.page, citation: s.citation}); citer.hidden = true; getSelection().removeAllRanges(); ouvrirMobile(); txt.focus(); };
  };
  document.addEventListener('selectionchange', () => setTimeout(majCiter, 10));
  pagesEl.addEventListener('scroll', () => { citer.hidden = true; }, {passive: true});
  pagesEl.addEventListener('click', e => {
    const b = e.target.closest('[data-img]'); if (!b || verrou()) return;
    const pg = b.closest('.pg'); poserRef({page: +pg.dataset.n, ref: b.dataset.img}); ouvrirMobile(); txt.focus();
  });

  // ---------- commentaires
  const pagesDe = k => PL[k].filter(Boolean);
  function carte(r) {
    const quand = r.cree ? new Date(r.cree).toLocaleDateString('fr-FR', {day: 'numeric', month: 'long'}) : '';
    return `<article class="rl-com ${r.statut === 'fait' ? 'fait' : ''}" data-r="${esc(r.id)}">
      <p class="rl-com-ref">${r.genre && r.genre !== 'correction' ? `<span class="rl-badge ${esc(r.genre)}">${esc(GLIB[r.genre] || '')}</span> ` : ''}<button class="btn-lien" data-aller="${r.page}">${r.ref ? `Image ${esc(r.ref)}` : `Page ${r.page}`}</button>${r.citation ? ` : « ${esc(r.citation)} »` : ''}</p>
      <p class="rl-com-txt">${esc(r.texte)}</p>
      <p class="petit">${admin ? esc(r.auteur) + ' · ' : ''}${esc(quand)}${r.statut === 'fait' ? ' · corrigé' : ''}</p>
      ${r.reponse ? `<p class="rl-com-rep"><b>Réponse de Vos Racines :</b> ${esc(r.reponse)}</p>` : ''}
      ${admin ? `<form class="rl-rep" data-rep="${esc(r.id)}"><label class="cache-visuel" for="rep-${esc(r.id)}">Réponse au client</label><input id="rep-${esc(r.id)}" type="text" maxlength="500" value="${esc(r.reponse || '')}" placeholder="Répondre au client (une ligne)"><button class="btn" type="submit">${r.reponse ? 'Modifier la réponse' : 'Répondre'}</button></form>` : ''}
      <div class="rangee">${admin ? `<button class="btn" data-fait="${esc(r.id)}">${r.statut === 'fait' ? 'Rouvrir' : 'Marquer corrigé'}</button>` : ''}${MODIF_COMMENTAIRES && r.auteur === U.email && r.statut !== 'fait' && !verrou() && S.modifierRetour ? `<button class="btn-lien" data-modif="${esc(r.id)}">Modifier</button>` : ''}${admin || r.auteur === U.email ? `<button class="btn-lien" data-suppr="${esc(r.id)}">Supprimer</button>` : ''}</div></article>`;
  }
  function afficher() {
    const ps = pagesDe(courante);
    el.querySelector('.rl-ici').textContent = libPlanche(PL[courante]);
    txt.placeholder = `Votre remarque sur ${ps.length > 1 ? 'cette double page' : 'cette page'}…`;
    const L = (tous.checked ? retours : retours.filter(r => ps.includes(r.page))).sort((a, b) => a.page - b.page || String(a.cree).localeCompare(String(b.cree)));
    liste.innerHTML = L.length ? L.map(carte).join('') : `<p class="petit">${tous.checked ? 'Aucun commentaire pour l’instant.' : 'Aucun commentaire sur ces pages.'}</p>`;
    el.querySelector('.rl-mobile').textContent = `Commentaires (${retours.filter(r => ps.includes(r.page)).length})`;
  }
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
        try { await S.modifierRetour(meta.id, r.id, t); r.texte = t; afficher(); }
        catch (err) { console.error(err); b.disabled = false; f.querySelector('.msg-erreur').textContent = 'La modification n’a pas été enregistrée. Réessayez dans un instant.'; }
      };
      return;
    }
    const f = e.target.closest('[data-fait]');
    if (f) { const r = retours.find(x => x.id === f.dataset.fait); r.statut = r.statut === 'fait' ? 'ouvert' : 'fait'; await S.majRetour(meta.id, r.id, {statut: r.statut}); afficher(); return; }
    const s = e.target.closest('[data-suppr]');
    if (s && confirmer(s)) { await S.supprimerRetour(meta.id, s.dataset.suppr); retours = retours.filter(x => x.id !== s.dataset.suppr); afficher(); }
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
    try { const id = await S.ajouterRetour(meta.id, r); retours.push({...r, id, auteur: U.email, cree: new Date().toISOString(), statut: 'ouvert'}); txt.value = ''; try { sessionStorage.removeItem(CLE_BROUILLON); } catch (e) {} poserRef(null); form.querySelector('.note-ok').textContent = 'Merci, c’est noté.'; setTimeout(() => form.querySelector('.note-ok').textContent = '', 2500); afficher(); }
    catch (err) { console.error(err); form.querySelector('.note-ok').textContent = 'L’envoi n’a pas marché. Réessayez dans un instant.'; }
    b.disabled = false;
  };
  function aller(n) { const pg = el.querySelector(`.pg[data-n="${n}"]`); if (pg) pg.closest('.planche').scrollIntoView({behavior: 'smooth', block: 'start'}); }

  // ---------- 28/11/2026 (Laurent : « toujours accès au menu à gauche pour naviguer, qu'on peut sortir ou rentrer ») :
  // le sommaire du livre (lu sur sa page « Sommaire ») reste à gauche ; le chapitre en cours est surligné.
  const nav = el.querySelector('.rl-nav'), navBt = nav.querySelector('.rl-nav-bt'), navListe = nav.querySelector('.rl-nav-liste');
  const etroit = () => innerWidth <= 900;
  let navOuvert = innerWidth >= 1500; try { const v = localStorage.getItem('vr-nav-livre'); if (v && !etroit()) navOuvert = v === '1'; } catch (e) {}
  function majNavOuvert() { nav.classList.toggle('ferme', !navOuvert); navBt.setAttribute('aria-expanded', String(navOuvert)); el.querySelector('.rl-corps').classList.toggle('nav-ferme', !navOuvert); }
  navBt.onclick = () => { navOuvert = !navOuvert; majNavOuvert(); if (!etroit()) try { localStorage.setItem('vr-nav-livre', navOuvert ? '1' : '0'); } catch (e) {} };
  nav.addEventListener('click', e => { const b = e.target.closest('[data-nav]'); if (!b) return; aller(+b.dataset.nav); if (etroit()) { navOuvert = false; majNavOuvert(); } });
  majNavOuvert();

  // 28/11/2026 (Lucile : « trop d'espace au-dessus du livre », et un cadre des commentaires de largeur réglable) :
  // l'en-tête se réduit d'un clic (mémorisé), et la séparation entre les pages et les commentaires se fait glisser.
  const rel = el.querySelector('.relecture'), corps = el.querySelector('.rl-corps'), btR = el.querySelector('.rl-reduire');
  let compact = innerHeight < 900; try { const v = localStorage.getItem('vr-rl-compact'); if (v) compact = v === '1'; } catch (e) {}
  function majCompact() { rel.classList.toggle('compacte', compact); btR.textContent = compact ? 'Déplier l’en-tête' : 'Réduire l’en-tête'; btR.setAttribute('aria-expanded', String(!compact)); }
  btR.onclick = () => { compact = !compact; majCompact(); try { localStorage.setItem('vr-rl-compact', compact ? '1' : '0'); } catch (e) {} };
  majCompact();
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
  let entreesNav = [];
  function majNavIci() {
    const ps = pagesDe(courante), haut = Math.max(...ps);
    let ici = null; entreesNav.forEach(x => { if (x.n <= haut) ici = x.n; });
    navListe.querySelectorAll('[data-nav]').forEach(b => { const on = +b.dataset.nav === ici; b.classList.toggle('ici', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  }
  (async () => {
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
    navListe.innerHTML = entreesNav.map(x => `<li><button type="button" data-nav="${x.n}">${x.num ? `<span class="num">${esc(x.num)}</span>` : ''}<span class="t">${esc(x.titre)}</span><span class="n">${x.n}</span></button></li>`).join('');
    majNavIci();
  })();

  // ---------- mobile : le panneau des commentaires s'ouvre par-dessus
  const mob = el.querySelector('.rl-mobile');
  function ouvrirMobile() { if (innerWidth < 900) notes.classList.add('ouvert'); }
  mob.onclick = () => notes.classList.toggle('ouvert');
  notes.addEventListener('click', e => { if (e.target === notes) notes.classList.remove('ouvert'); });

  // ---------- étape du livre (02/11/2026, D1) : premier jet, bon à tirer, validation pour l'impression
  const zone = el.querySelector('.rl-etape-zone');
  function majEtape() {
    form.hidden = verrou();
    let ferme = notes.querySelector('.rl-ferme');
    if (verrou() && !ferme) { notes.insertAdjacentHTML('afterbegin', '<p class="rl-ferme">Vous avez validé ce livre pour l’impression. Vos commentaires restent visibles ci-dessous ; pour en ajouter, rouvrez votre relecture (bouton en haut de la page), tant que l’impression n’est pas lancée.</p>'); }
    if (!verrou() && ferme) ferme.remove();
    if (etape === 'premier_jet') {
      // 28/11/2026 (Lucile ne trouvait pas comment dire qu'elle avait fini) : au premier jet, un lecteur dit « J'ai fini ma relecture » ;
      // ses commentaires partent alors tout de suite en correction et la version suivante est le bon à tirer.
      const lecteurPJ = !admin || (meta.lecteurs || []).map(x => String(x).toLowerCase()).includes(String(U.email || '').toLowerCase());
      const intro = `<p><b>Premier jet.</b> Découvrez-le au calme, en prenant votre temps : c’est souvent un moment d’émotion. Vos commentaires nous servent à préparer le bon à tirer : la version que vous relirez, que vous pourrez encore faire corriger, puis valider pour l’impression.</p>`;
      if (finiPJ === undefined && S.finiPremierJet) { zone.innerHTML = `<div class="rl-etape">${intro}</div>`; S.finiPremierJet(meta.id, L.version || '').then(v => { finiPJ = v || null; majEtape(); }).catch(() => { finiPJ = null; majEtape(); }); finiPJ = 0; return; }
      if (finiPJ === 0) { zone.innerHTML = `<div class="rl-etape">${intro}</div>`; return; }
      if (finiPJ) { zone.innerHTML = `<div class="rl-etape valide"><p><b>Relecture du premier jet terminée</b> le ${esc(quandFr(finiPJ.quand))}${admin ? ` par ${esc(finiPJ.par)}` : ''}. ${admin ? 'La passe vers le bon à tirer est lancée.' : 'Merci ! Nous préparons le bon à tirer avec vos commentaires et vous prévenons dès qu’il est prêt.'}</p></div>`; return; }
      if (!lecteurPJ || !S.finirPremierJet) { zone.innerHTML = `<div class="rl-etape">${intro}</div>`; return; }
      zone.innerHTML = `<div class="rl-etape">${intro}<button class="btn btn-1" data-fini-pj>J’ai fini ma relecture</button>
        <div class="rl-confirmer" hidden role="dialog" aria-labelledby="rl-pj-t"><p id="rl-pj-t"><b>Vous avez fini de lire ce premier jet ?</b></p>
        <p>Nous reprenons tout de suite vos commentaires et vous envoyons le bon à tirer : c’est lui que vous validerez pour l’impression.</p>
        <div class="rangee"><button class="btn btn-1" data-oui>Oui, j’ai fini</button><button class="btn" data-non>Pas encore</button></div><p class="msg-erreur" role="alert"></p></div></div>`;
      const bf = zone.querySelector('[data-fini-pj]'), cf = zone.querySelector('.rl-confirmer');
      bf.onclick = () => { cf.hidden = false; bf.hidden = true; };
      cf.querySelector('[data-non]').onclick = () => { cf.hidden = true; bf.hidden = false; };
      cf.querySelector('[data-oui]').onclick = async e => {
        e.target.disabled = true;
        try { await S.finirPremierJet(meta.id, L.version || ''); finiPJ = {par: U.email, quand: new Date().toISOString(), version: L.version || ''}; majEtape(); }
        catch (err) { console.error(err); e.target.disabled = false; cf.querySelector('.msg-erreur').textContent = 'Ce n’est pas enregistré. Réessayez dans un instant ; si cela recommence, écrivez-nous.'; }
      };
      return;
    }
    if (etape !== 'bat') { zone.innerHTML = ''; return; }
    if (validation === undefined) { zone.innerHTML = ''; return; }
    if (validation) {
      const pdf = L.pdf && L.pdf.morceaux > 0;
      zone.innerHTML = `<div class="rl-etape valide"><p><b>Livre validé pour l’impression</b> le ${esc(quandFr(validation.quand))}${admin ? ` par ${esc(validation.par)}${validation.version && validation.version !== L.version ? ` (sur la version ${esc(validation.version)}, différente de la version publiée)` : ''}` : ''}. ${admin ? 'Le client peut télécharger le PDF.' : 'Il n’est plus modifiable.'}</p>
        ${pdf ? `<button class="btn btn-1" data-pdf>Télécharger le livre (PDF)</button>` : `<p class="petit">${admin ? 'Aucun PDF publié pour ce livre : relancer publier_livre.py avec --etape bat.' : 'Le PDF n’est pas encore disponible : nous vous écrivons dès qu’il l’est.'}</p>`}</div>`;
      const b = zone.querySelector('[data-pdf]'); if (b) b.onclick = () => telechargerPdf(meta, S, b);
      // 10/11/2026 (retour de la maman de Laurent : une remarque lui est revenue après la validation) : tant que
      // l'impression n'est pas lancée (livre.imprime), la personne qui a validé peut rouvrir sa relecture, commenter,
      // puis valider à nouveau la version corrigée.
      // 10/11/2026 (Laurent) : une seule réouverture sans son accord ; au-delà, on écrit à l'archiviste (escalade)
      if (!admin && !L.imprime && S.devalider && validation.par === U.email) (S.reouvert ? S.reouvert(meta.id) : Promise.resolve(false)).catch(() => true).then(deja => {
        const z = zone.querySelector('.rl-etape'); if (!z || z.querySelector('[data-rouvrir], .rl-reouv')) return;
        if (deja) { z.insertAdjacentHTML('beforeend', `<p class="petit rl-reouv">Une remarque vous revient ? Répondez simplement au dernier mail de l’archiviste : nous verrons ensemble s’il faut rouvrir la relecture.</p>`); return; }
        z.insertAdjacentHTML('beforeend', `<p class="petit">Une remarque vous revient ? Tant que l’impression n’est pas lancée, vous pouvez rouvrir votre relecture une fois.</p>
          <button class="btn" data-rouvrir>Reprendre ma relecture</button><p class="msg-erreur" role="alert"></p>`);
        zone.querySelector('[data-rouvrir]').onclick = async e => {
          e.target.disabled = true;
          try { await S.devalider(meta.id); validation = null; meta.validation = null; majEtape(); }
          catch (err) { console.error(err); e.target.disabled = false; zone.querySelector('.msg-erreur').textContent = 'La relecture n’a pas pu être rouverte. Réessayez dans un instant ; si cela recommence, écrivez-nous.'; }
        };
      });
      return;
    }
    // 28/11/2026 (Laurent : « ce n'est pas clair pour moi comment le valider ») : l'administrateur qui est aussi lecteur du livre
    // (il l'offre à sa famille) valide comme un client.
    const lecteur = (meta.lecteurs || []).map(x => String(x).toLowerCase()).includes(String(U.email || '').toLowerCase());
    if (admin && !lecteur) { zone.innerHTML = `<div class="rl-etape bat"><p><b>Bon à tirer ${esc(L.version || '')}</b> : en attente de la validation du client.</p></div>`; return; }
    zone.innerHTML = `<div class="rl-etape bat"><p><b>Bon à tirer.</b> C’est la dernière relecture : signalez dans les commentaires ce qu’il faut encore changer, nous le corrigeons. Prenez le temps de tout relire : validez seulement quand vous avez fini et que tout vous convient ; le PDF vous est alors remis.</p>
      <button class="btn btn-1" data-valider>Je valide pour l’impression</button>
      <div class="rl-confirmer" role="alertdialog" aria-labelledby="rl-conf-t" aria-describedby="rl-conf-d" hidden></div></div>`;
    const conf = zone.querySelector('.rl-confirmer'), bv = zone.querySelector('[data-valider]');
    bv.onclick = () => {
      const ouverts = retours.filter(r => r.auteur === U.email && r.statut !== 'fait').length;
      // 10/11/2026 : des commentaires en attente ne se valident pas « par-dessus » : on corrige d'abord, puis on valide la version corrigée
      conf.innerHTML = ouverts ? `<p id="rl-conf-t"><b>Vous avez ${ouverts === 1 ? 'un commentaire' : `${ouverts} commentaires`} en attente</b></p>
        <p id="rl-conf-d">Nous ${ouverts === 1 ? 'le prenons' : 'les prenons'} en compte et vous envoyons la version corrigée ; vous la validerez ensuite. Vous pouvez encore ajouter d’autres commentaires d’ici là.</p>
        <div class="rangee"><button class="btn btn-1" data-non>D’accord, je continue ma relecture</button><button class="btn" data-oui>Valider quand même, sans ces corrections</button></div><p class="msg-erreur" role="alert"></p>`
        : `<p id="rl-conf-t"><b>Avez-vous fini votre relecture ?</b></p>
        <p id="rl-conf-d">En validant, vous nous dites que vous n’avez plus de remarque : le livre est bon pour l’impression tel que vous le voyez, et vous pourrez télécharger le PDF. Si une remarque vous revient ensuite, vous pourrez rouvrir votre relecture une fois, tant que l’impression n’est pas lancée.</p>
        <div class="rangee"><button class="btn btn-1" data-oui>Oui, j’ai fini : je valide pour l’impression</button><button class="btn" data-non>Pas encore</button></div><p class="msg-erreur" role="alert"></p>`;
      conf.hidden = false; bv.hidden = true; conf.querySelector('[data-non]').focus();
      conf.querySelector('[data-non]').onclick = () => { conf.hidden = true; bv.hidden = false; bv.focus(); };
      conf.querySelector('[data-oui]').onclick = async e => {
        e.target.disabled = true;
        try {
          await S.valider(meta.id, L.version || '');
          validation = (await S.validation(meta.id).catch(() => null)) || {par: U.email, quand: new Date().toISOString(), version: L.version || ''};
          meta.validation = validation; poserRef(null); citer.hidden = true; notes.classList.remove('ouvert'); majEtape();
        } catch (err) { console.error(err); e.target.disabled = false; conf.querySelector('.msg-erreur').textContent = 'La validation n’a pas été enregistrée. Réessayez dans un instant ; si cela recommence, écrivez-nous.'; }
      };
    };
  }
  if (etape === 'bat' && validation === undefined) S.validation(meta.id).then(v => { validation = v || null; majEtape(); }).catch(e => { console.error(e); validation = null; majEtape(); });
  majEtape();

  if (admin) el.querySelector('.rl-ouvrir input').onchange = async e => { await S.ouvrirRelecture(meta.id, e.target.checked); meta.relecture = e.target.checked; };
  S.retours(meta.id, admin ? null : U.email).then(x => { retours = x; afficher(); }).catch(e => { console.error(e); afficher(); });
  afficher();
}
