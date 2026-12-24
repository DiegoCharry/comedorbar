/* app.js — router, login, estado global */

const App = (() => {
  let _user         = null;
  let _page         = 'mesas';
  let _config       = {};
  let _pollTimer    = null;
  let _deliveryTimer = null;
  let _saliendo     = false;
  let _cajaAbierta     = false;
  let _cajaVencido     = null;   // turno abierto de una jornada ya terminada (se sigue vendiendo)
  let _cajaCorte       = '08:00';
  let _jornada         = null;     // jornada actual segun el SERVIDOR (no la fecha del navegador)
  let _conteosPend     = [];       // cierres automaticos con el efectivo pendiente de conteo
  let _cajeroProductos = false;    // (rol caja) administración le permitió modificar alguna categoría
  let _jornadaSinCerrar = null;  // 'YYYY-MM-DD' de una jornada anterior sin cierre (aviso)
  let _cajaSinApertura = true;
  let _cajaCierre      = null;

  /* ── Tema día / noche ──────────────────────────── */
  const _iconSun  = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
  const _iconMoon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

  function _applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const btn = document.getElementById('theme-btn');
    if (btn) {
      btn.innerHTML      = theme === 'dark' ? _iconSun : _iconMoon;
      btn.title          = theme === 'dark' ? 'Modo día' : 'Modo noche';
    }
  }

  function initTheme() {
    const saved = localStorage.getItem('cb_theme') || 'dark';
    _applyTheme(saved);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const next    = current === 'dark' ? 'light' : 'dark';
    localStorage.setItem('cb_theme', next);
    _applyTheme(next);
  }

  /* ── Arrancar ──────────────────────────────────── */
  async function init() {
    initTheme();
    const stored = localStorage.getItem('cb_user');
    if (stored && API.getToken()) {
      _user = JSON.parse(stored);
      // Cambio obligatorio pendiente: la pantalla va antes de cargar nada más.
      try {
        const yo = await API.get('/api/auth/me');
        if (yo && yo.debe_cambiar_clave && !(await ForzarPassword.pedir())) return;
      } catch {}
      await loadConfig();
      await checkCaja('inicio');
      showApp();
      _avisarConteo();
    } else {
      showLogin();
    }

    document.getElementById('login-form').addEventListener('submit', async e => {
      e.preventDefault();
      const username = document.getElementById('l-user').value.trim();
      const password = document.getElementById('l-pass').value;
      const errEl    = document.getElementById('login-error');
      errEl.style.display = 'none';
      try {
        const data = await API.post('/api/auth/login', { username, password });
        API.setToken(data.token);
        if (data.must_change_password &&
            !(await ForzarPassword.pedir({ motivo: data.motivo_cambio_clave, actual: password }))) return;
        _user = data.user;
        localStorage.setItem('cb_user', JSON.stringify(_user));
        await loadConfig();
        await checkCaja('inicio');
        showApp();
        _avisarConteo();
      } catch(err) {
        errEl.textContent = err.message;
        errEl.style.display = 'block';
      }
    });
  }

  async function loadConfig() {
    try { _config = await API.get('/api/config'); } catch {}
    applyConfig();
  }

  /* pantalla: el servidor evalua el cierre automatico por corte al entrar al sistema
     ('inicio') y en las pantallas de caja/cierre/reporte. */
  async function checkCaja(pantalla) {
    try {
      const r = await API.get(`/api/caja/estado?pantalla=${encodeURIComponent(pantalla || _page || '')}`);
      _conteosPend     = r.conteos_pendientes || [];
      _cajaAbierta     = r.abierta;
      _cajaSinApertura = r.sin_apertura || false;
      _cajaCierre      = r.cierre || null;
      _cajaVencido     = r.turno_vencido || null;
      _jornadaSinCerrar = r.jornada_sin_cerrar || null;
      _cajaCorte       = r.corte || '08:00';
      _jornada         = r.jornada || null;
      _cajeroProductos = !!r.cajero_productos;
    } catch {}
    _pintarMenuCajero();
    _pintarAvisoJornada();
  }

  /* «Productos» en el menú del cajero: solo si administración le permitió modificar alguna categoría. */
  function _pintarMenuCajero() {
    if (_user?.rol !== 'caja') return;
    document.querySelector('.nav-item[data-page="productos"]').style.display = _cajeroProductos ? '' : 'none';
  }

  /* Aviso visible en todas las pantallas: turno vencido (se sigue vendiendo) o
     jornada anterior que quedo sin cerrar. */
  function _pintarAvisoJornada() {
    const el = document.getElementById('aviso-jornada');
    if (!el) return;
    const f = s => String(s || '').split('-').reverse().join('/');
    let txt = '';
    if (_conteosPend.length && _puedeContar()) {
      const c = _conteosPend[0];
      txt = `⚠ La caja de la jornada del ${f(c.fecha)} se cerró automáticamente a la hora de corte: el efectivo está pendiente de conteo (ver Caja).`;
    } else if (_cajaVencido) {
      txt = `⚠ La jornada del ${f(_cajaVencido.fecha)} terminó (corte ${_cajaCorte}) y la caja quedó sin cerrar. `
          + `Se puede seguir vendiendo: lo cobrado desde el corte es de la jornada nueva. Cerrá la caja desde Caja.`;
    } else if (_cajaAbierta && _jornadaSinCerrar) {
      txt = `⚠ La jornada del ${f(_jornadaSinCerrar)} quedó sin cerrar: sus ventas no tienen cierre.`;
    }
    el.textContent = txt;
    el.style.cssText = txt
      ? 'display:block;padding:8px 24px;background:rgba(245,158,11,.15);color:var(--amber);font-size:13px;font-weight:600;border-bottom:1px solid var(--amber)'
      : 'display:none';
  }

  function applyConfig() {
    const name       = _config.nombre_local || 'Comedor & Bar';
    const mostrar    = _config.mostrar_nombre !== '0';
    const displayName = mostrar ? name : '';
    document.title = name;  // título de la pestaña siempre muestra el nombre
    document.getElementById('sidebar-local-name').textContent  = displayName;
    document.getElementById('sidebar-local-name').style.display = mostrar ? '' : 'none';
    document.getElementById('login-local-name').textContent    = displayName;
    document.getElementById('login-local-name').style.display  = mostrar ? '' : 'none';

    // Logo sidebar
    const sw = document.getElementById('sidebar-logo-wrap');
    const lw = document.getElementById('login-logo-img');
    if (_config.logo) {
      sw.innerHTML = `<img src="${UI.fmt.esc(_config.logo)}" style="width:100%;height:auto;max-height:160px;object-fit:contain;display:block;margin-bottom:6px">`;
      lw.innerHTML = `<img src="${UI.fmt.esc(_config.logo)}" style="height:56px;width:auto;object-fit:contain;margin-bottom:8px">`;
    }
  }

  /* ── Clave de seguridad distinta (secret.key) ───── */
  const _TXT_KEY = 'Esta instalación no reconoce las contraseñas guardadas (cambió la clave de seguridad). '
                 + 'Pedí ayuda a quien administra el sistema: se puede resolver desde la consola del servidor.';
  const _ESTILO_AVISO_KEY = 'background:rgba(239,68,68,.12);color:var(--red);font-size:13px;font-weight:600;'
                          + 'border:1px solid var(--red);line-height:1.45';
  async function _keyDistinta() {
    try {
      const r = await fetch('/api/estado-key', { cache: 'no-store' });
      return r.ok && (await r.json()).key_distinta === true;
    } catch { return false; }
  }
  async function _pintarAvisoKeyLogin() {
    const el = document.getElementById('login-aviso-key');
    if (!el) return;
    const mostrar = await _keyDistinta();
    el.textContent = mostrar ? '⚠ ' + _TXT_KEY : '';
    el.style.cssText = mostrar ? _ESTILO_AVISO_KEY + ';display:block;padding:10px 12px;border-radius:8px;margin-bottom:14px' : 'display:none';
  }
  /* Adentro, solo admin/owner: el mismo aviso, con lo que tienen que hacer. */
  async function _pintarAvisoKeyApp() {
    const el = document.getElementById('aviso-key');
    if (!el) return;
    const mostrar = _user && ['admin', 'owner'].includes(_user.rol) && await _keyDistinta();
    el.textContent = mostrar
      ? '⚠ La base de datos es de otra clave de seguridad (secret.key): las contraseñas guardadas no funcionan. '
        + 'Restablecé las cuentas desde la consola del servidor (app.py --restablecer-password), que también ofrece adoptar la clave actual.'
      : '';
    el.style.cssText = mostrar ? _ESTILO_AVISO_KEY + ';display:block;padding:8px 24px;border-width:0 0 1px 0' : 'display:none';
  }

  /* ── Login / App ───────────────────────────────── */
  function showLogin() {
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('app').style.display = 'none';
    _pintarAvisoKeyLogin();
  }

  function showApp() {
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app').style.display = 'flex';

    // Usuario en sidebar
    document.getElementById('user-name').textContent   = _user.nombre;
    document.getElementById('user-role').textContent   = rolNombre(_user.rol);
    const _avatarEl = document.getElementById('user-avatar');
    _avatarEl.textContent = _user.nombre[0].toUpperCase();
    if (_user.color) _avatarEl.style.background = _user.color;

    // Permisos de menú (sidebar)
    document.querySelectorAll('.admin-only').forEach(el => {
      el.style.display = ['admin','owner'].includes(_user.rol) ? '' : 'none';
    });
    _pintarMenuCajero();
    document.querySelectorAll('.can-shutdown').forEach(el => {
      el.style.display = ['admin','owner','caja'].includes(_user.rol) ? '' : 'none';
    });
    if (_user.rol === 'mesero') {
      document.getElementById('nav-section-admin').style.display = 'none';
      document.querySelectorAll('[data-page="caja"],[data-page="gastos"],[data-page="reporte"],[data-page="delivery"],[data-page="bar"]').forEach(el => el.style.display = 'none');
      // Ocultar items del nav móvil restringidos a mesero (Barra, Delivery, Caja y "Más")
      document.querySelectorAll('.mnav-no-mesero').forEach(el => el.style.display = 'none');
      // y mostrar los suyos: la barra inferior del mozo queda Mesas + Reservas
      document.querySelectorAll('.mnav-solo-mesero').forEach(el => el.style.display = '');
    }

    // Navegación sidebar
    document.querySelectorAll('.nav-item[data-page]').forEach(el => {
      el.addEventListener('click', () => navigate(el.dataset.page));
    });

    // Navegación mobile nav
    document.querySelectorAll('#mobile-nav .mnav-item[data-page]').forEach(el => {
      el.addEventListener('click', () => navigate(el.dataset.page));
    });

    _pintarAvisoKeyApp();
    UI.startClock();
    navigate('mesas');
    startPoll();
    ActivityLog.init();
  }

  /* Nombre visible del rol (sidebar y menú «Ir a…»). */
  function rolNombre(rol) {
    return { admin:'Administrador', caja:'Cajero', mesero:'Mesero', owner:'Owner' }[rol] || rol || '';
  }

  /* Cierre de sesión pedido por el usuario (sidebar o menú «Ir a…»): si hay un
     formulario con cambios o Configuración con cambios sin guardar, pregunta antes. */
  function cerrarSesion() {
    const formSucio = UI._modals.some(m => !m.classList.contains('closing') && m.isConnected
                                        && (m._cierre || 'form') !== 'fuera' && UI.modalConCambios(m));
    const cfg = (_page === 'config' && Pages.config?._pendientes?.()) || [];
    if (!formSucio && !cfg.length) return logout();
    const esc = UI.fmt.esc;
    const det = cfg.length
      ? `Hay cambios sin guardar en <b>${cfg.map(esc).join('</b>, <b>')}</b>. Si cerrás sesión, se pierden.`
      : 'Hay un formulario con cambios sin guardar. Si cerrás sesión, se pierden.';
    UI.descartar(() => logout(), det);
  }

  /* Logout real (también al vencer la sesión: 401, o desde «Cambiar contraseña»):
     el servidor invalida ESTE token y borra la cookie; acá se borra el usuario y el
     token guardados y se recarga la página. La recarga descarta todo lo del usuario
     anterior: pantallas dibujadas, cachés (productos, mesas, config), temporizadores
     y refrescos, ventanas abiertas y los menús según su rol. location.replace no deja
     una entrada en el historial: «atrás» no vuelve a la sesión cerrada. */
  async function logout() {
    if (_saliendo) return;
    const tok = API.getToken();
    if (!tok && !_user && !localStorage.getItem('cb_user')) { showLogin(); return; }   // ya estaba afuera
    _saliendo = true;
    stopPoll();
    if (tok) {
      try {
        await Promise.race([
          fetch('/api/auth/logout', { method: 'POST', credentials: 'include',
                                      headers: { 'Authorization': 'Bearer ' + tok } }),
          new Promise(r => setTimeout(r, 3000)),          // sin red: se sale igual
        ]);
      } catch {}
    }
    API.setToken('');
    localStorage.removeItem('cb_token');
    localStorage.removeItem('cb_user');
    try { sessionStorage.clear(); } catch {}
    _user = null;
    location.replace(location.pathname);
  }

  /* ── Navegación ────────────────────────────────── */
  // Pantallas que el mozo no abre aunque llegue por cualquier camino: va a Mesas.
  const _NO_MESERO = ['bar', 'delivery'];

  async function navigate(page, sinPreguntar) {
    if (_user && _user.rol === 'mesero' && _NO_MESERO.includes(page)) page = 'mesas';
    // Configuración con cambios sin guardar: preguntar antes de dejarla (o redibujarla).
    // «Seguir editando» no toca nada: sigue en Configuración con lo escrito.
    if (!sinPreguntar && _page === 'config' && Pages.config?._pendientes?.().length) {
      return Pages.config._salir(() => navigate(page, true));
    }
    _page = page;

    // Sidebar activo
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));

    // Mobile nav activo (solo botones con data-page, no el "Más")
    document.querySelectorAll('#mobile-nav .mnav-item[data-page]').forEach(el => {
      el.classList.toggle('active', el.dataset.page === page);
    });
    // Si la página activa no es ninguno de los tabs, quitar el active del botón Más también
    const mnavMore = document.getElementById('mnav-more');
    if (mnavMore) mnavMore.classList.remove('active');

    const titles = { mesas:'Mesas', reservas:'Reservas', bar:'Barra', delivery:'Delivery', caja:'Caja del Día', gastos:'Gastos', reporte:'Reporte', productos:'Productos & Menú', registro:'Registro de actividad', config:'Configuración' };
    document.getElementById('page-title').textContent = titles[page] || page;
    document.getElementById('page-title').removeAttribute('title');   // el de una individual
    document.getElementById('header-actions').classList.remove('hdr-compacto', 'hdr-reporte');
    document.getElementById('header-actions').innerHTML = '';

    // Restaurar overflow/padding de #content al navegar
    const contentEl = document.getElementById('content');
    contentEl.style.overflow = '';
    contentEl.style.padding  = '';

    // Refrescar estado de caja antes de renderizar (evita que páginas
    // muestren contenido si la caja fue cerrada desde otra sesión o tras un reload)
    await checkCaja();

    const pages = { mesas: Pages.mesas, reservas: Pages.reservas, bar: Pages.bar, delivery: Pages.delivery, caja: Pages.caja, gastos: Pages.gastos, reporte: Pages.reporte, productos: Pages.productos, registro: Pages.registro, config: Pages.config };
    const render = pages[page];
    if (render) render();
    else document.getElementById('content').innerHTML = `<div class="empty-state"><div class="empty-icon">🚧</div><p>En construcción</p></div>`;
  }

  /* ── Polling ────────────────────────────────────── */
  const _alertedDelivery = new Set();

  /* Delivery es de caja/admin/owner: el mesero no lo pide (el servidor le da 403). */
  function veDelivery() { return !!_user && _user.rol !== 'mesero'; }

  async function _checkDeliveryAlerts() {
    if (!veDelivery()) return;
    try {
      const pedidos = await API.get('/api/delivery');
      const pendientes = pedidos.filter(p => p.estado === 'pendiente');
      const now = new Date();

      let badge = 0;
      for (const p of pendientes) {
        badge++;
        const diff = Math.round((UI.etaDelivery(p) - now) / 60000);

        const k30 = `${p.id}-30`;
        const k0  = `${p.id}-0`;

        if (diff <= 30 && diff > 3 && !_alertedDelivery.has(k30)) {
          _alertedDelivery.add(k30);
          UI.toast(`🛵 Delivery #${p.id} (${p.nombre}) en ${diff} min`, 'warn', 8000);
        }
        if (diff <= 3 && diff >= -20 && !_alertedDelivery.has(k0)) {
          _alertedDelivery.add(k0);
          UI.toast(`🛵 ¡Delivery #${p.id} (${p.nombre}) ahora!`, 'warn', 10000);
        }
      }

      // Badge sidebar
      const badgeEl = document.getElementById('badge-delivery');
      if (badgeEl) {
        if (badge > 0) { badgeEl.textContent = badge; badgeEl.classList.remove('hidden'); }
        else badgeEl.classList.add('hidden');
      }
      // Badge mobile nav
      const pipDv = document.getElementById('mnav-pip-delivery');
      if (pipDv) {
        if (badge > 0) { pipDv.textContent = badge; pipDv.classList.remove('hidden'); }
        else pipDv.classList.add('hidden');
      }
    } catch {}
  }

  function _updateMesasBadge(abiertas) {
    // Sidebar badge
    const badge = document.getElementById('badge-mesas');
    if (badge) {
      if (abiertas > 0) { badge.textContent = abiertas; badge.classList.remove('hidden'); }
      else badge.classList.add('hidden');
    }
    // Mobile nav pip
    const pip = document.getElementById('mnav-pip-mesas');
    if (pip) {
      if (abiertas > 0) { pip.textContent = abiertas; pip.classList.remove('hidden'); }
      else pip.classList.add('hidden');
    }
  }

  function startPoll() {
    _pollTimer = setInterval(async () => {
      await checkCaja();

      if (_page === 'mesas') {
        try {
          const hoy = new Date().toLocaleDateString('sv');
          const [mesas, reservas, delivery] = await Promise.all([
            API.get('/api/mesas?con_individuales=1'),
            API.get(`/api/reservas?fecha=${hoy}`).catch(() => []),
            veDelivery() ? API.get('/api/delivery').catch(() => []) : []
          ]);

          // Preservar zona activa antes de re-render
          const activeZona = document.querySelector('.zona-tab.active')?.dataset?.zona || 'todas';

          Pages.mesas._mesas    = mesas;
          Pages.mesas._reservas = reservas;
          Pages.mesas._render(mesas, reservas, delivery);

          // Re-aplicar filtro de zona
          if (activeZona !== 'todas') {
            const tab = document.querySelector(`.zona-tab[data-zona="${CSS.escape(activeZona)}"]`);
            if (tab) window.filterZona(tab, activeZona);
          }

          _updateMesasBadge(mesas.filter(m => m.orden_id).length);
        } catch {}
      } else {
        // Cuando no estamos en mesas, igual actualizamos el badge
        try {
          const mesas = await API.get('/api/mesas?con_individuales=1');   // cuenta las individuales abiertas
          _updateMesasBadge(mesas.filter(m => m.orden_id).length);
        } catch {}
      }
    }, 15000);

    // Alertas de delivery cada 60 segundos
    _checkDeliveryAlerts();
    _deliveryTimer = setInterval(_checkDeliveryAlerts, 60000);
  }

  function stopPoll() { clearInterval(_pollTimer); clearInterval(_deliveryTimer); }

  /* ── Getters ────────────────────────────────────── */
  function user()              { return _user; }
  function config()            { return _config; }
  function reloadConfig()      { return loadConfig(); }
  function cajaAbierta()        { return _cajaAbierta; }
  function cajeroProductos()    { return _cajeroProductos; }
  function cajaSinApertura()    { return _cajaSinApertura; }
  function cajaCierre()         { return _cajaCierre; }
  function setCajaAbierta(v)    { _cajaAbierta = v; if (v) _cajaCierre = null; }
  function cajaTurnoVencido()   { return _cajaVencido; }
  function conteosPendientes()  { return _conteosPend; }
  /* El conteo pendiente (banner y aviso) es solo para quien puede contar la caja. */
  function _puedeContar() { return !!_user && ['admin', 'caja', 'owner'].includes(_user.rol); }
  function page()               { return _page; }
  /* Al entrar al sistema o abrir la caja: ofrecer cargar el conteo de un cierre automatico */
  function _avisarConteo(lista) {
    const l = lista || _conteosPend;
    if (!l || !l.length || !_puedeContar()) return;
    if (typeof Pages !== 'undefined' && Pages.caja && Pages.caja._conteoPendiente) Pages.caja._conteoPendiente(l[0]);
  }
  function jornadaSinCerrar()   { return _jornadaSinCerrar; }

  let _fondoPend = null;
  function abrirCaja() {
    const sym = (_config && _config.moneda) || '$';
    UI.modal({
      title: 'Abrir turno', size: 'modal-sm',
      body: `<div class="form-group"><label>Fondo inicial (opcional)</label>
               <input class="form-control" id="ap-fondo" type="number" step="0.01" min="0" placeholder="0.00">
               <div style="font-size:12px;color:var(--text3);margin-top:6px">Efectivo con el que arranca la caja (${UI.fmt.esc(sym)}).
                 Se suma al efectivo esperado del cierre. Vacío = 0.</div>
             </div>`,
      footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
               <button class="btn btn-primary" onclick="App._confirmarApertura()">Abrir turno</button>`
    });
    setTimeout(() => document.getElementById('ap-fondo')?.focus(), 100);
  }

  async function _confirmarApertura(dejarSinCerrar) {
    let fondo;
    if (dejarSinCerrar) {
      fondo = _fondoPend || 0;
    } else {
      const v = (document.getElementById('ap-fondo')?.value || '').trim();
      fondo = v === '' ? 0 : parseFloat(v);
      if (isNaN(fondo) || fondo < 0) { UI.toast('Fondo inicial inválido', 'error'); return; }
    }
    UI.closeAllModals();
    try {
      const res = await API.post('/api/caja/abrir', dejarSinCerrar ? { fondo_inicial: fondo, dejar_sin_cerrar: true } : { fondo_inicial: fondo });
      _fondoPend = null;
      await checkCaja();
      await navigate(_page);
      _avisarConteo(res && res.conteos_pendientes);   // no bloquea: la caja ya quedo abierta
      Pages.caja._imprimir('apertura');
    } catch(e) {
      // La jornada anterior quedo sin cerrar: confirmar que se abre igual, o ir a cerrarla.
      if (e.status === 409 && e.data && e.data.requiere === 'jornada_sin_cerrar') {
        _fondoPend = fondo;
        const j = String(e.data.jornada || '').split('-').reverse().join('/');
        UI.modal({
          title: 'Jornada anterior sin cerrar', size: 'modal-sm', cierre: 'fuera',
          body: `<p style="color:var(--amber);font-weight:600;margin-bottom:8px">⚠ La jornada del ${j} quedó sin cerrar.</p>
                 <p style="color:var(--text2);line-height:1.5">Lo recomendable es cerrarla primero (Caja). Si abrís el turno de hoy,
                 esa jornada queda <b>sin cierre</b> y sus ventas no entran en el turno de hoy.</p>`,
          footer: `<button class="btn btn-primary" onclick="UI.closeModal(this);App.navigate('caja')">Ir a cerrarla</button>
                   <button class="btn btn-ghost" onclick="App._confirmarApertura(true)">Abrir igual (queda sin cierre)</button>`
        });
        return;
      }
      // 409 si la caja de hoy ya fue cerrada (hay que reabrir el cierre) o ya
      // estaba abierta: mostrar el mensaje del servidor y resincronizar la UI.
      UI.toast(e.message, 'error');
      await checkCaja();
      navigate(_page);
    }
  }

  function shutdown() {
    UI.confirm('¿Apagar el sistema? Se cerrará el servidor.', async () => {
      try {
        await API.post('/api/shutdown');
      } catch {}
      document.body.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:16px;background:var(--bg)">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--red)" stroke-width="1.5"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
          <p style="color:var(--text2);font-size:16px">Sistema apagado. Podés cerrar esta ventana.</p>
        </div>`;
    });
  }

  function setActivePage(page) { _page = page; }

  // Jornada actual (YYYY-MM-DD) segun el servidor; si todavia no respondio, la fecha local.
  function jornada() { return _jornada || new Date().toLocaleDateString('sv'); }

  return { init, logout, cerrarSesion, rolNombre, navigate, setActivePage, toggleTheme, user, config, reloadConfig, jornada, cajaAbierta, cajaSinApertura, cajaCierre, setCajaAbierta, cajaTurnoVencido, jornadaSinCerrar, conteosPendientes, cajeroProductos, page, checkCaja, abrirCaja, _confirmarApertura, shutdown, veDelivery };
})();

