(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var NS = 'http://www.w3.org/2000/svg';

  function aviso(txt) { var a = $('aviso'); a.textContent = txt; a.hidden = false; }

  if (location.protocol === 'file:') { aviso('Abre el tour con abrir-tour.bat (doble clic)'); return; }

  // Copia publicada (publicar.py): tour.bin y las panorámicas van cifrados con AES-GCM y se descifran aquí con la contraseña.
  // Cada fichero es iv (12 bytes) + cifrado; la clave sale de la contraseña con PBKDF2-SHA256 y la sal de <body data-sal>.
  var HFOV = innerWidth < innerHeight ? 65 : 95;   // móvil en vertical: con 95º de campo horizontal la imagen se deforma mucho
  var raiz = document.documentElement, entrar = raiz.requestFullscreen || raiz.webkitRequestFullscreen;
  if (!entrar) $('btn-pantalla').hidden = true;   // iPhone: Safari no deja poner una página a pantalla completa (sí al abrirla desde la pantalla de inicio)
  var CLAVE = null;
  function descifrar(buf) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, CLAVE, buf.slice(12)); }
  function recurso(url) {   // URL que puede abrir el visor: la misma en local, un blob descifrado en la copia publicada
    if (!CLAVE) return Promise.resolve(url);
    return fetch(url.replace(/\.jpg.*$/, '.bin'), { cache: 'no-cache' })   // siempre se revalida: una copia vieja en caché no se descifra con la clave nueva
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(descifrar)
      .then(function (b) { return URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); });
  }

  function arrancar(T) {
    if (!T.versiones || !T.versiones.length) { aviso('Todavía no hay panorámicas renderizadas'); return; }
    var id0 = T.puntos.some(function (p) { return p.id === 'vestibulo'; }) ? 'vestibulo' : T.puntos[0].id;
    return recurso('panos/' + T.versiones[0] + '/' + id0 + '.jpg?t=' + Date.now()).then(function (u) { iniciar(T, id0, u); });
  }

  var sal = document.body.dataset.sal;
  if (sal) login(sal);
  else fetch('tour.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(arrancar)
    .catch(function (e) { aviso('No se pudo cargar tour.json (' + e.message + ')'); });

  function login(sal) {
    var f = $('login');
    function probar(pw) {
      return crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey'])
        .then(function (k) {
          return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000,
            salt: Uint8Array.from(atob(sal), function (c) { return c.charCodeAt(0); }) }, k, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        })
        .then(function (k) { CLAVE = k; return fetch('tour.bin', { cache: 'no-store' }); })
        .then(function (r) { return r.arrayBuffer(); })
        .then(descifrar)   // falla aquí si la contraseña no es la buena
        .then(function (b) {
          sessionStorage.setItem('clave', pw); f.hidden = true;
          Promise.resolve(arrancar(JSON.parse(new TextDecoder().decode(b))))   // un fallo a partir de aquí ya no es de contraseña: se avisa en vez de dejar la pantalla vacía
            .catch(function (e) { aviso('No se pudo cargar el tour. Recarga la página. (' + (e && e.message || e) + ')'); });
        });
    }
    f.hidden = false;
    f.onsubmit = function (e) {
      e.preventDefault();
      $('login-error').hidden = true;
      probar($('login-clave').value).catch(function () { CLAVE = null; $('login-error').hidden = false; });
    };
    var guardada = sessionStorage.getItem('clave');   // recargar la pestaña no vuelve a pedirla
    if (guardada) probar(guardada).catch(function () { CLAVE = null; sessionStorage.removeItem('clave'); });
  }

  function iniciar(T, inicial, u0) {
    var pts = {};
    T.puntos.forEach(function (p) { pts[p.id] = p; });
    var scene = function (v, id) { return v + '/' + id; };
    var viewer;
    var actual = function () { var s = viewer.getScene().split('/'); return { v: s[0], id: s[1] }; };

    var scenes = {};
    T.versiones.forEach(function (v) {
      T.puntos.forEach(function (p) {
        scenes[scene(v, p.id)] = {
          type: 'equirectangular',
          panorama: 'panos/' + v + '/' + p.id + '.jpg?t=' + Date.now(),   // sin esto el navegador enseña panorámicas viejas tras un render
          hfov: HFOV, minHfov: 40, maxHfov: 110,
          hotSpots: (p.enlaces || []).filter(function (e) { return pts[e.a]; }).map(function (e) {
            return {
              yaw: e.yaw, pitch: e.pitch, type: 'custom', cssClass: 'hs',
              createTooltipFunc: function (div) {
                div.innerHTML = '<div class="anillo"></div><span class="tip"></span>';
                div.lastChild.textContent = pts[e.a].nombre;
              },
              clickHandlerFunc: function () { ir(e.a, 0, e.yaw); }
            };
          })
        };
      });
    });
    var k0 = scene(T.versiones[0], inicial), listas = {}, primera = {};
    scenes[k0].yaw = 90;
    scenes[k0].panorama = u0;
    primera[k0] = scenes[k0];
    listas[k0] = true;

    viewer = pannellum.viewer('pano', {
      default: { firstScene: k0, sceneFadeDuration: 600, autoLoad: true, showControls: false, hfov: HFOV, minHfov: 40, maxHfov: 110 },
      scenes: primera
    });
    function mostrar(k, pitch, yaw, hfov) {   // las demás escenas se añaden al visitarlas (en la copia publicada hay que descifrarlas antes)
      if (listas[k]) { viewer.loadScene(k, pitch, yaw, hfov); return; }
      recurso(scenes[k].panorama).then(function (u) {
        scenes[k].panorama = u; viewer.addScene(k, scenes[k]); listas[k] = true; viewer.loadScene(k, pitch, yaw, hfov);
      }).catch(function (e) { aviso('No se pudo cargar la panorámica (' + e.message + ')'); });
    }
    window.visor = viewer; // para depurar desde la consola
    viewer.on('scenechange', function () { pintar(); });

    function ir(id, pitch, yaw) {
      mostrar(scene(actual().v, id), pitch, yaw, viewer.getHfov());
    }

    // Panel y selector de versión
    $('titulo').hidden = false;
    var vbtns = $('version').querySelectorAll('button');
    function pintar() {
      var c = actual();
      $('nombre').textContent = pts[c.id].nombre;
      for (var i = 0; i < vbtns.length; i++) vbtns[i].classList.toggle('on', vbtns[i].dataset.v === c.v);
      marcar(c.id);
      for (var j = 0; j < lbtns.length; j++) {   // lista de puntos: resalta el actual
        var on = lbtns[j].dataset.id === c.id;
        lbtns[j].classList.toggle('on', on);
        if (on) lbtns[j].setAttribute('aria-current', 'true'); else lbtns[j].removeAttribute('aria-current');
      }
    }

    // Lista de puntos (alternativa táctil al minimapa)
    var panelL = $('panel-lista'), btnL = $('btn-lista'), lbtns = [];
    T.puntos.forEach(function (p) {
      var b = document.createElement('button');
      b.dataset.id = p.id; b.textContent = p.nombre;
      b.onclick = function () { ir(p.id, viewer.getPitch(), viewer.getYaw()); cerrarLista(true); };
      $('lista-items').appendChild(b); lbtns.push(b);
    });
    function cerrarLista(foco) {
      if (panelL.hidden) return;
      panelL.hidden = true; btnL.setAttribute('aria-expanded', 'false');
      if (foco) btnL.focus();
    }
    btnL.onclick = function () {
      if (!panelL.hidden) { cerrarLista(true); return; }
      panelL.hidden = false; btnL.setAttribute('aria-expanded', 'true');
      var on = $('lista-items').querySelector('.on'); if (on) { on.focus(); on.scrollIntoView({ block: 'nearest' }); }
    };
    $('lista-cerrar').onclick = function () { cerrarLista(true); };
    document.addEventListener('pointerdown', function (e) { if (!panelL.contains(e.target) && !btnL.contains(e.target)) cerrarLista(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarLista(true); });
    if (T.versiones.length > 1) {
      $('version').hidden = false;
      for (var i = 0; i < vbtns.length; i++) (function (b) {
        b.hidden = T.versiones.indexOf(b.dataset.v) < 0;
        b.onclick = function () {
          var c = actual();
          if (c.v !== b.dataset.v) mostrar(scene(b.dataset.v, c.id), viewer.getPitch(), viewer.getYaw(), viewer.getHfov());
        };
      })(vbtns[i]);
    }

    // Minimapa (SVG con Y invertida: y_svg = -y)
    var svg = $('svg'), minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    var el = function (n, a, par) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); (par || svg).appendChild(e); return e; };
    var ext = function (x, y) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
    (T.plano || []).forEach(function (r) { r.poligono.forEach(function (q) { ext(q[0], q[1]); }); });
    T.puntos.forEach(function (p) { ext(p.x, p.y); });
    var pad = 0.6;
    svg.setAttribute('viewBox', [minX - pad, -maxY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].join(' '));
    var salas = {};
    (T.plano || []).forEach(function (r) {
      salas[r.id] = el('polygon', { 'class': 'estancia', points: r.poligono.map(function (q) { return q[0] + ',' + (-q[1]); }).join(' ') });
    });
    var cono = el('path', { 'class': 'cono' });
    var dots = {};
    T.puntos.forEach(function (p) {
      var d = el('circle', { 'class': 'punto', cx: p.x, cy: -p.y, r: 0.22 });
      d.onclick = function () { ir(p.id, viewer.getPitch(), viewer.getYaw()); };
      el('title', {}, d).textContent = p.nombre;
      dots[p.id] = d;
    });
    function marcar(id) {
      for (var k in dots) { dots[k].classList.toggle('actual', k === id); dots[k].setAttribute('r', k === id ? 0.38 : 0.22); }
      for (var s in salas) salas[s].classList.toggle('actual', s === pts[id].estancia);
      svg.appendChild(dots[id]); // el actual queda encima
    }
    if ($('norte-g')) $('norte-g').setAttribute('transform', 'rotate(' + (T.norte_deg || 0) + ')');
    $('mapa').hidden = false;
    if (innerWidth < 600) { $('mapa').classList.add('plegado'); $('mapa-min').textContent = '+'; }   // en el móvil el plano empieza plegado para dejar ver la estancia
    $('mapa-min').onclick = function () {
      var m = $('mapa'); m.classList.toggle('plegado');
      $('mapa-min').textContent = m.classList.contains('plegado') ? '+' : '–';
    };

    var R = 2.6, rad = Math.PI / 180;
    (function bucle() {
      var c = actual(), p = pts[c.id];
      if (p) {
        var y = viewer.getYaw(), h = viewer.getHfov(), a0 = (y - h / 2) * rad, a1 = (y + h / 2) * rad;
        var pt = function (a) { return (p.x + R * Math.sin(a)).toFixed(3) + ',' + (-p.y - R * Math.cos(a)).toFixed(3); };
        cono.setAttribute('d', 'M' + p.x + ',' + (-p.y) + ' L' + pt(a0) + ' A' + R + ',' + R + ' 0 0 1 ' + pt(a1) + ' Z');
      }
      requestAnimationFrame(bucle);
    })();

    // Botones y modal
    var modal = $('modal');
    if (modal) {   // la copia publicada no lleva el botón ni la lista de supuestos
      (T.supuestos || []).forEach(function (s) { var li = document.createElement('li'); li.textContent = s; $('lista').appendChild(li); });
      $('btn-supuestos').onclick = function () { modal.hidden = false; };
      modal.onclick = function (e) { if (e.target === modal) modal.hidden = true; };
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') modal.hidden = true; });
    }
    if (entrar) $('btn-pantalla').onclick = function () {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else entrar.call(raiz);
    };
    pintar();
  }
})();
