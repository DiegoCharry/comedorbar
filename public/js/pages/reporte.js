/* pages/reporte.js */

/* ── Entrada principal ─────────────────────────────────────── */
Pages.reporte = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const hoy     = new Date().toLocaleDateString('sv');
  const mes1    = (() => { const d = new Date(); d.setDate(1); return d.toLocaleDateString('sv'); })();

  hdrAct.innerHTML = `
    <label style="font-size:12px;color:var(--text3);margin-right:2px">Desde</label>
    <input type="date" id="rep-desde" class="form-control"
      style="width:148px;padding:4px 8px;height:32px" value="${mes1}">
    <label style="font-size:12px;color:var(--text3);margin:0 2px 0 6px">Hasta</label>
    <input type="date" id="rep-hasta" class="form-control"
      style="width:148px;padding:4px 8px;height:32px" value="${hoy}">
    <button class="btn btn-ghost btn-sm" title="Solo hoy"
      onclick="document.getElementById('rep-desde').value='${hoy}';document.getElementById('rep-hasta').value='${hoy}';Pages.reporte._load()">Hoy</button>
    <button class="btn btn-ghost btn-sm" onclick="Pages.reporte._load()">${UI.icons.reload}</button>
    <button class="btn btn-primary btn-sm" onclick="Pages.reporte._print()">${UI.icons.print} Imprimir</button>`;

  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;
  Pages.reporte._load();
};

