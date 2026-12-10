/* Medición propia de laprimajusta.co (sin cookies de terceros ni datos personales).
   Registra visitas, inicio de conversación con el asesor IA y clics de contacto, con el origen de la visita
   (Google, LinkedIn, campañas con utm). Las solicitudes e inscripciones las registra el servidor del chat.
   Para sumar Google Analytics 4 o la etiqueta de LinkedIn, llene los identificadores de abajo. */
(function () {
  'use strict';
  var GA4_ID = 'G-RY0FK68E51';   // Google Analytics 4, propiedad LPJ Consultores (cuenta de amparate)
  var LINKEDIN_ID = '10235074';   // LinkedIn Insight Tag, cuenta publicitaria La Prima Justa (513956278)

  try { var mRef = location.search.match(/[?&]a=([a-z0-9]{3,24})(?:&|$)/i); if (mRef) localStorage.setItem('lpj_ref', JSON.stringify({ c: mRef[1].toLowerCase(), t: Date.now() })); } catch (e) { /* sin almacenamiento */ }

  var C = window.LPJ_CONFIG || {};
  if (!C.supabaseUrl || !C.supabaseKey || navigator.webdriver) return;
  if (/^(localhost|127\.)/.test(location.hostname)) return;

  function guardado(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
  var sesion = guardado('lpj_ses');
  if (!sesion) { sesion = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); guardado('lpj_ses', sesion); }

  // Origen: utm_source, o el sitio de donde viene, o "directo". Se conserva durante la visita.
  var origen = guardado('lpj_ori'), campana = guardado('lpj_cam');
  if (!origen) {
    var q = new URLSearchParams(location.search);
    var ref = ''; try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) { ref = ''; }
    if (ref === location.hostname.replace(/^www\./, '')) ref = '';
    var mapa = function (h) {
      if (!h) return 'directo';
      if (/google\./.test(h)) return 'google'; if (/bing\./.test(h)) return 'bing';
      if (/linkedin\.|lnkd\.in/.test(h)) return 'linkedin'; if (/facebook\.|fb\./.test(h)) return 'facebook';
      if (/instagram\./.test(h)) return 'instagram'; if (/whatsapp|wa\.me/.test(h)) return 'whatsapp';
      if (/t\.co$|twitter\.|x\.com/.test(h)) return 'x'; return h;
    };
    origen = (q.get('utm_source') || mapa(ref)).toLowerCase().slice(0, 80);
    campana = (q.get('utm_campaign') || '').slice(0, 80);
    guardado('lpj_ori', origen); guardado('lpj_cam', campana);
  }
  var dispositivo = window.innerWidth <= 900 ? 'movil' : 'computador';
  var pagina = (location.pathname.replace(/\/index\.html$/, '/') || '/').slice(0, 120);

  function enviar(tipo, detalle) {
    var fila = { sesion: sesion, tipo: tipo, pagina: pagina, origen: origen || null, campana: campana || null, dispositivo: dispositivo, detalle: detalle ? String(detalle).slice(0, 160) : null };
    try {
      fetch(C.supabaseUrl + '/rest/v1/eventos_web', { method: 'POST', keepalive: true,
        headers: { apikey: C.supabaseKey, authorization: 'Bearer ' + C.supabaseKey, 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify(fila) }).catch(function () {});
    } catch (e) { /* la medición nunca frena la página */ }
    if (window.gtag && GA4_ID) window.gtag('event', tipo, { detalle: detalle || '' });
  }
  // El chat manda estos datos al servidor para registrar solicitudes e inscripciones con su origen.
  window.LPJ_MEDICION = { enviar: enviar, datos: function () { return { sesion: sesion, origen: origen, campana: campana, dispositivo: dispositivo, pagina: pagina }; } };

  enviar('vista');

  // Primera conversación con el asesor IA
  var msgs = document.getElementById('pcMensajes'), conto = false;
  if (msgs && 'MutationObserver' in window) {
    new MutationObserver(function () { if (!conto && msgs.querySelector('.pc-user')) { conto = true; enviar('chat_inicio'); } }).observe(msgs, { childList: true });
  }

  // Clics de contacto y de productos del menú
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest('a,button'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (/wa\.me|whatsapp/.test(h)) enviar('clic_whatsapp');
    else if (/^tel:/.test(h)) enviar('clic_llamar');
    else if (/bookings\.|bookwithme/.test(h)) enviar('clic_agendar');
    else if (/soatmundial/.test(h)) enviar('clic_soat');
    else if (a.hasAttribute('data-chat')) enviar('clic_producto', a.textContent.trim());
    else if (a.classList.contains('hero-caso')) enviar('clic_producto', (a.querySelector('span') || a).textContent.trim());
  }, true);

  // Herramientas externas, solo si se llenan los identificadores
  function cargar(src) { var s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); }
  if (GA4_ID) {
    window.dataLayer = window.dataLayer || []; window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date()); // A Google solo va la página y las campañas (utm), nunca lo que la persona escribió (?q=) ni enlaces de acceso (#).
    var q = new URLSearchParams(location.search), limpio = new URLSearchParams();
    q.forEach(function (v, k) { if (/^utm_|^gclid$|^li_fat_id$/.test(k)) limpio.set(k, v); });
    var pagina = location.origin + location.pathname + (String(limpio) ? '?' + limpio : '');
    window.gtag('config', GA4_ID, { anonymize_ip: true, page_location: pagina });
    cargar('https://www.googletagmanager.com/gtag/js?id=' + GA4_ID);
  }
  // LinkedIn solo en las páginas informativas (acuerdo de LinkedIn: nada en páginas que recogen datos sensibles).
  var informativa = /^\/(index\.html)?$|^\/seguros\/|^\/quienes-somos\.html$|^\/aliados\.html$/.test(location.pathname);
  if (LINKEDIN_ID && informativa) {
    window._linkedin_partner_id = LINKEDIN_ID;
    window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || []; window._linkedin_data_partner_ids.push(LINKEDIN_ID);
    cargar('https://snap.licdn.com/li.lms-analytics/insight.min.js');
  }
})();
