/* api.js — wrapper fetch con JWT automático */
const API = (() => {
  let _token = localStorage.getItem('cb_token') || '';

  function setToken(t) {
    _token = t;
    if (t) localStorage.setItem('cb_token', t);
    else   localStorage.removeItem('cb_token');
  }

  async function req(method, url, data, isForm) {
    const headers = {};
    if (_token) headers['Authorization'] = 'Bearer ' + _token;

    let body;
    if (isForm) {
      body = data; // FormData
    } else if (data) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(data);
    }

    const res = await fetch(url, { method, headers, body, credentials: 'include' });

    // Login con usuario/clave incorrectos: mostrar el mensaje del servidor,
    // no "Sesión expirada".
    if (res.status === 401 && url === '/api/auth/login') {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.error || 'Usuario o contraseña incorrectos');
    }

    if (res.status === 401) {
      setToken('');
      App?.logout?.();
      throw new Error('Sesión expirada');
    }

    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/html')) return res.text();

    const json = await res.json().catch(() => ({}));
    if (res.status === 403 && json.must_change_password) {
      ForzarPassword.pedir().then(ok => { if (ok) location.reload(); });
    }
    if (!res.ok) {
      const err = new Error(json.error || `Error ${res.status}`);
      err.status = res.status; err.data = json;      // p.ej. el 409 del cierre con el monto
      throw err;
    }
    return json;
  }

  return {
    setToken,
    getToken: () => _token,
    get:    (url)             => req('GET',    url),
    post:   (url, data)       => req('POST',   url, data),
    put:    (url, data)       => req('PUT',    url, data),
    del:    (url, data)       => req('DELETE', url, data),
    upload: (url, fd, method) => req(method || 'POST', url, fd, true),
  };
})();
