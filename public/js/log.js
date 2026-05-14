/* log.js — Panel de actividad reciente */

const ActivityLog = (() => {
  const STORAGE_KEY = 'cb_log_visible';
  let _timer = null;
  let _lastId = 0;

  function isVisible() {
    return localStorage.getItem(STORAGE_KEY) === '1';
  }

  function setVisible(on) {
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    const panel = document.getElementById('activity-log');
    const check = document.getElementById('log-toggle');
    if (!panel) return;
    panel.classList.toggle('hidden', !on);
    if (check) check.checked = on;
    if (on) {
      fetch_and_render();
      if (!_timer) _timer = setInterval(fetch_and_render, 8000);
    } else {
      clearInterval(_timer);
      _timer = null;
    }
  }

  function init() {
    if (isVisible()) setVisible(true);
    // El checkbox se sincroniza en setVisible; si está oculto no arrancamos el poll
  }

  async function fetch_and_render() {
    try {
      const rows = await API.get('/api/log?limit=7');
      render(rows);
      if (rows.length) _lastId = rows[0].id;
      const ts = document.getElementById('log-ts');
      if (ts) ts.textContent = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (_) {}
  }

  function render(rows) {
    const el = document.getElementById('log-entries');
    if (!el) return;
    if (!rows.length) {
      el.innerHTML = '<div class="log-empty">Sin actividad registrada</div>';
      return;
    }
    el.innerHTML = rows.map(r => {
      const hora  = r.created_at ? r.created_at.slice(11, 16) : '';
      const ini   = (r.usuario_nombre || '?')[0].toUpperCase();
      const color = r.usuario_color || '#e67e22';
      const det   = r.detalle ? `<span class="log-det"> — ${r.detalle}</span>` : '';
      return `<div class="log-row">
        <span class="log-hora">${hora}</span>
        <span class="log-avatar" style="background:${color}">${ini}</span>
        <span class="log-user" style="color:${color}">${r.usuario_nombre}</span>
        <span class="log-accion">${r.accion}${det}</span>
      </div>`;
    }).join('');
  }

  return { init, setVisible, isVisible, refresh: fetch_and_render };
})();
