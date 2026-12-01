/* Voz en el chat del asesor IA: dictado con el micrófono y "modo voz" (conversación hablada, como en los asistentes de IA).
   Usa el reconocimiento y la síntesis de voz del navegador (Chrome, Edge y Safari). Si el navegador no los tiene, no aparece. */
(function () {
  'use strict';
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var form = document.getElementById('pcForm'), input = document.getElementById('pcInput');
  if (!SR || !form || !input) return;
  var habla = 'speechSynthesis' in window;

  var ICO_MIC = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  var ICO_VOZ = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';

  function boton(id, cls, ico, etiqueta) {
    var b = document.createElement('button'); b.type = 'button'; b.id = id; b.className = cls; b.innerHTML = ico;
    b.setAttribute('aria-label', etiqueta); b.title = etiqueta; return b;
  }
  var enviar = document.getElementById('pcEnviar');
  var bMic = boton('pcMic', 'pc-mic', ICO_MIC, 'Dictar con el micrófono');
  form.insertBefore(bMic, enviar);
  if (habla) { var bVoz = boton('pcVoz', 'pc-voz', ICO_VOZ, 'Conversar por voz'); form.insertBefore(bVoz, enviar); }

  function nuevoReconocedor() { var r = new SR(); r.lang = 'es-CO'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false; return r; }

  // ---------- Dictado: escribe en la caja lo que la persona dice ----------
  var dictando = null;
  bMic.addEventListener('click', function () {
    if (dictando) { dictando.stop(); return; }
    var r = nuevoReconocedor(), base = input.value ? input.value.replace(/\s*$/, ' ') : '';
    r.onresult = function (e) { var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; input.value = base + t; };
    r.onend = function () { dictando = null; bMic.classList.remove('activo'); input.focus(); };
    r.onerror = function () { dictando = null; bMic.classList.remove('activo'); };
    dictando = r; bMic.classList.add('activo'); try { r.start(); } catch (e) { dictando = null; bMic.classList.remove('activo'); }
  });

  if (!habla) return;

  // ---------- Modo voz: escucha, envía, lee la respuesta en voz alta y vuelve a escuchar ----------
  var capa = document.createElement('div'); capa.className = 'voz-capa'; capa.hidden = true;
  capa.setAttribute('role', 'dialog'); capa.setAttribute('aria-label', 'Conversación por voz con el asesor IA');
  capa.innerHTML = '<div class="voz-orbe" aria-hidden="true"><span></span></div><p class="voz-estado" aria-live="polite">Escuchando…</p><p class="voz-texto"></p>' +
    '<div class="voz-acciones"><button type="button" class="voz-pausa">Pausar</button><button type="button" class="voz-salir">Terminar</button></div>' +
    '<p class="voz-nota">Hable con naturalidad. Las respuestas también quedan escritas en el chat.</p>';
  document.body.appendChild(capa);
  var estadoEl = capa.querySelector('.voz-estado'), textoEl = capa.querySelector('.voz-texto'), bPausa = capa.querySelector('.voz-pausa');
  var activo = false, pausado = false, esperando = false, rec = null, vozEs = null;

  function elegirVoz() {
    var vs = speechSynthesis.getVoices().filter(function (v) { return /^es/i.test(v.lang); });
    var pref = ['es-CO', 'es-US', 'es-MX', 'es-419', 'es-ES'];
    vs.sort(function (a, b) { var ia = pref.indexOf(a.lang), ib = pref.indexOf(b.lang); return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib) || (/google|natural|neural|online/i.test(b.name) - /google|natural|neural|online/i.test(a.name)); });
    vozEs = vs[0] || null;
  }
  elegirVoz(); if (speechSynthesis.onvoiceschanged !== undefined) speechSynthesis.onvoiceschanged = elegirVoz;

  function estado(t, clase) { estadoEl.textContent = t; capa.dataset.estado = clase; }
  function escuchar() {
    if (!activo || pausado) return;
    rec = nuevoReconocedor(); var final = '';
    rec.onresult = function (e) { var t = ''; for (var i = 0; i < e.results.length; i++) { t += e.results[i][0].transcript; if (e.results[i].isFinal) final = t; } textoEl.textContent = t; };
    rec.onend = function () {
      rec = null; if (!activo || pausado) return;
      var dicho = (final || textoEl.textContent || '').trim();
      if (!dicho) { setTimeout(escuchar, 250); return; }
      estado('Pensando…', 'pensando'); esperando = true;
      input.value = dicho;
      if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true }));
    };
    rec.onerror = function (e) { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { estado('Permita el uso del micrófono para conversar por voz.', 'error'); activo = false; } };
    estado('Escuchando…', 'escuchando'); textoEl.textContent = '';
    try { rec.start(); } catch (e) {}
  }
  function decir(t) {
    var limpio = String(t).replace(/https?:\/\/\S+/g, 'el enlace que le dejé en el chat').replace(/[*#_>]/g, '').replace(/\$\s?([\d.]+)/g, '$1 pesos').trim();
    if (!limpio) { escuchar(); return; }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(limpio); u.lang = vozEs ? vozEs.lang : 'es-CO'; if (vozEs) u.voice = vozEs; u.rate = 1.04;
    u.onend = function () { if (activo) setTimeout(escuchar, 200); };
    estado('Respondiendo…', 'hablando'); textoEl.textContent = '';
    speechSynthesis.speak(u);
  }
  document.addEventListener('lpj:bot', function (e) { if (!activo || !esperando) return; if (/^Enviando su solicitud/.test(e.detail)) return; esperando = false; decir(e.detail); });

  function abrir() {
    if (dictando) dictando.stop();
    activo = true; pausado = false; capa.hidden = false; document.body.classList.add('voz-abierta'); bPausa.textContent = 'Pausar';
    // Pequeño saludo para que la persona sepa que ya puede hablar
    var u = new SpeechSynthesisUtterance('Hola, cuénteme qué quiere proteger.'); u.lang = vozEs ? vozEs.lang : 'es-CO'; if (vozEs) u.voice = vozEs;
    u.onend = function () { escuchar(); }; estado('Respondiendo…', 'hablando'); speechSynthesis.speak(u);
  }
  function cerrar() {
    activo = false; esperando = false; capa.hidden = true; document.body.classList.remove('voz-abierta');
    try { speechSynthesis.cancel(); } catch (e) {} if (rec) try { rec.abort(); } catch (e) {}
    if (bVoz) bVoz.focus();
  }
  bVoz.addEventListener('click', abrir);
  capa.querySelector('.voz-salir').addEventListener('click', cerrar);
  bPausa.addEventListener('click', function () {
    pausado = !pausado; bPausa.textContent = pausado ? 'Seguir' : 'Pausar';
    if (pausado) { try { speechSynthesis.cancel(); } catch (e) {} if (rec) try { rec.abort(); } catch (e) {} estado('En pausa', 'pausa'); } else escuchar();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && activo) cerrar(); });
})();
