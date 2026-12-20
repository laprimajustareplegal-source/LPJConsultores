/* Panel del asesor — LPJ */
(function () {
  'use strict';
  var C = window.LPJ_CONFIG || {};
  var L = window.LPJ;
  var E = L.escapar;
  var todas = [], perfiles = {}, filtro = 'atender', actual = null, saliendo = false;
  var aliados = {};   // usuario_id -> fila de aliados

  function $(id) { return document.getElementById(id); }
  function ver(id, si) { $(id).classList.toggle('oculto', !si); }
  function mensaje(form, texto, ok) {
    var m = form.querySelector('.msg');
    m.textContent = texto || '';
    m.className = 'msg' + (texto ? (ok ? ' ok' : ' err') : '');
  }
  function celularWa(c) {
    var n = String(c || '').replace(/\D/g, '');
    if (n.length === 10 && n.charAt(0) === '3') n = '57' + n;
    return n.length >= 10 ? n : '';
  }

  async function iniciar() {
    if (!L.configurado) { ver('cargando', false); ver('sinConfig', true); return; }
    $('fIngresar').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      b.disabled = true; mensaje(f, '');
      try { await L.ingresar(f.correo.value.trim().toLowerCase(), f.clave.value); f.reset(); await entrar(); }
      catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
    $('btnSalir').addEventListener('click', salir);
    $('btnSalir2').addEventListener('click', salir);
    $('btnRecargar').addEventListener('click', function () { cargar(); });
    $('btnAliados').addEventListener('click', verAliados);
    $('btnOportunidades').addEventListener('click', verOportunidades);
    $('diasOpo').addEventListener('change', pintarOportunidades);
    $('origenOpo').addEventListener('change', pintarOportunidades);
    if ($('btnHistorico')) $('btnHistorico').addEventListener('click', function () { historico(true); });
    $('btnFormularios').addEventListener('click', verFormularios);
    $('btnPreguntas').addEventListener('click', verPreguntas);
    $('btnComisiones').addEventListener('click', verComisionesRamo);
    $('btnMetricas').addEventListener('click', verMetricas);
    $('diasMetricas').addEventListener('change', pintarMetricas);
    $('btnUsuarios').addEventListener('click', verUsuarios);
    $('btnJusta').addEventListener('click', verJusta);
    $('filtroUsuarios').addEventListener('change', pintarListaUsuarios);
    $('buscarUsuarios').addEventListener('input', pintarListaUsuarios);
    $('btnCsvUsuarios').addEventListener('click', csvUsuarios);
    $('fNuevoFormulario').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, a = f.archivo.files && f.archivo.files[0], b = f.querySelector('[type=submit]');
      if (!f.nombre.value.trim()) return mensaje(f, 'Escriba el nombre del formulario.');
      var enlace = f.url.value.trim();
      if (!a && !enlace) return mensaje(f, 'Elija el archivo o escriba el enlace.');
      if (!a && !/^https:\/\//.test(enlace)) return mensaje(f, 'El enlace debe empezar por https://');
      if (a && a.size > 15 * 1024 * 1024) return mensaje(f, 'El archivo pesa más de 15 MB.');
      b.disabled = true; mensaje(f, 'Subiendo…', true);
      try { await L.subirFormulario(a || null, { url: a ? '' : enlace, nombre: f.nombre.value.trim(), aseguradora: f.aseguradora.value.trim(), ramo: f.ramo.value.trim(), para: f.para.value.trim() }); f.reset(); mensaje(f, 'Listo, quedó publicado.', true); await pintarFormularios(); }
      catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
    if ($('fNuevaComGen')) $('fNuevaComGen').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, ramo = f.ramo.value.trim(), pct = numPct(f.pct.value);
      if (!ramo) return mensaje(f, 'Escriba el ramo.');
      if (Number.isNaN(pct)) return mensaje(f, 'El porcentaje va de 0 a 100.');
      try { await L.guardarComisionGenerica(ramo, pct, '', 200); f.ramo.value = ''; f.pct.value = ''; mensaje(f, 'Agregado.', true); await pintarComGen(); }
      catch (e) { mensaje(f, L.error(e)); }
    });
    $('btnResumen').addEventListener('click', verResumen);
    $('btnEquipo').addEventListener('click', verEquipo);
    $('btnSolicitudes').addEventListener('click', function () { vista('vPanel'); });
    $('fNuevoEquipo').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]'), correo = f.correo.value.trim().toLowerCase();
      if (!correo) return mensaje(f, 'Escriba el correo de la cuenta.');
      b.disabled = true; mensaje(f, '');
      try {
        var p = await L.perfilPorCorreo(correo);
        if (!p) mensaje(f, 'No hay una cuenta con ese correo. Primero debe crearla en laprimajusta.co.');
        else { await L.agregarEquipo(p.id, p.nombre || correo, f.rol.value); f.reset(); mensaje(f, 'Listo, ya es parte del equipo.', true); await pintarEquipo(); }
      } catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
    $('fNuevoAliado').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]'), correo = f.correo.value.trim().toLowerCase();
      var pct = f.pct.value.replace(',', '.').trim();
      if (!correo) return mensaje(f, 'Escriba el correo de la cuenta.');
      if (!(Number(pct) > 0 && Number(pct) <= 100)) return mensaje(f, 'El porcentaje va de 1 a 100.');
      b.disabled = true; mensaje(f, '');
      try {
        var p = await L.perfilPorCorreo(correo);
        if (!p) { mensaje(f, 'No hay una cuenta con ese correo. Primero debe crearla en laprimajusta.co.'); }
        else { await L.hacerAliado(p.id, p.empresa || p.nombre || '', Number(pct)); f.correo.value = ''; f.pct.value = '60'; mensaje(f, 'Listo, quedó como aliado.', true); await pintarAliados(); }
      } catch (e) { mensaje(f, L.error(e)); }
      b.disabled = false;
    });
    $('buscar').addEventListener('input', pintarLista);
    window.addEventListener('hashchange', abrirDesdeHash);
    // Si la sesión se cierra en otra pestaña o vence, el panel vuelve al ingreso.
    L.alCambiarSesion(function (u, evento) {
      if (evento === 'SIGNED_OUT' && !saliendo && !$('vPanel').classList.contains('oculto')) location.reload();
    });
    var sesion = L.usuario();
    var u = await Promise.race([sesion, new Promise(function (r) { setTimeout(function () { r(undefined); }, 8000); })]);
    ver('cargando', false);
    if (u) return entrar();
    ver('vIngreso', true);
    if (u === undefined) {
      mensaje($('fIngresar'), 'No pudimos conectar con el servidor. Intente de nuevo en unos minutos.');
      sesion.then(function (tarde) { if (tarde && $('vPanel').classList.contains('oculto')) entrar(); });
    }
  }

  async function salir() { saliendo = true; await L.salir(); location.reload(); }

  // Cada minuto y medio se refresca la lista (no el detalle, para no interrumpir lo que se esté escribiendo).
  async function refrescarLista() {
    if (document.hidden || $('vPanel').classList.contains('oculto')) return;
    try { todas = await L.todasSolicitudes(); } catch (e) { return; }
    var faltan = todas.map(function (s) { return s.usuario_id; }).filter(function (v, i, a) { return a.indexOf(v) === i && !perfiles[v]; });
    if (faltan.length) { try { (await L.perfiles(faltan)).forEach(function (p) { perfiles[p.id] = p; }); } catch (e) { /* sin perfiles */ } }
    pintarContadores();
    pintarLista();
  }

  async function entrar() {
    ver('vIngreso', false);
    if (!(await L.esAsesor())) { ver('vSinPermiso', true); ver('btnSalir', true); return; }
    ['vPanel', 'btnSalir', 'btnRecargar'].forEach(function (i) { ver(i, true); });
    try { esAdmin = await L.esAdmin(); } catch (e) { esAdmin = false; }
    ['btnResumen', 'btnAliados', 'btnEquipo', 'btnComisiones', 'btnMetricas', 'btnUsuarios'].forEach(function (i) { ver(i, esAdmin); });
    ['btnSolicitudes', 'btnFormularios', 'btnPreguntas', 'btnOportunidades', 'btnJusta'].forEach(function (i) { ver(i, true); });
    if (location.hash === '#justa') verJusta();
    if (location.hash === '#oportunidades') verOportunidades();
    if (location.hash === '#preguntas') verPreguntas();
    if (location.hash === '#aliados' && esAdmin) verAliados();
    if (location.hash === '#usuarios' && esAdmin) verUsuarios();
    await cargar();
    window.setInterval(refrescarLista, 90000);
  }

  var esAdmin = false;
  function vista(id) {
    ['vPanel', 'vOportunidades', 'vAliados', 'vResumen', 'vEquipo', 'vFormularios', 'vPreguntas', 'vComisiones', 'vMetricas', 'vUsuarios', 'vJusta'].forEach(function (v) { ver(v, v === id); });
  }

  // ---------- Oportunidades: cotizaciones del chat y CRM de aliados en un solo tablero ----------
  var ETAPAS_OPO = [['nueva', 'Nueva'], ['cotizando', 'Cotizando'], ['propuesta', 'Propuesta enviada'], ['negociacion', 'Negociación'], ['ganada', 'Emitida'], ['perdida', 'Perdida']];
  var NOMBRE_OPO = { prospecto: 'Prospecto', diagnostico: 'Diagnóstico', cerrada: 'Cerrada', seguimiento_terminado: 'Sin respuesta tras seguimiento' }; ETAPAS_OPO.forEach(function (e) { NOMBRE_OPO[e[0]] = e[1]; });
  async function verOportunidades() { vista('vOportunidades'); await pintarOportunidades(); }
  async function pintarOportunidades() {
    var cont = $('listaOpo'); cont.innerHTML = '<p class="nada">Cargando…</p>';
    var filas;
    try { filas = await L.oportunidadesEquipo(Number($('diasOpo').value)); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var org = $('origenOpo').value; if (org) filas = filas.filter(function (f) { return f.quien_tipo === org; });
    var cuenta = {}; filas.forEach(function (f) { cuenta[f.etapa] = (cuenta[f.etapa] || 0) + 1; });
    $('resumenOpo').innerHTML = '<div class="ini-kpis">' + [['Total', filas.length], ['Cotizando', (cuenta.cotizando || 0) + (cuenta.nueva || 0)], ['Propuesta o negociación', (cuenta.propuesta || 0) + (cuenta.negociacion || 0)], ['Emitidas', cuenta.ganada || 0]]
      .map(function (k) { return '<div><span>' + k[0] + '</span><strong>' + k[1] + '</strong></div>'; }).join('') + '</div>';
    if (!filas.length) { cont.innerHTML = '<div class="vacio">No hay oportunidades en ese periodo.</div>'; return; }
    cont.innerHTML = '<div class="tarjeta"><div class="tabla-scroll"><table class="tabla"><thead><tr><th>Fecha</th><th>Cliente o prospecto</th><th>Seguro</th><th>Origen</th><th>Etapa</th><th></th></tr></thead><tbody>' +
      filas.map(function (f) {
        var etapa = f.origen === 'chat'
          ? '<select data-num="' + E(f.ref) + '">' + ETAPAS_OPO.map(function (e) { return '<option value="' + e[0] + '"' + (e[0] === f.etapa ? ' selected' : '') + '>' + e[1] + '</option>'; }).join('') + (NOMBRE_OPO[f.etapa] && !ETAPAS_OPO.some(function (e) { return e[0] === f.etapa; }) ? '<option selected>' + E(NOMBRE_OPO[f.etapa]) + '</option>' : '') + '</select>'
          : E(NOMBRE_OPO[f.etapa] || f.etapa);
        return '<tr><td>' + L.fecha(f.creado) + (f.origen === 'chat' ? '<br><span class="ayuda">' + E(f.ref) + '</span>' : '') + '</td>' +
          '<td><b>' + E(f.cliente || 'Sin nombre') + '</b>' + (f.contacto ? '<br><span class="ayuda">' + E(f.contacto) + '</span>' : '') + '</td>' +
          '<td>' + E(f.producto || '') + '</td>' +
          '<td>' + E(f.quien_tipo) + (f.quien ? '<br><span class="ayuda">' + E(f.quien) + '</span>' : '') + '</td>' +
          '<td>' + etapa + (f.nota ? '<br><span class="ayuda">' + E(f.nota) + '</span>' : '') + '</td>' +
          '<td>' + (f.comparativo ? '<a class="enlace" href="' + E(f.comparativo) + '" target="_blank" rel="noopener">Comparativo</a>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="msg" id="msgOpo"></div></div>';
    cont.querySelectorAll('select[data-num]').forEach(function (s) {
      s.addEventListener('change', async function () {
        s.disabled = true;
        try { await L.moverOportunidadChat(s.getAttribute('data-num'), s.value); $('msgOpo').textContent = 'Etapa actualizada.'; }
        catch (e) { $('msgOpo').textContent = L.error(e); }
        s.disabled = false;
      });
    });
  }

  async function verAliados() {
    vista('vAliados');
    pintarComGen();
    pintarVinculaciones();
    pintarAcadEquipo();
    pintarNoticiasEquipo();
    await pintarAliados();
  }


  // ---------- Academia: avance de cada aliado (quiz hechos, % y quién eligió no hacerla) ----------
  async function pintarAcadEquipo() {
    var cont = $('listaAcadEquipo'); if (!cont) return;
    cont.innerHTML = '<p class="nada">Cargando…</p>';
    var r;
    try { r = await Promise.all([L.aliados(), L.academiaEquipo()]); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var cat = window.LPJ_ACADEMIA || [], total = 0, ids = [];
    cat.forEach(function (n) { n.lecciones.forEach(function (l) { total++; ids.push(l[0]); }); });
    var por = {};
    (r[1] || []).forEach(function (p) { (por[p.usuario_id] = por[p.usuario_id] || []).push(p); });
    var filas = (r[0] || []).map(function (a) {
      var ps = por[a.usuario_id] || [], aprob = ps.filter(function (p) { return p.aprobada && ids.indexOf(p.leccion) > -1; }).length;
      var ult = ps.reduce(function (m, p) { return p.actualizado > m ? p.actualizado : m; }, '');
      var nivel = 0; cat.forEach(function (n) { if (n.lecciones.every(function (l) { return ps.some(function (p) { return p.leccion === l[0] && p.aprobada; }); })) nivel = Math.max(nivel, n.nivel); });
      return { a: a, hechos: ps.length, aprob: aprob, pct: total ? Math.round(100 * aprob / total) : 0, ult: ult, nivel: nivel };
    }).sort(function (x, y) { return y.pct - x.pct || y.hechos - x.hechos; });
    if (!filas.length) { cont.innerHTML = '<div class="vacio">No hay aliados.</div>'; return; }
    var conQuiz = filas.filter(function (f) { return f.hechos > 0; }).length;
    cont.innerHTML = '<p class="ayuda">' + conQuiz + ' de ' + filas.length + ' aliados han hecho al menos un quiz.</p>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Aliado</th><th class="num">Avance</th><th class="num">Quiz hechos</th><th>Último nivel completo</th><th>Última actividad</th></tr></thead><tbody>' +
      filas.map(function (f) {
        return '<tr><td><b>' + E(f.a.nombre || f.a.codigo || 'Sin nombre') + '</b>' + (f.a.academia_omitida ? '<br><span class="ayuda">Eligió no hacer la Academia</span>' : '') + '</td>' +
          '<td class="num">' + f.pct + ' %<div class="barra-nivel"><span style="width:' + Math.max(3, f.pct) + '%"></span></div><span class="ayuda">' + f.aprob + ' de ' + total + '</span></td>' +
          '<td class="num">' + (f.hechos ? f.hechos : '<span class="ayuda">No ha hecho quiz</span>') + '</td>' +
          '<td>' + (f.nivel ? 'Nivel ' + f.nivel + (f.pct === 100 ? ' · diploma' : '') : '—') + '</td>' +
          '<td>' + (f.ult ? L.fecha(f.ult) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + pensumEquipo(cat);
  }
  function pensumEquipo(cat) {
    return '<details class="pensum"><summary>Ver el pensum de la Academia</summary><div class="tabla-scroll"><table class="tabla"><thead><tr><th>Nivel</th><th>Tiempo sugerido</th><th>Lecciones</th></tr></thead><tbody>' +
      cat.map(function (x) { return '<tr><td><b>' + x.nivel + '. ' + E(x.nombre) + '</b></td><td>' + E(x.semanas || '') + '</td><td>' + x.lecciones.map(function (l) { return E(l[1]); }).join('<br>') + '</td></tr>'; }).join('') +
      '</tbody></table></div></details>';
  }

  // ---------- Noticias para aliados ----------
  var TIPO_NOT = { producto: 'Producto', campana: 'Campaña', concurso: 'Concurso', novedad: 'Novedad' }, noticiasEq = [];
  async function pintarNoticiasEquipo() {
    var cont = $('listaNoticias'); if (!cont) return;
    try { noticiasEq = await L.noticiasAliados(); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var hoy = new Date().toISOString().slice(0, 10);
    cont.innerHTML = noticiasEq.length ? '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Noticia</th><th>Tipo</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>' +
      noticiasEq.map(function (n) {
        var vencida = n.vence && n.vence < hoy;
        return '<tr data-id="' + E(n.id) + '"><td><b>' + E(n.titulo) + '</b><br><span class="ayuda">' + E([n.aseguradora, L.fecha(n.creado)].filter(Boolean).join(' · ')) + '</span></td><td>' + E(TIPO_NOT[n.tipo] || n.tipo) + '</td>' +
          '<td>' + (!n.publicada ? 'Oculta' : vencida ? 'Vencida' : 'Visible') + (n.vence ? '<br><span class="ayuda">hasta ' + L.fecha(n.vence + 'T12:00:00') + '</span>' : '') + '</td>' +
          '<td><button type="button" class="btn btn-s btn-chico" data-not="editar">Editar</button> <button type="button" class="btn btn-s btn-chico" data-not="ver">' + (n.publicada ? 'Ocultar' : 'Mostrar') + '</button> <button type="button" class="btn btn-s btn-chico" data-not="borrar">Borrar</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="nada">Aún no hay noticias publicadas.</p>';
    cont.querySelectorAll('[data-not]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var id = b.closest('tr').getAttribute('data-id'), n = noticiasEq.filter(function (x) { return x.id === id; })[0], acc = b.getAttribute('data-not');
        if (!n) return;
        if (acc === 'editar') {
          var f = $('fNoticia');
          ['id', 'titulo', 'aseguradora', 'cuerpo', 'tipo', 'vence', 'enlace'].forEach(function (k) { f.elements[k].value = n[k] || (k === 'tipo' ? 'producto' : ''); });
          f.querySelector('[type=submit]').textContent = 'Guardar cambios'; ver('btnCancelarNoticia', true);
          f.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        b.disabled = true;
        try {
          if (acc === 'ver') await L.guardarNoticia(Object.assign({}, n, { publicada: !n.publicada }));
          else if (acc === 'borrar') await L.borrarNoticia(id);
        } catch (e) { b.disabled = false; mensaje($('fNoticia'), L.error(e)); return; }
        pintarNoticiasEquipo();
      });
    });
  }
  function limpiarNoticia() {
    var f = $('fNoticia'); f.reset(); f.elements.id.value = '';
    f.querySelector('[type=submit]').textContent = 'Publicar'; ver('btnCancelarNoticia', false);
  }
  (function () {
    var f = $('fNoticia'); if (!f) return;
    $('btnCancelarNoticia').addEventListener('click', limpiarNoticia);
    f.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var x = {}; ['id', 'titulo', 'aseguradora', 'cuerpo', 'tipo', 'vence', 'enlace'].forEach(function (k) { x[k] = f.elements[k].value.trim(); });
      if (x.titulo.length < 3 || x.cuerpo.length < 3) { mensaje(f, 'Escriba el título y el texto de la noticia.'); return; }
      if (x.enlace && !/^https:\/\//.test(x.enlace)) { mensaje(f, 'El enlace debe empezar por https://'); return; }
      if (/comisi[oó]n/i.test(x.titulo + ' ' + x.cuerpo)) { mensaje(f, 'Por ahora las noticias no hablan de comisiones. Quite esa parte del texto.'); return; }
      var btn = f.querySelector('[type=submit]'); btn.disabled = true;
      try { var orig = noticiasEq.filter(function (n) { return n.id === x.id; })[0]; if (orig) x.publicada = orig.publicada; await L.guardarNoticia(x); limpiarNoticia(); mensaje(f, 'Listo. Los aliados ya la ven en su portal.', true); }
      catch (e) { mensaje(f, L.error(e)); }
      btn.disabled = false;
      pintarNoticiasEquipo();
    });
  })();

  var NOMBRE_VINC = { pendiente: 'Por completar', devuelto: 'Devuelto', firmado: 'Firmado, por revisar', aprobado: 'Aprobado', pausado: 'En pausa' };
  var NOMBRE_DOC = { cedula_rl: 'Cédula', rut: 'RUT', cert_bancaria: 'Cert. bancaria', sarlaft: 'SARLAFT', camara_comercio: 'Cámara de comercio', contrato_aliado: 'Contrato firmado' };
  async function pintarVinculaciones() {
    var cont = $('listaVinculaciones'); if (!cont) return;
    cont.innerHTML = '<p class="nada">Cargando…</p>';
    var filas;
    try { filas = await L.vinculacionesEquipo(); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!filas.length) { cont.innerHTML = '<div class="vacio">No hay aliados.</div>'; return; }
    cont.innerHTML = '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Aliado</th><th>Estado</th><th>Documentos</th><th>Acciones</th></tr></thead><tbody>' +
      filas.map(function (r) {
        var docs = (r.documentos || []).map(function (d) { return '<button type="button" class="enlace" data-ruta="' + E(d.ruta) + '">' + E(NOMBRE_DOC[d.tipo] || d.tipo) + '</button>'; }).join(' · ');
        var acc = [];
        if (r.estado === 'firmado') acc.push(['aprobado', 'Aprobar']);
        if (r.estado === 'firmado' || r.estado === 'pendiente') acc.push(['devuelto', 'Devolver']);
        if (r.estado !== 'pausado') acc.push(['pausado', 'Pausar']);
        if (r.estado === 'pausado') acc.push([r.firmado_en || r.nota_equipo ? 'aprobado' : 'pendiente', 'Reactivar']);
        return '<tr data-id="' + E(r.usuario_id) + '"><td><b>' + E(r.razon_social || r.nombre || '') + '</b><br><span class="ayuda">' + E([r.correo, r.celular, r.documento ? 'C.C. ' + r.documento : '', r.nit ? 'NIT ' + r.nit : ''].filter(Boolean).join(' · ')) + '</span></td>' +
          '<td>' + E(NOMBRE_VINC[r.estado] || r.estado) + (r.estado === 'aprobado' ? ' <span class="verif-txt" title="Aliado verificado">✔ Verificado</span>' : '') + (r.firmado_en ? '<br><span class="ayuda">Firmó el ' + L.fecha(r.firmado_en) + '</span>' : '') + (r.nota_equipo ? '<br><span class="ayuda">' + E(r.nota_equipo) + '</span>' : '') + '</td>' +
          '<td>' + (docs || '<span class="ayuda">Sin documentos</span>') + '</td>' +
          '<td>' + acc.map(function (a) { return '<button type="button" class="btn btn-s btn-chico" data-estado="' + a[0] + '">' + a[1] + '</button>'; }).join(' ') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="msg" id="msgVinc"></div>';
    cont.querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
    cont.querySelectorAll('[data-estado]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var id = b.closest('tr').getAttribute('data-id'), est = b.getAttribute('data-estado'), nota = null;
        if (est === 'devuelto' || est === 'pausado') {
          nota = window.prompt(est === 'devuelto' ? 'Qué debe corregir el aliado (lo verá en su portal)' : 'Motivo de la pausa (lo verá el aliado)');
          if (nota === null) return;
        }
        b.disabled = true;
        try {
          await L.revisarVinculacion(id, est, nota);
          L.avisarAsesor && L.avisarAsesor('Vinculación de aliado ' + (NOMBRE_VINC[est] || est).toLowerCase(), { Aliado: b.closest('tr').querySelector('b').textContent, Nota: nota || '' });
          var aviso = '';
          if (est === 'aprobado' || est === 'devuelto' || est === 'pausado') {
            try { var rv = await L.accionVinculacion({ accion: 'avisar_revision', usuario: id }); aviso = 'Se le avisó por correo al aliado (' + rv.avisado + ').'; }
            catch (e2) { aviso = 'Quedó guardado, pero no se pudo avisar al aliado por correo. ' + L.error(e2); }
          }
          await pintarVinculaciones();
          if (aviso) { var mv = $('msgVinc'); if (mv) { mv.className = 'msg ' + (aviso.indexOf('no se pudo') > -1 ? 'err' : 'ok'); mv.textContent = aviso; } }
        } catch (e) { var m = $('msgVinc'); m.className = 'msg err'; m.textContent = L.error(e); b.disabled = false; }
      });
    });
  }

  function numPct(v) { v = String(v || '').replace(',', '.').replace('%', '').trim(); if (!v) return null; var n = Number(v); return n >= 0 && n <= 100 ? n : NaN; }
  async function pintarComGen() {
    var cont = $('listaComGen'); if (!cont) return;
    cont.innerHTML = '<p class="nada">Cargando…</p>';
    var filas;
    try { filas = await L.comisionesGenericas(); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!filas.length) { cont.innerHTML = '<div class="vacio">Todavía no hay ramos.</div>'; return; }
    cont.innerHTML = filas.map(function (r) {
      var ali = r.porcentaje == null ? '' : (Math.round(r.porcentaje * 60) / 100).toString().replace('.', ',') + ' % para el aliado';
      return '<form class="form" data-ramo="' + E(r.ramo) + '" data-orden="' + E(r.orden) + '" novalidate>' +
        '<div class="fila2"><label>' + E(r.ramo) + '<input type="text" name="pct" inputmode="decimal" maxlength="6" placeholder="Sin cifra" value="' + E(r.porcentaje == null ? '' : String(r.porcentaje).replace('.', ',')) + '"></label>' +
        '<label>Nota para el chat (opcional)<input type="text" name="nota" maxlength="200" value="' + E(r.nota || '') + '"></label></div>' +
        '<div class="acciones"><span class="ayuda">' + E(ali) + '</span><button class="btn btn-s" type="submit">Guardar</button><button class="btn btn-t" type="button" data-quitar>Quitar</button></div><div class="msg"></div></form>';
    }).join('');
    cont.querySelectorAll('form').forEach(function (f) {
      var ramo = f.getAttribute('data-ramo'), orden = Number(f.getAttribute('data-orden'));
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var pct = numPct(f.pct.value);
        if (Number.isNaN(pct)) return mensaje(f, 'El porcentaje va de 0 a 100.');
        try { await L.guardarComisionGenerica(ramo, pct, f.nota.value.trim(), orden); mensaje(f, 'Guardado.', true); var s = f.querySelector('.acciones .ayuda'); if (s) s.textContent = pct == null ? '' : (Math.round(pct * 60) / 100).toString().replace('.', ',') + ' % para el aliado'; }
        catch (e) { mensaje(f, L.error(e)); }
      });
      f.querySelector('[data-quitar]').addEventListener('click', async function () {
        if (!window.confirm('¿Quitar el ramo ' + ramo + ' de la tabla?')) return;
        try { await L.quitarComisionGenerica(ramo); await pintarComGen(); } catch (e) { mensaje(f, L.error(e)); }
      });
    });
  }


  // ---------- Métricas de la página (administrador) ----------
  async function verMetricas() { vista('vMetricas'); await pintarMetricas(); }
  async function pintarMetricas() {
    var z = $('cuerpoMetricas'); z.innerHTML = '<p class="nada">Cargando…</p>';
    var emb = []; var pEmb = L.embudoSemanal(8).catch(function () { return []; });
    var m; try { m = await L.metricasWeb(Number($('diasMetricas').value)); } catch (e) { z.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    emb = (await pEmb) || [];
    if (!m || !m.sesiones) { z.innerHTML = '<div class="vacio">Todavía no hay visitas registradas en este periodo. La medición empezó el 5 de diciembre de 2026.</div>'; return; }
    var pct = function (a, b) { return b ? Math.round(100 * a / b) + ' %' : '—'; };
    var num = function (n) { return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
    var tabla = function (cab, filas) { return '<div class="tabla-scroll"><table class="tabla"><thead><tr>' + cab.map(function (c, i) { return '<th' + (i ? ' class="num"' : '') + '>' + E(c) + '</th>'; }).join('') + '</tr></thead><tbody>' + filas.join('') + '</tbody></table></div>'; };
    var tEmb = !emb.length ? '' : '<div class="tarjeta"><h3>Embudo semanal de Justa</h3>' + tabla(['Semana del', 'Visitantes', 'Conversaron', 'Cotizaron en línea', 'Solicitudes', 'Cotizaciones enviadas', 'Negocios ganados', 'Visita a solicitud'], emb.map(function (w, i) {
        var prev = emb[i + 1], flecha = function (k) { return !prev || w[k] === prev[k] ? '' : (w[k] > prev[k] ? ' <small class="sube">▲</small>' : ' <small class="baja">▼</small>'); };
        return '<tr><td>' + E(L.fecha(w.semana)) + (i === 0 ? ' <small>(en curso)</small>' : '') + '</td>' + ['visitas', 'conversaciones', 'cotizaciones_linea', 'solicitudes', 'cotizaciones_enviadas', 'emitidas'].map(function (k) { return '<td class="num">' + num(w[k]) + flecha(k) + '</td>'; }).join('') + '<td class="num">' + pct(w.solicitudes, w.visitas) + '</td></tr>'; })) +
      '<p class="ayuda">Cotizaciones enviadas son las que el equipo mandó por correo. Negocios ganados son los que los aliados cerraron o que se emitieron en la semana. La flecha compara con la semana anterior.</p></div>';
    z.innerHTML = tEmb + '<div class="tarjeta"><div class="resumen-cartera">' +
      '<div><span>Visitantes (sesiones)</span><strong>' + num(m.sesiones) + '</strong></div>' +
      '<div><span>Conversaron con Justa</span><strong>' + num(m.chats) + ' <small>(' + pct(m.chats, m.sesiones) + ')</small></strong></div>' +
      '<div><span>Solicitudes radicadas</span><strong>' + num(m.solicitudes) + ' <small>(' + pct(m.solicitudes, m.chats) + ' de los chats)</small></strong></div>' +
      '<div><span>Aliados inscritos</span><strong>' + num(m.inscripciones) + '</strong></div>' +
      '<div><span>Clic en WhatsApp, llamar o agendar</span><strong>' + num(m.contactos) + '</strong></div>' +
      '<div><span>Desde celular</span><strong>' + pct(m.movil, m.sesiones) + '</strong></div>' +
      (m.pqr ? '<div><span>PQR radicadas</span><strong>' + num(m.pqr) + '</strong></div>' : '') +
      '</div></div>' +
      '<div class="tarjeta"><h3>De dónde llegan</h3>' + tabla(['Origen', 'Visitantes', 'Chats', 'Solicitudes', 'Aliados'], (m.por_origen || []).map(function (o) {
        return '<tr><td><b>' + E(o.origen) + '</b></td><td class="num">' + num(o.sesiones) + '</td><td class="num">' + num(o.chats) + '</td><td class="num">' + num(o.solicitudes) + '</td><td class="num">' + num(o.inscripciones) + '</td></tr>'; })) +
      '<p class="ayuda">Para medir una campaña, agregue al enlace ?utm_source=linkedin&utm_campaign=nombre (por ejemplo laprimajusta.co/aliados.html?utm_source=linkedin&utm_campaign=aliados-dic).</p></div>' +
      '<div class="tarjeta"><h3>Día a día</h3>' + tabla(['Día', 'Visitantes', 'Chats', 'Solicitudes'], (m.por_dia || []).slice().reverse().map(function (d) {
        return '<tr><td>' + E(L.fecha(d.dia)) + '</td><td class="num">' + num(d.sesiones) + '</td><td class="num">' + num(d.chats) + '</td><td class="num">' + num(d.solicitudes) + '</td></tr>'; })) + '</div>' +
      '<div class="tarjeta"><h3>Páginas y productos más vistos</h3>' + tabla(['Página', 'Vistas'], (m.paginas || []).map(function (p) { return '<tr><td>' + E(p.pagina) + '</td><td class="num">' + num(p.vistas) + '</td></tr>'; })) +
      ((m.productos || []).length ? tabla(['Producto tocado en el menú o los botones', 'Clics'], m.productos.map(function (p) { return '<tr><td>' + E(p.producto) + '</td><td class="num">' + num(p.clics) + '</td></tr>'; })) : '') + '</div>';
  }

  // ---------- Siniestros y pólizas externas que llegan por Justa ----------
  var EST_SIN = [['recibido', 'Recibido'], ['en_tramite', 'En trámite'], ['con_aseguradora', 'Con la aseguradora'], ['documentos_pendientes', 'Faltan documentos'], ['pagado', 'Pagado'], ['objetado', 'Objetado'], ['cerrado', 'Cerrado']];
  var EST_EXT = [['vigente', 'Sin contactar'], ['contactado', 'Contactado'], ['cotizando', 'Cotizando'], ['renovada_lpj', 'Renovada con LPJ'], ['descartada', 'Descartada']];
  function opcionesSel(lista, actual) { return lista.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === actual ? ' selected' : '') + '>' + x[1] + '</option>'; }).join(''); }
  async function verJusta() {
    vista('vJusta');
    $('cuerpoSiniestros').innerHTML = $('cuerpoExternas').innerHTML = '<p class="nada">Cargando…</p>';
    var sin = [], ext = [];
    try { sin = await L.siniestrosEquipo(); } catch (e) { $('cuerpoSiniestros').innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; }
    try { ext = await L.polizasExternasEquipo(); } catch (e) { $('cuerpoExternas').innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; }
    var ids = sin.map(function (s) { return s.usuario_id; }).concat(ext.map(function (p) { return p.usuario_id; })).filter(function (v, i, a) { return v && a.indexOf(v) === i && !perfiles[v]; });
    if (ids.length) { try { (await L.perfiles(ids)).forEach(function (p) { perfiles[p.id] = p; }); } catch (e) { /* sin perfiles */ } }
    var quien = function (id, alt) { var p = perfiles[id]; return p ? (p.nombre || p.empresa || p.correo || '') + (p.celular ? ' · ' + p.celular : '') : (alt || 'Sin cuenta'); };
    if (sin) $('cuerpoSiniestros').innerHTML = !sin.length ? '<div class="vacio">Todavía no hay siniestros reportados por el chat.</div>' :
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Número</th><th>Cliente</th><th>Póliza</th><th>Qué pasó</th><th>Soportes</th><th>Estado y nota para el cliente</th></tr></thead><tbody>' +
      sin.map(function (s) {
        return '<tr><td><b>' + E(s.numero) + '</b><br><small>' + L.fecha(s.creado) + '</small></td><td>' + E(s.nombre || '') + '<br><small>' + E(quien(s.usuario_id, [s.correo, s.celular].filter(Boolean).join(' · '))) + '</small></td>' +
          '<td>' + E([s.ramo, s.aseguradora, s.poliza, s.placa].filter(Boolean).join(' · ')) + '</td>' +
          '<td>' + (s.fecha_suceso ? L.fecha(s.fecha_suceso + 'T12:00:00') + (s.lugar ? ', ' + E(s.lugar) : '') + '<br>' : '') + '<small>' + E(String(s.descripcion || '').slice(0, 300)) + '</small>' +
          (s.lesionados ? '<br><b>Hay lesionados</b>' : '') + (s.terceros ? '<br><b>Hay terceros</b>' : '') + '</td>' +
          '<td>' + ((s.archivos || []).map(function (a) { return '<button type="button" class="enlace" data-ruta="' + E(a.ruta) + '">' + E(a.nombre) + '</button>'; }).join('<br>') || '—') + '</td>' +
          '<td><select data-sin="' + E(s.id) + '">' + opcionesSel(EST_SIN, s.estado) + '</select><input data-sin-nota="' + E(s.id) + '" placeholder="Nota para el cliente" value="' + E(s.nota_equipo || '') + '" maxlength="300"></td></tr>';
      }).join('') + '</tbody></table></div>';
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    if (ext) $('cuerpoExternas').innerHTML = !ext.length ? '<div class="vacio">Todavía no hay pólizas de otras agencias.</div>' :
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Vence</th><th>Cliente</th><th>Póliza</th><th>Prima</th><th>Archivo</th><th>Seguimiento</th></tr></thead><tbody>' +
      ext.map(function (p) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.vencimiento || ''), d = m ? Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - hoy) / 86400000) : null;
        return '<tr' + (d !== null && d >= 0 && d <= 45 ? ' class="fila-alerta"' : '') + '><td>' + (p.vencimiento ? L.fecha(p.vencimiento + 'T12:00:00') + '<br><small>' + (d < 0 ? 'Vencida' : d + ' días') + '</small>' : '—') + '</td>' +
          '<td>' + E(p.tomador || '') + '<br><small>' + E(quien(p.usuario_id)) + '</small></td><td>' + E([p.ramo, p.aseguradora, p.numero, p.placa].filter(Boolean).join(' · ')) + (p.intermediario ? '<br><small>Con ' + E(p.intermediario) + '</small>' : '') + '</td>' +
          '<td>' + (p.prima ? L.pesos(p.prima) : '—') + '</td><td>' + (p.archivo_ruta ? '<button type="button" class="enlace" data-ruta="' + E(p.archivo_ruta) + '">Ver</button>' : '—') + '</td>' +
          '<td><select data-ext="' + E(p.id) + '">' + opcionesSel(EST_EXT, p.estado) + '</select><input data-ext-nota="' + E(p.id) + '" placeholder="Nota interna" value="' + E(p.nota_equipo || '') + '" maxlength="300"></td></tr>';
      }).join('') + '</tbody></table></div>';
    var v = $('vJusta');
    v.querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
    var guardar = async function (fn, id, cambios, el) { try { await fn(id, cambios); el.classList.add('guardado'); setTimeout(function () { el.classList.remove('guardado'); }, 1200); } catch (e) { window.alert(L.error(e)); } };
    v.querySelectorAll('[data-sin]').forEach(function (s) { s.addEventListener('change', function () { guardar(L.actualizarSiniestro, s.getAttribute('data-sin'), { estado: s.value }, s); }); });
    v.querySelectorAll('[data-sin-nota]').forEach(function (s) { s.addEventListener('change', function () { guardar(L.actualizarSiniestro, s.getAttribute('data-sin-nota'), { nota_equipo: s.value.trim() || null }, s); }); });
    v.querySelectorAll('[data-ext]').forEach(function (s) { s.addEventListener('change', function () { guardar(L.actualizarPolizaExterna, s.getAttribute('data-ext'), { estado: s.value }, s); }); });
    v.querySelectorAll('[data-ext-nota]').forEach(function (s) { s.addEventListener('change', function () { guardar(L.actualizarPolizaExterna, s.getAttribute('data-ext-nota'), { nota_equipo: s.value.trim() || null }, s); }); });
  }

  // ---------- Usuarios de la plataforma (administrador) ----------
  var estUsu = null;
  var TIPO_USU = { cliente: 'Cliente', aliado: 'Aliado', aliado_sin_activar: 'Aliado sin activar', equipo: 'Equipo' };
  var REG_USU = { sin_confirmar_correo: 'No confirmó el correo', nunca_ingreso: 'Nunca ingresó', perfil_incompleto: 'Perfil incompleto', completo: 'Completo' };
  var VIN_USU = { pendiente: 'Vinculación en curso', firmado: 'Firmó, por aprobar', aprobado: 'Habilitado', devuelto: 'Devuelto', pausado: 'Pausado' };
  async function verUsuarios() {
    vista('vUsuarios'); $('cuerpoUsuarios').innerHTML = '<p class="nada">Cargando…</p>';
    try { estUsu = await L.estadisticasUsuarios(); } catch (e) { $('cuerpoUsuarios').innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    pintarListaUsuarios();
  }
  function filtrarUsuarios() {
    var f = $('filtroUsuarios').value, q = $('buscarUsuarios').value.trim().toLowerCase();
    return ((estUsu && estUsu.usuarios) || []).filter(function (u) {
      if (f === 'sin_terminar' && u.registro === 'completo') return false;
      else if (f === 'por_aprobar' && !(u.tipo === 'aliado' && u.vinculacion === 'firmado')) return false;
      else if (f === 'habilitado' && !(u.tipo === 'aliado' && u.vinculacion === 'aprobado')) return false;
      else if (f === 'levelup' && !u.levelup) return false;
      else if (f === 'aliado_nuevo' && !(u.tipo === 'aliado' && u.origen !== 'levelup')) return false;
      else if (f === 'aliado_anterior' && !(u.tipo === 'aliado' && u.origen === 'levelup')) return false;
      else if (TIPO_USU[f] && u.tipo !== f) return false;
      return !q || [u.nombre, u.correo, u.empresa].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function estadoUsu(u) {
    if (u.tipo === 'aliado') return (u.vinculacion ? VIN_USU[u.vinculacion] || u.vinculacion : 'No ha empezado la vinculación');
    if (u.tipo === 'aliado_sin_activar') return 'Se inscribió como aliado, falta entrar y activar';
    if (u.tipo === 'equipo') return u.rol_equipo === 'admin' ? 'Administrador' : 'Equipo';
    return u.solicitudes ? u.solicitudes + ' solicitud' + (u.solicitudes === 1 ? '' : 'es') : 'Sin solicitudes';
  }
  function pintarListaUsuarios() {
    if (!estUsu) return;
    var r = estUsu.resumen || {}, num = function (n) { return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
    var cifra = function (t, n, nota) { return '<div><span>' + E(t) + '</span><strong>' + num(n) + (nota ? ' <small>' + E(nota) + '</small>' : '') + '</strong></div>'; };
    var lista = filtrarUsuarios();
    var html = '<div class="tarjeta"><h3>Todas las cuentas</h3><div class="resumen-cartera">' +
      cifra('Cuentas creadas', r.cuentas) + cifra('Nuevas en 7 días', r.nuevas_7_dias) + cifra('Nuevas en 30 días', r.nuevas_30_dias) + cifra('Ingresaron en 30 días', r.activas_30_dias) +
      cifra('No confirmaron el correo', r.sin_confirmar_correo) + cifra('Nunca ingresaron', r.nunca_ingreso) + cifra('Perfil incompleto', r.perfil_incompleto) + '</div></div>' +
      '<div class="tarjeta"><h3>Clientes y equipo</h3><div class="resumen-cartera">' +
      cifra('Clientes con cuenta', r.clientes) + cifra('Con alguna solicitud', r.clientes_con_solicitud) + cifra('Enlazados con LevelUp', r.clientes_en_levelup) + cifra('Equipo', r.equipo) + '</div></div>' +
      '<div class="tarjeta"><h3>Aliados</h3><div class="resumen-cartera">' +
      cifra('Aliados con cuenta', r.aliados) + cifra('Nuevos (se inscribieron en la página)', r.aliados_nuevos) + cifra('Ya trabajaban con LPJ (LevelUp)', r.aliados_de_levelup) + cifra('Inscritos sin activar', r.aliados_sin_activar) + cifra('No han empezado la vinculación', r.aliados_sin_iniciar_vinculacion) +
      cifra('Vinculación en curso', r.aliados_pendientes) + cifra('Firmaron, por aprobar', r.aliados_firmados_por_aprobar) + cifra('Perfil habilitado', r.aliados_habilitados) +
      cifra('Devueltos', r.aliados_devueltos) + cifra('Pausados', r.aliados_pausados) + cifra('Enlazados con LevelUp', r.aliados_enlazados_levelup) + cifra('Con alguna solicitud', r.aliados_con_solicitud) + '</div>' +
      '<h3>Aliados que ya están en LevelUp (Broker UP)</h3><div class="resumen-cartera">' +
      cifra('Aliados en LevelUp', r.levelup_aliados) + cifra('Con pólizas vigentes', r.levelup_aliados_con_vigentes) + cifra('Correo cargado para habilitarlos', r.preaprobados) + cifra('Ya crearon su cuenta y quedaron habilitados', r.preaprobados_habilitados) + cifra('Ya tienen cuenta en la plataforma', r.levelup_aliados_con_cuenta) + '</div></div>' +
      '<div class="tarjeta"><h3>' + num(lista.length) + ' cuenta' + (lista.length === 1 ? '' : 's') + '</h3><div class="tabla-scroll"><table class="tabla"><thead><tr><th>Nombre</th><th>Tipo</th><th>Registro</th><th>Estado</th><th>LevelUp</th><th>Creada</th><th>Último ingreso</th></tr></thead><tbody>' +
      (lista.length ? lista.map(function (u) {
        return '<tr><td><b>' + E(u.nombre || '—') + '</b><br><small>' + E(u.correo || '') + (u.celular ? ' · ' + E(u.celular) : '') + (u.empresa ? ' · ' + E(u.empresa) : '') + '</small></td>' +
          '<td>' + E(TIPO_USU[u.tipo] || u.tipo) + (u.tipo === 'aliado' ? '<br><small>' + (u.origen === 'levelup' ? 'Ya trabajaba con LPJ' : 'Nuevo') + '</small>' : '') + '</td><td>' + E(REG_USU[u.registro] || u.registro) + '</td><td>' + E(estadoUsu(u)) + '</td>' +
          '<td>' + E(u.levelup || '—') + '</td><td>' + E(L.fecha(u.creado)) + '</td><td>' + E(u.ultimo_ingreso ? L.fecha(u.ultimo_ingreso) : 'Nunca') + '</td></tr>';
      }).join('') : '<tr><td colspan="7">No hay cuentas con ese filtro.</td></tr>') + '</tbody></table></div></div>';
    var lu = estUsu.levelup_aliados || [];
    if (lu.length) html += '<div class="tarjeta"><h3>Aliados de LevelUp y su cuenta en la plataforma</h3><p class="ayuda">Intermediarios que aparecen como aliado en las pólizas de LevelUp. Para que su perfil se habilite solo, cargue abajo el correo que tienen registrado en LevelUp; deben crear su cuenta con ese mismo correo.</p>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Aliado en LevelUp</th><th class="num">Pólizas</th><th class="num">Vigentes</th><th class="num">Prima vigente</th><th>Correo cargado</th><th>En la plataforma</th></tr></thead><tbody>' +
      lu.map(function (a) { return '<tr><td>' + E(a.nombre) + '</td><td class="num">' + num(a.polizas) + '</td><td class="num">' + num(a.vigentes) + '</td><td class="num">' + E(L.pesos(a.prima_vigente)) + '</td><td>' + E(a.correo_cargado || 'Falta') + '</td><td>' + (a.con_cuenta ? 'Habilitado' : 'Sin cuenta') + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
    var pre = estUsu.preaprobados || [];
    html += '<div class="tarjeta"><h3>Habilitar aliados que ya trabajan con LPJ</h3>' +
      '<p class="ayuda">Pegue una fila por aliado con el correo que tiene registrado en LevelUp y su nombre de aliado tal como aparece en LevelUp, separados por punto y coma (también puede agregar nombre de la persona y celular). Ejemplo<br><code>correo@dominio.com; NOMBRE DEL ALIADO EN LEVELUP; Nombre Apellido; 3001234567</code><br>Cuando ese aliado cree su cuenta en laprimajusta.co con ese correo y lo confirme, su perfil queda habilitado y enlazado con sus pólizas de LevelUp. No se le envía ningún correo. Los aliados nuevos, que no están en LevelUp, siguen la inscripción y vinculación normal.</p>' +
      '<form class="form" id="fPreaprobados" novalidate><textarea name="filas" rows="5" style="width:100%"></textarea><div class="acciones"><button class="btn btn-s" type="submit">Guardar lista</button></div><div class="msg"></div></form>' +
      (pre.length ? '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Correo en LevelUp</th><th>Aliado en LevelUp</th><th>Nombre</th><th>Estado</th></tr></thead><tbody>' +
        pre.map(function (x) { return '<tr><td>' + E(x.correo) + '</td><td>' + E(x.levelup_nombre) + '</td><td>' + E(x.nombre || '—') + '</td><td>' +
          (x.activado_en ? 'Habilitado el ' + E(L.fecha(x.activado_en)) : x.confirmo_correo ? 'Cuenta confirmada, se habilita al entrar' : x.tiene_cuenta ? 'Creó la cuenta, falta confirmar el correo' : 'Aún no crea su cuenta') + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '<p class="nada">Todavía no hay aliados de LevelUp cargados.</p>') + '</div>';
    $('cuerpoUsuarios').innerHTML = html;
    $('fPreaprobados').addEventListener('submit', async function (ev) {
      ev.preventDefault(); var f = ev.target, malas = [];
      var filas = f.filas.value.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
        var c = l.split(/[;\t]/).map(function (x) { return x.trim(); });
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c[0] || '') || !c[1]) { malas.push(l); return null; }
        return { correo: c[0].toLowerCase(), levelup_nombre: c[1], nombre: c[2] || '', celular: c[3] || '' };
      }).filter(Boolean);
      if (malas.length) return mensaje(f, 'Revise estas filas (correo; nombre en LevelUp) ' + malas.slice(0, 3).join(' | '));
      if (!filas.length) return mensaje(f, 'Pegue al menos una fila.');
      try { var r = await L.guardarAliadosPreaprobados(filas); mensaje(f, 'Guardados ' + r.guardados + '. Habilitados de una vez (ya tenían cuenta) ' + r.habilitados_ya + '.', true); setTimeout(verUsuarios, 1200); }
      catch (e) { mensaje(f, L.error(e)); }
    });
  }
  function csvUsuarios() {
    if (!estUsu) return;
    var c = function (v) { v = v == null ? '' : String(v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var filas = [['Nombre', 'Correo', 'Celular', 'Empresa', 'Tipo', 'Registro', 'Estado', 'LevelUp', 'Solicitudes', 'Chats', 'Creada', 'Último ingreso']].concat(filtrarUsuarios().map(function (u) {
      return [u.nombre, u.correo, u.celular, u.empresa, (TIPO_USU[u.tipo] || u.tipo) + (u.tipo === 'aliado' ? (u.origen === 'levelup' ? ' (ya trabajaba con LPJ)' : ' (nuevo)') : ''), REG_USU[u.registro] || u.registro, estadoUsu(u), u.levelup, u.solicitudes, u.chats, (u.creado || '').slice(0, 10), (u.ultimo_ingreso || '').slice(0, 10)];
    }));
    var blob = new Blob(['﻿' + filas.map(function (f) { return f.map(c).join(';'); }).join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'usuarios-lpj-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click();
  }

  // ---------- Comisión por aseguradora y ramo (administrador) ----------
  var comRamo = [], paramAli = {};
  async function verComisionesRamo() { vista('vComisiones'); await cargarComisionesRamo(); }
  async function cargarComisionesRamo() {
    $('tablaComRamo').innerHTML = '<p class="nada">Cargando…</p>';
    try { var r = await Promise.all([L.comisionesRamo(), L.parametrosAliados()]); comRamo = r[0] || []; paramAli = {}; (r[1] || []).forEach(function (p) { paramAli[p.clave] = p; }); }
    catch (e) { $('tablaComRamo').innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var pa = $('paramAliados');
    pa.innerHTML = '<form class="form fila2" id="fParamAli" novalidate>' +
      '<label>Umbral de comisión baja (%)<input name="umbral" inputmode="decimal" value="' + E(String((paramAli.umbral_comision_baja || {}).valor || 15)) + '"></label>' +
      '<label>Porcentaje base del aliado (%)<input name="base" inputmode="decimal" value="' + E(String((paramAli.porcentaje_base || {}).valor || 60)) + '"></label>' +
      '<div class="acciones"><button class="btn btn-s" type="submit">Guardar reglas</button></div><div class="msg"></div></form>';
    $('fParamAli').addEventListener('submit', async function (ev) {
      ev.preventDefault(); var f = ev.target;
      try { await L.guardarParametro('umbral_comision_baja', Number(f.umbral.value.replace(',', '.'))); await L.guardarParametro('porcentaje_base', Number(f.base.value.replace(',', '.'))); mensaje(f, 'Guardado.', true); pintarComisionesRamo(); }
      catch (e) { mensaje(f, L.error(e)); }
    });
    pintarComisionesRamo();
  }
  function pintarComisionesRamo() {
    var q = ($('buscaComRamo').value || '').trim().toUpperCase(), filtro = $('filtroComRamo').value;
    var umbral = Number((paramAli.umbral_comision_baja || {}).valor || 15);
    var lista = comRamo.filter(function (c) {
      if (q && (c.aseguradora + ' ' + c.ramo).toUpperCase().indexOf(q) < 0) return false;
      if (filtro === 'baja' && !(Number(c.comision) < umbral)) return false;
      if (filtro === 'alta' && Number(c.comision) < umbral) return false;
      return true;
    });
    $('tablaComRamo').innerHTML = '<div class="tarjeta"><div class="tabla-scroll"><table class="tabla"><thead><tr><th>Aseguradora</th><th>Ramo</th><th class="num">% comisión</th><th>Tipo</th><th class="num">Pólizas</th><th></th></tr></thead><tbody>' +
      lista.map(function (c, i) {
        var baja = Number(c.comision) < umbral;
        return '<tr data-i="' + comRamo.indexOf(c) + '"><td>' + E(c.aseguradora) + '</td><td>' + E(c.ramo) + '</td>' +
          '<td class="num"><input class="in-com" inputmode="decimal" value="' + E(String(c.comision)) + '" aria-label="% de comisión" style="width:70px;text-align:right"></td>' +
          '<td><span class="badge ' + (baja ? 'sem-amarillo' : 'sem-verde') + '">' + (baja ? 'Baja: aliado 60 %' : 'Alta: % del nivel') + '</span></td>' +
          '<td class="num">' + (c.polizas || '') + '</td><td><button type="button" class="enlace" data-borrar-com>Quitar</button></td></tr>';
      }).join('') + '</tbody></table></div><p class="ayuda">' + lista.length + ' combinaciones. El cambio se guarda al salir de la casilla.</p></div>';
    $('tablaComRamo').querySelectorAll('.in-com').forEach(function (inp) {
      inp.addEventListener('change', async function () {
        var c = comRamo[Number(inp.closest('tr').getAttribute('data-i'))], v = Number(inp.value.replace(',', '.'));
        if (!(v >= 0 && v <= 100)) { inp.value = c.comision; return; }
        try { await L.guardarComisionRamo(c.aseguradora, c.ramo, v, c.nota); c.comision = v; pintarComisionesRamo(); } catch (e) { alert(L.error(e)); }
      });
    });
    $('tablaComRamo').querySelectorAll('[data-borrar-com]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var c = comRamo[Number(b.closest('tr').getAttribute('data-i'))];
        if (!window.confirm('¿Quitar ' + c.aseguradora + ' / ' + c.ramo + '?')) return;
        try { await L.borrarComisionRamo(c.aseguradora, c.ramo); comRamo.splice(comRamo.indexOf(c), 1); pintarComisionesRamo(); } catch (e) { alert(L.error(e)); }
      });
    });
  }
  function enlazarComisionesRamo() {
    if (!$('buscaComRamo')) return;
    $('buscaComRamo').addEventListener('input', pintarComisionesRamo);
    $('filtroComRamo').addEventListener('change', pintarComisionesRamo);
    $('fNuevaComRamo').addEventListener('submit', async function (ev) {
      ev.preventDefault(); var f = ev.target, v = Number(f.comision.value.replace(',', '.'));
      if (!f.aseguradora.value.trim() || !f.ramo.value.trim() || !(v >= 0 && v <= 100)) return mensaje(f, 'Complete aseguradora, ramo y % (0 a 100).');
      try { await L.guardarComisionRamo(f.aseguradora.value, f.ramo.value, v, 'Agregada en el panel'); f.reset(); mensaje(f, 'Agregada.', true); cargarComisionesRamo(); } catch (e) { mensaje(f, L.error(e)); }
    });
  }
  enlazarComisionesRamo();

  // ---------- Preguntas para enseñarle a Justa ----------
  var PUBLICOS = '<option value="todos">Todos (clientes, aliados y equipo)</option><option value="aliado">Solo aliados</option><option value="cliente">Solo clientes</option><option value="equipo">Solo equipo (interno)</option>';
  async function verPreguntas() { vista('vPreguntas'); await pintarPreguntas(); }
  async function pintarPreguntas() {
    var t = $('listaPreguntas'), r = $('listaFaqRevisar');
    t.innerHTML = '<p class="nada">Cargando…</p>'; r.innerHTML = '';
    var ps, fs;
    try { ps = await L.preguntasPendientes(); fs = await L.faqPorRevisar(); } catch (e) { t.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var areas = []; ps.forEach(function (p) { if (p.area && areas.indexOf(p.area) < 0) areas.push(p.area); });
    var filtro = window.__filtroArea || '';
    var lista = filtro ? ps.filter(function (p) { return p.area === filtro; }) : ps;
    var dias = function (f) { return Math.floor((Date.now() - new Date(f).getTime()) / 86400000); };
    var cab = '<div class="tarjeta"><label>Ver preguntas de <select id="filtroArea"><option value="">Todas las áreas (' + ps.length + ')</option>' +
      areas.map(function (a) { var n = ps.filter(function (p) { return p.area === a; }).length; return '<option value="' + E(a) + '"' + (a === filtro ? ' selected' : '') + '>' + E(a) + ' (' + n + ')</option>'; }).join('') + '</select></label></div>';
    t.innerHTML = cab + (lista.length ? lista.map(function (p) {
      var d = dias(p.creado);
      return '<div class="tarjeta preg" data-id="' + p.id + '"><p><b>' + E(p.pregunta) + '</b>' + (p.veces > 1 ? ' <span class="badge">' + p.veces + ' veces</span>' : '') + (d >= 2 ? ' <span class="badge" style="background:#fdecea;color:#b42318">' + d + ' días sin respuesta</span>' : '') + '</p>' +
        '<p class="ayuda">' + [{ pendiente: 'Por validar', autorizada: 'Autorizada, sale a la aseguradora', respondida_analista: 'La analista va a responder', enviada_aseguradora: 'Enviada a ' + (p.aseguradora_consulta || 'la aseguradora') }[p.estado] || '', p.grupo || p.area, p.aseguradora, p.perfil ? 'Preguntó: ' + p.perfil : ''].filter(Boolean).map(E).join(' · ') + '</p>' +
        (p.fuentes_consultadas ? '<p class="ayuda">Justa buscó antes en ' + E([p.fuentes_consultadas.respuestas_guardadas != null ? 'respuestas guardadas (' + p.fuentes_consultadas.respuestas_guardadas + ')' : '', p.fuentes_consultadas.correos_analistas ? 'correos de las analistas (' + (p.fuentes_consultadas.correos_analistas.encontrados || 0) + ')' : '', p.fuentes_consultadas.condicionados_y_documentos != null ? 'condicionados y documentos (' + p.fuentes_consultadas.condicionados_y_documentos + ')' : '', p.fuentes_consultadas.levelup != null ? 'cartera (' + p.fuentes_consultadas.levelup + ')' : ''].filter(Boolean).join(', ')) + ' sin encontrar respuesta segura.</p>' : '') +
        (p.contexto ? '<p class="ayuda"><i>' + E(p.contexto) + '</i></p>' : '') +
        (p.consulta_buzon ? '<p class="ayuda">Consultada a la aseguradora (' + E(p.consulta_para || '') + ') desde ' + E(p.consulta_buzon) + ' el ' + L.fecha(p.consulta_aseguradora) + '.</p>' : (p.consulta_para ? '<p class="ayuda">' + E(p.consulta_para) + ': no hay contacto de esa aseguradora en los correos enviados del área.</p>' : '')) +
        (p.respuesta_propuesta ? '<p class="ayuda" style="color:#1b7a3d"><b>La aseguradora respondió.</b> Revise la respuesta propuesta abajo y guárdela.</p>' : '') +
        '<form class="form f-resp"><label>Pregunta (puede mejorarla)<input type="text" name="pregunta" maxlength="600" value="' + E(p.pregunta) + '"></label>' +
        '<label>Respuesta<textarea name="respuesta" rows="4" maxlength="4000" placeholder="Pasos, documentos, plazos, canal o a quién acudir">' + E(p.respuesta_propuesta || '') + '</textarea></label>' +
        '<label>Quién la puede ver<select name="publico">' + PUBLICOS + '</select></label>' +
        '<div class="acciones"><button class="btn btn-s" type="submit">Guardar y enseñar</button> <button class="btn btn-t" type="button" data-descartar="' + p.id + '">Descartar</button></div><div class="msg"></div></form></div>';
    }).join('') : '<div class="vacio">No hay preguntas pendientes. Justa está al día.</div>');
    $('filtroArea').addEventListener('change', function (ev) { window.__filtroArea = ev.target.value; pintarPreguntas(); });
    t.querySelectorAll('.f-resp').forEach(function (f) {
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var id = Number(f.closest('.preg').getAttribute('data-id'));
        if (f.respuesta.value.trim().length < 10) { f.querySelector('.msg').textContent = 'Escriba la respuesta.'; return; }
        try { await L.responderPregunta(id, f.respuesta.value.trim(), f.publico.value, f.pregunta.value.trim()); f.closest('.preg').remove(); }
        catch (e) { f.querySelector('.msg').textContent = L.error(e); }
      });
    });
    t.querySelectorAll('[data-descartar]').forEach(function (b) {
      b.addEventListener('click', async function () {
        try { await L.descartarPregunta(Number(b.getAttribute('data-descartar'))); b.closest('.preg').remove(); } catch (e) { alert(L.error(e)); }
      });
    });
    r.innerHTML = fs.length ? fs.map(function (f) {
      return '<form class="form f-faq" data-id="' + f.id + '"><label>Pregunta<input type="text" name="pregunta" maxlength="600" value="' + E(f.pregunta) + '"></label>' +
        '<label>Respuesta<textarea name="respuesta" rows="3" maxlength="4000">' + E(f.respuesta) + '</textarea></label>' +
        '<p class="ayuda">' + [f.aseguradora, f.producto].filter(Boolean).map(E).join(' · ') + '</p>' +
        '<label>Quién la puede ver<select name="publico">' + PUBLICOS.replace('value="' + f.publico + '"', 'value="' + f.publico + '" selected') + '</select></label>' +
        '<div class="acciones"><button class="btn btn-s" type="submit">Aprobar</button> <button class="btn btn-t" type="button" data-borrar="' + f.id + '">Borrar</button></div><div class="msg"></div></form>';
    }).join('<hr>') : '<p class="nada">Nada por revisar.</p>';
    r.querySelectorAll('.f-faq').forEach(function (f) {
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        try { await L.guardarFaq(Number(f.getAttribute('data-id')), { pregunta: f.pregunta.value.trim(), respuesta: f.respuesta.value.trim(), publico: f.publico.value, aprobada: true }); f.remove(); }
        catch (e) { f.querySelector('.msg').textContent = L.error(e); }
      });
    });
    r.querySelectorAll('[data-borrar]').forEach(function (b) {
      b.addEventListener('click', async function () {
        try { await L.borrarFaq(Number(b.getAttribute('data-borrar'))); b.closest('.f-faq').remove(); } catch (e) { alert(L.error(e)); }
      });
    });
  }

  async function verFormularios() { vista('vFormularios'); await pintarFormularios(); }
  async function pintarFormularios() {
    var cont = $('listaFormularios');
    cont.innerHTML = '<p class="nada">Cargando…</p>';
    var filas;
    try { filas = await L.formularios(); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!filas.length) { cont.innerHTML = '<div class="vacio">Todavía no hay formularios. Suba el primero arriba.</div>'; return; }
    cont.innerHTML = filas.map(function (r) {
      return '<form class="tarjeta form" data-id="' + E(r.id) + '" novalidate>' +
        '<div class="fila2"><label>Nombre<input type="text" name="nombre" maxlength="160" value="' + E(r.nombre) + '"></label><label>Aseguradora<input type="text" name="aseguradora" maxlength="80" value="' + E(r.aseguradora || '') + '"></label></div>' +
        '<div class="fila2"><label>Ramo<input type="text" name="ramo" maxlength="120" value="' + E(r.ramo || '') + '"></label><label>Para qué sirve<input type="text" name="para" maxlength="400" value="' + E(r.para || '') + '"></label></div>' +
        '<div class="acciones"><a class="btn btn-t" href="' + E(L.urlFormulario(r)) + '" target="_blank" rel="noopener">' + (r.url ? 'Abrir enlace' : 'Ver archivo') + '</a><label class="ayuda"><input type="checkbox" name="publico"' + (r.publico ? ' checked' : '') + '> Publicado</label><button class="btn btn-s" type="submit">Guardar</button><button class="btn btn-t" type="button" data-quitar>Quitar</button></div><div class="msg"></div></form>';
    }).join('');
    cont.querySelectorAll('form').forEach(function (f) {
      var r = filas.filter(function (x) { return x.id === f.getAttribute('data-id'); })[0];
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        if (!f.nombre.value.trim()) return mensaje(f, 'El nombre no puede quedar vacío.');
        try { await L.cambiarFormulario(r.id, { nombre: f.nombre.value.trim(), aseguradora: f.aseguradora.value.trim() || null, ramo: f.ramo.value.trim() || null, para: f.para.value.trim() || null, publico: f.publico.checked }); mensaje(f, 'Guardado.', true); }
        catch (e) { mensaje(f, L.error(e)); }
      });
      f.querySelector('[data-quitar]').addEventListener('click', async function () {
        if (!window.confirm('¿Quitar el formulario "' + r.nombre + '"? Deja de estar en la página y el chat no lo enviará más.')) return;
        try { await L.quitarFormulario(r); await pintarFormularios(); } catch (e) { mensaje(f, L.error(e)); }
      });
    });
  }

  // "AXA, Mapfre ; SURA" -> ['AXA', 'Mapfre', 'SURA'] sin vacíos ni repetidos.
  function listaAseg(txt) {
    var vistos = {}, out = [];
    String(txt || '').split(/[,;\n]/).forEach(function (x) { x = x.trim(); var k = x.toLowerCase(); if (x && !vistos[k]) { vistos[k] = 1; out.push(x); } });
    return out;
  }

  async function pintarAliados() {
    var cont = $('listaAliados');
    cont.innerHTML = '<p class="nada">Cargando…</p>';
    await cargarAliados();
    var ids = Object.keys(aliados), faltan = ids.filter(function (id) { return !perfiles[id]; });
    if (faltan.length) { try { (await L.perfiles(faltan)).forEach(function (p) { perfiles[p.id] = p; }); } catch (e) { /* sin perfiles */ } }
    if (!ids.length) { cont.innerHTML = '<div class="vacio">Todavía no hay aliados.</div>'; return; }
    var nombresLu = [];
    try { nombresLu = await L.luAliadosNombres(); } catch (e) { nombresLu = []; }
    ids.sort(function (a, b) { return String(aliados[a].nombre || '').localeCompare(String(aliados[b].nombre || '')); });
    cont.innerHTML = ids.map(function (id) {
      var a = aliados[id], p = perfiles[id] || {};
      return '<div class="tarjeta"><form class="form" data-id="' + E(id) + '" novalidate>' +
        '<p class="ayuda"><b>' + (a.origen === 'levelup' ? 'Ya trabajaba con LPJ antes de la plataforma (LevelUp)' : 'Aliado nuevo de la plataforma') + '</b> · ' + E(p.correo || '') + (p.celular ? ' · ' + E(p.celular) : '') + ' · desde ' + E(L.fecha(a.creado)) + '</p>' +
        '<div class="fila2"><label>Nombre del aliado<input type="text" name="nombre" maxlength="120" value="' + E(a.nombre || p.nombre || '') + '"></label>' +
        '<label>% de comisión<input type="text" name="porcentaje" inputmode="decimal" maxlength="6" value="' + E(a.porcentaje == null ? '' : String(a.porcentaje)) + '"></label></div>' +
        '<label>Nombre del aliado en LevelUp<input type="text" name="levelup" maxlength="160" list="luAliadosLista" value="' + E(a.levelup_nombre || '') + '"></label>' +
        '<div class="fila2"><label>Aseguradoras con clave propia (no cotizarle con estas)<input type="text" name="claves_propias" maxlength="600" list="asegLista" placeholder="Separadas por coma" value="' + E((a.claves_propias || []).join(', ')) + '"></label>' +
        '<label>Aseguradoras que LPJ le cotiza<input type="text" name="cotizar_con" maxlength="600" list="asegLista" placeholder="Separadas por coma" value="' + E((a.cotizar_con || []).join(', ')) + '"></label></div>' +
        '<label>Nota sobre aseguradoras (la ve el aliado en Mis datos)<input type="text" name="aseguradoras_nota" maxlength="300" placeholder="Ej. Previsora cuando se abra la clave" value="' + E(a.aseguradoras_nota || '') + '"></label>' +
        (a.aseguradoras_actualizado ? '<p class="ayuda">Aseguradoras actualizadas el ' + E(L.fecha(a.aseguradoras_actualizado)) + (a.aseguradoras_detalle ? '. Le dijo a Justa ' + E(a.aseguradoras_detalle) : '') + '. Justa se las vuelve a preguntar cada 3 meses.</p>' : '<p class="ayuda">Justa le pregunta con qué aseguradoras trabaja en su próxima conversación.</p>') +
        '<p class="ayuda nivel-sug" data-nivel="' + E(id) + '"></p>' +
        '<p class="ayuda control-cot" data-control="' + E(id) + '"></p>' +
        '<div class="fila2"><label>Excepción: cotizaciones formales permitidas hasta<input type="date" name="excepcion" value="' + E(a.autoriza_cotizar_hasta || '') + '"></label>' +
        '<label>Motivo de la excepción<input type="text" name="excepcion_nota" maxlength="300" placeholder="Ej. licitación de cliente grande" value="' + E(a.autoriza_nota || '') + '"></label></div>' +
        '<div class="acciones"><button class="btn btn-s" type="submit">Guardar</button><button class="btn btn-t" type="button" data-quitar="1">Ya no es aliado</button></div><div class="msg"></div></form></div>';
    }).join('');
    ids.forEach(function (id) {
      L.nivelAliado(id).then(function (n) {
        var z = cont.querySelector('[data-nivel="' + id + '"]'); if (!z || !n) return;
        var act = aliados[id].porcentaje;
        z.innerHTML = 'Nivel según producción: <b>' + E(n.nivel) + '</b> (' + E(String(n.nivel_porcentaje)) + ' %) · prima 12 meses ' + L.pesos(n.prima_12m) + (n.tasa != null ? ' · emisión ' + E(String(n.tasa)) + ' %' : '') +
          (Number(act) !== Number(n.nivel_porcentaje) ? ' <button type="button" class="enlace" data-aplicar="' + E(String(n.nivel_porcentaje)) + '">Usar ' + E(String(n.nivel_porcentaje)) + ' %</button>' : '');
        var b = z.querySelector('[data-aplicar]');
        if (b) b.addEventListener('click', function () { var f = z.closest('form'); f.porcentaje.value = b.getAttribute('data-aplicar'); f.porcentaje.focus(); mensaje(f, 'Revise y oprima Guardar para aplicar.', true); });
      }).catch(function () {});
    });
    ids.forEach(function (id) {
      L.controlCotizacion(null, null, false, id).then(function (c) {
        var z = cont.querySelector('[data-control="' + id + '"]'); if (!z || !c) return;
        var MOT = { resultados_pendientes: c.vencidas_sin_resultado + ' cotizaciones vencidas sin resultado', sin_contrato: 'sin contrato', por_aprobar: 'límite mientras se aprueba', pausado: 'en pausa' };
        var m = (c.motivos || []).filter(function (x) { return MOT[x]; });
        L.cupoRamos(id).then(function (rs) { var b = (rs || []).filter(function (x) { return x.bloqueado; }); var zz = cont.querySelector('[data-control-ramos="' + id + '"]'); if (zz) zz.innerHTML = b.length ? 'Ramos en pausa por no emitir: <b>' + E(b.map(function (x) { return x.ramo + ' (' + x.cotizaciones + ' cot., ' + x.emisiones + ' emit.)'; }).join(', ')) + '</b>' : 'Todos los ramos abiertos'; }).catch(function () {});
        z.innerHTML = '<span data-control-ramos="' + E(id) + '"></span> · semáforo general ' + E(c.semaforo) +
          (m.length ? ' · <b>bloqueado: ' + E(m.map(function (x) { return MOT[x]; }).join(', ')) + '</b>' : '') + (c.excepcion_hasta ? ' · excepción hasta ' + E(L.fecha(c.excepcion_hasta)) : '');
      }).catch(function () {});
    });
    pintarNiveles();
    cont.insertAdjacentHTML('beforeend', '<datalist id="luAliadosLista">' + nombresLu.map(function (n) { return '<option value="' + E(n) + '">'; }).join('') + '</datalist>');
    cont.insertAdjacentHTML('beforeend', '<datalist id="asegLista">' + L.ASEGURADORAS.map(function (n) { return '<option value="' + E(n) + '">'; }).join('') + '</datalist>');
    cont.querySelectorAll('form').forEach(function (f) {
      var id = f.getAttribute('data-id');
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var pct = f.porcentaje.value.replace(',', '.').trim();
        if (!(Number(pct) > 0 && Number(pct) <= 100)) return mensaje(f, 'El porcentaje va de 1 a 100.');
        try { await L.hacerAliado(id, f.nombre.value.trim(), Number(pct)); await L.aliadoLevelup(id, f.levelup.value.trim()); await L.autorizarCotizar(id, f.excepcion.value || null, f.excepcion_nota.value.trim()); var cl = listaAseg(f.claves_propias.value), cc = listaAseg(f.cotizar_con.value); await L.guardarAseguradorasAliado(id, cl, cc, f.aseguradoras_nota.value.trim()); aliados[id].claves_propias = cl; aliados[id].cotizar_con = cc; aliados[id].aseguradoras_nota = f.aseguradoras_nota.value.trim(); aliados[id].porcentaje = Number(pct); aliados[id].levelup_nombre = f.levelup.value.trim(); mensaje(f, 'Guardado.', true); }
        catch (e) { mensaje(f, L.error(e)); }
      });
      f.querySelector('[data-quitar]').addEventListener('click', async function () {
        if (!window.confirm('¿Quitar esta cuenta como aliado? Sus clientes y negocios no se borran.')) return;
        try { await L.quitarAliado(id); await pintarAliados(); } catch (e) { mensaje(f, L.error(e)); }
      });
    });
  }


  // Escala de niveles de comisión (solo administrador).
  async function pintarNiveles() {
    var z = $('nivelesAliados'); if (!z) return;
    var ns; try { ns = await L.nivelesAliado(); } catch (e) { z.innerHTML = ''; return; }
    z.innerHTML = '<div class="tarjeta"><h3>Escala de niveles de comisión</h3><p class="ayuda">Prima neta recaudada (sin IVA, ya pagada por el cliente) en los últimos 12 meses y % de emisión sobre cotizaciones. El nivel que alcanza cada aliado aparece en su ficha; usted decide cuándo aplicarlo.</p>' +
      ns.map(function (n) {
        return '<form class="form f-nivel fila2" data-orden="' + n.orden + '"><label>Nivel<input name="nombre" value="' + E(n.nombre) + '" maxlength="40"></label>' +
          '<label>Prima mínima<input name="prima" inputmode="numeric" value="' + E(String(n.prima_minima)) + '"></label>' +
          '<label>Emisión mínima %<input name="tasa" inputmode="decimal" value="' + E(String(n.tasa_minima)) + '"></label>' +
          '<label>% comisión<input name="pct" inputmode="decimal" value="' + E(String(n.porcentaje)) + '"></label>' +
          '<label>Beneficios<input name="ben" maxlength="300" value="' + E(n.beneficios || '') + '"></label>' +
          '<div class="acciones"><button class="btn btn-s" type="submit">Guardar</button></div><div class="msg"></div></form>';
      }).join('') + '</div>';
    z.querySelectorAll('.f-nivel').forEach(function (f) {
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        try { await L.guardarNivel(Number(f.getAttribute('data-orden')), { nombre: f.nombre.value.trim(), prima_minima: Number(f.prima.value.replace(/\D/g, '')) || 0, tasa_minima: Number(f.tasa.value.replace(',', '.')) || 0, porcentaje: Number(f.pct.value.replace(',', '.')), beneficios: f.ben.value.trim() }); mensaje(f, 'Guardado.', true); }
        catch (e) { mensaje(f, L.error(e)); }
      });
    });
  }

  // ---------- Vínculo cuenta ↔ cliente de LevelUp ----------
  // Solo el equipo vincula: así el cliente ve sus pólizas, pagos y reclamos de LevelUp en Mi cuenta.
  async function pintarVinculo(usuarioId) {
    var z = $('luVinculo');
    if (!z) return;
    var v = null;
    try { v = await L.luVinculo(usuarioId); } catch (e) { z.innerHTML = '<p class="ayuda">' + E(L.error(e)) + '</p>'; return; }
    if (v) {
      z.innerHTML = '<p>Vinculada con <b>' + E(v.nombre || ('cliente ' + v.id_cliente)) + '</b>' + (v.identificacion ? ' · ' + E(v.identificacion) : '') + '. El cliente ve en Mi cuenta sus pólizas, pagos pendientes y reclamos de LevelUp.</p>' +
        '<div class="acciones"><button class="btn btn-t" type="button" id="btnDesvincular">Quitar vínculo</button></div>';
      $('btnDesvincular').addEventListener('click', async function () {
        try { await L.luDesvincular(usuarioId); pintarVinculo(usuarioId); } catch (e) { window.alert(L.error(e)); }
      });
      return;
    }
    z.innerHTML = '<p class="ayuda">Busque al cliente por nombre o NIT/cédula y confirme que es la misma persona o empresa antes de vincular: después verá sus pólizas y pagos.</p>' +
      '<input class="buscar" type="search" id="luBuscar" placeholder="Nombre o NIT/cédula en LevelUp"><div id="luResultados"></div>';
    var temp = null;
    $('luBuscar').addEventListener('input', function () {
      clearTimeout(temp);
      var q = this.value;
      temp = setTimeout(async function () {
        var r = [];
        try { r = await L.luBuscarClientes(q); } catch (e) { $('luResultados').innerHTML = '<p class="ayuda">' + E(L.error(e)) + '</p>'; return; }
        $('luResultados').innerHTML = r.map(function (c) {
          return '<div class="lu-res"><span><b>' + E(c.nombre || '') + '</b> · ' + E(c.identificacion || '') + (c.aliado ? ' · aliado ' + E(c.aliado) : '') + ' · ' + E(c.estado || '') + '</span><button class="btn btn-s" type="button" data-id="' + E(String(c.id_cliente)) + '">Vincular</button></div>';
        }).join('') || (q.trim().length >= 3 ? '<p class="ayuda">Sin resultados.</p>' : '');
        $('luResultados').querySelectorAll('[data-id]').forEach(function (b) {
          b.addEventListener('click', async function () {
            try { await L.luVincular(usuarioId, Number(b.getAttribute('data-id'))); pintarVinculo(usuarioId); } catch (e) { window.alert(L.error(e)); }
          });
        });
      }, 350);
    });
  }

  // ---------- Resumen del administrador ----------
  var URL_HIST = (window.LPJ_CONFIG && window.LPJ_CONFIG.apiChat || '').replace(/\/chat$/, '/leer-historico');
  async function historico(procesar) {
    var tok = await L.token(); if (!tok || !URL_HIST) return;
    var est = $('historicoEstado'), msg = $('historicoMsg');
    try {
      if (procesar) { msg.textContent = 'Procesando un lote… (puede tardar unos 4 minutos)'; $('btnHistorico').disabled = true;
        var p = await fetch(URL_HIST, { method: 'POST', headers: { authorization: 'Bearer ' + tok } }); var j = await p.json().catch(function () { return {}; });
        msg.textContent = !p.ok ? 'No se pudo: ' + (j.error || p.status) : j.ya_corriendo ? 'Ya hay una lectura en curso; sigue sola.' : j.tope_diario ? 'Se llegó al tope de lotes de hoy; mañana sigue.' : 'Listo: ' + (j.resumen ? j.resumen.revisados + ' correos revisados, ' + j.resumen.hallazgos + ' hallazgos nuevos' + (j.resumen.siguiente_lote ? '. La lectura sigue sola con el siguiente lote.' : '.') : '');
        $('btnHistorico').disabled = false; }
      var r = await fetch(URL_HIST + '?estado=1', { headers: { authorization: 'Bearer ' + tok } }); var d = await r.json();
      if (!r.ok) { est.textContent = d.error || 'Sin acceso.'; return; }
      est.textContent = 'Hallazgos guardados: ' + d.hallazgos + '. ' + (d.estado || []).map(function (x) { return x.clave.replace('historico:', '') + ' leído hasta ' + String(x.valor).slice(0, 10); }).join(' · ') + (d.estado && d.estado.length ? '' : 'Aún no empieza (necesita el permiso de Microsoft).') + ' Meta: ' + d.desde_limite + '.' + (d.corriendo ? ' Leyendo ahora: sigue sola por lotes, puede cerrar esta página.' : '');
    } catch (e) { est.textContent = 'No disponible todavía.'; $('btnHistorico').disabled = false; }
  }
  async function verResumen() {
    vista('vResumen');
    historico(false);
    $('resumenCifras').innerHTML = '<p class="nada">Cargando…</p>';
    var r;
    try { r = await L.resumenAdmin(); } catch (e) { $('resumenCifras').innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; r = null; }
    if (r) {
      var c = function (n, t) { return '<div class="contador"><b>' + E(String(n == null ? 0 : n)) + '</b>' + E(t) + '</div>'; };
      var pe = r.por_estado || {};
      $('resumenCifras').innerHTML =
        c(r.chats_hoy, 'Chats hoy') + c(r.chats_7d, 'Chats 7 días') + c(r.chats, 'Chats en total') +
        c(r.cuentas_7d, 'Cuentas nuevas 7 días') + c(r.cuentas, 'Cuentas') + c(r.aliados, 'Aliados') +
        c(r.solicitudes_7d, 'Solicitudes 7 días') + c(r.solicitudes, 'Solicitudes') +
        Object.keys(pe).map(function (k) { return c(pe[k], L.ESTADOS[k] || k); }).join('') + c(r.equipo, 'Equipo');
    }
    try {
      var lu = await L.luResumen();
      var c2 = function (n, tx) { return '<div class="contador"><b>' + E(String(n == null ? 0 : n)) + '</b>' + E(tx) + '</div>'; };
      $('resumenCifras').innerHTML += '<div class="contador contador-sep"><b>LevelUp</b>' + (lu.ultima_sync ? 'Actualizado ' + E(L.fecha(lu.ultima_sync, true)) : 'Sin sincronizar aún') + '</div>' +
        c2(lu.clientes, 'Clientes') + c2(lu.polizas, 'Pólizas vigentes') + c2(lu.vencen_30, 'Vencen en 30 días') + c2(lu.vencen_60, 'Vencen en 60 días') +
        c2(L.pesos(lu.cartera_saldo), 'Cartera pendiente') + c2(L.pesos(lu.cartera_vencida), 'Cartera vencida') + c2(lu.reclamos_abiertos, 'Reclamos abiertos');
    } catch (e) { /* sin copia de LevelUp todavía */ }
    var lc = $('listaChats');
    lc.innerHTML = '<p class="nada">Cargando…</p>';
    var chats;
    try { chats = await L.chats(80); } catch (e) { lc.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    if (!chats.length) { lc.innerHTML = '<div class="vacio">Todavía no hay conversaciones registradas.</div>'; return; }
    var ids = chats.map(function (x) { return x.usuario_id; }).filter(function (v, i, a) { return v && a.indexOf(v) === i && !perfiles[v]; });
    if (ids.length) { try { (await L.perfiles(ids)).forEach(function (p) { perfiles[p.id] = p; }); } catch (e) { /* sin perfiles */ } }
    lc.innerHTML = chats.map(function (x, i) {
      var msgs = Array.isArray(x.mensajes) ? x.mensajes : [];
      var primera = (msgs.filter(function (m) { return m.rol === 'cliente'; })[0] || {}).texto || '';
      var quien = x.usuario_id ? ((perfiles[x.usuario_id] || {}).nombre || (perfiles[x.usuario_id] || {}).correo || 'Con cuenta') + (aliados[x.usuario_id] ? ' (aliado)' : '') : 'Visitante sin cuenta';
      return '<details class="chat-reg"><summary><strong>' + E(L.fecha(x.actualizado)) + '</strong> · ' + E(quien) + ' · ' + E(String(x.n_mensajes)) + ' mensajes' + (x.tema ? ' · ' + E(x.tema) : '') +
        '<br><span class="ayuda">' + E(primera.slice(0, 160)) + '</span></summary><div class="chat-txt">' +
        msgs.map(function (m) { return '<p><b>' + (m.rol === 'cliente' ? 'Cliente' : 'Asistente') + ':</b> ' + E(m.texto || '') + '</p>'; }).join('') + '</div></details>';
    }).join('');
  }

  // ---------- Equipo LPJ ----------
  async function verEquipo() { vista('vEquipo'); await pintarEquipo(); }

  async function pintarEquipo() {
    var cont = $('listaEquipo');
    cont.innerHTML = '<p class="nada">Cargando…</p>';
    var eq;
    try { eq = await L.equipo(); } catch (e) { cont.innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var faltan = eq.map(function (x) { return x.usuario_id; }).filter(function (id) { return !perfiles[id]; });
    if (faltan.length) { try { (await L.perfiles(faltan)).forEach(function (p) { perfiles[p.id] = p; }); } catch (e) { /* sin perfiles */ } }
    cont.innerHTML = eq.map(function (x) {
      var p = perfiles[x.usuario_id] || {};
      return '<div class="tarjeta"><form class="form" data-id="' + E(x.usuario_id) + '" novalidate><p class="ayuda">' + E(p.correo || '') + '</p>' +
        '<div class="fila2"><label>Nombre<input type="text" name="nombre" maxlength="120" value="' + E(x.nombre || p.nombre || '') + '"></label>' +
        '<label>Rol<select name="rol"><option value="empleado"' + (x.rol !== 'admin' ? ' selected' : '') + '>Empleado</option><option value="admin"' + (x.rol === 'admin' ? ' selected' : '') + '>Administrador</option></select></label></div>' +
        '<div class="acciones"><button class="btn btn-s" type="submit">Guardar</button><button class="btn btn-t" type="button" data-quitar="1">Quitar del equipo</button></div><div class="msg"></div></form></div>';
    }).join('') || '<div class="vacio">No hay nadie en el equipo.</div>';
    cont.querySelectorAll('form').forEach(function (f) {
      var id = f.getAttribute('data-id');
      f.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        try { await L.agregarEquipo(id, f.nombre.value.trim(), f.rol.value); mensaje(f, 'Guardado.', true); } catch (e) { mensaje(f, L.error(e)); }
      });
      f.querySelector('[data-quitar]').addEventListener('click', async function () {
        if (!window.confirm('¿Quitar a esta persona del equipo? Su cuenta sigue existiendo, pero ya no entra al panel.')) return;
        try { await L.quitarEquipo(id); await pintarEquipo(); } catch (e) { mensaje(f, L.error(e)); }
      });
    });
  }

  async function cargarAliados() {
    try { aliados = {}; (await L.aliados()).forEach(function (a) { aliados[a.usuario_id] = a; }); } catch (e) { /* sin aliados */ }
  }

  var semaforos = {};
  function prioridad(s) {
    if (!aliados[s.usuario_id] || (s.tipo !== 'cotizacion' && s.tipo !== 'mejora' && s.tipo !== 'renovacion')) return 1; // clientes directos y trámites
    var r = semaforos[s.usuario_id]; var sem = r && r.semaforo;
    return sem === 'verde' || (r && r.emisiones > 0 && sem === 'en curso') ? 1 : (sem === 'amarillo' || sem === 'rojo') ? 3 : 2;
  }

  async function cargar() {
    await cargarAliados();
    try { semaforos = await L.prioridadesAliados(); } catch (e) { semaforos = {}; }
    try { todas = await L.todasSolicitudes(); } catch (e) { $('lista').innerHTML = '<div class="vacio">' + E(L.error(e)) + '</div>'; return; }
    var ids = todas.map(function (s) { return s.usuario_id; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    try { (await L.perfiles(ids)).forEach(function (p) { perfiles[p.id] = p; }); } catch (e) { /* sigue sin perfiles */ }
    pintarContadores();
    pintarFiltros();
    pintarLista();
    abrirDesdeHash();
  }

  function abierta(s) { return s.estado !== 'vigente' && s.estado !== 'cancelada'; }

  function pintarContadores() {
    var n = function (fn) { return todas.filter(fn).length; };
    $('contadores').innerHTML =
      '<div class="contador"><b>' + n(function (s) { return s.atencion; }) + '</b>Por atender</div>' +
      '<div class="contador"><b>' + n(function (s) { return abierta(s) && !s.atencion; }) + '</b>Esperando al cliente</div>' +
      '<div class="contador"><b>' + n(function (s) { return s.estado === 'pago_pendiente'; }) + '</b>Pago pendiente</div>' +
      '<div class="contador"><b>' + n(function (s) { return s.estado === 'vigente'; }) + '</b>Vigentes</div>';
  }

  function pintarFiltros() {
    var ops = [['atender', 'Por atender'], ['abiertas', 'Abiertas'], ['todas', 'Todas']].concat(Object.keys(L.ESTADOS).map(function (k) { return [k, L.ESTADOS[k]]; }));
    $('filtros').innerHTML = ops.map(function (o) {
      return '<button type="button" data-f="' + o[0] + '" class="' + (filtro === o[0] ? 'act' : '') + '">' + E(o[1]) + '</button>';
    }).join('');
    $('filtros').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () { filtro = b.getAttribute('data-f'); pintarFiltros(); pintarLista(); });
    });
  }

  function pintarLista() {
    var q = $('buscar').value.trim().toLowerCase();
    var lista = todas.filter(function (s) {
      if (filtro === 'atender' && !s.atencion) return false;
      if (filtro === 'abiertas' && !abierta(s)) return false;
      if (L.ESTADOS[filtro] && s.estado !== filtro) return false;
      if (!q) return true;
      var p = perfiles[s.usuario_id] || {};
      return ['#' + s.numero, s.empresa, s.cliente_nit, p.correo, p.nombre, p.celular, p.empresa, aliados[s.usuario_id] ? 'aliado ' + (aliados[s.usuario_id].nombre || '') : ''].join(' ').toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) { return (b.atencion ? 1 : 0) - (a.atencion ? 1 : 0) || (a.atencion && b.atencion ? prioridad(a) - prioridad(b) : 0) || (a.actualizado < b.actualizado ? 1 : -1); });
    if (!lista.length) {
      $('lista').innerHTML = '<div class="vacio">' + (filtro === 'atender' && !q ? 'No hay solicitudes por atender.' : 'No hay solicitudes en este filtro.') + '</div>';
      return;
    }
    $('lista').innerHTML = lista.map(function (s) {
      var p = perfiles[s.usuario_id] || {};
      return '<button type="button" class="item-sol' + (actual && actual.id === s.id ? ' act' : '') + '" data-id="' + E(s.id) + '">' +
        '<span class="item-num">' + (s.atencion ? '<i class="punto" title="Por atender"></i>' : '') + '#' + E(s.numero) + '</span>' +
        '<span class="item-txt"><strong>' + E(s.empresa || p.empresa || '—') + '</strong><span>' + E(L.TIPOS_SOLICITUD[s.tipo] || s.tipo) + ' · ' + (aliados[s.usuario_id] ? 'Aliado ' + E(aliados[s.usuario_id].nombre || p.nombre || '') : E(p.nombre || p.correo || '')) + ' · ' + L.fecha(s.actualizado) + '</span>' +
          (aliados[s.usuario_id] && semaforos[s.usuario_id] ? '<span class="prio prio-' + prioridad(s) + '">' + (prioridad(s) === 1 ? 'Prioridad alta' : prioridad(s) === 3 ? 'Prioridad baja' : 'Prioridad normal') + ' · ' + E(semaforos[s.usuario_id].emisiones || 0) + ' de ' + E(semaforos[s.usuario_id].cotizaciones || 0) + ' emitidas</span>' : '') + '</span>' +
        '<span class="badge est-' + E(s.estado) + '">' + E(L.ESTADOS[s.estado] || s.estado) + '</span></button>';
    }).join('');
    $('lista').querySelectorAll('.item-sol').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-id');
        if (location.hash === '#s=' + id) abrir(id); else location.hash = 's=' + id;
      });
    });
  }

  function abrirDesdeHash() {
    var m = location.hash.match(/^#s=([0-9a-f-]{36})$/);
    if (m && !$('vPanel').classList.contains('oculto')) abrir(m[1]);
  }

  function docs(archivos) {
    if (!archivos.length) return '<p class="nada">Sin documentos.</p>';
    return '<ul class="docs">' + archivos.map(function (a) {
      return '<li><span>' + E(a.nombre) + '<small>' + E(L.TIPOS_ARCHIVO[a.tipo] || a.tipo) + ' · ' + (a.subido_por === 'asesor' ? 'Asesor' : 'Cliente') + ' · ' + L.fecha(a.creado, true) + '</small></span>' +
        '<button type="button" class="btn btn-s" data-ruta="' + E(a.ruta) + '">Ver</button></li>';
    }).join('') + '</ul>';
  }

  function historial(eventos) {
    var autor = { cliente: 'Cliente', asesor: 'Asesor', sistema: 'Sistema' };
    return '<ul class="hist">' + eventos.slice().reverse().map(function (e) {
      return '<li><b>' + E(L.ESTADOS[e.estado] || e.estado) + '</b><small>' + L.fecha(e.creado, true) + ' · ' + (autor[e.autor] || '') + '</small>' + (e.nota ? '<p>' + E(e.nota) + '</p>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function charla(ms) {
    if (!ms.length) return '<p class="nada">Sin conversación guardada.</p>';
    var cls = { cliente: 'cli', asistente: 'asi', asesor: 'ase' };
    return '<div class="charla">' + ms.map(function (m) {
      return '<div class="' + (cls[m.rol] || 'asi') + '">' + (m.rol === 'asesor' ? '<small>Asesor · ' + L.fecha(m.creado) + '</small>' : '') + E(m.texto) + '</div>';
    }).join('') + '</div>';
  }

  function textoAviso(s, nota) {
    var p = perfiles[s.usuario_id] || {};
    var l = ['Hola' + (p.nombre ? ' ' + p.nombre.split(' ')[0] : '') + ',', '',
      'Su solicitud #' + s.numero + (s.empresa ? ' (' + s.empresa + ')' : '') + ' está en estado: ' + L.ESTADOS[s.estado] + '.'];
    if (nota) l.push('', nota);
    if (s.estado === 'pago_pendiente') {
      l.push('');
      if (s.link_pago) l.push('Link de pago: ' + s.link_pago);
      if (s.referencia_pago) l.push('Referencia: ' + s.referencia_pago);
    }
    l.push('', 'Puede ver el detalle y los documentos en: ' + C.sitio + '/mi-cuenta.html#s=' + s.id, '', 'Cordial saludo,', C.nombreAsesor, 'LPJ Consultores · ' + C.whatsappVisible);
    return l.join('\n');
  }

  function archivosDe(input) {
    var lista = Array.prototype.slice.call(input.files || []);
    var problema = lista.map(L.problemaArchivo).filter(Boolean)[0];
    if (problema) throw new Error(problema);
    return lista;
  }

  async function abrir(id) {
    var z = $('detalle');
    z.innerHTML = '<p class="nada">Cargando…</p>';
    var d, polizas = [];
    try { d = await L.solicitud(id); } catch (e) { actual = null; z.innerHTML = '<div class="vacio">No se encontró la solicitud.</div>'; return; }
    var s = d.solicitud;
    actual = s;
    if (!perfiles[s.usuario_id]) { try { (await L.perfiles([s.usuario_id])).forEach(function (x) { perfiles[x.id] = x; }); } catch (e) { /* sin perfil */ } }
    var i0 = todas.findIndex(function (x) { return x.id === s.id; });
    if (i0 >= 0) todas[i0] = s; else todas.unshift(s);
    pintarContadores();
    pintarLista();
    var p = perfiles[s.usuario_id] || {};
    var cel = celularWa(p.celular);
    var estadoDocs = [];
    var ali = aliados[s.usuario_id] || null;
    var nitCliente = ali ? (s.cliente_nit || '') : '';
    try { polizas = await L.polizasDe(s.usuario_id); } catch (e) { polizas = []; }
    if (ali) polizas = polizas.filter(function (x) { return x.solicitud_id === s.id || (nitCliente && x.cliente_nit === nitCliente); });
    var cuotas = [], comis = [];
    try { cuotas = (await L.carteraDe(s.usuario_id)).filter(function (c) { return polizas.some(function (x) { return x.id === c.poliza_id; }); }); } catch (e) { cuotas = []; }
    if (ali) { try { comis = (await L.comisionesDe(s.usuario_id)).filter(function (c) { return polizas.some(function (x) { return x.id === c.poliza_id; }); }); } catch (e) { comis = []; } }
    try { estadoDocs = L.estadoDocumentos(await L.documentosDe(s.usuario_id, nitCliente || null), { conSarlaft: true, solicitudId: s.id }); } catch (e) { estadoDocs = []; }
    var etq = { al_dia: 'Al día', vencido: 'Vencido', falta: 'Falta' };
    var tarjetaDocs = '<div class="tarjeta"><h3>Documentos para emitir</h3>' + (estadoDocs.length ? '<ul class="docs docs-estado">' + estadoDocs.map(function (x) {
      var det = x.estado === 'falta' ? x.nota : (x.vence ? (x.estado === 'al_dia' ? 'Sirve hasta el ' : 'Venció el ') + L.fecha(x.vence.toISOString()) : 'Subido el ' + L.fecha(x.archivo.creado));
      return '<li><span>' + E(x.nombre) + ' <b class="doc-' + x.estado + '">' + etq[x.estado] + '</b><small>' + E(det) + '</small></span>' +
        (x.archivo ? '<button type="button" class="btn btn-s" data-ruta="' + E(x.archivo.ruta) + '">Ver</button>' : '') + '</li>';
    }).join('') + '</ul><p class="ayuda">Para cargar un documento del cliente use "Adjuntar archivos" y elija su tipo. El SARLAFT cuenta solo si se subió en esta solicitud.</p>' : '<p class="nada">No se pudieron leer.</p>') + '</div>';

    z.innerHTML =
      '<div class="det-cab"><div><h2>#' + E(s.numero) + ' · ' + E(s.empresa || p.empresa || '—') + '</h2><p>' + E(L.TIPOS_SOLICITUD[s.tipo] || s.tipo) + ' · Creada el ' + L.fecha(s.creado, true) + ' · Actualizada el ' + L.fecha(s.actualizado, true) + '</p></div>' +
      '<span class="badge est-' + E(s.estado) + '">' + E(L.ESTADOS[s.estado] || s.estado) + '</span></div>' +
      (s.atencion ? '<div class="aviso-atencion"><span>' + (s.estado === 'cancelada' ? 'El cliente canceló esta solicitud.' : 'El cliente está esperando su respuesta.') + '</span><button type="button" class="enlace" id="btnAtendida">Marcar como atendida</button></div>' : '') +

      (ali ? '<div class="tarjeta"><h3>Cliente del aliado</h3><dl class="kv"><dt>Cliente</dt><dd>' + E(s.empresa || '—') + '</dd><dt>NIT o cédula</dt><dd>' + E(s.cliente_nit || 'No lo escribió') + '</dd></dl>' +
        '<p class="ayuda">El cliente no tiene cuenta: todo lo ve el aliado en su cuenta.</p></div>' : '') +
      '<div class="tarjeta"><h3>' + (ali ? 'Aliado que trajo el negocio' + (ali.porcentaje ? ' · ' + E(String(ali.porcentaje)) + '% de comisión' : '') : 'Cliente') + '</h3><dl class="kv">' +
      '<dt>Nombre</dt><dd>' + E(p.nombre || '—') + '</dd>' +
      '<dt>Empresa</dt><dd>' + E(p.empresa || '—') + (p.nit ? ' · NIT ' + E(p.nit) : '') + '</dd>' +
      '<dt>Correo</dt><dd>' + (p.correo ? '<a href="mailto:' + encodeURIComponent(p.correo).replace(/%40/g, '@') + '">' + E(p.correo) + '</a>' : '—') + '</dd>' +
      '<dt>Celular</dt><dd>' + (cel ? '<a href="https://wa.me/' + cel + '" target="_blank" rel="noopener">' + E(p.celular) + '</a>' : E(p.celular || '—')) + '</dd>' +
      '<dt>Autorizó tratamiento de datos</dt><dd>' + (p.autoriza_datos ? L.fecha(p.autoriza_datos, true) : 'No registra') + '</dd></dl>' +
      '<form class="form form-aliado" id="fAliado" novalidate>' + (ali
        ? '<p class="ayuda">Esta cuenta es de aliado.</p><div class="fila2"><label>Nombre del aliado<input type="text" name="nombre" maxlength="120" value="' + E(ali.nombre || '') + '"></label><label>% de comisión para el aliado<input type="text" name="porcentaje" inputmode="decimal" maxlength="6" value="' + E(ali.porcentaje == null ? '' : String(ali.porcentaje)) + '"></label></div><div class="acciones"><button class="btn btn-s" type="submit">Guardar aliado</button><button class="btn btn-s" type="button" id="btnQuitarAliado">Ya no es aliado</button></div>'
        : '<button class="btn btn-s" type="submit">Marcar esta cuenta como aliado</button>') +
      '<div class="msg" role="alert"></div></form></div>' +
      (ali ? '' : '<div class="tarjeta"><h3>Cliente en LevelUp</h3><div id="luVinculo"><p class="nada">Cargando…</p></div></div>') +

      '<div class="tarjeta"><h3>Responder y actualizar</h3><form class="form" id="fActualizar" novalidate>' +
      '<label>Estado<select name="estado">' + Object.keys(L.ESTADOS).map(function (k) { return '<option value="' + k + '"' + (k === s.estado ? ' selected' : '') + '>' + E(L.ESTADOS[k]) + '</option>'; }).join('') + '</select></label>' +
      '<label>Nota para el cliente (la verá en su cuenta)<textarea name="nota" maxlength="2000" placeholder="Ej.: Le enviamos 3 opciones; la de AXA Colpatria mejora la RC y baja la prima."></textarea></label>' +
      '<p class="ayuda"><button type="button" class="enlace" id="btnCarta">La aseguradora pide carta de nombramiento</button> (solo si la aseguradora la exige: llena la nota con el enlace a la carta prellenada).</p>' +
      '<div class="fila2"><label>Link de pago de la aseguradora<input type="url" name="link" placeholder="https://…" value="' + E(s.link_pago || '') + '"></label>' +
      '<label>Referencia de pago<input type="text" name="ref" maxlength="120" value="' + E(s.referencia_pago || '') + '"></label></div>' +
      '<div class="fila2"><label>Adjuntar archivos' + L.campoArchivo(true) + '</label>' +
      '<label>Tipo de archivo<select name="tipo"><option value="cotizacion">Cotización</option><option value="poliza_emitida">Póliza emitida</option><option value="recibo_pago">Recibo de pago</option>' +
      L.DOCUMENTOS.map(function (x) { return '<option value="' + x.tipo + '">' + E(x.nombre) + ' (del cliente)</option>'; }).join('') +
      '<option value="otro">Otro</option></select></label></div>' +
      '<div class="msg" role="alert"></div><button class="btn btn-p" type="submit">Guardar</button></form>' +
      '<div id="avisar" class="acciones oculto"></div></div>' +

      '<div class="grid2"><div>' +
      '<div class="tarjeta"><h3>Datos de la solicitud</h3><dl class="kv">' + L.filasDatos(s.datos).map(function (r) { return '<dt>' + E(r[0]) + '</dt><dd>' + E(r[1]) + '</dd>'; }).join('') + '</dl>' +
      (s.ajustes && s.ajustes.length ? '<h3 class="sub">Ajustes pedidos</h3><ul class="hist">' + s.ajustes.map(function (a) { return '<li><small>' + L.fecha(a.fecha, true) + '</small><p>' + E(a.texto) + '</p></li>'; }).join('') + '</ul>' : '') +
      (s.opcion_elegida ? '<p class="elegida">Opción elegida para emitir: <b>' + E(s.opcion_elegida) + '</b></p>' : '') + '</div>' +
      tarjetaDocs +
      '<div class="tarjeta"><h3>Archivos de esta solicitud</h3>' + docs(d.archivos) + '</div>' +
      '<div class="tarjeta"><h3>Registrar póliza emitida</h3><form class="form" id="fPoliza" novalidate>' +
      '<div class="fila2"><label>Aseguradora<input type="text" name="aseguradora" list="aseguradoras" maxlength="80"></label><label>Número de póliza<input type="text" name="numero" maxlength="60"></label></div>' +
      '<div class="fila2"><label>Vigencia desde<input type="date" name="desde"></label><label>Vigencia hasta<input type="date" name="hasta"></label></div>' +
      '<div class="fila2"><label>Prima anual (COP)<input type="text" name="prima" inputmode="numeric" maxlength="20"></label><label>PDF de la póliza' + L.campoArchivo(false) + '</label></div>' +
      '<label class="check"><input type="checkbox" name="vigente" checked> Marcar la solicitud como Póliza vigente</label>' +
      '<datalist id="aseguradoras"><option>AXA Colpatria</option><option>SURA</option><option>Allianz</option><option>Mapfre</option><option>HDI</option><option>Liberty</option><option>Seguros Bolívar</option><option>Seguros del Estado</option><option>La Equidad</option></datalist>' +
      '<div class="msg" role="alert"></div><button class="btn btn-s" type="submit">Registrar póliza</button></form>' +
      (polizas.length ? '<h3 class="sub">Pólizas de este cliente</h3><ul class="docs">' + polizas.map(function (x) { return '<li><span>' + E(x.aseguradora) + ' · ' + E(x.numero || 's/n') + '<small>' + L.fecha(x.vigencia_desde) + ' – ' + L.fecha(x.vigencia_hasta) + ' · ' + L.pesos(x.prima) + '</small></span>' + (x.archivo_ruta ? '<button type="button" class="btn btn-s" data-ruta="' + E(x.archivo_ruta) + '">Ver</button>' : '') + '</li>'; }).join('') + '</ul>' : '') +
      '</div>' + tarjetaPagos(polizas, cuotas, ali, comis) +
      '</div><div>' +
      '<div class="tarjeta"><h3>Historial</h3>' + historial(d.eventos) + '</div>' +
      '<div class="tarjeta"><h3>Conversación</h3>' + charla(d.mensajes) + '</div>' +
      '</div></div>';

    z.querySelectorAll('[data-ruta]').forEach(function (b) { b.addEventListener('click', function () { L.abrirArchivo(b.getAttribute('data-ruta')); }); });
    var ba = $('btnAtendida');
    if (ba) ba.addEventListener('click', async function () {
      ba.disabled = true;
      try { await L.actualizarSolicitud(s.id, s.estado); await abrir(s.id); }
      catch (e) { ba.disabled = false; window.alert(L.error(e)); }
    });
    var charlaEl = z.querySelector('.charla');
    if (charlaEl) charlaEl.scrollTop = charlaEl.scrollHeight;

    enlazarPagos(s, polizas, ali);
    if (!ali) pintarVinculo(s.usuario_id);
    $('fAliado').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      var pct = f.porcentaje ? f.porcentaje.value.replace(',', '.').trim() : '';
      if (pct && !(Number(pct) > 0 && Number(pct) <= 100)) return mensaje(f, 'El porcentaje va de 1 a 100.');
      b.disabled = true;
      try {
        await L.hacerAliado(s.usuario_id, f.nombre ? f.nombre.value.trim() : (p.empresa || p.nombre || ''), pct ? Number(pct) : (ali ? null : 60));
        await cargarAliados(); await abrir(s.id);
      } catch (e) { b.disabled = false; mensaje(f, L.error(e)); }
    });
    if ($('btnQuitarAliado')) $('btnQuitarAliado').addEventListener('click', async function () {
      this.disabled = true;
      try { await L.quitarAliado(s.usuario_id); await cargarAliados(); await abrir(s.id); } catch (e) { this.disabled = false; mensaje($('fAliado'), L.error(e)); }
    });
    if ($('btnCarta')) $('btnCarta').addEventListener('click', function () {
      var f = $('fActualizar');
      var aseg = window.prompt('¿Qué aseguradora pide la carta?', '') || '';
      var ramos = window.prompt('¿Para qué seguros o ramos?', '') || '';
      var url = location.origin + '/carta-nombramiento.html?' + new URLSearchParams({ tomador: p.empresa || p.nombre || '', nit: p.nit || '', aseguradora: aseg, ramos: ramos }).toString();
      f.nota.value = (f.nota.value ? f.nota.value + '\n\n' : '') + 'Para continuar, ' + (aseg || 'la aseguradora') + ' nos pide una carta de nombramiento de LPJ Consultores como intermediario. Está prellenada aquí: ' + url + ' . Por favor imprímala, fírmela el representante legal y súbala en Documentos o respóndanos con ella. Apenas la tengamos seguimos con la cotización.';
      if (f.estado.querySelector('option[value="ajustes_solicitados"]')) f.estado.value = 'ajustes_solicitados';
      f.nota.focus();
    });
    $('fActualizar').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      if (b.disabled) return;
      var link = f.link.value.trim(), ref = f.ref.value.trim(), nota = f.nota.value.trim(), archivos;
      if (link && !/^https?:\/\//i.test(link)) return mensaje(f, 'El link de pago debe empezar por https://');
      if (f.estado.value === 'pago_pendiente' && !link && !ref) return mensaje(f, 'Para "Pago pendiente" escriba el link o la referencia de pago.');
      try { archivos = archivosDe(f.archivo); } catch (e) { return mensaje(f, e.message); }
      if (f.estado.value === s.estado && !nota && !archivos.length && link === (s.link_pago || '') && ref === (s.referencia_pago || '')) return mensaje(f, 'No hay cambios para guardar.');
      b.disabled = true; mensaje(f, archivos.length ? 'Subiendo archivos…' : 'Guardando…', true);
      try {
        for (var i = 0; i < archivos.length; i++) {
          await L.subirArchivo(archivos[i], { usuarioId: s.usuario_id, solicitudId: s.id, tipo: f.tipo.value, subidoPor: 'asesor', clienteNit: nitCliente || null });
        }
        if (archivos.length && !nota) nota = 'Se adjuntó: ' + archivos.map(function (a) { return a.name; }).join(', ');
        var nueva = await L.actualizarSolicitud(s.id, f.estado.value, nota, link, ref);
        var i2 = todas.findIndex(function (x) { return x.id === s.id; });
        if (i2 >= 0) todas[i2] = nueva;
        actual = nueva;
        pintarContadores();
        pintarLista();
        f.querySelectorAll('input, select, textarea, button').forEach(function (c) { c.disabled = true; });
        var insignia = z.querySelector('.det-cab .badge'), aviso = z.querySelector('.aviso-atencion');
        if (insignia) { insignia.textContent = L.ESTADOS[nueva.estado] || nueva.estado; insignia.className = 'badge est-' + nueva.estado; }
        if (aviso) aviso.remove();
        mensaje(f, 'Guardado. El cliente ya lo ve en su cuenta. Avísele:', true);
        mostrarAvisos(nueva, nota);
      } catch (e) { mensaje(f, L.error(e)); b.disabled = false; }
    });

    $('fPoliza').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      if (b.disabled) return;
      var aseg = f.aseguradora.value.trim(), archivos;
      if (!aseg) return mensaje(f, 'Escriba la aseguradora.');
      if (f.desde.value && f.hasta.value && f.hasta.value < f.desde.value) return mensaje(f, 'La vigencia termina antes de empezar. Revise las fechas.');
      try { archivos = archivosDe(f.archivo); } catch (e) { return mensaje(f, e.message); }
      b.disabled = true; mensaje(f, 'Guardando…', true);
      try {
        var ruta = null;
        if (archivos[0]) ruta = (await L.subirArchivo(archivos[0], { usuarioId: s.usuario_id, solicitudId: s.id, tipo: 'poliza_emitida', subidoPor: 'asesor', clienteNit: nitCliente || null })).ruta;
        var prima = f.prima.value.replace(/\D/g, '');
        await L.registrarPoliza({
          usuario_id: s.usuario_id, solicitud_id: s.id, aseguradora: aseg,
          numero: f.numero.value.trim() || null, vigencia_desde: f.desde.value || null, vigencia_hasta: f.hasta.value || null,
          prima: prima ? Number(prima) : null, archivo_ruta: ruta,
          cliente: ali ? (s.empresa || null) : null, cliente_nit: nitCliente || null
        });
        var nota = 'Su póliza de ' + aseg + (f.numero.value.trim() ? ' N.º ' + f.numero.value.trim() : '') + ' quedó registrada. La encuentra en Mi cuenta, pestaña Pólizas.';
        var nueva = await L.actualizarSolicitud(s.id, f.vigente.checked ? 'vigente' : s.estado, nota);
        await abrir(s.id);
        mostrarAvisos(nueva, nota);
      } catch (e) { mensaje(f, L.error(e)); b.disabled = false; }
    });
  }

  // ---------- Pagos (cartera) y comisiones de las pólizas de esta solicitud ----------
  function opcionesPoliza(polizas) {
    return polizas.map(function (x) {
      return '<option value="' + E(x.id) + '">' + E(x.aseguradora + ' · ' + (x.numero || 's/n') + ' · ' + L.pesos(x.prima)) + '</option>';
    }).join('');
  }

  function tarjetaPagos(polizas, cuotas, ali, comis) {
    if (!polizas.length) return '<div class="tarjeta"><h3>Pagos' + (ali ? ' y comisión' : '') + '</h3><p class="nada">Registre primero la póliza emitida.</p></div>';
    var etq = { pagada: 'Pagada', vencida: 'Vencida', por_vencer: 'Por vencer', pendiente: 'Pendiente' };
    var h = '<div class="tarjeta"><h3>Pagos del cliente</h3>' +
      (cuotas.length ? '<ul class="docs">' + cuotas.map(function (c) {
        var e = L.estadoCuota(c);
        return '<li><span>' + E(c.concepto) + ' · ' + L.pesos(c.valor) + ' <b class="badge cuota-b-' + e + '">' + etq[e] + '</b><small>' +
          (e === 'pagada' ? 'Pagada el ' + L.fecha(c.fecha_pago) : 'Pagar antes del ' + L.fecha(c.fecha_limite)) + (c.medio ? ' · ' + E(c.medio) : '') + '</small></span>' +
          '<span class="acciones">' + (e === 'pagada'
            ? '<button type="button" class="btn btn-s" data-cuota="' + E(c.id) + '" data-hacer="pendiente">Deshacer</button>'
            : '<button type="button" class="btn btn-s" data-cuota="' + E(c.id) + '" data-hacer="pagada">Marcar pagada</button>') +
          '<button type="button" class="btn btn-s" data-cuota="' + E(c.id) + '" data-hacer="anulada">Anular</button></span></li>';
      }).join('') + '</ul>' : '<p class="nada">Sin cuotas registradas.</p>') +
      '<form class="form" id="fCuota" novalidate><h3 class="sub">Registrar cuota o pago</h3>' +
      '<label>Póliza<select name="poliza">' + opcionesPoliza(polizas) + '</select></label>' +
      '<div class="fila2"><label>Concepto<input type="text" name="concepto" maxlength="200" placeholder="Contado · Financiada con Finesa"></label><label>Valor de cada cuota (COP)<input type="text" name="valor" inputmode="numeric" maxlength="20"></label></div>' +
      '<div class="fila2"><label>Pagar antes del<input type="date" name="limite"></label><label>Medio de pago<input type="text" name="medio" maxlength="200" placeholder="Link AXA, PSE, financiera…"></label></div>' +
      '<div class="fila2"><label>Número de cuotas mensuales<input type="number" name="n" min="1" max="12" value="1"></label><label class="check"><input type="checkbox" name="pagada"> La primera ya está pagada</label></div>' +
      '<div class="msg" role="alert"></div><button class="btn btn-s" type="submit">Guardar</button></form></div>';
    if (!ali) return h;
    var etc = { causada: 'Esperando pago de la aseguradora', recibida: 'Recibida, por girar', girada: 'Girada al aliado' };
    h += '<div class="tarjeta"><h3>Comisión del aliado</h3>' +
      (comis.length ? '<ul class="docs">' + comis.map(function (c) {
        var sig = c.estado === 'causada' ? ['recibida', 'La aseguradora pagó'] : c.estado === 'recibida' ? ['girada', 'Marcar girada'] : null;
        return '<li><span>' + E(c.aseguradora || '') + ' · ' + L.pesos(c.valor) + (c.porcentaje ? ' (' + E(String(c.porcentaje)) + '%)' : '') +
          ' <b class="badge com-' + E(c.estado) + '">' + etc[c.estado] + '</b>' + (c.fecha_girada ? '<small>Girada el ' + L.fecha(c.fecha_girada) + '</small>' : '') + '</span>' +
          (sig ? '<span class="acciones"><button type="button" class="btn btn-s" data-comision="' + E(c.id) + '" data-hacer="' + sig[0] + '">' + sig[1] + '</button></span>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="nada">Sin comisión registrada.</p>') +
      '<form class="form" id="fComision" novalidate><h3 class="sub">Registrar comisión</h3>' +
      '<label>Póliza<select name="poliza">' + opcionesPoliza(polizas) + '</select></label>' +
      '<div class="fila2"><label>% de comisión de la póliza (lo que paga la aseguradora)<input type="text" name="compol" inputmode="decimal" maxlength="6" placeholder="Ej. 13 en autos, 30 en cumplimiento"></label><p class="ayuda" id="pctSugerido"></p></div>' +
      '<div class="fila2"><label>Comisión que paga la aseguradora a LPJ (COP)<input type="text" name="base" inputmode="numeric" maxlength="20"></label><label>% para el aliado<input type="text" name="pct" inputmode="decimal" maxlength="6" value="' + E(ali.porcentaje == null ? '' : String(ali.porcentaje)) + '"></label></div>' +
      '<div class="fila2"><label>Valor para el aliado (COP)<input type="text" name="valor" inputmode="numeric" maxlength="20"></label><label>Nota<input type="text" name="nota" maxlength="200"></label></div>' +
      '<div class="msg" role="alert"></div><button class="btn btn-s" type="submit">Guardar comisión</button></form></div>';
    return h;
  }

  function sumarMeses(iso, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1 + n, Number(m[3]));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function hoyIso() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function enlazarPagos(s, polizas, ali) {
    var z = $('detalle');
    z.querySelectorAll('[data-cuota]').forEach(function (b) {
      b.addEventListener('click', async function () {
        b.disabled = true;
        var hacer = b.getAttribute('data-hacer');
        try {
          await L.guardarCartera({ id: b.getAttribute('data-cuota'), estado: hacer, fecha_pago: hacer === 'pagada' ? hoyIso() : null });
          await abrir(s.id);
        } catch (e) { b.disabled = false; window.alert(L.error(e)); }
      });
    });
    z.querySelectorAll('[data-comision]').forEach(function (b) {
      b.addEventListener('click', async function () {
        b.disabled = true;
        var hacer = b.getAttribute('data-hacer'), fila = { id: b.getAttribute('data-comision'), estado: hacer };
        if (hacer === 'girada') fila.fecha_girada = hoyIso();
        try { await L.guardarComision(fila); await abrir(s.id); } catch (e) { b.disabled = false; window.alert(L.error(e)); }
      });
    });
    var fc = $('fCuota');
    if (fc) fc.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var f = ev.target, b = f.querySelector('[type=submit]');
      var valor = Number(f.valor.value.replace(/\D/g, '')), n = Math.max(1, Math.min(12, Number(f.n.value) || 1));
      if (!f.concepto.value.trim()) return mensaje(f, 'Escriba el concepto (ej.: Contado, Financiada con Finesa).');
      if (!valor) return mensaje(f, 'Escriba el valor.');
      if (n > 1 && !f.limite.value) return mensaje(f, 'Para varias cuotas ponga la fecha de la primera.');
      var pol = polizas.filter(function (x) { return x.id === f.poliza.value; })[0];
      b.disabled = true; mensaje(f, 'Guardando…', true);
      try {
        for (var i = 0; i < n; i++) {
          var pagada = f.pagada.checked && i === 0;
          await L.guardarCartera({
            usuario_id: s.usuario_id, poliza_id: f.poliza.value, cliente: ali ? (pol && pol.cliente) || s.empresa || null : null,
            concepto: n > 1 ? f.concepto.value.trim() + ' — cuota ' + (i + 1) + ' de ' + n : f.concepto.value.trim(),
            valor: valor, fecha_limite: f.limite.value ? sumarMeses(f.limite.value, i) : null, medio: f.medio.value.trim() || null,
            estado: pagada ? 'pagada' : 'pendiente', fecha_pago: pagada ? hoyIso() : null
          });
        }
        await abrir(s.id);
      } catch (e) { b.disabled = false; mensaje(f, L.error(e)); }
    });
    var fm = $('fComision');
    if (fm) {
      var calc = function () {
        var base = Number(fm.base.value.replace(/\D/g, '')), pct = Number(fm.pct.value.replace(',', '.'));
        if (base && pct) fm.valor.value = String(Math.round(base * pct / 100));
      };
      fm.base.addEventListener('input', calc); fm.pct.addEventListener('input', calc);
      var sugerirPorPoliza = async function () {
        var pol = polizas.filter(function (x) { return x.id === fm.poliza.value; })[0];
        if (!pol || !pol.aseguradora) return;
        try { var r = await L.porcentajeParaPoliza(s.usuario_id, null, pol.aseguradora, pol.ramo); if (r) { if (r.comision != null) fm.compol.value = String(r.comision); fm.pct.value = String(r.porcentaje); $('pctSugerido').textContent = 'Sugerido ' + r.porcentaje + ' %: ' + r.motivo + '.'; calc(); } } catch (e) { /* manual */ }
      };
      fm.poliza.addEventListener('change', sugerirPorPoliza); sugerirPorPoliza();
      fm.compol.addEventListener('change', async function () {
        var c = Number(fm.compol.value.replace(',', '.')); if (!(c > 0)) return;
        try { var r = await L.porcentajeParaPoliza(s.usuario_id, c); if (r) { fm.pct.value = String(r.porcentaje); $('pctSugerido').textContent = 'Sugerido ' + r.porcentaje + ' %: ' + r.motivo + '.'; calc(); } } catch (e) { /* queda el manual */ }
      });
      fm.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var f = ev.target, b = f.querySelector('[type=submit]');
        var valor = Number(f.valor.value.replace(/\D/g, ''));
        if (!valor) return mensaje(f, 'Escriba el valor para el aliado.');
        var pol = polizas.filter(function (x) { return x.id === f.poliza.value; })[0] || {};
        var pct = Number(f.pct.value.replace(',', '.'));
        b.disabled = true; mensaje(f, 'Guardando…', true);
        try {
          await L.guardarComision({
            aliado_id: s.usuario_id, poliza_id: pol.id || null, cliente: pol.cliente || s.empresa || null, aseguradora: pol.aseguradora || null,
            prima: pol.prima || null, porcentaje: pct || null, valor: valor, estado: 'causada', nota: f.nota.value.trim() || null
          });
          await abrir(s.id);
        } catch (e) { b.disabled = false; mensaje(f, L.error(e)); }
      });
    }
  }

  function mostrarAvisos(s, nota) {
    var z = $('avisar');
    if (!z) return;
    var p = perfiles[s.usuario_id] || {};
    var cuerpo = textoAviso(s, nota);
    var asunto = 'Su solicitud #' + s.numero + ' — ' + L.ESTADOS[s.estado];
    var cel = celularWa(p.celular);
    z.innerHTML =
      (p.correo ? '<a class="btn btn-p" id="avisoCorreo" href="mailto:' + encodeURIComponent(p.correo).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(asunto) + '&body=' + encodeURIComponent(cuerpo) + '">Avisar por correo</a>' : '') +
      (cel ? '<a class="btn btn-v" id="avisoWa" target="_blank" rel="noopener" href="https://wa.me/' + cel + '?text=' + encodeURIComponent(cuerpo) + '">Avisar por WhatsApp</a>' : '') +
      '<button type="button" class="btn btn-t" id="btnReabrir">Listo, ver la solicitud</button>';
    z.classList.remove('oculto');
    $('btnReabrir').addEventListener('click', function () { abrir(s.id); });
    z.scrollIntoView({ block: 'nearest' });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
