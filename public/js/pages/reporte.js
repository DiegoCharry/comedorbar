/* pages/reporte.js */

/* ── Entrada principal ─────────────────────────────────────── */
Pages.reporte = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  // Fechas = JORNADAS (la de hoy la decide el servidor: a las 02:00 sigue siendo la de ayer)
  const hoy     = App.jornada();
  const mes1    = hoy.slice(0, 8) + '01';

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
    <button class="btn btn-primary btn-sm" onclick="Pages.reporte._print()">${UI.icons.print} Imprimir</button>
    <button class="btn btn-ghost btn-sm" id="rep-resumen" title="Resumen corto, directo a la impresora de caja"
      onclick="Pages.reporte._imprimirResumen()">${UI.icons.print} <span><span class="rep-imp">Imprimir </span><span class="rep-res">resumen</span></span></button>`;
  hdrAct.classList.add('hdr-reporte');

  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;
  Pages.reporte._load();
};

/* ── Helpers ───────────────────────────────────────────────── */
const _fpCfg = {
  efectivo:      { color: 'var(--green)',  icon: '💵' },
  tarjeta:       { color: 'var(--blue)',   icon: '💳' },
  transferencia: { color: 'var(--amber)',  icon: '🏦' },
  qr:            { color: '#8b5cf6',       icon: '📱' },
};

/* ── Carga de datos ────────────────────────────────────────── */
Pages.reporte._load = async function() {
  const content = document.getElementById('content');
  const sym     = App.config().moneda || '$';

  const desde = document.getElementById('rep-desde')?.value || App.jornada();
  const hasta = document.getElementById('rep-hasta')?.value || desde;

  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [rep, historial] = await Promise.all([
      API.get(`/api/reporte?desde=${desde}&hasta=${hasta}`),
      API.get(`/api/cierres/historial?desde=${desde}&hasta=${hasta}`)
    ]);

    const { mesas, bar, delivery, total_mesas, total_bar, total_delivery,
            total, total_gastos, cierre, por_forma_pago, por_dia, top_productos } = rep;
    const esRango       = desde !== hasta;
    const totalBar      = parseFloat(total_bar      || 0);
    const totalMesas    = parseFloat(total_mesas    || 0);
    const totalDelivery = parseFloat(total_delivery || 0);
    const totalGen      = parseFloat(total          || 0);
    const totalGastos   = parseFloat(total_gastos   || 0);
    const totalNeto     = totalGen - totalGastos;
    // Fichas de barra anuladas del período: control para el dueño (no suman en nada)
    const anuladasTxt = fa => fa && fa.cantidad
      ? `Fichas anuladas: ${fa.cantidad} (${UI.money(fa.total, sym)})` : '';
    const anuladasRep = anuladasTxt(rep.fichas_anuladas);
    const mesasAnTxt = ma => ma && ma.cantidad ? `Mesas anuladas: ${ma.cantidad} (${UI.money(ma.total, sym)})` : '';
    const mesasAnRep = mesasAnTxt(rep.mesas_anuladas);
    const parcAnTxt = pa => pa && pa.cantidad ? `Parciales anulados: ${pa.cantidad} (${UI.money(pa.total, sym)})` : '';
    const delivCanTxt = dc => dc && dc.cantidad ? `Deliveries cancelados: ${dc.cantidad} (${UI.money(dc.total, sym)})` : '';
    const delivCanRep = delivCanTxt(rep.deliveries_cancelados);
    const cantAnul = [rep.fichas_anuladas, rep.mesas_anuladas, rep.parciales_anulados, rep.deliveries_cancelados]
      .reduce((s, x) => s + ((x && x.cantidad) || 0), 0);
    const dvList        = delivery || [];
    const cantCobros    = mesas.length + dvList.length;
    // Ticket promedio POR VISITA: los cobros parciales de una mesa son una sola visita
    const parcialesRep  = rep.parciales_mesas || 0;
    const cantVisitas   = (rep.visitas_mesas ?? mesas.length) + dvList.length;
    const ticketProm    = cantVisitas > 0 ? totalGen / cantVisitas : 0;

    /* ── Tarjeta de cierre / estado (solo 1 día) ── */
    let cierreHtml = '';
    if (!esRango) {
      cierreHtml = cierre
        ? `<div class="stat-card" style="border-left:3px solid var(--green)">
             <div class="stat-label">Cierre registrado</div>
             <div class="stat-value" style="color:var(--green);font-size:15px">${cierre.fecha}</div>
             ${cierre.cierre_automatico ? `<div class="stat-sub" style="color:var(--amber)" id="rep-cierre-auto">Cierre automático (corte)</div>` : ''}
             <div class="stat-sub">${cierre.conteo_estado === 'pendiente' ? 'Efectivo: Pendiente de conteo'
               : cierre.efectivo_no_contado ? 'Efectivo: Sin contar'
               : `${(cierre.version_calculo || 1) >= 2 ? 'Dif. efectivo' : 'Dif. (cálculo anterior)'}: ${UI.money(cierre.diferencia, sym)}${cierre.conteo_estado === 'contado_tarde' ? ' (contado tarde)' : ''}`}</div>
             ${cierre.veces_reabierto ? `<div class="stat-sub" style="color:var(--amber)">Reabierto ${cierre.veces_reabierto} ${cierre.veces_reabierto === 1 ? 'vez' : 'veces'}</div>` : ''}
             ${anuladasRep ? `<div class="stat-sub" style="color:var(--amber)" id="rep-anuladas-cierre">${anuladasRep}</div>` : ''}
             ${mesasAnRep ? `<div class="stat-sub" style="color:var(--amber)" id="rep-mesas-anuladas">${mesasAnRep}</div>` : ''}
             ${delivCanRep ? `<div class="stat-sub" style="color:var(--amber)" id="rep-deliv-cancelados">${delivCanRep}</div>` : ''}
           </div>`
        : `<div class="stat-card" style="border-left:3px solid var(--amber)">
             <div class="stat-label">Estado</div>
             <div class="stat-value" style="color:var(--amber);font-size:15px">Sin cierre</div>
             ${anuladasRep ? `<div class="stat-sub" style="color:var(--amber)">${anuladasRep}</div>` : ''}
             ${mesasAnRep ? `<div class="stat-sub" style="color:var(--amber)">${mesasAnRep}</div>` : ''}
             ${delivCanRep ? `<div class="stat-sub" style="color:var(--amber)">${delivCanRep}</div>` : ''}
           </div>`;
    }

    /* ── Formas de pago ── */
    const fpCards = (por_forma_pago || []).map(fp => {
      const cfg = _fpCfg[fp.forma_pago] || { color: 'var(--text2)', icon: '💰' };
      const label = UI.medioNombre(fp.forma_pago);   // 'qr' historico -> "QR"
      const pct = totalGen > 0 ? Math.round(fp.monto / totalGen * 100) : 0;
      return `<div class="stat-card" style="border-top:3px solid ${cfg.color}">
        <div class="stat-label">${cfg.icon} ${label}</div>
        <div class="stat-value" style="color:${cfg.color}">${UI.money(fp.monto, sym)}</div>
        <div class="stat-sub">${pct}% del total</div>
      </div>`;
    }).join('');

    /* ── Ventas por día (solo rango) ── */
    let porDiaHtml = '';
    if (esRango && (por_dia || []).length > 0) {
      const maxTotal = Math.max(...por_dia.map(d => d.total), 1);
      const filas = por_dia.map(d => {
        const pct = Math.round(d.total / maxTotal * 100);
        const fecha = d.fecha.slice(5); // MM-DD
        return `<tr>
          <td style="white-space:nowrap;font-weight:600">${d.fecha}</td>
          <td class="font-mono" style="text-align:right">${UI.money(d.mesas, sym)}</td>
          <td class="font-mono" style="text-align:right;color:var(--blue)">${UI.money(d.bar, sym)}</td>
          <td class="font-mono" style="text-align:right;color:var(--green)">${UI.money(d.delivery, sym)}</td>
          <td class="font-mono" style="text-align:right;color:var(--amber);font-weight:700">${UI.money(d.total, sym)}</td>
          <td class="text-muted" style="text-align:center;font-size:11px">${d.cant}</td>
          <td style="width:140px;padding:6px 8px">
            <div style="background:var(--bg3);height:12px;border-radius:3px;overflow:hidden">
              <div style="width:${pct}%;background:var(--amber);height:100%;border-radius:3px"></div>
            </div>
          </td>
        </tr>`;
      }).join('');

      // Fila de totales
      const sumM = por_dia.reduce((s,d)=>s+d.mesas,0);
      const sumB = por_dia.reduce((s,d)=>s+d.bar,0);
      const sumD = por_dia.reduce((s,d)=>s+d.delivery,0);
      const sumT = por_dia.reduce((s,d)=>s+d.total,0);
      const sumC = por_dia.reduce((s,d)=>s+d.cant,0);

      porDiaHtml = `
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">📅 Ventas por día</div>
            <span class="badge" style="background:var(--bg3);color:var(--text2);border:1px solid var(--border)">${por_dia.length} día${por_dia.length!==1?'s':''}</span>
          </summary>
          <div class="table-wrap">
            <table>
              <thead><tr>
                <th>Fecha</th>
                <th style="text-align:right">Mesas</th>
                <th style="text-align:right">Barra (mostrador)</th>
                <th style="text-align:right">Delivery</th>
                <th style="text-align:right">Total</th>
                <th style="text-align:center">Cobros</th>
                <th style="min-width:140px"></th>
              </tr></thead>
              <tbody>${filas}</tbody>
              <tfoot><tr style="border-top:2px solid var(--border);font-weight:700">
                <td style="padding-top:8px">Totales</td>
                <td class="font-mono" style="text-align:right;padding-top:8px">${UI.money(sumM,sym)}</td>
                <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--blue)">${UI.money(sumB,sym)}</td>
                <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--green)">${UI.money(sumD,sym)}</td>
                <td class="font-mono" style="text-align:right;padding-top:8px;color:var(--amber)">${UI.money(sumT,sym)}</td>
                <td class="font-mono" style="text-align:center;padding-top:8px;color:var(--text2)">${sumC}</td>
                <td></td>
              </tr></tfoot>
            </table>
          </div>
        </details>`;
    }

    /* ── Top productos ── */
    const topList = top_productos || [];
    const topFilas = topList.length === 0
      ? `<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin ventas en el período</td></tr>`
      : topList.map((p, i) => {
          const pct = topList[0].qty > 0 ? Math.round(p.qty / topList[0].qty * 100) : 0;
          const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i+1}.`;
          // Desglose por formato (porción / media / completa…): se abre tocando la fila
          const pres = p.formatos || [];
          const desg = pres.length ? `<tr class="top-desglose" id="top-desg-${i}" style="display:none"><td></td><td colspan="3">
              ${pres.map(x => `<div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text2);padding:2px 0">
                <span>${UI.fmt.esc(x.nombre)}</span><span class="font-mono">×${x.qty} · ${UI.money(x.subtotal, sym)}</span></div>`).join('')}
            </td></tr>` : '';
          return `<tr ${pres.length ? `style="cursor:pointer" title="Ver por formato"
              onclick="const d=document.getElementById('top-desg-${i}');d.style.display=d.style.display==='none'?'':'none'"` : ''}>
            <td style="width:28px;font-size:13px;text-align:center">${medal}</td>
            <td class="td-nombre">
              <div style="font-size:13px;font-weight:600;margin-bottom:3px">${UI.fmt.esc(p.nombre)}${pres.length ? ` <span class="pres-cant">▾ ${pres.length} formato${pres.length === 1 ? '' : 's'}</span>` : ''}</div>
              <div style="background:var(--bg3);height:4px;border-radius:2px">
                <div style="width:${pct}%;background:var(--amber);height:4px;border-radius:2px"></div>
              </div>
            </td>
            <td class="font-mono" style="text-align:center;color:var(--text2);white-space:nowrap">×${p.qty}</td>
            <td class="font-mono" style="text-align:right;color:var(--amber);font-weight:700;white-space:nowrap">${UI.money(p.subtotal, sym)}</td>
          </tr>${desg}`;
        }).join('');

    /* ── Historial de cierres ── */
    const histFilas = historial.length === 0
      ? `<tr><td colspan="9" style="text-align:center;color:var(--text3);padding:20px">Sin cierres registrados en el período</td></tr>`
      : historial.map((c, i) => {
          const ventas = parseFloat(c.sub_mesas||0) + parseFloat(c.sub_bar||0) + parseFloat(c.sub_delivery||0);
          const neto   = ventas - parseFloat(c.sub_gastos||0);
          const reab   = c.reabierta;
          return `<tr style="cursor:pointer;${reab ? 'opacity:.5' : ''}" title="${reab ? 'Reemplazado: los subtotales son los de su propia ventana (lo que ese cierre contaba). ' : ''}Ver el detalle del cierre" onclick="Pages.reporte._detalleCierre(${i})">
            <td style="font-weight:600;white-space:nowrap">${c.fecha}</td>
            <td class="font-mono" style="text-align:right">${UI.money(c.sub_mesas, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--blue)">${UI.money(c.sub_bar, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--green)">${UI.money(c.sub_delivery, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--red)">${UI.money(c.sub_gastos, sym)}</td>
            <td class="font-mono" style="text-align:right;color:var(--amber);font-weight:700">${UI.money(ventas, sym)}</td>
            <td class="font-mono" style="text-align:right;font-weight:700;color:${neto>=0?'var(--green)':'var(--red)'}">${UI.money(neto, sym)}</td>
            ${c.conteo_estado === 'pendiente'
              ? `<td style="text-align:right;font-size:11px;color:var(--amber)" title="Cierre automático: el efectivo todavía no se contó">Pendiente de conteo</td>`
              : c.efectivo_no_contado
              ? `<td style="text-align:right;font-size:11px;color:var(--amber)" title="Se cerró sin contar el efectivo">Sin contar</td>`
              : `<td class="font-mono" style="text-align:right;font-size:11px;color:var(--text3)"
                title="${(c.version_calculo || 1) >= 2 ? 'Diferencia del efectivo contado contra el esperado' : 'Cálculo anterior: (efectivo + tarjeta + transferencia) − ventas'}">${UI.money(c.diferencia, sym)}
              <div style="font-size:9px">${(c.version_calculo || 1) >= 2 ? 'efectivo' : 'cálc. anterior'}${c.conteo_estado === 'contado_tarde' ? ' · contado tarde' : ''}</div></td>`}
            <td><span class="badge" style="background:${reab?'var(--text3)':'var(--green)'};color:#fff;font-size:10px">
              ${reab ? 'Reemplazado' : 'Cerrado'}</span>
              ${c.cierre_automatico ? `<div class="hist-auto" style="font-size:9px;color:var(--amber);margin-top:2px" title="Se cerró sola a la hora de corte (${UI.fmt.esc(c.corte_txt || '')})">Cierre automático</div>` : ''}
              ${c.conteo_estado === 'contado_tarde' ? `<div style="font-size:9px;color:var(--amber);margin-top:2px" title="Conteo posterior de ${UI.fmt.esc(c.conteo_por || '')} el ${c.conteo_at ? UI.fmtDateTime(c.conteo_at) : ''}">Contado tarde</div>` : ''}
              ${c.aviso ? `<div style="font-size:9px;color:var(--amber);margin-top:2px" title="${UI.fmt.esc(c.aviso)}">Quedaron mesas abiertas</div>` : ''}
              ${!reab && c.veces_reabierto ? `<div style="font-size:9px;color:var(--amber);margin-top:2px">Reabierto ${c.veces_reabierto} ${c.veces_reabierto === 1 ? 'vez' : 'veces'}</div>` : ''}
              ${c.modificado_despues_cierre ? `<div style="font-size:9px;color:var(--amber);margin-top:2px" title="Se usó 'Editar pago' en una venta de esta jornada después de este cierre (ver el log)">Modificado después del cierre</div>` : ''}
              ${mesasAnTxt(c.mesas_anuladas) ? `<div class="hist-mesas-anuladas" style="font-size:9px;color:var(--amber);margin-top:2px" title="Mesas abiertas anuladas con motivo en esta jornada (no suman; detalle en el log)">${mesasAnTxt(c.mesas_anuladas)}</div>` : ''}
              ${parcAnTxt(c.parciales_anulados) ? `<div class="hist-parciales-anulados" style="font-size:9px;color:var(--amber);margin-top:2px" title="Cobros parciales anulados en esta jornada (no suman; detalle en el log)">${parcAnTxt(c.parciales_anulados)}</div>` : ''}
              ${delivCanTxt(c.deliveries_cancelados) ? `<div class="hist-deliv-cancelados" style="font-size:9px;color:var(--amber);margin-top:2px" title="Deliveries cancelados con motivo en esta jornada (no suman; detalle en el log)">${delivCanTxt(c.deliveries_cancelados)}</div>` : ''}
              ${anuladasTxt(c.fichas_anuladas) ? `<div class="hist-anuladas" style="font-size:9px;color:var(--amber);margin-top:2px" title="Fichas de barra anuladas en esta jornada (no suman; motivo en Caja y en el log)">${anuladasTxt(c.fichas_anuladas)}</div>` : ''}</td>
          </tr>`;
        }).join('');

    // Los cierres "Reemplazado" se muestran (auditoria) pero no suman: el dia ya
    // lo cuenta el cierre vigente que lo reemplazo.
    Pages.reporte._hist = historial;
    const histVig = historial.filter(c => !c.reabierta);
    const histTotales = historial.length > 1 ? (() => {
      const tm = histVig.reduce((s,c) => s + parseFloat(c.sub_mesas||0), 0);
      const tb = histVig.reduce((s,c) => s + parseFloat(c.sub_bar||0), 0);
      const td = histVig.reduce((s,c) => s + parseFloat(c.sub_delivery||0), 0);
      const tg = histVig.reduce((s,c) => s + parseFloat(c.sub_gastos||0), 0);
      const tv = tm + tb + td;
      const tn = tv - tg;
      return `<tfoot><tr style="border-top:2px solid var(--border);font-weight:700">
        <td style="padding-top:8px">Totales <span style="font-weight:400;color:var(--text3)">(${histVig.length}${histVig.length !== historial.length ? ` de ${historial.length}, sin reemplazados` : ''})</span></td>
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

      <!-- Totales del período: los mismos importes que «Imprimir resumen» -->
      ${Pages.reporte._totales(rep, sym)}

      <!-- El detalle, en secciones plegadas -->
      <!-- ① Stats principales -->
      <details class="card rep-sec" id="rep-sec-detalle">
      <summary class="card-header"><div class="card-title">📊 Detalle del período</div>
        ${cantAnul ? `<span class="badge badge-amber">${cantAnul} ${cantAnul === 1 ? 'anulación' : 'anulaciones'}</span>` : ''}
        ${esRango ? '' : cierre ? `<span class="badge badge-green">Cerrado</span>` : `<span class="badge badge-amber">Sin cierre</span>`}</summary>
      <div class="stats-row" style="margin:0">
        <div class="stat-card">
          <div class="stat-label">Mesas</div>
          <div class="stat-value">${UI.money(totalMesas, sym)}</div>
          <div class="stat-sub">${mesas.length} cobro${mesas.length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Barra (mostrador)</div>
          <div class="stat-value" style="color:var(--blue)">${UI.money(totalBar, sym)}</div>
          <div class="stat-sub">${bar.reduce((s,b)=>s+b.qty,0)} items</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Delivery</div>
          <div class="stat-value" style="color:var(--green)">${UI.money(totalDelivery, sym)}</div>
          <div class="stat-sub">${dvList.length} pedido${dvList.length !== 1 ? 's' : ''}</div>
          ${delivCanRep ? `<div class="stat-sub" style="color:var(--amber)" id="rep-deliv-cancelados-card" title="No suman en ningún total; motivo en el log">${delivCanRep}</div>` : ''}
        </div>
        <div class="stat-card">
          <div class="stat-label">Total ventas</div>
          <div class="stat-value" style="color:var(--amber)">${UI.money(totalGen, sym)}</div>
          <div class="stat-sub">${cantCobros} cobro${cantCobros!==1?'s':''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Ticket promedio</div>
          <div class="stat-value" style="color:var(--text1)">${UI.money(ticketProm, sym)}</div>
          <div class="stat-sub" id="rep-ticket-prom-sub">por visita${parcialesRep ? ` · incluye ${parcialesRep} parcial${parcialesRep !== 1 ? 'es' : ''}` : ''}</div>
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
        ${rep.parciales_anulados && rep.parciales_anulados.cantidad ? `
        <div class="stat-card" id="rep-parciales-anulados-card" title="Cobros parciales anulados: no suman en ventas (motivo en el log)">
          <div class="stat-label">Parciales anulados</div>
          <div class="stat-value" style="color:var(--amber)">${UI.money(rep.parciales_anulados.total, sym)}</div>
          <div class="stat-sub" id="rep-parciales-anulados">${rep.parciales_anulados.cantidad} parcial${rep.parciales_anulados.cantidad !== 1 ? 'es' : ''} · no suman</div>
        </div>` : ''}
      </div>
      </details>

      <!-- ② Formas de pago -->
      ${fpCards ? `
      <details class="card rep-sec">
        <summary class="card-header"><div class="card-title">💳 Ingresos por forma de pago</div></summary>
        <div class="stats-row" style="margin:0">${fpCards}</div>
      </details>` : ''}

      <!-- ③ Ventas por día (solo rango) -->
      ${porDiaHtml}

      <!-- ④ Historial de cierres -->
      <details class="card rep-sec">
        <summary class="card-header">
          <div class="card-title">📋 Historial de Cierres</div>
          <span class="badge" style="background:var(--bg3);color:var(--text2);border:1px solid var(--border)">
            ${historial.length} cierre${historial.length !== 1 ? 's' : ''}
          </span>
        </summary>
        <div class="table-wrap" style="max-height:420px;overflow-y:auto">
          <table>
            <thead><tr>
              <th>Fecha</th>
              <th style="text-align:right">Mesas</th>
              <th style="text-align:right">Barra (mostrador)</th>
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
      </details>

      <!-- ⑤ Top productos + Barra -->

        <!-- Top 10 productos -->
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">🏆 Top productos</div>
            <span class="badge" style="background:var(--bg3);color:var(--text2);border:1px solid var(--border)">${topList.length}</span>
          </summary>
          <div class="table-wrap" style="max-height:380px;overflow-y:auto">
            <table>
              <thead><tr>
                <th style="width:28px;position:sticky;top:0;z-index:1">#</th>
                <th style="position:sticky;top:0;z-index:1">Producto</th>
                <th style="text-align:center;position:sticky;top:0;z-index:1">Cant.</th>
                <th style="text-align:right;position:sticky;top:0;z-index:1">Total</th>
              </tr></thead>
              <tbody>${topFilas}</tbody>
            </table>
          </div>
        </details>

        <!-- Barra -->
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">🍺 Barra (mostrador)</div>
            <span class="badge" style="background:var(--bg3);color:var(--text2);border:1px solid var(--border)">${bar.reduce((s,b)=>s+b.qty,0)} ítems · ${bar.length} prod.</span>
            <span class="badge" style="background:var(--blue);color:#fff;margin-left:4px">${UI.money(totalBar, sym)}</span>
          </summary>
          <div class="table-wrap" style="max-height:420px;overflow-y:auto">
            <table>
              <thead><tr>
                <th style="position:sticky;top:0;z-index:1">Producto</th>
                <th style="text-align:center;position:sticky;top:0;z-index:1">Qty</th>
                <th style="text-align:right;position:sticky;top:0;z-index:1">P.Unit</th>
                <th style="text-align:right;position:sticky;top:0;z-index:1">Subtotal</th>
              </tr></thead>
              <tbody>
                ${bar.length === 0
                  ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin ventas de barra en el período</td></tr>'
                  : bar.map(b => `<tr>
                      <td class="td-nombre">${UI.fmt.esc(b.producto_nombre)}</td>
                      <td class="font-mono" style="text-align:center;font-weight:700">${b.qty}</td>
                      <td class="font-mono" style="text-align:right;color:var(--text2)">${UI.money(b.precio_prom, sym)}</td>
                      <td class="font-mono" style="text-align:right;color:var(--blue);font-weight:700">${UI.money(b.subtotal, sym)}</td>
                    </tr>`).join('')}
              </tbody>
              ${bar.length > 0 ? `<tfoot><tr style="border-top:2px solid var(--border)">
                <td colspan="3" style="padding-top:8px;font-weight:700">Total Barra (mostrador)</td>
                <td class="font-mono" style="text-align:right;font-weight:700;color:var(--blue);padding-top:8px">${UI.money(totalBar, sym)}</td>
              </tr>${Object.entries(rep.bar_por_medio || {}).sort().map(([m, v]) => `<tr>
                <td colspan="3" style="color:var(--text2);font-size:12px">${UI.medioNombre(m)}</td>
                <td class="font-mono" style="text-align:right;font-size:12px">${UI.money(v, sym)}</td></tr>`).join('')}</tfoot>` : ''}
            </table>
            ${anuladasRep ? `<div id="rep-anuladas" style="padding:8px 4px 0;font-size:12px;color:var(--amber)">${anuladasRep} — no suman en los totales.</div>` : ''}
          </div>
        </details>

      <!-- Ventas por sector (unidades e importe; concilia con el total de ventas) -->
      ${Pages.reporte._porSector(rep.por_sector, sym)}

      <!-- ⑥ Mesas cobradas + Delivery -->
      ${esRango ? `
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">Mesas cobradas</div>
            <span class="badge badge-amber">${UI.money(totalMesas, sym)}</span>
          </summary>
          <div style="padding:20px;text-align:center;color:var(--text3)">
            <div style="font-size:28px;margin-bottom:8px">📋</div>
            <div style="font-size:13px;margin-bottom:4px">${mesas.length} cobro${mesas.length!==1?'s':''} en el período</div>
            <div style="font-size:11px">Seleccioná un día específico para ver el detalle completo</div>
          </div>
        </details>
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">🛵 Delivery</div>
            <span class="badge" style="background:var(--green);color:#fff">${UI.money(totalDelivery, sym)}</span>
          </summary>
          <div style="padding:20px;text-align:center;color:var(--text3)">
            <div style="font-size:28px;margin-bottom:8px">🛵</div>
            <div style="font-size:13px;margin-bottom:4px">${dvList.length} pedido${dvList.length!==1?'s':''} en el período</div>
            <div style="font-size:11px">Seleccioná un día específico para ver el detalle completo</div>
          </div>
        </details>
      ` : `

        <!-- Mesas (detalle solo en vista de 1 día) -->
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">Mesas cobradas</div>
            <span class="badge badge-amber">${UI.money(totalMesas, sym)}</span>
          </summary>
          <div class="table-wrap" style="max-height:420px;overflow-y:auto">
            <table>
              <thead><tr>
                <th style="position:sticky;top:0;z-index:1">Mesa</th>
                <th style="position:sticky;top:0;z-index:1">Hora</th>
                <th style="position:sticky;top:0;z-index:1">Pago</th>
                <th style="text-align:right;position:sticky;top:0;z-index:1">Total</th>
              </tr></thead>
              <tbody>
                ${mesas.length === 0
                  ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin cobros de mesas</td></tr>'
                  : mesas.map(m => {
                      const fp2 = m.forma_pago2 && parseFloat(m.monto_pago2||0) > 0;
                      const badge = fp2
                        ? `<span class="badge badge-green">${m.forma_pago}</span> <span style="font-size:10px;color:var(--text3)">+</span> <span class="badge badge-green">${m.forma_pago2}</span>`
                        : `<span class="badge badge-green">${m.forma_pago || '—'}</span>`;
                      return `<tr>
                        <td class="td-nombre">${UI.fmt.esc(m.mesa)}</td>
                        <td class="text-muted">${UI.fmtTime(m.cerrada_at)}</td>
                        <td>${badge}</td>
                        <td class="font-mono" style="color:var(--amber);font-weight:700;text-align:right">${UI.money(m.total, sym)}${m.descuento_pct != null
                          ? `<div class="desc-pct-fila">-${UI.money(m.descuento, sym)} (${String(m.descuento_pct).replace('.', ',')}%)</div>` : ''}</td>
                      </tr>`;
                    }).join('')}
              </tbody>
              ${mesas.length > 0 ? `<tfoot><tr style="border-top:2px solid var(--border)">
                <td colspan="3" style="padding-top:8px;font-weight:700">Total Mesas</td>
                <td class="font-mono" style="text-align:right;font-weight:700;color:var(--amber);padding-top:8px">${UI.money(totalMesas, sym)}</td>
              </tr></tfoot>` : ''}
            </table>
          </div>
        </details>

        <!-- Delivery (detalle solo en vista de 1 día) -->
        <details class="card rep-sec">
          <summary class="card-header">
            <div class="card-title">🛵 Delivery</div>
            <span class="badge" style="background:var(--green);color:#fff">${UI.money(totalDelivery, sym)}</span>
          </summary>
          <div class="table-wrap" style="max-height:420px;overflow-y:auto">
            <table>
              <thead><tr>
                <th style="position:sticky;top:0;z-index:1">#</th>
                <th style="position:sticky;top:0;z-index:1">Cliente</th>
                <th style="position:sticky;top:0;z-index:1">Hora cobro</th>
                <th style="position:sticky;top:0;z-index:1">Pago</th>
                <th style="text-align:right;position:sticky;top:0;z-index:1">Total</th>
              </tr></thead>
              <tbody>
                ${dvList.length === 0
                  ? '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:24px">Sin deliveries entregados</td></tr>'
                  : dvList.map(d => `<tr>
                      <td class="text-muted">#${d.id}</td>
                      <td style="font-weight:600">${UI.fmt.esc(d.nombre)}</td>
                      <td class="text-muted">${UI.fmtTime(d.entregado_at)}</td>
                      <td><span class="badge badge-green">${d.forma_pago || '—'}</span></td>
                      <td class="font-mono" style="color:var(--green);font-weight:700;text-align:right">${UI.money(d.total, sym)}</td>
                    </tr>`).join('')}
              </tbody>
              ${dvList.length > 0 ? `<tfoot><tr style="border-top:2px solid var(--border)">
                <td colspan="4" style="padding-top:8px;font-weight:700">Total Delivery</td>
                <td class="font-mono" style="text-align:right;font-weight:700;color:var(--green);padding-top:8px">${UI.money(totalDelivery, sym)}</td>
              </tr></tfoot>` : ''}
            </table>
          </div>
        </details>
      `}
`;

    Pages.reporte._desde = desde;
    Pages.reporte._hasta = hasta;
    Pages.reporte._papel = Pages.reporte._largoResumen(rep);

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

/* Totales del período, arriba de todo. Sale de los mismos datos que el resumen impreso: Cocina, Barra, mostrador,
   descuentos y ajuste son los de _ventas_por_sector (por_sector); el QR viejo cuenta como transferencia. */
Pages.reporte._totales = function(rep, sym) {
  const v = rep.por_sector, imp = {}, medios = {};
  v.sectores.forEach(s => { imp[s.sector] = s.importe; });
  (rep.por_forma_pago || []).forEach(f => { const m = f.forma_pago === 'qr' ? 'transferencia' : f.forma_pago; medios[m] = (medios[m] || 0) + f.monto; });
  const mostrador = v.sectores.reduce((a, s) => a + (s.mostrador ? s.mostrador.importe : 0), 0);
  const nom  = s => UI.fmt.esc(s.charAt(0).toUpperCase() + s.slice(1));
  const plata = n => `${n < 0 ? '-' : ''}${UI.money(Math.abs(n), sym)}`;      // -$700, como en el papel
  const fila = (k, txt, val) => `<div class="rep-tot-fila" data-k="${UI.fmt.esc(k)}"><span>${txt}</span><b class="font-mono">${val}</b></div>`;
  const fijos = ['efectivo', 'transferencia', ...(UI.mediosActivos().includes('tarjeta') || medios.tarjeta ? ['tarjeta'] : [])];
  const otros = Object.keys(medios).filter(m => !['efectivo', 'transferencia', 'tarjeta'].includes(m)).sort();
  return `<div class="card rep-totales" id="rep-totales">
      <div class="rep-tot-total" data-k="total"><span>Total ventas</span><b class="font-mono">${UI.money(v.total, sym)}</b></div>
      <div>${[...fijos, ...otros].map(m => fila(m, UI.fmt.esc(UI.medioNombre(m)), UI.money(medios[m], sym))).join('')}</div>
      <div>
        ${fila('cocina', 'Cocina', UI.money(imp.cocina, sym))}
        ${fila('barra', `Barra <small data-k="mostrador">(mostrador ${UI.money(mostrador, sym)})</small>`, UI.money(imp.barra, sym))}
        ${Object.keys(imp).filter(s => s !== 'cocina' && s !== 'barra').sort().map(s => fila(s, nom(s), UI.money(imp[s], sym))).join('')}
        ${fila('descuentos', 'Descuentos', plata(-v.descuentos))}
        ${v.ajuste ? fila('ajuste', 'Ajuste', plata(v.ajuste)) : ''}
        ${fila('delivery', 'Delivery <small>(incluido arriba)</small>', UI.money(rep.total_delivery, sym))}
      </div>
    </div>`;
};

/* Ventas por sector: por producto, unidades e importe; fichas de barra como
   "Venta de mostrador"; descuentos para que el total coincida con el de ventas. */
Pages.reporte._porSector = function(v, sym) {
  if (!v) return '';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nom = s => ({ cocina: 'Cocina', barra: 'Barra' }[s] || (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—'));
  const tr = (a, u, imp, st = '') => `<tr style="${st}"><td class="td-nombre">${a}</td><td class="font-mono" style="text-align:center">${u}</td>
    <td class="font-mono" style="text-align:right">${imp}</td></tr>`;
  const filas = v.sectores.map(s => {
    let h = `<tr><td colspan="3" style="padding-top:10px;font-weight:700;color:var(--amber)">${esc(nom(s.sector))}</td></tr>`;
    h += s.productos.map(p => tr(esc(p.producto), p.unidades, UI.money(p.importe, sym))).join('');
    if (s.mostrador) {
      h += tr('<b>Venta de mostrador</b>', `<b>${s.mostrador.unidades}</b>`, `<b>${UI.money(s.mostrador.importe, sym)}</b>`);
      h += s.mostrador.productos.map(p => tr(`<span style="padding-left:14px;color:var(--text2)">${esc(p.producto)}</span>`, p.unidades,
             UI.money(p.importe, sym), 'font-size:12px')).join('');
    }
    h += tr(`Subtotal ${esc(nom(s.sector))}`, s.unidades, UI.money(s.importe, sym), 'font-weight:700;border-top:1px dashed var(--border)');
    if (s.por_producto && s.mostrador) {
      h += `<tr><td colspan="3" style="font-size:11px;color:var(--text3);padding-top:6px">Unidades por producto (órdenes + mostrador)</td></tr>`
        + s.por_producto.map(p => `<tr style="font-size:11px;color:var(--text2)"><td class="td-nombre" style="padding-left:14px">${esc(p.producto)}</td>
            <td class="font-mono" style="text-align:center">${p.ordenes} + ${p.mostrador}</td><td class="font-mono" style="text-align:right">${p.unidades}</td></tr>`).join('');
    }
    return h;
  }).join('');
  return `<details class="card rep-sec" id="rep-por-sector">
      <summary class="card-header"><div class="card-title">Ventas por sector</div>
        <span class="badge" style="background:var(--bg3);color:var(--text2);border:1px solid var(--border)">${v.sectores.reduce((a, s) => a + s.unidades, 0)} unid.</span></summary>
      <div class="table-wrap"><table>
        <thead><tr><th>Producto</th><th style="text-align:center">Unid.</th><th style="text-align:right">Importe</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="3" style="text-align:center;color:var(--text3);padding:20px">Sin ventas en el período</td></tr>'}</tbody>
        <tfoot>
          ${tr('Subtotal productos', '', UI.money(v.subtotal, sym), 'border-top:2px solid var(--border)')}
          ${v.descuentos ? tr('Descuentos', '', `-${UI.money(v.descuentos, sym)}`, 'color:var(--red)') : ''}
          ${v.ajuste ? tr('Ajuste (no explicado por los ítems)', '', UI.money(v.ajuste, sym), 'color:var(--amber)') : ''}
          ${tr('<b>Total</b> (= total de ventas)', '', `<b>${UI.money(v.total, sym)}</b>`)}
        </tfoot>
      </table></div>
    </details>`;
};

/* ── Imprimir ──────────────────────────────────────────────── */
/* Detalle de un cierre del historial (vigente o Reemplazado) */
Pages.reporte._detalleCierre = function(i) {
  const c = (Pages.reporte._hist || [])[i];
  if (!c) return;
  const sym = App.config().moneda || '$';
  const fila = (k, v) => `<tr><td style="color:var(--text3);padding:3px 0">${k}</td><td class="font-mono" style="text-align:right;padding:3px 0">${v}</td></tr>`;
  const v2 = (c.version_calculo || 1) >= 2;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const dif = c.conteo_estado === 'pendiente' ? 'Pendiente de conteo'
    : c.efectivo_no_contado ? 'Sin contar'
    : `${UI.money(c.diferencia, sym)}${v2 ? '' : ' (cálculo anterior)'}`;
  UI.modal({
    title: `Cierre del ${String(c.fecha).split('-').reverse().join('/')} — ${c.reabierta ? 'Reemplazado' : 'Vigente'}`, size: 'modal-sm', cierre: 'fuera',
    body: `<table style="width:100%">
        ${c.cierre_automatico ? fila('Tipo', `Cierre automático (corte ${c.corte_txt || ''})`) : ''}
        ${fila('Cerrado', !c.created_at ? '—' : UI.corteDe(c.created_at) ? `a ${UI.fmtHasta(c.created_at)}` : UI.fmtDateTime(c.created_at))}
        ${c.cierre_automatico && c.detectado_at ? fila('Detectado', UI.fmtDateTime(c.detectado_at)) : ''}
        ${fila('Cajero', esc(c.cajero || '—'))}
        ${v2 && c.ventana_desde ? fila('Ventas desde', UI.fmtDateTime(c.ventana_desde)) : ''}
        ${fila('Total ventas', UI.money(c.total_ventas, sym))}
        ${v2 ? fila('Fondo inicial', UI.money(c.fondo_inicial, sym)) : ''}
        ${v2 && c.efectivo_esperado != null ? fila('Efectivo esperado', UI.money(c.efectivo_esperado, sym)) : ''}
        ${fila('Efectivo contado', c.conteo_estado === 'pendiente' ? 'Pendiente de conteo' : c.efectivo_no_contado ? 'Sin contar' : UI.money(c.efectivo, sym))}
        ${fila('Diferencia', dif)}
        ${c.conteo_estado === 'contado_tarde' ? fila('Contado tarde', `${esc(c.conteo_por || '')} · ${c.conteo_at ? UI.fmtDateTime(c.conteo_at) : ''}`) : ''}
        ${c.conteo_estado === 'sin_contar' && c.cierre_automatico ? fila('No se pudo contar', `${esc(c.conteo_por || '')} · ${c.conteo_at ? UI.fmtDateTime(c.conteo_at) : ''}`) : ''}
        ${fila('Transferencia', UI.money(c.transferencia, sym))}
        ${parseFloat(c.tarjeta || 0) ? fila('Tarjeta', UI.money(c.tarjeta, sym)) : ''}
        ${c.observaciones ? fila('Observaciones', esc(c.observaciones)) : ''}
        ${c.aviso ? fila('Aviso', esc(c.aviso)) : ''}
        ${c.mesas_anuladas && c.mesas_anuladas.cantidad ? fila('Mesas anuladas (jornada)', `${c.mesas_anuladas.cantidad} (${UI.money(c.mesas_anuladas.total, sym)})`) : ''}
        ${c.parciales_anulados && c.parciales_anulados.cantidad ? fila('Parciales anulados (jornada)', `${c.parciales_anulados.cantidad} (${UI.money(c.parciales_anulados.total, sym)})`) : ''}
        ${c.deliveries_cancelados && c.deliveries_cancelados.cantidad ? fila('Deliveries cancelados (jornada)', `${c.deliveries_cancelados.cantidad} (${UI.money(c.deliveries_cancelados.total, sym)})`) : ''}
        ${c.fichas_anuladas && c.fichas_anuladas.cantidad ? fila('Fichas anuladas (jornada)', `${c.fichas_anuladas.cantidad} (${UI.money(c.fichas_anuladas.total, sym)})`) : ''}
      </table>
      ${c.reabierta ? `<div style="margin-top:10px;padding:8px;border-radius:6px;background:var(--bg3);font-size:12px;line-height:1.5">
          <b>Reabierto</b>${c.reabierto_at ? ` el ${UI.fmtDateTime(c.reabierto_at)}` : ''}${c.reabierto_por ? ` por ${esc(c.reabierto_por)}` : ''}.
          ${c.reabierto_motivo ? `<br>Motivo: ${esc(c.reabierto_motivo)}` : ''}
          <br><span style="color:var(--text3)">No cuenta: lo reemplaza el cierre vigente de esa jornada.</span></div>`
        : c.veces_reabierto ? `<div style="margin-top:10px;font-size:12px;color:var(--amber)">Reabierto ${c.veces_reabierto} ${c.veces_reabierto === 1 ? 'vez' : 'veces'}: este cierre incluye todo el turno.</div>` : ''}`,
    footer: `<span data-imp-caja="cierre:${c.id}" style="display:contents"></span>
             <button class="btn btn-primary" onclick="UI.closeModal(this)">Cerrar</button>`
  });
  Pages.caja._botonImprimir();
};

Pages.reporte._print = function() {
  const desde = Pages.reporte._desde || App.jornada();
  const hasta = Pages.reporte._hasta || desde;
  printWindow(`/print/reporte?desde=${desde}&hasta=${hasta}`);
};

/* Papel del resumen de un rango: {dias con ventas, metros}. Cada bloque lleva fecha, total, medios, sectores y raya, y
   descuentos o ajuste si hubo; el total del rango es un bloque más. Título, pie y corte: 8 líneas. 3,75 mm por línea. */
Pages.reporte._largoResumen = function(rep) {
  const v = rep.por_sector, dias = (rep.por_dia || []).length;
  const medios = new Set(['efectivo', 'transferencia', ...(UI.mediosActivos().includes('tarjeta') ? ['tarjeta'] : []),
    ...(rep.por_forma_pago || []).map(f => f.forma_pago === 'qr' ? 'transferencia' : f.forma_pago)]);
  const sectores = new Set(['cocina', 'barra', ...v.sectores.map(s => s.sector)]);
  const bloque = 3 + medios.size + sectores.size + (v.descuentos ? 1 : 0) + (v.ajuste ? 1 : 0);
  return { dias, metros: ((dias + 1) * bloque + 8) * 3.75 / 1000 };
};

/* Resumen corto (1.0.21): lo imprime el servidor en la impresora de caja, sin ventana de Windows.
   Mismas fechas que «Imprimir»: las del reporte en pantalla. Más de 7 días con ventas: avisa el largo. */
Pages.reporte._imprimirResumen = function() {
  const desde = Pages.reporte._desde || App.jornada();
  const hasta = Pages.reporte._hasta || desde;
  const papel = Pages.reporte._papel;
  const enviar = async () => {
    const b = document.getElementById('rep-resumen');
    if (b) b.disabled = true;
    try {
      await API.post('/api/reporte/imprimir-resumen', { desde, hasta });
      UI.toast('Se imprimió el resumen', 'ok');
    } catch(e) {
      if (e.status && e.status < 500) UI.toast(e.message, 'error', 5000);      // fechas o permiso: reintentar no lo arregla
      else Pages.caja._avisoImpresion(e, 'el resumen', 'El reporte no cambió: se puede volver a pedir.', enviar);
    }
    if (b) b.disabled = false;
  };
  if (!papel || papel.dias <= 7) return enviar();
  UI.confirm(`El resumen de ${papel.dias} días con ventas puede ocupar hasta unos <b>${(Math.ceil(papel.metros * 10) / 10).toFixed(1).replace('.', ',')} metros</b> de papel. ¿Imprimirlo?`, enviar, 'btn-primary');
};

Pages.reporte._desde = null;
Pages.reporte._hasta = null;
