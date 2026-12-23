/* pages/caja.js */
Pages.caja = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const sym     = App.config().moneda || '$';

  hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.caja()">${UI.icons.reload}</button>`;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [res, barVentas] = await Promise.all([
      // sin fecha: el servidor devuelve la ventana EXACTA del turno abierto (la que cierra)
      API.get('/api/resumen'),
      API.get('/api/bar/ventas')
    ]);


    // las fichas anuladas se listan (tachadas) pero no suman
    const barVigentes   = barVentas.filter(v => !v.anulada_at);
    const totalBar      = barVigentes.reduce((s, v) => s + parseFloat(v.precio || 0), 0);
    Pages.caja._fichas  = barVentas;
    const totalMesas    = (res.detalle || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDelivery = (res.detalle_delivery || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDia      = totalMesas + totalBar + totalDelivery;
    Pages.caja._detalle = res.detalle || [];

    // Si no hay apertura para hoy, mostrar pantalla de abrir turno
    if (App.cajaSinApertura()) {
      const rol        = App.user()?.rol;
      const puedeAbrir = ['admin','caja','owner'].includes(rol);
      content.innerHTML = `
        <div class="empty-state" style="padding-top:80px">
          <div style="font-size:56px;margin-bottom:12px">🔒</div>
          ${Pages.caja._bannerConteo(sym)}
          <h3 style="margin-bottom:8px">Turno sin abrir</h3>
          ${puedeAbrir
            ? `<p style="color:var(--text3);margin-bottom:24px">Abrí el turno para comenzar a operar.</p>
               <button class="btn btn-primary" onclick="App.abrirCaja()">Abrir Turno</button>`
            : `<p style="color:var(--text3)">El cajero aún no abrió el turno del día.</p>`}
        </div>`;
      return;
    }

    // Si hay un cierre activo, mostrar estado cerrado
    const cierre = App.cajaCierre();
    if (cierre) {
      App.setCajaAbierta(false);
      const c            = cierre;
      const rol          = App.user()?.rol;
      const puedeReabrir = rol === 'admin' || rol === 'caja' || rol === 'owner';
      const fechaHora    = c.created_at ? (UI.corteDe(c.created_at) ? `automáticamente a ${UI.fmtHasta(c.created_at)}` : UI.fmtDateTime(c.created_at)) : c.fecha;
      content.innerHTML = `
        <div class="empty-state" style="padding-top:60px">
          <div class="empty-icon" style="font-size:48px">🔒</div>
          <h3 style="color:var(--green);margin-bottom:6px">Caja cerrada</h3>
          <p style="color:var(--text2);margin-bottom:4px">Cerrada: <strong>${fechaHora}</strong></p>
          ${c.veces_reabierto ? `<p style="color:var(--amber);font-size:12px;margin-bottom:4px">Reabierto ${c.veces_reabierto} ${c.veces_reabierto === 1 ? 'vez' : 'veces'}: este cierre incluye todo el turno.</p>` : ''}
          <p style="color:var(--text3);margin-bottom:8px">Un solo cierre por jornada: para seguir operando en esta jornada, reabrí este cierre.</p>
          <p style="color:var(--text2);margin-bottom:16px">
            Ventas: <strong>${UI.money(c.total_ventas, sym)}</strong> &nbsp;|&nbsp;
            Gastos: <strong>${UI.money(c.total_gastos, sym)}</strong> &nbsp;|&nbsp;
            ${Pages.caja._difTexto(c, sym)}
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="btn btn-primary" onclick="App.navigate('reporte')">Ver Reporte del día</button>
            ${puedeReabrir ? `<button class="btn btn-ghost" onclick="Pages.caja._reabrir(${c.id})">Reabrir Caja</button>` : ''}
            <span data-imp-caja="cierre:${c.id}" style="display:contents"></span>
          </div>
        </div>`;
      Pages.caja._botonImprimir();
      return;
    }

    const v = res.ventana || {};
    const esTurno = v.tipo === 'turno';
    content.innerHTML = `
      ${Pages.caja._bannerConteo(sym)}
      <div class="text-muted text-sm" style="margin-bottom:8px" title="Lo que se muestra es lo que va a cerrar el cierre de caja">
        ${esTurno ? `Turno de la jornada del ${String(v.jornada).split('-').reverse().join('/')} · desde ${UI.fmtDateTime(v.desde)} hasta ahora`
                  : `Jornada del ${String(res.fecha).split('-').reverse().join('/')}`}
      </div>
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
          <div class="stat-sub">${barVigentes.length} item${barVigentes.length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Delivery</div>
          <div class="stat-value" style="color:var(--green)">${UI.money(totalDelivery, sym)}</div>
          <div class="stat-sub">${(res.detalle_delivery||[]).length} pedido${(res.detalle_delivery||[]).length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${esTurno ? 'Total del turno' : 'Total de la jornada'}</div>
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
                    : (res.detalle||[]).map(d => {
                        const fp2  = d.forma_pago2 && d.monto_pago2 > 0;
                        const badge = fp2
                          ? `<span class="badge badge-green">${d.forma_pago}</span> <span style="color:var(--text3);font-size:11px">+</span> <span class="badge badge-green">${d.forma_pago2}</span>`
                          : `<span class="badge badge-green">${d.forma_pago || '—'}</span>`;
                        // «Anular» solo si la mesa original sigue abierta (con el saldo cobrado el servidor igual responde 409)
                        const anular = d.parcial_de && d.parcial_abierta && Pages.caja._puedeAnularParcial()
                          ? ` <button class="btn btn-ghost btn-sm caja-anular-parcial" data-parcial="${d.id}" title="Anular este cobro parcial: los productos vuelven a la mesa"
                                onclick="event.stopPropagation(); Pages.caja._anularParcial(${d.id})">Anular</button>` : '';
                        return `<tr style="cursor:pointer" title="Clic para editar pago"
                                     onclick="Pages.caja._editPago(${d.id},'${sym}')">
                          <td class="td-nombre">${UI.fmt.esc(d.mesa)}${anular}</td>
                          <td class="text-muted">${UI.fmtTime(d.cerrada_at)}</td>
                          <td>${badge}</td>
                          <td class="font-mono" style="color:var(--amber);font-weight:700;text-align:right">${UI.money(d.total, sym)}${d.descuento_pct != null
                            ? `<div class="desc-pct-fila">-${UI.money(d.descuento, sym)} (${String(d.descuento_pct).replace('.', ',')}%)</div>` : ''}</td>
                        </tr>`;
                      }).join('')}
                </tbody>
              </table>
            </div>
            ${res.parciales_anulados && res.parciales_anulados.cantidad ? `<div class="caja-parciales-anulados" id="caja-parciales-anulados"
                 style="padding:8px 14px 12px;font-size:12px;color:var(--amber)" title="Cobros parciales anulados: no suman (detalle en el log)">
                 Parciales anulados: ${res.parciales_anulados.cantidad} (${UI.money(res.parciales_anulados.total, sym)}) — no suman</div>` : ''}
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
                        <td class="td-nombre" style="font-weight:600">${UI.fmt.esc(d.mesa)}</td>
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
                <button class="btn btn-ghost btn-sm" onclick="printWindow('/print/bar-resumen')">${UI.icons.print} Detalle</button>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Hora</th><th>Producto</th><th>Medio</th><th>Operario</th><th style="text-align:right">Precio</th><th></th></tr></thead>
                <tbody>
                  ${barVentas.length === 0
                    ? '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:24px">Sin ventas de bar</td></tr>'
                    : barVentas.map(v => Pages.caja._filaFicha(v, sym)).join('')}
                </tbody>
              </table>
            </div>
          </div>

        </div>

        <!-- Cierre -->
        <div class="card caja-sticky" style="position:sticky;top:14px">
          <div class="card-header"><div class="card-title">Cierre de Caja</div></div>
          ${Pages.caja._avisoSinCerrar()}
          <div id="cc-turno" style="font-size:12px;color:var(--text3);margin-bottom:10px">Cargando turno…</div>
          <div class="form-group"><label>Efectivo contado</label>
            <input class="form-control" id="cc-ef" type="number" step="0.01" min="0" placeholder="Contá el efectivo de la caja">
          </div>
          <div id="cc-medios"></div>
          <div class="form-group"><label>Observaciones</label>
            <textarea class="form-control" id="cc-obs" rows="2"></textarea>
          </div>
          <button class="btn btn-primary w-full" style="justify-content:center"
            onclick="Pages.caja._cerrar()">Cerrar Caja y Backup</button>
          <div data-imp-caja="apertura" style="text-align:center"></div>
        </div>

      </div>`;
    Pages.caja._cargarPrevio(sym);
    Pages.caja._botonImprimir();

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

Pages.caja._editPago = function(id, sym) {
  const detalleArr = Pages.caja._detalle || [];
  const d = detalleArr.find(x => x.id === id);
  if (!d) return;

  const split0 = !!(d.forma_pago2 && parseFloat(d.monto_pago2 || 0) > 0);
  const m2_0   = parseFloat(d.monto_pago2 || 0);
  const m1_0   = d.total - m2_0;
  // Formas de pago activas + las que esta orden ya tenía (aunque hoy estén desactivadas)
  const yaTenia = [d.forma_pago, split0 ? d.forma_pago2 : ''].filter(Boolean);
  const opts = (sel) => UI.mediosOptions(sel, yaTenia);
  const activos = UI.mediosActivos();
  const puedeDividir = split0 || activos.length + yaTenia.filter(m => !activos.includes(m)).length >= 2;
  const m2def = d.forma_pago2 || activos.find(m => m !== (d.forma_pago || activos[0])) || activos[0];

  const tot = d.total;
  // valores iniciales al activar split: mitad/mitad redondeado
  const _halfA = split0 ? m1_0.toFixed(2) : (Math.floor(tot / 2 * 100) / 100).toFixed(2);
  const _halfB = split0 ? m2_0.toFixed(2) : (tot - Math.floor(tot / 2 * 100) / 100).toFixed(2);

  UI.modal({
    title: `${UI.fmt.esc(d.mesa)} — Modificar pago`,
    size: 'modal-sm',
    body: `
      <p style="color:var(--text3);margin-bottom:16px">
        Total: <strong>${UI.money(tot, sym)}</strong>&nbsp;&nbsp;${UI.fmtTime(d.cerrada_at)}
      </p>
      <div id="ep-single" style="${split0?'display:none':''}">
        <div class="form-group">
          <label>Método de pago</label>
          <select class="form-control" id="ep-m1">${opts(d.forma_pago||activos[0])}</select>
        </div>
      </div>
      <div id="ep-splitrow" style="${split0?'display:flex;flex-direction:column;gap:8px':'display:none'}">
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Método 1</label>
          <select class="form-control" id="ep-m1b">${opts(d.forma_pago||activos[0])}</select>
        </div>
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Monto método 1</label>
          <input class="form-control font-mono" type="number" step="0.01" id="ep-mm1"
                 value="${_halfA}"
                 oninput="(function(v){var r=Math.max(0,${tot}-parseFloat(v||0));document.getElementById('ep-mm2').value=r.toFixed(2);document.getElementById('ep-resto').textContent=r<=0?'':'Resta: ${sym}'+r.toLocaleString('es-AR')})(this.value)">
        </div>
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Método 2</label>
          <select class="form-control" id="ep-m2">${opts(m2def)}</select>
        </div>
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Monto método 2</label>
          <input class="form-control font-mono" type="number" step="0.01" id="ep-mm2"
                 value="${_halfB}"
                 oninput="(function(v){var r=Math.max(0,${tot}-parseFloat(v||0));document.getElementById('ep-mm1').value=r.toFixed(2);document.getElementById('ep-resto').textContent=r<=0?'':'Resta: ${sym}'+r.toLocaleString('es-AR')})(this.value)">
        </div>
        <div id="ep-resto" style="font-size:11px;color:var(--text3);text-align:right;min-height:14px"></div>
      </div>
      <div style="display:${puedeDividir ? 'flex' : 'none'};align-items:center;gap:8px;margin-top:14px">
        <input type="checkbox" id="ep-chk" ${split0?'checked':''}
          onchange="(function(on){
            document.getElementById('ep-single').style.display=on?'none':'';
            var sr=document.getElementById('ep-splitrow');
            sr.style.cssText=on?'display:flex;flex-direction:column;gap:8px':'display:none';
            if(on){
              document.getElementById('ep-m1b').value=document.getElementById('ep-m1').value;
              var half=Math.floor(${tot}/2*100)/100;
              document.getElementById('ep-mm1').value=half.toFixed(2);
              document.getElementById('ep-mm2').value=(${tot}-half).toFixed(2);
              document.getElementById('ep-mm1').focus();
            }
          })(this.checked)">
        <label for="ep-chk" style="margin:0;cursor:pointer;color:var(--text2);font-size:14px">Pago dividido (dos métodos)</label>
      </div>`,
    footer: `
      <button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
      <button class="btn btn-primary" onclick="Pages.caja._guardarPago(${d.id},${d.total})">Guardar</button>`
  });
};

Pages.caja._guardarPago = async function(id, total) {
  const split = document.getElementById('ep-chk')?.checked;
  let   fp1, fp2 = '', mp2 = 0;
  if (split) {
    fp1 = document.getElementById('ep-m1b')?.value || 'efectivo';
    fp2 = document.getElementById('ep-m2')?.value  || '';
    mp2 = parseFloat(document.getElementById('ep-mm2')?.value || 0);
    if (mp2 <= 0 || mp2 >= total) {
      UI.toast('El segundo monto debe ser mayor a 0 y menor al total', 'error'); return;
    }
    if (fp1 === fp2) {
      UI.toast('Los dos métodos deben ser diferentes', 'error'); return;
    }
  } else {
    fp1 = document.getElementById('ep-m1')?.value || 'efectivo';
  }
  try {
    await API.put(`/api/ordenes/${id}/pago`, { forma_pago: fp1, forma_pago2: fp2, monto_pago2: mp2 });
    UI.closeAllModals();
    UI.toast('Pago actualizado');
    Pages.caja();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.caja._reabrir = function(cid) {
  UI.modal({
    title: '¿Reabrir la caja?', size: 'modal-sm',
    body: `<p style="color:var(--text2);line-height:1.5">Este cierre queda como <b>Reemplazado</b>: no se borra (se ve en el
             historial con su efectivo y su diferencia) pero deja de contar.</p>
           <p style="color:var(--text3);font-size:12px;line-height:1.5;margin:8px 0 12px">Al volver a cerrar, el cierre nuevo incluye
             <b>todo el turno</b> desde el inicio (mismo fondo inicial): contá otra vez todo el efectivo de la caja.</p>
           <div class="form-group"><label>Motivo (opcional)</label>
             <input class="form-control" id="reab-motivo" maxlength="300" placeholder="Ej.: cerré por error, entró una mesa tarde">
           </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.caja._confirmarReabrir(${cid})">Reabrir caja</button>`
  });
  setTimeout(() => document.getElementById('reab-motivo')?.focus(), 100);
};

Pages.caja._confirmarReabrir = async function(cid) {
  const motivo = String(document.getElementById('reab-motivo')?.value || '').trim();
  UI.closeAllModals();
  try {
    await API.del(`/api/cierre/${cid}`, { motivo });
    App.setCajaAbierta(true);
    await App.checkCaja();
    UI.toast('Caja reabierta');
    Pages.caja._imprimir('reapertura', cid);
  } catch(e) {
    UI.toast(e.message, 'error', 6000);     // jornada terminada o turno posterior: mensaje del servidor
    await App.checkCaja();
  }
  Pages.caja();
};

/* ── Impresos de caja (1.0.21): apertura, reapertura y cierre ──────────────────
   Se piden DESPUÉS de la operación, que ya quedó hecha: si la impresora falla se avisa con el
   motivo y «Reintentar». Con la impresión apagada (Configuración) o sin impresora, el servidor
   responde impreso:false y acá no se muestra nada. */
Pages.caja._IMP = {
  apertura:   { que: 'la apertura',   hecho: 'El turno ya quedó abierto.' },
  reapertura: { que: 'la reapertura', hecho: 'La caja ya quedó reabierta.' },
  cierre:     { que: 'el cierre',     hecho: 'El cierre ya quedó guardado.' },
};
/* «No se pudo imprimir…» con el motivo y Reintentar (también lo usa el resumen del Reporte). */
Pages.caja._avisoImpresion = function(e, que, hecho, reintentar) {
  const ov = UI.modal({
    title: `No se pudo imprimir ${que}`, size: 'modal-sm', cierre: 'fuera',
    body: `<p style="color:var(--text2);line-height:1.5">${hecho}</p>
               <p style="color:var(--amber);line-height:1.5;margin-top:8px" data-imp="motivo">${UI.fmt.esc(UI.errImpresion(e, que))}</p>`,
    footer: `<button class="btn btn-ghost" data-imp="cerrar">Cerrar</button>
                 <button class="btn btn-primary" data-imp="reintentar">Reintentar</button>`
  });
  ov.querySelector('[data-imp="cerrar"]').onclick = () => UI.closeModal(ov);
  ov.querySelector('[data-imp="reintentar"]').onclick = () => { UI.closeModal(ov); reintentar(); };
};
Pages.caja._imprimir = function(tipo, id, manual) {
  const { que, hecho } = Pages.caja._IMP[tipo];
  const p = (async () => {
    try {
      const r = await API.post('/api/caja/imprimir', id ? { tipo, id } : { tipo });
      if (manual && r.impreso) UI.toast(`Se imprimió ${que}`, 'ok');
    } catch(e) {
      Pages.caja._avisoImpresion(e, que, hecho, () => Pages.caja._imprimir(tipo, id, true));
    }
  })();
  Pages.caja._impEnCurso = p;
  return p.then(() => Pages.caja._botonImprimir());
};

/* Botón Reimprimir en cada [data-imp-caja] de la pantalla ("apertura" o "cierre:<id>"). Queda vacío si la
   impresión de caja está apagada o no hay impresora. Espera al impreso en curso, para decir si salió. */
Pages.caja._botonImprimir = async function() {
  await Pages.caja._impEnCurso;
  for (const el of document.querySelectorAll('[data-imp-caja]')) {
    const [tipo, id] = el.dataset.impCaja.split(':');
    let r;
    try { r = await API.get('/api/caja/impresion' + (id ? `?cierre=${id}` : '')); } catch { continue; }
    if (!r.activa) { el.innerHTML = ''; continue; }
    const verbo = r.impreso_at ? 'Reimprimir' : 'Imprimir';
    el.innerHTML = `<button class="btn btn-ghost btn-sm"${tipo === 'apertura' ? ' style="margin-top:10px"' : ''} title="${r.impreso_at ? `Impreso: ${UI.fmtDateTime(r.impreso_at)}` : 'Todavía no se imprimió'}">${UI.icons.print} ${verbo} ${tipo}</button>`;
    el.firstElementChild.onclick = e => { e.currentTarget.disabled = true; Pages.caja._imprimir(tipo, id ? +id : null, true); };
  }
};

/* Texto de la diferencia de un cierre: v2 = solo efectivo; v1 = calculo anterior. */
Pages.caja._difTexto = function(c, sym) {
  if ((c.version_calculo || 1) < 2) return `Diferencia (cálculo anterior): <strong>${UI.money(c.diferencia, sym)}</strong>`;
  if (c.conteo_estado === 'pendiente') return `Efectivo: <strong>Pendiente de conteo</strong>`;
  if (c.efectivo_no_contado) return `Efectivo: <strong>Sin contar</strong>`;
  const d = parseFloat(c.diferencia || 0);
  const tarde = c.conteo_estado === 'contado_tarde' ? ' (contado tarde)' : '';
  return d === 0 ? `Efectivo: <strong>sin diferencia</strong>${tarde}`
    : `${d < 0 ? 'Faltante' : 'Sobrante'} de efectivo: <strong>${UI.money(Math.abs(d), sym)}</strong>${tarde}`;
};

/* Estado de un cierre automatico para mostrar ('' si es un cierre comun) */
Pages.caja._estadoAuto = function(c) {
  if (!c || !c.cierre_automatico) return '';
  return { pendiente: 'Cierre automático · Pendiente de conteo', contado_tarde: 'Cierre automático · Contado tarde',
           sin_contar: 'Cierre automático · Sin contar' }[c.conteo_estado] || 'Cierre automático';
};

/* ── Cierre automatico por corte: conteo posterior del efectivo ─────────────── */
Pages.caja._bannerConteo = function(sym) {
  const l = (App.conteosPendientes && App.conteosPendientes()) || [];
  const puede = ['admin','caja','owner'].includes(App.user()?.rol);
  return l.map(c => `<div class="card" style="border-left:3px solid var(--amber);margin-bottom:12px;padding:10px 14px;text-align:left">
      <div style="color:var(--amber);font-weight:700">Cierre automático de la jornada del ${String(c.fecha).split('-').reverse().join('/')}: efectivo pendiente de conteo</div>
      <div style="color:var(--text2);font-size:12px;margin-top:4px">Se cerró sola a la hora de corte (${c.corte_txt}). Efectivo esperado: <b>${UI.money(c.efectivo_esperado, sym)}</b>.</div>
      ${c.aviso ? `<div style="color:var(--amber);font-size:12px;margin-top:4px">${UI.fmt.esc(c.aviso)}.</div>` : ''}
      ${puede ? `<button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="Pages.caja._conteoPendiente(App.conteosPendientes().find(x => x.id === ${c.id}))">Cargar el conteo</button>` : ''}
    </div>`).join('');
};

Pages.caja._conteoPendiente = function(c) {
  if (!c) return;
  const sym = App.config().moneda || '$';
  const j = String(c.fecha).split('-').reverse().join('/');
  Pages.caja._pendConteo = null;
  UI.closeAllModals();
  UI.modal({
    title: 'Cierre automático: efectivo pendiente de conteo', size: 'modal-sm',
    body: `<p style="color:var(--text2);line-height:1.5;margin-bottom:8px">La caja de la jornada del <b>${j}</b> se cerró automáticamente
             a la hora de corte (${c.corte_txt}). El cierre incluye las ventas hasta el corte.</p>
           ${c.aviso ? `<p style="color:var(--amber);font-size:12px;margin-bottom:8px">${UI.fmt.esc(c.aviso)}.</p>` : ''}
           <p style="margin-bottom:8px">Efectivo esperado: <b>${UI.money(c.efectivo_esperado, sym)}</b></p>
           <p style="color:var(--amber);font-weight:600;margin-bottom:8px" id="cp-aviso">Cargalo solo si el cajón no se tocó desde el cierre.</p>
           <div class="form-group"><label>Efectivo contado</label>
             <input class="form-control font-mono" id="cp-ef" type="number" step="0.01" min="0"></div>
           <p style="color:var(--text3);font-size:12px">Se resuelve una sola vez: queda como <b>Contado tarde</b> (con tu usuario y la hora) o <b>Sin contar</b>.</p>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Más tarde</button>
             <button class="btn btn-ghost" onclick="Pages.caja._noSePuedeContar(${c.id})">No se puede contar</button>
             <button class="btn btn-primary" onclick="Pages.caja._cargarConteo(${c.id})">Cargar conteo</button>`
  });
  setTimeout(() => document.getElementById('cp-ef')?.focus(), 100);
};

Pages.caja._cargarConteo = function(cid) {
  const raw = String(document.getElementById('cp-ef')?.value || '').trim();
  const ef = parseFloat(raw);
  if (raw === '' || isNaN(ef) || ef < 0) { UI.toast('Cargá el efectivo contado (o elegí "No se puede contar")', 'error'); return; }
  Pages.caja._pendConteo = { efectivo: ef };
  return Pages.caja._enviarConteo(cid);
};

Pages.caja._noSePuedeContar = function(cid) {
  UI.confirm('El efectivo de este cierre queda <b>Sin contar</b> de forma definitiva. ¿Confirmás?', () => {
    Pages.caja._pendConteo = { no_se_puede_contar: true };
    Pages.caja._enviarConteo(cid);
  });
};

/* Mismo flujo que el cierre: un 409 con diferencia pide confirmar ESE monto. */
Pages.caja._enviarConteo = async function(cid) {
  const sym = App.config().moneda || '$';
  const body = Pages.caja._pendConteo;
  if (!body) return;
  try {
    const r = await API.post(`/api/cierre/${cid}/conteo`, body);
    Pages.caja._pendConteo = null;
    UI.closeAllModals();
    const d = parseFloat(r.diferencia || 0);
    UI.toast(r.conteo_estado === 'sin_contar' ? 'El cierre quedó Sin contar'
      : d === 0 ? 'Conteo cargado: sin diferencia'
      : `Conteo cargado. ${d < 0 ? 'Faltante' : 'Sobrante'} de efectivo: ${UI.money(Math.abs(d), sym)}`, 'ok', 4000);
    Pages.caja._imprimir('cierre', cid);
    await App.checkCaja();
    if (App.page && App.page() === 'caja') Pages.caja();          // saca el aviso de la pantalla
  } catch(e) {
    if (e.status === 409 && e.data && e.data.requiere === 'diferencia') return Pages.caja._confirmarDiferencia(e.data, cid);
    UI.toast(e.message, 'error', 6000);
    await App.checkCaja();
  }
};

const _fh = s => s ? `${s.slice(8,10)}/${s.slice(5,7)} ${s.slice(11,16)}` : '';

/* Lo que el sistema sabe del turno: ventana y cobros por medio ("según el sistema"). */
/* Aviso de jornada anterior sin cerrar (turno de hoy abierto) */
Pages.caja._avisoSinCerrar = function() {
  const v = App.cajaTurnoVencido && App.cajaTurnoVencido();
  if (v) {
    const j = String(v.fecha || '').split('-').reverse().join('/');
    return `<div style="color:var(--amber);font-size:12px;margin-bottom:10px">⚠ Este cierre es de la jornada del ${j}, que ya terminó:
              cuenta hasta el corte. Lo vendido después va a la jornada nueva.
              <div style="margin-top:6px"><button class="btn btn-ghost btn-sm" onclick="App.abrirCaja()">Abrir el turno de hoy sin cerrarla</button></div></div>`;
  }
  const j = App.jornadaSinCerrar && App.jornadaSinCerrar();
  return j ? `<div style="color:var(--amber);font-size:12px;margin-bottom:10px">⚠ La jornada del ${j.split('-').reverse().join('/')} quedó sin cerrar: sus ventas no tienen cierre.</div>` : '';
};

/* Fila de una ficha de barra: el medio se puede cambiar y la ficha anular mientras
   la jornada no tenga cierre vigente ni haya pasado el corte (v.editable, del servidor). */
Pages.caja._filaFicha = function(v, sym) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const medio = v.medio || 'efectivo';
  const medios = UI.mediosActivos().slice();
  if (!medios.includes(medio)) medios.unshift(medio);
  if (v.anulada_at) {
    return `<tr style="opacity:.5" title="Anulada por ${esc(v.anulada_por)}: ${esc(v.anulada_motivo)}">
      <td class="text-muted">${UI.fmtTime(v.created_at)}</td><td class="td-nombre"><s>${esc(v.producto_nombre)}</s></td>
      <td style="font-size:11px">${UI.medioNombre(medio)}</td><td class="text-muted" style="font-size:11px">${esc(v.usuario_nombre) || '—'}</td>
      <td class="font-mono" style="text-align:right"><s>${UI.money(v.precio, sym)}</s></td>
      <td style="font-size:10px;color:var(--red)">Anulada</td></tr>`;
  }
  const celdaMedio = v.editable
    ? `<select class="form-control" style="height:26px;padding:0 4px;font-size:11px;width:auto" id="fm-${v.id}"
         onchange="Pages.caja._cambiarMedioFicha(${v.id}, this.value)">
         ${medios.map(m => `<option value="${m}"${m === medio ? ' selected' : ''}>${UI.medioNombre(m)}</option>`).join('')}</select>`
    : UI.medioNombre(medio);
  return `<tr>
    <td class="text-muted">${UI.fmtTime(v.created_at)}</td>
    <td class="td-nombre">${esc(v.producto_nombre)}</td>
    <td style="font-size:11px">${celdaMedio}</td>
    <td class="text-muted" style="font-size:11px">${esc(v.usuario_nombre) || '—'}</td>
    <td class="font-mono" style="color:var(--blue);font-weight:700;text-align:right">${UI.money(v.precio, sym)}</td>
    <td>${v.editable ? `<button class="btn btn-ghost btn-sm" style="padding:0 6px;font-size:11px" title="Anular esta ficha"
         onclick="Pages.caja._anularFicha(${v.id})">Anular</button>` : ''}</td>
  </tr>`;
};

Pages.caja._cambiarMedioFicha = async function(id, medio) {
  try {
    await API.put(`/api/bar/ventas/${id}/medio`, { medio_pago: medio });
    UI.toast(`Ficha #${id}: ${UI.medioNombre(medio)}`, 'success');
  } catch(e) { UI.toast(e.message, 'error'); }
  Pages.caja();                                  // recalcula totales y el previo del cierre
};

Pages.caja._anularFicha = function(id) {
  const f = (Pages.caja._fichas || []).find(x => x.id === id) || {};
  const sym = App.config().moneda || '$';
  UI.modal({
    title: 'Anular ficha de barra', size: 'modal-sm',
    body: `<p style="color:var(--text2);margin-bottom:10px">Ficha #${id}: ${UI.fmt.esc(f.producto_nombre || '')} — ${UI.money(f.precio, sym)}.
             Deja de contar en los totales y en el cierre; queda registrada en el log.</p>
           <div class="form-group"><label>Motivo *</label><input class="form-control" id="anf-motivo" maxlength="300"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver</button>
             <button class="btn btn-danger" onclick="Pages.caja._confirmarAnularFicha(${id})">Anular ficha</button>`,
  });
};

Pages.caja._confirmarAnularFicha = async function(id) {
  const motivo = String(document.getElementById('anf-motivo')?.value || '').trim();
  if (!motivo) return UI.toast('Indicá el motivo', 'warn');
  try {
    await API.post(`/api/bar/ventas/${id}/anular`, { motivo });
    UI.closeAllModals();
    UI.toast(`Ficha #${id} anulada`, 'success');
    Pages.caja();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.caja._cargarPrevio = async function(sym) {
  const box = document.getElementById('cc-turno'), med = document.getElementById('cc-medios');
  if (!box) return;
  try {
    const p = await API.get('/api/cierre/previo');
    Pages.caja._previo = p;
    box.innerHTML = `Jornada del <b>${p.fecha.split('-').reverse().join('/')}</b>, ventas desde ${_fh(p.desde)}`
      + (p.cruza_dias && !p.cortado_en_fin_jornada ? `<div style="color:var(--amber);margin-top:4px">⚠ El turno cruza la medianoche: el cierre incluye las ventas desde ${_fh(p.desde)}.</div>` : '')
      + (p.cortado_en_fin_jornada ? `<div style="color:var(--amber);margin-top:4px">⚠ La jornada del ${p.fecha.split('-').reverse().join('/').slice(0, 5)} fue hasta las ${String(p.corte_at || '').slice(11, 16)} del ${String(p.corte_at || '').slice(8, 10)}/${String(p.corte_at || '').slice(5, 7)} (hora de corte): el cierre incluye las ventas hasta el corte. Lo cobrado después es de la jornada siguiente.</div>` : '')
      + (p.fondo_inicial > 0 ? `<div style="margin-top:4px">Fondo inicial: <b>${UI.money(p.fondo_inicial, sym)}</b></div>` : '')
      + Pages.caja._avisoDeliveries(p.deliveries_pendientes, sym);
    Pages.caja._mostrarEsperado(p, sym);
    med.innerHTML = (p.medios_mostrar || []).map(m => `
      <div class="form-group"><label>${UI.medioNombre(m)} <span style="font-weight:400;color:var(--text3)">según el sistema</span></label>
        <input class="form-control font-mono" id="cc-sis-${m}" readonly tabindex="-1" style="opacity:.8" value="${UI.money(p.cobrado[m], sym)}">
        ${m === 'transferencia' && p.qr_como_transferencia > 0
          ? `<div style="font-size:11px;color:var(--text3);margin-top:3px">Incluye ${UI.money(p.qr_como_transferencia, sym)} de cobros QR anteriores.</div>` : ''}
        ${(p.barra || {})[m] > 0
          ? `<div style="font-size:11px;color:var(--text3);margin-top:3px">Incluye ${UI.money(p.barra[m], sym)} de barra.</div>` : ''}
      </div>`).join('');
  } catch(e) { box.textContent = e.message; }
};

/* Efectivo esperado arriba de «Efectivo contado» (1.0.21): solo si el servidor manda mostrar_esperado
   (Configuración › Cierre de caja). Sin eso no se agrega nada: el cierre sigue a ciegas. */
Pages.caja._mostrarEsperado = function(p, sym) {
  document.getElementById('cc-esperado')?.remove();
  if (!p.mostrar_esperado) return;
  const cobrado = (p.cobrado || {}).efectivo || 0, barra = (p.barra || {}).efectivo || 0;
  document.getElementById('cc-ef')?.closest('.form-group').insertAdjacentHTML('beforebegin', `
    <div id="cc-esperado" style="margin-bottom:12px;padding:10px 12px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius)">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px 10px;flex-wrap:wrap">
        <span style="font-size:13px;color:var(--text2)">Efectivo esperado</span>
        <b class="font-mono" style="font-size:16px;color:var(--text)">${UI.money(p.efectivo_esperado, sym)}</b>
      </div>
      <div style="font-size:11px;color:var(--text3);margin-top:4px;line-height:1.4">Fondo ${UI.money(p.fondo_inicial, sym)} + efectivo cobrado ${UI.money(cobrado, sym)}${barra > 0 ? ` (incluye ${UI.money(barra, sym)} de barra)` : ''}</div>
    </div>`);
};

Pages.caja._cerrar = async function() {
  const raw = String(document.getElementById('cc-ef').value || '').trim();
  const obs = document.getElementById('cc-obs').value;
  const sym = App.config().moneda || '$';

  // Mesas con consumo sin cobrar: no se cierra (las abiertas sin productos no cuentan)
  try {
    const pend = await API.get('/api/cierre/mesas-abiertas');
    if (pend.length > 0) return Pages.caja._mesasAbiertas(pend);
  } catch(e) { UI.toast(e.message, 'error'); return; }

  // Efectivo vacío NO es cero: hay que confirmar que no se contó.
  if (raw === '') {
    Pages.caja._pend = { no_conte: true, observaciones: obs };
    UI.modal({
      title: 'Falta el efectivo contado', size: 'modal-sm', cierre: 'fuera',
      body: `<p style="color:var(--text2);line-height:1.5">No cargaste el efectivo contado. Vacío <b>no</b> se toma como cero.</p>
             <p style="color:var(--text3);font-size:12px;line-height:1.5;margin-top:8px">Si cerrás igual, el cierre queda marcado
             como <b>Sin contar</b> (sin diferencia calculada).</p>`,
      footer: `<button class="btn btn-primary" onclick="UI.closeModal(this);document.getElementById('cc-ef')?.focus()">Cargar el efectivo</button>
               <button class="btn btn-ghost" onclick="Pages.caja._enviarCierre()">No conté el efectivo: cerrar igual</button>`
    });
    return;
  }
  const ef = parseFloat(raw);
  if (isNaN(ef) || ef < 0) { UI.toast('Efectivo contado inválido', 'error'); return; }
  Pages.caja._pend = { efectivo: ef, observaciones: obs };
  UI.confirm(`¿Cerrar la caja ahora?<br>Se creará un backup. Los datos quedan disponibles en Reporte.`, () => Pages.caja._enviarCierre());
};

/* Envía el cierre pendiente. Un 409 con diferencia pide confirmar ESE monto; si mientras
   tanto entró otro cobro, el servidor vuelve a preguntar con el monto nuevo. */
Pages.caja._enviarCierre = async function() {
  const sym  = App.config().moneda || '$';
  const body = Pages.caja._pend;
  if (!body) return;
  try {
    const res = await API.post('/api/cierre', body);
    Pages.caja._pend = null;
    UI.closeAllModals();
    App.setCajaAbierta(false);
    await App.checkCaja();
    const d = parseFloat(res.diferencia || 0);
    const dp = res.deliveries_pendientes;
    if (dp && dp.cantidad > 0)
      setTimeout(() => UI.toast(`Quedaron ${dp.cantidad} delivery${dp.cantidad === 1 ? '' : 's'} sin entregar (${UI.money(dp.total, sym)}): `
        + `se cobran al entregarlos, en la jornada en que se entreguen.`, 'warn', 6000), 600);
    UI.toast(res.no_contado ? 'Caja cerrada (efectivo sin contar)'
      : d === 0 ? 'Caja cerrada sin diferencia'
      : `Caja cerrada. ${d < 0 ? 'Faltante' : 'Sobrante'} de efectivo: ${UI.money(Math.abs(d), sym)}`, 'ok', 4000);
    Pages.caja._imprimir('cierre', res.id);
    Pages.caja();
  } catch(e) {
    if (e.status === 409 && e.data && e.data.requiere === 'diferencia') return Pages.caja._confirmarDiferencia(e.data);
    if (e.status === 409 && e.data && e.data.requiere === 'mesas_abiertas') return Pages.caja._mesasAbiertas(e.data.mesas || []);
    UI.toast(e.message, 'error');
  }
};

/* Aviso informativo (no bloquea): deliveries cargados y sin entregar al cerrar. */
Pages.caja._avisoDeliveries = function(dp, sym) {
  if (!dp || !(dp.cantidad > 0)) return '';
  return `<div id="cc-deliveries" style="color:var(--amber);margin-top:4px">ℹ Hay ${dp.cantidad} delivery${dp.cantidad === 1 ? '' : 's'} sin entregar `
    + `(${UI.money(dp.total, sym)}). No entran en este cierre: se cobran al entregarlos. Podés cerrar igual.</div>`;
};

/* Antiguedad legible de una mesa abierta (minutos) */
Pages.caja._antiguedad = function(min) {
  min = Math.max(0, parseInt(min || 0, 10));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return `${h} h${m ? ` ${m} min` : ''}`;
};

/* Lista de mesas con consumo sin cobrar que bloquean el cierre: Cobrar / Anular con motivo */
Pages.caja._mesasAbiertas = function(pend) {
  const sym = App.config().moneda || '$';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  Pages.caja._pendMesas = pend;
  const total = pend.reduce((s, m) => s + parseFloat(m.importe || 0), 0);
  UI.closeAllModals();
  UI.modal({
    title: 'No se puede cerrar la caja', size: 'modal-md', cierre: 'fuera',
    body: `<p style="color:var(--text2);margin-bottom:10px">Hay <strong>${pend.length} mesa${pend.length > 1 ? 's' : ''} con consumo sin cobrar</strong>
             (${UI.money(total, sym)}). Cobralas o anulalas con motivo; las mesas abiertas sin productos no cuentan.</p>
           <table style="width:100%;font-size:13px" id="cc-mesas-abiertas">
             <thead><tr><th style="text-align:left">Mesa</th><th style="text-align:right">Importe</th><th style="text-align:right">Abierta hace</th><th></th></tr></thead>
             <tbody>${pend.map(m => `<tr>
               <td style="padding:4px 0;font-weight:600">${esc(m.mesa)}</td>
               <td class="font-mono" style="text-align:right">${UI.money(m.importe, sym)}</td>
               <td style="text-align:right;color:var(--text3)">${Pages.caja._antiguedad(m.minutos)}</td>
               <td style="text-align:right;white-space:nowrap">
                 <button class="btn btn-primary btn-sm" onclick="Pages.caja._cobrarMesa(${m.mesa_id}, ${m.orden_id})">Cobrar</button>
                 <button class="btn btn-ghost btn-sm" onclick="Pages.caja._anularMesa(${m.orden_id})">Anular</button></td>
             </tr>`).join('')}</tbody>
           </table>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver</button>`
  });
};

Pages.caja._cobrarMesa = async function(mesaId, ordenId) {
  UI.closeAllModals();
  await App.navigate('mesas');
  Pages.pedido(mesaId, ordenId);
};

Pages.caja._anularMesa = function(ordenId) {
  const sym = App.config().moneda || '$';
  const m = (Pages.caja._pendMesas || []).find(x => x.orden_id === ordenId) || {};
  UI.closeAllModals();
  UI.modal({
    title: 'Anular mesa', size: 'modal-sm',
    body: `<p style="color:var(--text2);margin-bottom:10px">${UI.fmt.esc(m.mesa || '')} — ${UI.money(m.importe, sym)}, abierta hace ${Pages.caja._antiguedad(m.minutos)}.
             La mesa se cierra sin cobrar: no cuenta en las ventas, queda registrada con el motivo y el dueño la ve en el historial.</p>
           <div class="form-group"><label>Motivo *</label><input class="form-control" id="anm-motivo" maxlength="300"
             placeholder="Ej.: se fueron sin pagar, mesa cargada por error"></div>`,
    footer: `<button class="btn btn-ghost" onclick="Pages.caja._mesasAbiertas(Pages.caja._pendMesas || [])">Volver</button>
             <button class="btn btn-danger" onclick="Pages.caja._confirmarAnularMesa(${ordenId})">Anular mesa</button>`
  });
  setTimeout(() => document.getElementById('anm-motivo')?.focus(), 100);
};

Pages.caja._confirmarAnularMesa = async function(ordenId) {
  const motivo = String(document.getElementById('anm-motivo')?.value || '').trim();
  if (!motivo) return UI.toast('Indicá el motivo', 'warn');
  try {
    await API.post(`/api/ordenes/${ordenId}/anular`, { motivo });
    UI.toast('Mesa anulada', 'success');
    const pend = await API.get('/api/cierre/mesas-abiertas');
    if (pend.length) Pages.caja._mesasAbiertas(pend);
    else { UI.closeAllModals(); UI.toast('No quedan mesas con consumo: ya podés cerrar la caja', 'success'); }
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.caja._confirmarDiferencia = function(r, conteoId) {
  const sym = App.config().moneda || '$';
  const c = r.calculo || {}, falt = r.tipo === 'faltante', monto = UI.money(Math.abs(r.diferencia), sym);
  const fila = (t, v, fuerte) => `<tr><td style="padding:3px 0;${fuerte ? 'font-weight:700' : 'color:var(--text2)'}">${t}</td>
    <td class="font-mono" style="text-align:right;${fuerte ? 'font-weight:700' : ''}">${v}</td></tr>`;
  const enviar = conteoId ? `Pages.caja._enviarConteo(${conteoId})` : 'Pages.caja._enviarCierre()';
  if (conteoId) Pages.caja._pendConteo = { ...Pages.caja._pendConteo, confirmar_diferencia: r.diferencia };
  else Pages.caja._pend = { ...Pages.caja._pend, confirmar_diferencia: r.diferencia };
  // el conteo posterior no trae el desglose: efectivo cobrado = esperado - fondo
  const desglose = c.cobrado
    ? `${fila('+ Efectivo cobrado (mesas y delivery)', UI.money(((c.cobrado || {}).efectivo || 0) - ((c.barra || {}).efectivo || 0), sym))}
       ${fila('+ Barra cobrada en efectivo', UI.money((c.barra || {}).efectivo, sym))}`
    : fila('+ Efectivo cobrado (mesas, delivery y barra)', UI.money(parseFloat(c.efectivo_esperado || 0) - parseFloat(c.fondo_inicial || 0), sym));
  UI.closeAllModals();
  UI.modal({
    title: falt ? `Faltante de efectivo: ${monto}` : `Sobrante de efectivo: ${monto}`, size: 'modal-sm', cierre: 'fuera',
    body: `<p style="color:${falt ? 'var(--red)' : 'var(--amber)'};font-weight:600;margin-bottom:10px">
             ${falt ? `En la caja hay ${monto} MENOS de lo esperado.` : `En la caja hay ${monto} MÁS de lo esperado.`}</p>
           <table style="width:100%;font-size:13px">
             ${fila('Fondo inicial', UI.money(c.fondo_inicial, sym))}
             ${desglose}
             ${fila('= Efectivo esperado', UI.money(c.efectivo_esperado, sym), true)}
             ${fila('Efectivo contado', UI.money(r.efectivo_contado, sym), true)}
           </table>
           ${c.gastos > 0 ? `<p style="color:var(--text3);font-size:12px;margin-top:8px">Gastos del turno: ${UI.money(c.gastos, sym)} (los pagan los dueños, no salen de la caja).</p>` : ''}
           <p style="color:var(--text3);font-size:12px;margin-top:10px">Ventas desde ${_fh(c.desde)} hasta ${UI.corteDe(c.hasta) ? UI.fmtHasta(c.hasta) : _fh(c.hasta)}. Volvé a contar antes de confirmar.</p>
           ${conteoId ? '<p style="color:var(--amber);font-size:12px;margin-top:6px">Cargalo solo si el cajón no se tocó desde el cierre.</p>' : ''}`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver a contar</button>
             <button class="btn ${falt ? 'btn-danger' : 'btn-primary'}" onclick="${enviar}">${conteoId ? 'Guardar conteo' : 'Cerrar'} con ${falt ? 'faltante' : 'sobrante'} de ${monto}</button>`
  });
};

/* ── Anular un cobro parcial (los productos vuelven a la mesa, que sigue abierta) ── */
Pages.caja._puedeAnularParcial = () => ['caja', 'admin', 'owner'].includes((App.user() || {}).rol);

Pages.caja._anularParcial = function(id) {
  const sym = App.config().moneda || '$';
  const d = (Pages.caja._detalle || []).find(x => x.id === id) || {};
  const ov = UI.modal({
    title: 'Anular cobro parcial', size: 'modal-sm',
    body: `<p style="color:var(--text2);margin-bottom:10px;line-height:1.5"><b>${UI.fmt.esc(d.mesa || '')}</b> — ${UI.money(d.total, sym)} (${UI.fmt.esc(UI.medioNombre(d.forma_pago || ''))}).</p>
           <p class="anp-aviso" style="color:var(--text2);margin-bottom:10px;line-height:1.5">Los productos de este parcial <b>vuelven a la mesa</b>, que sigue abierta,
             y el cobro deja de contar en la caja (queda en «Parciales anulados» con el motivo).
             Si la mesa ya se cobró completa, no se puede anular.</p>
           <div class="form-group" style="margin-bottom:0"><label for="anp-motivo">Motivo *</label><input class="form-control" id="anp-motivo" maxlength="300"
             placeholder="Ej.: se cobró a la persona equivocada" aria-describedby="anp-motivo-error">
             <div class="anp-motivo-error" id="anp-motivo-error" role="alert" style="display:none;color:var(--red);font-size:12px;margin-top:4px">Indicá el motivo</div></div>`,
    footer: `<button class="btn btn-ghost" data-anp="volver">Volver</button>
             <button class="btn btn-danger" data-anp="anular">Anular parcial</button>`
  });
  ov.querySelector('[data-anp="volver"]').onclick = () => UI.closeModal(ov);
  ov.querySelector('#anp-motivo').oninput = () => { ov.querySelector('#anp-motivo-error').style.display = 'none'; };
  ov.querySelector('[data-anp="anular"]').onclick = async e => {
    const motivo = String(ov.querySelector('#anp-motivo').value || '').trim();
    // aviso debajo del campo (no un toast: en el celular el toast tapaba el campo del modal)
    const errMot = ov.querySelector('#anp-motivo-error');
    if (!motivo) { errMot.style.display = ''; ov.querySelector('#anp-motivo').focus(); return; }
    errMot.style.display = 'none';
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const r = await API.post(`/api/ordenes/${id}/anular-parcial`, { motivo });
      UI.closeModal(ov);
      UI.toast(`${r.etiqueta} anulado: los productos volvieron a la mesa`, 'success', 3500);
      Pages.caja();
    } catch (err) {
      btn.disabled = false;
      UI.toast(err.message, 'error', 5000);
      if (err.status === 409) Pages.caja();      // ya anulado / saldo cobrado: refrescar la lista
    }
  };
  setTimeout(() => ov.querySelector('#anp-motivo')?.focus(), 100);
};
