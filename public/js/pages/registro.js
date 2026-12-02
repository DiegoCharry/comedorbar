/* pages/registro.js — Registro de actividad completo (solo admin y owner).
   Filtros: jornadas desde..hasta (con el corte del servidor), accion y usuario.
   50 por pagina, Anterior/Siguiente. Todo el texto del log se escapa: nombres de
   clientes, motivos, etc. los escribe la gente. */

Pages.registro = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const esc     = Pages.registro._esc;
  const u       = App.user() || {};

  if (!['admin', 'owner'].includes(u.rol)) {
    content.innerHTML = `<div class="empty-state"><p>El registro solo lo ven admin y owner.</p></div>`;
    return;
  }

  const hoy = App.jornada();
  Pages.registro._f = { desde: hoy, hasta: hoy, accion: '', usuario: '', pagina: 1 };
  hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.registro._buscar()">${UI.icons.reload}</button>`;

  let opc = { acciones: [], usuarios: [] };
  try { opc = await API.get('/api/log/acciones'); } catch (e) { UI.toast(e.message, 'error'); }
  const opciones = (lista, todos) => `<option value="">${todos}</option>` +
    (lista || []).map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');

  content.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;padding:12px">
        <div class="form-group" style="margin:0"><label>Desde (jornada)</label>
          <input type="date" class="form-control" id="reg-desde" value="${esc(hoy)}"></div>
        <div class="form-group" style="margin:0"><label>Hasta (jornada)</label>
          <input type="date" class="form-control" id="reg-hasta" value="${esc(hoy)}"></div>
        <div class="form-group" style="margin:0;min-width:180px"><label>Acción</label>
          <select class="form-control" id="reg-accion">${opciones(opc.acciones, 'Todas')}</select></div>
        <div class="form-group" style="margin:0;min-width:160px"><label>Usuario</label>
          <select class="form-control" id="reg-usuario">${opciones(opc.usuarios, 'Todos')}</select></div>
        <button class="btn btn-primary btn-sm" onclick="Pages.registro._filtrar()">Buscar</button>
      </div>
      <div style="padding:0 12px 10px;font-size:11px;color:var(--text3)">Cada jornada va de la hora de corte a la hora de corte del día siguiente.</div>
    </div>
    <div class="card">
      <div id="reg-tabla"><div class="spinner" style="margin:30px auto;display:block"></div></div>
      <div id="reg-pag" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px"></div>
    </div>`;
  await Pages.registro._buscar();
};

Pages.registro._esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Lee los filtros de la pantalla y vuelve a la pagina 1 */
Pages.registro._filtrar = function() {
  const v = id => String(document.getElementById(id)?.value || '').trim();
  const f = Pages.registro._f;
  f.desde = v('reg-desde') || f.desde;
  f.hasta = v('reg-hasta') || f.desde;
  f.accion = v('reg-accion');
  f.usuario = v('reg-usuario');
  f.pagina = 1;
  return Pages.registro._buscar();
};

Pages.registro._pagina = function(delta) {
  const f = Pages.registro._f;
  f.pagina = Math.max(1, f.pagina + delta);
  return Pages.registro._buscar();
};

Pages.registro._buscar = async function() {
  const esc = Pages.registro._esc, f = Pages.registro._f;
  const tabla = document.getElementById('reg-tabla'), pag = document.getElementById('reg-pag');
  const qs = ['desde', 'hasta', 'accion', 'usuario', 'pagina']
    .filter(k => f[k] !== '' && f[k] != null)
    .map(k => `${k}=${encodeURIComponent(f[k])}`).join('&');
  let r;
  try { r = await API.get(`/api/log/buscar?${qs}`); }
  catch (e) { UI.toast(e.message, 'error'); return; }
  f.pagina = r.pagina;
  const color = c => /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '#e67e22';
  const fecha = s => { const t = String(s || ''); return `${t.slice(8, 10)}/${t.slice(5, 7)} ${t.slice(11, 19)}`; };
  tabla.innerHTML = r.filas.length === 0
    ? `<div class="empty-state" style="padding:30px"><p>Sin actividad para estos filtros</p></div>`
    : `<div class="table-wrap"><table>
        <thead><tr><th style="width:120px">Fecha y hora</th><th style="width:140px">Usuario</th><th style="width:170px">Acción</th><th>Detalle</th></tr></thead>
        <tbody>${r.filas.map(x => `<tr>
          <td class="text-muted font-mono" style="white-space:nowrap">${esc(fecha(x.created_at))}</td>
          <td style="color:${color(x.usuario_color)};font-weight:600">${esc(x.usuario_nombre)}</td>
          <td>${esc(x.accion)}</td>
          <td style="white-space:pre-wrap;word-break:break-word">${esc(x.detalle)}</td>
        </tr>`).join('')}</tbody></table></div>`;
  pag.innerHTML = `
    <button class="btn btn-ghost btn-sm" id="reg-ant" ${r.pagina <= 1 ? 'disabled' : ''} onclick="Pages.registro._pagina(-1)">‹ Anterior</button>
    <span style="font-size:12px;color:var(--text2)">Página ${r.pagina} de ${r.paginas} · ${r.total} ${r.total === 1 ? 'acción' : 'acciones'}</span>
    <button class="btn btn-ghost btn-sm" id="reg-sig" ${r.pagina >= r.paginas ? 'disabled' : ''} onclick="Pages.registro._pagina(1)">Siguiente ›</button>`;
};
