// Vos Racines : orienter le livre, du premier jet au bon à tirer (30/10/2026, demande de Laurent).
// Le client choisit le style, la couverture et la quatrième, dépose ses documents, choisit des images, dit l'ambiance voulue
// et ce qu'il aimerait qu'on creuse. Pas de relecture fine ici : elle vient avec le bon à tirer.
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

export async function ouvrirOrientation(el, meta, S, U, opt = {}) {
  el.innerHTML = '<div class="chargement">Chargement…</div>';
  const [prop, choix0, depots0] = await Promise.all([S.proposition(meta.id).catch(() => null), S.choix(meta.id, U.email).catch(() => null), S.mesDepots(meta.id, U.email).catch(() => [])]);
  const P = prop || {themes: [], couvertures: [], quatriemes: [], images: []};
  let choix = {couverture_note: '', quatrieme_note: '', titre: '', theme: '', couverture: '', quatrieme: '', images: [], ambiance: '', creuser: '', mot: '', usage_prive: false, ...(choix0 || {})};
  P.titres = P.titres || [];
  const RECO = '<span class="or-reco">Notre recommandation</span>';
  let depots = depots0 || [];
  const img = async nom => { try { return await S.image(meta.id, nom); } catch (e) { return null; } };

  const carteAutre = (groupe, x, sel) => { const champ = groupe === 'couverture' ? 'couverture_note' : 'quatrieme_note'; const d = depots.filter(z => z.usage === groupe);
    return `<label class="or-carte autre ${sel ? 'choisie' : ''}"><input type="radio" name="${groupe}" value="${esc(x.id)}" ${sel ? 'checked' : ''}>
      <span class="or-nom"><b>${esc(x.titre)}</b><small>${esc(x.desc || '')}</small>
      <textarea data-note="${champ}" rows="3" placeholder="Votre idée…">${esc(choix[champ] || '')}</textarea>
      <button type="button" class="btn" data-deposer="${groupe}">${d.length ? 'Envoyer un autre document' : 'Envoyer un document'}</button>${d.length ? `<small>Reçu : ${esc(d[d.length - 1].nom)}</small>` : ''}</span></label>`; };
  const carteChoix = (groupe, x, sel) => x.autre ? carteAutre(groupe, x, sel) : `<label class="or-carte ${sel ? 'choisie' : ''}"><input type="radio" name="${groupe}" value="${esc(x.id)}" ${sel ? 'checked' : ''}>
    <span class="or-vign" data-img="${esc(x.img || (x.apercus || [])[0] || '')}"></span>${x.reco ? RECO : ''}<span class="or-nom"><b>${esc(x.nom || x.titre)}</b>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</span></label>`;
  const persoCarte = (groupe) => {
    const d = depots.filter(z => z.usage === groupe); const id = d.length ? 'perso:' + d[d.length - 1].id : '';
    return `<label class="or-carte perso ${choix[groupe] && choix[groupe].startsWith('perso:') ? 'choisie' : ''}"><input type="radio" name="${groupe}" value="${esc(id)}" ${choix[groupe] && choix[groupe].startsWith('perso:') ? 'checked' : ''} ${id ? '' : 'disabled'}>
      <span class="or-vign vide">${d.length ? esc(d[d.length - 1].nom) : 'Votre photo'}</span><span class="or-nom"><b>Votre photo</b><small><button type="button" class="btn-lien" data-deposer="${groupe}">${d.length ? 'Choisir une autre photo' : 'Choisir une photo'}</button></small></span></label>`;
  };

  // 28/11/2026 (Laurent : « pouvoir choisir le document authentique en question ») : quand la couverture ou la quatrième est
  // « Un document authentique », on choisit lequel parmi les actes reproduits dans le livre.
  const docPicker = (groupe, idDoc) => {
    const docs = P.documents || [], champ = groupe + '_doc';
    if (!docs.length || choix[groupe] !== idDoc) return '';
    const sel = choix[champ] && docs.some(d => d.id === choix[champ]) ? choix[champ] : docs[0].id;
    return `<div class="or-docs"><p class="aide"><b>Quel document ?</b> Les actes reproduits dans le livre.</p><div class="or-grille">${docs.map(d => `<label class="or-carte ${d.id === sel ? 'choisie' : ''}"><input type="radio" name="${champ}" value="${esc(d.id)}" ${d.id === sel ? 'checked' : ''}><span class="or-vign" data-img="${esc(d.img)}"></span><span class="or-nom"><b>${esc(d.titre)}</b></span></label>`).join('')}</div></div>`;
  };
  function rendre() {
    el.innerHTML = `<div class="orientation"><div class="or-int">
      <h1>Orienter votre livre</h1>
      <p class="or-chapo">Voici le premier jet de <b>${esc(meta.titre)}</b>. Commentez-le : nous en tirons une nouvelle version, le bon à tirer, que vous relirez et pourrez encore faire corriger avant de le valider pour l’impression. Dites-nous ici l’allure et l’ambiance que vous voulez ; inutile de relire mot à mot, la relecture fine viendra avec le bon à tirer.</p>
      ${meta.livre ? `<div class="or-feuilleter"><div><b>Feuilletez le premier jet et commentez-le</b><p>Toutes les pages du livre, comme ouvert devant vous. Sélectionnez une phrase ou touchez une image, et laissez votre remarque juste à côté.</p></div><button class="btn btn-1" data-feuilleter>Feuilleter et commenter</button></div>` : ''}
      <ol class="or-etapes">
      <li><h2>Le titre</h2><p class="aide">Quelques propositions, ou le titre de votre choix.</p>
        <div class="or-titres">${P.titres.map(t => `<label class="or-titre ${choix.titre === t.id ? 'choisie' : ''}"><input type="radio" name="titre" value="${esc(t.id)}" ${choix.titre === t.id ? 'checked' : ''}>${t.reco ? RECO : ''}<b>${esc(t.titre)}</b>${t.sous_titre ? `<small>${esc(t.sous_titre)}</small>` : ''}${t.pourquoi ? `<span class="or-pq"><em>Pourquoi ce titre ?</em> ${esc(t.pourquoi)}</span>` : ''}</label>`).join('')}
          <label class="or-titre libre ${choix.titre.startsWith('libre:') ? 'choisie' : ''}"><input type="radio" name="titre" value="libre" ${choix.titre.startsWith('libre:') ? 'checked' : ''}><b>Votre titre</b><input type="text" id="or-titre-libre" maxlength="120" placeholder="Écrivez le titre que vous aimeriez" value="${esc(choix.titre.startsWith('libre:') ? choix.titre.slice(6) : '')}"></label></div></li>
      <li><h2>Le style du livre</h2><p class="aide">${['', 'Un habillage', 'Deux habillages', 'Trois habillages', 'Quatre habillages', 'Cinq habillages'][P.themes.length] || P.themes.length + ' habillages'}, le même texte.</p>
        <div class="or-grille">${P.themes.map(t => carteChoix('theme', t, choix.theme === t.id)).join('') || '<p class="petit">Les styles arrivent bientôt.</p>'}</div></li>
      <li><h2>La couverture</h2><p class="aide">Un type de couverture ; « Autre chose » si vous avez votre idée ou votre document.</p>
        <div class="or-grille">${P.couvertures.map(t => carteChoix('couverture', t, choix.couverture === t.id)).join('')}</div>${docPicker('couverture', 'document')}</li>
      <li><h2>La quatrième de couverture</h2><p class="aide">L’image du dos du livre.</p>
        <div class="or-grille">${P.quatriemes.map(t => carteChoix('quatrieme', t, choix.quatrieme === t.id)).join('')}</div>${docPicker('quatrieme', 'q-document')}</li>
      <li><h2>Vos documents de famille</h2><p class="aide">Photos, livret de famille, lettres, faire-part, papiers militaires : tout ce qui peut nourrir le livre. Pour qu’un document puisse être reproduit dans le livre, envoyez-en un scan de bonne qualité (300 dpi ou plus), pas une photo prise au téléphone.</p>
        <div class="or-depot"><button type="button" class="btn btn-1" data-deposer="document">Ajouter des documents</button><span class="note-ok" id="or-etat" role="status"></span></div>
        <ul class="or-depots">${depots.map(d => `<li><span>${esc(d.nom)}</span><small>${esc({couverture: 'pour la couverture', quatrieme: 'pour la quatrième', document: 'document', photo: 'photo'}[d.usage] || '')}${d.complet ? '' : ' · envoi incomplet'}</small><button type="button" class="btn-lien" data-suppr="${esc(d.id)}">Retirer</button></li>`).join('')}</ul></li>
      <li><h2>Des images pour illustrer</h2><p class="aide">Nous avons repéré ces images (cartes postales, lieux, époques). Cochez celles que vous voulez voir dans votre livre, ou ajoutez le lien d’une image trouvée ailleurs.</p>
        <div class="or-images">${P.images.map(x => `<label class="or-image"><input type="checkbox" value="${esc(x.id)}" ${choix.images.includes(x.id) ? 'checked' : ''}>
          ${x.apercu ? `<img src="${esc(x.apercu)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="or-vign vide">Aperçu sur le site</span>'}
          <span><b>${esc(x.titre)}</b><small>${esc([x.lieu, x.epoque, x.source].filter(Boolean).join(' · '))}</small>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Voir l’image</a>` : ''}</span></label>`).join('') || '<p class="petit">La sélection d’images arrive bientôt.</p>'}</div>
        <div class="or-lien"><label class="etiq" for="or-url">Le lien d’une autre image</label><div class="rangee"><input id="or-url" type="url" placeholder="https://…"><button type="button" class="btn" data-ajurl>Ajouter</button></div>
          <ul class="or-urls">${choix.images.filter(i => i.startsWith('http')).map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u.length > 70 ? u.slice(0, 70) + '…' : u)}</a> <button type="button" class="btn-lien" data-rurl="${esc(u)}">Retirer</button></li>`).join('')}</ul></div>
        <label class="or-prive"><input type="checkbox" id="or-prive" ${choix.usage_prive ? 'checked' : ''}> Ces images sont pour notre livre de famille, à usage privé.</label></li>
      <li><h2>Le mot d’ouverture</h2><p class="aide">En tête du livre, quelques lignes signées de votre main. Écrivez-les si vous le souhaitez ; sinon, nous l’écrivons à partir de ce que vous nous avez raconté, signé de votre prénom, et vous pourrez encore le changer au bon à tirer.</p>
        <label class="cache-visuel" for="or-mot">Le mot d’ouverture</label><textarea id="or-mot" rows="6" placeholder="Par exemple : Ma chère maman, voici l’histoire de ta famille…">${esc(choix.mot)}</textarea></li>
      <li><h2>L’ambiance</h2><p class="aide">Le ton, ce qui vous plaît, ce qui vous manque, ce que vous voudriez voir plus ou moins.</p>
        <label class="cache-visuel" for="or-amb">L’ambiance</label><textarea id="or-amb" rows="5" placeholder="Par exemple : plus de photos de famille, un ton plus léger, moins de dates…">${esc(choix.ambiance)}</textarea></li>
      <li><h2>À creuser</h2><p class="aide">Un ancêtre, un lieu, une légende ou une question qui vous tient à cœur : nous y consacrons du temps de recherche avant le bon à tirer.</p>
        <label class="cache-visuel" for="or-cre">À creuser</label><textarea id="or-cre" rows="4" placeholder="Par exemple : on dit que l’arrière-grand-père a été blessé à Verdun, est-ce vrai ?">${esc(choix.creuser)}</textarea></li>
      </ol>
      <div class="or-pied"><button class="btn btn-1" data-enreg>Enregistrer mes choix</button><span class="note-ok" id="or-ok" role="status"></span>
        <p class="petit">Vos choix restent modifiables. Nous vous écrivons quand le bon à tirer est prêt à relire.</p></div>
      <input type="file" id="or-fichier" hidden multiple accept="image/*,.heic,.heif,application/pdf"></div></div>`;
    el.querySelectorAll('.or-vign[data-img]').forEach(async v => { const n = v.dataset.img; if (!n) return; const src = await img(n); if (src) v.style.backgroundImage = `url("${src}")`; });
    brancher();
  }

  let usageDepot = 'document';
  function brancher() {
    el.querySelectorAll('input[type=radio]').forEach(r => r.onchange = () => {
      choix[r.name] = r.name === 'titre' && r.value === 'libre' ? 'libre:' + el.querySelector('#or-titre-libre').value.trim() : r.value;
      if ((r.name === 'couverture' && (r.value === 'document' || el.querySelector('.or-docs input[name=couverture_doc]'))) || (r.name === 'quatrieme' && (r.value === 'q-document' || el.querySelector('.or-docs input[name=quatrieme_doc]')))) { sauver(true); return; }   // 28/11 : montrer ou cacher le choix du document
      el.querySelectorAll(`input[name=${r.name}]`).forEach(x => x.closest('.or-carte, .or-titre').classList.toggle('choisie', x.checked)); sauver(); });
    const tl = el.querySelector('#or-titre-libre');
    tl.oninput = () => { const r = el.querySelector('input[name=titre][value=libre]'); r.checked = true; choix.titre = 'libre:' + tl.value.trim(); el.querySelectorAll('input[name=titre]').forEach(x => x.closest('.or-titre').classList.toggle('choisie', x.checked)); sauverPlusTard(); };
    el.querySelectorAll('.or-images input').forEach(c => c.onchange = () => { choix.images = c.checked ? [...new Set([...choix.images, c.value])] : choix.images.filter(i => i !== c.value); sauver(); });
    el.querySelector('#or-prive').onchange = e => { choix.usage_prive = e.target.checked; sauver(); };
    el.querySelector('[data-ajurl]').onclick = () => { const u = el.querySelector('#or-url').value.trim(); if (!/^https?:\/\//.test(u)) return el.querySelector('#or-url').focus(); choix.images = [...new Set([...choix.images, u])]; sauver(true); };
    el.querySelectorAll('[data-rurl]').forEach(b => b.onclick = () => { choix.images = choix.images.filter(i => i !== b.dataset.rurl); sauver(true); });
    el.querySelectorAll('textarea').forEach(t => t.oninput = () => { choix[t.dataset.note || (t.id === 'or-amb' ? 'ambiance' : t.id === 'or-mot' ? 'mot' : 'creuser')] = t.value; sauverPlusTard(); });
    el.querySelectorAll('.or-carte.autre textarea, .or-carte.autre button').forEach(x => x.addEventListener('click', e => { const r = x.closest('label').querySelector('input[type=radio]'); if (!r.checked) { r.checked = true; r.dispatchEvent(new Event('change')); } }));
    el.querySelector('[data-enreg]').onclick = () => sauver(false, true);
    const fic = el.querySelector('#or-fichier');
    el.querySelectorAll('[data-deposer]').forEach(b => b.onclick = e => { e.preventDefault(); usageDepot = b.dataset.deposer; fic.multiple = usageDepot === 'document'; fic.accept = usageDepot === 'document' ? 'image/*,.heic,.heif,application/pdf' : 'image/*,.heic,.heif'; fic.click(); });
    fic.onchange = () => deposer([...fic.files]);
    el.querySelectorAll('[data-suppr]').forEach(b => b.onclick = async () => { await S.supprimerDepot(meta.id, b.dataset.suppr); depots = depots.filter(d => d.id !== b.dataset.suppr); rendre(); });
    const f = el.querySelector('[data-feuilleter]'); if (f && opt.feuilleter) f.onclick = opt.feuilleter;
  }

  let minuteur = null;
  const sauverPlusTard = () => { clearTimeout(minuteur); minuteur = setTimeout(() => sauver(), 1500); };
  async function sauver(redessiner = false, signaler = false) {
    clearTimeout(minuteur);
    const ok = el.querySelector('#or-ok');
    try {
      await S.enregistrerChoix(meta.id, U.email, {couverture_note: (choix.couverture_note || '').slice(0, 1900), quatrieme_note: (choix.quatrieme_note || '').slice(0, 1900), titre: (choix.titre || '').slice(0, 200), theme: choix.theme || '', couverture: choix.couverture || '', quatrieme: choix.quatrieme || '', images: choix.images.slice(0, 59), ambiance: (choix.ambiance || '').slice(0, 7900), mot: (choix.mot || '').slice(0, 3900), creuser: (choix.creuser || '').slice(0, 7900), usage_prive: !!choix.usage_prive, couverture_doc: (choix.couverture === 'document' ? choix.couverture_doc || (P.documents || [])[0]?.id || '' : '').slice(0, 200), quatrieme_doc: (choix.quatrieme === 'q-document' ? choix.quatrieme_doc || (P.documents || [])[0]?.id || '' : '').slice(0, 200)});
      if (ok) { ok.textContent = signaler ? 'Vos choix sont enregistrés. Merci !' : 'Enregistré'; setTimeout(() => { if (ok) ok.textContent = ''; }, 2500); }
    } catch (e) { console.error(e); if (ok) ok.textContent = 'L’enregistrement n’a pas marché. Réessayez dans un instant.'; }
    if (redessiner) rendre();
  }

  async function deposer(files) {
    const etat = el.querySelector('#or-etat'); const usage = usageDepot;
    for (const [i, f] of files.entries()) {
      etat.textContent = `Envoi de ${f.name} (${i + 1}/${files.length})…`;
      try {
        // 01/11 : les documents doivent pouvoir être imprimés : on garde le fichier d'origine jusqu'à 20 Mo, sans le recompresser.
        // 02/11/2026 (audit UX, E4) : une photo HEIC (iPhone) est convertie en JPEG avant le dépôt, comme une image de 20 Mo ou plus :
        // le HEIC n'est lisible ni par le navigateur de l'administration ni par la chaîne d'impression. Si ce navigateur ne sait pas
        // le lire (Chrome ou Firefox hors Apple), on garde l'original plutôt que de perdre la photo.
        const heic = /^image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name), image = f.type.startsWith('image/') || heic;
        let data = null, nom = f.name, type = f.type || (heic ? 'image/heic' : '');
        if (image && (heic || f.size >= 20 * MO)) {
          try { data = await enJpeg(f, 5000); nom = f.name.replace(/\.\w+$/, '') + '.jpg'; type = 'image/jpeg'; } catch (e) { data = null; }
          if (!data && heic && f.size < 20 * MO) data = await enDataURL(f);
        } else if (f.size < 20 * MO && (image || f.type === 'application/pdf')) data = await enDataURL(f);
        if (!data) { etat.textContent = `${f.name} : format non pris en charge (photo ou PDF de moins de 20 Mo).`; continue; }
        const parts = []; for (let k = 0; k < data.length; k += MORCEAU) parts.push(data.slice(k, k + MORCEAU));
        if (parts.length > MAX_MORCEAUX) { etat.textContent = `${f.name} est trop lourd.`; continue; }
        const id = await S.deposer(meta.id, {nom: nom.slice(0, 190), type, taille: data.length, usage}, parts);
        depots.push({id, nom, usage, complet: true});
        if (usage !== 'document') choix[usage] = usage === 'couverture' ? 'autre' : 'q-autre';
      } catch (e) { console.error(e); etat.textContent = `${f.name} : l’envoi n’a pas marché.`; return; }
    }
    if (usage !== 'document') await sauver();
    rendre(); const e2 = el.querySelector('#or-etat'); if (e2) e2.textContent = 'Merci, c’est bien arrivé.';
  }
  rendre();
}
