/* pages/caja.js */
Pages.caja = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const sym     = App.config().moneda || '$';
  const hoy     = new Date().toLocaleDateString('sv');

  hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.caja()">${UI.icons.reload}</button>`;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [res, barVentas] = await Promise.all([
      API.get(`/api/resumen?fecha=${hoy}`),
      API.get(`/api/bar/ventas?fecha=${hoy}`)
    ]);

    const ppMap = {};
    for (const pp of (res.por_forma_pago || [])) ppMap[pp.forma_pago] = pp.total;

    const totalBar      = barVentas.reduce((s, v) => s + parseFloat(v.precio || 0), 0);
    const totalMesas    = (res.detalle || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDelivery = (res.detalle_delivery || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDia      = totalMesas + totalBar + totalDelivery;

    // Si ya hay un cierre para hoy, mostrar estado cerrado
    if (res.cierre) {
      App.setCajaAbierta(false);   // sincronizar estado local inmediatamente
      const c          = res.cierre;
      const rol        = App.user().rol;
      const puedeReabrir = rol === 'admin' || rol === 'caja';
      content.innerHTML = `
        <div class="empty-state" style="padding-top:60px">
          <div class="empty-icon" style="font-size:48px">🔒</div>
          <h3 style="color:var(--green);margin-bottom:6px">Caja cerrada</h3>
          <p style="color:var(--text2);margin-bottom:4px">Fecha: <strong>${c.fecha}</strong></p>
          <p style="color:var(--text2);margin-bottom:16px">
            Ventas: <strong>${UI.money(c.total_ventas, sym)}</strong> &nbsp;|&nbsp;
            Gastos: <strong>${UI.money(c.total_gastos, sym)}</strong> &nbsp;|&nbsp;
            Diferencia: <strong>${UI.money(c.diferencia, sym)}</strong>
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="btn btn-primary" onclick="App.navigate('reporte')">Ver Reporte del día</button>
            ${puedeReabrir ? `<button class="btn btn-ghost" onclick="Pages.caja._reabrir('${c.fecha}')">Reabrir Caja</button>` : ''}
          </div>
        </div>`;
      return;
    }

    content.innerHTML = `
      <!-- Stats -->
      <div class="stats-row">
        <div class="stat-card">
          <div class="stat-label">Mesas</div>
          <div class="stat-value">${UI.money(totalMesas, sym)}</div>
          <div class="stat-sub">${(res.detalle||[]).length} cobro${(res.detalle||[]).length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Barra</div>
          <div class="stat-value" style="color:var(--blue)">${UI.money(totalBar, sym)}</div>
          <div class="stat-sub">${barVentas.length} item${barVentas.length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Delivery</div>
          <div class="stat-value" style="color:var(--green)">${UI.money(totalDelivery, sym)}</div>
          <div class="stat-sub">${(res.detalle_delivery||[]).length} pedido${(res.detalle_delivery||[]).length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Total del día</div>
          <div class="stat-value" style="color:var(--amber)">${UI.money(totalDia, sym)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Gastos</div>
          <div class="stat-value" style="color:var(--red)">${UI.money(res.total_gastos, sym)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Neto</div>
          <div class="stat-value" style="color:${(totalDia - res.total_gastos) >= 0 ? 'var(--green)' : 'var(--red)'}">
            ${UI.money(totalDia - res.total_gastos, sym)}
          </div>
        </div>
      </div>

      <!-- Cuerpo principal + Cierre -->
      <div class="caja-layout" style="display:grid;grid-template-columns:1fr 300px;gap:14px;align-items:start">

        <!-- Columna izquierda: tablas -->
        <div style="display:flex;flex-direction:column;gap:14px">

          <!-- Mesas -->
          <div class="card">
            <div class="card-header">
              <div class="card-title">Mesas cobradas</div>
              <span class="badge badge-amber">${UI.money(totalMesas, sym)}</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Mesa</th><th>Hora</th><th>Pago</th><th style="text-align:right">Total</th></tr></thead>
                <tbody>
                  ${(res.detalle||[]).length === 0
                    ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin movimientos</td></tr>'
                    : (res.detalle||[]).map(d => `<tr>
                        <td>${d.mesa}</td>
                        <td class="text-muted">${UI.fmtTime(d.cerrada_at)}</td>
                        <td><span class="badge badge-green">${d.forma_pago || '—'}</span></td>
                        <td class="font-mono" style="color:var(--amber);font-weight:700;text-align:right">${UI.money(d.total, sym)}</td>
                      </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Delivery -->
          <div class="card">
            <div class="card-header">
              <div class="card-title">🛵 Delivery</div>
              <span class="badge" style="background:var(--green);color:#fff">${UI.money(totalDelivery, sym)}</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>#</th><th>Cliente</th><th>Entrega</th><th>Hora cobro</th><th>Pago</th><th style="text-align:right">Total</th></tr></thead>
                <tbody>
                  ${(res.detalle_delivery||[]).length === 0
                    ? '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:24px">Sin deliveries entregados</td></tr>'
                    : (res.detalle_delivery||[]).map(d => `<tr>
                        <td class="text-muted">#${d.id}</td>
                        <td style="font-weight:600">${d.mesa}</td>
                        <td class="text-muted">${d.hora_entrega || '—'}</td>
                        <td class="text-muted">${UI.fmtTime(d.cerrada_at)}</td>
                        <td><span class="badge badge-green">${d.forma_pago || '—'}</span></td>
                        <td class="font-mono" style="color:var(--green);font-weight:700;text-align:right">${UI.money(d.total, sym)}</td>
                      </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Bar -->
          <div class="card">
            <div class="card-header">
              <div class="card-title">Barra</div>
              <div style="display:flex;gap:6px;align-items:center">
                <span class="badge" style="background:var(--blue);color:#fff">${UI.money(totalBar, sym)}</span>
                <button class="btn btn-ghost btn-sm" onclick="printWindow('/print/bar-resumen?fecha=${hoy}')">${UI.icons.print} Detalle</button>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Hora</th><th>Producto</th><th>Operario</th><th style="text-align:right">Precio</th></tr></thead>
                <tbody>
                  ${barVentas.length === 0
                    ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin ventas de bar</td></tr>'
                    : barVentas.map(v => `<tr>
                        <td class="text-muted">${UI.fmtTime(v.created_at)}</td>
                        <td>${v.producto_nombre}</td>
                        <td class="text-muted" style="font-size:11px">${v.usuario_nombre || '—'}</td>
                        <td class="font-mono" style="color:var(--blue);font-weight:700;text-align:right">${UI.money(v.precio, sym)}</td>
                      </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

        </div>

        <!-- Cierre -->
        <div class="card caja-sticky" style="position:sticky;top:14px">
          <div class="card-header"><div class="card-title">Cierre de Caja</div></div>
          <div class="form-group"><label>Efectivo contado</label>
            <input class="form-control" id="cc-ef" type="number" step="0.01" placeholder="0.00">
          </div>
          <div class="form-group"><label>Tarjeta</label>
            <input class="form-control" id="cc-tar" type="number" step="0.01" placeholder="0.00">
          </div>
          <div class="form-group"><label>Transferencia</label>
            <input class="form-control" id="cc-tra" type="number" step="0.01" placeholder="0.00">
          </div>
          <div class="form-group"><label>Observaciones</label>
            <textarea class="form-control" id="cc-obs" rows="2"></textarea>
          </div>
          <button class="btn btn-primary w-full" style="justify-content:center"
            onclick="Pages.caja._cerrar('${hoy}')">Cerrar Caja y Backup</button>
        </div>

      </div>`;

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${e.message}</p></div>`;
  }
};

Pages.caja._reabrir = function(fecha) {
  UI.confirm(`¿Reabrir la caja del ${fecha}? El cierre anterior se conserva y al volver a cerrar se registrará un nuevo turno.`, async () => {
    try {
      await API.del(`/api/cierre/${fecha}`);
      App.setCajaAbierta(true);
      UI.toast('Caja reabierta');
      Pages.caja();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

Pages.caja._cerrar = async function(fecha) {
  const ef  = parseFloat(document.getElementById('cc-ef').value)  || 0;
  const tar = parseFloat(document.getElementById('cc-tar').value) || 0;
  const tra = parseFloat(document.getElementById('cc-tra').value) || 0;
  const obs = document.getElementById('cc-obs').value;
  const sym = App.config().moneda || '$';

  try {
    const mesas = await API.get('/api/mesas');
    const ocupadas = mesas.filter(m => m.orden_id);
    if (ocupadas.length > 0) {
      const nombres = ocupadas.map(m => m.nombre).join(', ');
      UI.modal({
        title: 'No se puede cerrar la caja', size: 'modal-sm',
        body: `<p style="color:var(--text2);margin-bottom:10px">Hay <strong>${ocupadas.length} mesa${ocupadas.length>1?'s':''} ocupada${ocupadas.length>1?'s':''}</strong>:</p>
               <p style="color:var(--amber);font-weight:600">${nombres}</p>
               <p style="color:var(--text3);font-size:12px;margin-top:10px">Cerrá o cobrá todas las mesas antes de cerrar la caja.</p>`,
        footer: `<button class="btn btn-primary" onclick="UI.closeModal(this)">Entendido</button>`
      });
      return;
    }
  } catch(e) { UI.toast(e.message, 'error'); return; }

  UI.confirm(`¿Cerrar caja del ${fecha}?<br>Se creará un backup. Los datos quedan disponibles en Reporte.`, async () => {
    try {
      const res = await API.post('/api/cierre', { fecha, efectivo: ef, tarjeta: tar, transferencia: tra, observaciones: obs });
      App.setCajaAbierta(false);
      UI.toast(`Caja cerrada. Diferencia: ${UI.money(res.diferencia, sym)}`);
      Pages.caja();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};
