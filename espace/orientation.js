// Vos Racines : les choix du livre (titre, style, couverture, quatrième, mot d'ouverture, images, documents, à creuser).
// 30/10/2026 : écran « Orienter votre livre ». 29/11/2026 (Laurent : « une unique interface pour feuilleter le livre et
// l'orienter ») : chaque choix est un bloc autonome qui s'enregistre seul. L'écran « Mon livre » (relecture.js) pose ces
// blocs avant, dans et après le livre ; quand le livre n'a pas encore de pages, ouvrirOrientation les montre à la suite.
// L'« ambiance » a disparu de l'écran (le genre de commentaire « Ambiance, ton » la couvre) ; une valeur déjà saisie est gardée.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MO = 1024 * 1024, MORCEAU = 900000, MAX_MORCEAUX = 40;

async function enJpeg(file, max = 2400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
}
const enDataURL = file => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(file); });

export const NOMS_CHOIX = {titre: 'Le titre', theme: 'Le style du livre', couverture: 'La couverture', quatrieme: 'La quatrième de couverture',
  mot: 'Le mot d’ouverture', images: 'Des images pour illustrer', documents: 'Vos documents de famille', creuser: 'À creuser'};
// 30/12/2026 : apostrophe typographique, et pas de « ; » ni de « : » seul en début de ligne, dans les textes venus de HQ
export const joli = s => esc(String(s ?? '').replace(/(\p{L})'(?=[\p{L}«])/gu, '$1’').replace(/ ([;:!?»])/g, '\u00a0$1').replace(/« /g, '«\u00a0'));
const RECO = '<span class="or-reco">Notre conseil</span>';
const pluriel = (n, un, plusieurs) => n > 1 ? `${n} ${plusieurs}` : `${n} ${un}`;

// Charge la proposition, les choix et les dépôts du lecteur, et rend un objet qui sait dessiner chaque bloc et l'enregistrer.
// opt.livre : vrai quand les blocs sont posés dans le livre (les textes d'aide renvoient alors aux pages).
export async function chargerChoix(meta, S, U, opt = {}) {
  const [prop, choix0, depots0] = await Promise.all([S.proposition(meta.id).catch(() => null), S.choix(meta.id, U.email).catch(() => null), S.mesDepots(meta.id, U.email).catch(() => [])]);
  const P = {themes: [], couvertures: [], quatriemes: [], images: [], titres: [], documents: [], photos: [], ...(prop || {})};
  for (const k of ['themes', 'couvertures', 'quatriemes', 'images', 'titres', 'documents', 'photos']) if (!Array.isArray(P[k])) P[k] = [];
  const choix = {couverture_note: '', quatrieme_note: '', titre: '', theme: '', couverture: '', quatrieme: '', images: [], ambiance: '', creuser: '', mot: '', usage_prive: false, couverture_doc: '', quatrieme_doc: '', annexe_conjoint_note: '', ...(choix0 || {})};
  if (!Array.isArray(choix.images)) choix.images = [];
  for (const k of ['titre', 'theme', 'couverture', 'quatrieme', 'mot', 'creuser', 'ambiance', 'couverture_note', 'quatrieme_note', 'couverture_doc', 'quatrieme_doc', 'annexe_conjoint_note']) if (typeof choix[k] !== 'string') choix[k] = '';
  let depots = depots0 || [], racine = null, usageDepot = 'document';
  const ecoute = new Set();   // fonctions prévenues à chaque changement : f(champ)
  const C = {dispo: !!prop, P, choix, ecouter: f => ecoute.add(f)};
  const prevenir = champ => ecoute.forEach(f => { try { f(champ); } catch (e) { console.error(e); } });

  // ---------- ce qui est choisi, en clair
  C.titreChoisi = () => {
    const t = choix.titre || '';
    if (t.startsWith('libre:')) { const x = t.slice(6).trim(); return x ? {titre: x, sous_titre: null, libre: true} : null; }
    const p = P.titres.find(x => x.id === t); return p ? {titre: p.titre, sous_titre: p.sous_titre || '', libre: false, id: p.id} : null;
  };
  const docDe = groupe => { const idDoc = groupe === 'couverture' ? 'document' : 'q-document', idAutre = groupe === 'couverture' ? 'autre' : 'q-autre', v = choix[groupe + '_doc'] || '';
    // 30/11/2026 : une image du livre choisie dans la fenêtre « Choisir dans le livre » (carte « Autre chose »)
    if (choix[groupe] === idAutre && v.startsWith('img:')) return {id: v, titre: v.split(' | ').slice(1).join(' | ') || 'une image du livre'};
    if (choix[groupe] !== idDoc || !P.documents.length) return null; return P.documents.find(d => d.id === v) || P.documents[0]; };
  const nomOption = (liste, id) => { const x = liste.find(y => y.id === id); return x ? (x.nom || x.titre || '') : ''; };
  C.repondu = nom => nom === 'titre' ? !!C.titreChoisi() : nom === 'theme' ? !!nomOption(P.themes, choix.theme) : nom === 'couverture' ? !!nomOption(P.couvertures, choix.couverture)
    : nom === 'quatrieme' ? !!nomOption(P.quatriemes, choix.quatrieme) : nom === 'mot' ? !!choix.mot.trim() : nom === 'images' ? choix.images.length > 0
    : nom === 'documents' ? depots.some(d => d.usage === 'document' || d.usage === 'photo') : nom === 'creuser' ? !!choix.creuser.trim() : false;
  C.valeur = nom => {
    if (nom === 'titre') { const t = C.titreChoisi(); return t ? t.titre : 'à choisir'; }
    if (nom === 'theme') return nomOption(P.themes, choix.theme) || 'à choisir';
    if (nom === 'couverture' || nom === 'quatrieme') { const n = nomOption(nom === 'couverture' ? P.couvertures : P.quatriemes, choix[nom]), d = docDe(nom); return n ? n + (d ? ' : ' + d.titre : '') : 'à choisir'; }
    if (nom === 'mot') return choix.mot.trim() ? 'écrit par vous' : 'facultatif';
    if (nom === 'images') return choix.images.length ? pluriel(choix.images.length, 'image choisie', 'images choisies') : 'facultatif';
    if (nom === 'documents') { const n = depots.filter(d => d.usage === 'document' || d.usage === 'photo').length; return n ? pluriel(n, 'document envoyé', 'documents envoyés') : 'facultatif'; }
    if (nom === 'creuser') return choix.creuser.trim() ? 'une demande notée' : 'facultatif';
    return '';
  };

  // ---------- le corps de chaque bloc
  const carteAutre = (groupe, x, sel) => { const champ = groupe === 'couverture' ? 'couverture_note' : 'quatrieme_note'; const d = depots.filter(z => z.usage === groupe);
    return `<label class="or-carte autre ${sel ? 'choisie' : ''}"><input type="radio" name="${groupe}" value="${esc(x.id)}" ${sel ? 'checked' : ''}>
      <span class="or-nom"><b>${esc(x.titre)}</b><small>${esc(x.desc || '')}</small>
      <textarea data-champ="${champ}" rows="3" maxlength="1900" aria-label="Votre idée pour ${groupe === 'couverture' ? 'la couverture' : 'la quatrième de couverture'}" placeholder="Votre idée…">${esc(choix[champ] || '')}</textarea>
      ${P.documents.length || P.photos.length || P.images.length ? `<button type="button" class="btn btn-1" data-choisir="${groupe}">Choisir une image ou un document du livre</button>${sel && docDe(groupe) ? `<small class="or-pris">Choisi : ${esc(docDe(groupe).titre)}</small>` : ''}` : ''}
      <button type="button" class="btn" data-deposer="${groupe}">${d.length ? 'Envoyer un autre document' : 'Envoyer un document'}</button>${d.length ? `<small>Reçu : ${esc(d[d.length - 1].nom)}</small>` : ''}</span></label>`; };
  const carteChoix = (groupe, x, sel) => x.autre ? carteAutre(groupe, x, sel) : `<label class="or-carte ${sel ? 'choisie' : ''}"><input type="radio" name="${groupe}" value="${esc(x.id)}" ${sel ? 'checked' : ''}>
    <span class="or-vign" data-img="${esc(x.img || (x.apercus || [])[0] || '')}"></span><span class="or-nom">${x.reco ? RECO : ''}<b>${joli(x.nom || x.titre)}</b>${x.desc ? `<small>${joli(x.desc)}</small>` : ''}</span></label>`;
  // 28/11/2026 (Laurent : « pouvoir choisir le document authentique en question ») : quand la couverture ou la quatrième est
  // « Un document authentique », on choisit lequel parmi les actes reproduits dans le livre.
  const docPicker = (groupe, idDoc) => {
    const docs = P.documents, champ = groupe + '_doc';
    if (!docs.length || choix[groupe] !== idDoc) return '';
    const sel = choix[champ] && docs.some(d => d.id === choix[champ]) ? choix[champ] : docs[0].id;
    return `<div class="or-docs"><p class="aide" id="aide-${champ}"><b>Quel document ?</b> Les actes reproduits dans le livre.</p><div class="or-grille" role="radiogroup" aria-labelledby="aide-${champ}">${docs.map(d => `<label class="or-carte ${d.id === sel ? 'choisie' : ''}"><input type="radio" name="${champ}" value="${esc(d.id)}" ${d.id === sel ? 'checked' : ''}><span class="or-vign" data-img="${esc(d.img)}"></span><span class="or-nom"><b>${esc(d.titre)}</b></span></label>`).join('')}</div></div>`;
  };
  // 30/11/2026 (Laurent : « une liste de documents ou d'images parmi lesquels on pourrait choisir, une petite fenêtre qui apparaît
  // quand on choisit autre chose que l'image proposée ») : documents authentiques, photos du livre et images repérées, en vignettes.
  const fenetre = document.createElement('dialog'); fenetre.className = 'or-fenetre'; document.body.appendChild(fenetre);
  const ouvrirChoix = groupe => {
    if (fenetre.open) return;
    const sec = (titre, liste, type) => liste.length ? `<h3>${titre}</h3><div class="or-fen-grille">${liste.map(x => `<button type="button" class="or-fen-item" data-type="${type}" data-id="${esc(x.id)}" data-titre="${esc(x.titre || '')}">
      ${type === 'web' ? (x.apercu ? `<img src="${esc(x.apercu)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="or-vign vide"></span>') : `<span class="or-vign" data-img="${esc(x.img || '')}"></span>`}<span>${esc(x.titre || '')}</span></button>`).join('')}</div>` : '';
    fenetre.innerHTML = `<div class="or-fen-tete"><h2>${groupe === 'couverture' ? 'Pour la couverture' : 'Pour la quatrième de couverture'}</h2><button type="button" class="or-fen-x" aria-label="Fermer">×</button></div>
      <p class="aide">Touchez l’image ou le document que vous voulez ; nous le mettrons en valeur ${groupe === 'couverture' ? 'sur la couverture' : 'au dos du livre'}.</p>
      <div class="or-fen-corps">${sec('Les documents authentiques du livre', P.documents, 'doc')}${sec('Les photos et illustrations du livre', P.photos, 'photo')}${sec('Les images repérées pour votre livre', P.images.filter(x => x.apercu), 'web')}</div>`;
    habiller(fenetre);
    fenetre.querySelector('.or-fen-x').onclick = () => fenetre.close();
    fenetre.onclick = e => { if (e.target === fenetre) { fenetre.close(); return; }
      const b = e.target.closest('.or-fen-item'); if (!b) return;
      if (b.dataset.type === 'doc') { choix[groupe] = groupe === 'couverture' ? 'document' : 'q-document'; choix[groupe + '_doc'] = b.dataset.id; }
      else { choix[groupe] = groupe === 'couverture' ? 'autre' : 'q-autre'; choix[groupe + '_doc'] = ('img:' + (b.dataset.type === 'web' ? 'web:' : '') + b.dataset.id + ' | ' + b.dataset.titre).slice(0, 290); }
      fenetre.close(); C.redessiner(groupe); prevenir(groupe); C.sauver(groupe).catch(() => {}); };
    if (fenetre.showModal) fenetre.showModal(); else fenetre.setAttribute('open', '');
  };
  const nombre = n => ['', 'Un habillage', 'Deux habillages', 'Trois habillages', 'Quatre habillages', 'Cinq habillages'][n] || n + ' habillages';
  const corps = nom => {
    if (nom === 'titre') return `<p class="aide">Quelques propositions, ou le titre de votre choix.${opt.livre ? ' Vous pouvez aussi le réécrire sur la couverture, page 1, avec le petit crayon.' : ''}</p>
      <div class="or-titres" role="radiogroup" aria-label="Le titre">${P.titres.map(t => `<label class="or-titre ${choix.titre === t.id ? 'choisie' : ''}"><input type="radio" name="titre" value="${esc(t.id)}" ${choix.titre === t.id ? 'checked' : ''}>${t.reco ? RECO : ''}<b>${joli(t.titre)}</b>${t.sous_titre ? `<small>${joli(t.sous_titre)}</small>` : ''}${t.pourquoi ? `<span class="or-pq"><em>Pourquoi ce titre ?</em> ${joli(t.pourquoi)}</span>` : ''}</label>`).join('')}
        <label class="or-titre libre ${choix.titre.startsWith('libre:') ? 'choisie' : ''}"><input type="radio" name="titre" value="libre" ${choix.titre.startsWith('libre:') ? 'checked' : ''}><b>Votre titre</b><input type="text" id="ch-titre-libre" maxlength="120" aria-label="Votre titre" placeholder="Écrivez le titre que vous aimeriez" value="${esc(choix.titre.startsWith('libre:') ? choix.titre.slice(6) : '')}"><span class="rangee or-titre-ok-l"><button type="button" class="btn btn-2" data-titre-ok>Valider ce titre</button><span class="or-titre-msg" role="status"></span></span></label></div>`;
    if (nom === 'theme') return `<p class="aide">${nombre(P.themes.length)}, le même texte.</p>
      <div class="or-grille" role="radiogroup" aria-label="Le style du livre">${P.themes.map(t => carteChoix('theme', t, choix.theme === t.id)).join('') || '<p class="petit">Les styles arrivent bientôt.</p>'}</div>`;
    if (nom === 'couverture') return `<p class="aide">Un type de couverture ; « Autre chose » si vous avez votre idée ou votre document.</p>
      <div class="or-grille" role="radiogroup" aria-label="La couverture">${P.couvertures.map(t => carteChoix('couverture', t, choix.couverture === t.id)).join('') || '<p class="petit">Les couvertures arrivent bientôt.</p>'}</div>${docPicker('couverture', 'document')}`;
    if (nom === 'quatrieme') return `<p class="aide">L’image du dos du livre.</p>
      <div class="or-grille" role="radiogroup" aria-label="La quatrième de couverture">${P.quatriemes.map(t => carteChoix('quatrieme', t, choix.quatrieme === t.id)).join('') || '<p class="petit">Les quatrièmes arrivent bientôt.</p>'}</div>${docPicker('quatrieme', 'q-document')}`;
    if (nom === 'mot') return `<p class="aide">En tête du livre, quelques lignes signées de votre main. Écrivez-les si vous le souhaitez ; sinon, nous les écrivons à partir de ce que vous nous avez raconté, signées de votre prénom, et vous pourrez encore les changer en relisant le livre.</p>
      <p class="petit">Pour mettre un mot en gras, entourez-le de deux étoiles : **ainsi**.</p><label class="cache-visuel" for="ch-mot">Le mot d’ouverture</label><textarea id="ch-mot" data-champ="mot" rows="6" maxlength="3900" placeholder="Par exemple : Ma chère maman, voici l’histoire de ta famille…">${esc(choix.mot)}</textarea>`;
    if (nom === 'images') return `<p class="aide">${P.images.length ? 'Nous avons repéré ces images (cartes postales, lieux, époques). Cochez celles que vous voulez voir dans votre livre, ou ajoutez le lien d’une image trouvée ailleurs.' : 'Vous avez trouvé une image qui irait bien dans le livre ? Collez son lien ici.'}</p>
      ${P.images.length ? `<div class="or-images">${P.images.map(x => `<label class="or-image"><input type="checkbox" value="${esc(x.id)}" ${choix.images.includes(x.id) ? 'checked' : ''}>
        ${x.apercu ? `<img src="${esc(x.apercu)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="or-vign vide">Aperçu sur le site</span>'}
        <span><b>${esc(x.titre)}</b><small>${esc([x.lieu, x.epoque, x.source].filter(Boolean).join(' · '))}</small>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Voir l’image</a>` : ''}</span></label>`).join('')}</div>` : ''}
      <div class="or-lien"><label class="etiq" for="ch-url">Le lien d’une autre image</label><div class="rangee"><input id="ch-url" type="url" inputmode="url" placeholder="https://…"><button type="button" class="btn" data-ajurl>Ajouter</button></div><p class="msg-erreur" id="ch-url-err" role="alert"></p>
        <ul class="or-urls">${choix.images.filter(i => i.startsWith('http')).map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u.length > 70 ? u.slice(0, 70) + '…' : u)}</a> <button type="button" class="btn-lien" data-rurl="${esc(u)}">Retirer</button></li>`).join('')}</ul></div>
      <label class="or-prive"><input type="checkbox" id="ch-prive" ${choix.usage_prive ? 'checked' : ''}> Ces images sont pour notre livre de famille, à usage privé.</label>
      <p class="petit">Pourquoi cette case ? Certaines images trouvées en ligne ont des droits réservés ou mal établis : nous ne les imprimons que si le livre reste dans la famille.</p>`;
    if (nom === 'documents') return `<p class="aide">Photos, livret de famille, lettres, faire-part, papiers militaires : tout ce qui peut nourrir le livre. Pour nos recherches, une photo prise au téléphone suffit. Pour qu’un document soit reproduit dans le livre, envoyez-en un scan de bonne qualité (300 dpi ou plus).</p>
      <div class="or-depot"><button type="button" class="btn btn-1" data-deposer="document">Ajouter des documents</button><span class="note-ok ch-depot-etat" role="status"></span></div>
      <ul class="or-depots">${depots.map(d => `<li><span>${esc(d.nom)}</span><small>${esc({couverture: 'pour la couverture', quatrieme: 'pour la quatrième', document: 'document', photo: 'photo'}[d.usage] || '')}${d.complet ? '' : ' · envoi incomplet'}</small><button type="button" class="btn-lien" data-suppr-depot="${esc(d.id)}" aria-label="Retirer ${esc(d.nom)}">Retirer</button></li>`).join('')}</ul>`;
    if (nom === 'creuser') return `<p class="aide">Un ancêtre, un lieu, une légende ou une question qui vous tient à cœur : nous y consacrons du temps de recherche avant la prochaine version du livre.${opt.livre ? ' Pour une question sur une page précise, laissez plutôt un commentaire « À creuser » sur cette page.' : ''}</p>
      <label class="cache-visuel" for="ch-cre">À creuser</label><textarea id="ch-cre" data-champ="creuser" rows="4" maxlength="7900" placeholder="Par exemple : on dit que l’arrière-grand-père a été blessé à Verdun, est-ce vrai ?">${esc(choix.creuser)}</textarea>`;
    return '';
  };
  // 24/12/2026 (ticket 0032, Laurent : « ok ») : la famille du conjoint, au choix du client. Une case, jamais cochée d'avance, toujours
  // visible (pas de volet à ouvrir) ; rien ne s'affiche quand HQ n'a pas donné de prénom (P.conjoint, conjoint.py). Au premier jet
  // seulement, jamais au bon à tirer : elle demande une recherche, et la version suivante attend son résultat (retours_auto.py).
  const annexe = () => !(P.conjoint && P.conjoint.prenom) || (meta.livre || {}).etape !== 'premier_jet' ? '' : `<section class="ch-bloc" data-bloc="annexe"><div class="ch-fixe">
    <div class="ch-fixe-t"><label class="ch-cocher"><input type="checkbox" id="ch-annexe" aria-describedby="aide-annexe" ${choix.annexe_conjoint === true ? 'checked' : ''}><span class="ch-t">Ajouter la famille ${esc(P.conjoint.de || 'de ' + P.conjoint.prenom)}</span></label><span class="ch-ok" role="status"></span></div>
    <p class="aide" id="aide-annexe">À la fin du livre : son arbre, jusqu’à trois générations, et une page de récit.</p>
    <div class="ch-suite" ${choix.annexe_conjoint === true ? '' : 'hidden'}><label class="etiq" for="ch-annexe-note">Ses parents et grands-parents, si vous les connaissez</label>
      <textarea id="ch-annexe-note" data-champ="annexe_conjoint_note" rows="3" maxlength="1900" placeholder="Noms, dates, lieux : c’est notre point de départ.">${esc(choix.annexe_conjoint_note)}</textarea>
      <p class="petit">Nous cherchons d’abord : la prochaine version du livre peut attendre jusqu’à dix jours.</p></div></div></section>`;
  // Un bloc repliable : son nom, ce qui est choisi, l'état de l'enregistrement, puis le corps.
  C.bloc = (nom, o = {}) => nom === 'annexe' ? annexe() : `<section class="ch-bloc${o.situ ? ' ch-situ' : ''}" data-bloc="${nom}" data-auto><details ${o.ouvert ? 'open' : ''}>
    <summary><span class="ch-t">${esc(o.titre || NOMS_CHOIX[nom])}</span><span class="ch-val${C.repondu(nom) ? ' fait' : ''}${C.valeur(nom) === 'facultatif' ? ' fac' : ''}">${esc(C.valeur(nom))}</span><span class="ch-ok" role="status"></span><span class="ch-plie" aria-hidden="true"></span></summary>
    <div class="ch-corps">${o.situ ? `<p class="ch-ici">${esc(o.situ)}</p>` : ''}<div class="ch-int">${corps(nom)}</div></div></details></section>`;

  // ---------- dessin, vignettes, état
  const vignettes = new Map();
  const image = nom => { if (!vignettes.has(nom)) vignettes.set(nom, Promise.resolve().then(() => S.image(meta.id, nom)).catch(() => null)); return vignettes.get(nom); };
  const habiller = zone => zone.querySelectorAll('.or-vign[data-img]').forEach(async v => { const n = v.dataset.img; if (!n) return; const src = await image(n); if (src) v.style.backgroundImage = `url("${src}")`; });
  const blocs = nom => racine ? [...racine.querySelectorAll(`[data-bloc="${nom}"]`)] : [];
  const majValeur = nom => blocs(nom).forEach(b => { const v = b.querySelector('.ch-val'); if (v) { v.textContent = C.valeur(nom); v.classList.toggle('fac', C.valeur(nom) === 'facultatif'); v.classList.toggle('fait', C.repondu(nom)); } });
  C.redessiner = nom => { blocs(nom).forEach(b => { const z = b.querySelector('.ch-int'); if (z && b.hasAttribute('data-auto')) { z.innerHTML = corps(nom); habiller(z); } }); majValeur(nom); };
  C.etat = (nom, quoi) => blocs(nom).forEach(b => { const s = b.querySelector('.ch-ok'); if (!s) return;
    s.className = 'ch-ok' + (quoi === 'ok' ? ' ok' : quoi === 'err' ? ' err' : '');
    s.textContent = quoi === 'ok' ? 'Enregistré' : quoi === 'err' ? 'L’enregistrement n’a pas marché. Réessayez dans un instant.' : quoi === 'cours' ? 'Enregistrement…' : ''; });

  // ---------- enregistrement : tout le document « choix », bloc par bloc, sans grand bouton final
  const charge = () => {
    const x = {couverture_note: (choix.couverture_note || '').slice(0, 1900), quatrieme_note: (choix.quatrieme_note || '').slice(0, 1900), titre: (choix.titre || '').slice(0, 200), theme: choix.theme || '', couverture: choix.couverture || '', quatrieme: choix.quatrieme || '',
      images: choix.images.slice(0, 59), ambiance: (choix.ambiance || '').slice(0, 7900), mot: (choix.mot || '').slice(0, 3900), creuser: (choix.creuser || '').slice(0, 7900), usage_prive: !!choix.usage_prive};
    // le document authentique : les deux champs ne partent que s'ils servent (leur règle Firestore se déploie avant le code)
    const dc = docDe('couverture'), dq = docDe('quatrieme');
    if (dc) x.couverture_doc = String(dc.id).slice(0, 290);
    if (dq) x.quatrieme_doc = String(dq.id).slice(0, 290);
    // la famille du conjoint : vrai ou faux une fois la case touchée ; le texte ne part que s'il est rempli, et reste si l'on décoche
    if ('annexe_conjoint' in choix) x.annexe_conjoint = choix.annexe_conjoint === true;
    if (choix.annexe_conjoint_note.trim()) x.annexe_conjoint_note = choix.annexe_conjoint_note.slice(0, 1900);
    return x;
  };
  let file = Promise.resolve(), minuteur = null, enAttente = null;
  C.sauver = nom => {
    clearTimeout(minuteur); enAttente = null; C.etat(nom, 'cours');
    const p = file.then(() => S.enregistrerChoix(meta.id, U.email, charge()));
    file = p.catch(() => {});
    return p.then(() => { C.etat(nom, 'ok'); return true; }, e => { console.error(e); C.etat(nom, 'err'); throw e; });
  };
  const sauverPlusTard = nom => { clearTimeout(minuteur); enAttente = nom; C.etat(nom, 'cours'); minuteur = setTimeout(() => C.sauver(nom).catch(() => {}), 1200); };
  const vider = () => { if (enAttente) return C.sauver(enAttente).catch(() => {}); return Promise.resolve(); };
  // Fixer un champ depuis le livre (titre ou mot d'ouverture modifiés dans la page) : enregistre et redessine le bloc.
  C.definir = async (champ, valeur, nom = champ) => { choix[champ] = valeur; C.redessiner(nom); prevenir(champ); return C.sauver(nom); };

  // ---------- dépôts de fichiers
  async function deposer(files, usage) {
    const bloc = usage === 'document' ? 'documents' : usage;
    const dire = t => blocs(bloc).forEach(b => { const s = b.querySelector('.ch-depot-etat') || b.querySelector('.ch-ok'); if (s) { s.className = s.className.replace(/ (ok|err)\b/g, ''); s.textContent = t; } });
    let recus = 0;
    for (const [i, f] of files.entries()) {
      dire(`Envoi de ${f.name} (${i + 1}/${files.length})…`);
      try {
        // 01/11 : les documents doivent pouvoir être imprimés : on garde le fichier d'origine jusqu'à 20 Mo, sans le recompresser.
        // 02/11/2026 (audit UX, E4) : une photo HEIC (iPhone) est convertie en JPEG avant le dépôt, comme une image de 20 Mo ou plus :
        // le HEIC n'est lisible ni par le navigateur de l'administration ni par la chaîne d'impression. Si ce navigateur ne sait pas
        // le lire (Chrome ou Firefox hors Apple), on garde l'original plutôt que de perdre la photo.
        const heic = /^image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name), estImage = f.type.startsWith('image/') || heic;
        let data = null, nom = f.name, type = f.type || (heic ? 'image/heic' : '');
        if (estImage && (heic || f.size >= 20 * MO)) {
          try { data = await enJpeg(f, 5000); nom = f.name.replace(/\.\w+$/, '') + '.jpg'; type = 'image/jpeg'; } catch (e) { data = null; }
          if (!data && heic && f.size < 20 * MO) data = await enDataURL(f);
        } else if (f.size < 20 * MO && (estImage || f.type === 'application/pdf')) data = await enDataURL(f);
        if (!data) { dire(`${f.name} : format non pris en charge (photo ou PDF de moins de 20 Mo).`); continue; }
        const parts = []; for (let k = 0; k < data.length; k += MORCEAU) parts.push(data.slice(k, k + MORCEAU));
        if (parts.length > MAX_MORCEAUX) { dire(`${f.name} est trop lourd.`); continue; }
        const id = await S.deposer(meta.id, {nom: nom.slice(0, 190), type, taille: data.length, usage}, parts);
        depots.push({id, nom, usage, complet: true}); recus++;
        if (usage !== 'document') choix[usage] = usage === 'couverture' ? 'autre' : 'q-autre';
      } catch (e) { console.error(e); dire(`${f.name} : l’envoi n’a pas marché.`); return; }
    }
    if (!recus) return;
    C.redessiner(bloc); prevenir(bloc);
    if (usage !== 'document') { await C.sauver(bloc).catch(() => {}); C.redessiner('documents'); }
    dire('Merci, c’est bien arrivé.');
  }

  // ---------- branchement : une seule fois, sur l'élément qui contient tous les blocs
  C.attacher = el => {
    racine = el; habiller(el);
    const fic = document.createElement('input'); fic.type = 'file'; fic.hidden = true; fic.id = 'ch-fichier'; fic.setAttribute('aria-hidden', 'true'); fic.tabIndex = -1; el.append(fic);
    fic.onchange = () => { const fs = [...fic.files]; fic.value = ''; if (fs.length) deposer(fs, usageDepot); };
    const blocDe = t => { const b = t.closest('[data-bloc]'); return b && el.contains(b) ? b.dataset.bloc : null; };
    const cocher = nomRadio => el.querySelectorAll(`input[name="${nomRadio}"]`).forEach(x => { const c = x.closest('.or-carte, .or-titre'); if (c) c.classList.toggle('choisie', x.checked); });
    el.addEventListener('change', e => {
      const t = e.target, nom = blocDe(t); if (!nom) return;
      if (t.matches('input[type=radio]')) {
        const n = t.name;
        if (n === 'titre') { choix.titre = t.value === 'libre' ? 'libre:' + (el.querySelector('#ch-titre-libre') || {value: ''}).value.trim() : t.value; cocher('titre'); if (t.value === 'libre') { const i = el.querySelector('#ch-titre-libre'); if (i && !i.value) i.focus(); } }
        else if (n === 'couverture_doc' || n === 'quatrieme_doc') { choix[n] = t.value; cocher(n); }
        else if (n === 'couverture' || n === 'quatrieme') {
          const avant = !!docDe(n); choix[n] = t.value;
          if ((t.value === 'autre' || t.value === 'q-autre') && (P.documents.length || P.photos.length || P.images.length) && !(choix[n + '_doc'] || '').startsWith('img:')) setTimeout(() => ouvrirChoix(n), 50);   // 30/11 : la fenêtre s'ouvre au choix d'« Autre chose »
          if (avant || docDe(n)) { C.redessiner(n); const r = el.querySelector(`input[name="${n}"]:checked`); if (r) r.focus({preventScroll: true}); } else cocher(n);   // montrer ou cacher le choix du document
        } else if (n in choix) { choix[n] = t.value; cocher(n); } else return;
        majValeur(nom); prevenir(n); C.sauver(nom).catch(() => {});
      } else if (t.matches('.or-images input[type=checkbox]')) { choix.images = t.checked ? [...new Set([...choix.images, t.value])] : choix.images.filter(i => i !== t.value); majValeur(nom); C.sauver(nom).catch(() => {}); }
      else if (t.id === 'ch-prive') { choix.usage_prive = t.checked; C.sauver(nom).catch(() => {}); }
      else if (t.id === 'ch-annexe') { choix.annexe_conjoint = t.checked; const s = el.querySelector('[data-bloc="annexe"] .ch-suite'); if (s) s.hidden = !t.checked; prevenir('annexe_conjoint'); C.sauver(nom).catch(() => {}); }
    });
    el.addEventListener('input', e => {
      const t = e.target, nom = blocDe(t); if (!nom) return;
      if (t.id === 'ch-titre-libre') { const r = el.querySelector('input[name=titre][value=libre]'); if (r) r.checked = true; choix.titre = 'libre:' + t.value.trim(); cocher('titre'); majValeur('titre'); prevenir('titre'); sauverPlusTard('titre'); }
      else if (t.dataset.champ) { choix[t.dataset.champ] = t.value; majValeur(nom); prevenir(t.dataset.champ); sauverPlusTard(nom); }
    });
    el.addEventListener('focusout', e => { const t = e.target; if (t.id === 'ch-titre-libre' || (t.dataset && t.dataset.champ)) vider(); });
    el.addEventListener('click', e => {
      const t = e.target, nom = blocDe(t); if (!nom) return;
      // « Autre chose » : écrire son idée ou envoyer un document choisit la carte
      const autre = t.closest('.or-carte.autre'); if (autre && t.matches('textarea, button')) { const r = autre.querySelector('input[type=radio]'); if (r && !r.checked) { r.checked = true; choix[r.name] = r.value; cocher(r.name); majValeur(nom); C.sauver(nom).catch(() => {}); } }
      const ch = t.closest('[data-choisir]'); if (ch) { e.preventDefault(); ouvrirChoix(ch.dataset.choisir); return; }
      const dep = t.closest('[data-deposer]');
      if (dep) { e.preventDefault(); usageDepot = dep.dataset.deposer; fic.multiple = usageDepot === 'document'; fic.accept = usageDepot === 'document' ? 'image/*,.heic,.heif,application/pdf' : 'image/*,.heic,.heif'; fic.click(); return; }
      const sup = t.closest('[data-suppr-depot]');
      // 02/12/2026 (audit UX) : un document retiré est perdu (il faudrait le renvoyer) : second clic pour confirmer, comme pour un commentaire
      if (sup && !sup.dataset.ok) { sup.dataset.ok = 1; sup.textContent = 'Confirmer le retrait'; sup.classList.add('confirmer'); return; }
      if (sup) { sup.disabled = true; S.supprimerDepot(meta.id, sup.dataset.supprDepot).then(() => { depots = depots.filter(d => d.id !== sup.dataset.supprDepot); ['documents', 'couverture', 'quatrieme'].forEach(C.redessiner); }).catch(x => { console.error(x); sup.disabled = false; }); return; }
      if (t.closest('[data-ajurl]')) { const i = el.querySelector('#ch-url'), u = i.value.trim(), err = el.querySelector('#ch-url-err');
        if (!/^https?:\/\/\S+\.\S+/.test(u)) { if (err) err.textContent = 'Ce lien ne semble pas complet : il commence par https:// ou http://.'; i.focus(); return; }
        choix.images = [...new Set([...choix.images, u])]; C.redessiner('images'); C.sauver('images').catch(() => {}); return; }
      const ru = t.closest('[data-rurl]'); if (ru) { choix.images = choix.images.filter(i => i !== ru.dataset.rurl); C.redessiner('images'); C.sauver('images').catch(() => {}); }
    });
    // 06/12/2026 (Laurent : « il faudrait peut-être un bouton valider sur la case où on choisit son propre titre ») : enregistrement immédiat et confirmé
    el.addEventListener('click', e => { const b = e.target.closest('[data-titre-ok]'); if (!b) return; e.preventDefault(); e.stopPropagation();
      const i = el.querySelector('#ch-titre-libre'), msg = b.parentElement.querySelector('.or-titre-msg'), v = ((i && i.value) || '').trim();
      if (!v) { if (i) i.focus(); if (msg) msg.textContent = 'Écrivez d’abord votre titre.'; return; }
      const r = el.querySelector('input[name=titre][value=libre]'); if (r) r.checked = true;
      choix.titre = 'libre:' + v; cocher('titre'); majValeur('titre'); prevenir('titre'); clearTimeout(minuteur); enAttente = null;
      if (msg) msg.textContent = 'Enregistrement…';
      C.sauver('titre').then(() => { if (msg) msg.textContent = 'Titre enregistré. Il sera sur le livre à sa prochaine version.'; }).catch(() => { if (msg) msg.textContent = 'Ce n’est pas enregistré. Réessayez dans un instant.'; }); }, true);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'ch-url') { e.preventDefault(); const b = el.querySelector('[data-ajurl]'); if (b) b.click(); } if (e.key === 'Enter' && e.target.id === 'ch-titre-libre') { e.preventDefault(); vider(); } });
    addEventListener('pagehide', vider);
  };
  return C;
}