document.addEventListener('DOMContentLoaded', () => App.init());

/* Página restaurada desde la caché de atrás/adelante del navegador (bfcache) sin
   sesión guardada: recargar, para mostrar el login y no la pantalla anterior. */
window.addEventListener('pageshow', e => {
  if (e.persisted && !localStorage.getItem('cb_token')) location.reload();
});

/* ── Mobile Nav: menú "Más" ─────────────────────────────── */
const MobileNav = {
  more() {
    const rol = App.user()?.rol;
    const items = [
      { page:'mesas',     label:'Mesas',      icon:'🪑' },
      { page:'reservas',  label:'Reservas',   icon:'📅' },
      ...(rol !== 'mesero' ? [
        { page:'bar',       label:'Barra',      icon:'🍺' },
        { page:'delivery',  label:'Delivery',   icon:'🛵' },
        { page:'caja',      label:'Caja',       icon:'💳' },
        { page:'gastos',    label:'Gastos',     icon:'💸' },
        { page:'reporte',   label:'Reporte',    icon:'📊' },
      ] : []),
      ...(rol === 'caja' && App.cajeroProductos() ? [{ page:'productos', label:'Productos', icon:'🛒' }] : []),
      ...(['admin','owner'].includes(rol) ? [
        { page:'productos', label:'Productos',  icon:'🛒' },
        { page:'registro',  label:'Registro',   icon:'📜' },
        { page:'config',    label:'Config',     icon:'⚙️' },
      ] : []),
    ];
    const u = App.user() || {};
    const esc = UI.fmt.esc;
    UI.modal({
      title: 'Ir a…', size: 'modal-sm', cierre: 'fuera',
      body: `<div class="mnav-usuario">
        <div class="avatar" style="background:${esc(u.color || '#e67e22')}">${esc((u.nombre || '?')[0].toUpperCase())}</div>
        <div style="flex:1;min-width:0">
          <div class="uname" id="mnav-user-name">${esc(u.nombre || '')}</div>
          <div class="urole" id="mnav-user-role">${esc(App.rolNombre(u.rol))}</div>
        </div>
        <button class="btn btn-ghost btn-sm mnav-salir" id="mnav-logout" onclick="UI.closeModal(this);App.cerrarSesion()">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16,17 21,12 16,7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          Cerrar sesión
        </button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding-bottom:4px">
        ${items.map(i => `
          <button onclick="UI.closeAllModals();App.navigate('${i.page}')"
            style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px 8px;
                   background:var(--bg3);border:1.5px solid var(--border);border-radius:var(--radius-lg);
                   cursor:pointer;font-family:var(--font);transition:border-color .15s"
            onmouseenter="this.style.borderColor='var(--amber)'"
            onmouseleave="this.style.borderColor='var(--border)'">
            <span style="font-size:26px;line-height:1">${i.icon}</span>
            <span style="font-size:12px;font-weight:600;color:var(--text2)">${i.label}</span>
          </button>`).join('')}
      </div>`
    });
  }
};

