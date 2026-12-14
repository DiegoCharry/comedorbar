/* reservas.js — calendario mensual */

Pages.reservas = async function() {
  const content = document.getElementById('content');
  content.innerHTML = `
    <div id="cal-wrap">
      <div class="cal-header">
        <h2 id="cal-titulo"></h2>
        <div class="cal-nav">
          <button class="btn btn-ghost btn-sm" onclick="Pages.reservas._mes(-1)">&#8249;</button>
          <button class="btn btn-ghost btn-sm" onclick="Pages.reservas._hoy()">Hoy</button>
          <button class="btn btn-ghost btn-sm" onclick="Pages.reservas._mes(1)">&#8250;</button>
        </div>
      </div>
      <div class="cal-grid" id="cal-grid"></div>
      <div class="cal-panel" id="cal-panel" style="display:none"></div>
    </div>`;

  if (!Pages.reservas._year) {
    const hoy = new Date();
    Pages.reservas._year  = hoy.getFullYear();
    Pages.reservas._month = hoy.getMonth();
  }
  await Pages.reservas._render();
};

Pages.reservas._year  = null;
Pages.reservas._month = null;
Pages.reservas._data  = [];
Pages.reservas._mesas = [];

Pages.reservas._hoy = function() {
  const hoy = new Date();
  Pages.reservas._year  = hoy.getFullYear();
  Pages.reservas._month = hoy.getMonth();
  Pages.reservas._render();
};

Pages.reservas._mes = function(delta) {
  let m = Pages.reservas._month + delta;
  let y = Pages.reservas._year;
  if (m > 11) { m = 0; y++; }
  if (m < 0)  { m = 11; y--; }
  Pages.reservas._month = m;
  Pages.reservas._year  = y;
  Pages.reservas._render();
};

Pages.reservas._render = async function() {
  const y = Pages.reservas._year;
  const m = Pages.reservas._month;
  const mes = `${y}-${String(m+1).padStart(2,'0')}`;

  // cargar mesas y reservas del mes
  try {
    const [reservas, mesas] = await Promise.all([
      API.get(`/api/reservas?mes=${mes}`),
      API.get('/api/mesas'),
    ]);
    Pages.reservas._data  = reservas;
    Pages.reservas._mesas = mesas;
  } catch(e) {
    UI.toast(e.message, 'error');
    return;
  }

  const DIAS = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
                 'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

  document.getElementById('cal-titulo').textContent = `${MESES[m]} ${y}`;

  const primer = new Date(y, m, 1);
  const ultimo = new Date(y, m+1, 0).getDate();
  const inicio = primer.getDay(); // 0=Dom
  const hoy    = new Date();
  const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth()+1).padStart(2,'0')}-${String(hoy.getDate()).padStart(2,'0')}`;

  // índice reservas por fecha
  const porFecha = {};
  for (const r of Pages.reservas._data) {
    if (!porFecha[r.fecha]) porFecha[r.fecha] = [];
    porFecha[r.fecha].push(r);
  }

  let html = DIAS.map(d => `<div class="cal-dow">${d}</div>`).join('');

  // celdas vacías antes del día 1
  for (let i = 0; i < inicio; i++) html += '<div class="cal-day other-month"></div>';

  for (let d = 1; d <= ultimo; d++) {
    const fechaStr = `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const esHoy    = fechaStr === hoyStr;
    const lista    = porFecha[fechaStr] || [];

    let badges = '';
    if (lista.length > 0) {
      // mostrar hasta 2 nombres, luego "+N más"
      const visibles = lista.slice(0, 2);
      for (const r of visibles) {
        const cls = r.estado === 'confirmada' ? 'conf' : r.estado === 'cancelada' ? 'canc' : '';
        badges += `<div class="cal-res-name">${r.hora.slice(0,5)} ${UI.fmt.esc(r.nombre)}</div>`;
      }
      if (lista.length > 2) {
        badges += `<div class="cal-badge">+${lista.length - 2} más</div>`;
      } else {
        badges += `<div class="cal-badge${lista[0]?.estado==='confirmada'?' conf':lista[0]?.estado==='cancelada'?' canc':''}">${lista.length} reserva${lista.length>1?'s':''}</div>`;
      }
    }

    html += `<div class="cal-day${esHoy?' today':''}" onclick="Pages.reservas._abrirDia('${fechaStr}')">
      <span class="cal-dn">${d}</span>
      ${badges}
    </div>`;
  }

  document.getElementById('cal-grid').innerHTML = html;
  document.getElementById('cal-panel').style.display = 'none';
};

