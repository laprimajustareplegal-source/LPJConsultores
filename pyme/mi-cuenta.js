/* Portal del cliente — LPJ */
(function () {
  'use strict';
  var C = window.LPJ_CONFIG || {};
  var L = window.LPJ;
  var E = L.escapar;
  var usuario = null, perfil = null, solicitudes = [], saliendo = false, errorCarga = '';
  var NOTICIAS_ALIADOS = false;   // noticias apagadas por ahora en el portal del aliado (15/12/2026); true para mostrarlas
  var acadOmitida = false;   // el aliado eligió no hacer la Academia (ya sabe de seguros)
  var esAliado = false, esEquipo = false, clienteDocs = '', esLevelup = false, clienteDocsNombre = '';
  var VER_NIVELES = false;   // dic 2026: aliados nuevos con 60 % fijo; la escala por niveles está en pausa y no se muestra   // esLevelup: aliado que ya trabajaba con LPJ (comisión fija; no ve escala ni comisiones estimadas)   // aliado: trae negocios de sus clientes; clienteDocs = NIT elegido en Documentos

  function $(id) { return document.getElementById(id); }
  function ver(id, si) { $(id).classList.toggle('oculto', !si); }
  function mensaje(form, texto, ok) {
    var m = form.querySelector('.msg');
    m.textContent = texto || '';
    m.className = 'msg' + (texto ? (ok ? ' ok' : ' err') : '');
  }
  function correoValido(c) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c); }

  var SIGUIENTE = {
    recibida: ['Recibimos su solicitud', 'Su asesor la revisará y le enviará la cotización en máximo 24 horas hábiles. Si tiene su póliza actual o algún documento que ayude, súbalo aquí.'],
    en_analisis: ['Estamos analizando su solicitud', 'Su asesor está revisando sus riesgos y cotizando con las aseguradoras. Aquí verá la cotización cuando esté lista.'],
    cotizada: ['Su cotización está lista', 'Revísela en Documentos. Si está de acuerdo, solicite la emisión indicando la opción que eligió. Si quiere cambios (coberturas, límites, lo que pida un contrato), pida ajustes.'],
    ajustes_solicitados: ['Estamos ajustando su cotización', 'Su asesor está aplicando los cambios que pidió. Aquí verá la cotización ajustada cuando esté lista.'],
    emision_solicitada: ['Recibimos su solicitud de emisión', 'Su asesor le enviará el formulario SARLAFT de la aseguradora elegida. Cuando lo diligencie, súbalo aquí con "Subir documentos" y el tipo "Formulario SARLAFT".'],
    en_emision: ['Estamos emitiendo su póliza', 'La aseguradora está expidiendo la póliza. Aquí verá la información de pago en cuanto esté lista.'],
    pago_pendiente: ['Su póliza está lista para pago', 'Pague con el link o la referencia que aparece arriba y luego repórtelo aquí.'],
    pago_reportado: ['Pago reportado', 'Estamos confirmando su pago con la aseguradora. Cuando quede confirmado, su póliza aparecerá como vigente.'],
    vigente: ['Su póliza está vigente', 'La encuentra en la pestaña Pólizas. Si necesita una modificación o tiene un siniestro, escríbale a su asesor.'],
    cancelada: ['Solicitud cancelada', 'Si quiere retomarla, cree una nueva solicitud o escríbanos por WhatsApp.']
  };

  var ACCIONES = {
    ajuste: { etiqueta: '¿Qué quiere cambiar? (coberturas, límites, deducibles, lo que le pide un contrato…)', boton: 'Enviar ajuste', texto: 'obligatorio', archivo: 'contrato', titulo: 'Ajuste pedido' },
    emision: { etiqueta: '¿Qué opción o aseguradora eligió? Agregue cualquier indicación para la emisión.', boton: 'Solicitar emisión', texto: 'obligatorio', archivo: 'documento_cliente', titulo: 'Solicitud de emisión', ayuda: 'El formulario SARLAFT de la aseguradora elegida se lo envía su asesor; lo sube aquí cuando lo tenga diligenciado.' },
    pago: { etiqueta: '¿Cómo y cuándo pagó? (PSE, transferencia…)', boton: 'Reportar pago', texto: 'opcional', archivo: 'comprobante_pago', titulo: 'Pago reportado', ayuda: 'Adjunte el comprobante si lo tiene.' },
    documento: { etiqueta: 'Elija los documentos', boton: 'Subir', texto: false, archivo: 'documento_cliente', titulo: 'Documentos nuevos', conTipo: true },
    mensaje: { etiqueta: 'Escriba su mensaje o pregunta para su asesor', boton: 'Enviar mensaje', texto: 'obligatorio', archivo: 'documento_cliente', titulo: 'Mensaje del cliente' }
  };

  // ---------- Arranque ----------
  // Espera la sesión sin dejar la página en blanco si el servidor tarda.
  function sesionConLimite(ms) {
    var s = L.usuario();
    return Promise.race([s, new Promise(function (r) { setTimeout(function () { r(undefined); }, ms); })]).then(function (u) {
      if (u === undefined) s.then(function (tarde) { if (tarde && !usuario) { usuario = tarde; mostrarPortal(); } });
      return u;
    });
  }

  async function iniciar() {
    if (!L.configurado) { ver('cargando', false); ver('sinConfig', true); return; }
    enlazarIngreso();
    enlazarPortal();
    var qp = new URLSearchParams(location.search), th = qp.get('th');
    if (th && /^[a-f0-9]{20,100}$/i.test(th)) {
      ver('cargando', false);
      return mostrarActivar(th, qp.get('tipo') || 'recovery');
    }
    var recuperando = /type=recovery/.test(L.hashInicial);
    var enlaceMalo = /error_description=|error_code=/.test(L.hashInicial);
    // Si la sesión se cierra en otra pestaña o vence, se vuelve al ingreso sin dejar datos en pantalla.
    L.alCambiarSesion(function (u, evento) {
      if (evento === 'SIGNED_OUT' && usuario && !saliendo) { limpiarPortal(); mostrarIngreso('Su sesión se cerró. Ingrese de nuevo.'); }
    });
    var u = await sesionConLimite(8000);
    ver('cargando', false);
    if (u === undefined) return mostrarIngreso('No pudimos conectar con el servidor. Intente de nuevo en unos minutos.');
    usuario = u;
    if (recuperando) {
      if (usuario) return mostrarNuevaClave();
      return mostrarIngreso('El enlace para cambiar la contraseña venció o ya se usó. Pida uno nuevo.');
    }
    if (usuario) return mostrarPortal();
    mostrarIngreso(enlaceMalo ? 'El enlace venció o ya se usó. Ingrese con su correo y su contraseña.' : '');
  }

  function pestanaIngreso(p) {
    document.querySelectorAll('#pestIngreso button').forEach(function (b) { b.classList.toggle('act', b.getAttribute('data-p') === p); });
    ver('fIngresar', p === 'ingresar'); ver('fCrear', p === 'crear');
    ver('fOlvido', p === 'olvido' && !!C.recuperarPorCorreo);
    ver('ayudaClave', p === 'olvido' && !C.recuperarPorCorreo);
    ver('pestIngreso', p !== 'olvido');
  }

  function mostrarIngreso(aviso) {
    ['vPortal', 'vNuevaClave', 'btnSalir', 'btnNueva'].forEach(function (i) { ver(i, false); });
    ver('vIngreso', true);
    pestanaIngreso('ingresar');
    ['fIngresar', 'fCrear', 'fOlvido'].forEach(function (i) { mensaje($(i), ''); });
    var a = $('avisoIngreso');
    a.textContent = aviso || '';
    a.className = 'msg' + (aviso ? ' err' : '');
  }

  function limpiarPortal() {
    usuario = null; perfil = null; solicitudes = []; esAliado = false; clienteDocs = ''; esLevelup = false;
    chatFlotante();
    ['tSolicitudes', 'tPolizas', 'tCartera', 'tComisiones', 'tDocumentos', 'tConversaciones'].forEach(function (i) { $(i).innerHTML = ''; });
    ['fDatos', 'fClave'].forEach(function (i) { $(i).reset(); });
  }

  function mostrarActivar(th, tipo) {
    ['vPortal', 'vIngreso', 'vNuevaClave'].forEach(function (i) { ver(i, false); });
    ver('vActivar', true);
    var b = $('btnActivar');
    b.onclick = async function () {
      b.disabled = true; $('msgActivar').textContent = '';
      try {
        usuario = await L.canjearEnlace(th, tipo);
        history.replaceState(null, '', location.pathname);
        ver('vActivar', false);
        mostrarNuevaClave();
      } catch (e) {
        history.replaceState(null, '', location.pathname);
        ver('vActivar', false);
        mostrarIngreso('El enlace venció o ya se usó. Use "Olvidé mi contraseña" para pedir uno nuevo.');
      }
    };
  }

  function mostrarNuevaClave() {
    ['vPortal', 'vIngreso', 'vActivar'].forEach(function (i) { ver(i, false); });
    ver('vNuevaClave', true);
  }

  // ---------- Ingreso, registro y recuperación ----------
  function enlazarIngreso() {
    document.querySelectorAll('#pestIngreso button').forEach(function (b) { b.addEventListener('click', function () { pestanaIngreso(b.getAttribute('data-p')); }); });
    $('btnOlvido').addEventListener('click', function () { pestanaIngreso('olvido'); });
    document.querySelectorAll('[data-volver]').forEach(function (b) { b.addEventListener('click', function () { pestanaIngreso('ingresar'); }); });
    $('waClave').href = 'https://wa.me/' + C.whatsapp + '?text=' + encodeURIComponent('Hola, necesito restablecer la contraseña de mi cuenta en laprimajusta.co.');

    $('fIngresar').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      var correo = f.correo.value.trim().toLowerCase(), clave = f.clave.value;
      if (!correoValido(correo) || !clave) return mensaje(f, 'Escriba su correo y su contraseña.');
      b.disabled = true; mensaje(f, '');
      try { usuario = await L.ingresar(correo, clave); f.reset(); await mostrarPortal(); }
      catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });

    $('fCrear').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      var d = { nombre: f.nombre.value.trim(), celular: f.celular.value.trim(), correo: f.correo.value.trim().toLowerCase() };
      if (!d.nombre) return mensaje(f, 'Escriba su nombre.');
      if (d.celular.replace(/\D/g, '').length < 7) return mensaje(f, 'Revise el celular.');
      if (!correoValido(d.correo)) return mensaje(f, 'Revise el correo.');
      if (f.clave.value.length < 8) return mensaje(f, 'La contraseña debe tener al menos 8 caracteres.');
      if (!f.autoriza.checked) return mensaje(f, 'Debe autorizar el tratamiento de datos.');
      b.disabled = true; mensaje(f, '');
      try {
        var quiereAliado = /[?&]aliado=1/.test(location.search);
        if (quiereAliado) { try { localStorage.setItem('lpj_quiere_aliado', '1'); } catch (e) { /* sin almacenamiento */ } }
        var r = await L.registrar(d.correo, f.clave.value, quiereAliado ? { nombre: d.nombre, celular: d.celular, autoriza: 'true', quiere_aliado: '1' } : { nombre: d.nombre, celular: d.celular, autoriza: 'true' });
        if (r.requiereConfirmar) { f.reset(); mensaje(f, 'Le enviamos un correo para confirmar su cuenta. Ábralo y luego ingrese aquí.', true); }
        else {
          usuario = r.usuario;
          try { await L.completarPerfil({ nombre: d.nombre, celular: d.celular }); } catch (e) { /* se completa después en Mis datos */ }
          f.reset();
          await mostrarPortal();
        }
      } catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });

    $('fOlvido').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]'), correo = f.correo.value.trim().toLowerCase();
      if (!correoValido(correo)) return mensaje(f, 'Revise el correo.');
      b.disabled = true;
      try { await L.recuperarClave(correo); mensaje(f, 'Si el correo tiene cuenta, le llegará un enlace en unos minutos. Revise también el correo no deseado.', true); }
      catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });

    $('fNuevaClave').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      if (f.clave.value.length < 8) return mensaje(f, 'La contraseña debe tener al menos 8 caracteres.');
      b.disabled = true;
      try {
        await L.cambiarClave(f.clave.value);
        usuario = await L.usuario();
        f.reset();
        await mostrarPortal();
      } catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
  }

  // ---------- Portal ----------
  function enlazarPortal() {
    $('btnSalir').addEventListener('click', async function () {
      saliendo = true;
      await L.salir();
      saliendo = false;
      history.replaceState(null, '', location.pathname);
      limpiarPortal();
      mostrarIngreso('');
    });
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-g');
        if (g) { var gr = GRUPOS.filter(function (x) { return x.g === g; })[0]; var t0 = gr.s[0][0]; pestanaPortal(t0); if (t0 === 'solicitudes') pintarLista(); return; }
        var t = b.getAttribute('data-t');
        if (t === 'solicitudes' && /^#s=/.test(location.hash)) { location.hash = ''; return; }
        pestanaPortal(t);
        if (t === 'solicitudes') pintarLista();
      });
    });
    window.addEventListener('hashchange', function () { if (usuario && !$('vPortal').classList.contains('oculto')) rutear(); });

    $('fDatos').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      if (!f.nombre.value.trim()) return mensaje(f, 'Escriba su nombre.');
      b.disabled = true;
      try {
        if (esAliado && f.recwa.checked && f.celular.value.replace(/\D/g, '').length < 10) { b.disabled = false; return mensaje(f, 'Para el recordatorio por WhatsApp escriba su celular.'); }
        await L.guardarPerfil({ empresa: f.empresa.value.trim(), nit: f.nit.value.trim(), celular: f.celular.value.trim(), nombre: f.nombre.value.trim(), recordatorio_whatsapp: esAliado ? f.recwa.checked : undefined });
        perfil = await L.perfil();
        mensaje(f, 'Datos guardados.', true);
        pintarSaludo(); marcarVerificado();
      } catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
    $('fClave').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      if (f.clave.value.length < 8) return mensaje(f, 'La contraseña debe tener al menos 8 caracteres.');
      b.disabled = true;
      try { await L.cambiarClave(f.clave.value); f.reset(); mensaje(f, 'Contraseña cambiada.', true); }
      catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
  }

  // Menú del aliado en 6 grupos; cada grupo muestra sus secciones como subpestañas.
  var GRUPOS = [
    { g: 'inicio', s: [['inicio', 'Inicio']] },
    { g: 'justa', s: [['asesor', 'Chat con Justa'], ['conversaciones', 'Conversaciones anteriores']] },
    { g: 'negocios', s: [['negocios', 'Mis negocios'], ['solicitudes', 'Solicitudes al equipo']] },
    { g: 'clientes', s: [['clientes', 'Clientes'], ['polizas', 'Pólizas'], ['cartera', 'Pagos'], ['documentos', 'Documentos']] },
    { g: 'resultados', s: [['rendimiento', 'Rendimiento'], ['comisiones', 'Comisiones']] },
    { g: 'cuenta', s: [['datos', 'Mis datos'], ['vinculacion', 'Vinculación'], ['academia', 'Academia']] }
  ];
  function marcarGrupo(t) {
    var sub = $('subTabs');
    if (!esAliado) { if (sub) sub.classList.add('oculto'); return; }
    var gr = GRUPOS.filter(function (x) { return x.s.some(function (s) { return s[0] === t; }); })[0];
    document.querySelectorAll('.tabs button[data-g]').forEach(function (b) { b.classList.toggle('act', !!gr && b.getAttribute('data-g') === gr.g); });
    if (!sub) return;
    if (!gr || gr.s.length < 2) { sub.classList.add('oculto'); sub.innerHTML = ''; return; }
    sub.innerHTML = gr.s.map(function (s) { return '<button type="button" data-sub="' + s[0] + '" class="' + (s[0] === t ? 'act' : '') + '">' + E(s[1]) + '</button>'; }).join('');
    sub.classList.remove('oculto');
    sub.querySelectorAll('[data-sub]').forEach(function (b) { b.addEventListener('click', function () { var x = b.getAttribute('data-sub'); pestanaPortal(x); if (x === 'solicitudes') pintarLista(); }); });
  }

  function pestanaPortal(t) {
    marcarGrupo(t);
    document.querySelectorAll('.tabs button[data-t]').forEach(function (b) { b.classList.toggle('act', b.getAttribute('data-t') === t); });
    ver('tClientes', t === 'clientes'); if (t === 'clientes') pintarClientes();
    ver('tSolicitudes', t === 'solicitudes'); ver('tPolizas', t === 'polizas'); ver('tDocumentos', t === 'documentos');
    ver('tCartera', t === 'cartera'); ver('tComisiones', t === 'comisiones'); ver('tRendimiento', t === 'rendimiento'); ver('tNegocios', t === 'negocios');
    ver('tInicio', t === 'inicio'); ver('tAcademia', t === 'academia'); ver('tVinculacion', t === 'vinculacion');
    ver('tAsesor', t === 'asesor'); ver('tNoticias', t === 'noticias');
    if (t === 'noticias') pintarNoticias();
    if (t === 'asesor') { chatEnPortal(); setTimeout(function () { var i = $('pcInput'); if (i) i.focus(); }, 50); }
    if (t === 'vinculacion') pintarVinculacion();
    if (t === 'inicio') pintarInicio();
    if (t === 'academia') pintarAcademia();
    if (t === 'negocios') pintarNegocios();
    if (t === 'rendimiento') pintarRendimiento();
    if (t === 'cartera') pintarCartera();
    if (t === 'comisiones') pintarComisiones();
    ver('tConversaciones', t === 'conversaciones'); ver('tDatos', t === 'datos');
    if (t === 'polizas') pintarPolizas();
    if (t === 'documentos') pintarDocumentos();
    if (t === 'conversaciones') pintarConversaciones();
    if (t === 'datos') llenarDatos();
  }

  // Insignia de aliado verificado: contrato firmado y vinculación aprobada por el equipo de LPJ.
  var SELLO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#1d9bf0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"/><path fill="#fff" d="M10.54 16.2l-3.6-3.6 1.42-1.41 2.18 2.18 5.08-5.09 1.42 1.42z"/></svg>';
  async function marcarVerificado() {
    var h = $('hola'); if (!h) return;
    var viejo = h.querySelector('.verificado'); if (viejo) viejo.remove();
    if (!esAliado) return;
    var v = null; try { v = await L.vinculacion(); } catch (e) { v = null; }
    if (v && v.estado === 'aprobado') h.insertAdjacentHTML('beforeend', '<span class="verificado" title="Aliado verificado por LPJ Consultores">' + SELLO + '</span>');
  }

  function pintarSaludo() {
    var nombre = perfil && perfil.nombre ? perfil.nombre.split(' ')[0] : '';
    $('hola').textContent = 'Hola' + (nombre ? ', ' + nombre : '');
    $('holaSub').textContent = (esAliado ? 'Cuenta de aliado · ' : '') + (perfil && perfil.empresa ? perfil.empresa + ' · ' : '') + usuario.email;
    ver('tabComisiones', esAliado); ver('tabRendimiento', esAliado); ver('tabNegocios', esAliado); ver('tabClientes', esAliado);
    ver('tabInicio', esAliado); ver('tabAcademia', esAliado); ver('tabVinculacion', esAliado);
    ver('tabAsesor', esAliado); ver('tabNoticias', esAliado && NOTICIAS_ALIADOS);
    if (esAliado) chatEnPortal(); else chatFlotante();
    document.body.classList.toggle('portal-aliado', !!esAliado);
  }

  async function mostrarPortal() {
    ['vIngreso', 'vNuevaClave'].forEach(function (i) { ver(i, false); });
    ['vPortal', 'btnSalir', 'btnNueva'].forEach(function (i) { ver(i, true); });
    try { perfil = await L.perfil(); } catch (e) { perfil = null; }
    try { esAliado = await L.esAliado(); } catch (e) { esAliado = false; }
    try { esEquipo = await L.esAsesor(); } catch (e) { esEquipo = false; }
    // Aliado que ya trabaja con LPJ y está en LevelUp: si entra con el correo que tiene registrado allá, su perfil se habilita solo.
    if (!esAliado && !esEquipo) {
      try {
        var lu = await L.activarAliadoLevelup();
        if (lu && lu.activado) {
          try { await L.avisarAsesor('Aliado de LevelUp habilitado — ' + ((perfil && perfil.nombre) || lu.levelup_nombre || ''), { Aliado: lu.levelup_nombre || '', Correo: usuario ? usuario.email : '' }); } catch (e) { /* el aviso no frena */ }
          location.replace(location.pathname + '#t=inicio'); location.reload(); return;
        }
      } catch (e) { /* si la función no existe todavía, sigue normal */ }
    }
    // Quien se inscribió como aliado (o entra por la página de aliados) queda como aliado aunque haya tenido que
    // confirmar el correo antes de entrar o ya tuviera cuenta de cliente.
    if (!esAliado && !esEquipo) {
      var u = null; try { u = await L.usuario(); } catch (e) { u = null; }
      var marca = false; try { marca = localStorage.getItem('lpj_quiere_aliado') === '1'; } catch (e) { marca = false; }
      var quiere = /[?&]aliado=1/.test(location.search) || marca || !!(u && u.user_metadata && u.user_metadata.quiere_aliado === '1');
      if (quiere) {
        try {
          await L.registrarmeAliado();
          esAliado = await L.esAliado();
          if (esAliado) {
            var nom = (perfil && perfil.nombre) || (u && u.user_metadata && u.user_metadata.nombre) || '';
            try { await L.avisarAsesor('Nuevo aliado inscrito — ' + nom, { Nombre: nom, Correo: (u && u.email) || '', Celular: (perfil && perfil.celular) || '', Comision: '60 %' }); } catch (e) { /* el aviso no frena */ }
            try { localStorage.removeItem('lpj_quiere_aliado'); } catch (e) { /* sin almacenamiento */ }
            // Se recarga una vez para que el portal y Justa arranquen ya como aliado.
            location.replace(location.pathname + '#t=inicio'); location.reload(); return;
          }
        } catch (e) { /* el equipo lo activa en su panel */ }
      }
    }
    try { localStorage.removeItem('lpj_quiere_aliado'); } catch (e) { /* sin almacenamiento */ }
    if (esAliado) { try { esLevelup = await L.soyAliadoLevelup(); } catch (e) { esLevelup = true; } }   // ante la duda, no se muestran comisiones
    pintarSaludo(); marcarVerificado();
    var pendiente = null;
    try { pendiente = await L.enviarPendiente(); } catch (e) { pendiente = null; }
    await cargarSolicitudes();
    if (pendiente && !/^#s=/.test(location.hash)) history.replaceState(null, '', '#s=' + pendiente.id);
    if (esAliado && await accionDesdeRecordatorio()) return;
    rutear();
  }

  // Botones del recordatorio diario por correo ("Ya lo llamé", "Pasar a cotizando"): llegan como ?neg=<id>&hacer=llame|cotizando.
  function habilesDesdeHoy(n) {
    var d = new Date(); d.setHours(12, 0, 0, 0);
    while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; }
    return d.toISOString().slice(0, 10);
  }
  async function accionDesdeRecordatorio() {
    var qp = new URLSearchParams(location.search), id = qp.get('neg'), hacer = qp.get('hacer');
    if (!id || !/^[0-9a-f-]{36}$/.test(id) || !/^(llame|cotizando)$/.test(hacer || '')) return false;
    history.replaceState(null, '', location.pathname + '#t=negocios');
    var txt = '';
    try {
      var o = (await L.misOportunidades()).filter(function (x) { return x.id === id; })[0];
      if (!o) txt = 'No encontré ese negocio en su cuenta.';
      else {
        var hoy = new Date(), f = ('0' + hoy.getDate()).slice(-2) + '/' + ('0' + (hoy.getMonth() + 1)).slice(-2);
        var cambios = hacer === 'llame'
          ? { nota: ((o.nota ? o.nota + '\n' : '') + 'Llamado el ' + f + '.').slice(-2000), proximo_seguimiento: habilesDesdeHoy(3) }
          : { etapa: 'cotizando', nota: ((o.nota ? o.nota + '\n' : '') + 'Pasó a cotizando el ' + f + '.').slice(-2000), proximo_seguimiento: habilesDesdeHoy(2) };
        await L.guardarOportunidad(id, cambios);
        txt = hacer === 'llame' ? 'Listo, anoté la llamada a ' + o.cliente + ' y le recuerdo el siguiente seguimiento el ' + L.fecha(cambios.proximo_seguimiento + 'T12:00:00') + '.'
          : 'Listo, ' + o.cliente + ' quedó en Cotizando. Si aún no nos ha enviado los datos, pídale la cotización a Justa o use Nueva solicitud.';
      }
    } catch (e) { txt = 'No pude actualizar el negocio. ' + L.error(e); }
    avisoNegocios = txt;
    pestanaPortal('negocios');
    return true;
  }

  async function cargarSolicitudes() {
    try { solicitudes = await L.misSolicitudes(); errorCarga = ''; } catch (e) { solicitudes = []; errorCarga = L.error(e); }
  }

  function rutear() {
    var m = location.hash.match(/^#s=([0-9a-f-]{36})$/);
    var tab = (location.hash.match(/^#t=([a-z]+)$/) || [])[1];
    if (!m && esAliado) { pestanaPortal(tab || 'inicio'); return; }
    pestanaPortal('solicitudes');
    if (m) abrirSolicitud(m[1]); else pintarLista();
  }

  function itemSolicitud(s) {
    return '<button type="button" class="item-sol" data-id="' + E(s.id) + '">' +
      '<span class="item-num">#' + E(s.numero) + '</span>' +
      '<span class="item-txt"><strong>' + E(L.TIPOS_SOLICITUD[s.tipo] || s.tipo) + (s.empresa ? ' · ' + E(s.empresa) : '') + '</strong>' +
      '<span>Actualizada el ' + L.fecha(s.actualizado) + '</span></span>' +
      '<span class="badge est-' + E(s.estado) + '">' + E(L.ESTADOS[s.estado] || s.estado) + '</span></button>';
  }

  function pintarLista() {
    var t = $('tSolicitudes');
    if (errorCarga) {
      t.innerHTML = '<div class="vacio">No pudimos cargar sus solicitudes. ' + E(errorCarga) + '<br><button type="button" class="btn btn-s" id="reintentar">Reintentar</button></div>';
      $('reintentar').addEventListener('click', async function () { t.innerHTML = '<p class="nada">Cargando…</p>'; await cargarSolicitudes(); pintarLista(); });
      return;
    }
    if (!solicitudes.length) {
      t.innerHTML = esAliado
        ? '<div class="vacio">Aún no tiene solicitudes.<br><button type="button" class="btn btn-p" id="solPrimera">Cotizar para un cliente</button></div>'
        : '<div class="vacio">Aún no tiene solicitudes.<br><a class="btn btn-p" href="./#cotizar">Cotizar un seguro</a></div><div id="cotChat"></div>';
      pintarCotizacionesChat();
      if (esAliado) $('solPrimera').addEventListener('click', function () { preguntarChat('Quiero cotizar para un cliente. Pregúntame lo que necesites.'); });
      return;
    }
    t.innerHTML = '<div class="lista-sol">' + solicitudes.map(itemSolicitud).join('') + '</div><div id="cotChat"></div>';
    t.querySelectorAll('.item-sol').forEach(function (b) {
      b.addEventListener('click', function () { location.hash = 's=' + b.getAttribute('data-id'); });
    });
    pintarCotizacionesChat();
  }

  // Cotizaciones que la persona le pidió a Justa en el chat (número LPJ, comparativo y en qué va).
  var ETAPA_COT = { nueva: 'Recibida', cotizando: 'Cotizando con las aseguradoras', propuesta: 'Propuesta enviada', negociacion: 'En negociación', ganada: 'Emitida', perdida: 'Cerrada', cerrada: 'Cerrada', seguimiento_terminado: 'Propuesta enviada' };
  async function pintarCotizacionesChat() {
    var c = $('cotChat'); if (!c) return;
    var cs = [];
    try { cs = await L.misCotizacionesChat(); } catch (e) { cs = []; }
    cs = cs.filter(function (x) { return ['cotizacion', 'mejora', 'renovacion'].indexOf(x.tipo) > -1; });
    if (!cs.length) { c.innerHTML = ''; return; }
    c.innerHTML = '<div class="tarjeta cot-chat"><h3>Cotizaciones pedidas a Justa</h3><p class="ayuda">Las que pidió en el chat. El comparativo tiene valores estimados; la cotización formal se la enviamos apenas la tengamos.</p>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Número</th><th>Seguro</th><th>Fecha</th><th>En qué va</th><th></th></tr></thead><tbody>' +
      cs.map(function (x) { return '<tr><td><b>' + E(x.numero) + '</b></td><td>' + E(x.producto || '') + '</td><td>' + L.fecha(x.creado) + '</td><td>' + E(ETAPA_COT[x.etapa] || x.etapa || '') + '</td><td>' + (x.comparativo ? '<a class="enlace" href="' + E(x.comparativo) + '" target="_blank" rel="noopener">Ver comparativo</a>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }

  // ---------- Detalle de solicitud ----------
  function barraAvance(estado) {
    var idx = -1;
    L.ETAPAS.forEach(function (e, i) { if (e.incluye.indexOf(estado) >= 0) idx = i; });
    return '<div class="avance" aria-label="Avance de la solicitud">' + L.ETAPAS.map(function (e, i) {
      return '<div class="' + (i < idx ? 'hecho' : i === idx ? 'hecho actual' : '') + '">' + E(e.txt) + '</div>';
    }).join('') + '</div>';
  }

  function listaDocs(archivos) {
    if (!archivos.length) return '<p class="nada">Todavía no hay documentos.</p>';
    return '<ul class="docs">' + archivos.map(function (a) {
      return '<li><span>' + E(a.nombre) + '<small>' + E(L.TIPOS_ARCHIVO[a.tipo] || a.tipo) + ' · ' + (a.subido_por === 'asesor' ? 'Su asesor' : 'Usted') + ' · ' + L.fecha(a.creado) + '</small></span>' +
        '<button type="button" class="btn btn-s" data-ruta="' + E(a.ruta) + '">Ver</button></li>';
    }).join('') + '</ul>';
  }

  function historial(eventos) {
    var autor = { cliente: 'Usted', asesor: 'Su asesor', sistema: 'Sistema' };
    return '<ul class="hist">' + eventos.slice().reverse().map(function (e) {
      return '<li><b>' + E(L.ESTADOS[e.estado] || e.estado) + '</b><small>' + L.fecha(e.creado, true) + ' · ' + (autor[e.autor] || '') + '</small>' + (e.nota ? '<p>' + E(e.nota) + '</p>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function charla(mensajes) {
    if (!mensajes.length) return '<p class="nada">Sin mensajes.</p>';
    var cls = { cliente: 'cli', asistente: 'asi', asesor: 'ase' };
    return '<div class="charla">' + mensajes.map(function (m) {
      return '<div class="' + (cls[m.rol] || 'asi') + '">' + (m.rol === 'asesor' ? '<small>Su asesor · ' + L.fecha(m.creado) + '</small>' : '') + E(m.texto) + '</div>';
    }).join('') + '</div>';
  }

  function botonesPorEstado(estado) {
    var b = [];
    if (estado === 'cotizada') b.push(['emision', 'Solicitar emisión', 'p'], ['ajuste', 'Pedir ajustes', 's']);
    if (estado === 'recibida' || estado === 'en_analisis' || estado === 'ajustes_solicitados') b.push(['ajuste', 'Pedir un cambio', 's']);
    if (estado === 'pago_pendiente') b.push(['pago', 'Ya pagué', 'p']);
    if (estado !== 'cancelada') {
      if (estado !== 'vigente') b.push(['documento', 'Subir documentos', 's']);
      b.push(['mensaje', 'Escribir a mi asesor', 's']);
    }
    return b;
  }

  async function abrirSolicitud(id) {
    var t = $('tSolicitudes');
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var d;
    try { d = await L.solicitud(id); } catch (e) {
      t.innerHTML = '<div class="vacio">No encontramos esa solicitud en su cuenta.<br><button type="button" class="btn btn-s" id="volver">Ver mis solicitudes</button></div>';
      $('volver').addEventListener('click', function () { location.hash = ''; });
      return;
    }
    var s = d.solicitud;
    var sig = SIGUIENTE[s.estado] || ['', ''];
    var html = '<button type="button" class="volver" id="volver">‹ Todas mis solicitudes</button>' +
      '<div class="det-cab"><div><h2>#' + E(s.numero) + ' · ' + E(L.TIPOS_SOLICITUD[s.tipo] || s.tipo) + '</h2><p>' + E(s.empresa || '') + ' · Creada el ' + L.fecha(s.creado) + '</p></div>' +
      '<span class="badge est-' + E(s.estado) + '">' + E(L.ESTADOS[s.estado] || s.estado) + '</span></div>' +
      (s.estado === 'cancelada' ? '' : barraAvance(s.estado));

    if ((s.estado === 'pago_pendiente' || s.estado === 'pago_reportado') && (s.link_pago || s.referencia_pago)) {
      html += '<div class="pago"><strong>Información de pago</strong>' +
        (s.referencia_pago ? '<p>Referencia: <b>' + E(s.referencia_pago) + '</b></p>' : '') +
        (s.link_pago && /^https?:\/\//i.test(s.link_pago) ? '<a class="btn btn-p" href="' + E(s.link_pago) + '" target="_blank" rel="noopener noreferrer">Ir a pagar</a>' : '') +
        '<p class="pago-nota">El pago se hace directamente a la aseguradora. Si su asesor adjuntó el recibo, lo encuentra en Documentos.</p></div>';
    }

    html += '<div class="siguiente"><strong>' + E(sig[0]) + '</strong><p>' + E(sig[1]) + '</p><div class="acciones">' +
      botonesPorEstado(s.estado).map(function (b) { return '<button type="button" class="btn btn-' + b[2] + '" data-acc="' + b[0] + '">' + b[1] + '</button>'; }).join('') +
      '</div><div id="zonaAccion"></div></div>';

    html += '<div class="grid2"><div>' +
      '<div class="tarjeta"><h3>Documentos</h3>' + listaDocs(d.archivos) + '</div>' +
      '<div class="tarjeta"><h3>Datos de la solicitud</h3><dl class="kv">' + L.filasDatos(s.datos).map(function (r) { return '<dt>' + E(r[0]) + '</dt><dd>' + E(r[1]) + '</dd>'; }).join('') + '</dl>' +
      (s.ajustes && s.ajustes.length ? '<h3 class="sub">Cambios pedidos</h3><ul class="hist">' + s.ajustes.map(function (a) { return '<li><small>' + L.fecha(a.fecha, true) + '</small><p>' + E(a.texto) + '</p></li>'; }).join('') + '</ul>' : '') +
      (s.opcion_elegida ? '<p class="elegida">Opción elegida para emitir: <b>' + E(s.opcion_elegida) + '</b></p>' : '') +
      '</div></div><div>' +
      '<div class="tarjeta"><h3>Historial</h3>' + historial(d.eventos) + '</div>' +
      '<div class="tarjeta"><h3>Conversación</h3>' + charla(d.mensajes) + '</div>' +
      '</div></div>';
    if (['recibida', 'en_analisis', 'cotizada', 'ajustes_solicitados', 'emision_solicitada'].indexOf(s.estado) >= 0) {
      html += '<p class="pie-det"><button type="button" class="enlace" id="btnCancelar">Cancelar esta solicitud</button></p>';
    }
    t.innerHTML = html;

    $('volver').addEventListener('click', function () { location.hash = ''; });
    t.querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
    t.querySelectorAll('[data-acc]').forEach(function (b) { b.addEventListener('click', function () { prepararAccion(s, b.getAttribute('data-acc')); }); });
    var charlaEl = t.querySelector('.charla');
    if (charlaEl) charlaEl.scrollTop = charlaEl.scrollHeight;
    var bc = $('btnCancelar');
    if (bc) bc.addEventListener('click', async function () {
      if (!window.confirm('¿Seguro que quiere cancelar esta solicitud?')) return;
      bc.disabled = true;
      try {
        await L.accionCliente(s.id, 'cancelar', '');
        await avisar(s, 'Solicitud cancelada por el cliente', '—', []);
      } catch (e) { window.alert(L.error(e)); }
      await cargarSolicitudes();
      abrirSolicitud(s.id);
    });
  }

  function avisar(s, titulo, texto, subidos) {
    return L.avisarAsesor(titulo + ' — #' + s.numero + ' ' + (s.empresa || ''), {
      _replyto: usuario.email,
      Solicitud: '#' + s.numero + ' · ' + (L.TIPOS_SOLICITUD[s.tipo] || s.tipo),
      Empresa: s.empresa || '—',
      Cliente: (perfil && perfil.nombre ? perfil.nombre + ' · ' : '') + usuario.email + (perfil && perfil.celular ? ' · ' + perfil.celular : ''),
      Detalle: texto || '—',
      Archivos: subidos.length ? subidos.join(', ') : 'Ninguno',
      'Gestionar en el panel': C.sitio + '/asesor.html#s=' + s.id
    });
  }

  // Documentos para emitir que faltan o vencieron (sin el SARLAFT, que llega después por la aseguradora).
  async function documentosFaltantes(clienteNit) {
    var lista = L.estadoDocumentos(await L.documentosDe(null, esAliado ? clienteNit : null));
    return lista.filter(function (d) { return d.estado !== 'al_dia'; });
  }
  var PUEDE_NO_APLICAR = ['camara_comercio', 'estados_financieros', 'declaracion_renta'];

  function opcionesTipo() {
    var ops = L.DOCUMENTOS.map(function (d) { return [d.tipo, d.nombre]; })
      .concat([['poliza_actual', 'Póliza actual'], ['contrato', 'Contrato o requisitos'], ['documento_cliente', 'Otro documento']]);
    return '<label>¿Qué documento es?<select name="tipoDoc">' + ops.map(function (o) { return '<option value="' + o[0] + '">' + E(o[1]) + '</option>'; }).join('') + '</select></label>';
  }

  async function prepararAccion(s, acc) {
    var conf = ACCIONES[acc];
    var z = $('zonaAccion');
    var faltan = [];
    if (acc === 'emision') {
      z.innerHTML = '<p class="nada">Revisando sus documentos…</p>';
      try { faltan = await documentosFaltantes(s.cliente_nit); } catch (e) { faltan = []; }
    }
    var bloqueDocs = '';
    if (faltan.length) {
      bloqueDocs = '<div class="docs-req"><p><b>Para emitir necesitamos estos documentos.</b> Los que ya tenemos al día no se los volvemos a pedir.</p>' +
        faltan.map(function (d) {
          return '<div class="doc-req"><label>' + E(d.nombre) + ' <small>(' + E(d.nota) + (d.estado === 'vencido' ? '; el que tenemos ya venció' : '') + ')</small>' +
            L.campoArchivo(true).replace('name="archivo"', 'name="doc_' + d.tipo + '"') + '</label>' +
            (PUEDE_NO_APLICAR.indexOf(d.tipo) >= 0 ? '<label class="check"><input type="checkbox" name="na_' + d.tipo + '"> No aplica para mí</label>' : '') + '</div>';
        }).join('') + '</div>';
    }
    z.innerHTML = '<form class="form subform" id="fAccion" novalidate>' +
      (conf.texto ? '<label>' + E(conf.etiqueta) + '<textarea name="texto" maxlength="2000"></textarea></label>' : '') +
      bloqueDocs +
      (conf.conTipo ? opcionesTipo() : '') +
      '<label>' + (conf.texto ? (faltan.length ? 'Otros archivos (opcional)' : 'Adjuntar archivos (opcional)') : E(conf.etiqueta)) + L.campoArchivo(true) + '</label>' +
      (conf.ayuda ? '<p class="ayuda">' + E(conf.ayuda) + '</p>' : '') +
      '<div class="msg" role="alert"></div><div class="acciones"><button class="btn btn-p" type="submit">' + E(conf.boton) + '</button>' +
      '<button class="btn btn-t" type="button" id="cerrarAccion">Cerrar</button></div></form>';
    var f = $('fAccion');
    $('cerrarAccion').addEventListener('click', function () { z.innerHTML = ''; });
    f.querySelector(conf.texto ? 'textarea' : 'input').focus();
    f.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var b = f.querySelector('[type=submit]');
      if (b.disabled) return;
      var texto = f.texto ? f.texto.value.trim() : '';
      var archivos = Array.prototype.slice.call(f.archivo.files || []);
      if (conf.texto === 'obligatorio' && !texto) return mensaje(f, acc === 'emision' ? 'Escriba qué opción eligió.' : 'Escriba el texto antes de enviar.');
      if (acc === 'documento' && !archivos.length) return mensaje(f, 'Elija al menos un archivo.');
      // Documentos obligatorios para emitir: cada uno con archivo o marcado "No aplica".
      var porDoc = [], sinDoc = [];
      faltan.forEach(function (d) {
        var inp = f['doc_' + d.tipo], na = f['na_' + d.tipo];
        var fs = Array.prototype.slice.call((inp && inp.files) || []);
        if (fs.length) fs.forEach(function (x) { porDoc.push({ archivo: x, tipo: d.tipo }); });
        else if (!(na && na.checked)) sinDoc.push(d.nombre);
      });
      if (sinDoc.length) return mensaje(f, 'Para solicitar la emisión falta: ' + sinDoc.join(', ') + '. Si alguno no aplica para usted, márquelo.');
      var tipoOtros = conf.conTipo && f.tipoDoc ? f.tipoDoc.value : conf.archivo;
      var todos = porDoc.concat(archivos.map(function (x) { return { archivo: x, tipo: tipoOtros }; }));
      if (todos.length > 12) return mensaje(f, 'Puede adjuntar máximo 12 archivos a la vez.');
      var problema = todos.map(function (x) { return L.problemaArchivo(x.archivo); }).filter(Boolean)[0];
      if (problema) return mensaje(f, problema);
      b.disabled = true; mensaje(f, todos.length ? 'Subiendo archivos…' : 'Enviando…', true);
      var subidos = [];
      try {
        for (var i = 0; i < todos.length; i++) {
          await L.subirArchivo(todos[i].archivo, { solicitudId: s.id, tipo: todos[i].tipo, clienteNit: s.cliente_nit || null });
          subidos.push(todos[i].archivo.name + (L.TIPOS_ARCHIVO[todos[i].tipo] ? ' (' + L.TIPOS_ARCHIVO[todos[i].tipo] + ')' : ''));
        }
        if (acc === 'documento') await L.accionCliente(s.id, 'documento', subidos.join(', '));
        else {
          await L.accionCliente(s.id, acc, texto);
          if (subidos.length) await L.accionCliente(s.id, 'documento', subidos.join(', '));
        }
      } catch (e) { b.disabled = false; return mensaje(f, L.error(e)); }
      await avisar(s, conf.titulo, texto, subidos);
      await cargarSolicitudes();
      abrirSolicitud(s.id);
    });
  }

  // ---------- Documentos ----------
  async function pintarDocumentos() {
    var t = $('tDocumentos');
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var selector = '';
    if (esAliado) {
      var clientes = clientesAliado();
      try { (await L.clientesDocumentos() || []).forEach(function (c) { if (!clientes.some(function (x) { return x.nit === c.nit; })) clientes.push({ nit: c.nit, nombre: c.nombre }); }); } catch (e) { /* solo los de solicitudes */ }
      if (clienteDocs && !clientes.some(function (c) { return c.nit === clienteDocs; })) clientes.unshift({ nit: clienteDocs, nombre: clienteDocsNombre || 'Cliente' });
      if (!clientes.length) { t.innerHTML = '<div class="vacio">Aquí verá los documentos de cada cliente cuando nos envíe su primera solicitud o le mande a Justa el RUT, la cámara o la cédula de un cliente.<br><a class="btn btn-p" href="./#cotizar">Cotizar para un cliente</a></div>'; return; }
      if (!clientes.some(function (c) { return c.nit === clienteDocs; })) clienteDocs = clientes[0].nit;
      selector = '<label class="sel-cliente">Cliente<select id="selClienteDocs">' + clientes.map(function (c) {
        return '<option value="' + E(c.nit) + '"' + (c.nit === clienteDocs ? ' selected' : '') + '>' + E(c.nombre + ' · ' + c.nit) + '</option>';
      }).join('') + '</select></label>';
    }
    var docs;
    try { docs = await L.documentosDe(null, esAliado ? clienteDocs : null); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var lista = L.estadoDocumentos(docs);
    var otros = [];
    try { otros = await L.otrosDocumentosDe(esAliado ? clienteDocs : null); } catch (e) { otros = []; }
    var etiqueta = { al_dia: 'Al día', vencido: 'Vencido', falta: 'Falta' };
    t.innerHTML = '<div class="tarjeta"><h3>' + (esAliado ? 'Documentos de su cliente para emitir' : 'Documentos para emitir sus pólizas') + '</h3>' + selector +
      '<p class="ayuda">Las aseguradoras los piden para expedir. Los guardamos para no volvérselos a pedir mientras estén al día. El formulario SARLAFT es de cada aseguradora: se lo enviamos cuando elija la opción a emitir.</p>' +
      '<ul class="docs docs-estado">' + lista.map(function (d) {
        var detalle = d.estado === 'falta' ? d.nota
          : (d.vence ? (d.estado === 'al_dia' ? 'Sirve hasta el ' : 'Venció el ') + L.fecha(d.vence.toISOString()) : 'Subido el ' + L.fecha(d.archivo.creado));
        return '<li><span>' + E(d.nombre) + ' <b class="doc-' + d.estado + '">' + etiqueta[d.estado] + '</b><small>' + E(detalle) + '</small></span>' +
          '<span class="acciones">' + (d.archivo ? '<button type="button" class="btn btn-s" data-ruta="' + E(d.archivo.ruta) + '">Ver</button>' : '') +
          '<label class="btn btn-' + (d.estado === 'al_dia' ? 's' : 'p') + '">' + (d.estado === 'al_dia' ? 'Actualizar' : 'Subir') +
          '<input type="file" hidden multiple accept="' + L.ACEPTA + '" data-tipo="' + d.tipo + '"></label></span></li>';
      }).join('') + '</ul>' +
      (otros.length ? '<h4>Otros documentos</h4><ul class="docs">' + otros.map(function (a) {
        return '<li><span>' + E(a.nombre) + '<small>' + E(L.TIPOS_ARCHIVO[a.tipo] || a.tipo) + ' · ' + L.fecha(a.creado) + '</small></span><button type="button" class="btn btn-s" data-ruta="' + E(a.ruta) + '">Ver</button></li>';
      }).join('') + '</ul>' : '') +
      '<p class="ayuda">También puede mandarle los documentos a Justa por el clip y quedan guardados aquí.</p><div class="msg" role="alert" id="msgDocs"></div></div>';
    t.querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
    if ($('selClienteDocs')) $('selClienteDocs').addEventListener('change', function () { clienteDocs = this.value; pintarDocumentos(); });
    t.querySelectorAll('input[data-tipo]').forEach(function (inp) {
      inp.addEventListener('change', async function () {
        var fs = Array.prototype.slice.call(inp.files || []);
        var m = $('msgDocs');
        if (!fs.length) return;
        var problema = fs.map(L.problemaArchivo).filter(Boolean)[0] || (fs.length > 4 ? 'Máximo 4 archivos por documento.' : '');
        if (problema) { m.textContent = problema; m.className = 'msg err'; return; }
        m.textContent = 'Subiendo…'; m.className = 'msg ok';
        try {
          for (var i = 0; i < fs.length; i++) await L.subirArchivo(fs[i], { tipo: inp.getAttribute('data-tipo'), clienteNit: esAliado ? clienteDocs : null });
          L.avisarAsesor('Documento actualizado — ' + (esAliado ? 'aliado, cliente NIT ' + clienteDocs : ((perfil && perfil.empresa) || usuario.email)), {
            _replyto: usuario.email, Cliente: ((perfil && perfil.nombre) || '') + ' · ' + usuario.email,
            Documento: L.TIPOS_ARCHIVO[inp.getAttribute('data-tipo')] + ': ' + fs.map(function (x) { return x.name; }).join(', ')
          });
        } catch (e) { m.textContent = L.error(e); m.className = 'msg err'; return; }
        pintarDocumentos();
      });
    });
  }

  // ---------- Pólizas ----------
  async function pintarPolizas() {
    if (esAliado) return pintarPolizasAliado();
    var t = $('tPolizas');
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var ps, lu = [];
    try { ps = await L.misPolizas(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!esEquipo) { try { lu = await L.luPolizas(); } catch (e) { lu = []; } }   // el equipo ve todo en su panel, no aquí
    // LevelUp a veces tiene la misma póliza registrada dos veces: se muestra una sola.
    var vistasLu = {};
    lu = lu.filter(function (p) { var k = [p.numero, p.ramo, p.aseguradora, p.placa, p.desde, p.hasta].join('|'); if (vistasLu[k]) return false; vistasLu[k] = true; return true; });
    var ext = [], sin = [];
    if (!esAliado && !esEquipo) {
      try { ext = await L.misPolizasExternas(); } catch (e) { ext = []; }
      try { sin = await L.misSiniestros(); } catch (e) { sin = []; }
    }
    var extras = htmlPolizasExternas(ext) + htmlSiniestros(sin);
    if (!ps.length && !lu.length) {
      t.innerHTML = (extras || '') + '<div class="vacio">Aquí aparecerán las pólizas que emita con nosotros.' + (!esAliado ? '<br>Si tiene pólizas con otra agencia, mándele a Justa la foto o el PDF y quedan guardadas aquí.' : '') + '</div>';
      activarExtrasPolizas(t); return;
    }
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var diasA = function (f) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f || ''); return m ? Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - hoy) / 86400000) : null; };
    var htmlLu = lu.map(function (p) {
      var dias = diasA(p.hasta);
      return '<div class="tarjeta poliza"><h4>' + E(p.ramo || '') + (p.placa ? ' ' + E(p.placa) : '') + ' · ' + E(p.aseguradora || '') + '</h4>' +
        (esAliado && p.tomador ? '<p class="cliente-pol">' + E(p.tomador) + (p.identificacion ? ' · ' + E(p.identificacion) : '') + '</p>' : '') +
        (dias !== null && dias >= 0 && dias <= 45 ? '<span class="aviso-vence">Vence en ' + dias + ' días</span>' : '') +
        '<dl class="kv"><dt>Número</dt><dd>' + E(p.numero || '—') + '</dd><dt>Vigencia</dt><dd>' + L.fecha(p.desde) + ' – ' + L.fecha(p.hasta) + '</dd>' +
        (p.prima ? '<dt>Prima</dt><dd>' + L.pesos(p.prima) + '</dd>' : '') + '</dl>' +
        '<div class="acciones"><a class="btn btn-s" href="./#cotizar">Renovar o mejorar</a></div></div>';
    }).join('');
    t.innerHTML = (htmlLu ? '<div class="polizas">' + htmlLu + '</div>' : '') + (ps.length ? '<div class="polizas">' + ps.map(function (p) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.vigencia_hasta || '');
      var dias = m ? Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - hoy) / 86400000) : null;
      return '<div class="tarjeta poliza"><h4>' + E(p.ramo) + (p.placa ? ' ' + E(p.placa) : '') + ' · ' + E(p.aseguradora) + '</h4>' +
        (esAliado && p.cliente ? '<p class="cliente-pol">' + E(p.cliente) + (p.cliente_nit ? ' · NIT ' + E(p.cliente_nit) : '') + '</p>' : '') +
        (dias !== null && dias >= 0 && dias <= 45 ? '<span class="aviso-vence">Vence en ' + dias + ' días</span>' : '') +
        (dias !== null && dias < 0 ? '<span class="aviso-vence">Vencida</span>' : '') +
        '<dl class="kv"><dt>Número</dt><dd>' + E(p.numero || '—') + '</dd><dt>Vigencia</dt><dd>' + L.fecha(p.vigencia_desde) + ' – ' + L.fecha(p.vigencia_hasta) + '</dd><dt>Prima anual</dt><dd>' + L.pesos(p.prima) + '</dd></dl>' +
        '<div class="acciones">' + (p.archivo_ruta ? '<button type="button" class="btn btn-s" data-ruta="' + E(p.archivo_ruta) + '">Ver póliza</button>' : '') +
        '<a class="btn btn-s" href="./#cotizar">Renovar o mejorar</a></div></div>';
    }).join('') + '</div>' : '') + extras;
    t.querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
    activarExtrasPolizas(t);
  }



  // ---------- Clientes del aliado: directorio con sus pólizas, negocios, documentos y venta cruzada ----------
  var filtroCli = { q: '', orden: 'vence' };
  var RAMOS_EMPRESA = ['Daños (PYME, hogar, copropiedad)', 'Responsabilidad civil', 'Cumplimiento', 'Vida y accidentes', 'Financieros (ciber, D&O, manejo)', 'Transporte', 'Salud'];
  function grupoRamo(r) {
    r = String(r || '').toLowerCase();
    if (/soat/.test(r)) return 'SOAT';
    if (/cumplim|seriedad|disposiciones|judicial|cauci|anticipo|estabilidad/.test(r)) return 'Cumplimiento';
    if (/auto|veh[ií]c|moto|livian|pesado|taxi|flota/.test(r)) return 'Autos';
    if (/salud|m[eé]dic|hospital|prepagad|odontol/.test(r)) return 'Salud';
    if (/vida|accidente|exequi|desempleo|deudor|educativ/.test(r)) return 'Vida y accidentes';
    if (/arrend/.test(r)) return 'Arrendamiento';
    if (/transport|mercanc|carga/.test(r)) return 'Transporte';
    if (/ciber|d ?& ?o|directores|manejo|infidelidad|financier/.test(r)) return 'Financieros (ciber, D&O, manejo)';
    if (/responsabilidad|\brc\b|civil/.test(r)) return 'Responsabilidad civil';
    if (/pyme|multirriesgo|empresarial|incendio|todo riesgo|da[ñn]o|hogar|copropiedad|terremoto|sustracc|equipo|maquinaria|rotura/.test(r)) return 'Daños (PYME, hogar, copropiedad)';
    if (/arl|riesgos laborales/.test(r)) return 'ARL';
    return 'Otros';
  }
  function claveCli(nit, nombre) { var d = String(nit || '').replace(/\D/g, ''); return d.length >= 6 ? d.slice(0, 9) : String(nombre || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  async function pintarClientes() {
    var t = $('tClientes');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var r = await Promise.all([
      L.polizasAliado().catch(function () { return []; }), L.misPolizas().catch(function () { return []; }),
      L.misOportunidades().catch(function () { return []; }), L.clientesDocumentos().catch(function () { return []; }),
      L.clientesLevelup().catch(function () { return []; })
    ]);
    var cli = {};
    var tomar = function (nit, nombre) {
      var k = claveCli(nit, nombre); if (!k) return null;
      return cli[k] || (cli[k] = { k: k, nit: nit || '', nombre: nombre || 'Cliente', polizas: [], negocios: [], docs: false, prima: 0, com: 0, prox: null, contacto: null });
    };
    var vistas = {};
    (r[0] || []).forEach(function (p) {
      var kk = [p.numero, p.ramo, p.aseguradora, p.placa, p.hasta].join('|'); if (vistas[kk]) return; vistas[kk] = true;
      if (p.dias != null && p.dias < -90) return;
      var c = tomar(p.identificacion, p.tomador); if (!c) return;
      c.polizas.push({ ramo: p.ramo, aseguradora: p.aseguradora, numero: p.numero, placa: p.placa, hasta: p.hasta, dias: p.dias, prima: p.prima });
      c.prima += Number(p.prima) || 0; c.com += Number(p.comision_estimada) || 0;
      if (p.dias != null && p.dias >= 0 && (!c.prox || p.hasta < c.prox)) c.prox = p.hasta;
    });
    (r[1] || []).forEach(function (p) {
      var c = tomar(p.cliente_nit, p.cliente); if (!c) return;
      c.polizas.push({ ramo: p.ramo, aseguradora: p.aseguradora, numero: p.numero, placa: p.placa, hasta: p.vigencia_hasta, dias: null, prima: p.prima });
      c.prima += Number(p.prima) || 0;
    });
    clientesAliado().forEach(function (x) { tomar(x.nit, x.nombre); });
    (r[3] || []).forEach(function (x) { var c = tomar(x.nit, x.nombre); if (c) c.docs = true; });
    (r[2] || []).forEach(function (o) {
      if (o.etapa === 'ganada' || o.etapa === 'perdida') return;
      var k = claveCli(o.nit, o.cliente), c = cli[k] || (o.nit ? tomar(o.nit, o.cliente) : null);
      if (!c) { var n = String(o.cliente || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); c = Object.keys(cli).map(function (x) { return cli[x]; }).filter(function (y) { return y.nombre.toUpperCase().replace(/[^A-Z0-9]/g, '') === n; })[0]; }
      if (c) c.negocios.push(o);
    });
    (r[4] || []).forEach(function (x) { var c = cli[claveCli(x.identificacion, x.nombre)]; if (c) c.contacto = x; });
    var lista = Object.keys(cli).map(function (k) { return cli[k]; });
    if (!lista.length) { t.innerHTML = '<div class="vacio">Aquí verá a sus clientes con sus pólizas, negocios y documentos. Si ya tiene cartera con LPJ y no aparece, pídale al equipo que la vincule a su cuenta. También puede contarle a Justa de un cliente y queda en sus negocios.</div>'; return; }
    t.innerHTML = '<div class="tarjeta"><h3>Sus clientes</h3><div class="filtros-renov">' +
      '<label>Buscar<input id="fcQ" placeholder="Nombre, NIT o cédula" value="' + E(filtroCli.q) + '"></label>' +
      '<label>Ordenar por<select id="fcOrden"><option value="vence">Próximo vencimiento</option><option value="prima">Prima</option><option value="nombre">Nombre</option><option value="polizas">Número de pólizas</option></select></label>' +
      '</div><div id="cuerpoCli"></div></div>';
    $('fcOrden').value = filtroCli.orden;
    var cuerpo = function () {
      var q = filtroCli.q.toLowerCase().trim();
      var l = lista.filter(function (c) { return !q || (c.nombre + ' ' + c.nit).toLowerCase().indexOf(q) > -1; });
      l.sort(function (a, b) {
        if (filtroCli.orden === 'prima') return b.prima - a.prima;
        if (filtroCli.orden === 'nombre') return a.nombre.localeCompare(b.nombre);
        if (filtroCli.orden === 'polizas') return b.polizas.length - a.polizas.length;
        return (a.prox || '9999') < (b.prox || '9999') ? -1 : (a.prox || '9999') > (b.prox || '9999') ? 1 : 0;
      });
      var conPol = l.filter(function (c) { return c.polizas.length; }).length;
      var prima = l.reduce(function (s, c) { return s + c.prima; }, 0);
      var oport = l.filter(function (c) { return /^[89]\d{8}/.test(String(c.nit).replace(/\D/g, '')) && c.polizas.length; }).length;
      $('cuerpoCli').innerHTML = '<div class="resumen-cartera"><div><span>Clientes</span><strong>' + l.length + '</strong></div><div><span>Con pólizas vigentes</span><strong>' + conPol + '</strong></div>' +
        '<div><span>Prima anual de su cartera</span><strong>' + (prima ? L.pesos(prima) : '—') + '</strong></div><div><span>Empresas para venta cruzada</span><strong>' + oport + '</strong></div></div>' +
        '<div class="lista-clientes">' + l.map(function (c, i) {
          var ramos = c.polizas.map(function (p) { return grupoRamo(p.ramo); }).filter(function (v, j, a) { return a.indexOf(v) === j; });
          var empresa = /^[89]\d{8}/.test(String(c.nit).replace(/\D/g, ''));
          var faltan = empresa ? RAMOS_EMPRESA.filter(function (x) { return ramos.indexOf(x) < 0; }).slice(0, 4) : [];
          var d = c.prox ? Math.round((new Date(c.prox + 'T12:00:00') - new Date()) / 86400000) : null;
          return '<details class="cli"' + (l.length === 1 ? ' open' : '') + '><summary><span class="cli-nom"><b>' + E(c.nombre) + '</b>' + (c.nit ? '<small>' + E(c.nit) + '</small>' : '') + '</span>' +
            '<span class="cli-dat">' + c.polizas.length + ' póliza' + (c.polizas.length === 1 ? '' : 's') + (c.prima ? ' · ' + L.pesos(c.prima) : '') + '</span>' +
            '<span class="cli-dat">' + (c.prox ? (d <= 30 ? '<span class="chip chip-rojo">Vence en ' + d + ' días</span>' : d <= 60 ? '<span class="chip chip-ambar">Vence en ' + d + ' días</span>' : 'Próximo vencimiento ' + L.fecha(c.prox + 'T12:00:00')) : '') + '</span>' +
            (c.negocios.length ? '<span class="chip chip-verde">' + c.negocios.length + ' negocio' + (c.negocios.length === 1 ? '' : 's') + ' abierto' + (c.negocios.length === 1 ? '' : 's') + '</span>' : '') + '</summary>' +
            '<div class="cli-det">' +
              (c.contacto && (c.contacto.email || c.contacto.celular) ? '<p class="ayuda">' + E([c.contacto.email, c.contacto.celular, c.contacto.ciudad].filter(Boolean).join(' · ')) + '</p>' : '') +
              (c.polizas.length ? '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Póliza</th><th>Aseguradora</th><th>Vence</th><th>Prima</th></tr></thead><tbody>' + c.polizas.map(function (p) {
                return '<tr><td>' + E(p.ramo || '') + (p.placa ? ' ' + E(p.placa) : '') + (p.numero ? '<br><small>' + E(p.numero) + '</small>' : '') + '</td><td>' + E(p.aseguradora || '') + '</td><td>' + (p.hasta ? L.fecha(p.hasta + 'T12:00:00') : '—') + '</td><td>' + (p.prima ? L.pesos(p.prima) : '—') + '</td></tr>';
              }).join('') + '</tbody></table></div>' : '<p class="ayuda">Todavía no tiene pólizas con LPJ.</p>') +
              (c.negocios.length ? '<p><b>Negocios abiertos</b> ' + c.negocios.map(function (o) { return E((o.ramo || 'Negocio') + ' (' + (nombreEtapa[o.etapa] || o.etapa) + ')'); }).join(', ') + '</p>' : '') +
              (faltan.length ? '<p class="cli-cruzada"><b>Puede ofrecerle</b> ' + E(faltan.join(', ')) + '. Hoy no los tiene con usted.</p>' : '') +
              '<div class="acciones">' +
                '<button type="button" class="btn btn-p btn-chico" data-cli-cot="' + i + '">Pedir cotización para este cliente</button> ' +
                (c.polizas.length ? '<button type="button" class="btn btn-s btn-chico" data-cli-pol="' + i + '">Ver sus pólizas</button> ' : '') +
                (c.nit ? '<button type="button" class="btn btn-s btn-chico" data-cli-doc="' + i + '">Documentos' + (c.docs ? '' : ' (sin cargar)') + '</button>' : '') +
              '</div></div></details>';
        }).join('') + '</div>';
      var cs = $('cuerpoCli');
      cs.querySelectorAll('[data-cli-cot]').forEach(function (b) { b.addEventListener('click', function () { var c = l[Number(b.getAttribute('data-cli-cot'))];
        preguntarChat('Quiero pedir una cotización formal para mi cliente ' + c.nombre + (c.nit ? ', NIT o cédula ' + c.nit : '') + '. Tiene con nosotros ' + (c.polizas.map(function (p) { return grupoRamo(p.ramo); }).filter(function (v, j, a) { return a.indexOf(v) === j; }).join(', ') || 'ninguna póliza todavía') + '. Dime qué necesitas.'); }); });
      cs.querySelectorAll('[data-cli-pol]').forEach(function (b) { b.addEventListener('click', function () { var c = l[Number(b.getAttribute('data-cli-pol'))]; filtroPol.q = c.nit || c.nombre; filtroPol.estado = 'todas'; pestanaPortal('polizas'); }); });
      cs.querySelectorAll('[data-cli-doc]').forEach(function (b) { b.addEventListener('click', function () { var c = l[Number(b.getAttribute('data-cli-doc'))]; clienteDocs = c.nit; clienteDocsNombre = c.nombre; pestanaPortal('documentos'); }); });
    };
    cuerpo();
    $('fcQ').addEventListener('input', function () { filtroCli.q = this.value; cuerpo(); });
    $('fcOrden').addEventListener('change', function () { filtroCli.orden = this.value; cuerpo(); });
  }

  // ---------- Pólizas del aliado: tabla con filtros (vencimiento, ramo, aseguradora, cliente, estado) y vista por cliente ----------
  var filtroPol = { estado: 'vigentes', desde: '', hasta: '', ramo: '', aseg: '', q: '', vista: 'poliza', orden: 'hasta' }, datosPol = [];
  async function pintarPolizasAliado() {
    var t = $('tPolizas');
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var lu = [], ps = [];
    try { lu = await L.polizasAliado() || []; } catch (e) { lu = []; }
    try { ps = await L.misPolizas() || []; } catch (e) { ps = []; }
    var vistas = {};
    datosPol = lu.filter(function (p) { var k = [p.numero, p.ramo, p.aseguradora, p.placa, p.desde, p.hasta].join('|'); if (vistas[k]) return false; vistas[k] = true; return true; })
      .concat(ps.map(function (p) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(p.vigencia_hasta || ''), h = new Date(); h.setHours(0, 0, 0, 0);
        return { tomador: p.cliente, identificacion: p.cliente_nit, ramo: p.ramo, aseguradora: p.aseguradora, numero: p.numero, placa: p.placa, desde: p.vigencia_desde, hasta: p.vigencia_hasta,
          dias: m ? Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - h) / 86400000) : null, prima: p.prima, comision_estimada: null, archivo_ruta: p.archivo_ruta };
      }));
    if (!datosPol.length) { t.innerHTML = '<div class="vacio">Aquí verá las pólizas de sus clientes. Si ya tiene cartera con LPJ y no aparece, pídale al equipo que la vincule a su cuenta.</div>'; return; }
    var unicos = function (k) { return datosPol.map(function (x) { return x[k]; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).sort(); };
    var opc = function (lista, sel, todos) { return '<option value="">' + todos + '</option>' + lista.map(function (v) { return '<option' + (v === sel ? ' selected' : '') + '>' + E(v) + '</option>'; }).join(''); };
    var EST = [['vigentes', 'Vigentes'], ['30', 'Vencen en 30 días'], ['60', 'Vencen en 60 días'], ['90', 'Vencen en 90 días'], ['vencidas', 'Vencidas (últimos 90 días)'], ['todas', 'Todas'], ['fechas', 'Vencen entre fechas']];
    t.innerHTML = '<div class="tarjeta"><h3>Pólizas de sus clientes</h3>' +
      '<div class="filtros-renov">' +
        '<label>Cliente<input id="fpQ" placeholder="Nombre, NIT, placa o número" value="' + E(filtroPol.q) + '"></label>' +
        '<label>Estado<select id="fpEst">' + EST.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === filtroPol.estado ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
        '<label class="fp-fecha' + (filtroPol.estado === 'fechas' ? '' : ' oculto') + '">Desde<input type="date" id="fpDesde" value="' + E(filtroPol.desde) + '"></label>' +
        '<label class="fp-fecha' + (filtroPol.estado === 'fechas' ? '' : ' oculto') + '">Hasta<input type="date" id="fpHasta" value="' + E(filtroPol.hasta) + '"></label>' +
        '<label>Ramo<select id="fpRamo">' + opc(unicos('ramo'), filtroPol.ramo, 'Todos') + '</select></label>' +
        '<label>Aseguradora<select id="fpAseg">' + opc(unicos('aseguradora'), filtroPol.aseg, 'Todas') + '</select></label>' +
        '<label>Ver<select id="fpVista"><option value="poliza"' + (filtroPol.vista === 'poliza' ? ' selected' : '') + '>Por póliza</option><option value="cliente"' + (filtroPol.vista === 'cliente' ? ' selected' : '') + '>Por cliente</option></select></label>' +
      '</div><div id="cuerpoPol"></div></div>';
    var cuerpo = function () {
      var q = filtroPol.q.toLowerCase().trim(), e = filtroPol.estado;
      var lista = datosPol.filter(function (x) {
        var d = x.dias;
        var okEst = e === 'todas' || (e === 'vigentes' && (d == null || d >= 0)) || (e === 'vencidas' && d != null && d < 0) ||
          (/^\d+$/.test(e) && d != null && d >= 0 && d <= Number(e)) ||
          (e === 'fechas' && x.hasta && (!filtroPol.desde || x.hasta >= filtroPol.desde) && (!filtroPol.hasta || x.hasta <= filtroPol.hasta));
        return okEst && (!filtroPol.ramo || x.ramo === filtroPol.ramo) && (!filtroPol.aseg || x.aseguradora === filtroPol.aseg) &&
          (!q || [x.tomador, x.identificacion, x.placa, x.numero].join(' ').toLowerCase().indexOf(q) > -1);
      });
      var prima = lista.reduce(function (s, x) { return s + (Number(x.prima) || 0); }, 0), com = lista.reduce(function (s, x) { return s + (Number(x.comision_estimada) || 0); }, 0);
      var clientes = {};
      lista.forEach(function (x) { var k = (x.identificacion || x.tomador || '').toString(); var c = clientes[k] || (clientes[k] = { nombre: x.tomador, nit: x.identificacion, n: 0, prima: 0, com: 0, ramos: [], prox: null }); c.n++; c.prima += Number(x.prima) || 0; c.com += Number(x.comision_estimada) || 0; if (x.ramo && c.ramos.indexOf(x.ramo) < 0) c.ramos.push(x.ramo); if (x.dias != null && x.dias >= 0 && (!c.prox || x.hasta < c.prox)) c.prox = x.hasta; });
      var cl = Object.keys(clientes).map(function (k) { return clientes[k]; }).sort(function (a, b) { return (a.prox || '9') < (b.prox || '9') ? -1 : 1; });
      var estado = function (d) { return d == null ? '' : d < 0 ? '<span class="chip chip-gris">Vencida</span>' : d <= 30 ? '<span class="chip chip-rojo">Vence en ' + d + ' días</span>' : d <= 60 ? '<span class="chip chip-ambar">Vence en ' + d + ' días</span>' : '<span class="chip chip-verde">Vigente</span>'; };
      var html = '<div class="resumen-cartera"><div><span>Pólizas</span><strong>' + lista.length + '</strong></div><div><span>Clientes</span><strong>' + cl.length + '</strong></div>' +
        '<div><span>Prima anual</span><strong>' + (prima ? L.pesos(prima) : '—') + '</strong></div>' + (esLevelup ? '' : '<div><span>Le deja al año</span><strong>' + (com ? L.pesos(com) : '—') + '</strong></div>') + '</div>' +
        '<div class="acciones"><button type="button" class="btn btn-s btn-chico" id="csvPol">Descargar en Excel (CSV)</button></div>';
      if (!lista.length) html += '<div class="vacio">No hay pólizas con esos filtros.</div>';
      else if (filtroPol.vista === 'cliente') html += '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Cliente</th><th>Pólizas</th><th>Ramos</th><th>Prima anual</th>' + (esLevelup ? '' : '<th>Le deja</th>') + '<th>Próximo vencimiento</th></tr></thead><tbody>' +
        cl.map(function (c) { return '<tr><td><button type="button" class="enlace" data-fp-cliente="' + E(c.nit || c.nombre || '') + '">' + E(c.nombre || '') + '</button>' + (c.nit ? '<br><small>' + E(c.nit) + '</small>' : '') + '</td><td>' + c.n + '</td><td>' + E(c.ramos.join(', ')) + '</td><td>' + (c.prima ? L.pesos(c.prima) : '—') + '</td>' + (esLevelup ? '' : '<td>' + (c.com ? L.pesos(c.com) : '—') + '</td>') + '<td>' + (c.prox ? L.fecha(c.prox + 'T12:00:00') : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      else html += '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Cliente</th><th>Póliza</th><th>Vigencia</th><th>Prima</th>' + (esLevelup ? '' : '<th>Le deja</th>') + '<th>Estado</th><th></th></tr></thead><tbody>' +
        lista.map(function (x) {
          return '<tr><td>' + E(x.tomador || '') + (x.identificacion ? '<br><small>' + E(x.identificacion) + '</small>' : '') + '</td>' +
            '<td>' + E(x.ramo || '') + (x.placa ? ' ' + E(x.placa) : '') + '<br><small>' + E(x.aseguradora || '') + (x.numero ? ' · ' + E(x.numero) : '') + '</small></td>' +
            '<td>' + (x.desde ? L.fecha(x.desde + 'T12:00:00') : '—') + '<br><small>a ' + (x.hasta ? L.fecha(x.hasta + 'T12:00:00') : '—') + '</small></td>' +
            '<td>' + (x.prima ? L.pesos(x.prima) : '—') + '</td>' + (esLevelup ? '' : '<td>' + (x.comision_estimada ? L.pesos(x.comision_estimada) : '—') + '</td>') + '<td>' + estado(x.dias) + '</td>' +
            '<td>' + (x.archivo_ruta ? '<button type="button" class="enlace" data-ruta="' + E(x.archivo_ruta) + '">Ver</button> ' : '') + '<a class="enlace" href="./#cotizar">Renovar o mejorar</a></td></tr>';
        }).join('') + '</tbody></table></div>';
      $('cuerpoPol').innerHTML = html;
      $('cuerpoPol').querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
      $('cuerpoPol').querySelectorAll('[data-fp-cliente]').forEach(function (b) { b.addEventListener('click', function () { filtroPol.q = b.getAttribute('data-fp-cliente'); filtroPol.vista = 'poliza'; $('fpQ').value = filtroPol.q; $('fpVista').value = 'poliza'; cuerpo(); }); });
      $('csvPol').addEventListener('click', function () {
        var c = function (v) { v = v == null ? '' : String(v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
        var filas = [['Cliente', 'NIT o cédula', 'Ramo', 'Placa', 'Aseguradora', 'Número', 'Desde', 'Hasta', 'Prima'].concat(esLevelup ? [] : ['Le deja'])].concat(lista.map(function (x) { return [x.tomador, x.identificacion, x.ramo, x.placa, x.aseguradora, x.numero, x.desde, x.hasta, x.prima || ''].concat(esLevelup ? [] : [x.comision_estimada || '']); }));
        var blob = new Blob(['﻿' + filas.map(function (f) { return f.map(c).join(';'); }).join('\n')], { type: 'text/csv;charset=utf-8' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'polizas-clientes.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      });
    };
    cuerpo();
    $('fpQ').addEventListener('input', function () { filtroPol.q = this.value; cuerpo(); });
    $('fpEst').addEventListener('change', function () { filtroPol.estado = this.value; t.querySelectorAll('.fp-fecha').forEach(function (l) { l.classList.toggle('oculto', filtroPol.estado !== 'fechas'); }); cuerpo(); });
    $('fpDesde').addEventListener('change', function () { filtroPol.desde = this.value; cuerpo(); });
    $('fpHasta').addEventListener('change', function () { filtroPol.hasta = this.value; cuerpo(); });
    $('fpRamo').addEventListener('change', function () { filtroPol.ramo = this.value; cuerpo(); });
    $('fpAseg').addEventListener('change', function () { filtroPol.aseg = this.value; cuerpo(); });
    $('fpVista').addEventListener('change', function () { filtroPol.vista = this.value; cuerpo(); });
  }

  // Pólizas que el cliente tiene con otras agencias (llegan por Justa) y sus avisos de siniestro.
  var ESTADO_SIN = { recibido: 'Recibido', en_tramite: 'En trámite', con_aseguradora: 'Con la aseguradora', documentos_pendientes: 'Faltan documentos', pagado: 'Pagado', objetado: 'Objetado', cerrado: 'Cerrado' };
  function htmlPolizasExternas(ext) {
    if (!ext.length) return '';
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    return '<div class="tarjeta"><h3>Pólizas con otras agencias</h3><p class="ayuda">Las que le mandó a Justa. Antes de que venzan le ayudamos a revisar si hay una opción mejor.</p><div class="polizas">' +
      ext.map(function (p) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.vencimiento || ''), dias = m ? Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - hoy) / 86400000) : null;
        return '<div class="tarjeta poliza externa"><h4>' + E(p.ramo || 'Póliza') + (p.placa ? ' ' + E(p.placa) : '') + ' · ' + E(p.aseguradora || '') + '</h4>' +
          (dias !== null && dias >= 0 && dias <= 60 ? '<span class="aviso-vence">Vence en ' + dias + ' días</span>' : '') + (dias !== null && dias < 0 ? '<span class="aviso-vence">Vencida</span>' : '') +
          '<dl class="kv"><dt>Número</dt><dd>' + E(p.numero || '—') + '</dd>' + (p.vencimiento ? '<dt>Vence</dt><dd>' + L.fecha(p.vencimiento + 'T12:00:00') + '</dd>' : '') +
          (p.prima ? '<dt>Prima</dt><dd>' + L.pesos(p.prima) + '</dd>' : '') + (p.intermediario ? '<dt>Con</dt><dd>' + E(p.intermediario) + '</dd>' : '') + '</dl>' +
          '<div class="acciones">' + (p.archivo_ruta ? '<button type="button" class="btn btn-s" data-ruta-ext="' + E(p.archivo_ruta) + '">Ver póliza</button>' : '') +
          '<a class="btn btn-s" href="./#cotizar">Renovar o mejorar</a> <button type="button" class="enlace" data-borrar-ext="' + E(p.id) + '">Quitar</button></div></div>';
      }).join('') + '</div></div>';
  }
  function htmlSiniestros(sin) {
    if (!sin.length) return '';
    return '<div class="tarjeta"><h3>Mis siniestros</h3><p class="ayuda">Los que nos reportó por Justa. Aquí ve en qué va cada uno; su asesor le escribe si falta algo.</p>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Número</th><th>Póliza</th><th>Fecha</th><th>En qué va</th></tr></thead><tbody>' +
      sin.map(function (s) {
        return '<tr><td><b>' + E(s.numero) + '</b></td><td>' + E([s.ramo, s.aseguradora, s.placa].filter(Boolean).join(' · ')) + '</td><td>' + (s.fecha_suceso ? L.fecha(s.fecha_suceso + 'T12:00:00') : L.fecha(s.creado)) + '</td>' +
          '<td>' + E(ESTADO_SIN[s.estado] || s.estado) + (s.nota_equipo ? '<br><small>' + E(s.nota_equipo) + '</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  function activarExtrasPolizas(t) {
    t.querySelectorAll('[data-ruta-ext]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta-ext')); }); });
    t.querySelectorAll('[data-borrar-ext]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!window.confirm('¿Quitar esta póliza de su lista?')) return;
        try { await L.borrarPolizaExterna(b.getAttribute('data-borrar-ext')); pintarPolizas(); } catch (e) { window.alert(L.error(e)); }
      });
    });
  }

  // Clientes del aliado: salen de sus solicitudes (empresa + NIT).
  function clientesAliado() {
    var vistos = {}, lista = [];
    solicitudes.forEach(function (s) {
      if (!s.cliente_nit || vistos[s.cliente_nit]) return;
      vistos[s.cliente_nit] = true;
      lista.push({ nit: s.cliente_nit, nombre: s.empresa || 'Cliente' });
    });
    return lista;
  }

  // ---------- Pagos (cartera) ----------
  async function pintarCartera() {
    var t = $('tCartera');
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var cs, ps, luc = [];
    try { cs = await L.carteraDe(); ps = await L.misPolizas(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!esEquipo) { try { luc = await L.luCartera(); } catch (e) { luc = []; } }
    // Cuotas pendientes en LevelUp: se muestran como cuotas por pagar.
    luc.forEach(function (c) {
      cs.push({ poliza_id: null, cliente: esAliado ? c.tomador : null, concepto: (c.ramo || '') + ' · ' + (c.aseguradora || '') + (c.numero_poliza ? ' · ' + c.numero_poliza : '') + (Number(c.cuota) > 0 ? ' · cuota ' + c.cuota : ''),
        valor: c.saldo != null ? c.saldo : c.total, fecha_limite: c.fecha_max_pago, fecha_pago: null, estado: 'pendiente', medio: null });
    });
    if (!cs.length) { t.innerHTML = '<div class="vacio">Aquí verá las cuotas y pagos de sus pólizas: cuánto debe, hasta cuándo y qué ya está pagado.</div>'; return; }
    var pol = {};
    ps.forEach(function (p) { pol[p.id] = p; });
    var etiqueta = { pagada: 'Pagada', vencida: 'Vencida', por_vencer: 'Por vencer', pendiente: 'Pendiente' };
    var debe = 0, vencido = 0;
    cs.forEach(function (c) {
      var e = L.estadoCuota(c);
      if (e !== 'pagada') debe += Number(c.valor) || 0;
      if (e === 'vencida') vencido += Number(c.valor) || 0;
    });
    var filas = cs.map(function (c) {
      var p = pol[c.poliza_id];
      var e = L.estadoCuota(c);
      var que = p ? p.ramo + ' · ' + p.aseguradora + (p.numero ? ' · ' + p.numero : '') : '';
      var cliente = esAliado ? (c.cliente || (p && p.cliente) || '') : '';
      return '<tr class="cuota-' + e + '"><td>' + (cliente ? '<b>' + E(cliente) + '</b><br>' : '') + E(que) + '<br><small>' + E(c.concepto) + '</small></td>' +
        '<td class="num">' + L.pesos(c.valor) + '</td>' +
        '<td>' + (c.fecha_limite ? L.fecha(c.fecha_limite) : '—') + '</td>' +
        '<td><span class="badge cuota-b-' + e + '">' + etiqueta[e] + '</span>' + (e === 'pagada' && c.fecha_pago ? '<small>el ' + L.fecha(c.fecha_pago) + '</small>' : '') +
        (e !== 'pagada' && c.medio ? '<small>' + E(c.medio) + '</small>' : '') + '</td></tr>';
    }).join('');
    t.innerHTML = '<div class="tarjeta"><h3>' + (esAliado ? 'Pagos de sus clientes' : 'Pagos de sus pólizas') + '</h3>' +
      '<div class="resumen-cartera"><div><span>Por pagar</span><strong>' + L.pesos(debe) + '</strong></div>' +
      '<div class="' + (vencido ? 'alerta' : '') + '"><span>Vencido</span><strong>' + L.pesos(vencido) + '</strong></div></div>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Póliza y cuota</th><th class="num">Valor</th><th>Pagar antes de</th><th>Estado</th></tr></thead><tbody>' + filas + '</tbody></table></div>' +
      '<p class="ayuda">Si una póliza no se paga a tiempo, la aseguradora puede cancelarla. ¿Necesita el link de pago o financiar? Escríbanos por WhatsApp al ' + E(C.whatsappVisible || '') + '.</p></div>';
  }

  // ---------- Mis negocios (CRM del aliado) ----------
  var ETAPAS = [['prospecto', 'Prospecto'], ['diagnostico', 'Diagnóstico'], ['cotizando', 'Cotizando'], ['propuesta', 'Propuesta presentada'], ['negociacion', 'Negociación'], ['ganada', 'Emitida'], ['perdida', 'Perdida']];
  var nombreEtapa = {}; ETAPAS.forEach(function (e) { nombreEtapa[e[0]] = e[1]; });
  var detNeg = {};
  var ESTADO_EQUIPO = { recibida: 'recibida', en_analisis: 'en la aseguradora', cotizada: 'propuesta lista', ajustes_solicitados: 'ajustes pedidos', emision_solicitada: 'emisión pedida',
    en_emision: 'en emisión', pago_pendiente: 'pago pendiente', pago_reportado: 'pago reportado', vigente: 'emitida', cancelada: 'cancelada', abierta: 'en trámite', cerrada: 'cerrada', respondida: 'respondida' };
  // Mensaje de WhatsApp sugerido según la etapa del negocio, listo para copiar o enviar.
  function mensajeEtapa(o) {
    var yo = perfil && perfil.nombre ? perfil.nombre.split(' ')[0] : '';
    var r = String(o.ramo || '').toLowerCase().replace(/\b(rc|rce|soat|pyme|arl|d&o|sas)\b/g, function (x) { return x.toUpperCase(); });
    var ramo = r ? 'su póliza de ' + r : 'su seguro';
    var vence = o.vencimiento ? ', que vence el ' + L.fecha(o.vencimiento + 'T12:00:00') : '';
    var hola = 'Hola, ¿cómo está? ' + (yo ? 'Le saluda ' + yo + ' de LPJ Consultores. ' : '');
    var m = {
      prospecto: hola + 'Le escribo por ' + ramo + vence + '. Puedo compararle opciones con varias aseguradoras para mejorarle el precio o las coberturas. ¿Le parece si le cuento en 10 minutos?',
      diagnostico: hola + 'Para armarle la mejor opción de ' + ramo + ' me ayuda con la póliza actual o con los datos principales. Con eso le comparo varias aseguradoras.',
      cotizando: hola + 'Ya estamos cotizando ' + ramo + ' con varias aseguradoras. En cuanto tenga las opciones se las envío, normalmente en 1 a 3 días hábiles.',
      propuesta: hola + '¿Pudo revisar la propuesta de ' + ramo + ' que le envié? Si quiere la repasamos en 10 minutos y le resuelvo las dudas.',
      negociacion: hola + '¿Qué le falta para decidirse con ' + ramo + '? Si es el precio, déjeme intentar un ajuste con la aseguradora.',
      ganada: hola + 'Gracias por confiar en nosotros. ' + ramo.charAt(0).toUpperCase() + ramo.slice(1) + ' ya quedó emitido. Cualquier cosa que necesite, aquí estoy.',
      perdida: hola + 'Gracias por su tiempo. Le dejo mis datos para cuando quiera revisar ' + ramo + ' u otro seguro.'
    };
    if (o.origen === 'renovacion' && (o.etapa === 'prospecto' || o.etapa === 'diagnostico'))
      return hola + 'Le escribo porque ' + ramo + vence + '. Quiero dejarle la renovación lista a tiempo y revisar si hay una opción mejor en precio o coberturas. ¿Le parece si la revisamos esta semana?';
    return m[o.etapa] || m.prospecto;
  }
  function bloqueSeguimiento(o) {
    var d = detNeg[o.id] || {}, msg = mensajeEtapa(o);
    var tel = String(o.contacto || '').replace(/\D/g, ''); if (tel.length === 10 && tel.charAt(0) === '3') tel = '57' + tel; if (tel.length < 11) tel = '';
    return '<div class="opo-extra">' +
      (Number(d.comision_estimada) ? '<p><b>' + (o.etapa === 'ganada' ? 'Le dejó' : 'Le deja') + ' unos ' + L.pesos(d.comision_estimada) + '</b> <small class="ayuda">estimado con la prima y la comisión habitual de ' + E(o.ramo || 'ese ramo') + '</small></p>' : '') +
      (d.estado_equipo ? '<p>Su cotización con el equipo está <b>' + E(ESTADO_EQUIPO[d.estado_equipo] || d.estado_equipo) + '</b>' + (d.estado_fecha ? ' desde el ' + L.fecha(d.estado_fecha) : '') + '.</p>' : '') +
      '<h4>Mensaje sugerido para el seguimiento</h4><p class="opo-msg">' + E(msg) + '</p><div class="acciones">' +
      '<button type="button" class="btn btn-t btn-chico" data-copiar-msg="' + E(msg) + '">Copiar mensaje</button> ' +
      '<a class="btn btn-p btn-chico" target="_blank" rel="noopener" href="https://wa.me/' + tel + '?text=' + encodeURIComponent(msg) + '">Enviar por WhatsApp</a></div></div>';
  }
  var opos = [], editando = null;
  function hoyISO() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function formOportunidad(o) {
    o = o || {};
    return '<form class="form" id="fOpo" novalidate><h3>' + (o.id ? 'Editar negocio' : 'Nuevo negocio') + '</h3>' +
      '<div class="fila2"><label>Cliente<input name="cliente" maxlength="200" value="' + E(o.cliente || '') + '"></label><label>NIT o cédula<input name="nit" maxlength="40" value="' + E(o.nit || '') + '"></label></div>' +
      '<div class="fila2"><label>Contacto (nombre, celular o correo)<input name="contacto" maxlength="200" value="' + E(o.contacto || '') + '"></label><label>Ramo<input name="ramo" maxlength="80" value="' + E(o.ramo || '') + '" placeholder="Ej. Autos, PYME, Cumplimiento"></label></div>' +
      '<div class="fila2"><label>Aseguradora actual<input name="aseguradora_actual" maxlength="80" value="' + E(o.aseguradora_actual || '') + '"></label><label>Prima estimada (COP)<input name="prima" inputmode="numeric" value="' + E(o.prima_estimada ? String(o.prima_estimada) : '') + '"></label></div>' +
      '<div class="fila2"><label>Vence la póliza actual o fecha de decisión<input type="date" name="vencimiento" value="' + E(o.vencimiento || '') + '"></label><label>Próximo seguimiento<input type="date" name="seguimiento" value="' + E(o.proximo_seguimiento || '') + '"></label></div>' +
      '<label>Etapa<select name="etapa">' + ETAPAS.map(function (e) { return '<option value="' + e[0] + '"' + ((o.etapa || 'prospecto') === e[0] ? ' selected' : '') + '>' + e[1] + '</option>'; }).join('') + '</select></label>' +
      '<label>Notas<textarea name="nota" rows="3" maxlength="2000">' + E(o.nota || '') + '</textarea></label>' +
      '<label class="' + (o.etapa === 'perdida' ? '' : 'oculto') + '" id="lblMotivo">Por qué se perdió<input name="motivo" maxlength="300" value="' + E(o.motivo_perdida || '') + '"></label>' +
      '<div class="acciones"><button class="btn btn-p" type="submit">Guardar</button> <button class="btn btn-t" type="button" id="cancelOpo">Cancelar</button>' + (o.id ? ' <button class="btn btn-t" type="button" id="borrarOpo">Borrar</button>' : '') + '</div><div class="msg" role="alert"></div></form>';
  }
  var avisoNegocios = '';
  async function pintarNegocios() {
    var t = $('tNegocios');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var renov = [];
    try { opos = await L.misOportunidades(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    try { renov = await L.renovacionesAliado(60); } catch (e) { renov = []; }
    detNeg = {};
    try { (await L.negociosDetalle() || []).forEach(function (d) { detNeg[d.id] = d; }); } catch (e) { detNeg = {}; }
    var enNegocios = {}; opos.forEach(function (o) { if (o.poliza_ref) enNegocios[o.poliza_ref] = true; });
    var hoy = hoyISO();
    var abiertas = opos.filter(function (o) { return o.etapa !== 'ganada' && o.etapa !== 'perdida'; });
    var pendientes = abiertas.filter(function (o) { return o.proximo_seguimiento && o.proximo_seguimiento <= hoy; });
    var embudo = abiertas.reduce(function (s, o) { return s + (Number(o.prima_estimada) || 0); }, 0);
    var comJuego = abiertas.reduce(function (s, o) { var d = detNeg[o.id]; return s + (d && Number(d.comision_estimada) || 0); }, 0);
    var ganadas = opos.filter(function (o) { return o.etapa === 'ganada'; }).length, cerradas = ganadas + opos.filter(function (o) { return o.etapa === 'perdida'; }).length;
    var tarjeta = function (o) {
      var tarde = o.proximo_seguimiento && o.proximo_seguimiento <= hoy && o.etapa !== 'ganada' && o.etapa !== 'perdida';
      return '<button type="button" class="opo' + (tarde ? ' opo-tarde' : '') + '" data-opo="' + E(o.id) + '"><b>' + E(o.cliente) + '</b>' +
        '<small>' + [o.ramo, o.prima_estimada ? L.pesos(o.prima_estimada) : '', o.vencimiento ? 'vence ' + L.fecha(o.vencimiento) : ''].filter(Boolean).map(E).join(' · ') + '</small>' +
        (o.proximo_seguimiento ? '<small class="seg">Seguimiento: ' + L.fecha(o.proximo_seguimiento) + '</small>' : '') +
        (detNeg[o.id] && detNeg[o.id].estado_equipo ? '<small class="opo-equipo">Con el equipo · ' + E(ESTADO_EQUIPO[detNeg[o.id].estado_equipo] || detNeg[o.id].estado_equipo) + '</small>' : '') +
        (detNeg[o.id] && Number(detNeg[o.id].comision_estimada) ? '<small class="opo-com">' + (o.etapa === 'ganada' ? 'Le dejó' : 'Le deja') + ' unos ' + L.pesos(detNeg[o.id].comision_estimada) + '</small>' : '') +
        (o.origen === 'renovacion' ? '<small class="opo-tag">Renovación</small>' : '') + (o.cerrada_auto ? '<small class="opo-tag">Emitida</small>' : '') + '</button>';
    };
    t.innerHTML = '<div class="tarjeta"><h3>Mis negocios</h3><div class="resumen-cartera">' +
        '<div><span>Negocios abiertos</span><strong>' + abiertas.length + '</strong></div>' +
        '<div><span>Prima en juego</span><strong>' + L.pesos(embudo) + '</strong></div>' +
        (esLevelup ? '' : '<div><span>Comisión que le pueden dejar</span><strong>' + (comJuego ? L.pesos(comJuego) : '—') + '</strong></div>') +
        '<div class="' + (pendientes.length ? 'alerta' : '') + '"><span>Seguimientos para hoy</span><strong>' + pendientes.length + '</strong></div>' +
        '<div><span>Cierre (emitidos / cerrados)</span><strong>' + (cerradas ? Math.round(100 * ganadas / cerradas) + ' %' : '—') + '</strong></div></div>' +
        '<div class="acciones"><a class="btn btn-p" href="./#cotizar">Pedir cotización</a> <button class="enlace" type="button" id="nuevaOpo">Anotar un prospecto a mano</button></div>' +
        '<p class="ayuda">Las cotizaciones que pida por aquí o por Justa entran solas en "Cotizando" y las renovaciones de su cartera entran solas 45 días antes del vencimiento. Y lo que le cuente a Justa sobre un cliente, escrito, dictado o con la foto de su póliza, queda aquí solo.</p></div>' +
      '<div id="zonaFormOpo"></div>' +
      (pendientes.length ? '<div class="tarjeta"><h3>Para hacer hoy</h3><div class="opos-lista">' + pendientes.map(tarjeta).join('') + '</div></div>' : '') +
      '<div class="tablero-opos">' + ETAPAS.map(function (e) {
        var lista = opos.filter(function (o) { return o.etapa === e[0]; });
        return '<div class="col-opo"><h4>' + e[1] + ' <span>' + lista.length + '</span></h4>' + (lista.length ? lista.map(tarjeta).join('') : '<p class="nada">—</p>') + '</div>';
      }).join('') + '</div>' +
      '<div class="tarjeta" id="zonaRenov"></div>';
    if (avisoNegocios) { var av = document.createElement('div'); av.className = 'aviso-ok'; av.setAttribute('role', 'status'); av.textContent = avisoNegocios; t.insertBefore(av, t.firstChild); avisoNegocios = ''; }
    var abrirForm = function (o) {
      editando = o ? o.id : null;
      var z = $('zonaFormOpo'); z.innerHTML = '<div class="tarjeta">' + formOportunidad(o) + (o && o.id ? bloqueSeguimiento(o) : '') + '</div>'; z.scrollIntoView({ behavior: 'smooth', block: 'start' });
      var f = $('fOpo');
      f.etapa.addEventListener('change', function () { $('lblMotivo').classList.toggle('oculto', f.etapa.value !== 'perdida'); });
      $('cancelOpo').addEventListener('click', function () { z.innerHTML = ''; });
      if ($('borrarOpo')) $('borrarOpo').addEventListener('click', async function () { if (!window.confirm('¿Borrar este negocio de su lista?')) return; try { await L.borrarOportunidad(editando); pintarNegocios(); } catch (e) { mensaje(f, L.error(e)); } });
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        if (!f.cliente.value.trim()) return mensaje(f, 'Escriba el nombre del cliente.');
        var d = { cliente: f.cliente.value.trim(), nit: f.nit.value.trim() || null, contacto: f.contacto.value.trim() || null, ramo: f.ramo.value.trim() || null,
          aseguradora_actual: f.aseguradora_actual.value.trim() || null, prima_estimada: Number(f.prima.value.replace(/\D/g, '')) || null,
          vencimiento: f.vencimiento.value || null, proximo_seguimiento: f.seguimiento.value || null, etapa: f.etapa.value, nota: f.nota.value.trim() || null,
          motivo_perdida: f.etapa.value === 'perdida' ? (f.motivo.value.trim() || null) : null };
        try { await L.guardarOportunidad(editando, d); pintarNegocios(); } catch (e) { mensaje(f, L.error(e)); }
      });
    };
    $('nuevaOpo').addEventListener('click', function () { abrirForm(null); });
    t.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-copiar-msg]'); if (!b) return;
      var txt = b.getAttribute('data-copiar-msg');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { b.textContent = 'Copiado'; setTimeout(function () { b.textContent = 'Copiar mensaje'; }, 1800); }, function () { window.prompt('Copie el mensaje', txt); });
    });
    t.querySelectorAll('[data-opo]').forEach(function (b) { b.addEventListener('click', function () { abrirForm(opos.find(function (o) { return o.id === b.getAttribute('data-opo'); })); }); });
    pintarRenovaciones(abrirForm);
  }


  // ---------- Renovaciones de la cartera del aliado (filtros por fechas, ramo, aseguradora y cliente) ----------
  var filtroRenov = { rango: '60', desde: '', hasta: '', ramo: '', aseg: '', q: '' }, datosRenov = [];
  function isoDia(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function rangoRenov() {
    var h = new Date(); h.setHours(12, 0, 0, 0);
    var mas = function (n) { var d = new Date(h); d.setDate(d.getDate() + n); return isoDia(d); };
    switch (filtroRenov.rango) {
      case 'mes': return [isoDia(new Date(h.getFullYear(), h.getMonth(), 1)), isoDia(new Date(h.getFullYear(), h.getMonth() + 1, 0))];
      case 'proximo': return [isoDia(new Date(h.getFullYear(), h.getMonth() + 1, 1)), isoDia(new Date(h.getFullYear(), h.getMonth() + 2, 0))];
      case '30': return [isoDia(h), mas(30)];
      case '90': return [isoDia(h), mas(90)];
      case 'vencidas': return [mas(-60), mas(-1)];
      case 'otro': return [filtroRenov.desde || isoDia(h), filtroRenov.hasta || mas(60)];
      default: return [isoDia(h), mas(60)];
    }
  }
  async function pintarRenovaciones(abrirForm) {
    var z = $('zonaRenov'); if (!z) return;
    var r = rangoRenov();
    z.innerHTML = '<h3>Renovaciones de su cartera</h3><p class="nada">Cargando…</p>';
    try { datosRenov = await L.renovacionesRango(r[0], r[1]) || []; } catch (e) { z.innerHTML = '<h3>Renovaciones de su cartera</h3><div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var unicos = function (k) { return datosRenov.map(function (x) { return x[k]; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).sort(); };
    var opc = function (lista, sel, todos) { return '<option value="">' + todos + '</option>' + lista.map(function (v) { return '<option' + (v === sel ? ' selected' : '') + '>' + E(v) + '</option>'; }).join(''); };
    var RANGOS = [['30', 'Próximos 30 días'], ['60', 'Próximos 60 días'], ['90', 'Próximos 90 días'], ['mes', 'Este mes'], ['proximo', 'Próximo mes'], ['vencidas', 'Vencidas (últimos 60 días)'], ['otro', 'Otras fechas']];
    z.innerHTML = '<h3>Renovaciones de su cartera</h3>' +
      '<div class="filtros-renov">' +
        '<label>Vencen<select id="frRango">' + RANGOS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === filtroRenov.rango ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
        '<label class="fr-fecha' + (filtroRenov.rango === 'otro' ? '' : ' oculto') + '">Desde<input type="date" id="frDesde" value="' + r[0] + '"></label>' +
        '<label class="fr-fecha' + (filtroRenov.rango === 'otro' ? '' : ' oculto') + '">Hasta<input type="date" id="frHasta" value="' + r[1] + '"></label>' +
        '<label>Ramo<select id="frRamo">' + opc(unicos('ramo'), filtroRenov.ramo, 'Todos') + '</select></label>' +
        '<label>Aseguradora<select id="frAseg">' + opc(unicos('aseguradora'), filtroRenov.aseg, 'Todas') + '</select></label>' +
        '<label>Cliente<input id="frQ" placeholder="Nombre, NIT, placa o número" value="' + E(filtroRenov.q) + '"></label>' +
      '</div><div id="cuerpoRenov"></div>';
    var cuerpo = function () {
      var q = filtroRenov.q.toLowerCase().trim();
      var lista = datosRenov.filter(function (x) {
        return (!filtroRenov.ramo || x.ramo === filtroRenov.ramo) && (!filtroRenov.aseg || x.aseguradora === filtroRenov.aseg) &&
          (!q || [x.tomador, x.identificacion, x.placa, x.numero].join(' ').toLowerCase().indexOf(q) > -1);
      });
      var prima = lista.reduce(function (s, x) { return s + (Number(x.prima) || 0); }, 0), com = lista.reduce(function (s, x) { return s + (Number(x.comision_estimada) || 0); }, 0);
      var sinNeg = lista.filter(function (x) { return !x.negocio_id; }).length;
      $('cuerpoRenov').innerHTML = !lista.length ? '<div class="vacio">No hay pólizas que venzan en esas fechas' + (datosRenov.length ? ' con esos filtros' : '') + '. Si esperaba ver su cartera, pídale al equipo que la vincule a su cuenta.</div>' :
        '<div class="resumen-cartera"><div><span>Pólizas</span><strong>' + lista.length + '</strong></div><div><span>Prima por renovar</span><strong>' + (prima ? L.pesos(prima) : '—') + '</strong></div>' +
        (esLevelup ? '' : '<div><span>Le pueden dejar</span><strong>' + (com ? L.pesos(com) : '—') + '</strong></div>') + '<div class="' + (sinNeg ? 'alerta' : '') + '"><span>Sin gestionar</span><strong>' + sinNeg + '</strong></div></div>' +
        '<div class="acciones"><button type="button" class="btn btn-s btn-chico" id="csvRenov">Descargar en Excel (CSV)</button></div>' +
        '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Vence</th><th>Cliente</th><th>Póliza</th><th>Prima</th>' + (esLevelup ? '' : '<th>Le deja</th>') + '<th>En sus negocios</th></tr></thead><tbody>' +
        lista.map(function (x, i) {
          var d = x.dias;
          return '<tr' + (d >= 0 && d <= 15 ? ' class="fila-alerta"' : '') + '><td>' + L.fecha(x.hasta + 'T12:00:00') + '<br><small>' + (d < 0 ? 'Venció hace ' + (-d) + ' días' : d === 0 ? 'Vence hoy' : 'En ' + d + ' días') + '</small></td>' +
            '<td>' + E(x.tomador || '') + (x.identificacion ? '<br><small>' + E(x.identificacion) + '</small>' : '') + '</td>' +
            '<td>' + E(x.ramo || '') + (x.placa ? ' ' + E(x.placa) : '') + '<br><small>' + E(x.aseguradora || '') + (x.numero ? ' · ' + E(x.numero) : '') + '</small></td>' +
            '<td>' + (x.prima ? L.pesos(x.prima) : '—') + '</td>' + (esLevelup ? '' : '<td>' + (x.comision_estimada ? L.pesos(x.comision_estimada) : '—') + '</td>') +
            '<td>' + (x.negocio_id ? '<button type="button" class="enlace" data-ver-neg="' + E(x.negocio_id) + '">' + E(nombreEtapa[x.negocio_etapa] || x.negocio_etapa || 'Ver') + '</button>' : '<button type="button" class="enlace" data-llevar="' + i + '">Llevar a mis negocios</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      $('cuerpoRenov').querySelectorAll('[data-llevar]').forEach(function (b) {
        b.addEventListener('click', function () {
          var x = lista[Number(b.getAttribute('data-llevar'))], hoy = isoDia(new Date());
          var seg = new Date(x.hasta + 'T12:00:00'); seg.setDate(seg.getDate() - 30);
          abrirForm({ cliente: x.tomador, nit: x.identificacion, ramo: x.ramo, aseguradora_actual: x.aseguradora, prima_estimada: x.prima, vencimiento: x.hasta, etapa: 'prospecto',
            proximo_seguimiento: isoDia(seg) < hoy ? hoy : isoDia(seg), nota: 'Renovación de la póliza ' + (x.numero || '') + ' (' + (x.aseguradora || '') + '), vence el ' + L.fecha(x.hasta + 'T12:00:00') + '.' });
        });
      });
      $('cuerpoRenov').querySelectorAll('[data-ver-neg]').forEach(function (b) {
        b.addEventListener('click', function () { var o = $('tNegocios').querySelector('[data-opo="' + b.getAttribute('data-ver-neg') + '"]'); if (o) o.click(); });
      });
      if ($('csvRenov')) $('csvRenov').addEventListener('click', function () {
        var c = function (v) { v = v == null ? '' : String(v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
        var filas = [['Vence', 'Cliente', 'NIT o cédula', 'Ramo', 'Placa', 'Aseguradora', 'Número', 'Prima'].concat(esLevelup ? [] : ['Le deja'], ['En sus negocios'])].concat(lista.map(function (x) {
          return [x.hasta, x.tomador, x.identificacion, x.ramo, x.placa, x.aseguradora, x.numero, x.prima || ''].concat(esLevelup ? [] : [x.comision_estimada || ''], [x.negocio_id ? (nombreEtapa[x.negocio_etapa] || x.negocio_etapa) : 'No']);
        }));
        var blob = new Blob(['﻿' + filas.map(function (f) { return f.map(c).join(';'); }).join('\n')], { type: 'text/csv;charset=utf-8' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'renovaciones-' + r[0] + '-a-' + r[1] + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      });
    };
    cuerpo();
    $('frRango').addEventListener('change', function () { filtroRenov.rango = this.value; pintarRenovaciones(abrirForm); });
    ['frDesde', 'frHasta'].forEach(function (id) { $(id).addEventListener('change', function () { filtroRenov.desde = $('frDesde').value; filtroRenov.hasta = $('frHasta').value; if (filtroRenov.desde && filtroRenov.hasta) pintarRenovaciones(abrirForm); }); });
    $('frRamo').addEventListener('change', function () { filtroRenov.ramo = this.value; cuerpo(); });
    $('frAseg').addEventListener('change', function () { filtroRenov.aseg = this.value; cuerpo(); });
    $('frQ').addEventListener('input', function () { filtroRenov.q = this.value; cuerpo(); });
  }

  // ---------- Asesor IA: abrir el chat con una pregunta ----------
  // Para el aliado Justa vive dentro de su portal (pestaña Asesor IA), no en la burbuja flotante.
  function chatEnPortal() {
    var panel = $('cfPanel'), dest = $('asesorEmbebido');
    if (!panel || !dest || panel.parentNode === dest) return;
    dest.appendChild(panel);
    panel.hidden = false;
    panel.classList.add('embebido');
  }
  function chatFlotante() {
    var panel = $('cfPanel'), caja = document.querySelector('.cf');
    if (!panel || !caja || panel.parentNode === caja) return;
    caja.insertBefore(panel, caja.firstChild);
    panel.hidden = true;
    panel.classList.remove('embebido');
    caja.classList.remove('abierto');
  }
  function preguntarChat(texto) {
    if (esAliado) {
      pestanaPortal('asesor');
      var i2 = $('pcInput'), f2 = $('pcForm');
      if (!i2 || !f2) return;
      setTimeout(function () { i2.value = texto; if (f2.requestSubmit) f2.requestSubmit(); else f2.dispatchEvent(new Event('submit', { cancelable: true })); }, 150);
      return;
    }
    var panel = $('cfPanel'), boton = $('cfBoton'), inp = $('pcInput'), form = $('pcForm');
    if (panel && panel.hidden && boton) boton.click();
    if (!inp || !form) return;
    setTimeout(function () { inp.value = texto; if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true })); }, 150);
  }

  // Dentro del portal, "Pedir cotización", "Nueva solicitud", "Cotizar un seguro" y "Renovar o mejorar" abren el chat de Justa
  // de la cuenta (no el de la página de inicio).
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href="./#cotizar"]');
    if (!a || !usuario) return;
    ev.preventDefault();
    var renovar = /renovar|mejorar/i.test(a.textContent || '');
    preguntarChat(esAliado
      ? (renovar ? 'Quiero renovar o mejorar una póliza de un cliente. Dime qué necesitas.' : 'Quiero pedir una cotización formal para un cliente. Dime qué documentos y datos necesitas.')
      : (renovar ? 'Quiero renovar o mejorar una de mis pólizas.' : 'Quiero cotizar un seguro.'));
  });

  // ---------- Vinculación del aliado: datos, documentos y firma electrónica del contrato ----------
  var SARLAFT_PN = 'https://www.fasecolda.com/wp-content/uploads/FCC_202508_PN_-V2025-3_VF-1.pdf';
  var SARLAFT_PJ = 'https://www.fasecolda.com/wp-content/uploads/FCC_202508-PJ_V2025-3_VF-1.pdf';
  var ESTADO_VINC = {
    pendiente: ['Por completar', 'Complete sus datos, cargue sus documentos y firme el contrato aquí mismo. Toma unos 10 minutos.'],
    devuelto: ['Por corregir', 'El equipo de LPJ le pidió ajustar algo antes de aprobar su vinculación.'],
    firmado: ['Firmado, en revisión', 'Su contrato quedó firmado. El equipo revisa sus documentos y le confirma la aprobación en máximo 2 días hábiles. Mientras tanto puede pedir cotizaciones formales para 2 clientes (varios ramos del mismo cliente cuentan como uno), y al aprobarse queda con el cupo completo.'],
    aprobado: ['Aprobado', 'Su vinculación con LPJ está aprobada.'],
    pausado: ['En pausa', 'Su cuenta de aliado está en pausa. Escríbale al equipo de LPJ para reactivarla.']
  };

  async function pintarVinculacion() {
    var t = $('tVinculacion');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var v, info;
    try { v = await L.vinculacion(); } catch (e) { v = null; }
    try { info = await L.accionVinculacion({ accion: 'vista' }); } catch (e) { t.innerHTML = '<div class="vacio">' + E(e.message) + '</div>'; return; }
    v = v || { tipo_persona: 'natural', estado: 'pendiente', nombre: perfil && perfil.nombre, correo: usuario.email, telefono: perfil && perfil.celular };
    var est = info.estado || 'pendiente', editable = est === 'pendiente' || est === 'devuelto';
    var e = ESTADO_VINC[est] || ESTADO_VINC.pendiente;
    var h = '<div class="tarjeta"><h3>Su vinculación con LPJ <span class="badge vinc-' + E(est) + '">' + E(e[0]) + '</span></h3><p>' + E(e[1]) + '</p>' +
      (info.nota && (est === 'devuelto' || est === 'pausado') ? '<p class="aviso-atencion">' + E(info.nota) + '</p>' : '') +
      (info.contrato_ruta ? '<p><button type="button" class="btn btn-s" id="vincPdf">Descargar mi contrato firmado</button>' + (info.firmado_en ? ' <span class="nota-pie">Firmado el ' + L.fecha(info.firmado_en) + '</span>' : '') + '</p>' : '') + '</div>';
    if (editable) {
      var jur = v.tipo_persona === 'juridica';
      function c(n, et, extra) { return '<label>' + et + '<input type="text" name="' + n + '" value="' + E(v[n] || '') + '" ' + (extra || '') + '></label>'; }
      h += '<div class="tarjeta"><h3>1. Sus datos</h3><form class="form" id="fVinc" novalidate>' +
        '<label>Firma como<select name="tipo_persona"><option value="natural"' + (jur ? '' : ' selected') + '>Persona natural</option><option value="juridica"' + (jur ? ' selected' : '') + '>Empresa (persona jurídica)</option></select></label>' +
        '<div class="fila2 vinc-jur' + (jur ? '' : ' oculto') + '">' + c('razon_social', 'Razón social', 'maxlength="200"') + c('nit', 'NIT', 'maxlength="20" inputmode="numeric"') + '</div>' +
        '<div class="fila2">' + c('nombre', jur ? 'Representante legal' : 'Nombre completo', 'maxlength="160"') + c('documento', 'Cédula', 'maxlength="20" inputmode="numeric"') + '</div>' +
        '<div class="fila2">' + c('ciudad', 'Ciudad', 'maxlength="80"') + c('direccion', 'Dirección', 'maxlength="200"') + '</div>' +
        '<div class="fila2">' + c('telefono', 'Celular', 'maxlength="20" inputmode="tel"') + c('correo', 'Correo para notificaciones', 'maxlength="160" inputmode="email"') + '</div>' +
        '<label>Su cartera actual (opcional)<textarea name="cartera" maxlength="3000" rows="3" placeholder="Si trae clientes, cuéntenos aseguradoras, ramos y número aproximado de pólizas. Si empieza desde cero, déjelo en blanco.">' + E(v.cartera || '') + '</textarea></label>' +
        '<div class="msg" role="alert"></div><button class="btn btn-p" type="submit">Guardar mis datos</button></form></div>';
      h += '<div class="tarjeta"><h3>2. Sus documentos</h3><p class="vinc-justo">Cárguelos en PDF o foto. Los tres son obligatorios para firmar el contrato.</p><ul class="vinc-docs">' +
        info.documentos.map(function (d) {
          var nota = d.tipo === 'cert_bancaria' ? '<small class="vinc-nota">Debe venir sin clave. Es la cuenta donde le pagamos sus comisiones, a nombre suyo' + (jur ? ' o de su empresa' : '') + '.</small>' : '';
          return '<li><span>' + (d.cargado ? '✓ ' : '') + E(d.nombre) + ' <em class="vinc-oblig">Obligatorio</em>' + nota + '</span><label class="btn btn-s btn-chico">' + (d.cargado ? 'Reemplazar' : 'Cargar') +
            '<input type="file" class="oculto" data-tipo="' + E(d.tipo) + '" accept=".pdf,.jpg,.jpeg,.png"></label></li>';
        }).join('') + '</ul><div class="msg" id="msgVincDocs" role="alert"></div></div>';
      var listo = !info.faltan_datos.length && !info.faltan_documentos.length;
      h += '<div class="tarjeta"><h3>3. Firme su contrato</h3>' +
        (listo ? '' : '<p class="aviso-vence">Para firmar falta ' + E(info.faltan_datos.concat(info.faltan_documentos).join(', ')) + '.</p>') +
        (listo ? '' : '<p class="ayuda vinc-justo">Los espacios resaltados del contrato se llenan solos con los datos que guarde en el paso 1.</p>') +
        '<div class="vinc-contrato">' + info.contrato.map(function (b) {
          var x = E(b.x).replace(/_{4,}/g, '<mark class="vc-blanco">por completar</mark>');
          return b.t === 'titulo' ? '<h4 class="vc-tit">' + x + '</h4>' : b.t === 'sub' ? '<p class="vc-sub">' + x + '</p>' : b.t === 'item' ? '<p class="vc-item">• ' + x + '</p>' : '<p>' + x + '</p>';
        }).join('') + '</div>' +
        '<label class="vinc-acepto' + (listo ? '' : ' inactivo') + '"><input type="checkbox" id="vincAcepto"' + (listo ? '' : ' disabled') + '> Leí el contrato y acepto firmarlo electrónicamente. Entiendo que la firma con el código que me llega al correo tiene la misma validez que mi firma manuscrita.</label>' +
        (listo ? '' : '<p class="aviso-vence">Esta casilla se activa cuando complete ' + E(info.faltan_datos.concat(info.faltan_documentos).join(', ')) + '.</p>') +
        '<p><button type="button" class="btn btn-s" id="vincCodigo"' + (listo ? '' : ' disabled') + '>Enviarme el código de firma</button></p>' +
        '<div class="vinc-firma oculto" id="vincFirma"><div class="fila2"><label>Código que le llegó al correo<input type="text" id="vincCod" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><span></span></div>' +
        '<button type="button" class="btn btn-p" id="vincFirmar">Firmar contrato</button></div>' +
        '<div class="msg" id="msgVinc" role="alert"></div></div>';
    }
    t.innerHTML = '<div id="vincRuta"></div>' + h + '<div id="vincAseg"></div>';
    if ($('vincPdf')) $('vincPdf').addEventListener('click', function () { L.abrirArchivo(info.contrato_ruta); });
    rutaEnVinculacion(est);
    var ta = $('tarjetaAseg');
    if (ta) { $('vincAseg').appendChild(ta); var h3 = ta.querySelector('h3'); if (h3) h3.textContent = (editable ? '4. ' : '') + 'Aseguradoras con las que trabajo'; pintarAseguradoras(); }
    if (!editable) return;
    var f = $('fVinc');
    f.tipo_persona.addEventListener('change', function () { t.querySelector('.vinc-jur').classList.toggle('oculto', f.tipo_persona.value !== 'juridica'); });
    f.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var m = f.querySelector('.msg'), b = f.querySelector('button[type=submit]');
      var datos = {};
      ['tipo_persona', 'razon_social', 'nit', 'nombre', 'documento', 'ciudad', 'direccion', 'telefono', 'correo', 'cartera']
        .forEach(function (k) { datos[k] = String(f[k].value || '').trim(); });
      if (datos.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(datos.correo)) { m.className = 'msg err'; m.textContent = 'El correo no parece válido.'; return; }
      b.disabled = true;
      try { await L.guardarVinculacion(datos); m.className = 'msg ok'; m.textContent = 'Datos guardados.'; setTimeout(pintarVinculacion, 700); }
      catch (e2) { m.className = 'msg err'; m.textContent = L.error(e2); b.disabled = false; }
    });
    t.querySelectorAll('.vinc-docs input[type=file]').forEach(function (inp) {
      inp.addEventListener('change', async function () {
        var m = $('msgVincDocs');
        if (!inp.files || !inp.files[0]) return;
        m.className = 'msg ok'; m.textContent = 'Cargando…';
        try {
          await L.subirArchivo(inp.files[0], { tipo: inp.getAttribute('data-tipo'), clienteNit: 'propio', });
          m.textContent = 'Documento cargado.'; setTimeout(pintarVinculacion, 600);
        } catch (e3) { m.className = 'msg err'; m.textContent = L.error(e3); }
      });
    });
    var bc = $('vincCodigo');
    if (bc) bc.addEventListener('click', async function () {
      var m = $('msgVinc');
      if (!$('vincAcepto').checked) { m.className = 'msg err'; m.textContent = 'Marque que leyó y acepta el contrato.'; return; }
      bc.disabled = true;
      try {
        var r = await L.accionVinculacion({ accion: 'codigo' });
        m.className = 'msg ok'; m.textContent = 'Le enviamos un código de 6 dígitos a ' + r.enviado_a + '. Vence en 10 minutos.';
        ver('vincFirma', true); $('vincCod').focus();
        setTimeout(function () { bc.disabled = false; bc.textContent = 'Enviarme otro código'; }, 60000);
      } catch (e4) { m.className = 'msg err'; m.textContent = e4.message; bc.disabled = false; }
    });
    var bf = $('vincFirmar');
    if (bf) bf.addEventListener('click', async function () {
      var m = $('msgVinc'), cod = $('vincCod').value.replace(/\D/g, '');
      if (cod.length !== 6) { m.className = 'msg err'; m.textContent = 'Escriba el código de 6 dígitos.'; return; }
      bf.disabled = true; m.className = 'msg ok'; m.textContent = 'Firmando…';
      try {
        await L.accionVinculacion({ accion: 'firmar', codigo: cod, acepta: $('vincAcepto').checked === true });
        m.textContent = 'Contrato firmado. Le enviamos la copia en PDF a su correo.';
        setTimeout(pintarVinculacion, 1200);
      } catch (e5) { m.className = 'msg err'; m.textContent = e5.message; bf.disabled = false; }
    });
  }

  // ---------- Inicio del aliado: su día, su nivel y su avance ----------

  // ---------- Kit de venta del aliado: mensajes por ramo con su enlace personal ----------
  var KIT_VENTA = [
    ['Presentarse', '', 'Hola, le cuento que ahora estoy asesorando seguros con LPJ Consultores, una agencia que trabaja con más de 15 aseguradoras. Si tiene algún seguro por renovar o quiere comparar lo que paga hoy, con gusto le ayudo. Aquí puede pedir una cotización'],
    ['Carro o moto', 'seguros/seguro-de-autos.html', 'Hola, ¿cuándo se le vence el seguro del carro? Le puedo comparar precios y coberturas con varias aseguradoras, sin compromiso. Mándeme la placa o pida el valor aquí'],
    ['Hogar', 'seguros/seguro-de-hogar.html', 'Hola, ¿tiene asegurado su apartamento o su casa? Un seguro de hogar suele costar menos de lo que la gente cree y cubre daños por agua, robo y responsabilidad con los vecinos. Le cotizo con varias aseguradoras, aquí puede empezar'],
    ['Arriendo', 'seguros/seguro-de-arrendamiento.html', 'Hola, ¿tiene un inmueble arrendado o por arrendar? Con un seguro de arrendamiento, si el inquilino deja de pagar, la aseguradora le responde por el canon y la administración. Le ayudo con el estudio del inquilino, aquí puede empezar'],
    ['Vida', '', 'Hola, si tiene personas que dependen de usted vale la pena revisar cuánto costaría protegerlas con un seguro de vida. Le hago la cotización sin compromiso, aquí puede empezar'],
    ['Salud', '', 'Hola, le puedo comparar planes de medicina prepagada y pólizas de salud de varias compañías para que vea cuál le sirve más y cuánto cuesta. Sin compromiso, aquí puede pedir la cotización'],
    ['Pyme', 'seguros/seguro-pyme-multirriesgo.html', 'Hola, ¿el negocio tiene póliza? Una pyme puede asegurar el local, la mercancía, los equipos y la responsabilidad con clientes en una sola póliza. Le hago la cotización con varias aseguradoras sin costo, aquí puede empezar'],
    ['Cumplimiento', 'seguros/poliza-de-cumplimiento.html', 'Hola, si su empresa contrata con el Estado o con privados y le piden pólizas de cumplimiento, se las tramito rápido con varias aseguradoras para que no pierda el proceso. Mándeme el contrato o pídala aquí'],
    ['Empleados', 'seguros/vida-grupo-y-salud-colectiva.html', 'Hola, ¿la empresa tiene algún seguro para los empleados? Una póliza de vida grupo o de salud colectiva ayuda a retener al equipo y suele costar menos de lo que se piensa. Le preparo una propuesta sin compromiso aquí'],
    ['Copropiedades', 'seguros/seguro-para-copropiedades.html', 'Hola, ¿la póliza del edificio o conjunto ya se renovó? Le puedo comparar la que tienen hoy con otras aseguradoras para mejorar el precio o las coberturas, sin costo para la administración. Aquí puede empezar']
  ];
  function enlaceAliado(codigo, pagina) { return 'https://laprimajusta.co/' + (pagina || '') + '?a=' + encodeURIComponent(codigo); }
  function copiar(texto, boton) {
    var ok = function () { var t0 = boton.textContent; boton.textContent = 'Copiado'; setTimeout(function () { boton.textContent = t0; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(ok, function () { window.prompt('Copie el texto', texto); });
    else window.prompt('Copie el texto', texto);
  }
  function tarjetaKit(codigo) {
    if (!codigo) return '';
    var base = enlaceAliado(codigo, '');
    var qr = 'https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data=' + encodeURIComponent(base);
    var msgBase = 'Hola, si necesita cotizar un seguro puede hablar con Justa, la asesora virtual de LPJ Consultores, a cualquier hora. Le responde al instante y yo le acompaño hasta que la póliza quede lista ' + base;
    return '<div class="tarjeta kit-venta"><h3>Su Justa personal</h3>' +
      '<div class="kit-cab"><div class="kit-qr"><img src="' + E(qr) + '" alt="Código QR de su enlace personal" width="132" height="132" loading="lazy"><a class="enlace" href="' + E(qr) + '" target="_blank" rel="noopener" download="mi-enlace-lpj.png">Descargar QR</a></div><div>' +
      '<p class="ayuda">Comparta este enlace con sus clientes o ponga el QR en su tarjeta, su perfil de WhatsApp o su oficina. Lo que coticen con Justa por aquí queda a su nombre, entra a sus negocios y le avisamos por correo. Justa atiende a su cliente a cualquier hora y usted no tiene que volver a pedir los datos.</p>' +
      '<div class="kit-enlace"><code>' + E(base) + '</code><button type="button" class="btn btn-s btn-chico" data-copiar-enlace>Copiar enlace</button>' +
      '<a class="btn btn-p btn-chico" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(msgBase) + '">Enviar por WhatsApp</a></div></div></div>' +
      '<details class="kit-mensajes"><summary>Mensajes listos para WhatsApp (' + KIT_VENTA.length + ')</summary>' +
      KIT_VENTA.map(function (k, i) {
        var msg = k[2] + ' ' + enlaceAliado(codigo, k[1]);
        return '<details class="kit-item"><summary>' + E(k[0]) + '</summary><p>' + E(msg) + '</p><div class="acciones">' +
          '<button type="button" class="btn btn-t btn-chico" data-kit-copiar="' + i + '">Copiar mensaje</button> ' +
          '<a class="btn btn-p btn-chico" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(msg) + '">Enviar por WhatsApp</a></div></details>';
      }).join('') + '</details></div>';
  }
  function activarKit(t, codigo) {
    var b = t.querySelector('[data-copiar-enlace]');
    if (b) b.addEventListener('click', function () { copiar(enlaceAliado(codigo, ''), b); });
    t.querySelectorAll('[data-kit-copiar]').forEach(function (x) {
      x.addEventListener('click', function () { var k = KIT_VENTA[Number(x.getAttribute('data-kit-copiar'))]; copiar(k[2] + ' ' + enlaceAliado(codigo, k[1]), x); });
    });
  }

  // ---------- Ruta de arranque del aliado nuevo ----------
  function tarjetaRuta(estV, cat, apro, ops) {
    var n1 = cat[0];
    var nivel1 = acadOmitida || !!(n1 && n1.lecciones.every(function (l) { return apro[l[0]]; }));
    var sig1 = n1 && n1.lecciones.filter(function (l) { return !apro[l[0]]; })[0];
    var pasos = [
      ['Firmar su contrato', 'Datos, documentos y firma en línea. Sin el contrato no se pueden pedir cotizaciones formales.', estV === 'firmado' || estV === 'aprobado', 'Completar mi vinculación', 'ir:vinculacion'],
      ['Aprobar el nivel 1 de la Academia', acadOmitida ? 'Eligió no hacer la Academia porque ya conoce los seguros.' : (n1 ? 'Nivel 1, ' + n1.nombre + '. Es opcional. Justa le enseña cada lección y la aprueba con un quiz.' : 'Las primeras lecciones con Justa.'), nivel1, 'Estudiar ahora', sig1 ? 'est:' + sig1[0] : 'ir:academia'],
      ['Registrar su primer cliente', 'Cuéntele a Justa de un conocido que necesite un seguro y queda en sus negocios con seguimiento.', ops.length > 0, 'Registrar un cliente', 'chat:Quiero registrar mi primer cliente en mis negocios.'],
      ['Pedir su primera cotización', 'Con los datos del cliente, el equipo de LPJ cotiza con varias aseguradoras.', ops.some(function (o) { return o.solicitud_ref || ['cotizando', 'propuesta', 'negociacion', 'ganada'].indexOf(o.etapa) > -1; }), 'Pedir una cotización', 'chat:Quiero pedir una cotización formal para un cliente.']
    ];
    var hechos = pasos.filter(function (p) { return p[2]; }).length;
    if (hechos === pasos.length) return '';
    var actual = pasos.findIndex(function (p) { return !p[2]; });
    return '<div class="tarjeta ruta-arranque"><div class="ruta-cab"><h3>Su ruta de arranque</h3><span>' + hechos + ' de ' + pasos.length + '</span></div>' +
      '<div class="barra-nivel"><span style="width:' + Math.max(4, 100 * hechos / pasos.length) + '%"></span></div><ol class="ruta-pasos">' +
      pasos.map(function (p, i) {
        return '<li class="' + (p[2] ? 'hecho' : i === actual ? 'actual' : '') + '"><div><b>' + E(p[0]) + '</b><small>' + E(p[1]) + '</small></div>' +
          (p[2] ? '<span class="ruta-ok">Listo</span>' : i === actual ? '<button type="button" class="btn btn-p btn-chico" data-ruta="' + E(p[4]) + '">' + E(p[3]) + '</button>' : '') + '</li>';
      }).join('') + '</ol></div>';
  }

  // La misma ruta de arranque se muestra arriba de la vinculación hasta que el aliado la complete.
  async function rutaEnVinculacion(estV) {
    var caja = $('vincRuta');
    if (!caja) return;
    var r = await Promise.all([L.academiaProgreso().catch(function () { return []; }), L.misOportunidades().catch(function () { return []; }), L.miAcademiaOmitida().catch(function () { return false; })]);
    acadOmitida = !!r[2];
    var apro = {}; (r[0] || []).forEach(function (p) { if (p.aprobada) apro[p.leccion] = p; });
    caja.innerHTML = tarjetaRuta(estV, window.LPJ_ACADEMIA || [], apro, r[1] || []);
    caja.querySelectorAll('[data-ruta]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-ruta'), i = v.indexOf(':'), tipo = v.slice(0, i), arg = v.slice(i + 1);
        if (tipo === 'ir') { if (arg === 'vinculacion') { var f = $('fVinc'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); } else pestanaPortal(arg); }
        else if (tipo === 'est') estudiar(arg); else preguntarChat(arg);
      });
    });
  }

  function renCount(ren) { var n = (ren || []).length; return n ? n + ' renovaci' + (n === 1 ? 'ón' : 'ones') + ' en 45 días' : 'Sin renovaciones en 45 días'; }

  async function pintarInicio() {
    var t = $('tInicio');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var r = await Promise.all([
      L.nivelAliado().catch(function () { return null; }), L.cupoAliado().catch(function () { return null; }),
      L.misOportunidades().catch(function () { return []; }), L.renovacionesAliado(45).catch(function () { return []; }),
      L.academiaProgreso().catch(function () { return []; }), L.vinculacion().catch(function () { return null; }),
      L.miCodigoAliado().catch(function () { return null; }),
      L.miAcademiaOmitida().catch(function () { return false; }), (NOTICIAS_ALIADOS ? L.noticiasAliados(3).catch(function () { return []; }) : Promise.resolve([]))
    ]);
    acadOmitida = !!r[7];
    var noticias = r[8] || [];
    var vinc = r[5], estV = vinc ? vinc.estado : 'pendiente';
    var codigo = r[6];
    var nivel = r[0], cupo = r[1] || {}, ops = r[2] || [], ren = r[3] || [], prog = r[4] || [];
    var hoy = hoyISO();
    var abiertas = ops.filter(function (o) { return o.etapa !== 'ganada' && o.etapa !== 'perdida'; });
    var pend = abiertas.filter(function (o) { return o.proximo_seguimiento && o.proximo_seguimiento <= hoy; });
    var cat = window.LPJ_ACADEMIA || [], total = 0, aprob = 0, apro = {};
    prog.forEach(function (p) { if (p.aprobada) apro[p.leccion] = p; });
    var sig = null;
    cat.forEach(function (n) { n.lecciones.forEach(function (l) { total++; if (apro[l[0]]) aprob++; else if (!sig) sig = { id: l[0], nombre: l[1], nivel: n.nivel, nivelNombre: n.nombre }; }); });
    var pctAc = total ? Math.round(100 * aprob / total) : 0;
    var tasa = cupo.tasa_total == null ? '—' : String(cupo.tasa_total).replace('.', ',') + ' %';
    var acciones = [
      ['Valor estimado para un cliente', 'Necesito un valor estimado para un cliente.'],
      ['Pedir una cotización formal', 'Quiero pedir una cotización formal para un cliente.'],
      ['Documentos de un cliente', 'Necesito los documentos de la póliza de un cliente.'],
      ['Un cliente tuvo un siniestro', 'Un cliente mío tuvo un siniestro.'],
      ['Redactar un correo a un prospecto', 'Ayúdame a redactar un correo para un prospecto empresarial.'],
      ['Practicar una venta', 'Quiero practicar una venta. Haz de cliente difícil.']
    ];
    // Inicio compacto: cada dato aparece una sola vez (la Academia y el contrato van en la ruta mientras no esté completa).
    var ruta = tarjetaRuta(estV, cat, apro, ops);
    var kpis = [
      '<div><span>Cotizaciones formales disponibles</span><strong>' + (cupo.disponibles == null ? '—' : cupo.disponibles) + '</strong><small>Valores estimados ilimitados</small></div>',
      '<div><span>Emisión sobre cotización</span><strong>' + tasa + '</strong><small>Meta 10 %</small></div>',
      '<div><span>Negocios abiertos</span><strong>' + abiertas.length + '</strong><small>' + (renCount(ren)) + '</small></div>'
    ];
    if (!ruta && !acadOmitida && pctAc < 100) kpis.push('<div><span>Academia</span><strong>' + pctAc + ' %</strong><small>' + aprob + ' de ' + total + ' lecciones</small></div>');
    t.innerHTML =
      (estV === 'devuelto' ? '<div class="aviso-atencion"><span>El equipo le pidió ajustar algo en su vinculación.</span><button type="button" class="btn btn-p btn-chico" data-ir="vinculacion">Revisar mi vinculación</button></div>' : '') +
      ruta +
      '<div class="ini-cab">' +
        (esLevelup || !VER_NIVELES ? '' : '<div class="ini-nivel"><span class="ini-etq">Su nivel</span><strong>' + E(nivel ? nivel.nivel : 'Inicial') + '</strong>' +
          (nivel && nivel.siguiente ? '<small>Le faltan ' + L.pesos(nivel.falta_prima) + ' de prima recaudada para ' + E(nivel.siguiente) + '</small>' : '') + '</div>') +
        '<div class="ini-kpis k' + kpis.length + '">' + kpis.join('') + '</div></div>' + tarjetaKit(codigo) +
      '<div class="ini-grid dos">' +
        '<div class="tarjeta"><h3>Su día</h3>' +
          (pend.length ? '<h4>Seguimientos para hoy</h4><ul class="ini-lista">' + pend.slice(0, 6).map(function (o) { return '<li><b>' + E(o.cliente) + '</b><span>' + E([o.ramo, nombreEtapa[o.etapa]].filter(Boolean).join(' · ')) + (o.proximo_seguimiento < hoy ? ' · atrasado' : '') + '</span></li>'; }).join('') + '</ul>' : '<p class="nada">No tiene seguimientos pendientes hoy.</p>') +
          (ren.length ? '<h4>Renovaciones próximas</h4><ul class="ini-lista">' + ren.slice(0, 5).map(function (x) { return '<li><b>' + E(x.tomador || '') + '</b><span>' + E([x.ramo, x.aseguradora].filter(Boolean).join(' · ')) + ' · vence en ' + x.dias + ' días</span></li>'; }).join('') + '</ul>' : '') +
          '<button type="button" class="enlace" data-ir="negocios">Ver mis negocios</button></div>' +
        '<div class="tarjeta"><h3>Hacer ahora con Justa</h3><div class="ini-acciones">' +
          acciones.map(function (a, i) { return '<button type="button" class="ini-accion" data-preg="' + i + '">' + E(a[0]) + '</button>'; }).join('') + '</div></div>' +
      '</div>';
    t.querySelectorAll('[data-preg]').forEach(function (b) { b.addEventListener('click', function () { preguntarChat(acciones[Number(b.getAttribute('data-preg'))][1]); }); });
    t.querySelectorAll('[data-ir]').forEach(function (b) { b.addEventListener('click', function () { pestanaPortal(b.getAttribute('data-ir')); }); });
    t.querySelectorAll('[data-estudiar]').forEach(function (b) { b.addEventListener('click', function () { estudiar(b.getAttribute('data-estudiar')); }); });
    t.querySelectorAll('[data-ruta]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-ruta'), i = v.indexOf(':'), tipo = v.slice(0, i), arg = v.slice(i + 1);
        if (tipo === 'ir') pestanaPortal(arg); else if (tipo === 'est') estudiar(arg); else preguntarChat(arg);
      });
    });
    activarKit(t, codigo);
  }


  // Pensum de la Academia: niveles, tiempo sugerido y temas (lo ve el aliado y el equipo de LPJ).
  function tarjetaPensum(cat) {
    var n = 0; cat.forEach(function (x) { n += x.lecciones.length; });
    return '<details class="tarjeta pensum"><summary><b>Pensum de la Academia</b> <span class="ayuda">' + cat.length + ' niveles, ' + n + ' lecciones</span></summary>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Nivel</th><th>Tiempo sugerido</th><th>Lecciones</th><th>Al aprobarlo</th></tr></thead><tbody>' +
      cat.map(function (x) { return '<tr><td><b>' + x.nivel + '. ' + E(x.nombre) + '</b></td><td>' + E(x.semanas || '') + '</td><td>' + x.lecciones.map(function (l) { return E(l[1]); }).join('<br>') + '</td><td>Insignia ' + E(x.insignia) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="ayuda">Cada lección se estudia con Justa y se aprueba con 80 o más en el quiz. Al aprobar las ' + n + ' lecciones recibe el diploma de Asesor experto LPJ.</p></details>';
  }

  // Diploma imprimible (el navegador lo guarda como PDF).
  function diploma(nombre, fechaISO) {
    var f = new Date(fechaISO);
    var meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var fecha = f.getDate() + ' de ' + meses[f.getMonth()] + ' de ' + f.getFullYear();
    var logo = location.origin + '/img/logo.png';
    var w = window.open('', '_blank');
    if (!w) return;
    w.document.write('<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Diploma Academia LPJ</title><style>' +
      '@page{size:A4 landscape;margin:0}body{margin:0;font-family:Georgia,serif;color:#12263f}' +
      '.d{box-sizing:border-box;width:297mm;height:210mm;padding:18mm;display:flex}' +
      '.m{flex:1;border:3px solid #12263f;outline:1px solid #b08d3c;outline-offset:-10px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:12mm}' +
      'img{height:22mm;margin-bottom:8mm}h1{font-size:13pt;letter-spacing:.3em;font-weight:normal;margin:0 0 6mm;color:#b08d3c}' +
      '.n{font-size:30pt;margin:4mm 0 6mm;border-bottom:1px solid #b08d3c;padding:0 12mm 3mm}' +
      'p{font-size:13pt;line-height:1.6;max-width:200mm;margin:0}.t{font-size:20pt;font-weight:bold;margin:4mm 0}' +
      '.f{display:flex;gap:40mm;margin-top:14mm;font-size:10pt}.f div{border-top:1px solid #12263f;padding-top:2mm;min-width:60mm}' +
      '</style></head><body><div class="d"><div class="m"><img src="' + logo + '" alt="LPJ Consultores"><h1>DIPLOMA</h1>' +
      '<p>LPJ Consultores certifica que</p><div class="n">' + E(nombre) + '</div>' +
      '<p>aprobó las cinco etapas de la</p><div class="t">Academia LPJ · Asesor experto en seguros</div>' +
      '<p>Fundamentos del seguro, seguros para personas, seguros para empresas, cumplimiento y servicio, y asesoría experta.</p>' +
      '<div class="f"><div>Bogotá, ' + fecha + '</div><div>LPJ Consultores</div></div></div></div>' +
      '<script>window.onload=function(){setTimeout(function(){window.print();},400);};<\/script></body></html>');
    w.document.close();
  }

  // ---------- Noticias de productos, campañas y concursos de las aseguradoras ----------
  var TIPO_NOTICIA = { producto: 'Producto', campana: 'Campaña', concurso: 'Concurso', novedad: 'Novedad' };
  function tarjetaNoticia(n) {
    return '<article class="noticia"><div class="noticia-cab"><span class="noticia-tipo t-' + E(n.tipo) + '">' + E(TIPO_NOTICIA[n.tipo] || n.tipo) + '</span>' +
      (n.aseguradora ? '<b>' + E(n.aseguradora) + '</b>' : '') + '<small>' + L.fecha(n.creado) + (n.vence ? ' · hasta el ' + L.fecha(n.vence + 'T12:00:00') : '') + '</small></div>' +
      '<h4>' + E(n.titulo) + '</h4><p>' + E(n.cuerpo).replace(/\n/g, '<br>') + '</p>' +
      (n.enlace ? '<a class="enlace" href="' + E(n.enlace) + '" target="_blank" rel="noopener">Ver más</a>' : '') + '</article>';
  }
  async function pintarNoticias() {
    var t = $('tNoticias');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var ns = [];
    try { ns = await L.noticiasAliados(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    t.innerHTML = '<div class="tarjeta"><h3>Noticias de las aseguradoras</h3><p class="ayuda">Productos nuevos, campañas y concursos de las aseguradoras con las que trabaja LPJ, para que les saque provecho con sus clientes. Pregúntele a Justa cómo ofrecer cualquiera de ellos.</p></div>' +
      (ns.length ? '<div class="noticias">' + ns.map(tarjetaNoticia).join('') + '</div>' : '<div class="vacio">Todavía no hay noticias. Aquí verá los productos, campañas y concursos que publique el equipo de LPJ.</div>');
  }

  function leccionNombre(id) { var n = null; (window.LPJ_ACADEMIA || []).forEach(function (x) { x.lecciones.forEach(function (l) { if (l[0] === id) n = { nombre: l[1], nivel: x.nivel }; }); }); return n; }
  function estudiar(id) { var l = leccionNombre(id); if (l) preguntarChat('Academia LPJ. Enséñame la lección "' + l.nombre + '" del nivel ' + l.nivel + ' (id ' + id + ').'); }
  function quiz(id) { var l = leccionNombre(id); if (l) preguntarChat('Academia LPJ. Estoy listo para el ' + (/simulacro/.test(id) ? 'simulacro' : 'quiz') + ' de la lección "' + l.nombre + '" (id ' + id + ').'); }

  // ---------- Academia: ruta de cinco niveles, avance e insignias ----------
  async function pintarAcademia() {
    var t = $('tAcademia');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var prog = [];
    try { var ra = await Promise.all([L.academiaProgreso(), L.miAcademiaOmitida().catch(function () { return false; })]); prog = ra[0] || []; acadOmitida = !!ra[1]; } catch (e) { prog = []; }
    var m = {}; prog.forEach(function (p) { m[p.leccion] = p; });
    var cat = window.LPJ_ACADEMIA || [];
    var total = 0, aprob = 0;
    cat.forEach(function (n) { n.lecciones.forEach(function (l) { total++; if (m[l[0]] && m[l[0]].aprobada) aprob++; }); });
    var insignias = cat.map(function (n) {
      var ok = n.lecciones.every(function (l) { return m[l[0]] && m[l[0]].aprobada; });
      return '<div class="insignia' + (ok ? ' ganada' : '') + '"><span>' + n.nivel + '</span><b>' + E(n.insignia) + '</b><small>' + (ok ? 'Obtenida' : 'Pendiente') + '</small></div>';
    }).join('');
    t.innerHTML =
      '<div class="tarjeta acad-cab"><div><h3>Academia LPJ</h3><p class="ayuda">Una ruta de cinco niveles para volverse asesor profesional de seguros. Sigue los cinco temas de la certificación de idoneidad (contrato de seguro, ramos, riesgos, SARLAFT y consumidor financiero) y suma lo que hace vender, como diagnóstico, propuestas, objeciones y negociación con aseguradoras. Cada lección se estudia con Justa y se aprueba con un quiz de 80 o más.</p><p class="ayuda">La Academia es opcional. Si ya conoce los seguros puede saltársela y cotizar igual, o tomar solo las lecciones que le sirvan.</p>' +
        '<div class="acciones"><button type="button" class="btn btn-t btn-chico" id="btnOmitirAcad">' + (acadOmitida ? 'Retomar la Academia' : 'Ya conozco los seguros, no haré los cursos') + '</button>' + (total && aprob === total ? ' <button type="button" class="btn btn-p btn-chico" id="btnDiploma">Descargar mi diploma</button>' : '') + '</div></div>' +
        '<div class="acad-avance"><strong>' + (total ? Math.round(100 * aprob / total) : 0) + ' %</strong><span>' + aprob + ' de ' + total + ' lecciones aprobadas</span><div class="barra-nivel"><span style="width:' + Math.max(3, total ? 100 * aprob / total : 0) + '%"></span></div></div></div>' +
      (acadOmitida ? '<div class="aviso-atencion"><span>Marcó que no hará los cursos. Su ruta de arranque ya no se los pide. Si quiere, igual puede estudiar cualquier lección.</span></div>' : '') +
      '<div class="insignias">' + insignias + '</div>' +
      tarjetaPensum(cat) +
      cat.map(function (n) {
        var hechas = n.lecciones.filter(function (l) { return m[l[0]] && m[l[0]].aprobada; }).length;
        return '<div class="tarjeta acad-nivel"><div class="acad-nivel-cab"><h3>Nivel ' + n.nivel + ' · ' + E(n.nombre) + '</h3><span>' + E(n.semanas) + ' · ' + hechas + ' de ' + n.lecciones.length + '</span></div>' +
          '<ul class="acad-lecciones">' + n.lecciones.map(function (l) {
            var p = m[l[0]], est = p && p.aprobada ? 'aprobada' : p ? 'intento' : 'pendiente';
            var txt = est === 'aprobada' ? 'Aprobada · ' + p.mejor + ' / 100' : est === 'intento' ? 'Mejor puntaje ' + p.mejor + ' / 100 · ' + p.intentos + ' intento' + (p.intentos > 1 ? 's' : '') : 'Pendiente';
            return '<li class="acad-' + est + '"><div><b>' + E(l[1]) + '</b><small>' + E(txt) + (p && p.nota && !p.aprobada ? ' · ' + E(/^repas/i.test(p.nota) ? p.nota : 'Repasar ' + p.nota) : '') + '</small></div>' +
              '<div class="acad-btns"><button type="button" class="btn btn-t" data-estudiar="' + E(l[0]) + '">Estudiar</button><button type="button" class="btn btn-s" data-quiz="' + E(l[0]) + '">' + (/simulacro/.test(l[0]) ? 'Simulacro' : 'Quiz') + '</button></div></li>';
          }).join('') + '</ul></div>';
      }).join('') +
      '<div class="tarjeta"><h3>Certificación de idoneidad</h3><p class="ayuda">Al terminar el nivel 4 está preparado para el examen de idoneidad que exige la Superintendencia Financiera a quienes intermedian seguros. Pregúntele a Justa por los requisitos y organismos certificadores, o pídale un simulacro completo del examen.</p>' +
        '<button type="button" class="btn btn-s" id="btnIdon">Preguntar por la certificación</button></div>';
    t.querySelectorAll('[data-estudiar]').forEach(function (b) { b.addEventListener('click', function () { estudiar(b.getAttribute('data-estudiar')); }); });
    t.querySelectorAll('[data-quiz]').forEach(function (b) { b.addEventListener('click', function () { quiz(b.getAttribute('data-quiz')); }); });
    $('btnOmitirAcad').addEventListener('click', async function () {
      this.disabled = true;
      try { await L.marcarAcademia(!acadOmitida); } catch (e) { this.disabled = false; return; }
      pintarAcademia();
    });
    if ($('btnDiploma')) $('btnDiploma').addEventListener('click', function () {
      var ult = prog.reduce(function (a, p) { return p.actualizado && p.actualizado > a ? p.actualizado : a; }, '');
      diploma(perfil && perfil.nombre ? perfil.nombre : usuario.email, ult || new Date().toISOString());
    });
    $('btnIdon').addEventListener('click', function () { preguntarChat('¿Qué necesito para certificarme en idoneidad como intermediario de seguros y cómo me preparo?'); });
  }

  // ---------- Rendimiento (aliados): cotizaciones vs. emisiones por ramo, meta 10 % ----------
  async function pintarRendimiento() {
    var t = $('tRendimiento');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var ramos, cupo, nivel = null, niveles = [], tiempos = null;
    var cupoR = [];
    try { cupoR = await L.cupoRamos() || []; } catch (e) { cupoR = []; }
    try { var r = await Promise.all([L.rendimientoAliado(180), L.cupoAliado(), L.nivelAliado().catch(function () { return null; }), L.nivelesAliado().catch(function () { return []; }), L.tiemposLpj().catch(function () { return null; }), L.controlCotizacion(null, null, false).catch(function () { return null; })]); ramos = r[0] || []; cupo = r[1]; nivel = r[2]; niveles = r[3] || []; tiempos = r[4]; var ctl = r[5]; }
    catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var color = { verde: 'sem-verde', amarillo: 'sem-amarillo', rojo: 'sem-rojo', 'en curso': 'sem-curso' };
    var texto = { verde: 'Va muy bien', amarillo: 'Hay que cerrar más', rojo: 'En riesgo', 'en curso': 'Aún pocas cotizaciones' };
    var c = cupo || { cotizaciones_total: 0, emisiones_total: 0, tasa_total: null, disponibles: 8, cupo_mes: 8, cotizaciones_mes: 0, etapa: 'inicio', estado: 'en curso' };
    var tasa = c.tasa_total == null ? '—' : String(c.tasa_total).replace('.', ',') + ' %';
    var cupoTxt = c.etapa === 'inicio'
      ? 'Tiene <b>' + c.disponibles + ' de 8</b> cotizaciones formales para empezar. Con su primera póliza emitida se le abre el cupo mensual.'
      : 'Este mes lleva <b>' + c.cotizaciones_mes + '</b> cotizaciones formales y le quedan <b>' + c.disponibles + '</b> (cupo de ' + c.cupo_mes + ': 10 por cada póliza emitida en los últimos 90 días, mínimo 4).';
    var barra = function (p) { var v = Math.max(0, Math.min(100, (Number(p) || 0) * 5)); return '<div class="barra-meta"><span style="width:' + v + '%"></span><i title="Meta 10 %"></i></div>'; };
    var nivelHtml = '';
    if (nivel && VER_NIVELES) {
      var avance = nivel.siguiente ? Math.max(4, Math.min(100, 100 * (Number(nivel.prima_12m) || 0) / ((Number(nivel.prima_12m) || 0) + (Number(nivel.falta_prima) || 1)))) : 100;
      nivelHtml = '<div class="tarjeta nivel-aliado"><h3>Nivel ' + E(nivel.nivel) + '</h3>' +
        '<p class="ayuda">' + E(nivel.nivel_beneficios || '') + '</p>' +
        (nivel.siguiente ? '<div class="barra-nivel"><span style="width:' + avance + '%"></span></div>' +
          '<p>Para subir a <b>' + E(nivel.siguiente) + '</b> (' + E(String(nivel.siguiente_porcentaje).replace('.', ',')) + ' %) le faltan <b>' + L.pesos(nivel.falta_prima) + '</b> de prima recaudada en los últimos 12 meses' +
          (Number(nivel.falta_tasa) > 0 ? ' y subir su emisión ' + E(String(nivel.falta_tasa).replace('.', ',')) + ' puntos' : '') + '.</p>'
          : '<p>Está en el nivel más alto. ¡Gracias por su producción!</p>') +
        (niveles.length ? '<details><summary>Ver la escala completa</summary><div class="tabla-scroll"><table class="tabla"><thead><tr><th>Nivel</th><th class="num">Prima recaudada en 12 meses</th><th class="num">Emisión mínima</th><th class="num">Su comisión</th><th>Beneficios</th></tr></thead><tbody>' +
          niveles.map(function (n) { return '<tr><td><b>' + E(n.nombre) + '</b></td><td class="num">' + (Number(n.prima_minima) ? 'desde ' + L.pesos(n.prima_minima) : '—') + '</td><td class="num">' + (Number(n.tasa_minima) ? E(String(n.tasa_minima).replace('.', ',')) + ' %' : '—') + '</td><td class="num">' + E(String(n.porcentaje).replace('.', ',')) + ' %</td><td>' + E(n.beneficios || '') + '</td></tr>'; }).join('') +
          '</tbody></table></div><p class="ayuda">Cuenta la prima sin IVA que sus clientes ya pagaron en todas sus pólizas con LPJ. El porcentaje del nivel se paga en las pólizas de comisión alta (15 % o más de la aseguradora, como cumplimiento, PYME, RC o vida); las de comisión baja (ARL, autos, salud, SOAT) pagan siempre 60 %, pero suman para subir de nivel. El nivel se revisa cada trimestre y aplica a las pólizas nuevas.</p></details>' : '') + '</div>';
    }
    var horas = function (h) { h = Number(h); if (!(h >= 0)) return '—'; return h < 1 ? Math.max(1, Math.round(h * 60)) + ' min' : h < 24 ? String(Math.round(h * 10) / 10).replace('.', ',') + ' h' : String(Math.round(h / 24 * 10) / 10).replace('.', ',') + ' días'; };
    var velHtml = tiempos ? '<div class="tarjeta"><h3>Así le respondemos</h3><div class="resumen-cartera">' +
      '<div><span>Primera respuesta del equipo (mediana, 90 días)</span><strong>' + horas(tiempos.mediana_horas) + '</strong></div>' +
      '<div><span>Solicitudes respondidas el mismo día</span><strong>' + (tiempos.pct_mismo_dia == null ? '—' : tiempos.pct_mismo_dia + ' %') + '</strong></div>' +
      (tiempos.mis_solicitudes ? '<div><span>Sus solicitudes (mediana)</span><strong>' + horas(tiempos.mi_mediana_horas) + '</strong></div>' : '') +
      '<div><span>Pago de comisiones</span><strong>Los 30 de cada mes</strong></div></div>' +
      '<p class="ayuda">Lo que llega antes de las 2:30 p. m. se atiende el mismo día hábil. Lo que depende de la aseguradora sigue sus tiempos, y aquí le mostramos el avance.</p></div>' : '';
    var bloqueados = cupoR.filter(function (x) { return x.bloqueado; });
    var MOT = { ramo_bloqueado: '', sin_cupo: 'Ya usó las cotizaciones formales de este mes. Con cada póliza emitida se le abren 10 más.',
      rojo_sin_documentos: 'Su emisión va por debajo del 5 %: sus cotizaciones formales necesitan los documentos del cliente (SARLAFT firmado, RUT o cédula y póliza actual).',
      resultados_pendientes: 'Tiene ' + (ctl && ctl.vencidas_sin_resultado) + ' cotizaciones de más de 30 días sin resultado. Actualícelas en Mis negocios (emitió, perdió o sigue) para volver a pedir cotizaciones formales.',
      por_aprobar: 'Ya pidió cotizaciones formales para 2 clientes, el límite mientras aprobamos su vinculación. A esos mismos clientes les puede seguir cotizando otros ramos. Con la aprobación, en máximo 2 días hábiles, queda con el cupo completo.' };
    var mot = ctl ? (ctl.motivos || []).filter(function (x) { return MOT[x]; }) : [];
    var avisoCtl = mot.length && !ctl.excepcion_hasta ? '<div class="tarjeta aviso-control"><h3>Sus cotizaciones formales están en pausa</h3><ul>' + mot.map(function (x) { return '<li>' + E(MOT[x]) + '</li>'; }).join('') + '</ul><p class="ayuda">Los valores estimados de Justa siguen ilimitados. Las solicitudes de quienes emiten se atienden primero.</p></div>' : '';
    var cupoHtml = '<div class="tarjeta"><h3>Sus cotizaciones formales por ramo</h3>' +
      '<p class="ayuda">Cada ramo arranca con 10 cotizaciones formales, y cada póliza que emite en ese ramo le abre 10 más (la meta es emitir 1 de cada 10). Si se le acaban en un ramo, ese ramo queda en pausa hasta que emita y los demás siguen abiertos. Se cuentan los últimos 12 meses, con un máximo de 60 por ramo. Los valores estimados que le da Justa son ilimitados y no gastan cupo.</p>' +
      (bloqueados.length ? '<p class="alerta-texto">En pausa por ahora ' + E(bloqueados.map(function (x) { return x.ramo; }).join(', ')) + '. Emitiendo en esos ramos se le vuelven a abrir.</p>' : '') +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Ramo</th><th class="num">Cotizadas</th><th class="num">Emitidas</th><th class="num">Disponibles</th><th>Estado</th></tr></thead><tbody>' +
      cupoR.map(function (x) {
        return '<tr><td><b>' + E(x.ramo) + '</b></td><td class="num">' + x.cotizaciones + '</td><td class="num">' + x.emisiones + '</td><td class="num">' + x.disponibles + ' de ' + x.cupo + '</td>' +
          '<td>' + (x.bloqueado ? '<span class="chip chip-rojo">En pausa hasta que emita</span>' : x.disponibles <= 2 ? '<span class="chip chip-ambar">Quedan pocas</span>' : '<span class="chip chip-verde">Abierto</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    t.innerHTML = avisoCtl + nivelHtml + cupoHtml + velHtml + '<div class="tarjeta"><h3>Su rendimiento del último año</h3>' +
      '<div class="resumen-cartera">' +
        '<div><span>Cotizaciones pedidas</span><strong>' + c.cotizaciones_total + '</strong></div>' +
        '<div><span>Pólizas emitidas</span><strong>' + c.emisiones_total + '</strong></div>' +
        '<div class="' + (c.estado === 'rojo' ? 'alerta' : '') + '"><span>Emisión sobre cotización (meta 10 %)</span><strong>' + tasa + '</strong></div>' +
        '<div class="' + (bloqueados.length ? 'alerta' : '') + '"><span>Ramos en pausa</span><strong>' + bloqueados.length + '</strong></div>' +
      '</div><p class="ayuda">Para empresas y negocios grandes, la cotización formal se pide con los documentos del cliente (SARLAFT firmado, RUT o cámara de comercio y póliza actual), que son los mismos que se necesitan para emitir. Las cotizaciones formales vencen a los 30 días, así que reporte el resultado en Mis negocios. Quienes emiten se atienden primero.</p></div>' +
      '<div class="tarjeta"><h3>Por ramo (últimos 6 meses)</h3>' +
      (ramos.length ? '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Ramo</th><th class="num">Cotizadas</th><th class="num">Emitidas</th><th class="num">Prima emitida</th><th>Emisión</th><th>Estado</th></tr></thead><tbody>' +
        ramos.map(function (x) {
          return '<tr><td><b>' + E(x.ramo) + '</b></td><td class="num">' + x.cotizaciones + '</td><td class="num">' + x.emisiones + '</td>' +
            '<td class="num">' + (Number(x.prima_emitida) ? L.pesos(x.prima_emitida) : '—') + '</td>' +
            '<td>' + (x.tasa == null ? '—' : String(x.tasa).replace('.', ',') + ' %') + barra(x.tasa) + '</td>' +
            '<td><span class="badge ' + (color[x.semaforo] || '') + '">' + (texto[x.semaforo] || E(x.semaforo)) + '</span></td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="vacio">Cuando pida su primera cotización, aquí verá cuánto cotiza y cuánto emite en cada ramo.</div>') +
      '<p class="ayuda">La meta es emitir al menos 1 de cada 10 cotizaciones en cada ramo. Cotice con el negocio claro: datos completos, fecha de vencimiento y la intención real del cliente. Presente siempre la cotización en una llamada y haga seguimiento a las 48 horas. Si quiere practicar el cierre, pídaselo a Justa.</p></div>';
  }

  // ---------- Comisiones (aliados) ----------
  async function pintarComisiones() {
    var t = $('tComisiones');
    if (!esAliado) { t.innerHTML = ''; return; }
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var cs;
    try { cs = await L.comisionesDe(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!cs.length) { t.innerHTML = '<div class="vacio">Aquí verá la comisión de cada póliza que nos traiga: el valor, si la aseguradora ya la pagó y si ya se la giramos.</div>'; return; }
    var etiqueta = { causada: 'Esperando pago de la aseguradora', recibida: 'Recibida, por girarle', girada: 'Girada a usted' };
    var tot = { causada: 0, recibida: 0, girada: 0 };
    cs.forEach(function (c) { tot[c.estado] = (tot[c.estado] || 0) + (Number(c.valor) || 0); });
    t.innerHTML = '<div class="tarjeta"><h3>Sus comisiones</h3>' +
      '<div class="resumen-cartera"><div><span>Por cobrar a la aseguradora</span><strong>' + L.pesos(tot.causada) + '</strong></div>' +
      '<div><span>Lista para girarle</span><strong>' + L.pesos(tot.recibida) + '</strong></div>' +
      '<div><span>Ya girada</span><strong>' + L.pesos(tot.girada) + '</strong></div></div>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Cliente y póliza</th><th class="num">Prima</th>' + (esLevelup ? '' : '<th class="num">%</th>') + '<th class="num">Comisión</th><th>Estado</th></tr></thead><tbody>' +
      cs.map(function (c) {
        return '<tr><td><b>' + E(c.cliente || '—') + '</b><br><small>' + E(c.aseguradora || '') + (c.nota ? ' · ' + E(c.nota) : '') + '</small></td>' +
          '<td class="num">' + (c.prima ? L.pesos(c.prima) : '—') + '</td>' + (esLevelup ? '' : '<td class="num">' + (c.porcentaje ? E(String(c.porcentaje)) + '%' : '—') + '</td>') +
          '<td class="num">' + L.pesos(c.valor) + '</td><td><span class="badge com-' + E(c.estado) + '">' + etiqueta[c.estado] + '</span>' +
          (c.estado === 'girada' && c.fecha_girada ? '<small>el ' + L.fecha(c.fecha_girada) + '</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="ayuda">La comisión se gira cuando la aseguradora nos la paga, y la aseguradora la paga cuando el cliente paga la prima.</p></div>';
  }

  // ---------- Conversaciones ----------
  async function pintarConversaciones() {
    var t = $('tConversaciones');
    t.innerHTML = '<p class="nada">Cargando…</p>';
    var ms;
    try { ms = await L.misMensajes(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!ms.length) { t.innerHTML = '<div class="vacio">Sus conversaciones con el asistente y con su asesor aparecerán aquí.</div>'; return; }
    var grupos = {}, orden = [];
    ms.forEach(function (m) {
      var k = m.solicitud_id || 'general';
      if (!grupos[k]) { grupos[k] = []; orden.push(k); }
      grupos[k].push(m);
    });
    var porId = {};
    solicitudes.forEach(function (s) { porId[s.id] = s; });
    t.innerHTML = orden.reverse().map(function (k) {
      var s = porId[k];
      var titulo = s ? 'Solicitud #' + s.numero + ' · ' + (L.TIPOS_SOLICITUD[s.tipo] || '') : 'Preguntas generales';
      return '<div class="tarjeta"><h3>' + E(titulo) + '</h3><p class="fecha-charla">Desde el ' + L.fecha(grupos[k][0].creado, true) + '</p>' + charla(grupos[k]) +
        (s ? '<p class="pie-det"><button type="button" class="enlace" data-ir="' + E(s.id) + '">Ver la solicitud</button></p>' : '') + '</div>';
    }).join('');
    t.querySelectorAll('[data-ir]').forEach(function (b) { b.addEventListener('click', function () { location.hash = 's=' + b.getAttribute('data-ir'); }); });
  }

  function llenarDatos() {
    var ta = $('tarjetaAseg'), dest = $('fClave') && $('fClave').closest('.tarjeta');
    if (ta && dest && ta.parentNode && ta.parentNode.id === 'vincAseg') { dest.parentNode.insertBefore(ta, dest.nextSibling); var h3 = ta.querySelector('h3'); if (h3) h3.textContent = 'Aseguradoras con las que trabajo'; }
    var f = $('fDatos');
    f.correo.value = usuario.email;
    f.empresa.value = (perfil && perfil.empresa) || '';
    f.nit.value = (perfil && perfil.nit) || '';
    f.celular.value = (perfil && perfil.celular) || '';
    f.nombre.value = (perfil && perfil.nombre) || '';
    ver('lblRecWa', esAliado); f.recwa.checked = !!(perfil && perfil.recordatorio_whatsapp);
    mensaje(f, '');
    mensaje($('fClave'), '');
    pintarAseguradoras();
  }

  // ---------- Aseguradoras del aliado: claves propias (las marca él) y con cuáles le cotiza LPJ ----------
  async function pintarAseguradoras() {
    var caja = $('tarjetaAseg'), f = $('fAseg');
    if (!caja || !f) return;
    if (!esAliado) { caja.classList.add('oculto'); return; }
    var d = null;
    try { d = await L.misAseguradoras(); } catch (e) { d = null; }
    if (!d) { caja.classList.add('oculto'); return; }   // la base de datos aún no tiene esta función
    var mias = d.claves_propias || [], bajo = mias.map(function (x) { return x.toLowerCase(); });
    $('asegOpciones').innerHTML = L.ASEGURADORAS.map(function (n) {
      return '<label class="check"><input type="checkbox" name="aseg" value="' + E(n) + '"' + (bajo.indexOf(n.toLowerCase()) >= 0 ? ' checked' : '') + '> <span>' + E(n) + '</span></label>';
    }).join('');
    var conocidas = L.ASEGURADORAS.map(function (x) { return x.toLowerCase(); });
    f.otras.value = mias.filter(function (x) { return conocidas.indexOf(x.toLowerCase()) < 0; }).join(', ');
    var cot = d.cotizar_con || [];
    $('asegCotizar').textContent = cot.length ? 'LPJ le cotiza con ' + cot.join(', ') + (d.aseguradoras_nota ? '. ' + d.aseguradoras_nota : '.') : '';
    mensaje(f, '');
    caja.classList.remove('oculto');
    if (!f.getAttribute('data-listo')) {
      f.setAttribute('data-listo', '1');
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var b = f.querySelector('[type=submit]'), lista = [], vistos = {};
        f.querySelectorAll('input[name=aseg]:checked').forEach(function (c) { lista.push(c.value); });
        f.otras.value.split(/[,;]/).forEach(function (x) { x = x.trim(); if (x) lista.push(x); });
        lista = lista.filter(function (x) { var k = x.toLowerCase(); if (vistos[k]) return false; vistos[k] = 1; return true; });
        b.disabled = true;
        try { await L.guardarMisClaves(lista); mensaje(f, 'Aseguradoras guardadas.', true); }
        catch (e) { mensaje(f, L.error(e)); }
        b.disabled = false;
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
