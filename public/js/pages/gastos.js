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
                    <td><span class="badge badge-amber">${UI.fmt.esc(g.categoria)}</span></td>
                    <td>${UI.fmt.esc(g.descripcion)}</td>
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
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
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
