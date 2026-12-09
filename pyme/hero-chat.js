/* Vista previa: el titular se recoge cuando la persona empieza a conversar, para dar espacio al chat. */
(function () {
  'use strict';
  var sec = document.querySelector('.pyme-sec'), msgs = document.getElementById('pcMensajes');
  var rei = document.getElementById('pcReiniciar');
  if (!sec || !msgs) return;
  if (rei) rei.textContent = 'Nueva conversación';
  var antes = false;
  function revisar() {
    var ahora = !!msgs.querySelector('.pc-user');
    sec.classList.toggle('conversando', ahora);
    if (ahora && !antes) {
      var y = sec.getBoundingClientRect().top + window.scrollY;
      if (window.scrollY > y + 40) window.scrollTo({ top: y, behavior: 'smooth' });
    }
    antes = ahora;
  }
  new MutationObserver(revisar).observe(msgs, { childList: true });
  revisar();

  // Preguntas por rol: al tocar una, se escribe en el chat y se envía.
  var casos = document.getElementById('heroCasos'), input = document.getElementById('pcInput'), form = document.getElementById('pcForm');
  if (casos && input && form) casos.addEventListener('click', function (ev) {
    var b = ev.target.closest('.hero-caso');
    if (!b) return;
    input.value = b.getAttribute('data-q');
    if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  // Invitación a asesores: botón bajo el chat y enlace directo (laprimajusta.co/?aliado o #aliados).
  function preguntar(q) {
    if (!input || !form || !q) return;
    input.value = q;
    if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true }));
  }
  var ali = document.querySelector('.hero-aliado-btn');
  if (ali) ali.addEventListener('click', function () { preguntar(ali.getAttribute('data-q')); });
  // Enlace con pregunta: laprimajusta.co/?q=... (lo usan las páginas de producto)
  var qInicial = new URLSearchParams(location.search).get('q');
  if (qInicial) {
    window.addEventListener('load', function () { setTimeout(function () { if (!msgs.querySelector('.pc-user')) preguntar(qInicial.slice(0, 300)); }, 700); });
  }
  // Enlace directo para radicar una PQR: laprimajusta.co/?pqr
  if (/[?&]pqr\b/.test(location.search)) {
    window.addEventListener('load', function () { setTimeout(function () { if (!msgs.querySelector('.pc-user')) preguntar('Quiero radicar una PQR (petición, queja, reclamo o felicitación).'); }, 700); });
  }
  if (ali && (/[?&]aliados?\b/.test(location.search) || /^#aliados?$/.test(location.hash))) {
    window.addEventListener('load', function () { setTimeout(function () { if (!msgs.querySelector('.pc-user')) preguntar(ali.getAttribute('data-q')); }, 700); });
  }

  // Atajos de solicitudes dentro del panel: cualquier trámite a un toque, según quién escribe.
  var chat = document.querySelector('.pyme-chat');
  if (chat && form && !document.getElementById('pcAtajos')) {
    var GENERAL = [['Cotizar un seguro', 'Quiero cotizar un seguro.'], ['Revisar mi póliza actual', 'Quiero revisar y mejorar una póliza que ya tengo.'], ['Reportar un siniestro', 'Necesito reportar un siniestro.'],
      ['Pedir un certificado', 'Necesito un certificado de mi póliza.'], ['Modificar mi póliza', 'Quiero modificar mi póliza, por ejemplo incluir o excluir algo, cambiar el valor asegurado, el beneficiario o mis datos.'], ['Pagar o consultar cuotas', 'Tengo una pregunta sobre el pago de mi póliza.'], ['Hablar con un asesor', 'Quiero hablar con un asesor humano.']];
    var ALIADO = [['Valor estimado', 'Necesito un valor estimado para un cliente.'], ['Cotización formal', 'Quiero pedir una cotización formal para un cliente.'], ['Mis negocios', 'Muéstrame mis negocios y los seguimientos de hoy.'],
      ['Mi rendimiento', '¿Cómo va mi rendimiento y mi cupo de cotizaciones?'], ['Documentos de un cliente', 'Necesito los documentos de la póliza de un cliente.'], ['Siniestro de un cliente', 'Un cliente mío tuvo un siniestro.'], ['Aprender', 'Quiero aprender. Dame la siguiente lección de la escuela de asesores.']];
    var EQUIPO = [['Buscar cliente', 'Busca el cliente '], ['Pagos pendientes', '¿Qué pagos pendientes hay esta semana?'], ['Pólizas por vencer', '¿Qué pólizas vencen en los próximos 30 días?'],
      ['Documentos', 'Necesito los documentos de la póliza de '], ['Resumen del día', 'Dame el resumen general de hoy.']];
    var barra = document.createElement('div');
    barra.className = 'pc-atajos'; barra.id = 'pcAtajos'; barra.setAttribute('role', 'toolbar'); barra.setAttribute('aria-label', 'Solicitudes frecuentes');
    function pintar(lista) {
      barra.innerHTML = '';
      lista.forEach(function (a) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = a[0];
        b.addEventListener('click', function () {
          if (/ $/.test(a[1])) { input.value = a[1]; input.focus(); return; } // necesita un dato: lo completa la persona
          if (a[0] === 'Cotizar un seguro' && window.LPJCotizar && window.LPJCotizar()) return; // menú de ramos (empresa o personas)
          preguntar(a[1]);
        });
        barra.appendChild(b);
      });
    }
    pintar(GENERAL);
    chat.insertBefore(barra, form);
    if (window.LPJ && LPJ.configurado && LPJ.usuario) {
      LPJ.usuario().then(function (u) {
        if (!u) return;
        return LPJ.esAsesor().then(function (eq) {
          if (eq) return pintar(EQUIPO);
          return LPJ.esAliado().then(function (al) { if (al) pintar(ALIADO); });
        });
      }).catch(function () {});
    }
  }

  // Productos del menú (barra y menú lateral): abren el chat con el producto ya elegido.
  document.addEventListener('click', function (ev) {
    var l = ev.target.closest('[data-chat]');
    if (!l) return;
    ev.preventDefault();
    if (typeof window.closeMenu === 'function') { try { window.closeMenu(); } catch (e) {} }
    var md = l.closest('.megadrop'); if (md) { md.style.display = 'none'; setTimeout(function () { md.style.display = ''; }, 400); }
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(function () { preguntar(l.getAttribute('data-chat')); }, 350);
  });
})();
