// 03/12/2026 (Laurent : « est-ce qu'on mesure bien tout le parcours de chaque utilisateur ? ») : mesure du parcours avec PostHog,
// organisation « Vos racines », région Union européenne. Sans cookie (cookieless_mode « always » : compte des visiteurs par empreinte
// serveur, rien n'est déposé dans le navigateur), adresse IP non conservée (réglage du projet), aucun enregistrement de session.
// L'administrateur n'est jamais compté (vr-admin, posé par l'espace). window.vrMesure(nom, propriétés) pour les événements du parcours.
(function () {
  window.vrMesure = function () {};
  try {
    if (navigator.webdriver || /bot|crawl|spider|slurp|preview|headless|lighthouse/i.test(navigator.userAgent)) return;
    if (/^(localhost|127\.|192\.168\.)/.test(location.hostname) || location.protocol === 'file:') return;
    try { if (window.localStorage.getItem('vr-admin')) return; } catch (e) {}
    if (/[?&]partage=/.test(location.search)) return;   // 26/12/2026 : rien sur le proche qui ouvre un lien de partage, et l'adresse du lien ne part pas chez PostHog
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session identify setPersonProperties reset get_distinct_id get_session_id opt_in_capturing opt_out_capturing has_opted_out_capturing set_config debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
    window.posthog.init('phc_B4Vz8AHjX68XubUhs95dwjYzgPHNMtsqKsSHzjqHA6qC', {
      api_host: 'https://eu.i.posthog.com', ui_host: 'https://eu.posthog.com',
      cookieless_mode: 'always', persistence: 'memory', person_profiles: 'never',
      disable_session_recording: true, autocapture: true, capture_pageview: 'history_change', capture_pageleave: true
    });
    var q = new URLSearchParams(location.search), src = q.get('f') || q.get('utm_source');
    if (src) window.posthog.register({source: String(src).toLowerCase().slice(0, 40)});
    window.vrMesure = function (nom, props) { try { window.posthog.capture(nom, props || {}); } catch (e) {} };
  } catch (e) {}
})();
