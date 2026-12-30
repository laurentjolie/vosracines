// 01/12/2026 (Laurent : « un endroit sympa où il peut feuilleter le livre, dans le style de la page d'accueil, avec plus de fonctions :
// choisir le niveau de zoom, revenir au début... ») : le livre validé se feuillette en plein écran, pages qui tournent (page-flip 2.0.7,
// copie du site, couverture souple). Barre : début, page précédente, curseur des pages, suivante, fin, zoom au clic (x2, x3, x4),
// plein écran, PDF, fermer. Loupe au survol (souris) ; clic : zoom à l'endroit visé, la souris (ou le doigt) promène le zoom.
// Les pages viennent de S.page (les mêmes images que la relecture), chargées autour de la page affichée.
import {ouvrirCouche} from './retour.js';
const TACTILE = matchMedia('(hover: none)').matches;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
let chargement = null;
function bibliotheque() {
  if (window.St) return Promise.resolve();
  if (!chargement) chargement = new Promise((ok, ko) => { const s = document.createElement('script'); s.src = '../exemple/page-flip.browser.js'; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
  return chargement;
}
export async function ouvrirFeuilleter(meta, S, opts = {}) {
  const N = (meta.livre && meta.livre.pages) || 0; if (!N) return;
  const titre = meta.titre || 'Votre livre';
  const el = document.createElement('div'); el.className = 'feuil'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Feuilleter ' + titre);
  el.innerHTML = `<div class="feuil-barre">
      <b class="feuil-titre">${esc(titre)}</b>
      <button type="button" data-f="fermer" class="feuil-x" aria-label="Fermer le livre">✕</button>
      <div class="feuil-nav">
        <button type="button" data-f="debut" title="Revenir au début" aria-label="Revenir au début">⏮</button>
        <button type="button" data-f="prec" aria-label="Page précédente">‹</button>
        <input type="range" class="feuil-curseur" min="1" max="${N}" value="1" aria-label="Aller à la page">
        <span class="feuil-num" aria-live="polite">Couverture</span>
        <button type="button" data-f="suiv" aria-label="Page suivante">›</button>
        <button type="button" data-f="fin" title="Aller à la fin" aria-label="Aller à la fin">⏭</button>
      </div>
      <div class="feuil-outils">
        <span class="feuil-zlab">Zoom au clic</span>
        <span class="feuil-z" role="group" aria-label="Niveau de zoom au clic">${[2, 3, 4].map(x => `<button type="button" data-z="${x}" aria-pressed="${x === 3}">×${x}</button>`).join('')}</span>
        <button type="button" data-f="ecran" title="Plein écran">⛶</button>
        ${opts.pdf ? '<button type="button" data-f="pdf">PDF</button>' : ''}
      </div>
    </div>
    <div class="feuil-scene"><div class="feuil-cadre"><div class="feuil-livre">${Array.from({length: N}, (_, k) => `<div class="feuil-pg"><img alt="Page ${k + 1}" data-n="${k + 1}"></div>`).join('')}</div></div></div>
    <p class="feuil-aide">Glissez un coin de page ou utilisez les flèches. Survolez une page pour la loupe, cliquez pour zoomer.</p>`;
  document.body.appendChild(el); document.body.classList.add('feuil-ouvert');
  try { window.vrMesure && window.vrMesure('feuilleter_ouvert', {arbre: meta.id, pages: N}); } catch (e) {}
  const cadre = el.querySelector('.feuil-cadre'), num = el.querySelector('.feuil-num'), curseur = el.querySelector('.feuil-curseur');
  let X = 3, pf = null, zoomOuvert = false, z = null;
  const imgs = [...el.querySelectorAll('.feuil-pg img')], hd = {};
  async function voir(i) {
    for (let k = Math.max(0, i - 2); k <= Math.min(N - 1, i + 5); k++) {
      if (imgs[k].src) continue;
      try { const p = await S.page(meta.id, k + 1); if (p && p.i) { imgs[k].src = p.i; hd[k] = p.i; } } catch (e) { console.warn('page', k + 1, e); }
    }
  }
  function maj() {
    const i = pf.getCurrentPageIndex(); voir(i); curseur.value = i + 1;
    num.textContent = i === 0 ? 'Couverture' : i >= N - 1 ? 'Quatrième de couverture' : (pf.getOrientation() === 'landscape' && i + 1 < N - 1 ? `Pages ${i + 1} et ${i + 2} sur ${N}` : `Page ${i + 1} sur ${N}`);
  }
  await voir(0);
  try { await bibliotheque(); } catch (e) { num.textContent = 'Le feuilletage ne se charge pas ; le PDF reste disponible.'; return; }
  let w0 = 0;
  function monter() {
    const ici = pf ? pf.getCurrentPageIndex() : 0;
    if (pf) { try { pf.destroy(); } catch (e) {} cadre.innerHTML = `<div class="feuil-livre">${imgs.map((im, k) => `<div class="feuil-pg"><img alt="Page ${k + 1}" data-n="${k + 1}"${im.src ? ` src="${im.src}"` : ''}></div>`).join('')}</div>`; imgs.splice(0, imgs.length, ...cadre.querySelectorAll('.feuil-pg img')); }
    const sc = el.querySelector('.feuil-scene'), W = sc.clientWidth - 24, H = sc.clientHeight - 16, ratio = 1.4142;
    const large = W >= 700; let pw = Math.floor(large ? Math.min(W / 2, H / ratio) : Math.min(W, H / ratio)); pw = Math.max(pw, 180);
    const ph = Math.round(pw * ratio); cadre.style.width = (large ? 2 * pw : pw) + 'px'; cadre.style.height = ph + 'px';
    pf = new St.PageFlip(cadre.querySelector('.feuil-livre'), {width: pw, height: ph, size: 'fixed', showCover: true, usePortrait: !large, autoSize: false,
      maxShadowOpacity: 0.35, mobileScrollSupport: false, flippingTime: 700, startPage: ici, disableFlipByClick: true, showPageCorners: !TACTILE});
    pf.loadFromHTML(cadre.querySelectorAll('.feuil-pg'));
    // au doigt, un glisser lent tourne aussi la page (la bibliothèque n'acceptait que moins d'un quart de seconde)
    try { pf.getUI().swipeTimeout = 1500; } catch (e) {}
    pf.on('flip', maj); pf.on('changeOrientation', maj); maj(); w0 = innerWidth;
    const lp = document.createElement('div'); lp.className = 'feuil-loupe'; cadre.appendChild(lp);
  }
  monter();
  const aller = n => { if (!pf) return; fermerZoom(); pf.turnToPage(Math.max(0, Math.min(N - 1, n))); maj(); };
  el.querySelector('.feuil-barre').addEventListener('click', e => {
    const b = e.target.closest('[data-f], [data-z]'); if (!b) return;
    if (b.dataset.z) { X = +b.dataset.z; el.querySelectorAll('[data-z]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); return; }
    const f = b.dataset.f;
    if (f === 'debut') aller(0); if (f === 'fin') aller(N - 1); if (f === 'prec') tourner(-1); if (f === 'suiv') tourner(1);
    if (f === 'ecran') { if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.().catch(() => {}); }
    if (f === 'pdf' && opts.pdf) opts.pdf(b);
    if (f === 'fermer') fermer();
  });
  const tourner = sens => { fermerZoom(); if (sens < 0) pf.flipPrev(); else pf.flipNext(); };
  curseur.addEventListener('input', () => aller(+curseur.value - 1));
  // ---- page sous le pointeur, loupe, zoom
  function pageSous(x, y) {
    for (const t of document.elementsFromPoint(x, y)) { const pg = t.closest && t.closest('.feuil-pg'); if (pg) {
      const im = pg.querySelector('img'), r = im.getBoundingClientRect(), k = +im.dataset.n - 1;
      if (!im.src || r.width < 20 || x < r.left || x > r.right || y < r.top || y > r.bottom) return null; return {k, r, src: im.src}; } }
    return null; }
  const lit = () => { try { return pf.getState() === 'read'; } catch (e) { return true; } };
  cadre.addEventListener('mousemove', e => {
    const lp = cadre.querySelector('.feuil-loupe'); if (!lp) return; const p = zoomOuvert || !lit() ? null : pageSous(e.clientX, e.clientY);
    if (!p) { lp.style.display = 'none'; return; }
    const c = cadre.getBoundingClientRect(), W = p.r.width * 2.5, H = p.r.height * 2.5, u = (e.clientX - p.r.left) / p.r.width, v = (e.clientY - p.r.top) / p.r.height;
    Object.assign(lp.style, {display: 'block', left: (e.clientX - c.left) + 'px', top: (e.clientY - c.top) + 'px', backgroundImage: `url(${p.src})`, backgroundSize: `${W}px ${H}px`, backgroundPosition: `${90 - u * W}px ${90 - v * H}px`});
  });
  cadre.addEventListener('mouseleave', () => { const lp = cadre.querySelector('.feuil-loupe'); if (lp) lp.style.display = 'none'; });
  function placer(cx, cy) { if (!z) return; const c = cadre.getBoundingClientRect(), r = z.r, W = r.width * X, H = r.height * X;
    const u = Math.min(1, Math.max(0, (cx - r.left) / r.width)), v = Math.min(1, Math.max(0, (cy - r.top) / r.height));
    let bx = (cx - c.left) - u * W, by = (cy - c.top) - v * H; bx = Math.min(0, Math.max(c.width - W, bx)); by = Math.min(0, Math.max(c.height - H, by));
    z.el.style.backgroundSize = `${W}px ${H}px`; z.el.style.backgroundPosition = `${bx}px ${by}px`; }
  let dep = null, finZoom = null;
  function ouvrirZoom(p, cx, cy) {
    zoomOuvert = true; finZoom = ouvrirCouche(() => { finZoom = null; fermerZoom(); }); const lp = cadre.querySelector('.feuil-loupe'); if (lp) lp.style.display = 'none';
    try { window.vrMesure && window.vrMesure('feuilleter_zoom', {arbre: meta.id, page: p.k + 1, x: X}); } catch (e) {}
    const zz = document.createElement('div'); zz.className = 'feuil-zoom'; zz.innerHTML = '<button type="button" class="feuil-zx" aria-label="Fermer le zoom">✕</button>';
    zz.style.backgroundImage = `url(${p.src})`; cadre.appendChild(zz); z = {el: zz, r: p.r, cx, cy}; placer(cx, cy);
    zz.querySelector('.feuil-zx').onclick = ev => { ev.stopPropagation(); fermerZoom(); };
    zz.addEventListener('mousemove', ev => placer(ev.clientX, ev.clientY));
    zz.addEventListener('wheel', ev => { ev.preventDefault(); X = Math.max(2, Math.min(4, X + (ev.deltaY < 0 ? 1 : -1))); el.querySelectorAll('[data-z]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.z === X))); placer(ev.clientX, ev.clientY); }, {passive: false});
    zz.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'mouse') dep = {x: ev.clientX, y: ev.clientY, cx: z.cx, cy: z.cy, m: false}; });
    zz.addEventListener('pointermove', ev => { if (!dep) return; const dx = ev.clientX - dep.x, dy = ev.clientY - dep.y; if (Math.hypot(dx, dy) > 6) dep.m = true; z.cx = dep.cx - dx / X; z.cy = dep.cy - dy / X; placer(z.cx, z.cy); ev.preventDefault(); });
    zz.addEventListener('pointerup', () => setTimeout(() => { dep = null; }, 0));
    zz.addEventListener('click', ev => { if (ev.target.closest('.feuil-zx') || (dep && dep.m)) return; fermerZoom(); });
  }
  function fermerZoom() { if (z) { z.el.remove(); z = null; } zoomOuvert = false; if (finZoom) { const f = finZoom; finZoom = null; f(); } }
  let appui = null;
  cadre.addEventListener('pointerdown', e => { if (!zoomOuvert) appui = {x: e.clientX, y: e.clientY}; });
  cadre.addEventListener('pointerup', e => {
    if (!appui || zoomOuvert) return; const a = appui; appui = null;
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) > 6 || !lit()) return;
    const bl = cadre.querySelector('.stf__block'), br = bl && bl.getBoundingClientRect(), R = pf.getBoundsRect(), s = Math.sqrt(R.pageWidth * R.pageWidth + R.height * R.height) / 5;
    if (br) { const bx = e.clientX - br.left - R.left, by = e.clientY - br.top - R.top; if ((bx < s || bx > R.width - s) && (by < s || by > R.height - s)) return; }
    const p = pageSous(e.clientX, e.clientY); if (p) ouvrirZoom(p, e.clientX, e.clientY);
  });
  const touche = e => { if (!el.isConnected) return removeEventListener('keydown', touche);
    if (e.key === 'Escape') { if (zoomOuvert) fermerZoom(); else fermer(); }
    if (e.key === 'ArrowLeft') tourner(-1); if (e.key === 'ArrowRight') tourner(1); if (e.key === 'Home') aller(0); if (e.key === 'End') aller(N - 1); };
  addEventListener('keydown', touche);
  let t; const surTaille = () => { clearTimeout(t); t = setTimeout(() => { if (Math.abs(innerWidth - w0) > 60) { fermerZoom(); monter(); } }, 250); };
  addEventListener('resize', surTaille);
  let finLivre = ouvrirCouche(() => { finLivre = null; fermer(); });   // le bouton « retour » du téléphone referme le livre
  function fermer() { if (!el.isConnected) return; if (finLivre) { zoomOuvert = false; z = null; finZoom = null; const f = finLivre; finLivre = null; f(); }
    removeEventListener('keydown', touche); removeEventListener('resize', surTaille); if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    try { pf.destroy(); } catch (e) {} el.remove(); document.body.classList.remove('feuil-ouvert'); }
}
