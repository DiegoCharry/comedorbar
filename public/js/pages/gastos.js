/* ═══ pages/gastos.js ═══════════════════════════════════════ */
Pages.gastos = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const hoy     = App.jornada();   // jornada del servidor
  const sym     = App.config().moneda || '$';

  if (!App.cajaAbierta()) return Pages._cajaCerrada(content, hdrAct);

  hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.gastos()">${UI.icons.reload}</button>`;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const gastos = await API.get('/api/gastos');
    const total  = gastos.reduce((a, g) => a + g.monto, 0);

    content.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 320px;gap:16px">
        <div class="card">
          <div class="card-header">
            <div class="card-title">Gastos de la jornada <span class="text-muted text-sm">${hoy.split('-').reverse().join('/')}</span></div>
            <div class="font-mono" style="color:var(--red);font-weight:700">${UI.money(total,sym)}</div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Categoría</th><th>Descripción</th><th>Hora</th><th>Monto</th><th></th></tr></thead>
              <tbody>
                ${gastos.length===0 ? '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:24px">Sin gastos registrados</td></tr>' :
                  gastos.map(g => `<tr>
                    <td><span class="badge badge-amber">${g.categoria}</span></td>
                    <td>${g.descripcion}</td>
                    <td class="text-muted">${UI.fmtTime(g.created_at)}</td>
                    <td class="font-mono" style="color:var(--red)">${UI.money(g.monto,sym)}</td>
                    <td>${App.user()?.rol==='admin' ? `<button class="btn btn-ghost btn-sm" onclick="Pages.gastos._del(${g.id})">${UI.icons.trash}</button>` : ''}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div class="card-title">Nuevo Gasto</div></div>
          <div class="form-group"><label>Categoría</label>
            <select class="form-control" id="g-cat">
              <option>Insumos</option><option>Servicios</option><option>Mantenimiento</option><option>Limpieza</option><option>Personal</option><option>Otros</option>
            </select>
          </div>
          <div class="form-group"><label>Descripción</label><input class="form-control" id="g-desc" placeholder="¿De qué es el gasto?"></div>
          <div class="form-group"><label>Monto</label><input class="form-control" id="g-monto" type="number" step="0.01" placeholder="0.00"></div>
          <button class="btn btn-primary w-full" style="justify-content:center" onclick="Pages.gastos._add()">${UI.icons.plus} Registrar</button>
        </div>
      </div>`;
  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${e.message}</p></div>`;
  }
};

Pages.gastos._add = async function() {
  const cat   = document.getElementById('g-cat').value;
  const desc  = document.getElementById('g-desc').value.trim();
  const monto = parseFloat(document.getElementById('g-monto').value);
  if (!desc || !monto) return UI.toast('Complete descripción y monto','warn');
  try {
    await API.post('/api/gastos', { categoria: cat, descripcion: desc, monto });
    UI.toast('Gasto registrado');
    Pages.gastos();
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.gastos._del = function(id) {
  UI.confirm('¿Eliminar este gasto?', async () => {
    try { await API.del(`/api/gastos/${id}`); Pages.gastos(); }
    catch(e) { UI.toast(e.message,'error'); }
  });
};

/* ═══ pages/config.js ════════════════════════════════════════ */
Pages.config = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');

  hdrAct.innerHTML = '';
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [cfg, usuarios, cats, zonas] = await Promise.all([
      API.get('/api/config'),
      API.get('/api/auth'),
      API.get('/api/productos/categorias'),
      API.get('/api/zonas'),
    ]);

    content.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;max-width:900px">
        <div class="card">
          <div class="card-header"><div class="card-title">Datos del Local</div></div>
          <div class="form-group"><label>Nombre del local</label><input class="form-control" id="cfg-nombre" value="${cfg.nombre_local||''}"></div>
          <div class="form-group"><label>Dirección</label><input class="form-control" id="cfg-dir" value="${cfg.direccion||''}"></div>
          <div class="form-group"><label>Teléfono</label><input class="form-control" id="cfg-tel" value="${cfg.telefono||''}"></div>
          <div class="form-group"><label>Pie de ticket</label><input class="form-control" id="cfg-pie" value="${cfg.ticket_pie||''}"></div>
          <div class="form-group"><label>Símbolo moneda</label><input class="form-control" id="cfg-moneda" value="${cfg.moneda||'$'}" style="max-width:80px"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
            <button class="btn btn-primary" onclick="Pages.config._save()">Guardar cambios</button>
            <button class="btn btn-ghost" onclick="Pages.config._shortcut()">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>
              Crear acceso directo
            </button>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div class="card-title">Logo del Local</div></div>
          <div style="margin-bottom:16px">
            ${cfg.logo ? `<img src="${cfg.logo}" style="max-height:80px;border-radius:8px;border:1px solid var(--border)" id="logo-preview">` : '<div class="img-drop" id="logo-preview">Sin logo</div>'}
          </div>
          <input type="file" id="logo-file" accept="image/*" style="display:none" onchange="Pages.config._uploadLogo(this)">
          <button class="btn btn-ghost" onclick="document.getElementById('logo-file').click()">Seleccionar logo</button>
          <div class="text-sm text-muted mt-8">Se mostrará en la barra lateral y pantalla de inicio</div>
        </div>

        <div class="card">
          <div class="card-header"><div class="card-title">Logo para Ticket</div></div>
          <div style="margin-bottom:16px">
            ${cfg.logo_ticket ? `<img src="${cfg.logo_ticket}" style="max-height:80px;border-radius:8px;border:1px solid var(--border)" id="logo-ticket-preview">` : '<div class="img-drop" id="logo-ticket-preview">Sin logo</div>'}
          </div>
          <input type="file" id="logo-ticket-file" accept="image/*" style="display:none" onchange="Pages.config._uploadLogoTicket(this)">
          <button class="btn btn-ghost" onclick="document.getElementById('logo-ticket-file').click()">Seleccionar logo</button>
          <div class="text-sm text-muted mt-8">Logo exclusivo para el ticket de impresión. Si no se define, se usa el logo del local.</div>
        </div>

        <div class="card" style="grid-column:1/-1">
          <div class="card-header"><div class="card-title">Sectores de Comanda</div></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">

            <div style="border:1px solid var(--border);border-radius:8px;padding:16px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
                <label class="log-toggle-label" title="Activar/desactivar comanda de cocina" style="margin:0">
                  <input type="checkbox" id="cfg-cocina-activa" ${cfg.cocina_activa!=='0'?'checked':''} onchange="">
                  <span class="log-toggle-track"></span>
                </label>
                <span class="font-bold">Cocina</span>
              </div>
              <div class="form-group">
                <label>IP de red <span class="text-muted" style="font-size:10px">(vacío = USB)</span></label>
                <input class="form-control" id="cfg-printer-ip" value="${cfg.printer_ip||''}" placeholder="192.168.1.100">
              </div>
              <div class="form-group">
                <label>Nombre impresora Windows</label>
                <input class="form-control" id="cfg-printer-nombre" value="${cfg.printer_nombre||'POS'}" placeholder="POS">
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._testImpresora()">Imprimir prueba</button>
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._listarImpresoras()">Ver impresoras</button>
              </div>
            </div>

            <div style="border:1px solid var(--border);border-radius:8px;padding:16px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
                <label class="log-toggle-label" title="Activar/desactivar comanda de barra" style="margin:0">
                  <input type="checkbox" id="cfg-barra-activa" ${cfg.barra_activa==='1'?'checked':''} onchange="">
                  <span class="log-toggle-track"></span>
                </label>
                <span class="font-bold">Barra</span>
              </div>
              <div class="form-group">
                <label>IP de red <span class="text-muted" style="font-size:10px">(vacío = misma que cocina)</span></label>
                <input class="form-control" id="cfg-printer-ip-barra" value="${cfg.printer_ip_barra||''}" placeholder="192.168.1.101">
              </div>
              <div class="form-group">
                <label>Nombre impresora Windows <span class="text-muted" style="font-size:10px">(vacío = misma que cocina)</span></label>
                <input class="form-control" id="cfg-printer-nombre-barra" value="${cfg.printer_nombre_barra||''}" placeholder="POS-BARRA">
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._testImpresoraBarra()">Imprimir prueba</button>
              </div>
            </div>
          </div>
        </div>

        <div class="card" style="grid-column:1/-1">
          <div class="card-header"><div class="card-title">Productos — Importar / Exportar</div></div>
          <div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap">
            <div>
              <button class="btn btn-ghost" onclick="Pages.config._exportarProductos()">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Exportar a Excel
              </button>
              <div class="text-sm text-muted mt-8">Descarga el listado actual de productos ordenado por categoría.</div>
            </div>
            <div>
              <input type="file" id="import-excel-file" accept=".xlsx,.xls" style="display:none" onchange="Pages.config._importarProductos(this)">
              <button class="btn btn-ghost" onclick="document.getElementById('import-excel-file').click()">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                Importar desde Excel
              </button>
              <div class="text-sm text-muted mt-8">Cada hoja = una categoría. Columnas: Nombre | Precio | Descripción.<br>Los productos existentes (mismo nombre) se actualizan en precio.</div>
            </div>
          </div>
        </div>

        <div class="card" style="grid-column:1/-1">
          <div class="card-header">
            <div class="card-title">Categorías de Productos</div>
            <button class="btn btn-primary btn-sm" onclick="Pages.config.nuevaCategoria()">${UI.icons.plus} Categoría</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Nombre</th><th>Color</th><th>Orden</th><th>Sector</th><th></th></tr></thead>
              <tbody>
                ${cats.map(c => `<tr>
                  <td>${c.nombre}</td>
                  <td><span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${c.color};vertical-align:middle;margin-right:6px"></span><span class="text-muted text-sm">${c.color}</span></td>
                  <td class="text-muted">${c.orden}</td>
                  <td><span class="badge ${c.sector==='barra'?'badge-blue':'badge-amber'}">${c.sector==='barra'?'Barra':'Cocina'}</span></td>
                  <td style="display:flex;gap:4px">
                    <button class="btn btn-ghost btn-sm" onclick="Pages.config.editCategoria(${c.id},'${c.nombre}','${c.color}',${c.orden},'${c.sector||'cocina'}')">${UI.icons.edit}</button>
                    <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.config.delCategoria(${c.id},'${c.nombre}')">${UI.icons.trash}</button>
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card" style="grid-column:1/-1">
          <div class="card-header">
            <div class="card-title">Zonas de Mesas</div>
            <button class="btn btn-primary btn-sm" onclick="Pages.config.nuevaZona()">${UI.icons.plus} Zona</button>
          </div>
          ${zonas.length === 0 ? '<p class="text-muted text-sm" style="padding:0 0 16px">No hay zonas definidas.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Nombre</th><th></th></tr></thead>
              <tbody>
                ${zonas.map(z => `<tr>
                  <td>${z}</td>
                  <td style="display:flex;gap:4px">
                    <button class="btn btn-ghost btn-sm" onclick="Pages.config.editZona('${z}')">${UI.icons.edit}</button>
                    <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.config.delZona('${z}')">${UI.icons.trash}</button>
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>

        <div class="card" style="grid-column:1/-1">
          <div class="card-header">
            <div class="card-title">Usuarios</div>
            <button class="btn btn-primary btn-sm" onclick="Pages.config.nuevoUsuario()">${UI.icons.plus} Usuario</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                ${usuarios.map(u => `<tr>
                  <td class="font-mono">${u.username}</td>
                  <td>${u.nombre}</td>
                  <td><span class="badge ${u.rol==='admin'?'badge-red':u.rol==='caja'?'badge-amber':'badge-blue'}">${u.rol}</span></td>
                  <td><span class="badge ${u.activo?'badge-green':'badge-red'}">${u.activo?'Activo':'Inactivo'}</span></td>
                  <td style="display:flex;gap:4px">
                    <button class="btn btn-ghost btn-sm" onclick="Pages.config.editUsuario(${u.id},'${u.nombre}','${u.rol}',${u.activo})">${UI.icons.edit}</button>
                    <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.config.delUsuario(${u.id},'${u.nombre}','${u.rol}')">${UI.icons.trash}</button>
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${e.message}</p></div>`;
  }
};

Pages.config._shortcut = async function() {
  try {
    const res = await API.post('/api/shortcut');
    UI.toast('Acceso directo creado en el escritorio');
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._save = async function() {
  const data = {
    nombre_local:          document.getElementById('cfg-nombre').value,
    direccion:             document.getElementById('cfg-dir').value,
    telefono:              document.getElementById('cfg-tel').value,
    ticket_pie:            document.getElementById('cfg-pie').value,
    moneda:                document.getElementById('cfg-moneda').value || '$',
    printer_ip:            document.getElementById('cfg-printer-ip').value.trim(),
    printer_nombre:        document.getElementById('cfg-printer-nombre').value.trim() || 'POS',
    cocina_activa:         document.getElementById('cfg-cocina-activa').checked ? '1' : '0',
    barra_activa:          document.getElementById('cfg-barra-activa').checked ? '1' : '0',
    printer_ip_barra:      document.getElementById('cfg-printer-ip-barra').value.trim(),
    printer_nombre_barra:  document.getElementById('cfg-printer-nombre-barra').value.trim(),
  };
  try {
    await API.put('/api/config', data);
    await App.reloadConfig();
    UI.toast('Configuración guardada');
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.config._testImpresora = async function() {
  const ip     = document.getElementById('cfg-printer-ip')?.value.trim() || '';
  const nombre = document.getElementById('cfg-printer-nombre')?.value.trim() || 'POS';
  try {
    await API.put('/api/config', { printer_ip: ip, printer_nombre: nombre });
    await API.post('/api/bar/test-impresora');
    UI.toast('Ticket de prueba (Cocina) enviado ✓');
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._testImpresoraBarra = async function() {
  const ip     = document.getElementById('cfg-printer-ip-barra')?.value.trim() || '';
  const nombre = document.getElementById('cfg-printer-nombre-barra')?.value.trim() || '';
  try {
    await API.put('/api/config', { printer_ip_barra: ip, printer_nombre_barra: nombre });
    await API.post('/api/bar/test-impresora-barra');
    UI.toast('Ticket de prueba (Barra) enviado ✓');
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._listarImpresoras = async function() {
  try {
    const res = await API.get('/api/bar/impresoras');
    UI.modal({
      title: 'Impresoras Windows disponibles',
      size: 'modal-sm',
      body: res.impresoras.length === 0
        ? '<p class="text-muted">No se encontraron impresoras instaladas.</p>'
        : `<ul style="margin:0;padding-left:20px">${res.impresoras.map(p => `<li class="font-mono" style="padding:4px 0">${p}</li>`).join('')}</ul>`,
      footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cerrar</button>`
    });
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._uploadLogo = async function(input) {
  const file = input.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('logo', file);
  try {
    const res = await API.upload('/api/productos/logo', fd, 'POST');
    const prev = document.getElementById('logo-preview');
    if (prev.tagName === 'IMG') prev.src = res.ruta + '?t=' + Date.now();
    else prev.outerHTML = `<img src="${res.ruta}" style="max-height:80px;border-radius:8px;border:1px solid var(--border)" id="logo-preview">`;
    await App.reloadConfig();
    UI.toast('Logo actualizado');
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.config._uploadLogoTicket = async function(input) {
  const file = input.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('logo', file);
  try {
    const res = await API.upload('/api/productos/logo-ticket', fd, 'POST');
    const prev = document.getElementById('logo-ticket-preview');
    if (prev.tagName === 'IMG') prev.src = res.ruta + '?t=' + Date.now();
    else prev.outerHTML = `<img src="${res.ruta}" style="max-height:80px;border-radius:8px;border:1px solid var(--border)" id="logo-ticket-preview">`;
    UI.toast('Logo de ticket actualizado');
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.config.nuevoUsuario = function() {
  UI.modal({
    title: 'Nuevo Usuario', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Usuario</label><input class="form-control" id="nu-user"></div>
      <div class="form-group"><label>Nombre</label><input class="form-control" id="nu-nombre"></div>
      <div class="form-group"><label>Contraseña</label><input class="form-control" id="nu-pass" type="password"></div>
      <div class="form-group"><label>Rol</label>
        <select class="form-control" id="nu-rol">
          <option value="mesero">Mesero</option>
          <option value="caja">Cajero</option>
          <option value="admin">Administrador</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._saveUsuario(null)">Guardar</button>`
  });
};

Pages.config.editUsuario = function(id, nombre, rol, activo) {
  UI.modal({
    title: 'Editar Usuario', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Nombre</label><input class="form-control" id="nu-nombre" value="${nombre}"></div>
      <div class="form-group"><label>Nueva contraseña</label><input class="form-control" id="nu-pass" type="password" placeholder="Dejar vacío para no cambiar"></div>
      <div class="form-group"><label>Rol</label>
        <select class="form-control" id="nu-rol">
          <option value="mesero" ${rol==='mesero'?'selected':''}>Mesero</option>
          <option value="caja" ${rol==='caja'?'selected':''}>Cajero</option>
          <option value="admin" ${rol==='admin'?'selected':''}>Administrador</option>
        </select>
      </div>
      <div class="form-group"><label>Estado</label>
        <select class="form-control" id="nu-activo">
          <option value="1" ${activo?'selected':''}>Activo</option>
          <option value="0" ${!activo?'selected':''}>Inactivo</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._saveUsuario(${id})">Guardar</button>`
  });
};

Pages.config._saveUsuario = async function(id) {
  const nombre   = document.getElementById('nu-nombre').value.trim();
  const password = document.getElementById('nu-pass').value;
  const rol      = document.getElementById('nu-rol').value;
  const activo   = document.getElementById('nu-activo')?.value ?? 1;
  const username = document.getElementById('nu-user')?.value.trim();

  if (!nombre) return UI.toast('Nombre requerido','warn');
  if (!id && !username) return UI.toast('Usuario requerido','warn');
  if (!id && !password) return UI.toast('Contraseña requerida','warn');

  try {
    const data = { nombre, rol, activo: parseInt(activo) };
    if (password) data.password = password;
    if (!id) { data.username = username; await API.post('/api/auth', data); }
    else await API.put(`/api/auth/${id}`, data);
    UI.closeAllModals();
    UI.toast(id ? 'Usuario actualizado' : 'Usuario creado');
    Pages.config();
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.config._exportarProductos = function() {
  const token = API.getToken();
  const a = document.createElement('a');
  a.href = `/api/productos/export?token=${encodeURIComponent(token)}`;
  a.download = 'productos.xlsx';
  a.click();
};

Pages.config._importarProductos = async function(input) {
  const file = input.files[0];
  if (!file) return;
  input.value = '';   // reset para permitir reimportar el mismo archivo
  const fd = new FormData();
  fd.append('archivo', file);
  try {
    UI.toast('Importando...', 'info');
    const res = await fetch('/api/productos/import', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + API.getToken() },
      body: fd
    });
    const data = await res.json();
    if (!res.ok) { UI.toast(data.error || 'Error al importar', 'error'); return; }
    if (Pages.config._resultadoImport) Pages.config._resultadoImport(data);
    else UI.toast(`Importación completa — ${data.creados} creados, ${data.actualizados} actualizados${data.errores ? ', ' + data.errores + ' errores' : ''}`);
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ─── Categorías de productos desde config ─── */
Pages.config.nuevaCategoria = function() {
  UI.modal({
    title: 'Nueva Categoría', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Nombre</label><input class="form-control" id="cat-nombre" placeholder="Bebidas Frías"></div>
      <div class="form-row">
        <div class="form-group"><label>Orden</label><input class="form-control" id="cat-orden" type="number" value="0"></div>
        <div class="form-group"><label>Color</label><input class="form-control" id="cat-color" type="color" value="#1a3a5c" style="height:40px;padding:4px"></div>
      </div>
      <div class="form-group"><label>Sector de comanda</label>
        <select class="form-control" id="cat-sector">
          <option value="cocina">Cocina</option>
          <option value="barra">Barra</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._saveCategoria(null)">Guardar</button>`
  });
};

Pages.config.editCategoria = function(id, nombre, color, orden, sector) {
  sector = sector || 'cocina';
  UI.modal({
    title: 'Editar Categoría', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Nombre</label><input class="form-control" id="cat-nombre" value="${nombre}"></div>
      <div class="form-row">
        <div class="form-group"><label>Orden</label><input class="form-control" id="cat-orden" type="number" value="${orden}"></div>
        <div class="form-group"><label>Color</label><input class="form-control" id="cat-color" type="color" value="${color}" style="height:40px;padding:4px"></div>
      </div>
      <div class="form-group"><label>Sector de comanda</label>
        <select class="form-control" id="cat-sector">
          <option value="cocina" ${sector==='cocina'?'selected':''}>Cocina</option>
          <option value="barra" ${sector==='barra'?'selected':''}>Barra</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._saveCategoria(${id})">Guardar</button>`
  });
};

Pages.config._saveCategoria = async function(id) {
  const nombre = document.getElementById('cat-nombre').value.trim();
  const orden  = parseInt(document.getElementById('cat-orden').value) || 0;
  const color  = document.getElementById('cat-color').value;
  const sector = document.getElementById('cat-sector').value;
  if (!nombre) return UI.toast('Nombre requerido', 'warn');
  try {
    if (id) await API.put(`/api/productos/categorias/${id}`, { nombre, orden, color, activa: 1, sector });
    else    await API.post('/api/productos/categorias', { nombre, orden, color, sector });
    UI.closeAllModals();
    UI.toast(id ? 'Categoría actualizada' : 'Categoría creada');
    Pages.config();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config.delCategoria = function(id, nombre) {
  UI.confirm(`¿Eliminar la categoría "${nombre}"? Los productos quedarán en "Sin Categoría".`, async () => {
    try {
      await API.del(`/api/productos/categorias/${id}`);
      UI.toast('Categoría eliminada');
      Pages.config();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

/* ─── Zonas de mesas desde config ─── */
Pages.config.nuevaZona = function() {
  UI.modal({
    title: 'Nueva Zona', size: 'modal-sm',
    body: `<div class="form-group"><label>Nombre</label><input class="form-control" id="zona-nuevo" placeholder="Terraza"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._crearZona()">Guardar</button>`
  });
};

Pages.config._crearZona = async function() {
  const nombre = document.getElementById('zona-nuevo').value.trim();
  if (!nombre) return UI.toast('Nombre requerido', 'warn');
  try {
    await API.post('/api/zonas', { nombre });
    UI.closeAllModals();
    UI.toast('Zona creada');
    Pages.config();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config.editZona = function(nombre) {
  UI.modal({
    title: 'Renombrar Zona', size: 'modal-sm',
    body: `<div class="form-group"><label>Nuevo nombre</label><input class="form-control" id="zona-nuevo" value="${nombre}"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._renameZona('${nombre}')">Guardar</button>`
  });
};

Pages.config._renameZona = async function(viejo) {
  const nuevo = document.getElementById('zona-nuevo').value.trim();
  if (!nuevo) return UI.toast('Nombre requerido', 'warn');
  try {
    await API.put('/api/zonas', { old: viejo, new: nuevo });
    UI.closeAllModals();
    UI.toast('Zona renombrada');
    Pages.config();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config.delZona = function(nombre) {
  UI.confirm(`¿Eliminar la zona "${nombre}"? Las mesas quedarán sin zona asignada.`, async () => {
    try {
      await API.del('/api/zonas/' + encodeURIComponent(nombre));
      UI.toast('Zona eliminada');
      Pages.config();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

/* ─── Eliminar usuario ─── */
Pages.config.delUsuario = function(id, nombre, rol) {
  if (rol === 'admin') {
    UI.modal({
      title: 'Eliminar Administrador', size: 'modal-sm',
      body: `
        <p style="margin-bottom:16px">Para eliminar a <strong>${nombre}</strong> ingresá tu contraseña actual.</p>
        <div class="form-group"><label>Tu contraseña</label><input class="form-control" id="del-pw" type="password" autofocus></div>`,
      footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
               <button class="btn btn-primary" style="background:var(--red);border-color:var(--red)" onclick="Pages.config._confirmDelUsuario(${id})">Eliminar</button>`
    });
  } else {
    UI.confirm(`¿Eliminar al usuario "${nombre}"?`, async () => {
      try {
        await API.del(`/api/auth/${id}`);
        UI.toast('Usuario eliminado');
        Pages.config();
      } catch(e) { UI.toast(e.message, 'error'); }
    });
  }
};

Pages.config._confirmDelUsuario = async function(id) {
  const password = document.getElementById('del-pw').value;
  if (!password) return UI.toast('Ingresá tu contraseña', 'warn');
  try {
    await API.del(`/api/auth/${id}`, { password });
    UI.closeAllModals();
    UI.toast('Usuario eliminado');
    Pages.config();
  } catch(e) { UI.toast(e.message, 'error'); }
};
