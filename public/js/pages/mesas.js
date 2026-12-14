/* pages/mesas.js */
const Pages = window.Pages || {};

Pages.mesas = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const isAdmin = ['admin','owner'].includes(App.user()?.rol);

  // QR de acceso: caja, admin y owner; tambien con la caja cerrada (para configurar
  // un celular antes de abrir el turno)
  const btnQr = ['caja','admin','owner'].includes(App.user()?.rol)
    ? `<button class="btn btn-ghost btn-sm" id="btn-qr-acceso" onclick="Pages.mesas.qrAcceso()"
        title="QR para entrar desde un celular o tablet" aria-label="QR de acceso para celulares">${UI.icons.qr}</button>` : '';

  if (!App.cajaAbierta()) {
    Pages._cajaCerrada(content, hdrAct);
    if (hdrAct) hdrAct.innerHTML = btnQr;
    return;
  }

  hdrAct.innerHTML = `
    ${btnQr}
    <button class="btn btn-ghost btn-sm" onclick="Pages.mesas()">${UI.icons.reload} Actualizar</button>
    ${isAdmin ? `
      <button class="btn btn-ghost btn-sm" id="btn-admin-mesas" onclick="Pages.mesas._toggleAdmin()">
        ${UI.icons.edit} Administrar
      </button>
      <button class="btn btn-primary btn-sm" onclick="Pages.mesas.nuevaMesa()">${UI.icons.plus} Mesa</button>
    ` : ''}
  `;

  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  const hoy = new Date().toLocaleDateString('sv');
  try {
    const [mesas, reservas, delivery] = await Promise.all([
      API.get('/api/mesas'),
      API.get(`/api/reservas?fecha=${hoy}`),
      App.veDelivery() ? API.get('/api/delivery').catch(() => []) : []
    ]);
    Pages.mesas._mesas    = mesas;
    Pages.mesas._reservas = reservas;
    Pages.mesas._render(mesas, reservas, delivery);
  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

/* ── QR de acceso desde celulares/tablets del local ───────── */
Pages.mesas._qrUrls = [];
Pages.mesas.qrAcceso = async function() {
  UI.modal({ title: 'Entrar desde un celular o tablet', size: 'modal-sm', cierre: 'fuera',
             body: `<div id="qr-acceso-cuerpo" style="text-align:center;padding:20px">${UI.spin()}
               <div id="qr-acceso-buscando" style="margin-top:10px;font-size:13px;color:var(--text2)">Buscando red…</div></div>` });
  const cuerpo = document.getElementById('qr-acceso-cuerpo');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let r;
  try {
    r = await API.get('/api/acceso-movil');
  } catch (e) {
    if (cuerpo) cuerpo.innerHTML = `<div class="qr-acceso-error" style="padding:8px 4px;text-align:left">
      <p class="text-red" style="font-weight:600;margin-bottom:8px">No se pudo armar el QR</p>
      <p style="font-size:13px;color:var(--text2);line-height:1.5">${esc(e.message)}</p></div>`;
    return;
  }
  Pages.mesas._qrUrls = r.urls || [];
  const varias = Pages.mesas._qrUrls.length > 1;
  cuerpo.style.padding = '0';
  cuerpo.innerHTML = `
    ${varias ? `<div class="form-group" style="text-align:left;margin-bottom:12px"><label>Red</label>
      <select class="form-control" id="qr-acceso-sel" onchange="Pages.mesas._qrMostrar(+this.value)">
        ${Pages.mesas._qrUrls.map((u, i) => `<option value="${i}">${esc(u.url)} — ${esc(u.interfaz)}${u.principal ? ' (principal)' : ''}</option>`).join('')}
      </select></div>` : ''}
    <div id="qr-acceso-img" style="display:inline-block;background:#fff;border-radius:10px;line-height:0"></div>
    <div style="display:flex;gap:6px;align-items:center;justify-content:center;margin:12px 0 14px">
      <code id="qr-acceso-url" style="font-family:var(--mono);font-size:15px;font-weight:700;color:var(--text);user-select:all;word-break:break-all"></code>
      <button class="btn btn-ghost btn-sm" id="qr-acceso-copiar" onclick="Pages.mesas._qrCopiar()">Copiar</button>
    </div>
    <p style="font-size:13px;color:var(--text2);line-height:1.5;text-align:left;margin-bottom:8px">
      Escaneá con la cámara del celular o tablet del local. Después, en el navegador: menú ⋮ → Agregar a pantalla de inicio.</p>
    <p style="font-size:11px;color:var(--text3);line-height:1.4;text-align:left">
      Si no abre, ejecutá una vez 'Habilitar acceso desde celulares.bat' en la PC.</p>`;
  Pages.mesas._qrMostrar(0);
};
Pages.mesas._qrMostrar = function(i) {
  const u = Pages.mesas._qrUrls[i];
  if (!u) return;
  document.getElementById('qr-acceso-img').innerHTML = UI.qrSvg(u.url, 240);
  document.getElementById('qr-acceso-url').textContent = u.url;
  Pages.mesas._qrActual = u.url;
};
Pages.mesas._qrCopiar = async function() {
  const ok = await UI.copiar(Pages.mesas._qrActual || '');
  UI.toast(ok ? 'Dirección copiada' : 'No se pudo copiar: seleccioná la dirección y copiala a mano', ok ? 'ok' : 'error');
};

Pages.mesas._mesas     = [];
Pages.mesas._reservas  = [];
Pages.mesas._adminMode = false;

Pages.mesas._toggleAdmin = function() {
  Pages.mesas._adminMode = !Pages.mesas._adminMode;
  const btn = document.getElementById('btn-admin-mesas');
  if (btn) btn.classList.toggle('active', Pages.mesas._adminMode);
  Pages.mesas._render(Pages.mesas._mesas, Pages.mesas._reservas);
};

Pages.mesas._capClass = function(cap) {
  if (cap <= 4)  return '';
  if (cap <= 8)  return 'cap-md';
  if (cap <= 12) return 'cap-lg';
  return 'cap-xl';
};

Pages.mesas._renderCard = function(m, sym, adminMode, reserva) {
  // Una mesa tiene reserva solo si está libre (no abierta)
  const tieneReserva = reserva && !m.orden_id;
  const estado  = m.orden_id ? 'abierta' : (tieneReserva ? 'reservada' : 'libre');
  const tiempo  = m.abierta_at ? UI.elapsed(m.abierta_at) : '';
  const ref     = m.orden_referencia || '';
  const capCls  = Pages.mesas._capClass(m.capacidad);
  // Pre-ticket emitido (lo marca el servidor al imprimirlo; se borra si cambian los
  // productos, al cobrar o al liberar): tono propio + ícono + hora, no solo color.
  const ptHora  = m.orden_id && m.orden_preticket_at ? String(m.orden_preticket_at).slice(11, 16) : '';
  const ptCls   = ptHora ? ' preticket' : '';

  if (adminMode) {
    return `
      <div class="mesa-card ${estado} ${capCls}" data-zona="${UI.fmt.esc(m.zona)}" data-mesa="${m.id}">
        <div class="mesa-admin-actions">
          <button class="btn btn-icon btn-ghost" onclick="event.stopPropagation();Pages.mesas.editarMesa(${m.id})">${UI.icons.edit}</button>
          <button class="btn btn-icon btn-ghost" style="color:var(--red)" onclick="event.stopPropagation();Pages.mesas.eliminarMesa(${m.id})">${UI.icons.trash}</button>
        </div>
        <div class="mesa-num">${m.numero}</div>
        <div class="mesa-zona">${UI.fmt.esc(m.zona)} · ${m.capacidad} pax</div>
        <div class="mesa-estado">${UI.fmt.esc(m.nombre || `Mesa ${m.numero}`)}</div>
      </div>`;
  }

  const reservaInfo = tieneReserva ? `
    <div class="mesa-ref" style="color:var(--blue)">${UI.fmt.esc(reserva.nombre)}</div>
    <div class="mesa-mozo" style="color:var(--blue)">${reserva.hora.slice(0,5)} · ${reserva.pax} pax</div>` : '';

  return `
    <div class="mesa-card ${estado}${ptCls} ${capCls}" data-zona="${UI.fmt.esc(m.zona)}" data-mesa="${m.id}"
         onclick="Pages.mesas.abrirMesa(${m.id},${m.orden_id||'null'})">
      ${m.items_pendientes > 0 ? `<span class="mesa-items">${m.items_pendientes} nuevo${m.items_pendientes>1?'s':''}</span>` : ''}
      <div class="mesa-num">${m.numero}</div>
      <div class="mesa-zona">${UI.fmt.esc(m.zona)} · ${m.capacidad} pax</div>
      ${m.orden_id
        ? (ref
            ? `<div class="mesa-ref">${UI.fmt.esc(ref)}</div>`
            : `<div class="mesa-estado">Ocupada</div>`)
        : (tieneReserva
            ? reservaInfo
            : `<div class="mesa-estado">Libre</div>`)}
      ${m.orden_id ? `
        <div class="mesa-total">${UI.money(m.orden_total, sym)}</div>
        ${ptHora ? `<div class="mesa-pt" title="Pre-ticket emitido a las ${ptHora}">${UI.icons.ticket}<span>Pre-ticket</span> <b>${ptHora}</b></div>` : ''}
        <div class="mesa-mozo">${UI.fmt.esc(m.mesero_nombre || '')} · ${tiempo}</div>
      ` : ''}
    </div>`;
};

Pages.mesas._render = function(mesas, reservas, delivery) {
  const content   = document.getElementById('content');
  if (!App.cajaAbierta()) {
    Pages._cajaCerrada(content, document.getElementById('header-actions'));
    return;
  }
  const sym       = App.config().moneda || '$';
  const adminMode = Pages.mesas._adminMode;
  const zonas     = [...new Set(mesas.map(m => m.zona))];

  // Mapa mesa_id → reserva
  const reservaMap = {};
  for (const r of (reservas || [])) {
    if (r.mesa_id) reservaMap[r.mesa_id] = r;
  }

  // Reservas sin mesa
  const sinMesa = (reservas || []).filter(r => !r.mesa_id);

  // Botón de deliveries pendientes (para insertar en la zona-tabs)
  const dvPendientes = (delivery || []).filter(p => p.estado === 'pendiente');
  let dvTabBtn = '';
  if (dvPendientes.length > 0) {
    const now = new Date();
    const hayUrgente = dvPendientes.some(p => {
      return Math.round((UI.etaDelivery(p) - now) / 60000) <= 15;
    });
    const btnColor = hayUrgente ? 'var(--amber)' : 'var(--green)';
    const btnBg    = hayUrgente ? 'rgba(245,158,11,.15)' : 'rgba(34,197,94,.12)';
    dvTabBtn = `
      <div class="zona-tab" style="color:${btnColor};background:${btnBg};border-color:${btnColor};cursor:pointer;margin-left:auto"
           onclick="App.navigate('delivery')">
        🛵 ${dvPendientes.length} delivery${dvPendientes.length !== 1 ? 's' : ''}
      </div>`;
  }

  let html = `
    <div class="zona-tabs">
      <div class="zona-tab active" data-zona="todas" onclick="filterZona(this,'todas')">
        Todas <small>(${mesas.length})</small>
      </div>
      ${zonas.map(z => {
        const cnt = mesas.filter(m => m.zona === z).length;
        return `<div class="zona-tab" data-zona="${UI.fmt.esc(z)}" onclick="filterZona(this,${UI.fmt.jsArg(z)})">${UI.fmt.esc(z)} <small>(${cnt})</small></div>`;
      }).join('')}
      ${dvTabBtn}
    </div>`;

  // Sección reservas sin mesa asignada
  if (sinMesa.length > 0) {
    html += `
      <div class="zona-sep zona-sep-first" data-zona-sep="__reservas__" style="border-color:rgba(59,130,246,.3)">
        <span style="color:var(--blue)">Reservas sin mesa</span>
        <span class="zona-sep-badge" style="background:rgba(59,130,246,.2);color:var(--blue)">${sinMesa.length}</span>
      </div>
      <div class="mesas-grid" id="reservas-sin-mesa-grid">
        ${sinMesa.map(r => `
          <div class="reserva-pending" onclick="Pages.mesas.asignarMesa(${r.id})">
            <span class="reserva-pending-badge">SIN MESA</span>
            <div class="reserva-pending-hora">${r.hora.slice(0,5)}</div>
            <div class="reserva-pending-nombre">${UI.fmt.esc(r.nombre)}</div>
            <div class="reserva-pending-info">${r.pax} pax${r.notas ? ' · ' + UI.fmt.esc(r.notas) : ''}</div>
          </div>`).join('')}
      </div>`;
  }

  html += `<div class="mesas-grid" id="mesas-grid">`;

  zonas.forEach((zona, idx) => {
    const mesasZona = mesas.filter(m => m.zona === zona);
    const ocupadas  = mesasZona.filter(m => m.orden_id).length;
    const reservadas = mesasZona.filter(m => reservaMap[m.id] && !m.orden_id).length;
    const badgeOcup = ocupadas
      ? `<span class="zona-sep-badge">${ocupadas} ocupada${ocupadas > 1 ? 's' : ''}</span>`
      : '';
    const badgeRes = reservadas
      ? `<span class="zona-sep-badge" style="background:rgba(59,130,246,.2);color:var(--blue)">${reservadas} reservada${reservadas > 1 ? 's' : ''}</span>`
      : '';

    html += `
      <div class="zona-sep${idx === 0 && sinMesa.length === 0 ? ' zona-sep-first' : ''}" data-zona-sep="${UI.fmt.esc(zona)}">
        <span>${UI.fmt.esc(zona)}</span>${badgeOcup}${badgeRes}
      </div>`;

    mesasZona.forEach(m => {
      html += Pages.mesas._renderCard(m, sym, adminMode, reservaMap[m.id] || null);
    });
  });

  html += '</div>';
  content.innerHTML = html;

  const abiertas = mesas.filter(m => m.orden_id).length;
  const badge = document.getElementById('badge-mesas');
  if (abiertas > 0) { badge.textContent = abiertas; badge.classList.remove('hidden'); }
  else badge.classList.add('hidden');
};

window.filterZona = function(el, zona) {
  document.querySelectorAll('.zona-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  document.querySelectorAll('.mesa-card').forEach(c => {
    c.style.display = (zona === 'todas' || c.dataset.zona === zona) ? '' : 'none';
  });
  document.querySelectorAll('[data-zona-sep]').forEach(sep => {
    sep.style.display = (zona === 'todas' || sep.dataset.zonaSep === zona) ? '' : 'none';
  });
  const reservasGrid = document.getElementById('reservas-sin-mesa-grid');
  if (reservasGrid) reservasGrid.style.display = zona === 'todas' ? '' : 'none';
};