Pages.reservas._abrirDia = function(fecha) {
  const panel  = document.getElementById('cal-panel');
  const lista  = Pages.reservas._data.filter(r => r.fecha === fecha);
  const [y,m,d] = fecha.split('-');
  const label  = `${parseInt(d)}/${parseInt(m)}/${y}`;

  let items = '';
  if (lista.length === 0) {
    items = '<p style="color:var(--text3);font-size:13px">Sin reservas para este día.</p>';
  } else {
    for (const r of lista) {
      const est = r.estado === 'confirmada' ? '<span class="badge badge-green">Confirmada</span>'
                : r.estado === 'cancelada'  ? '<span class="badge badge-red">Cancelada</span>'
                : '<span class="badge badge-amber">Pendiente</span>';
      items += `<div class="res-item">
        <span class="res-hora">${r.hora.slice(0,5)}</span>
        <div class="res-info">
          <div class="res-name">${UI.fmt.esc(r.nombre)} ${est}</div>
          <div class="res-detail">${r.pax} personas${UI.fmt.esc((r.mesa_nombre ? ' · ' + r.mesa_nombre : '') + (r.telefono ? ' · ' + r.telefono : '') + (r.notas ? ' · ' + r.notas : ''))}</div>
        </div>
        <div class="res-actions">
          <button class="btn btn-ghost btn-sm" onclick="Pages.reservas._editar(${r.id},'${fecha}')" title="Editar">${UI.icons.edit}</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.reservas._eliminar(${r.id},'${fecha}')" title="Eliminar">${UI.icons.trash}</button>
        </div>
      </div>`;
    }
  }

  panel.style.display = '';
  panel.innerHTML = `
    <div class="cal-panel-header">
      <span class="cal-panel-title">Reservas del ${label}</span>
      <button class="btn btn-primary btn-sm" onclick="Pages.reservas._nueva('${fecha}')">
        ${UI.icons.plus} Nueva reserva
      </button>
    </div>
    ${items}`;

  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

Pages.reservas._formModal = function(fecha, reserva) {
  const mesas  = Pages.reservas._mesas;
  const esEdit = !!reserva;
  const v      = reserva || { nombre:'', telefono:'', pax:2, hora:'20:00', mesa_id:'', notas:'', estado:'pendiente' };

  const mesaOpts = mesas.map(m =>
    `<option value="${m.id}" ${v.mesa_id==m.id?'selected':''}>${UI.fmt.esc(m.nombre)}</option>`
  ).join('');

  const estadoOpts = ['pendiente','confirmada','cancelada'].map(e =>
    `<option value="${e}" ${v.estado===e?'selected':''}>${e.charAt(0).toUpperCase()+e.slice(1)}</option>`
  ).join('');

  const ov = UI.modal({
    title: esEdit ? 'Editar reserva' : `Nueva reserva — ${fecha.split('-').reverse().join('/')}`,
    size: 'modal-md',
    body: `
      <div class="form-group"><label>Nombre *</label><input class="form-control" id="rv-nombre" value="${UI.fmt.esc(v.nombre)}" placeholder="Nombre del cliente"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group"><label>Hora *</label><input class="form-control" id="rv-hora" type="time" value="${v.hora}"></div>
        <div class="form-group"><label>Personas</label><input class="form-control" id="rv-pax" type="number" min="1" max="50" value="${v.pax}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group"><label>Teléfono</label><input class="form-control" id="rv-tel" value="${UI.fmt.esc(v.telefono)}" placeholder="Opcional"></div>
        <div class="form-group"><label>Mesa</label>
          <select class="form-control" id="rv-mesa">
            <option value="">Sin asignar</option>${mesaOpts}
          </select>
        </div>
      </div>
      ${esEdit ? `<div class="form-group"><label>Estado</label><select class="form-control" id="rv-estado">${estadoOpts}</select></div>` : ''}
      <div class="form-group"><label>Notas</label><input class="form-control" id="rv-notas" value="${UI.fmt.esc(v.notas||'')}" placeholder="Opcional"></div>`,
    footer: `
      <button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
      <button class="btn btn-primary" onclick="Pages.reservas._guardar('${fecha}',${esEdit?v.id:'null'})">
        ${esEdit ? 'Guardar cambios' : 'Crear reserva'}
      </button>`
  });
  return ov;
};

Pages.reservas._nueva = function(fecha) {
  Pages.reservas._formModal(fecha, null);
};

Pages.reservas._editar = async function(id, fecha) {
  const r = Pages.reservas._data.find(x => x.id === id);
  if (!r) return;
  Pages.reservas._formModal(fecha, r);
};

Pages.reservas._guardar = async function(fecha, id) {
  const nombre = document.getElementById('rv-nombre').value.trim();
  const hora   = document.getElementById('rv-hora').value;
  if (!nombre || !hora) { UI.toast('Nombre y hora son obligatorios', 'warn'); return; }

  const data = {
    nombre,
    hora,
    fecha,
    pax:      parseInt(document.getElementById('rv-pax').value) || 2,
    telefono: document.getElementById('rv-tel').value.trim(),
    mesa_id:  document.getElementById('rv-mesa').value || null,
    notas:    document.getElementById('rv-notas').value.trim(),
    estado:   document.getElementById('rv-estado')?.value || 'pendiente',
  };

  try {
    if (id) {
      await API.put(`/api/reservas/${id}`, data);
      UI.toast('Reserva actualizada');
    } else {
      await API.post('/api/reservas', data);
      UI.toast('Reserva creada');
    }
    UI.closeAllModals();
    await Pages.reservas._render();
    Pages.reservas._abrirDia(fecha);
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.reservas._eliminar = function(id, fecha) {
  UI.confirm('¿Eliminar esta reserva?', async () => {
    try {
      await API.del(`/api/reservas/${id}`);
      UI.toast('Reserva eliminada');
      await Pages.reservas._render();
      Pages.reservas._abrirDia(fecha);
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};
