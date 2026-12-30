// 30/12/2026 (audit sur le téléphone de Laurent) : le bouton « retour » du téléphone referme ce qui est ouvert par-dessus la page
// (livre feuilleté, zoom, sommaire, commentaires, acte, légende…) au lieu de quitter la page, ou l'application.
// Chaque couche ouverte prend une entrée d'historique, marquée {couche: n} ; refermée autrement, elle rend son entrée.
const pile = []; let ignorer = 0, garde = 0;
const cle = s => JSON.stringify([s.p, s.id, s.v, s.o, s.ar, s.fiche, s.menu, s.couche]);
export function ouvrirCouche(fermer) {
  const st = {...(history.state || {}), couche: pile.length + 1};
  const c = {fermer, cle: cle(st)}; pile.push(c); history.pushState(st, '');
  return () => {   // refermée par un bouton de la page : on rend l'entrée d'historique
    const i = pile.indexOf(c); if (i < 0) return;
    const n = pile.length - i, haut = pile[pile.length - 1].cle, s = history.state || {}; pile.length = i;   // et ce qui était ouvert par-dessus
    if (cle(s) === haut) { ignorer++; history.go(-n); clearTimeout(garde); garde = setTimeout(() => { ignorer = 0; }, 800); }
    else history.replaceState({...s, couche: i}, '');   // une autre page a été ouverte entre-temps : on ne recule pas
  };
}
// On passe à une autre page de l'espace : plus rien n'est ouvert par-dessus.
export function oublierCouches() { pile.length = 0; }
// Suit un élément que la page ouvre et ferme déjà elle-même (attributs hidden, class ou open).
export function suivreCouche(el, ouvert, fermer, si = () => true) {
  if (!el) return;
  let fin = null;
  new MutationObserver(() => {
    const o = ouvert();
    if (o && !fin && si()) fin = ouvrirCouche(() => { fin = null; fermer(); });
    else if (!o && fin) { const f = fin; fin = null; f(); }
  }).observe(el, {attributes: true, attributeFilter: ['class', 'hidden', 'open']});
}
if (history.state && history.state.couche) history.replaceState({...history.state, couche: 0}, '');   // page rechargée
addEventListener('popstate', e => {
  if (ignorer) { ignorer--; e.stopImmediatePropagation(); return; }
  const n = (e.state && e.state.couche) || 0;
  if (pile.length > n) { e.stopImmediatePropagation(); while (pile.length > n) pile.pop().fermer(); }
}, true);