/* ── Asignar mesa a reserva sin mesa ───────────────────────── */
// El nombre se toma de la reserva (no viaja en el onclick) y se escribe escapado.
Pages.mesas.asignarMesa = function(reservaId, nombre) {
  if (nombre === undefined) nombre = (Pages.mesas._reservas.find(r => r.id === reservaId) || {}).nombre || '';
  const mesas = Pages.mesas._mesas.filter(m => !m.orden_id);
  const opts  = mesas.map(m =>
    `<option value="${m.id}">Mesa ${m.numero} — ${UI.fmt.esc(m.zona)} (${m.capacidad} pax)</option>`
  ).join('');

  UI.modal({
    title: `Asignar mesa — ${UI.fmt.esc(nombre)}`, size: 'modal-sm',
    body: `<div class="form-group"><label>Mesa</label>
             <select class="form-control" id="asig-mesa">
               <option value="">Sin asignar</option>
               ${opts}
             </select>
           </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.mesas._confirmarAsignar(${reservaId})">Asignar</button>`
  });
};

Pages.mesas._confirmarAsignar = async function(reservaId) {
  const mesaId = document.getElementById('asig-mesa').value || null;
  const reserva = Pages.mesas._reservas.find(r => r.id === reservaId);
  if (!reserva) return;
  try {
    await API.put(`/api/reservas/${reservaId}`, {
      nombre: reserva.nombre,
      telefono: reserva.telefono || '',
      pax: reserva.pax,
      fecha: reserva.fecha,
      hora: reserva.hora,
      mesa_id: mesaId ? parseInt(mesaId) : null,
      estado: reserva.estado || 'confirmada',
      notas: reserva.notas || ''
    });
    UI.closeAllModals();
    UI.toast(mesaId ? 'Mesa asignada' : 'Mesa desasignada');
    Pages.mesas();
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Abrir / navegar a mesa ─────────────────────────────── */
Pages.mesas.abrirMesa = function(mesaId, ordenId) {
  if (!ordenId) {
    const mesaNum = document.querySelector(`[data-mesa="${mesaId}"] .mesa-num`)?.textContent || mesaId;
    // Pre-rellenar referencia si hay reserva para esa mesa
    const reserva = Pages.mesas._reservas.find(r => r.mesa_id === mesaId);
    const refDefault = reserva ? reserva.nombre : '';
    UI.modal({
      title: `Abrir Mesa ${mesaNum}`, size: 'modal-sm',
      body: `<div class="form-group">
               <label>Nombre / referencia <span class="text-muted">(opcional)</span></label>
               <input class="form-control" id="open-ref" maxlength="60" placeholder="ej: Diego, Cumpleaños..." value="${UI.fmt.esc(refDefault)}">
             </div>`,
      footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
               <button class="btn btn-primary" onclick="Pages.mesas._confirmarAbrir(${mesaId})">Abrir mesa</button>`
    });
    setTimeout(() => document.getElementById('open-ref')?.focus(), 100);
  } else {
    Pages.pedido(mesaId, ordenId);
  }
};

Pages.mesas._confirmarAbrir = async function(mesaId) {
  const ref = document.getElementById('open-ref')?.value.trim() || '';
  try {
    const res = await API.post(`/api/ordenes/abrir/${mesaId}`, { referencia: ref });
    UI.closeAllModals();
    Pages.pedido(mesaId, res.id);
  } catch(e) {
    if (e.message.includes('ya abierta')) {
      UI.closeAllModals();
      const r2 = await API.get(`/api/ordenes/mesa/${mesaId}`);
      Pages.pedido(mesaId, r2.id);
    } else UI.toast(e.message, 'error');
  }
};

/* ── Editar referencia ──────────────────────────────────── */
// El nombre se escribe escapado (puede traer < > " ' &). Sin refActual se toma el
// vigente del pedido abierto (Pages.pedido._ref), que se actualiza al guardar.
Pages.mesas.editarReferencia = function(ordenId, refActual) {
  if (refActual === undefined) refActual = Pages.pedido?._ref || '';
  UI.modal({
    title: 'Nombre / referencia', size: 'modal-sm',
    body: `<div class="form-group">
             <input class="form-control" id="edit-ref" maxlength="60" value="${UI.fmt.esc(refActual)}" placeholder="ej: Diego, Cumpleaños...">
           </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.mesas._guardarReferencia(${ordenId})">Guardar</button>`
  });
  setTimeout(() => document.getElementById('edit-ref')?.select(), 100);
};

Pages.mesas._guardarReferencia = async function(ordenId) {
  const ref = document.getElementById('edit-ref')?.value.trim() || '';
  try {
    await API.put(`/api/ordenes/${ordenId}/referencia`, { referencia: ref });
    UI.closeAllModals();
    const el = document.getElementById('pedido-ref-label');
    if (el) el.textContent = ref || 'Sin referencia';
    if (Pages.pedido) Pages.pedido._ref = ref;
    UI.toast('Referencia actualizada');
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Crear / editar / eliminar mesa ─────────────────────── */
Pages.mesas.nuevaMesa  = function()   { Pages.mesas._modalMesa(null); };
Pages.mesas.editarMesa = function(id) { Pages.mesas._modalMesa(Pages.mesas._mesas.find(m => m.id === id)); };

Pages.mesas._modalMesa = async function(m) {
  let zonas = [];
  try { zonas = await API.get('/api/zonas'); } catch {}
  // Si la mesa tiene una zona que ya no existe en la lista, incluirla igual
  if (m?.zona && !zonas.includes(m.zona)) zonas = [m.zona, ...zonas];

  UI.modal({
    title: m ? `Editar Mesa ${m.numero}` : 'Nueva Mesa', size: 'modal-sm',
    body: `
      <div class="form-row">
        <div class="form-group"><label>Número</label>
          <input class="form-control" id="nm-num" type="number" min="1" value="${m?.numero||''}" placeholder="12">
        </div>
        <div class="form-group"><label>Capacidad (pax)</label>
          <input class="form-control" id="nm-cap" type="number" min="1" value="${m?.capacidad||4}">
        </div>
      </div>
      <div class="form-group"><label>Nombre (opcional)</label>
        <input class="form-control" id="nm-nombre" value="${UI.fmt.esc(m?.nombre||'')}" placeholder="Mesa 12">
      </div>
      <div class="form-group"><label>Zona</label>
        <select class="form-control" id="nm-zona">
          ${zonas.map(z => `<option ${m?.zona===z?'selected':''}>${UI.fmt.esc(z)}</option>`).join('')}
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.mesas._guardarMesa(${m?.id||'null'})">Guardar</button>`
  });
};

Pages.mesas._guardarMesa = async function(id) {
  const numero    = parseInt(document.getElementById('nm-num').value);
  const capacidad = parseInt(document.getElementById('nm-cap').value) || 4;
  const nombre    = document.getElementById('nm-nombre').value || `Mesa ${numero}`;
  const zona      = document.getElementById('nm-zona').value;
  if (!numero) return UI.toast('Ingrese un número de mesa', 'warn');
  try {
    if (id) {
      await API.put(`/api/mesas/${id}`, { numero, nombre, capacidad, zona, activa: 1 });
    } else {
      await API.post('/api/mesas', { numero, nombre, capacidad, zona });
    }
    UI.closeAllModals();
    UI.toast(id ? 'Mesa actualizada' : 'Mesa creada');
    Pages.mesas();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.mesas.eliminarMesa = function(id) {
  const m = Pages.mesas._mesas.find(m => m.id === id);
  UI.confirm(`¿Eliminar ${UI.fmt.esc(m?.nombre || 'esta mesa')}? Esta acción no se puede deshacer.`, async () => {
    try {
      await API.del(`/api/mesas/${id}`);
      UI.toast('Mesa eliminada');
      Pages.mesas();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};