/* Helper compartido: pantalla de caja cerrada */
Pages._cajaCerrada = function(content, hdrAct) {
  if (hdrAct) hdrAct.innerHTML = '';
  const rol         = App.user()?.rol;
  const puedeAbrir  = ['admin','caja','owner'].includes(rol);
  const sinApertura = App.cajaSinApertura();

  if (sinApertura) {
    content.innerHTML = puedeAbrir
      ? `<div class="empty-state" style="padding-top:80px">
           <div style="font-size:56px;margin-bottom:12px">🔒</div>
           <h3 style="margin-bottom:8px">Turno sin abrir</h3>
           <p style="color:var(--text3);margin-bottom:24px">Abrí el turno para comenzar a operar.</p>
           <button class="btn btn-primary" onclick="App.abrirCaja()">Abrir Turno</button>
         </div>`
      : `<div class="empty-state" style="padding-top:80px">
           <div style="font-size:56px;margin-bottom:12px">🔒</div>
           <h3 style="margin-bottom:8px">Turno sin abrir</h3>
           <p style="color:var(--text3)">El cajero aún no abrió el turno del día.</p>
         </div>`;
  } else {
    content.innerHTML = `
      <div class="empty-state" style="padding-top:80px">
        <div style="font-size:56px;margin-bottom:12px">🔒</div>
        <h3 style="margin-bottom:8px">Caja cerrada</h3>
        <p style="color:var(--text3);margin-bottom:24px">La caja de hoy ya fue cerrada. Reabrí el cierre desde Caja para seguir operando.</p>
        ${puedeAbrir ? `<button class="btn btn-primary" onclick="App.navigate('caja')">Ir a Caja</button>` : ''}
      </div>`;
  }
};