/* ── Carga de datos ────────────────────────────────────────── */
Pages.reporte._load = async function() {
  const content = document.getElementById('content');
  const sym     = App.config().moneda || '$';

  const desde = document.getElementById('rep-desde')?.value || new Date().toLocaleDateString('sv');
  const hasta = document.getElementById('rep-hasta')?.value || desde;

  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [rep, historial] = await Promise.all([
      API.get(`/api/reporte?desde=${desde}&hasta=${hasta}`),
      API.get(`/api/cierres/historial?desde=${desde}&hasta=${hasta}`)
    ]);

    const { mesas, bar, delivery, total_mesas, total_bar, total_delivery, total, total_gastos, cierre } = rep;
    const esRango       = desde !== hasta;
    const totalBar      = parseFloat(total_bar      || 0);
    const totalMesas    = parseFloat(total_mesas    || 0);
    const totalDelivery = parseFloat(total_delivery || 0);
    const totalGen      = parseFloat(total          || 0);
    const totalGastos   = parseFloat(total_gastos   || 0);
    const totalNeto     = totalGen - totalGastos;
    const dvList        = delivery || [];

    /* ── Tarjeta de cierre / estado (solo 1 día) ── */
    let cierreHtml = '';
    if (!esRango) {
      cierreHtml = cierre
        ? `<div class="stat-card" style="border-left:3px solid var(--green)">
             <div class="stat-label">Cierre registrado</div>
             <div class="stat-value" style="color:var(--green);font-size:15px">${cierre.fecha}</div>
             <div class="stat-sub">Dif: ${UI.money(cierre.diferencia, sym)}</div>
           </div>`
        : `<div class="stat-card" style="border-left:3px solid var(--amber)">
             <div class="stat-label">Estado</div>
             <div class="stat-value" style="color:var(--amber);font-size:15px">Sin cierre</div>
           </div>`;
    }

    /* ── Filas historial ── */
    const histFilas = historial.length === 0
      ? `<tr><td colspan="9" style="text-align:center;color:var(--text3);padding:20px">Sin cierres registrados en el período</td></tr>`
      : historial.map(c => {
          const ventas = parseFloat(c.sub_mesas||0) + parseFloat(c.sub_bar||0) + parseFloat(c.sub_delivery||0);
          const neto   = ventas - parseFloat(c.sub_gastos||0);
          const reab   = c.reabierta;
          return `<tr style="${reab ? 'opacity:.5' : ''}">
            <td style="font-weight:600;white-space:nowrap">${c.fecha}</td>
            <td class="font-mono" style="text-align:right">${UI.money(c.sub_mesas, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--blue)">${UI.money(c.sub_bar, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--green)">${UI.money(c.sub_delivery, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--red)">${UI.money(c.sub_gastos, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--amber);font-weight:700">${UI.money(ventas, sym)}</td>
            <td class="font-mono" style="text-align:right;font-weight:700;color:${neto>=0?'var(--green)':'var(--red)'}">${UI.money(neto, sym)}</td>
            <td class="font-mono" style="text-align:right;font-size:11px;color:var(--text3)">${UI.money(c.diferencia, sym)}</td>
            <td><span class="badge" style="background:${reab?'var(--text3)':'var(--green)'};color:#fff;font-size:10px">
              ${reab ? 'Reabierto' : 'Cerrado'}</span></td>
          </tr>`;
        }).join('');

    /* ── Fila de totales del historial (solo si >1 cierre) ── */
    const histTotales = historial.length > 1 ? (() => {
      const tm = historial.reduce((s,c) => s + parseFloat(c.sub_mesas||0), 0);
      const tb = historial.reduce((s,c) => s + parseFloat(c.sub_bar||0), 0);
      const td = historial.reduce((s,c) => s + parseFloat(c.sub_delivery||0), 0);
      const tg = historial.reduce((s,c) => s + parseFloat(c.sub_gastos||0), 0);
      const tv = tm + tb + td;
      const tn = tv - tg;
      return `<tfoot><tr style="border-top:2px solid var(--border);font-weight:700">
        <td style="padding-top:8px">Totales <span style="font-weight:400;color:var(--text3)">(${historial.length})</span></td>
        <td class="font-mono" style="text-align:right;padding-top:8px">${UI.money(tm,sym)}</td>
        <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--blue)">${UI.money(tb,sym)}</td>
        <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--green)">${UI.money(td,sym)}</td>
        <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--red)">${UI.money(tg,sym)}</td>
        <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--amber);font-weight:700">${UI.money(tv,sym)}</td>
        <td class="font-mono" style="text-align:right;padding-top:8px;font-weight:700;color:${tn>=0?'var(--green)':'var(--red)'}">${UI.money(tn,sym)}</td>
        <td colspan="2"></td>
      </tr></tfoot>`;
    })() : '';

    content.innerHTML = `

      <!-- Stats -->
      <div class="stats-row">
        <div class="stat-card">
          <div class="stat-label">Mesas</div>
          <div class="stat-value">${UI.money(totalMesas, sym)}</div>
          <div class="stat-sub">${mesas.length} cobro${mesas.length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Barra</div>
          <div class="stat-value" style="color:var(--blue)">${UI.money(totalBar, sym)}</div>
          <div class="stat-sub">${bar.reduce((s,b)=>s+b.qty,0)} items</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Delivery</div>
          <div class="stat-value" style="color:var(--green)">${UI.money(totalDelivery, sym)}</div>
          <div class="stat-sub">${dvList.length} pedido${dvList.length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Total ventas</div>
          <div class="stat-value" style="color:var(--amber)">${UI.money(totalGen, sym)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Gastos</div>
          <div class="stat-value" style="color:var(--red)">${UI.money(totalGastos, sym)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Neto</div>
          <div class="stat-value" style="color:${totalNeto>=0?'var(--green)':'var(--red)'}">${UI.money(totalNeto, sym)}</div>
        </div>
        ${cierreHtml}
      </div>

      <!-- Historial de Cierres -->
      <div class="card" style="margin-bottom:14px">
        <div class="card-header">
          <div class="card-title">📋 Historial de Cierres</div>
          <span class="badge" style="background:var(--bg3);color:var(--text2);border:1px solid var(--border)">
            ${historial.length} cierre${historial.length !== 1 ? 's' : ''}
          </span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr>
              <th>Fecha</th>
              <th style="text-align:right">Mesas</th>
              <th style="text-align:right">Barra</th>
              <th style="text-align:right">Delivery</th>
              <th style="text-align:right">Gastos</th>
              <th style="text-align:right">Total</th>
              <th style="text-align:right">Neto</th>
              <th style="text-align:right">Diferencia</th>
              <th>Estado</th>
            </tr></thead>
            <tbody>${histFilas}</tbody>
            ${histTotales}
          </table>
        </div>
      </div>

      <!-- Detalle -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start">

        <!-- BARRA agrupado -->
        <div class="card">
          <div class="card-header">
            <div class="card-title">Barra</div>
            <span class="badge" style="background:var(--blue);color:#fff">${UI.money(totalBar, sym)}</span>
          </div>
          <div class="table-wrap" style="max-height:380px;overflow-y:auto">
            <table>
              <thead><tr><th style="position:sticky;top:0;z-index:1">Producto</th><th style="text-align:center;position:sticky;top:0;z-index:1">Qty</th><th style="text-align:right;position:sticky;top:0;z-index:1">P.Unit</th><th style="text-align:right;position:sticky;top:0;z-index:1">Subtotal</th></tr></thead>
              <tbody>
                ${bar.length === 0
                  ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin ventas de barra</td></tr>'
                  : bar.map(b => `<tr>
                      <td>${b.producto_nombre}</td>
                      <td class="font-mono" style="text-align:center">${b.qty}</td>
                      <td class="font-mono" style="text-align:right;color:var(--text2)">${UI.money(b.precio, sym)}</td>
                      <td class="font-mono" style="text-align:right;color:var(--blue);font-weight:700">${UI.money(b.subtotal, sym)}</td>
                    </tr>`).join('')}
              </tbody>
              ${bar.length > 0 ? `<tfoot><tr style="border-top:2px solid var(--border)">
                <td colspan="3" style="padding-top:8px;font-weight:700">Total Barra</td>
                <td class="font-mono" style="text-align:right;font-weight:700;color:var(--blue);padding-top:8px">${UI.money(totalBar, sym)}</td>
              </tr></tfoot>` : ''}
            </table>
          </div>
        </div>

        <!-- MESAS -->
        <div class="card">
          <div class="card-header">
            <div class="card-title">Mesas cobradas</div>
            <span class="badge badge-amber">${UI.money(totalMesas, sym)}</span>
          </div>
          <div class="table-wrap" style="max-height:380px;overflow-y:auto">
            <table>
              <thead><tr><th style="position:sticky;top:0;z-index:1">Mesa</th><th style="position:sticky;top:0;z-index:1">Hora</th><th style="position:sticky;top:0;z-index:1">Pago</th><th style="text-align:right;position:sticky;top:0;z-index:1">Total</th></tr></thead>
              <tbody>
                ${mesas.length === 0
                  ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin cobros de mesas</td></tr>'
                  : mesas.map(m => `<tr>
                      <td>${m.mesa}</td>
                      <td class="text-muted">${UI.fmtTime(m.cerrada_at)}</td>
                      <td><span class="badge badge-green">${m.forma_pago || '—'}</span></td>
                      <td class="font-mono" style="color:var(--amber);font-weight:700;text-align:right">${UI.money(m.total, sym)}</td>
                    </tr>`).join('')}
              </tbody>
              ${mesas.length > 0 ? `<tfoot><tr style="border-top:2px solid var(--border)">
                <td colspan="3" style="padding-top:8px;font-weight:700">Total Mesas</td>
                <td class="font-mono" style="text-align:right;font-weight:700;color:var(--amber);padding-top:8px">${UI.money(totalMesas, sym)}</td>
              </tr></tfoot>` : ''}
            </table>
          </div>
        </div>

        <!-- DELIVERY -->
        <div class="card" style="grid-column:1/-1">
          <div class="card-header">
            <div class="card-title">🛵 Delivery</div>
            <span class="badge" style="background:var(--green);color:#fff">${UI.money(totalDelivery, sym)}</span>
          </div>
          <div class="table-wrap" style="max-height:380px;overflow-y:auto">
            <table>
              <thead><tr><th style="position:sticky;top:0;z-index:1">#</th><th style="position:sticky;top:0;z-index:1">Cliente</th><th style="position:sticky;top:0;z-index:1">Entrega</th><th style="position:sticky;top:0;z-index:1">Hora cobro</th><th style="position:sticky;top:0;z-index:1">Pago</th><th style="text-align:right;position:sticky;top:0;z-index:1">Total</th></tr></thead>
              <tbody>
                ${dvList.length === 0
                  ? '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:24px">Sin deliveries entregados</td></tr>'
                  : dvList.map(d => `<tr>
                      <td class="text-muted">#${d.id}</td>
                      <td style="font-weight:600">${d.nombre}</td>
                      <td class="text-muted">${d.hora_entrega || '—'}</td>
                      <td class="text-muted">${UI.fmtTime(d.entregado_at)}</td>
                      <td><span class="badge badge-green">${d.forma_pago || '—'}</span></td>
                      <td class="font-mono" style="color:var(--green);font-weight:700;text-align:right">${UI.money(d.total, sym)}</td>
                    </tr>`).join('')}
              </tbody>
              ${dvList.length > 0 ? `<tfoot><tr style="border-top:2px solid var(--border)">
                <td colspan="5" style="padding-top:8px;font-weight:700">Total Delivery</td>
                <td class="font-mono" style="text-align:right;font-weight:700;color:var(--green);padding-top:8px">${UI.money(totalDelivery, sym)}</td>
              </tr></tfoot>` : ''}
            </table>
          </div>
        </div>

      </div>`;

    Pages.reporte._desde = desde;
    Pages.reporte._hasta = hasta;

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${e.message}</p></div>`;
  }
};

/* ── Imprimir ──────────────────────────────────────────────── */
Pages.reporte._print = function() {
  const desde = Pages.reporte._desde || new Date().toLocaleDateString('sv');
  const hasta = Pages.reporte._hasta || desde;
  printWindow(`/print/reporte?desde=${desde}&hasta=${hasta}`);
};

Pages.reporte._desde = null;
Pages.reporte._hasta = null;