// L'administrateur voit ce que les clients ont choisi et déposé (replié), et peut ouvrir ou fermer les choix au client.
export async function blocRecus(meta, S, U) {
  const [cs, ds] = await Promise.all([S.tousChoix(meta.id).catch(() => []), S.mesDepots(meta.id, null).catch(() => [])]);
  const recus = cs.filter(c => c.email !== U.email);
  const ligne = (lib, v) => v ? `\n${lib} : ${esc(v)}` : '';
  return `<details class="or-recus" ${recus.length ? 'open' : ''}><summary>Choix reçus des clients (${recus.length}) · documents déposés (${ds.length})</summary>${recus.map(c => `<div class="note"><b>${esc(c.email)}</b> · titre ${esc(c.titre || '?')} · style ${esc(c.theme || '?')} · couverture ${esc(c.couverture || '?')}${c.couverture_doc ? ` (${esc(c.couverture_doc)})` : ''} · quatrième ${esc(c.quatrieme || '?')}${c.quatrieme_doc ? ` (${esc(c.quatrieme_doc)})` : ''} · ${(c.images || []).length} image(s)${c.usage_prive ? ' (usage privé confirmé)' : ''}${ligne('Idée pour la couverture', c.couverture_note)}${ligne('Idée pour la quatrième', c.quatrieme_note)}${ligne('Mot d’ouverture', c.mot)}${ligne('Ambiance', c.ambiance)}${ligne('À creuser', c.creuser)}${ligne('Famille du conjoint', c.annexe_conjoint === true ? 'demandée' + (c.annexe_conjoint_note ? ' ; ' + c.annexe_conjoint_note : '') : '')}</div>`).join('')}${ds.map(d => `<p class="petit">${esc(d.auteur)} : ${esc(d.nom)} (${esc(d.usage)})${d.complet ? '' : ' · incomplet'}</p>`).join('')}<p class="petit">HQ range les documents dans le dossier de la commande. Vous voyez les blocs comme le client ; vos propres choix ne comptent que si vous êtes lecteur du livre.</p></details>`;
}

// « Mon livre » quand le livre n'a pas encore de pages : les choix à la suite, sans le livre.
export async function ouvrirOrientation(el, meta, S, U, opt = {}) {
  el.innerHTML = '<div class="chargement">Chargement…</div>';
  const admin = !!opt.admin;
  const [C, recus] = await Promise.all([chargerChoix(meta, S, U, {livre: false}), admin ? blocRecus(meta, S, U).catch(() => '') : '']);
  const ordre = ['titre', 'theme', 'couverture', 'quatrieme', 'mot', 'images', 'documents', 'creuser'];
  const premier = ordre.slice(0, 4).find(n => !C.repondu(n));
  el.innerHTML = `<div class="orientation"><div class="or-int">
    <h1>Mon livre</h1>
    ${admin ? `<div class="bandeau-admin statique"><label><input type="checkbox" id="or-ouvert" ${meta.orientation ? 'checked' : ''}> Choix ouverts au client</label> <span class="petit">Ce livre n’a pas encore de pages publiées.</span></div>${recus}` : ''}
    ${C.dispo ? `<p class="or-chapo">Votre livre <b>${esc(meta.titre)}</b> se prépare. Dites-nous ici l’allure que vous lui voulez. Chaque réponse s’enregistre toute seule, et vous pouvez revenir la changer quand vous voulez.</p>
      <div class="ch-pile">${ordre.map(n => C.bloc(n, {ouvert: n === premier || ((n === 'titre' || n === 'theme') && !C.repondu(n))})).join('')}</div>
      <p class="petit ch-pied">Rien à valider ici : tout est enregistré au fur et à mesure. Nous vous écrivons dès que les premières pages sont prêtes à feuilleter.</p>`
      : `<p class="or-chapo">Votre livre <b>${esc(meta.titre)}</b> se prépare. Les propositions de titre, de style et de couverture arrivent bientôt : nous vous écrivons dès qu’elles sont prêtes.</p>`}
  </div></div>`;
  C.attacher(el.querySelector('.orientation'));
  const o = el.querySelector('#or-ouvert'); if (o) o.onchange = async e => { await S.ouvrirOrientationClient(meta.id, e.target.checked); meta.orientation = e.target.checked; };
  return C;
}
