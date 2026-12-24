"""
Comedor-Bar — Sistema de Gestión
Backend: Flask + SQLite
"""
import os, sys, sqlite3, hashlib, secrets, time, shutil, socket, struct, subprocess
from datetime import datetime, date
import textwrap, html as _html
import decimal
from pathlib import Path
from functools import wraps
from flask import Flask, request, jsonify, send_from_directory, send_file, g, abort, Response

# ─── Paths: dev vs ejecutable empaquetado (PyInstaller) ───────────────────────
APP_VERSION = "1.0"   # incrementar al distribuir nueva versión

if getattr(sys, 'frozen', False):
    # ── Modo ejecutable (.exe) ──────────────────────────────────────────────
    _MEIPASS   = Path(sys._MEIPASS)          # archivos bundleados (solo lectura)
    BASE_DIR   = Path(sys.executable).parent # carpeta del .exe (escritura)

    # Sincronizar public/ desde el bundle al disco (preserva imágenes subidas)
    _pub_dst   = BASE_DIR / 'public'
    _ver_file  = BASE_DIR / '.cb_version'
    _cur_ver   = _ver_file.read_text().strip() if _ver_file.exists() else ''

    if _cur_ver != APP_VERSION:
        # Hacer backup de imágenes subidas por el usuario
        _img_bk = BASE_DIR / '._img_bk'
        for _sub in ['img/logos', 'img/productos']:
            _s = _pub_dst / _sub
            if _s.exists():
                _d = _img_bk / _sub
                _d.mkdir(parents=True, exist_ok=True)
                for _f in _s.iterdir():
                    if _f.is_file(): shutil.copy2(str(_f), str(_d / _f.name))
        # Reemplazar public/ con la versión nueva del bundle
        if _pub_dst.exists(): shutil.rmtree(str(_pub_dst))
        shutil.copytree(str(_MEIPASS / 'public'), str(_pub_dst))
        # Restaurar imágenes del usuario
        if _img_bk.exists():
            for _sub in ['img/logos', 'img/productos']:
                _s = _img_bk / _sub
                if _s.exists():
                    _d = _pub_dst / _sub
                    _d.mkdir(parents=True, exist_ok=True)
                    for _f in _s.iterdir():
                        if _f.is_file(): shutil.copy2(str(_f), str(_d / _f.name))
            shutil.rmtree(str(_img_bk))
        _ver_file.write_text(APP_VERSION)

    # Redirigir logs a archivo (no hay consola)
    _log = open(str(BASE_DIR / 'server.log'), 'a', buffering=1, encoding='utf-8')
    sys.stdout = _log
    sys.stderr = _log

else:
    # ── Modo desarrollo ─────────────────────────────────────────────────────
    BASE_DIR = Path(__file__).parent

# ─── Configuración ────────────────────────────────────────────────────────────
DB_PATH   = BASE_DIR / "db" / "comedorbar.db"
IMG_PROD  = BASE_DIR / "public" / "img" / "productos"
IMG_LOGO  = BASE_DIR / "public" / "img" / "logos"
BACKUPS   = BASE_DIR / "backups"

def _load_secret() -> str:
    # Secreto usado para firmar tokens (HMAC) y salar contraseñas (SHA256).
    # Se genera al azar en el primer arranque de CADA instalación y se guarda
    # en instance/secret.key. Ese archivo es local a la máquina: NUNCA debe
    # subirse a git ni copiarse/compartirse entre instalaciones (ver .gitignore) —
    # compartirlo permite forjar tokens de sesión y romper el hash de contraseñas
    # de esa instalación.
    env_secret = os.environ.get("CB_SECRET")
    if env_secret:
        return env_secret
    secret_file = BASE_DIR / "instance" / "secret.key"
    if secret_file.exists():
        return secret_file.read_text().strip()
    secret_file.parent.mkdir(parents=True, exist_ok=True)
    new_secret = secrets.token_hex(32)
    secret_file.write_text(new_secret)
    global _SECRET_NUEVO
    _SECRET_NUEVO = True
    return new_secret

_SECRET_NUEVO = False     # True si este arranque tuvo que generar instance/secret.key
SECRET    = _load_secret()
_PORT     = int(os.environ.get("CB_PORT", 3000))  # accesible desde endpoints

def _local_ip() -> str:
    """Devuelve la IP local de la máquina en la red LAN."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

# ─── Acceso desde celulares (QR) ──────────────────────────────────────────────
# La PC puede tener varias interfaces (Wi-Fi, cable y adaptadores virtuales de
# VirtualBox/WSL/Hyper-V/VPN). Para el QR sirve solo la de la red local privada.
import ipaddress as _ipaddress
import re as _re_red
_REDES_PRIVADAS = [_ipaddress.IPv4Network(n) for n in ("192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12")]
_RE_ADAPTADOR_VIRTUAL = _re_red.compile(
    r"virtual|vethernet|hyper-v|wsl|vmware|vbox|docker|loopback|npcap|tap-|\btap\b|\btun\b|"
    r"tailscale|zerotier|hamachi|wireguard|openvpn|vpn|bluetooth", _re_red.I)
_CACHE_INTERFACES = {"t": 0.0, "datos": None}

def _interfaces_red() -> list:
    """Interfaces IPv4 del equipo: [{ip, nombre, descripcion, activa}]. En Windows,
    con PowerShell (Get-NetIPAddress + Get-NetAdapter: nombre y descripcion de cada
    adaptador, para descartar los virtuales). Si eso falla, las IPs del equipo sin
    nombre. Se guarda 60 s (PowerShell tarda ~1 s)."""
    if _CACHE_INTERFACES["datos"] is not None and time.time() - _CACHE_INTERFACES["t"] < 60:
        return _CACHE_INTERFACES["datos"]
    datos = None
    if os.name == "nt":
        ps = ("Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { "
              "$a = Get-NetAdapter -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue; "
              "[pscustomobject]@{ ip = $_.IPAddress; nombre = [string]$_.InterfaceAlias; "
              "descripcion = [string]$a.InterfaceDescription; activa = [bool](-not $a -or $a.Status -eq 'Up') } "
              "} | ConvertTo-Json -Compress")
        try:
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                               capture_output=True, text=True, timeout=10,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            crudo = json.loads(r.stdout or "[]")
            crudo = [crudo] if isinstance(crudo, dict) else crudo
            datos = [{"ip": str(d.get("ip") or ""), "nombre": str(d.get("nombre") or ""),
                      "descripcion": str(d.get("descripcion") or ""), "activa": bool(d.get("activa", True))}
                     for d in crudo]
        except Exception:
            datos = None
    if not datos:
        ips = set()
        try:
            ips.update(i[4][0] for i in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET))
        except Exception:
            pass
        datos = [{"ip": ip, "nombre": "", "descripcion": "", "activa": True} for ip in sorted(ips)]
    _CACHE_INTERFACES.update(t=time.time(), datos=datos)
    return datos

def _es_lan_privada(ip: str) -> bool:
    try:
        a = _ipaddress.IPv4Address(ip)
    except ValueError:
        return False
    return any(a in n for n in _REDES_PRIVADAS)

def _elegir_ips_lan(interfaces: list, ip_ruta: str = "") -> list:
    """De las interfaces, las de la red local privada (192.168/16, 10/8, 172.16/12),
    activas y que no sean adaptadores virtuales. La primera es la principal: la que
    usa la ruta por defecto (ip_ruta, la misma que _local_ip / la URL de la carta) si
    esta entre las validas; si no, 192.168 antes que 10 antes que 172, y Wi-Fi/Ethernet
    antes que otras."""
    vistas, validas = set(), []
    for i in interfaces:
        ip = i.get("ip", "")
        if ip in vistas or not i.get("activa", True) or not _es_lan_privada(ip):
            continue
        if _RE_ADAPTADOR_VIRTUAL.search(f"{i.get('nombre', '')} {i.get('descripcion', '')}"):
            continue
        vistas.add(ip); validas.append(i)
    def orden(i):
        ip, nom = i["ip"], f"{i.get('nombre', '')} {i.get('descripcion', '')}".lower()
        red = 0 if ip.startswith("192.168.") else 1 if ip.startswith("10.") else 2
        fisica = 0 if any(k in nom for k in ("wi-fi", "wifi", "wlan", "wireless", "ethernet")) else 1
        return (0 if ip == ip_ruta else 1, red, fisica)
    return sorted(validas, key=orden)

for d in [IMG_PROD, IMG_LOGO, BACKUPS]:
    d.mkdir(parents=True, exist_ok=True)

app = Flask(__name__, static_folder=str(BASE_DIR / "public"), static_url_path="")
# Sin CORS: la interfaz, la carta y los celulares usan la app desde su mismo origen
# (http://<IP o nombre>:<puerto>), y los pedidos del mismo origen no lo necesitan.
# Antes CORS(origins="*", supports_credentials=True) devolvía el Origin de cualquier
# sitio con Allow-Credentials: una página de afuera podía usar la API con la sesión.

# Tipos MIME fijos: en Windows mimetypes lee el registro, que en algunas PCs dice
# text/plain para .js/.mjs; con X-Content-Type-Options: nosniff el navegador no
# ejecutaría esos scripts.
import mimetypes as _mimetypes
for _ext, _tipo in ((".js", "text/javascript"), (".mjs", "text/javascript"), (".css", "text/css"),
                    (".svg", "image/svg+xml"), (".json", "application/json"),
                    (".webmanifest", "application/manifest+json"), (".woff2", "font/woff2"),
                    (".png", "image/png"), (".jpg", "image/jpeg"), (".jpeg", "image/jpeg"),
                    (".webp", "image/webp"), (".gif", "image/gif"), (".ico", "image/x-icon")):
    _mimetypes.add_type(_tipo, _ext)
app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024   # 4 MB (más abajo sube a 16 MB por las fotos)


# ─── Base de datos ────────────────────────────────────────────────────────────
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH, check_same_thread=False)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
        g.db.execute("PRAGMA journal_mode  = WAL")
    return g.db

@app.teardown_appcontext
def close_db(e=None):
    db = g.pop("db", None)
    if db: db.close()

def _en_transaccion():
    """True dentro de _tx(): q()/insert() no hacen commit (se suman a la transaccion)."""
    return bool(g.get("_tx_activa"))

def q(sql, params=(), one=False):
    db  = get_db()
    cur = db.execute(sql, params)
    if not _en_transaccion():
        db.commit()
    if one: return cur.fetchone()
    return cur.fetchall()

def qone(sql, params=()):
    return q(sql, params, one=True)

def insert(sql, params=()):
    db  = get_db()
    cur = db.execute(sql, params)
    if not _en_transaccion():
        db.commit()
    return cur.lastrowid

def row_to_dict(row):
    if row is None: return None
    return dict(row)

def rows_to_list(rows):
    return [dict(r) for r in rows]

# ─── Activity log ─────────────────────────────────────────────────────────────
def log_action(accion, detalle='', nombre=None, color=None):
    try:
        if nombre is None:
            nombre = g.user.get('nombre', '') if hasattr(g, 'user') else ''
        if color is None:
            color = g.user.get('color', '') if hasattr(g, 'user') else ''
        q("INSERT INTO activity_log (usuario_nombre,usuario_color,accion,detalle) VALUES (?,?,?,?)",
          (nombre, color or '', accion, detalle or ''))
    except Exception:
        pass

# ─── Auth (tokens simples con HMAC) ───────────────────────────────────────────
import hmac, json, base64

def make_token(user):
    payload = json.dumps({"id": user["id"], "username": user["username"],
                          "nombre": user["nombre"], "rol": user["rol"],
                          "color": user.get("color") or "#e67e22",
                          "exp": int(time.time()) + 43200,
                          # único por sesión: dos logins en el mismo segundo no comparten
                          # token (cerrar sesión en uno no saca al otro)
                          "jti": os.urandom(8).hex(),
                          # emisión (con fracción): las sesiones anteriores a un cambio
                          # de contraseña se rechazan (ver _emitido y sesiones_desde)
                          "iat": round(time.time(), 3)})
    b64     = base64.b64encode(payload.encode()).decode()
    sig     = hmac.new(SECRET.encode(), b64.encode(), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"

_TOKEN_VIDA = 43200        # 12 h, igual que exp en make_token

def _emitido(payload):
    """Hora de emisión del token. Los emitidos antes de 1.0.13 no traen iat: como
    make_token siempre puso exp = int(time.time()) + 12 h, la emisión es exp - 12 h
    (el segundo exacto, redondeado hacia abajo)."""
    iat = payload.get("iat")
    if isinstance(iat, (int, float)) and not isinstance(iat, bool):
        return float(iat)
    return float(payload.get("exp", 0)) - _TOKEN_VIDA

def verify_token(token):
    try:
        b64, sig = token.rsplit(".", 1)
        expected = hmac.new(SECRET.encode(), b64.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected): return None
        payload = json.loads(base64.b64decode(b64).decode())
        if payload.get("exp", 0) < time.time(): return None
        return payload
    except Exception: return None

# ─── Hash de contraseñas ──────────────────────────────────────────────────────
# Formato (columna usuarios.password): «scrypt$N$r$p$sal$hash», sal (16 bytes) y hash
# (32 bytes) en hex. Construcción:
#     pimentada = HMAC-SHA256(clave = SECRET de la instalación, mensaje = contraseña UTF-8)
#     hash      = scrypt(pimentada, sal, N, r, p, largo 32)
# La pimienta (instance/secret.key) no está en la base: una copia de la base sola no
# alcanza para probar contraseñas. N, r y p quedan guardados en cada hash, así que se
# pueden subir más adelante sin invalidar los anteriores (el login rehashea).
# Formato anterior (≤1.0.15): sha256(SECRET + contraseña) en hex, 64 caracteres; se
# acepta y se reescribe en el formato nuevo al entrar (ver login()).
_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2 ** 14, 8, 1
_SCRYPT_LARGO = 32
_SCRYPT_MAXMEM = 64 * 1024 * 1024   # N=2^14, r=8 usa 16 MiB; tope para hashes con más costo

def _pimentar(pw, secret=None):
    return hmac.new((secret if secret is not None else SECRET).encode(), str(pw).encode("utf-8"), hashlib.sha256).digest()

def hash_pw(pw):
    sal = secrets.token_bytes(16)
    h = hashlib.scrypt(_pimentar(pw), salt=sal, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P,
                       maxmem=_SCRYPT_MAXMEM, dklen=_SCRYPT_LARGO)
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${sal.hex()}${h.hex()}"

def _es_hash_viejo(hsh):
    return isinstance(hsh, str) and len(hsh) == 64 and all(c in "0123456789abcdef" for c in hsh)

def _check_scrypt(pw, hsh):
    try:
        tipo, n, r, p, sal, h = hsh.split("$")
        n, r, p, sal, h = int(n), int(r), int(p), bytes.fromhex(sal), bytes.fromhex(h)
        if tipo != "scrypt" or n < 2 or n & (n - 1) or n > 2 ** 20 or not 1 <= r <= 32 or not 1 <= p <= 16 or not h:
            return False
        calc = hashlib.scrypt(_pimentar(pw), salt=sal, n=n, r=r, p=p, maxmem=_SCRYPT_MAXMEM, dklen=len(h))
    except (ValueError, AttributeError, TypeError, MemoryError):
        return False
    return hmac.compare_digest(calc, h)

def _check_viejo(pw, hsh, secret):
    calc = hashlib.sha256((secret + str(pw)).encode()).hexdigest()
    return hmac.compare_digest(calc.encode(), hsh.encode())

def check_pw(pw, hsh):
    """True si pw corresponde al hash guardado (formato nuevo o sha256 de la instalación)."""
    if not isinstance(hsh, str) or not isinstance(pw, str):
        return False
    if hsh.startswith("scrypt$"):
        return _check_scrypt(pw, hsh)
    if _es_hash_viejo(hsh):
        return _check_viejo(pw, hsh, SECRET)
    return False

def hash_necesita_migrar(hsh):
    """True si el hash no está en el formato y costo actuales (el login lo reescribe)."""
    return not (isinstance(hsh, str) and hsh.startswith(f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}$"))

# ─── Marca de la secret.key ───────────────────────────────────────────────────
# config.verificacion_key = HMAC-SHA256(SECRET, cadena fija). No revela la key; sirve para
# saber si la base y la key de esta instalación son «pareja». Si se restaura o importa una
# base con otra secret.key, nadie puede entrar (las contraseñas dependen de la key): en vez
# de un «contraseña incorrecta» sin explicación, se avisa en el login.
# Se graba en el PRIMER LOGIN CORRECTO si no existe; si existe, NUNCA se reescribe sola
# (solo --restablecer-password, con confirmación). El nombre lleva «key»: GET /api/config no
# devuelve su valor y PUT /api/config la rechaza (ver _clave_sensible).
_CLAVE_MARCA = "verificacion_key"
_MSG_KEY_DISTINTA = ("Esta instalación no reconoce las contraseñas guardadas (cambió la clave de seguridad). "
                     "Pedí ayuda a quien administra el sistema: se puede resolver desde la consola del servidor.")

def _marca_actual():
    return hmac.new(SECRET.encode(), b"comedorbar/verificacion-key/v1", hashlib.sha256).hexdigest()

def _estado_key(db=None):
    """'sin_marca', 'ok' o 'distinta'. db: conexión propia (al arrancar, fuera de un pedido)."""
    try:
        if db is not None:
            r = db.execute("SELECT valor FROM config WHERE clave=?", (_CLAVE_MARCA,)).fetchone()
        else:
            r = qone("SELECT valor FROM config WHERE clave=?", (_CLAVE_MARCA,))
    except sqlite3.Error:
        return "sin_marca"
    if not r or not r[0]:
        return "sin_marca"
    return "ok" if hmac.compare_digest(str(r[0]).encode(), _marca_actual().encode()) else "distinta"

def _grabar_marca_si_falta():
    """Solo si no existe (INSERT OR IGNORE / UPDATE de un valor vacío): nunca pisa una marca."""
    db = get_db()
    with db:
        db.execute("INSERT OR IGNORE INTO config (clave,valor) VALUES (?,?)", (_CLAVE_MARCA, _marca_actual()))
        db.execute("UPDATE config SET valor=? WHERE clave=? AND (valor IS NULL OR valor='')", (_marca_actual(), _CLAVE_MARCA))

def _avisar_key_al_arrancar():
    """Consola + registro si la base trae la marca de otra key (sin mostrar marca ni key)."""
    try:
        con = sqlite3.connect(DB_PATH)
        try:
            estado = _estado_key(con)
        finally:
            con.close()
    except Exception:
        return None
    if estado == "distinta":
        print("\n  ATENCIÓN: la base de datos es de una instalación con OTRA clave de seguridad\n"
              "  (instance\\secret.key). Las contraseñas guardadas no van a funcionar. Para\n"
              "  resolverlo, en una consola abierta como administrador, en la carpeta del sistema:\n"
              "      .venv\\Scripts\\python.exe app.py --restablecer-password\n")
        try:
            with app.app_context():
                log_action("Al arrancar: la base es de otra clave de seguridad (secret.key)",
                           "las contraseñas guardadas no funcionan; se resuelve con --restablecer-password",
                           nombre="PC del servidor", color="#607d8b")
        except Exception:
            pass
    return estado

@app.get("/api/estado-key")
def estado_key_publico():
    # Público (lo usa la pantalla de login): SOLO un booleano, nada más.
    return jsonify({"key_distinta": _estado_key() == "distinta"})

_HASH_FICTICIO = None
def _gastar_como_un_login():
    """Un scrypt sobre un hash ficticio: un login fallido tarda lo mismo exista o no el usuario."""
    global _HASH_FICTICIO
    if _HASH_FICTICIO is None:
        _HASH_FICTICIO = hash_pw(secrets.token_hex(16))
    _check_scrypt("x", _HASH_FICTICIO)

# Contraseñas que siembra init_db() y que figuran en el README (repo público).
# Quien entre con una de ellas queda con usuarios.debe_cambiar_clave = 1 (se detecta
# UNA vez, en el login, comparando el texto: nunca hashes por pedido).
_DEFAULT_PWS = ("admin123", "caja123", "mozo123")

# Cambio obligatorio de contraseña (usuarios.debe_cambiar_clave = 1): lo pone un admin/owner
# al crear el usuario o restablecer su clave (pantalla o --restablecer-password) y el login
# con una clave de fábrica; lo saca el propio usuario al cambiar su clave. Mientras esté en 1,
# solo se puede usar lo de abajo (nombres de función, comparados contra request.endpoint):
# ver quién es, cambiar la clave y salir.
_ENDPOINTS_SIN_CAMBIO_CLAVE = ("me", "logout", "cambiar_password")
_MSG_DEBE_CAMBIAR = "Tenés que elegir una contraseña nueva antes de seguir"

def _marcar_cambio_clave(uid, valor):
    q("UPDATE usuarios SET debe_cambiar_clave=? WHERE id=?", (1 if valor else 0, uid))

# SECRET viejo, hardcodeado, usado antes de que cada instalación generara el
# suyo propio en instance/secret.key. Se mantiene solo para poder migrar en
# caliente los hashes de contraseña de instalaciones existentes (ver login()).
# No borrar hasta estar seguro de que ninguna instalación en producción sigue
# teniendo usuarios con contraseñas hasheadas con este valor.
_SECRET_LEGACY = "comedorbar_flask_2026"

def check_pw_legacy(pw, hsh):
    return _es_hash_viejo(hsh) and isinstance(pw, str) and _check_viejo(pw, hsh, _SECRET_LEGACY)

def auth_required(f):
    @wraps(f)
    def wrapper(*a, **kw):
        token = _token_de_request()
        user = verify_token(token)
        if not user or _token_revocado(token): return _no_autenticado()
        g.user = user
        _purgar_tokens_vencidos()
        row = qone("SELECT sesiones_desde, debe_cambiar_clave FROM usuarios WHERE id=?", (user["id"],))
        # Se cambió la contraseña después de emitido este token: sesión cerrada.
        if row and row["sesiones_desde"] and _emitido(user) < float(row["sesiones_desde"]):
            return _no_autenticado()
        g.debe_cambiar_clave = bool(row and row["debe_cambiar_clave"])
        if g.debe_cambiar_clave and request.endpoint not in _ENDPOINTS_SIN_CAMBIO_CLAVE:
            return jsonify({"error": _MSG_DEBE_CAMBIAR, "must_change_password": True}), 403
        return f(*a, **kw)
    return wrapper

def role(*roles, msg="Sin permiso"):
    """Va DEBAJO de @auth_required (necesita g.user). 403 con msg si el rol no esta."""
    def dec(f):
        @wraps(f)
        def wrapper(*a, **kw):
            if g.user.get("rol") not in roles:
                return jsonify({"error": msg}), 403
            return f(*a, **kw)
        return wrapper
    return dec

# Roles y mensajes de las restricciones por pantalla (con @role, debajo de @auth_required)
_ROLES_CAJA     = ("caja", "admin", "owner")
_ROLES_ADMIN    = ("admin", "owner")
_MSG_DELIVERY   = "Delivery es solo para caja, administración y owner"
_MSG_ESTRUCTURA = "Solo administración y owner pueden crear, editar o borrar mesas, zonas y categorías"
_MSG_VENTAS     = "Los reportes, gastos y cierres son solo para caja, administración y owner"

# ─── Init DB ──────────────────────────────────────────────────────────────────
def _check_update_flag():
    """Bitácora .update_in_progress al arrancar (ver _instalar_update):
    - fase "reiniciando": la actualización ya está en disco; si la versión en disco no es
      la que se instaló, el auxiliar de reinicio hizo rollback -> se registra el error;
    - fase "recuperada": un arranque anterior deshizo una copia cortada -> se registra;
    - fase "copiando"/"recuperacion_fallida" o el texto plano de las versiones viejas:
      el sistema puede estar en estado mixto -> aviso bien visible, no se borra."""
    flag = BASE_DIR / ".update_in_progress"
    if not flag.exists():
        return
    contenido = flag.read_text(encoding="utf-8", errors="replace").strip()
    est = _leer_bitacora()
    fase = est.get("fase") if est else None
    if fase in ("reiniciando", "recuperada"):
        tag, local = est.get("tag", "?"), _version_local()
        if fase == "reiniciando" and local == tag:
            _update_log(f"Arranque con la actualizacion {tag} instalada")
        else:
            detalle = (f"La instalación de {tag} se cortó a mitad (corte de luz o cierre del sistema) "
                       f"y se volvió a {local}." if fase == "recuperada" else
                       f"La versión {tag} no arrancó y se volvió a {local} (ver restart_log.txt).")
            try:
                with app.app_context():
                    log_action("ERROR: la actualización no quedó instalada", detalle, nombre="Sistema")
            except Exception:
                pass
        try:
            flag.unlink()
        except OSError:
            pass
        return
    print(f"!!! ATENCION: se encontro .update_in_progress al arrancar — una "
          f"actualizacion anterior no termino de aplicarse y el sistema puede "
          f"estar en estado inconsistente (mezcla de archivos viejos y nuevos). "
          f"Revisar manualmente antes de operar. Detalle: {contenido[:500]!r}")
    try:
        with app.app_context():
            log_action("ERROR: actualización incompleta detectada al arrancar", contenido[:500])
    except Exception:
        pass

def init_db():
    schema = (BASE_DIR / "db" / "schema.sql").read_text()
    db = sqlite3.connect(DB_PATH)
    db.executescript(schema)

    # Migraciones seguras
    try:
        db.execute("ALTER TABLE usuarios ADD COLUMN eliminado INTEGER NOT NULL DEFAULT 0")
        db.commit()
    except Exception:
        pass
    try:
        db.execute("ALTER TABLE cierres_caja ADD COLUMN reabierta INTEGER NOT NULL DEFAULT 0")
        db.commit()
    except Exception:
        pass
    # Migración: tabla aperturas_caja
    db.execute("""CREATE TABLE IF NOT EXISTS aperturas_caja (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id INTEGER NOT NULL,
        fecha TEXT NOT NULL DEFAULT (date('now','localtime')),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    )""")
    db.commit()
    # Migración: cierre por turno (v2). Solo agrega columnas; los cierres viejos
    # quedan con version_calculo=1 y sus valores intactos.
    try:
        ccols = [r[1] for r in db.execute("PRAGMA table_info(cierres_caja)").fetchall()]
        for col, decl in (("efectivo_esperado", "REAL"), ("ventana_desde", "TEXT"), ("ventana_hasta", "TEXT"),
                          ("fondo_inicial", "REAL NOT NULL DEFAULT 0"),
                          ("version_calculo", "INTEGER NOT NULL DEFAULT 1"),
                          ("efectivo_no_contado", "INTEGER NOT NULL DEFAULT 0"),
                          # reapertura: el cierre queda "Reemplazado" (reabierta=1)
                          ("reabierto_at", "TEXT"), ("reabierto_por", "TEXT"), ("reabierto_motivo", "TEXT"),
                          # cierre automatico por corte: conteo_estado pendiente -> contado_tarde | sin_contar
                          ("cierre_automatico", "INTEGER NOT NULL DEFAULT 0"), ("conteo_estado", "TEXT"),
                          ("conteo_por", "TEXT"), ("conteo_at", "TEXT"), ("detectado_at", "TEXT"), ("aviso", "TEXT")):
            if col not in ccols:
                db.execute(f"ALTER TABLE cierres_caja ADD COLUMN {col} {decl}")
        acols = [r[1] for r in db.execute("PRAGMA table_info(aperturas_caja)").fetchall()]
        if "fondo_inicial" not in acols:
            db.execute("ALTER TABLE aperturas_caja ADD COLUMN fondo_inicial REAL NOT NULL DEFAULT 0")
        db.commit()
    except Exception as ex:
        print(f"[init_db] migracion de cierre por turno: {ex}")
    # Migración: columnas split payment en ordenes
    try:
        cols = [r[1] for r in db.execute("PRAGMA table_info(ordenes)").fetchall()]
        if 'forma_pago2' not in cols:
            db.execute("ALTER TABLE ordenes ADD COLUMN forma_pago2 TEXT DEFAULT ''")
        if 'monto_pago2' not in cols:
            db.execute("ALTER TABLE ordenes ADD COLUMN monto_pago2 REAL DEFAULT 0")
        if 'pago_modificado_at' not in cols:      # "Editar pago": ultima modificacion
            db.execute("ALTER TABLE ordenes ADD COLUMN pago_modificado_at TEXT")
        for col in ("anulada_motivo", "anulada_por"):   # "Anular con motivo" (mesa abierta)
            if col not in cols:
                db.execute(f"ALTER TABLE ordenes ADD COLUMN {col} TEXT")
        db.commit()
    except Exception:
        pass
    # Migración: columna color en usuarios
    try:
        ucols = [r[1] for r in db.execute("PRAGMA table_info(usuarios)").fetchall()]
        if 'color' not in ucols:
            db.execute("ALTER TABLE usuarios ADD COLUMN color TEXT DEFAULT '#e67e22'")
        db.commit()
    except Exception:
        pass
    # Migración: agregar rol 'owner' al CHECK constraint de usuarios
    try:
        chk = db.execute("SELECT sql FROM sqlite_master WHERE name='usuarios'").fetchone()
        if chk and "'owner'" not in chk[0]:
            db.execute("PRAGMA foreign_keys=OFF")
            db.execute("""CREATE TABLE usuarios_mig (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                nombre TEXT NOT NULL,
                rol TEXT NOT NULL CHECK(rol IN ('admin','caja','mesero','owner')),
                activo INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT 'now',
                eliminado INTEGER NOT NULL DEFAULT 0
            )""")
            db.execute("INSERT INTO usuarios_mig SELECT * FROM usuarios")
            db.execute("DROP TABLE usuarios")
            db.execute("ALTER TABLE usuarios_mig RENAME TO usuarios")
            db.execute("PRAGMA foreign_keys=ON")
            db.commit()
    except Exception:
        pass
    db.execute("""CREATE TABLE IF NOT EXISTS zonas (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre  TEXT NOT NULL UNIQUE
    )""")
    db.commit()
    # Importar zonas existentes de mesas si la tabla quedó vacía
    if db.execute("SELECT COUNT(*) FROM zonas").fetchone()[0] == 0:
        for (z,) in db.execute("SELECT DISTINCT zona FROM mesas WHERE zona IS NOT NULL").fetchall():
            try:
                db.execute("INSERT INTO zonas (nombre) VALUES (?)", (z,))
            except Exception:
                pass
        db.commit()

    # Seed si está vacío
    row = db.execute("SELECT COUNT(*) FROM usuarios").fetchone()
    if row[0] == 0:
        for u, p, n, r in [
            ("admin", hash_pw("admin123"), "Administrador", "admin"),
            ("caja",  hash_pw("caja123"),  "Cajero",        "caja"),
            ("mozo",  hash_pw("mozo123"),  "Mozo",          "mesero"),
        ]:
            db.execute("INSERT INTO usuarios (username,password,nombre,rol) VALUES (?,?,?,?)", (u,p,n,r))

        for nm, or_, col in [
            ("Bebidas Frías",1,"#0f3460"),("Bebidas Calientes",2,"#5d3a1a"),
            ("Desayunos",3,"#d68910"),("Platos Principales",4,"#c0392b"),
            ("Entradas",5,"#1e8449"),("Postres",6,"#7d3c98"),("Extras",7,"#626567"),
        ]:
            db.execute("INSERT INTO categorias (nombre,orden,color) VALUES (?,?,?)", (nm,or_,col))

        zonas = ["Ventana","Ventana","Centro","Centro","Centro","Centro","Fondo","Fondo","Fondo","Barra","Barra"]
        for i in range(1, 12):
            db.execute("INSERT INTO mesas (numero,nombre,capacidad,zona) VALUES (?,?,?,?)",
                       (i, f"Mesa {i}", 4, zonas[i-1]))

        for k, v in [("nombre_local","Mi Comedor & Bar"),("direccion",""),("telefono",""),
                      ("logo",""),("logo_ticket",""),("ticket_pie","!Gracias por su visita!"),
                      ("moneda","$"),("printer_ip",""),("printer_nombre","POS")]:
            db.execute("INSERT OR IGNORE INTO config (clave,valor) VALUES (?,?)", (k, v))
        db.commit()
        print("  Datos iniciales OK  |  admin/admin123  |  caja/caja123  |  mozo/mozo123")

    # Migración: agregar claves de config nuevas si no existen
    for k, v in [("logo_ticket",""),("printer_ip",""),("printer_nombre","POS-80C"),
                 ("cocina_activa","1"),("barra_activa","1"),
                 ("printer_ip_barra",""),("printer_nombre_barra",""),
                 ("mostrar_nombre","1")]:
        db.execute("INSERT OR IGNORE INTO config (clave,valor) VALUES (?,?)", (k, v))
    # Migración: columna sector en categorias
    try:
        db.execute("ALTER TABLE categorias ADD COLUMN sector TEXT DEFAULT 'cocina'")
    except Exception:
        pass
    # Migración: columna referencia en ordenes
    try:
        db.execute("ALTER TABLE ordenes ADD COLUMN referencia TEXT DEFAULT ''")
    except Exception:
        pass
    # Migración: hora del pre-ticket emitido (NULL = sin pre-ticket vigente)
    if "preticket_at" not in [r[1] for r in db.execute("PRAGMA table_info(ordenes)").fetchall()]:
        db.execute("ALTER TABLE ordenes ADD COLUMN preticket_at TEXT DEFAULT NULL")
    # Migración: cobro parcial. parcial_de = orden original de la que se separó un cobro
    # parcial (NULL = orden normal); cobrado_por = usuario que cobró (también el cobro
    # total); anulada_at = hora de anulación de un parcial (cerrada_at sigue siendo la
    # hora del cobro). Solo columnas nuevas, sin tocar el CHECK de estado.
    _ocols = [r[1] for r in db.execute("PRAGMA table_info(ordenes)").fetchall()]
    for _col, _decl in (("parcial_de", "INTEGER"), ("cobrado_por", "TEXT"), ("anulada_at", "TEXT")):
        if _col not in _ocols:
            db.execute(f"ALTER TABLE ordenes ADD COLUMN {_col} {_decl}")
    # Migración: cuentas individuales. mesas.tipo = 'mesa' (las de siempre) o 'individual'
    # (cuentas de una persona, ver _ind_sincronizar_en); ordenes.mesa_ref = «Mesa» opcional
    # de la individual (texto libre corto). Solo columnas nuevas con valor por defecto.
    if "tipo" not in [r[1] for r in db.execute("PRAGMA table_info(mesas)").fetchall()]:
        db.execute("ALTER TABLE mesas ADD COLUMN tipo TEXT NOT NULL DEFAULT 'mesa'")
    if "mesa_ref" not in _ocols:
        db.execute("ALTER TABLE ordenes ADD COLUMN mesa_ref TEXT DEFAULT ''")
    # Migración 1.0.20: descuento_pct = el % del descuento cuando se cargó en % (NULL = en $, como
    # siempre; ordenes.descuento sigue siendo el monto en $). Al final, después de mesa_ref.
    if "descuento_pct" not in _ocols:
        db.execute("ALTER TABLE ordenes ADD COLUMN descuento_pct REAL DEFAULT NULL")
    db.commit()
    # Migración: tabla activity_log
    db.execute("""CREATE TABLE IF NOT EXISTS activity_log (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_nombre TEXT NOT NULL DEFAULT '',
        usuario_color  TEXT DEFAULT '',
        accion         TEXT NOT NULL,
        detalle        TEXT DEFAULT '',
        created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    )""")
    # Migración: columna usuario_color en activity_log existente
    try:
        lcols = [r[1] for r in db.execute("PRAGMA table_info(activity_log)").fetchall()]
        if 'usuario_color' not in lcols:
            db.execute("ALTER TABLE activity_log ADD COLUMN usuario_color TEXT DEFAULT ''")
        db.commit()
    except Exception:
        pass
    # Pantalla "Registro": filtra el log por fecha-hora
    db.execute("CREATE INDEX IF NOT EXISTS idx_activity_log_created ON activity_log(created_at)")
    db.commit()
    # Se chequea recién acá (no antes) porque log_action() necesita que la
    # tabla activity_log ya exista.
    _check_update_flag()
    # Migración 1.0.19: claves que ya no usa nada (el actualizador no usa token ni repo
    # configurable desde 1.0.19). Se borran sin leer sus valores; idempotente.
    _sin_uso = [r[0] for r in db.execute(
        "SELECT clave FROM config WHERE clave IN ('github_token','github_repo') ORDER BY clave")]
    if _sin_uso:
        db.execute("DELETE FROM config WHERE clave IN ('github_token','github_repo')")
        db.commit()
        try:
            with app.app_context():
                log_action("Configuración: se quitaron claves sin uso", ", ".join(_sin_uso), nombre="Sistema")
        except Exception:
            pass
    # Migración: tablas delivery
    db.execute("""CREATE TABLE IF NOT EXISTS pedidos_delivery (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre         TEXT NOT NULL,
        telefono       TEXT DEFAULT '',
        direccion      TEXT DEFAULT '',
        forma_pago     TEXT DEFAULT 'efectivo',
        hora_entrega   TEXT NOT NULL,
        estado         TEXT DEFAULT 'pendiente',
        total          REAL DEFAULT 0,
        observaciones  TEXT DEFAULT '',
        usuario_nombre TEXT DEFAULT '',
        fecha          TEXT NOT NULL DEFAULT (date('now','localtime')),
        created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        entregado_at   TEXT
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS pedido_delivery_items (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        pedido_id       INTEGER NOT NULL,
        producto_id     INTEGER,
        nombre_snapshot TEXT NOT NULL,
        precio_snapshot REAL NOT NULL DEFAULT 0,
        cantidad        INTEGER NOT NULL DEFAULT 1,
        notas           TEXT DEFAULT '',
        created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    )""")
    # Migración: sector (cocina/barra) guardado en el item al venderlo. Los items viejos
    # (NULL) usan el sector ACTUAL de la categoria del producto (ver _SQL_SECTOR_ITEM).
    try:
        for tabla in ("orden_items", "pedido_delivery_items"):
            cols = [r[1] for r in db.execute(f"PRAGMA table_info({tabla})").fetchall()]
            if "sector" not in cols:
                db.execute(f"ALTER TABLE {tabla} ADD COLUMN sector TEXT")
        db.commit()
    except Exception as ex:
        print(f"[init_db] migracion sector de items: {ex}")
    # Migración: delivery cancelado con motivo (no se borra: queda estado 'cancelado').
    try:
        dcols = [r[1] for r in db.execute("PRAGMA table_info(pedidos_delivery)").fetchall()]
        for col in ("cancelado_at", "cancelado_por", "cancelado_motivo"):
            if col not in dcols:
                db.execute(f"ALTER TABLE pedidos_delivery ADD COLUMN {col} TEXT")
        db.commit()
    except Exception as ex:
        print(f"[init_db] migracion delivery cancelado: {ex}")
    # Migración: tabla bar_ventas
    db.execute("""CREATE TABLE IF NOT EXISTS bar_ventas (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        producto_id     INTEGER,
        producto_nombre TEXT NOT NULL,
        precio          REAL NOT NULL DEFAULT 0,
        usuario_nombre  TEXT DEFAULT '',
        fecha           TEXT NOT NULL DEFAULT (date('now','localtime')),
        created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    )""")
    # Migración: medio de pago de la venta de mostrador (vacio en las fichas viejas = efectivo)
    if "medio_pago" not in [r[1] for r in db.execute("PRAGMA table_info(bar_ventas)").fetchall()]:
        db.execute("ALTER TABLE bar_ventas ADD COLUMN medio_pago TEXT DEFAULT ''")
    bcols = [r[1] for r in db.execute("PRAGMA table_info(bar_ventas)").fetchall()]
    for col in ("anulada_at", "anulada_por", "anulada_motivo"):     # ficha anulada: no cuenta
        if col not in bcols:
            db.execute(f"ALTER TABLE bar_ventas ADD COLUMN {col} TEXT")
    # 1.0.21: impresos de caja que salieron (tipo: apertura -> aperturas_caja.id; reapertura y cierre ->
    # cierres_caja.id). Tabla aparte: las filas de cierres_caja van enteras en las respuestas de la API.
    db.execute("""CREATE TABLE IF NOT EXISTS impresiones_caja (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo       TEXT NOT NULL,
        ref_id     INTEGER NOT NULL,
        impreso_at TEXT NOT NULL,
        usuario    TEXT NOT NULL DEFAULT ''
    )""")
    db.commit()
    _migrar_formatos(db)
    _migrar_orden_productos(db)
    _migrar_tokens_revocados(db)
    _migrar_sesiones_desde(db)
    _migrar_debe_cambiar_clave(db)
    db.close()

# ─── FORMATOS POR CATEGORIA (porción / media / completa, media pinta / pinta…) ─
# Modelo:
#  - categorias.usa_formatos: interruptor "Vender en formatos" (0 por defecto).
#  - formatos: pertenecen a UNA categoria. nombre, valor como FRACCION EXACTA (num/den
#    enteros > 0, guardada tal como se escribio: 8/8 queda 8/8 y vale 1), orden, activo
#    y es_referencia. Exactamente una referencia por categoria, con valor 1.
#  - productos.precio ES el precio base = el precio del formato de referencia.
#  - producto_formatos: que formatos de SU categoria vende cada producto, con recargo_pct
#    o precio_fijo opcionales. Sin formatos activos (o categoria sin "Vender en
#    formatos") el producto se vende como siempre.
#  - Foto en cada item vendido (orden_items, pedido_delivery_items, bar_ventas):
#    presentacion_id (= id del formato) y presentacion_nombre. Las columnas conservan el
#    nombre de la version de prueba; NULL en las ventas anteriores.
# Sin datos de fabrica: cada categoria arranca sin formatos. La migracion solo AGREGA.
REDONDEOS_PERMITIDOS     = (10, 20, 50, 100, 500)
REDONDEO_DEFAULT         = 10

def _migrar_formatos(db):
    ccols = [r[1] for r in db.execute("PRAGMA table_info(categorias)").fetchall()]
    if "usa_formatos" not in ccols:
        db.execute("ALTER TABLE categorias ADD COLUMN usa_formatos INTEGER NOT NULL DEFAULT 0")
    # 1.0.21: «Permitir modificar por cajero» (ver PRODUCTOS DEL CAJERO)
    if "cajero_edita" not in ccols:
        db.execute("ALTER TABLE categorias ADD COLUMN cajero_edita INTEGER NOT NULL DEFAULT 0")
    db.execute("""CREATE TABLE IF NOT EXISTS formatos (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        categoria_id  INTEGER NOT NULL REFERENCES categorias(id),
        nombre        TEXT    NOT NULL,
        num           INTEGER NOT NULL CHECK(num > 0),
        den           INTEGER NOT NULL CHECK(den > 0),
        orden         INTEGER NOT NULL DEFAULT 0,
        activo        INTEGER NOT NULL DEFAULT 1,
        es_referencia INTEGER NOT NULL DEFAULT 0
    )""")
    db.execute("CREATE INDEX IF NOT EXISTS idx_formatos_cat ON formatos(categoria_id)")
    db.execute("""CREATE TABLE IF NOT EXISTS producto_formatos (
        producto_id INTEGER NOT NULL REFERENCES productos(id),
        formato_id  INTEGER NOT NULL REFERENCES formatos(id),
        activo      INTEGER NOT NULL DEFAULT 1,
        recargo_pct REAL,
        precio_fijo REAL,
        PRIMARY KEY (producto_id, formato_id)
    )""")
    for tabla in ("orden_items", "pedido_delivery_items", "bar_ventas"):
        cols = [r[1] for r in db.execute(f"PRAGMA table_info({tabla})").fetchall()]
        if "presentacion_id" not in cols:
            db.execute(f"ALTER TABLE {tabla} ADD COLUMN presentacion_id INTEGER")
        if "presentacion_nombre" not in cols:
            db.execute(f"ALTER TABLE {tabla} ADD COLUMN presentacion_nombre TEXT")
    db.execute("INSERT OR IGNORE INTO config (clave,valor) VALUES ('redondeo_precios', ?)",
               (str(REDONDEO_DEFAULT),))
    db.commit()
    _migrar_presentaciones_a_formatos(db)

def _migrar_presentaciones_a_formatos(db):
    """Solo donde corrio la version de prueba con catalogo GLOBAL (presentaciones /
    producto_presentaciones; en una instalacion nueva esas tablas no existen). Una sola
    vez (formatos y producto_formatos vacios). Cada categoria con productos configurados
    recibe una copia del catalogo como formatos (factor -> fraccion exacta; el de factor 1
    es la referencia), queda con usa_formatos=1, y cada producto conserva su configuracion.
    La primera categoria CONSERVA los ids de las presentaciones: las ventas ya hechas
    (presentacion_id) siguen apuntando al formato correcto sin modificarlas."""
    tablas = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if not {"presentaciones", "producto_presentaciones"} <= tablas:
        return
    if (db.execute("SELECT COUNT(*) FROM formatos").fetchone()[0]
            or db.execute("SELECT COUNT(*) FROM producto_formatos").fetchone()[0]):
        return
    pres = [dict(zip(("id", "nombre", "factor", "orden", "activo"), r)) for r in
            db.execute("SELECT id,nombre,factor,orden,activo FROM presentaciones ORDER BY orden,id")]
    filas = db.execute("""SELECT pp.producto_id, pp.presentacion_id, pp.activo, pp.recargo_pct, pp.precio_fijo,
                                 p.categoria_id
                          FROM producto_presentaciones pp JOIN productos p ON p.id=pp.producto_id""").fetchall()
    if not pres or not filas:
        return
    cats = sorted({f[5] for f in filas})
    ref = next((x["id"] for x in pres if x["activo"] and _Fr(str(x["factor"])) == 1), None)
    usados = set()
    try:
        for cat in cats:
            mapa = {}
            for x in pres:
                fr = _Fr(str(x["factor"])).limit_denominator(10000)
                cols = (cat, x["nombre"], fr.numerator, fr.denominator, x["orden"], x["activo"],
                        1 if x["id"] == ref else 0)
                if x["id"] not in usados:
                    db.execute("INSERT INTO formatos (id,categoria_id,nombre,num,den,orden,activo,es_referencia) "
                               "VALUES (?,?,?,?,?,?,?,?)", (x["id"],) + cols)
                    usados.add(x["id"]); mapa[x["id"]] = x["id"]
                else:
                    mapa[x["id"]] = db.execute("INSERT INTO formatos (categoria_id,nombre,num,den,orden,activo,es_referencia) "
                                               "VALUES (?,?,?,?,?,?,?)", cols).lastrowid
            if ref is not None:
                db.execute("UPDATE categorias SET usa_formatos=1 WHERE id=?", (cat,))
            for f in filas:
                if f[5] == cat:
                    db.execute("INSERT INTO producto_formatos (producto_id,formato_id,activo,recargo_pct,precio_fijo) "
                               "VALUES (?,?,?,?,?)", (f[0], mapa[f[1]], f[2], f[3], f[4]))
        db.commit()
        print(f"[init_db] presentaciones migradas a formatos por categoria: {cats}")
    except Exception as ex:
        db.rollback()
        print(f"[init_db] migracion presentaciones -> formatos: {ex}")

# ── Orden de productos (ubicacion en las estanterias del local) ────────────────
# productos.orden: entero >= 1 o NULL. Es por categoria (puede repetirse: el nombre
# desempata). Nunca se infiere del nombre: hay marcas con numeros ("69", "86").
# Ordenar: por orden ascendente NUMERICO, los NULL al final, y por nombre dentro de cada
# grupo; siempre respetando el orden de las categorias.
_SQL_ORDEN_PRODUCTOS = "(p.orden IS NULL), p.orden, p.nombre"

def _migrar_orden_productos(db):
    cols = [r[1] for r in db.execute("PRAGMA table_info(productos)").fetchall()]
    if "orden" not in cols:
        db.execute("ALTER TABLE productos ADD COLUMN orden INTEGER")
    db.execute("INSERT OR IGNORE INTO config (clave,valor) VALUES ('mostrar_orden','1')")
    db.commit()

# ─── Sesiones cerradas ─────────────────────────────────────────────────────────
# Los tokens son HMAC sin estado (12 h). Cerrar sesión borraba solo la cookie: el
# token seguía sirviendo hasta vencer (por ejemplo, el guardado en el navegador o
# uno copiado). Al cerrar sesión se anota la huella (sha256) de ESE token hasta su
# vencimiento; auth_required la rechaza. Es por token, no por usuario: cerrar sesión
# en un celular no saca al mismo usuario de otro dispositivo.
def _migrar_sesiones_desde(db):
    """usuarios.sesiones_desde: hora (epoch, con fracción) del último cambio de
    contraseña; los tokens emitidos antes se rechazan. NULL = nunca se cambió."""
    cols = [r[1] for r in db.execute("PRAGMA table_info(usuarios)").fetchall()]
    if "sesiones_desde" not in cols:
        db.execute("ALTER TABLE usuarios ADD COLUMN sesiones_desde REAL")
    db.commit()

def _migrar_debe_cambiar_clave(db):
    """usuarios.debe_cambiar_clave: 1 = tiene que elegir una contraseña nueva al entrar.
    Al actualizar arranca en 0 para TODOS (no se obliga a nadie de golpe)."""
    cols = [r[1] for r in db.execute("PRAGMA table_info(usuarios)").fetchall()]
    if "debe_cambiar_clave" not in cols:
        db.execute("ALTER TABLE usuarios ADD COLUMN debe_cambiar_clave INTEGER NOT NULL DEFAULT 0")
    db.commit()

def _migrar_tokens_revocados(db):
    db.execute("""CREATE TABLE IF NOT EXISTS tokens_revocados (
        huella TEXT PRIMARY KEY,
        exp    INTEGER NOT NULL
    )""")
    # Limpieza al arrancar: un token vencido ya es rechazado por verify_token,
    # su registro no sirve para nada.
    db.execute("DELETE FROM tokens_revocados WHERE exp < ?", (int(time.time()),))
    db.commit()

# Limpieza diaria: la hace el primer pedido autenticado cuando pasaron 24 h desde la
# última (sin hilo aparte: si nadie usa el sistema tampoco se agregan registros).
# También se limpia al arrancar (init_db) y en cada cierre de sesión.
_PURGA_TOKENS_CADA = 86400
_ultima_purga_tokens = time.time()           # init_db acaba de limpiar al arrancar

def _purgar_tokens_vencidos(forzar=False):
    global _ultima_purga_tokens
    ahora = time.time()
    if not forzar and ahora - _ultima_purga_tokens < _PURGA_TOKENS_CADA:
        return False
    _ultima_purga_tokens = ahora
    q("DELETE FROM tokens_revocados WHERE exp < ?", (int(ahora),))
    return True

def _huella_token(token):
    return hashlib.sha256(token.encode()).hexdigest()

def _token_revocado(token):
    return qone("SELECT 1 FROM tokens_revocados WHERE huella=?", (_huella_token(token),)) is not None

def _token_de_request():
    """El token como lo lee auth_required: cabecera Authorization o cookie «token».
    Ya no se acepta ?token= en la URL: quedaba en el historial del navegador y en el
    log de peticiones. Las ventanas de impresión son del mismo origen y mandan la cookie."""
    token = request.headers.get("Authorization", "").replace("Bearer ", "")
    return token or request.cookies.get("token", "")

_HTML_SIN_SESION = """<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Sesión vencida</title>
<style>body{font-family:sans-serif;padding:24px;text-align:center;color:#333}</style></head>
<body data-sin-sesion="1"><p><b>La sesión de esta ventana venció.</b></p>
<p>Volvé a iniciar sesión en ComedorBar y probá de nuevo.</p></body></html>"""

def _no_autenticado():
    """401. Las páginas /print/ se abren en una ventana aparte: ahí va una página legible
    (con data-sin-sesion para que printWindow no la mande a la impresora); el resto, JSON."""
    if request.path.startswith("/print/"):
        return Response(_HTML_SIN_SESION, status=401, mimetype="text/html")
    return jsonify({"error": "No autenticado"}), 401

class OrdenError(ValueError):
    """Orden de producto invalido: 400."""

def _orden_valido(v):
    """None/'' -> None (sin orden). Entero >= 1 (3, '3', 3.0) -> int. Otra cosa -> OrdenError."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, bool):
        raise OrdenError("Orden inválido")
    if isinstance(v, int):
        n = v
    elif isinstance(v, float):
        if not v.is_integer():
            raise OrdenError(f"Orden inválido «{v}»: tiene que ser un número entero")
        n = int(v)
    else:
        t = str(v).strip()
        if not _re_red.fullmatch(r"\d{1,6}", t):
            raise OrdenError(f"Orden inválido «{t[:20]}»: tiene que ser un número entero mayor que 0")
        n = int(t)
    if not 1 <= n <= 999999:
        raise OrdenError(f"Orden inválido «{n}»: tiene que ser mayor que 0")
    return n

def _orden_txt(v):
    return "sin orden" if v is None else str(v)

# ── Calculo del precio de venta ──────────────────────────────────────────────
# UNICA fuente del precio: mesas, delivery, barra, carta y vistas previas llaman a
# _precio_venta() / _calc_precio(). El cliente nunca manda el precio de un producto.
# Precedencia (el primero que exista):
#   1. precio_fijo del formato en ese producto -> tal cual, SIN redondeo.
#   2. recargo_pct del producto para ese formato.
#   3. sin recargo.
# 2 y 3: precio_base x valor x (1 + recargo/100) con FRACCIONES EXACTAS (1/3 incluido,
# sin floats) y redondeo half-up al multiplo de redondeo_precios UNA sola vez al final.
# Si el valor es 1 y no hay recargo (o es 0) NO se redondea: precio_base exacto.
import math as _math
from fractions import Fraction as _Fr

class PrecioError(ValueError):
    """Pedido de precio o formato invalido: 400."""

def _fr(x):
    """Fraccion exacta desde int, float (por su repr corto), Decimal, str o (num, den)."""
    if isinstance(x, _Fr):
        return x
    if isinstance(x, tuple):
        return _Fr(int(x[0]), int(x[1]))
    if isinstance(x, bool):
        raise ValueError("booleano")
    return _Fr(str(x).strip())

def _redondear(valor, multiplo):
    """Al multiplo mas cercano, half-up exacto (2325 a 50 -> 2350; 2275 -> 2300)."""
    m = int(multiplo)
    return _math.floor(_fr(valor) / m + _Fr(1, 2)) * m

def _num(v):
    """-> int si es entero, si no float (para JSON y REAL de sqlite)."""
    v = _fr(v)
    return v.numerator if v.denominator == 1 else float(v)

def _valor_txt(num, den):
    return f"{num}" if int(den) == 1 else f"{num}/{den}"

def _valor_dec(num, den):
    return round(int(num) / int(den), 4)          # solo para mostrar

def _parse_valor(v):
    """'1/8', '8/8', '1/3', '0,125', '0.5', '4' -> (num, den). Una fraccion queda tal como
    se escribio; un decimal (hasta 4 cifras) pasa a su fraccion exacta. Vacio, cero,
    negativo o texto -> PrecioError."""
    if isinstance(v, bool):
        raise PrecioError("Valor inválido")
    s = (repr(v) if isinstance(v, float) else str(v if v is not None else "")).strip().replace(" ", "")
    m = _re_red.fullmatch(r"(\d{1,6})/(\d{1,6})", s)
    if m:
        num, den = int(m.group(1)), int(m.group(2))
        if num <= 0 or den <= 0:
            raise PrecioError(f"Valor inválido «{s}»: tiene que ser mayor que 0")
        return num, den
    m = _re_red.fullmatch(r"(\d{1,6})(?:[.,](\d{1,4}))?", s)
    if m:
        fr = _Fr(m.group(1) + "." + (m.group(2) or "0"))
        if fr <= 0:
            raise PrecioError(f"Valor inválido «{s}»: tiene que ser mayor que 0")
        return fr.numerator, fr.denominator
    raise PrecioError(f"Valor inválido «{s or 'vacío'}»: escribí una fracción (1/3) o un número (0,125), mayor que 0")

def _redondeo_actual():
    try:
        r = int(qone("SELECT valor FROM config WHERE clave='redondeo_precios'")[0])
    except Exception:
        return REDONDEO_DEFAULT
    return r if r in REDONDEOS_PERMITIDOS else REDONDEO_DEFAULT

def _calc_precio(precio_base, valor, recargo_pct=None, precio_fijo=None, redondeo=None):
    """Funcion pura. valor: fraccion del formato (Fraction, (num, den) o numero).
    Devuelve {precio, origen, origen_txt, automatico, redondeado}. origen: fijo |
    recargo_producto | automatico. 'automatico' = precio sin el fijo (aviso del 15 %)."""
    redondeo = redondeo or REDONDEO_DEFAULT
    base, val = _fr(precio_base or 0), _fr(valor)
    rec = _fr(recargo_pct) if recargo_pct not in (None, "") else None
    if rec is not None and rec == 0:
        rec = None                               # recargo 0 = sin recargo
    crudo = base * val * ((100 + rec) / 100 if rec is not None else 1)
    redondea = val != 1 or rec is not None
    auto = _redondear(crudo, redondeo) if redondea else crudo
    if auto < 0:
        auto = 0
    if precio_fijo not in (None, ""):
        return {"precio": _num(precio_fijo), "origen": "fijo", "origen_txt": "fijo",
                "automatico": _num(auto), "redondeado": False}
    if rec is not None:
        txt = f"recargo producto {'+' if rec > 0 else ''}{_num(rec)}%"
        return {"precio": _num(auto), "origen": "recargo_producto", "origen_txt": txt,
                "automatico": _num(auto), "redondeado": redondea}
    return {"precio": _num(auto), "origen": "automatico", "origen_txt": "automático",
            "automatico": _num(auto), "redondeado": redondea}

_SQL_FORMATOS_PRODUCTO = """SELECT pf.producto_id, f.id, f.nombre, f.num, f.den, f.orden, f.activo AS activo_formato,
                                   f.es_referencia, pf.activo, pf.recargo_pct, pf.precio_fijo
                            FROM producto_formatos pf JOIN formatos f ON f.id=pf.formato_id
                            JOIN productos p ON p.id=pf.producto_id JOIN categorias c ON c.id=p.categoria_id
                            WHERE f.categoria_id=p.categoria_id {cond} ORDER BY f.orden, f.id"""
_COND_FORMATO_VENDIBLE = "AND pf.activo=1 AND f.activo=1 AND c.usa_formatos=1"

def _con_valor(r):
    r = dict(r); r["valor"] = _Fr(r["num"], r["den"]); return r

def _formatos_de(producto_id, solo_activos=True):
    """Formatos configurados del producto (de SU categoria). solo_activos: los que se
    venden (activos en el producto y en la categoria, y categoria con usa_formatos)."""
    cond = "AND pf.producto_id=? " + (_COND_FORMATO_VENDIBLE if solo_activos else "")
    return [_con_valor(r) for r in q(_SQL_FORMATOS_PRODUCTO.format(cond=cond), (producto_id,))]

def _formatos_activos_por_producto():
    """{producto_id: [formatos que se venden]} en una sola consulta (listados)."""
    por = {}
    for r in q(_SQL_FORMATOS_PRODUCTO.format(cond=_COND_FORMATO_VENDIBLE)):
        por.setdefault(r["producto_id"], []).append(_con_valor(r))
    return por

def _formato_defecto(lista):
    """El de referencia si el producto lo vende; si no, el primero por orden."""
    return next((x for x in lista if x["es_referencia"]), lista[0])

def _nombre_con_formato(nombre, formato):
    return f"{nombre} – {formato}"

def _precio_venta(prod, formato_id=None, redondeo=None):
    """Precio y foto para VENDER prod (dict con id, nombre, precio). Devuelve
    {precio, presentacion_id, presentacion_nombre, nombre_snapshot, origen} (las claves
    presentacion_* son las columnas de la foto; guardan el formato).
    - Sin formatos que se vendan: precio = productos.precio exacto, nombre de siempre,
      formato NULL. Si igual mandan formato_id -> PrecioError.
    - Con formatos: sin formato_id usa el de referencia (o el primero activo). Uno
      inexistente, inactivo o de otra categoria -> PrecioError."""
    fmts = _formatos_de(prod["id"])
    if formato_id in ("", None):
        formato_id = None
    else:
        try:
            formato_id = int(formato_id)
        except (TypeError, ValueError):
            raise PrecioError("Formato inválido")
    if not fmts:
        if formato_id is not None:
            raise PrecioError(f"{prod['nombre']} no se vende en formatos")
        return {"precio": prod["precio"] or 0, "presentacion_id": None, "presentacion_nombre": None,
                "nombre_snapshot": prod["nombre"], "origen": "automatico"}
    if formato_id is None:
        f = _formato_defecto(fmts)
    else:
        f = next((x for x in fmts if x["id"] == formato_id), None)
        if not f:
            raise PrecioError(f"El formato no existe o no está activo para {prod['nombre']}")
    c = _calc_precio(prod["precio"], f["valor"], f["recargo_pct"], f["precio_fijo"], redondeo or _redondeo_actual())
    return {"precio": c["precio"], "presentacion_id": f["id"], "presentacion_nombre": f["nombre"],
            "nombre_snapshot": _nombre_con_formato(prod["nombre"], f["nombre"]), "origen": c["origen"]}

def _formatos_venta(prod, redondeo, ver_detalle=False, fmts=None):
    """Lista para las pantallas de venta: [{id, nombre, precio, defecto}]; con ver_detalle
    (admin/owner) tambien valor, es_referencia, recargo_pct, precio_fijo y origen."""
    if fmts is None:
        fmts = _formatos_de(prod["id"])
    if not fmts:
        return []
    defecto = _formato_defecto(fmts)["id"]
    out = []
    for f in fmts:
        c = _calc_precio(prod["precio"], f["valor"], f["recargo_pct"], f["precio_fijo"], redondeo)
        it = {"id": f["id"], "nombre": f["nombre"], "precio": c["precio"], "defecto": f["id"] == defecto}
        if ver_detalle:
            it.update(valor=_valor_txt(f["num"], f["den"]), es_referencia=bool(f["es_referencia"]),
                      recargo_pct=f["recargo_pct"], precio_fijo=f["precio_fijo"],
                      origen=c["origen"], origen_txt=c["origen_txt"], automatico=c["automatico"])
        out.append(it)
    return out

def _valida_formato_cfg(it):
    """Valida {recargo_pct, precio_fijo} de un formato de producto. Devuelve (recargo,
    fijo) normalizados (None si vacios) o levanta PrecioError."""
    def num(v, campo):
        if v in (None, ""):
            return None
        try:
            return _fr(v)
        except Exception:
            raise PrecioError(f"{campo} inválido")
    rec  = num(it.get("recargo_pct"), "Recargo %")
    fijo = num(it.get("precio_fijo"), "Precio fijo")
    if rec is not None and not (-100 <= rec <= 500):
        raise PrecioError("El recargo % tiene que estar entre -100 y 500")
    if fijo is not None and fijo < 0:
        raise PrecioError("El precio fijo no puede ser negativo")
    return (_num(rec) if rec is not None else None, _num(fijo) if fijo is not None else None)

# ─── AUTH ─────────────────────────────────────────────────────────────────────
ROLES_LOG = ("caja", "admin", "owner")     # el log (panel) no lo ven los mozos

@app.get("/api/log")
@auth_required
def get_log():
    if g.user["rol"] not in ROLES_LOG:
        return jsonify({"error": "Sin permiso"}), 403
    limit = min(int(request.args.get("limit", 20)), 100)
    rows  = rows_to_list(q(
        "SELECT id,usuario_nombre,usuario_color,accion,detalle,created_at FROM activity_log ORDER BY id DESC LIMIT ?",
        (limit,)))
    # Mapa color actual por nombre de usuario (para entradas sin color o con color viejo)
    color_map = {r["nombre"]: (r["color"] or "#e67e22")
                 for r in q("SELECT nombre, color FROM usuarios WHERE eliminado=0")}
    for row in rows:
        # El color actual del usuario tiene prioridad sobre el guardado en el log
        row["usuario_color"] = color_map.get(row["usuario_nombre"]) or row.get("usuario_color") or "#e67e22"
    return jsonify(rows)

# ─── Registro (log completo, solo admin y owner) ──────────────────────────────
ROLES_REGISTRO = ("admin", "owner")
REGISTRO_POR_PAGINA = 50

def _sin_permiso_registro():
    if g.user["rol"] not in ROLES_REGISTRO:
        return jsonify({"error": "Sin permiso"}), 403
    return None

def _fecha_estricta(v):
    try:
        return date.fromisoformat(str(v).strip()).isoformat()
    except Exception:
        return None

@app.get("/api/log/acciones")
@auth_required
def log_acciones():
    """Valores para los filtros de la pantalla Registro: acciones y usuarios del log."""
    if (r := _sin_permiso_registro()): return r
    return jsonify({
        "acciones": [x[0] for x in q("SELECT DISTINCT accion FROM activity_log WHERE accion<>'' ORDER BY accion")],
        "usuarios": [x[0] for x in q("SELECT DISTINCT usuario_nombre FROM activity_log WHERE usuario_nombre<>'' ORDER BY usuario_nombre")],
    })

@app.get("/api/log/buscar")
@auth_required
def log_buscar():
    """Log por JORNADAS desde..hasta (con el corte; por defecto la actual), accion y
    usuario exactos (opcionales), de a 50, el mas nuevo primero. El texto va tal cual:
    lo escapa la pantalla."""
    if (r := _sin_permiso_registro()): return r
    a = request.args
    hoy = jornada_de(_ahora()).isoformat()
    desde = _fecha_estricta(a.get("desde")) if a.get("desde") else hoy
    hasta = _fecha_estricta(a.get("hasta")) if a.get("hasta") else desde
    if not desde or not hasta:
        return jsonify({"error": "Fecha inválida (AAAA-MM-DD)"}), 400
    if hasta < desde:
        return jsonify({"error": "La fecha 'hasta' es anterior a 'desde'"}), 400
    try:
        pagina = int(a.get("pagina", 1))
    except (TypeError, ValueError):
        return jsonify({"error": "Página inválida"}), 400
    pagina = max(pagina, 1)
    # Comparacion de texto (usa el indice): created_at es 'AAAA-MM-DD HH:MM:SS'
    ini = inicio_jornada(desde).strftime("%Y-%m-%d %H:%M:%S")
    fin = (inicio_jornada(hasta) + _td_jornada(days=1)).strftime("%Y-%m-%d %H:%M:%S")
    where, args = ["created_at >= ?", "created_at < ?"], [ini, fin]
    for campo, col in (("accion", "accion"), ("usuario", "usuario_nombre")):
        v = str(a.get(campo) or "").strip()
        if v:
            where.append(f"{col} = ?"); args.append(v)
    w = " AND ".join(where)
    total = int(qone(f"SELECT COUNT(*) FROM activity_log WHERE {w}", args)[0] or 0)
    paginas = max(1, -(-total // REGISTRO_POR_PAGINA))
    filas = rows_to_list(q(
        f"SELECT id, usuario_nombre, usuario_color, accion, detalle, created_at FROM activity_log WHERE {w} "
        f"ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
        args + [REGISTRO_POR_PAGINA, (pagina - 1) * REGISTRO_POR_PAGINA]))
    color_map = {x["nombre"]: (x["color"] or "#e67e22") for x in q("SELECT nombre, color FROM usuarios WHERE eliminado=0")}
    for f in filas:
        f["usuario_color"] = color_map.get(f["usuario_nombre"]) or f.get("usuario_color") or "#e67e22"
    return jsonify({"filas": filas, "total": total, "pagina": pagina, "paginas": paginas,
                    "por_pagina": REGISTRO_POR_PAGINA, "desde": desde, "hasta": hasta,
                    "ventana": {"desde": ini, "hasta": fin}})

# ─── Límite de intentos de login ──────────────────────────────────────────────
# Pensado para que alguien en la red local NO pueda dejar afuera a un usuario legítimo:
#   - por PAR (usuario escrito, IP): 5 fallos en 10 min -> 5 min bloqueado ese par;
#   - por IP: 15 fallos en 10 min (cualquier usuario) -> 10 min bloqueada esa IP.
# No hay bloqueo global por usuario: desde otra IP el mismo usuario entra normal.
# Durante el bloqueo se responde 429 con el mismo texto aunque la clave sea correcta y
# exista o no el usuario (no sirve para adivinar). Un login correcto borra el contador del
# par. IP = request.remote_addr: NO se miran X-Forwarded-For ni cabeceras de proxy (el
# servidor atiende directo; detrás de un túnel/proxy habría que agregar una opción explícita
# con la IP del proxy de confianza). Estado en memoria: se reinicia con el servidor.
# --restablecer-password (consola) no pasa por acá. El límite de la clave propia
# (_verificar_clave_propia: cambiar clave, etc.) es otro, por usuario, y no se toca.
_LOGIN_VENTANA = 600
_LOGIN_PAR_MAX, _LOGIN_PAR_BLOQUEO = 5, 300
_LOGIN_IP_MAX, _LOGIN_IP_BLOQUEO = 15, 600
_LOGIN_LIMPIEZA_CADA = 60
_LOGIN_MAX_ENTRADAS = 20000          # tope de memoria: si se pasa, se descartan las más viejas
_login_reloj = time.time             # inyectable en las pruebas
_login_lock = __import__("threading").Lock()
_login_par = {}                      # (usuario, ip) -> {"fallos": [t], "hasta": t, "log": t}
_login_ip = {}                       # ip -> {"fallos": [t], "hasta": t, "log": t}
_login_ultima_limpieza = [0.0]

def _login_usuario_clave(u):
    return str(u)[:80].strip().lower()

def _login_limpiar(ahora):
    if ahora - _login_ultima_limpieza[0] < _LOGIN_LIMPIEZA_CADA:
        return
    _login_ultima_limpieza[0] = ahora
    for d in (_login_par, _login_ip):
        for k in [k for k, st in d.items()
                  if st["hasta"] <= ahora and not any(ahora - t < _LOGIN_VENTANA for t in st["fallos"])
                  and ahora - st.get("log", 0) >= _LOGIN_VENTANA]:
            del d[k]
        if len(d) > _LOGIN_MAX_ENTRADAS:
            for k in sorted(d, key=lambda k: max(d[k]["fallos"] or [0]))[:len(d) - _LOGIN_MAX_ENTRADAS]:
                del d[k]

def _login_bloqueo_restante(usuario, ip):
    """Segundos que faltan del bloqueo del par o de la IP (0 = libre)."""
    ahora = _login_reloj()
    with _login_lock:
        _login_limpiar(ahora)
        hasta = max(_login_par.get((usuario, ip), {}).get("hasta", 0), _login_ip.get(ip, {}).get("hasta", 0))
    return max(0, hasta - ahora)

def _login_registrar_fallo(usuario, ip):
    """Suma el fallo al par y a la IP. Devuelve (segundos de bloqueo, [registros a escribir])."""
    ahora = _login_reloj(); registros = []
    with _login_lock:
        for d, k, maximo, dur, que in ((_login_par, (usuario, ip), _LOGIN_PAR_MAX, _LOGIN_PAR_BLOQUEO, "par"),
                                       (_login_ip, ip, _LOGIN_IP_MAX, _LOGIN_IP_BLOQUEO, "ip")):
            st = d.setdefault(k, {"fallos": [], "hasta": 0, "log": 0})
            st["fallos"] = [t for t in st["fallos"] if ahora - t < _LOGIN_VENTANA] + [ahora]
            if len(st["fallos"]) >= maximo and st["hasta"] <= ahora:
                st["hasta"] = ahora + dur
                st["fallos"] = []
                if ahora - st["log"] >= _LOGIN_VENTANA:        # un registro por par/IP y por ventana
                    st["log"] = ahora
                    registros.append((que, dur))
        hasta = max(_login_par[(usuario, ip)]["hasta"], _login_ip[ip]["hasta"])
    return max(0, hasta - ahora), registros

def _login_registrar_correcto(usuario, ip):
    with _login_lock:
        _login_par.pop((usuario, ip), None)

def _respuesta_bloqueo(segundos):
    mins = max(1, int((segundos + 59) // 60))
    r = jsonify({"error": f"Demasiados intentos. Probá de nuevo en {mins} {'minuto' if mins == 1 else 'minutos'}."})
    r.headers["Retry-After"] = str(int(segundos) + 1)
    return r, 429

def _fallo_login(usuario_escrito, ip):
    seg, registros = _login_registrar_fallo(_login_usuario_clave(usuario_escrito), ip)
    visible = " ".join(str(usuario_escrito).split())[:40] or "(vacío)"
    for que, dur in registros:
        if que == "par":
            log_action("Login bloqueado por intentos fallidos",
                       f"usuario intentado «{visible}» desde {ip}: {_LOGIN_PAR_MAX} fallos en {_LOGIN_VENTANA // 60} min, "
                       f"bloqueado {dur // 60} min (desde otra IP puede entrar)", nombre="Sistema")
        else:
            log_action("IP bloqueada por intentos fallidos de login",
                       f"{ip}: {_LOGIN_IP_MAX} fallos en {_LOGIN_VENTANA // 60} min (último usuario intentado «{visible}»), "
                       f"bloqueada {dur // 60} min", nombre="Sistema")
    if seg:
        return _respuesta_bloqueo(seg)
    return jsonify({"error":"Usuario o contraseña incorrectos"}), 401

@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    password = data.get("password", "")
    if not isinstance(password, str):
        password = ""
    username = data.get("username", "")
    if not isinstance(username, str):
        username = ""
    ip = request.remote_addr or "?"
    clave_par = _login_usuario_clave(username)
    seg = _login_bloqueo_restante(clave_par, ip)
    if seg:
        # Bloqueado: no se mira la clave (aunque sea correcta) ni si el usuario existe.
        return _respuesta_bloqueo(seg)
    user = row_to_dict(qone("SELECT * FROM usuarios WHERE username=? AND activo=1 AND eliminado=0", (username,)))
    # Todo login fallido hace un scrypt (el del usuario o uno ficticio): mismo tiempo de
    # respuesta exista o no el usuario, y tenga el hash nuevo o el viejo.
    if not user:
        _gastar_como_un_login()
        return _fallo_login(username, ip)
    hsh = user["password"]
    legacy = False
    if not check_pw(password, hsh):
        legacy = check_pw_legacy(password, hsh)
        if not legacy:
            if not str(hsh).startswith("scrypt$"):
                _gastar_como_un_login()
            return _fallo_login(username, ip)
    if hash_necesita_migrar(hsh):
        # Hash viejo (sha256 con el SECRET de la instalación o el SECRET legacy hardcodeado):
        # se reescribe en el formato nuevo. Hash y registro en una misma transacción, y solo
        # si nadie cambió la clave mientras tanto (WHERE password = el hash leído).
        nuevo_hash = hash_pw(password)
        db = get_db()
        try:
            with db:
                cur = db.execute("UPDATE usuarios SET password=? WHERE id=? AND password=?", (nuevo_hash, user["id"], hsh))
                if cur.rowcount:
                    db.execute("INSERT INTO activity_log (usuario_nombre,usuario_color,accion,detalle) VALUES (?,?,?,?)",
                               (user["nombre"], user.get("color") or "", "Contraseña guardada en el formato nuevo",
                                "venía del SECRET viejo hardcodeado" if legacy else ""))
        except sqlite3.Error as e:
            print(f"[auth] no se pudo migrar el hash de '{user['username']}': {e}")   # entra igual; se reintenta
        else:
            print(f"[auth] usuario '{user['username']}' (id={user['id']}): contraseña migrada a scrypt"
                  + (" (desde SECRET legacy)" if legacy else ""))
    _login_registrar_correcto(clave_par, ip)
    estado_key = _estado_key()
    if estado_key == "sin_marca":
        _grabar_marca_si_falta()
    elif estado_key == "distinta":
        log_action("Entró con la base de otra clave de seguridad (secret.key)",
                   "las demás contraseñas guardadas no funcionan; se resuelve con --restablecer-password",
                   nombre=user["nombre"])
    token = make_token(user)
    log_action("Inicio de sesión", "", nombre=user["nombre"])
    fabrica = password in _DEFAULT_PWS
    if fabrica and not user.get("debe_cambiar_clave"):
        _marcar_cambio_clave(user["id"], 1)
        log_action("Entró con la contraseña de fábrica: tiene que cambiarla", "", nombre=user["nombre"])
    debe = bool(fabrica or user.get("debe_cambiar_clave"))
    resp  = jsonify({"ok":True, "token":token,
                     "user":{"id":user["id"],"username":user["username"],"nombre":user["nombre"],"rol":user["rol"],"color":user.get("color") or "#e67e22"},
                     "must_change_password": debe,
                     "motivo_cambio_clave": ("fabrica" if fabrica else "temporal") if debe else None,
                     "key_distinta": estado_key == "distinta" and user["rol"] in ("admin", "owner")})
    resp.set_cookie("token", token, max_age=43200, httponly=True, samesite="Lax")
    return resp

@app.post("/api/auth/logout")
def logout():
    token = _token_de_request()
    user  = verify_token(token) if token else None
    if user:
        q("INSERT OR IGNORE INTO tokens_revocados (huella, exp) VALUES (?,?)",
          (_huella_token(token), int(user.get("exp") or time.time() + 43200)))
        _purgar_tokens_vencidos(forzar=True)   # los vencidos ya no sirven igual
        log_action("Cerró sesión", "", nombre=user.get("nombre", ""), color=user.get("color", ""))
    resp = jsonify({"ok":True})
    resp.delete_cookie("token", httponly=True, samesite="Lax")
    return resp

# Cabeceras básicas en todas las respuestas (sin CSP: la interfaz usa onclick en línea).
#  - nosniff: el navegador no adivina tipos (un archivo subido no se ejecuta como script/HTML);
#  - X-Frame-Options SAMEORIGIN: otro sitio no puede incrustar la app en un iframe;
#  - Referrer-Policy same-origin: las URLs de la app no salen hacia otros sitios.
_CABECERAS_SEGURIDAD = (("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "SAMEORIGIN"),
                        ("Referrer-Policy", "same-origin"))

@app.after_request
def _cabeceras_seguridad(resp):
    for k, v in _CABECERAS_SEGURIDAD:
        resp.headers.setdefault(k, v)
    return resp

@app.after_request
def _api_sin_cache(resp):
    # Datos de la API nunca en la caché del navegador: tras cerrar sesión, «atrás»
    # no puede mostrar respuestas del usuario anterior.
    if request.path.startswith("/api/") and "Cache-Control" not in resp.headers:
        resp.headers["Cache-Control"] = "no-store"
    return resp

# La carta es PÚBLICA (sin login, por QR): todo texto que viene de la base se escapa
# (nombre del local, dirección, teléfono, categorías, productos, descripciones, formatos,
# moneda) y las URLs/colores se aceptan solo si tienen la forma esperada.
from urllib.parse import quote as _urlquote
_RE_CARTA_COLOR = _re_red.compile(r"#[0-9A-Fa-f]{3,8}")

def _carta_txt(v):
    return _html.escape(str(v if v is not None else ""), quote=True)

def _carta_img(v):
    """Ruta de imagen propia (/img/...) lista para src, o '' si no lo es: sin esquemas
    (javascript:, http:), sin «//», «..» ni «\\» y sin caracteres de control. El nombre del
    archivo puede tener espacios, acentos o paréntesis (la importación de Excel acepta los
    archivos que ya estén en img/productos): se codifica para URL (Flask lo decodifica)."""
    v = str(v or "").strip()
    if (not v.startswith("/img/") or "//" in v or "\\" in v
            or ".." in v.split("/") or any(ord(ch) < 32 or ord(ch) == 127 for ch in v)):
        return ""
    return _urlquote(v, safe="/")

def _carta_color(v, defecto="#6b7280"):
    v = str(v or "").strip()
    return v if _RE_CARTA_COLOR.fullmatch(v) else defecto

def _carta_tel_href(v):
    """Para el enlace tel:, solo dígitos y «+» (el texto visible se muestra escapado tal cual)."""
    return "".join(ch for ch in str(v or "") if ch.isdigit() or ch == "+")

@app.get("/carta")
def carta_publica():
    """Carta digital pública — accesible por QR desde el celular, sin login."""
    cfg  = get_config_dict()
    e    = _carta_txt
    sym  = e(cfg.get("moneda", "$"))
    nombre  = e(cfg_nombre(cfg))
    direccion = e(cfg.get("direccion", ""))
    telefono  = cfg.get("telefono", "")
    logo    = _carta_img(cfg.get("logo", ""))

    cats = rows_to_list(q(
        "SELECT id,nombre,color FROM categorias WHERE activa=1 ORDER BY orden,nombre"
    ))
    for cat in cats:
        cat["productos"] = rows_to_list(q(
            "SELECT id,nombre,descripcion,precio,imagen FROM productos p "
            "WHERE categoria_id=? AND activo=1 ORDER BY " + _SQL_ORDEN_PRODUCTOS,
            (cat["id"],)
        ))
    cats = [c for c in cats if c["productos"]]  # ocultar categorías vacías
    # Con formatos: cada uno con su precio final (misma funcion que al vender)
    redondeo, por = _redondeo_actual(), _formatos_activos_por_producto()
    for cat in cats:
        for p in cat["productos"]:
            p["formatos"] = _formatos_venta(p, redondeo, fmts=por.get(p["id"], []))

    def fmt_precio(p):
        try:
            v = float(p)
            return f"{sym}{v:,.0f}".replace(",", ".")
        except Exception:
            return f"{sym}{e(p)}"

    def precio_html(p):
        if not p.get("formatos"):
            return f'<p class="p-price">{fmt_precio(p["precio"])}</p>'
        return "".join(f'<p class="p-price">{e(x["nombre"])} · {fmt_precio(x["precio"])}</p>'
                       for x in p["formatos"])

    logo_html = f'<img src="{logo}" alt="{nombre}" class="hdr-logo">' if logo else ""
    dir_html  = f'<span class="hdr-dir">📍 {direccion}</span>' if direccion else ""
    tel_href  = _carta_tel_href(telefono)
    tel_html  = ((f'<a href="tel:{tel_href}" class="hdr-tel">📞 {e(telefono)}</a>' if tel_href
                  else f'<span class="hdr-tel">📞 {e(telefono)}</span>') if telefono else "")

    nav_items = "".join(
        f'<a class="cnav-pill" href="#cat-{c["id"]}">'
        f'<span class="cnav-dot" style="background:{_carta_color(c["color"])}"></span>'
        f'{e(c["nombre"])}</a>'
        for c in cats
    )

    sections = ""
    for cat in cats:
        color = _carta_color(cat["color"])
        items_html = ""
        for p in cat["productos"]:
            desc   = f'<p class="p-desc">{e(p["descripcion"])}</p>' if p.get("descripcion") else ""
            src    = _carta_img(p.get("imagen"))
            if src:
                img = f'<img src="{src}" class="p-img" alt="{e(p["nombre"])}" loading="lazy">'
            else:
                img = f'<div class="p-img p-img-ph">🍽️</div>'
            items_html += f"""
              <div class="prod-card">
                {img}
                <div class="p-info">
                  <p class="p-name">{e(p["nombre"])}</p>
                  {desc}
                  {precio_html(p)}
                </div>
              </div>"""
        sections += f"""
          <section id="cat-{cat["id"]}" class="cat-section">
            <div class="cat-header" style="border-color:{color}">
              <span class="cat-dot" style="background:{color}"></span>
              <h2 class="cat-title">{e(cat["nombre"])}</h2>
            </div>
            <div class="prods-grid">{items_html}</div>
          </section>"""

    if not cats:
        sections = '<div class="empty-carta"><p>🍽️</p><p>La carta está siendo preparada</p></div>'

    html = f"""<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="theme-color" content="#111318">
<title>{nombre or e(cfg.get("nombre_local","Comedor & Bar"))} — Carta</title>
<style>
:root{{--bg:#111318;--bg2:#191c23;--bg3:#20242d;--border:#2a2f3d;
      --text:#e8eaf0;--text2:#8b90a4;--text3:#555c74;--amber:#f59e0b;
      --radius:10px;--font:system-ui,-apple-system,'DM Sans',sans-serif}}
*,*::before,*::after{{box-sizing:border-box;margin:0;padding:0}}
html{{background:var(--bg);color:var(--text);font-family:var(--font);
     font-size:15px;-webkit-font-smoothing:antialiased}}
body{{max-width:620px;margin:0 auto;padding-bottom:32px}}
a{{color:inherit;text-decoration:none}}
img{{display:block;max-width:100%}}

/* Header */
.hdr{{background:var(--bg2);border-bottom:1px solid var(--border);
      padding:20px 16px 16px;text-align:center;position:sticky;top:0;z-index:10}}
.hdr-logo{{height:64px;width:auto;object-fit:contain;margin:0 auto 10px}}
.hdr-name{{font-size:22px;font-weight:800;color:var(--amber);letter-spacing:-.4px;margin-bottom:4px}}
.hdr-sub{{font-size:12px;color:var(--text3);display:flex;justify-content:center;
          flex-wrap:wrap;gap:10px;margin-top:4px}}
.hdr-dir,.hdr-tel{{font-size:12px;color:var(--text2)}}
.hdr-tel:hover{{color:var(--amber)}}

/* Category nav */
.cat-nav{{position:sticky;top:0;z-index:9;background:var(--bg);
          border-bottom:1px solid var(--border);
          display:flex;gap:6px;padding:10px 14px;
          overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}}
.cat-nav::-webkit-scrollbar{{display:none}}
.cnav-pill{{display:inline-flex;align-items:center;gap:6px;padding:6px 14px;
            border-radius:20px;font-size:12px;font-weight:600;white-space:nowrap;
            background:var(--bg3);color:var(--text2);border:1.5px solid var(--border);
            cursor:pointer;transition:color .15s,border-color .15s}}
.cnav-pill:hover{{color:var(--text);border-color:var(--border2,#353b4d)}}
.cnav-dot{{width:8px;height:8px;border-radius:50%;flex-shrink:0}}

/* Sections */
.cat-section{{padding:20px 14px 4px}}
.cat-header{{display:flex;align-items:center;gap:10px;
             border-left:3px solid var(--amber);padding-left:10px;margin-bottom:14px}}
.cat-dot{{width:10px;height:10px;border-radius:50%;flex-shrink:0}}
.cat-title{{font-size:17px;font-weight:700;color:var(--text)}}

/* Products grid */
.prods-grid{{display:flex;flex-direction:column;gap:10px}}

.prod-card{{display:flex;gap:12px;background:var(--bg2);
            border:1px solid var(--border);border-radius:var(--radius);
            overflow:hidden;transition:border-color .15s}}
.prod-card:hover{{border-color:var(--amber)}}
.p-img{{width:90px;min-width:90px;height:90px;object-fit:cover;background:var(--bg3)}}
.p-img-ph{{display:flex;align-items:center;justify-content:center;
           font-size:28px;color:var(--text3)}}
.p-info{{flex:1;padding:12px 12px 12px 0;display:flex;flex-direction:column;gap:4px}}
.p-name{{font-size:14px;font-weight:700;color:var(--text);line-height:1.3}}
.p-desc{{font-size:12px;color:var(--text2);line-height:1.4;flex:1}}
.p-price{{font-size:16px;font-weight:800;color:var(--amber);letter-spacing:-.3px;
          font-variant-numeric:tabular-nums;margin-top:auto}}

.empty-carta{{text-align:center;padding:60px 20px;color:var(--text3)}}
.empty-carta p:first-child{{font-size:48px;margin-bottom:12px}}
.empty-carta p{{font-size:14px}}

/* Footer */
.carta-footer{{text-align:center;padding:24px 16px 8px;color:var(--text3);
               font-size:11px;border-top:1px solid var(--border);margin-top:24px}}
</style>
</head>
<body>

<header class="hdr">
  {logo_html}
  {f'<div class="hdr-name">{nombre}</div>' if nombre else ""}
  <div class="hdr-sub">{dir_html}{tel_html}</div>
</header>

<nav class="cat-nav">{nav_items}</nav>

{sections}

<footer class="carta-footer">
  Precios en {sym} · Sujetos a cambios sin previo aviso
</footer>

<script>
// Smooth scroll & highlight active section
document.querySelectorAll('.cnav-pill').forEach(a=>{{
  a.addEventListener('click',e=>{{
    e.preventDefault();
    const t=document.querySelector(a.getAttribute('href'));
    if(t) t.scrollIntoView({{behavior:'smooth',block:'start'}});
  }});
}});

const observer=new IntersectionObserver(entries=>{{
  entries.forEach(e=>{{
    if(e.isIntersecting){{
      const id=e.target.id;
      document.querySelectorAll('.cnav-pill').forEach(a=>{{
        const active=a.getAttribute('href')==='#'+id;
        a.style.background=active?'var(--amber)':'';
        a.style.color=active?'#111318':'';
        a.style.borderColor=active?'var(--amber)':'var(--border)';
      }});
    }}
  }});
}},{{rootMargin:'-40% 0px -55% 0px'}});
document.querySelectorAll('.cat-section').forEach(s=>observer.observe(s));
</script>
</body>
</html>"""
    return Response(html, content_type="text/html; charset=utf-8")


@app.post("/api/shutdown")
@auth_required
def shutdown():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    import threading, os
    threading.Thread(target=lambda: (time.sleep(0.5), os._exit(0))).start()
    return jsonify({"ok":True})

@app.get("/api/auth/me")
@auth_required
def me():
    # debe_cambiar_clave: la interfaz lo mira al recargar con una sesión guardada, para
    # mostrar la pantalla de cambio obligatorio antes de cargar el resto.
    return jsonify({**g.user, "debe_cambiar_clave": bool(getattr(g, "debe_cambiar_clave", False))})

# ─── Contraseñas: reglas y verificación de quien hace el cambio ──────────────
# Largo mínimo 6: alcanza un PIN de 6 dígitos (cómodo en el celular del local) y es
# el mismo mínimo que ya pedía «Cambiar contraseña».
CLAVE_MIN = 6
CLAVE_MAX = 128

def _error_clave_nueva(nueva, repetir, username):
    """Mensaje de error si la contraseña nueva no sirve; None si está bien."""
    if not isinstance(nueva, str) or not nueva:
        return "Falta la contraseña nueva"
    if len(nueva) < CLAVE_MIN:
        return f"La contraseña debe tener al menos {CLAVE_MIN} caracteres"
    if len(nueva) > CLAVE_MAX:
        return f"La contraseña puede tener hasta {CLAVE_MAX} caracteres"
    if repetir != nueva:
        return "Las contraseñas no coinciden"
    if nueva in _DEFAULT_PWS:
        return "La contraseña no puede ser una de las contraseñas por defecto"
    if username and nueva == username:
        return "La contraseña no puede ser igual al nombre de usuario"
    return None

# Límite simple de intentos fallidos de la contraseña propia (cambiar la de otro, la
# propia o eliminar un admin): 5 fallos en 10 minutos bloquean 5 minutos a ese usuario.
# En memoria: un reinicio lo limpia, que para un local alcanza.
_INTENTOS_MAX, _INTENTOS_VENTANA, _INTENTOS_BLOQUEO = 5, 600, 300
_intentos_clave = {}          # user_id -> {"fallos": [timestamps], "hasta": ts}
_intentos_lock = __import__("threading").Lock()

def _verificar_clave_propia(clave):
    """Comprueba la contraseña del usuario que hace el pedido (g.user).
    Devuelve None si es correcta, o (respuesta_json, status) si no lo es o está bloqueado."""
    uid, ahora = g.user["id"], time.time()
    with _intentos_lock:
        st = _intentos_clave.setdefault(uid, {"fallos": [], "hasta": 0})
        if st["hasta"] > ahora:
            mins = max(1, int((st["hasta"] - ahora + 59) // 60))
            return jsonify({"error": f"Demasiados intentos con contraseña incorrecta. Probá de nuevo en {mins} min."}), 429
    me = row_to_dict(qone("SELECT password FROM usuarios WHERE id=? AND eliminado=0", (uid,)))
    if me and isinstance(clave, str) and clave and check_pw(clave, me["password"]):
        with _intentos_lock:
            _intentos_clave.pop(uid, None)
        return None
    with _intentos_lock:
        st["fallos"] = [t for t in st["fallos"] if ahora - t < _INTENTOS_VENTANA] + [ahora]
        bloqueado = len(st["fallos"]) >= _INTENTOS_MAX
        if bloqueado:
            st["hasta"], st["fallos"] = ahora + _INTENTOS_BLOQUEO, []
    if bloqueado:
        log_action("Bloqueo por intentos de contraseña", f"{_INTENTOS_MAX} intentos fallidos: bloqueado {_INTENTOS_BLOQUEO // 60} min")
        return jsonify({"error": f"Demasiados intentos con contraseña incorrecta. Probá de nuevo en {_INTENTOS_BLOQUEO // 60} min."}), 429
    return jsonify({"error": "Tu contraseña es incorrecta"}), 403

def _cerrar_sesiones(uid, ahora=None):
    """Marca la hora del cambio: los tokens de uid emitidos antes dejan de servir."""
    ahora = round(time.time(), 3) if ahora is None else ahora
    q("UPDATE usuarios SET sesiones_desde=? WHERE id=?", (ahora, uid))
    return ahora

def _token_renovado(uid):
    """Token nuevo para el usuario que acaba de cambiar SU contraseña: sigue adentro
    en este dispositivo (los otros quedan afuera)."""
    u = row_to_dict(qone("SELECT id,username,nombre,rol,color FROM usuarios WHERE id=?", (uid,)))
    return make_token(u)

@app.post("/api/auth/cambiar-password")
@auth_required
def cambiar_password():
    """Cambio de la propia contraseña, para cualquier rol. Es el único camino
    para salir de una clave por defecto (ver auth_required)."""
    d = request.json or {}
    actual = d.get("actual", "")
    nueva  = d.get("nueva", "")
    user = row_to_dict(qone("SELECT id,username,password FROM usuarios WHERE id=? AND eliminado=0", (g.user["id"],)))
    if not user: return jsonify({"error":"Usuario no encontrado"}), 404
    mal = _verificar_clave_propia(actual)
    if mal:
        resp, st = mal
        if st == 403: return jsonify({"error":"La contraseña actual es incorrecta"}), 400
        return resp, st
    # «repetir» es opcional acá (la pantalla de clave por defecto ya pide confirmar)
    err = _error_clave_nueva(nueva, d.get("repetir", nueva), user["username"])
    if err: return jsonify({"error": err}), 400
    if nueva == actual:
        return jsonify({"error":"La nueva contraseña debe ser distinta de la actual"}), 400
    q("UPDATE usuarios SET password=?, debe_cambiar_clave=0 WHERE id=?", (hash_pw(nueva), user["id"]))
    log_action("Cambió su contraseña")
    _cerrar_sesiones(user["id"])
    tok = _token_renovado(user["id"])
    resp = jsonify({"ok": True, "token": tok, "sesiones_cerradas": True})
    resp.set_cookie("token", tok, max_age=_TOKEN_VIDA, httponly=True, samesite="Lax")
    return resp

@app.get("/api/auth")
@auth_required
def list_users():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    return jsonify(rows_to_list(q("SELECT id,username,nombre,rol,activo,color FROM usuarios WHERE eliminado=0 ORDER BY id")))

@app.post("/api/auth")
@auth_required
def create_user():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    d = request.json or {}
    username = d.get("username","").strip()
    if not username: return jsonify({"error":"Usuario requerido"}), 400
    err = _error_clave_nueva(d.get("password"), d.get("password2"), username)
    if err: return jsonify({"error": err}), 400
    if d.get("rol") == "owner" and g.user["rol"] != "owner":
        return jsonify({"error":"Solo un owner puede asignar el rol owner"}), 403
    # Si existía pero fue eliminado, reutilizar la fila
    old = row_to_dict(qone("SELECT id FROM usuarios WHERE username=? AND eliminado=1", (username,)))
    color = d.get("color") or "#e67e22"
    if old:
        q("UPDATE usuarios SET password=?,nombre=?,rol=?,activo=1,eliminado=0,color=?,debe_cambiar_clave=1 WHERE id=?",
          (hash_pw(d["password"]), d["nombre"], d["rol"], color, old["id"]))
        log_action("Creó usuario", f"{username} ({d['rol']}); al entrar tiene que elegir su contraseña")
        return jsonify({"id": old["id"]})
    try:
        uid = insert("INSERT INTO usuarios (username,password,nombre,rol,color,debe_cambiar_clave) VALUES (?,?,?,?,?,1)",
                     (username, hash_pw(d["password"]), d["nombre"], d["rol"], color))
        log_action("Creó usuario", f"{username} ({d['rol']}); al entrar tiene que elegir su contraseña")
        return jsonify({"id":uid})
    except Exception:
        return jsonify({"error":"El nombre de usuario ya está en uso"}), 400

@app.put("/api/auth/<int:uid>")
@auth_required
def update_user(uid):
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    target = row_to_dict(qone("SELECT * FROM usuarios WHERE id=? AND eliminado=0", (uid,)))
    if not target: return jsonify({"error":"Usuario no encontrado"}), 404
    # Solo owner puede editar a otro owner o asignar rol owner
    if target["rol"] == "owner" and g.user["rol"] != "owner":
        return jsonify({"error":"Sin permiso para modificar este usuario"}), 403
    d = request.json or {}
    if d.get("rol") == "owner" and g.user["rol"] != "owner":
        return jsonify({"error":"Solo un owner puede asignar el rol owner"}), 403
    # Campos que no vienen: quedan como estaban (antes un rol ausente quedaba NULL).
    nuevo_rol    = d.get("rol") or target["rol"]
    nuevo_nombre = d.get("nombre") or target["nombre"]
    try:
        nuevo_activo = 1 if int(d.get("activo", target.get("activo", 1))) else 0
    except (TypeError, ValueError):
        return jsonify({"error":"Estado inválido"}), 400
    # Último administrador / owner activo: no se puede desactivar ni cambiar de rol
    # (tampoco a uno mismo). Mismo control que al eliminar.
    if target["activo"] and target["rol"] in ("admin", "owner") and (not nuevo_activo or nuevo_rol != target["rol"]):
        quedan = qone("SELECT COUNT(*) FROM usuarios WHERE rol=? AND activo=1 AND eliminado=0", (target["rol"],))[0]
        if quedan <= 1:
            que = "administrador" if target["rol"] == "admin" else "owner"
            return jsonify({"error": f"No se puede desactivar ni cambiar de rol al único {que} activo"}), 400
    cambia_clave = bool(d.get("password"))
    token_nuevo = None
    if cambia_clave:
        # Se valida TODO antes de tocar nada: si algo falla no se guarda ningún cambio.
        err = _error_clave_nueva(d.get("password"), d.get("password2"), target["username"])
        if err: return jsonify({"error": err}), 400
        mal = _verificar_clave_propia(d.get("clave_admin"))
        if mal: return mal
        propia = uid == g.user["id"]
        # La de otro: es temporal (la eligió el admin) y la tiene que cambiar al entrar.
        # La propia: no (y si tenía la marca, se va).
        q("UPDATE usuarios SET password=?, debe_cambiar_clave=? WHERE id=?", (hash_pw(d["password"]), 0 if propia else 1, uid))
        # Sus sesiones abiertas se cierran; si es la propia, sigue en este dispositivo.
        _cerrar_sesiones(uid)
        # Solo quién y a quién: nunca la contraseña ni su hash.
        log_action("Cambió la contraseña de un usuario",
                   ("su propia contraseña" if propia else f"de {target['username']} ({target['nombre']}); al entrar tiene que elegir una nueva")
                   + "; sus otras sesiones se cerraron")
        if uid == g.user["id"]:
            token_nuevo = _token_renovado(uid)
    color = d.get("color") or target.get("color") or "#e67e22"
    q("UPDATE usuarios SET nombre=?,rol=?,activo=?,color=? WHERE id=?",
      (nuevo_nombre, nuevo_rol, nuevo_activo, color, uid))
    if token_nuevo:
        resp = jsonify({"ok": True, "token": token_nuevo})
        resp.set_cookie("token", token_nuevo, max_age=_TOKEN_VIDA, httponly=True, samesite="Lax")
        return resp
    return jsonify({"ok":True})

@app.delete("/api/auth/<int:uid>")
@auth_required
def delete_user(uid):
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    target = row_to_dict(qone("SELECT * FROM usuarios WHERE id=? AND eliminado=0", (uid,)))
    if not target: return jsonify({"error":"Usuario no encontrado"}), 404
    if target["rol"] == "owner":
        return jsonify({"error":"No se puede eliminar un usuario owner"}), 403
    if target["rol"] == "admin":
        d = request.json or {}
        mal = _verificar_clave_propia(d.get("password", ""))
        if mal: return mal
        count = qone("SELECT COUNT(*) FROM usuarios WHERE rol='admin' AND activo=1 AND eliminado=0")[0]
        if count <= 1:
            return jsonify({"error":"No se puede eliminar el único administrador activo"}), 400
    q("UPDATE usuarios SET eliminado=1, activo=0 WHERE id=?", (uid,))
    return jsonify({"ok":True})

# ─── MESAS ────────────────────────────────────────────────────────────────────
@app.get("/api/mesas")
@auth_required
def get_mesas():
    """Mesas reales (como siempre). Con ?con_individuales=1 agrega al final las individuales
    activas (solo si la función está prendida), con tipo='individual' y orden_mesa_ref."""
    rows = q("""
        SELECT m.*,
          o.id           AS orden_id,
          o.abierta_at,
          o.total        AS orden_total,
          o.mesero_id,
          o.referencia   AS orden_referencia,
          o.preticket_at AS orden_preticket_at,
          u.nombre       AS mesero_nombre,
          COUNT(oi.id)   AS cant_items,
          SUM(CASE WHEN oi.enviado_cocina=0 THEN 1 ELSE 0 END) AS items_pendientes
        FROM mesas m
        LEFT JOIN ordenes o ON o.mesa_id=m.id AND o.estado='abierta'
        LEFT JOIN usuarios u ON u.id=o.mesero_id
        LEFT JOIN orden_items oi ON oi.orden_id=o.id
        WHERE m.activa=1 AND m.tipo='mesa'
        GROUP BY m.id ORDER BY m.zona, m.numero
    """)
    filas = rows_to_list(rows)
    if request.args.get("con_individuales") != "1" or not _ind_config()["activas"]:
        for f in filas:
            f.pop("tipo", None)                 # la respuesta de siempre, igual que antes
        return jsonify(filas)
    filas += rows_to_list(q("""
        SELECT m.*,
          o.id           AS orden_id,
          o.abierta_at,
          o.total        AS orden_total,
          o.mesero_id,
          o.referencia   AS orden_referencia,
          o.mesa_ref     AS orden_mesa_ref,
          o.preticket_at AS orden_preticket_at,
          u.nombre       AS mesero_nombre,
          COUNT(oi.id)   AS cant_items,
          SUM(CASE WHEN oi.enviado_cocina=0 THEN 1 ELSE 0 END) AS items_pendientes
        FROM mesas m
        LEFT JOIN ordenes o ON o.mesa_id=m.id AND o.estado='abierta'
        LEFT JOIN usuarios u ON u.id=o.mesero_id
        LEFT JOIN orden_items oi ON oi.orden_id=o.id
        WHERE m.activa=1 AND m.tipo='individual'
        GROUP BY m.id ORDER BY m.numero
        """))
    for f in filas:
        if f.get("tipo") == "individual":       # textos ya armados (una sola regla, _rotulo_individual)
            ab = bool(f["orden_id"])
            f["rotulo"] = _rotulo_individual(f["numero"], f["orden_referencia"] if ab else "",
                                             f["orden_mesa_ref"] if ab else "")
            f["rotulo_mesa"] = _rotulo_mesa_ref(f["orden_mesa_ref"]) if ab else ""
    return jsonify(filas)

@app.post("/api/mesas")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def create_mesa():
    d = request.json or {}
    uid = insert("INSERT INTO mesas (numero,nombre,capacidad,zona) VALUES (?,?,?,?)",
                 (d["numero"], d.get("nombre", f"Mesa {d['numero']}"), d.get("capacidad",4), d.get("zona","Salon")))
    return jsonify({"id":uid})

@app.put("/api/mesas/<int:mid>")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def update_mesa(mid):
    if _es_individual(mid): return jsonify({"error": _MSG_IND_NO_MESA}), 400
    d = request.json or {}
    q("UPDATE mesas SET numero=?,nombre=?,capacidad=?,zona=?,activa=? WHERE id=?",
      (d["numero"],d["nombre"],d.get("capacidad",4),d.get("zona","Salon"),d.get("activa",1),mid))
    return jsonify({"ok":True})

@app.delete("/api/mesas/<int:mid>")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def delete_mesa(mid):
    if _es_individual(mid): return jsonify({"error": _MSG_IND_NO_MESA}), 400
    if qone("SELECT id FROM ordenes WHERE mesa_id=? AND estado='abierta'", (mid,)):
        return jsonify({"error":"Mesa con orden abierta"}), 400
    q("UPDATE mesas SET activa=0 WHERE id=?", (mid,))
    return jsonify({"ok":True})

# ─── ZONAS ────────────────────────────────────────────────────────────────────
@app.get("/api/zonas")
@auth_required
def get_zonas():
    rows = q("SELECT nombre FROM zonas ORDER BY nombre")
    return jsonify([r[0] for r in rows])

@app.post("/api/zonas")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def create_zona():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    nombre = (request.json or {}).get("nombre","").strip()
    if not nombre: return jsonify({"error":"Nombre requerido"}), 400
    try:
        insert("INSERT INTO zonas (nombre) VALUES (?)", (nombre,))
    except Exception:
        return jsonify({"error":"La zona ya existe"}), 400
    return jsonify({"ok":True})

@app.put("/api/zonas")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def rename_zona():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    d = request.json or {}
    old = d.get("old","").strip()
    new = d.get("new","").strip()
    if not old or not new: return jsonify({"error":"Faltan datos"}), 400
    try:
        q("UPDATE zonas SET nombre=? WHERE nombre=?", (new, old))
    except Exception:
        return jsonify({"error":"La zona ya existe"}), 400
    q("UPDATE mesas SET zona=? WHERE zona=?", (new, old))
    return jsonify({"ok":True})

@app.delete("/api/zonas/<path:nombre>")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def delete_zona(nombre):
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    q("DELETE FROM zonas WHERE nombre=?", (nombre,))
    q("UPDATE mesas SET zona=NULL WHERE zona=?", (nombre,))
    return jsonify({"ok":True})

# ─── ÓRDENES ──────────────────────────────────────────────────────────────────
@app.get("/api/ordenes/mesa/<int:mesa_id>")
@auth_required
def get_orden_mesa(mesa_id):
    orden = row_to_dict(qone("SELECT * FROM ordenes WHERE mesa_id=? AND estado='abierta'", (mesa_id,)))
    if not orden: return jsonify(None)
    items = rows_to_list(q("""SELECT oi.*, p.imagen FROM orden_items oi
                              LEFT JOIN productos p ON p.id=oi.producto_id
                              WHERE oi.orden_id=? ORDER BY oi.created_at""", (orden["id"],)))
    orden["items"] = items
    db = get_db()
    orden["grupos"] = _grupos_publicos(_grupos_en(db, orden["id"]))      # para el cobro parcial
    orden["parciales"] = _parciales_en(db, orden["id"])
    m = db.execute("SELECT numero, tipo FROM mesas WHERE id=?", (mesa_id,)).fetchone()
    if m and m["tipo"] == "individual":         # solo individuales: la cabecera del pedido
        orden["rotulo"] = _rotulo_individual(m["numero"], orden["referencia"], orden["mesa_ref"])
    return jsonify(orden)

# Con un cierre vigente en la jornada actual no se abren mesas ni se cargan, cambian o
# quitan productos de una mesa ABIERTA (no entrarian en ningun cierre). Mismo mensaje que
# el cobro. No afecta reabrir la caja ni las mesas ya cobradas (esas tienen su regla).
_MSG_CAJA_CERRADA = "Caja cerrada: reabrila para cobrar"

def _caja_cerrada_para_mesa(oid=None):
    """True si hay cierre vigente en la jornada actual y la orden (si se da) esta abierta."""
    if oid is not None:
        o = qone("SELECT estado FROM ordenes WHERE id=?", (oid,))
        if not o or o["estado"] != "abierta":
            return False
    return _estado_caja()["cierre"] is not None

_REF_MAX = 60

_RE_CONTROL = _re_red.compile(r"[\x00-\x1f\x7f]")

def _sin_control(v):
    """Texto escrito por usuarios sin caracteres de control (ESC, GS, saltos, tabs...):
    cada uno pasa a ser un espacio. Asi no pueden llegar como comandos a la impresora."""
    return _RE_CONTROL.sub(" ", str(v if v is not None else ""))

def _ref_cliente(v):
    """Nombre/referencia de la mesa como se guarda: texto en una linea, sin espacios de
    mas ni caracteres de control, hasta _REF_MAX caracteres. Se cuenta sobre el texto en NFC
    (_nfc): con la tilde suelta, «Óscar» ocupaba 6 y el corte a 60 se comía letras."""
    return " ".join(_nfc(_sin_control(v)).split())[:_REF_MAX]

# ─── CUENTAS INDIVIDUALES ─────────────────────────────────────────────────────
# Cuentas de una persona dentro de un grupo grande: filas de `mesas` con tipo='individual'
# (numero 1..N, nombre «Individual N», sin zona). Todo el circuito de órdenes (cargar, enviar,
# cobrar, cobro parcial, pre-ticket, cierre) es el de las mesas; lo propio es:
#   - config individuales_activas (0/1) e individuales_cantidad (1..30), por PUT /api/config,
#     que sincroniza las filas en la misma transacción (_ind_sincronizar_en);
#   - el nombre (ordenes.referencia) es obligatorio al abrir y nunca queda vacío (D15, D19);
#   - «Mesa» opcional: ordenes.mesa_ref, hasta 10 caracteres (D14);
#   - /api/mesas solo las devuelve con ?con_individuales=1; no se reservan (D18) ni se
#     editan como mesas.
_IND_MAX, _IND_DEFECTO, _MESA_REF_MAX = 30, 10, 10
_MSG_IND_NO_MESA = "Las individuales no se editan como mesas: se manejan con «Activar individuales» en Mesas → Administrar"
_MSG_IND_NOMBRE = "Indicá el nombre: en una cuenta individual es obligatorio"
_MSG_IND_PARCIAL = "Las cuentas individuales no se cobran en parciales: usá Cobrar"
_MSG_IND_APAGADAS = "Las cuentas individuales están desactivadas o esta ya no está disponible: actualizá la pantalla"

def _mesa_ref(v):
    """«Mesa» de una individual como se guarda: una línea, sin control, NFC, hasta 10."""
    return " ".join(_nfc(_sin_control(v)).split())[:_MESA_REF_MAX]

def _rotulo_mesa_ref(mesa_ref):
    """La «Mesa» de una individual como se muestra: «4» -> «Mesa 4»; si ya empieza con «mesa»
    (sin distinguir mayúsculas: «Mesa 4», «mesa 4», «MESA 4») va tal cual; vacía -> ""."""
    t = " ".join(str(mesa_ref or "").split())
    if not t:
        return ""
    return t if t.casefold().startswith("mesa") else f"Mesa {t}"

def _rotulo_individual(numero, nombre, mesa_ref):
    """Rótulo único de una cuenta individual: «Individual n · Nombre (Mesa X)». Sin nombre
    queda «Individual n»; sin «Mesa», sin el paréntesis. Lo usan el log, /api/mesas (la
    cabecera y las tarjetas) y, desde la rama de impresión, Caja, Reporte e impresos."""
    t = f"Individual {numero}"
    nombre = " ".join(str(nombre or "").split())
    if nombre:
        t += f" · {nombre}"
    mr = _rotulo_mesa_ref(mesa_ref)
    return t + (f" ({mr})" if mr else "")

def _es_individual(mid):
    r = qone("SELECT tipo FROM mesas WHERE id=?", (mid,))
    return bool(r) and r["tipo"] == "individual"

def _ind_de_orden_en(db, o):
    """Datos de impresión de la orden `o` (fila o dict de ordenes) si es de una individual:
    {numero, persona, mesa_ref, rotulo}; None si es de una mesa común (todo queda como antes).
    En un parcial, la persona es la de la cuenta (el nombre de la orden original)."""
    m = db.execute("SELECT tipo, numero FROM mesas WHERE id=?", (o["mesa_id"],)).fetchone()
    if not m or m["tipo"] != "individual":
        return None
    persona = o["referencia"] or ""
    if o["parcial_de"] is not None:
        r = db.execute("SELECT referencia FROM ordenes WHERE id=?", (o["parcial_de"],)).fetchone()
        persona = (r["referencia"] if r else "") or ""
    persona = _nfc(" ".join(str(persona).split()))
    return {"numero": m["numero"], "persona": persona, "mesa_ref": o["mesa_ref"] or "",
            "rotulo": _nfc(_rotulo_individual(m["numero"], persona, o["mesa_ref"]))}

def _nom_log_en(db, o, nombre_mesa=None):
    """Cómo se nombra la orden `o` en el log: el rótulo si es de una individual; si no, el
    nombre de la mesa como siempre (nombre_mesa, si ya se tiene, o el de la tabla)."""
    ind = _ind_de_orden_en(db, o)
    if ind:
        return ind["rotulo"]
    if nombre_mesa is not None:
        return nombre_mesa
    mesa = db.execute("SELECT nombre FROM mesas WHERE id=?", (o["mesa_id"],)).fetchone()
    return mesa["nombre"] if mesa else "Mesa"

def _titulo_comanda_ind(ind):
    """Título de la comanda de una individual: «MESA 2 · RAUL» (la «Mesa» con el criterio de
    _rotulo_mesa_ref: no se duplica); sin «Mesa», «INDIVIDUAL n · RAUL»."""
    t = _rotulo_mesa_ref(ind["mesa_ref"]) or f"Individual {ind['numero']}"
    if ind["persona"]:
        t += f" · {ind['persona']}"
    return _nfc(t.upper())

def _lineas_titulo_comanda(t, ancho=32):          # 32 = _COMANDA_W
    """Partición del título de la comanda de una individual: [(ancho_x, lineas)]. Letra
    doble (16 columnas) si entra en 3 líneas; si no, doble alto a 32 columnas (hasta 3
    líneas, cortando con "..."; un nombre de 60 con «Mesa» de 10 entra entero)."""
    lin = textwrap.wrap(t, ancho // 2, break_on_hyphens=False) or [""]
    if len(lin) <= 3:
        return 2, lin
    lin = textwrap.wrap(t, ancho, break_on_hyphens=False) or [""]
    if len(lin) > 3:
        lin = lin[:3]
        lin[-1] = lin[-1][:ancho - 3].rstrip() + "..."
    return 1, lin

def _etiqueta_parcial_ind(k, persona, nombre):
    """Parcial de una individual en Caja/Reporte: «Parcial k (Raúl)» con el nombre de la
    persona; si el parcial tiene otro nombre (otro pagó), «Parcial k (Ana, de Raúl)»."""
    persona = " ".join(str(persona or "").split())
    nombre = " ".join(str(nombre or "").split())
    if persona and nombre and nombre.casefold() != persona.casefold():
        return f"Parcial {k} ({nombre}, de {persona})"
    return _etiqueta_parcial(k, persona or nombre)

def _ind_leer(valores):
    act = str(valores.get("individuales_activas") or "0").strip() == "1"
    try:
        n = int(str(valores.get("individuales_cantidad") or "").strip())
        assert 1 <= n <= _IND_MAX
    except Exception:
        n = _IND_DEFECTO
    return {"activas": act, "cantidad": n}

def _ind_config():
    return _ind_leer(get_config_dict())

def _ind_config_en(db):
    return _ind_leer({r[0]: r[1] for r in db.execute(
        "SELECT clave, valor FROM config WHERE clave IN ('individuales_activas','individuales_cantidad')").fetchall()})

def _ind_abiertas_en(db):
    """Individuales con una orden abierta: filas (id, numero, orden_id, referencia, mesa_ref,
    con_consumo); x[0] = id de la mesa, x[1] = número."""
    return db.execute(
        "SELECT m.id, m.numero, o.id AS orden_id, o.referencia, o.mesa_ref, "
        "  EXISTS(SELECT 1 FROM orden_items oi WHERE oi.orden_id=o.id AND oi.cantidad>0) AS con_consumo "
        "FROM mesas m JOIN ordenes o ON o.mesa_id=m.id AND o.estado='abierta' "
        "WHERE m.tipo='individual' GROUP BY m.id ORDER BY m.numero").fetchall()

def _ind_abiertas_json(abiertas):
    """Las abiertas para el aviso accionable de la pantalla (un toque lleva a cada una)."""
    return [{"mesa_id": x[0], "numero": x[1], "orden_id": x[2], "con_consumo": bool(x[5]),
             "rotulo": _rotulo_individual(x[1], x[3], x[4])} for x in abiertas]

def _plural_ind(n):
    return f"{n} individual{'es' if n != 1 else ''} abierta{'s' if n != 1 else ''}"

def _ind_rechazo(abiertas, activas, n):
    """_Rechazo (sin lanzar) si la config pedida deja afuera individuales abiertas (D13)."""
    if not activas and abiertas:
        return _Rechazo(f"No se pueden desactivar las cuentas individuales: hay {_plural_ind(len(abiertas))} "
                        f"(n.º {', '.join(str(x[1]) for x in abiertas)}). Cobralas o cancelalas primero. "
                        f"No se guardó ningún cambio.", 409, clave="individuales_activas",
                        abiertas=_ind_abiertas_json(abiertas))
    if activas and len(abiertas) > n:
        return _Rechazo(f"No se puede bajar a {n}: hay {_plural_ind(len(abiertas))}. El mínimo ahora es "
                        f"{len(abiertas)}. No se guardó ningún cambio.", 409, clave="individuales_cantidad",
                        minimo=len(abiertas), abiertas=_ind_abiertas_json(abiertas))
    return None

def _ind_pedido(antes, d):
    """(activas, cantidad) que resultan de aplicar el PUT d sobre la config `antes`."""
    act = d["individuales_activas"] == "1" if "individuales_activas" in d else antes["activas"]
    n = int(d["individuales_cantidad"]) if "individuales_cantidad" in d else antes["cantidad"]
    return act, n

def _ind_sincronizar_en(db, activas, n):
    """Deja las filas de individuales de acuerdo con la config, dentro de la transacción.
    Prendida: exactamente n activas = las abiertas + las de número más bajo; si faltan filas
    se crean con el número siguiente (ids y números nunca se reusan para otra cosa). Las que
    sobran se ocultan (activa=0), nunca se borran. Apagada: todas ocultas.
    Rechaza (D13) bajar por debajo de las abiertas y apagar con abiertas."""
    abiertas = _ind_abiertas_en(db)
    r = _ind_rechazo(abiertas, activas, n)
    if r:
        raise r
    if not activas:
        db.execute("UPDATE mesas SET activa=0 WHERE tipo='individual' AND activa=1")
        return
    filas = db.execute("SELECT id, numero, activa FROM mesas WHERE tipo='individual' ORDER BY numero, id").fetchall()
    quedan = {x[0] for x in abiertas}
    for r in filas:
        if len(quedan) >= n:
            break
        quedan.add(r["id"])
    prox = max((r["numero"] for r in filas), default=0) + 1
    while len(quedan) < n:
        quedan.add(db.execute("INSERT INTO mesas (numero,nombre,capacidad,zona,tipo) VALUES (?,?,1,NULL,'individual')",
                              (prox, f"Individual {prox}")).lastrowid)
        prox += 1
    for r in filas:
        nueva = 1 if r["id"] in quedan else 0
        if r["activa"] != nueva:
            db.execute("UPDATE mesas SET activa=? WHERE id=?", (nueva, r["id"]))

# ─── Cambios de una orden: solo con la orden ABIERTA y en una transaccion ─────
# q()/insert() hacen commit en cada sentencia. Los cambios de items, referencia, envio a
# cocina, el cobro y el cobro parcial se hacen dentro de _tx() (BEGIN IMMEDIATE: un solo
# escritor a la vez): se vuelve a leer el estado de la orden adentro, asi dos usuarios
# sobre la misma mesa no pisan un cobro ni agregan productos a una orden que otro acaba
# de cobrar.
#
# PATRON (todo o nada):
#   1. AFUERA de la transaccion: leer lo que usa q()/config (get_config_dict, moneda,
#      _jornada_corte, medios_activos, _estado_caja) y validar el cuerpo del pedido.
#   2. def hacer(db): ... con SOLO db.execute(...). Volver a leer la orden ahi
#      (_orden_abierta_en) y validar contra lo que hay AHORA. Para cortar: raise
#      _Rechazo(msg, status) -> rollback y {"error": msg}. El log va adentro con
#      _log_en(db, ...) para que quede o no quede junto con el cambio.
#   3. return _en_tx(hacer): BEGIN IMMEDIATE ... COMMIT; cualquier excepcion = ROLLBACK.
#      Base ocupada mas de 5 s (timeout de sqlite3) -> 409 "probá de nuevo".
# Codigo nuevo de ordenes: adentro solo db.execute y los ayudantes que reciben db
# (_orden_abierta_en, _recalc_en, _sin_preticket_en, _cierre_bloquea_en, _grupos_en,
# _separar_items, _log_en), y leer config/moneda/corte ANTES de entrar.
# Desde la rama cierre-atomico q()/qone()/insert() (y lo que los usa: log_action,
# _estado_caja, _calculo_cierre...) NO hacen commit dentro de _tx(): se suman a la misma
# transaccion. Eso permite que el cierre de caja calcule e inserte en una sola
# transaccion reusando su codigo de siempre. _tx() no se anida (RuntimeError).
from contextlib import contextmanager as _contextmanager

_MSG_ORDEN_NO_ABIERTA = "La mesa ya no está abierta (se cobró o se canceló): actualizá la pantalla"
_MSG_ORDEN_OCUPADA    = "Otro usuario está modificando esta mesa: probá de nuevo"
_CANT_MAX = 999

class _Rechazo(Exception):
    """Corta una transaccion (rollback) y se responde {"error": msg} con ese status."""
    def __init__(self, msg, status=409, **extra):
        super().__init__(msg); self.msg, self.status, self.extra = msg, status, extra

@_contextmanager
def _tx():
    if _en_transaccion():
        raise RuntimeError("_tx() anidada")
    db = get_db()
    if db.in_transaction:
        db.commit()
    db.execute("BEGIN IMMEDIATE")
    g._tx_activa = True
    try:
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        g._tx_activa = False

def _base_ocupada(ex):
    return isinstance(ex, sqlite3.OperationalError) and ("locked" in str(ex).lower() or "busy" in str(ex).lower())

def _en_tx(fn, ocupada=None):
    """Corre fn(db) en _tx(). _Rechazo -> (respuesta, status); base ocupada -> 409."""
    try:
        with _tx() as db:
            return fn(db)
    except _Rechazo as r:
        return jsonify({"error": r.msg, **r.extra}), r.status
    except sqlite3.OperationalError as ex:
        if _base_ocupada(ex):
            return jsonify({"error": ocupada or _MSG_ORDEN_OCUPADA}), 409
        raise

def _orden_abierta_en(db, oid):
    """La orden (Row) si existe y esta abierta; si no, _Rechazo 404/409."""
    o = db.execute("SELECT * FROM ordenes WHERE id=?", (oid,)).fetchone()
    if not o:
        raise _Rechazo("Orden no encontrada", 404)
    if o["estado"] != "abierta":
        raise _Rechazo(_MSG_ORDEN_NO_ABIERTA, 409)
    return o

def _recalc_en(db, oid):
    s = db.execute("SELECT COALESCE(SUM(cantidad*precio_snapshot),0) FROM orden_items WHERE orden_id=?", (oid,)).fetchone()[0] or 0
    db.execute("UPDATE ordenes SET subtotal=?,total=MAX(0,?-descuento) WHERE id=?", (s, s, oid))
    return s

def _sin_preticket_en(db, oid):
    db.execute("UPDATE ordenes SET preticket_at=NULL WHERE id=? AND preticket_at IS NOT NULL", (oid,))

def _cantidad_valida(v, nombre="La cantidad"):
    """Entero 1.._CANT_MAX (acepta 3 o "3"; no 2.5, true ni negativos)."""
    if isinstance(v, bool):
        raise _Rechazo(f"{nombre} tiene que ser un número entero de 1 a {_CANT_MAX}", 400)
    if isinstance(v, str) and v.strip().isdigit():
        v = int(v.strip())
    if not isinstance(v, int) or not (1 <= v <= _CANT_MAX):
        raise _Rechazo(f"{nombre} tiene que ser un número entero de 1 a {_CANT_MAX}", 400)
    return v

def _json_obj():
    d = request.get_json(silent=True)
    return d if isinstance(d, dict) else {}

def _log_en(db, accion, detalle=""):
    """log_action dentro de una _tx(): mismo registro, sin commit propio (si la
    transaccion se deshace, el registro tampoco queda)."""
    u = g.user if hasattr(g, "user") else {}
    db.execute("INSERT INTO activity_log (usuario_nombre,usuario_color,accion,detalle) VALUES (?,?,?,?)",
               (u.get("nombre", "") or "", u.get("color", "") or "", accion, detalle or ""))

def _cierre_bloquea_en(db, ahora, corte):
    """Lo mismo que _estado_caja()["cierre"] is not None (cierre vigente en la jornada
    actual), leido dentro de la transaccion: un cierre hecho mientras se esperaba el
    turno de escritura tambien se respeta."""
    hoy = jornada_de(ahora, corte).isoformat()
    ap = db.execute("SELECT created_at FROM aperturas_caja ORDER BY id DESC LIMIT 1").fetchone()
    if ap is None:
        return db.execute("SELECT 1 FROM cierres_caja WHERE fecha=? AND reabierta=0 LIMIT 1", (hoy,)).fetchone() is not None
    c = db.execute("SELECT fecha FROM cierres_caja WHERE reabierta=0 AND julianday(created_at) >= julianday(?) "
                   "ORDER BY id DESC LIMIT 1", (ap["created_at"],)).fetchone()
    return c is not None and c["fecha"] == hoy

@app.post("/api/ordenes/abrir/<int:mesa_id>")
@auth_required
def abrir_mesa(mesa_id):
    if _caja_cerrada_para_mesa(): return jsonify({"error": _MSG_CAJA_CERRADA}), 409
    ya = qone("SELECT id FROM ordenes WHERE mesa_id=? AND estado='abierta'", (mesa_id,))
    if ya: return jsonify({"error":"Mesa ya abierta","orden_id":ya["id"]}), 400
    d    = request.json or {}
    ref  = _ref_cliente(d.get("referencia", ""))
    es_ind = _es_individual(mesa_id)
    mref = _mesa_ref(d.get("mesa_ref", "")) if es_ind else ""
    if es_ind and not ref:
        return jsonify({"error": _MSG_IND_NOMBRE}), 400
    corte = _jornada_corte()
    def hacer(db):
        ahora = _ahora()
        # Un cierre hecho mientras se esperaba el turno de escritura tambien se respeta
        if _cierre_bloquea_en(db, ahora, corte):
            raise _Rechazo(_MSG_CAJA_CERRADA, 409)
        ya = db.execute("SELECT id FROM ordenes WHERE mesa_id=? AND estado='abierta'", (mesa_id,)).fetchone()
        if ya:
            raise _Rechazo("Mesa ya abierta", 400, orden_id=ya["id"])
        if es_ind:
            # Activar/bajar la cantidad/apagar pudo pasar mientras se esperaba el turno
            act = db.execute("SELECT activa FROM mesas WHERE id=?", (mesa_id,)).fetchone()
            if not _ind_config_en(db)["activas"] or not act or act[0] != 1:
                raise _Rechazo(_MSG_IND_APAGADAS, 409)
            return db.execute("INSERT INTO ordenes (mesa_id,mesero_id,referencia,mesa_ref,abierta_at) VALUES (?,?,?,?,?)",
                              (mesa_id, g.user["id"], ref, mref, ahora.strftime("%Y-%m-%d %H:%M:%S"))).lastrowid
        return db.execute("INSERT INTO ordenes (mesa_id,mesero_id,referencia,abierta_at) VALUES (?,?,?,?)",
                          (mesa_id, g.user["id"], ref, ahora.strftime("%Y-%m-%d %H:%M:%S"))).lastrowid
    try:
        with _tx() as db:
            oid = hacer(db)
    except _Rechazo as r:
        return jsonify({"error": r.msg, **r.extra}), r.status
    except sqlite3.OperationalError as ex:
        if _base_ocupada(ex):
            return jsonify({"error": _MSG_ORDEN_OCUPADA}), 409
        raise
    mesa = row_to_dict(qone("SELECT nombre, numero FROM mesas WHERE id=?", (mesa_id,)))
    if es_ind:
        log_action("Abrió individual", _rotulo_individual(mesa["numero"], ref, mref))
    else:
        log_action("Abrió mesa", (mesa["nombre"] if mesa else f"Mesa {mesa_id}") + (f' — "{ref}"' if ref else ""))
    return jsonify({"id":oid})

@app.put("/api/ordenes/<int:oid>/referencia")
@auth_required
def set_referencia(oid):
    d   = _json_obj()
    ref = _ref_cliente(d.get("referencia", ""))
    def hacer(db):
        o = _orden_abierta_en(db, oid)
        m = db.execute("SELECT nombre, numero, tipo FROM mesas WHERE id=?", (o["mesa_id"],)).fetchone()
        if m and m["tipo"] == "individual":
            # Individual (D19): el nombre se puede cambiar, nunca dejar vacío; «Mesa» opcional
            nuevo = ref if "referencia" in d else (o["referencia"] or "")
            mref  = _mesa_ref(d["mesa_ref"]) if "mesa_ref" in d else (o["mesa_ref"] or "")
            if not nuevo:
                raise _Rechazo(_MSG_IND_NOMBRE, 400)
            if nuevo != (o["referencia"] or "") or mref != (o["mesa_ref"] or ""):
                db.execute("UPDATE ordenes SET referencia=?, mesa_ref=? WHERE id=?", (nuevo, mref, oid))
                _log_en(db, "Cambió el nombre de la individual",
                        f"«{_rotulo_individual(m['numero'], o['referencia'], o['mesa_ref'])}» → "
                        f"«{_rotulo_individual(m['numero'], nuevo, mref)}»")
            return jsonify({"ok": True, "referencia": nuevo, "mesa_ref": mref,
                            "rotulo": _rotulo_individual(m["numero"], nuevo, mref)})
        db.execute("UPDATE ordenes SET referencia=? WHERE id=?", (ref, oid))
        return jsonify({"ok": True})
    return _en_tx(hacer)

@app.post("/api/ordenes/<int:oid>/item")
@auth_required
def add_item(oid):
    if _orden_cerrada(oid): return jsonify({"error": _MSG_JORNADA_CERRADA}), 409
    if _caja_cerrada_para_mesa(oid): return jsonify({"error": _MSG_CAJA_CERRADA}), 409
    d    = _json_obj()
    try:
        cant = _cantidad_valida(d.get("cantidad", 1))
    except _Rechazo as r:
        return jsonify({"error": r.msg}), r.status
    if d.get("producto_id") in (None, "") or isinstance(d.get("producto_id"), (bool, dict, list)):
        return jsonify({"error": "Falta el producto"}), 400
    prod = row_to_dict(qone("SELECT * FROM productos WHERE id=? AND activo=1", (d["producto_id"],)))
    if not prod: return jsonify({"error":"Producto no encontrado"}), 404
    pid   = prod["id"]
    notas = _sin_control(d.get("notas", "") or "")
    # Precio y foto calculados en el servidor (el precio que mande el cliente se ignora)
    try:
        v = _precio_venta(prod, d.get("formato_id"))
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400
    sector = _sector_de(pid)
    corte = _jornada_corte()
    def hacer(db):
        _orden_abierta_en(db, oid)
        if _cierre_bloquea_en(db, _ahora(), corte):
            raise _Rechazo(_MSG_CAJA_CERRADA, 409)
        # Se suma a un item igual NO enviado: mismo producto, formato, notas y precio
        # (si el precio cambio entre medio, va en otra linea con su propia foto).
        exist = db.execute(
            "SELECT * FROM orden_items WHERE orden_id=? AND producto_id=? AND notas=? AND enviado_cocina=0 "
            "AND presentacion_id IS ? AND precio_snapshot=?",
            (oid, pid, notas, v["presentacion_id"], v["precio"])).fetchone()
        if exist:
            if exist["cantidad"] + cant > _CANT_MAX:
                raise _Rechazo(f"Hasta {_CANT_MAX} unidades por línea", 400)
            db.execute("UPDATE orden_items SET cantidad=cantidad+? WHERE id=?", (cant, exist["id"]))
        else:
            db.execute("INSERT INTO orden_items (orden_id,producto_id,nombre_snapshot,precio_snapshot,cantidad,notas,sector,"
                       "presentacion_id,presentacion_nombre) VALUES (?,?,?,?,?,?,?,?,?)",
                       (oid, pid, v["nombre_snapshot"], v["precio"], cant, notas, sector,
                        v["presentacion_id"], v["presentacion_nombre"]))
        _recalc_en(db, oid)
        _sin_preticket_en(db, oid)
        return jsonify({"ok":True})
    return _en_tx(hacer)

# ── «+» / «−» / tacho sobre una línea YA ENVIADA a cocina o barra ─────────────
# «Pendiente de cocina» es un flag por línea (enviado_cocina). Para que la unidad que se
# suma con «+» llegue a la comanda, el «+» sobre una línea enviada NO la toca: suma a una
# línea igual pendiente (mismo producto, formato, aclaración y precio de la línea tocada)
# o crea una nueva copiando sus fotos (nombre, precio, sector, formato). Es lo mismo que
# pasa al agregar desde la grilla, así que tickets, reportes y cobro parcial no cambian.
# «−» sobre una línea enviada baja primero la pendiente igual (todavía no se preparó); lo
# que se quite de lo ya enviado, y el tacho sobre una línea enviada, queda en el registro.
_MSG_NOTA_ENVIADA = "Ya se envió a cocina: agregá el producto con la aclaración nueva"

def _pendiente_igual_en(db, it):
    """Línea NO enviada igual a `it` (producto, aclaración, formato y precio), o None."""
    return db.execute(
        "SELECT * FROM orden_items WHERE orden_id=? AND producto_id=? AND notas=? AND enviado_cocina=0 "
        "AND presentacion_id IS ? AND precio_snapshot=? AND id<>? ORDER BY id LIMIT 1",
        (it["orden_id"], it["producto_id"], it["notas"], it["presentacion_id"], it["precio_snapshot"],
         it["id"])).fetchone()

def _log_quito_enviado_en(db, it, cant, de, a):
    """«Quitó producto ya enviado a cocina» · «1x Tostado — Mesa 1 (de 2 a 1)»."""
    o = db.execute("SELECT * FROM ordenes WHERE id=?", (it["orden_id"],)).fetchone()
    lugar = "barra" if (it["sector"] or "") == "barra" else "cocina"
    _log_en(db, f"Quitó producto ya enviado a {lugar}",
            f"{cant}x {it['nombre_snapshot']} — {_nom_log_en(db, o)} (de {de} a {a})")

@app.put("/api/ordenes/item/<int:item_id>")
@auth_required
def update_item(item_id):
    d    = _json_obj()
    item = row_to_dict(qone("SELECT * FROM orden_items WHERE id=?", (item_id,)))
    if not item: return jsonify({"error":"Item no encontrado"}), 404
    if _orden_cerrada(item["orden_id"]): return jsonify({"error": _MSG_JORNADA_CERRADA}), 409
    if _caja_cerrada_para_mesa(item["orden_id"]): return jsonify({"error": _MSG_CAJA_CERRADA}), 409
    delta = d.get("delta", 0)
    if isinstance(delta, str) and delta.strip().lstrip("+-").isdigit():
        delta = int(delta.strip())
    if isinstance(delta, bool) or not isinstance(delta, int):
        return jsonify({"error": "El cambio de cantidad tiene que ser un número entero"}), 400
    hay_notas = "notas" in d
    notas_n = _sin_control(d.get("notas") or "") if hay_notas else None
    def hacer(db):
        it = db.execute("SELECT * FROM orden_items WHERE id=?", (item_id,)).fetchone()
        if not it:
            raise _Rechazo("Item no encontrado", 404)
        oid = it["orden_id"]
        _orden_abierta_en(db, oid)
        notas = notas_n if hay_notas else it["notas"]
        enviada = bool(it["enviado_cocina"])
        if enviada and notas != it["notas"]:
            # Cocina ya la recibió con la aclaración vieja: no se cambia por detrás
            raise _Rechazo(_MSG_NOTA_ENVIADA, 409)
        if enviada and delta > 0:
            pend = _pendiente_igual_en(db, it)
            if pend:
                if pend["cantidad"] + delta > _CANT_MAX:
                    raise _Rechazo(f"Hasta {_CANT_MAX} unidades por línea", 400)
                db.execute("UPDATE orden_items SET cantidad=cantidad+? WHERE id=?", (delta, pend["id"]))
                nueva_id = pend["id"]
            else:
                if delta > _CANT_MAX:
                    raise _Rechazo(f"Hasta {_CANT_MAX} unidades por línea", 400)
                nueva_id = db.execute(
                    "INSERT INTO orden_items (orden_id,producto_id,nombre_snapshot,precio_snapshot,cantidad,notas,sector,"
                    "presentacion_id,presentacion_nombre) VALUES (?,?,?,?,?,?,?,?,?)",
                    (oid, it["producto_id"], it["nombre_snapshot"], it["precio_snapshot"], delta, it["notas"],
                     it["sector"], it["presentacion_id"], it["presentacion_nombre"])).lastrowid
            _sin_preticket_en(db, oid)
            _recalc_en(db, oid)
            return jsonify({"ok": True, "pendiente_id": nueva_id})
        if enviada and delta < 0:
            quitar = -delta
            pend = _pendiente_igual_en(db, it)
            if pend:
                de_pend = min(quitar, pend["cantidad"])
                if pend["cantidad"] - de_pend == 0:
                    db.execute("DELETE FROM orden_items WHERE id=?", (pend["id"],))
                else:
                    db.execute("UPDATE orden_items SET cantidad=? WHERE id=?", (pend["cantidad"] - de_pend, pend["id"]))
                quitar -= de_pend
            if quitar > 0:
                nueva = max(0, it["cantidad"] - quitar)
                if nueva == 0:
                    db.execute("DELETE FROM orden_items WHERE id=?", (item_id,))
                else:
                    db.execute("UPDATE orden_items SET cantidad=? WHERE id=?", (nueva, item_id))
                _log_quito_enviado_en(db, it, it["cantidad"] - nueva, it["cantidad"], nueva)
            _sin_preticket_en(db, oid)
            _recalc_en(db, oid)
            return jsonify({"ok": True})
        nueva = max(0, it["cantidad"] + delta)
        if nueva > _CANT_MAX:
            raise _Rechazo(f"Hasta {_CANT_MAX} unidades por línea", 400)
        if nueva != it["cantidad"] or notas != it["notas"]:
            _sin_preticket_en(db, oid)
        if nueva == 0:
            db.execute("DELETE FROM orden_items WHERE id=?", (item_id,))
        else:
            db.execute("UPDATE orden_items SET cantidad=?,notas=? WHERE id=?", (nueva, notas, item_id))
        _recalc_en(db, oid)
        return jsonify({"ok":True})
    return _en_tx(hacer)

@app.delete("/api/ordenes/item/<int:item_id>")
@auth_required
def del_item(item_id):
    item = row_to_dict(qone("SELECT orden_id FROM orden_items WHERE id=?", (item_id,)))
    if not item: return jsonify({"error":"No encontrado"}), 404
    if _orden_cerrada(item["orden_id"]): return jsonify({"error": _MSG_JORNADA_CERRADA}), 409
    if _caja_cerrada_para_mesa(item["orden_id"]): return jsonify({"error": _MSG_CAJA_CERRADA}), 409
    def hacer(db):
        it = db.execute("SELECT * FROM orden_items WHERE id=?", (item_id,)).fetchone()
        if not it:
            raise _Rechazo("No encontrado", 404)
        _orden_abierta_en(db, it["orden_id"])
        db.execute("DELETE FROM orden_items WHERE id=?", (item_id,))
        if it["enviado_cocina"]:
            _log_quito_enviado_en(db, it, it["cantidad"], it["cantidad"], 0)
        _recalc_en(db, it["orden_id"])
        _sin_preticket_en(db, it["orden_id"])
        return jsonify({"ok":True})
    return _en_tx(hacer)

@app.post("/api/ordenes/<int:oid>/enviar-cocina")
@auth_required
def enviar_cocina(oid):
    """Marca enviados los items pendientes (todos, o los itemIds de ESTA orden). Solo con la
    orden abierta. Una orden ya cobrada/cancelada sin nada pendiente responde ok sin
    cambios: la pantalla de 1.0.16 (en cache del navegador) lo pide justo despues de
    cobrar, y el cobro ya los marco."""
    now  = datetime.now().isoformat()
    ids  = _json_obj().get("itemIds", [])
    if not isinstance(ids, list):
        ids = []
    ids = [i for i in ids if isinstance(i, int) and not isinstance(i, bool)]
    res = {}
    def hacer(db):
        o = db.execute("SELECT estado FROM ordenes WHERE id=?", (oid,)).fetchone()
        if not o:
            raise _Rechazo("Orden no encontrada", 404)
        n = db.execute("SELECT COUNT(*) FROM orden_items WHERE orden_id=? AND enviado_cocina=0", (oid,)).fetchone()[0] or 0
        if o["estado"] != "abierta":
            if n == 0:
                return jsonify({"ok": True, "sin_cambios": True})
            raise _Rechazo(_MSG_ORDEN_NO_ABIERTA, 409)
        if ids:
            for i in ids:
                db.execute("UPDATE orden_items SET enviado_cocina=1,enviado_at=? WHERE id=? AND orden_id=? AND enviado_cocina=0",
                           (now, i, oid))
        else:
            db.execute("UPDATE orden_items SET enviado_cocina=1,enviado_at=? WHERE orden_id=? AND enviado_cocina=0", (now, oid))
        res["n"] = n
        return jsonify({"ok":True})
    r = _en_tx(hacer)
    if res.get("n"):
        n = res["n"]
        orden = row_to_dict(qone("SELECT o.*, m.nombre AS mesa FROM ordenes o JOIN mesas m ON m.id=o.mesa_id WHERE o.id=?", (oid,)))
        log_action("Envió a cocina", f"{_nom_log_en(get_db(), orden, orden['mesa']) if orden else 'Mesa'} — {n} item{'s' if n!=1 else ''}")
    return r

def _descuento_valido(v, subtotal, sym="$", de="de la mesa"):
    """Descuento como numero 0 <= desc <= subtotal (vacio = 0). _Rechazo 400 si no."""
    if v in (None, ""):
        return 0.0
    try:
        assert not isinstance(v, (bool, list, dict))
        desc = float(v)
        assert desc == desc and abs(desc) != float("inf")
    except Exception:
        raise _Rechazo("Descuento inválido", 400)
    desc = round(desc, 2)
    if desc < 0 or desc > round(float(subtotal or 0), 2):
        raise _Rechazo(f"El descuento tiene que estar entre {_fmt_plata(0, sym)} y el subtotal {de} "
                       f"({_fmt_plata(subtotal or 0, sym)})", 400)
    return desc

_MSG_PCT = "El porcentaje de descuento tiene que estar entre 0 y 100, con hasta 2 decimales"

def _descuento_de(v, subtotal, sym="$", de="de la mesa"):
    """Descuento del pedido: un número ($, como siempre) o {"tipo": "monto"|"pct", "valor": x}.
    Devuelve (monto, pct): pct es None en $ (y cuando el % da $0: queda como sin descuento).
    En %: 0 a 100 con hasta 2 decimales; monto = subtotal × pct / 100 en pesos enteros,
    redondeo half-up (Decimal), sin pasar el subtotal. _Rechazo 400 si no es válido."""
    if not isinstance(v, dict):
        return _descuento_valido(v, subtotal, sym, de), None
    tipo = v.get("tipo")
    if tipo == "monto":
        return _descuento_valido(v.get("valor"), subtotal, sym, de), None
    if tipo != "pct":
        raise _Rechazo("Descuento inválido", 400)
    val = v.get("valor")
    try:
        assert not isinstance(val, (bool, list, dict)) and val not in (None, "")
        pct = decimal.Decimal(str(val).strip())
        assert pct.is_finite()
    except Exception:
        raise _Rechazo(_MSG_PCT, 400)
    if pct < 0 or pct > 100 or pct != pct.quantize(decimal.Decimal("0.01")):
        raise _Rechazo(_MSG_PCT, 400)
    sub = decimal.Decimal(str(round(float(subtotal or 0), 2)))
    monto = min((sub * pct / 100).quantize(decimal.Decimal("1"), rounding=decimal.ROUND_HALF_UP), sub)
    if monto <= 0:
        return 0.0, None
    return float(monto), float(pct)

def _desc_pct_txt(p):
    """12.5 -> '12,5'; 10.0 -> '10' (rótulo del descuento en %)."""
    return f"{float(p):.2f}".rstrip("0").rstrip(".").replace(".", ",")

def _rotulo_descuento(orden):
    """«Descuento» (en $, como siempre) o «Descuento 10%» si se cargó en %."""
    p = orden.get("descuento_pct")
    return "Descuento" if p is None else f"Descuento {_desc_pct_txt(p)}%"

# ─── Tope de descuento para mozos (1.0.20) ─────────────────────────────────────
# Config descuento_max_mesero «Descuento máximo para mozos (%)»: 0 a 100 con hasta 2
# decimales; sin la clave = 100 (sin tope). Lo controla el servidor en Cobrar y Cobro
# parcial (cuentas individuales incluidas) para el rol mesero: en % se compara el % pedido;
# en $ el % equivalente (monto / subtotal; en el parcial, sobre lo elegido). caja, admin y
# owner no tienen tope. Pasarse -> 403 con el tope, sin cobrar nada.
_CFG_DESC_MAX = "descuento_max_mesero"
_RE_TOPE = _re_red.compile(r"[0-9]{1,3}(\.[0-9]{1,2})?")

def _tope_de_texto(v):
    """'10', '12.5' o '12,5' -> Decimal de 0 a 100 (hasta 2 decimales); None si no es válido."""
    if v is None or isinstance(v, (bool, list, dict)):
        return None
    s_ = str(v).strip().replace(",", ".")
    if not _RE_TOPE.fullmatch(s_):
        return None
    t = decimal.Decimal(s_)
    return t if t <= 100 else None

def _tope_desc_usuario(cfg):
    """Tope (Decimal) del usuario actual, o None si no tiene: caja/admin/owner, tope 100 o sin
    configurar (un valor guardado inválido también cuenta como sin tope: el PUT no lo deja pasar)."""
    if (g.user or {}).get("rol") != "mesero":
        return None
    t = _tope_de_texto(cfg.get(_CFG_DESC_MAX))
    return None if t is None or t >= 100 else t

def _msg_tope(t):
    if t == 0:
        return "Tu usuario no puede aplicar descuentos: pedile a caja o administración"
    return f"Tu usuario puede aplicar hasta {_desc_pct_txt(t)}% de descuento: pedile a caja o administración"

_LOG_TOPE = "Descuento rechazado por el tope del mozo"

def _controlar_tope(tope, desc, dpct, subtotal, nom="", sym="$", que=""):
    """_Rechazo 403 si el descuento pasa el tope del mozo. Sin descuento (o un % que da $0) no se controla.
    Al rechazar deja en g el detalle para el registro: el endpoint lo escribe después de la transacción
    (que se deshace), con _log_tope_rechazado. El usuario va en su columna del registro."""
    if tope is None or not desc:
        return
    sub = decimal.Decimal(str(round(float(subtotal or 0), 2)))
    if dpct is not None:
        excede = decimal.Decimal(str(dpct)) > tope
        pedido = f"{_desc_pct_txt(dpct)}% ({_fmt_plata(desc, sym)})"
    else:
        excede = decimal.Decimal(str(round(float(desc), 2))) * 100 > tope * sub
        eq = (decimal.Decimal(str(round(float(desc), 2))) * 100 / sub).quantize(decimal.Decimal("0.01")) if sub else decimal.Decimal(0)
        pedido = f"{_fmt_plata(desc, sym)} ({_desc_pct_txt(eq)}% del subtotal {_fmt_plata(subtotal, sym)})"
    if excede:
        g._tope_rechazado = f"{nom}{que} — pidió {pedido}, tope {_desc_pct_txt(tope)}%"
        raise _Rechazo(_msg_tope(tope), 403, tope=float(tope))

def _log_tope_rechazado():
    det = getattr(g, "_tope_rechazado", None)
    if det:
        g._tope_rechazado = None
        log_action(_LOG_TOPE, det)

_MSG_MESA_CAMBIO_COBRO = "La mesa cambió mientras cobrabas: revisá el total"

@app.post("/api/ordenes/<int:oid>/cobrar")
@auth_required
def cobrar(oid):
    """Cobro de la mesa. Atomico: en una transaccion se vuelve a leer la orden; si ya no
    esta abierta (otro la cobro o cancelo) -> 409 y no cambia nada. Los items pendientes
    quedan marcados como enviados en el mismo paso (antes lo hacia la pantalla con un
    pedido aparte despues de cobrar)."""
    d     = _json_obj()
    if not qone("SELECT 1 FROM ordenes WHERE id=?", (oid,)):
        return jsonify({"error":"Orden no encontrada"}), 404
    # Con un cierre vigente en esta jornada el cobro no entraria en ningun cierre.
    # Con turno vencido o sin caja abierta NO se rechaza (lo toma la jornada nueva).
    if _estado_caja()["cierre"]:
        return jsonify({"error": _MSG_CAJA_CERRADA}), 403
    fp1 = d.get("forma_pago") or medios_activos()[0]
    fp2 = d.get("forma_pago2") or ""
    try:
        mp2 = float(d.get("monto_pago2",0) or 0)
        assert mp2 == mp2 and abs(mp2) != float("inf")
    except (TypeError, ValueError, AssertionError):
        return jsonify({"error": "Monto inválido"}), 400
    # Pago dividido: hay segundo medio o segundo monto. El monto se valida contra el total
    # (con el descuento) adentro de la transaccion. Sin pago dividido, como siempre.
    dividido = bool(fp2) or mp2 != 0
    if dividido and not fp2:
        return jsonify({"error": "Elegí el segundo método de pago"}), 400
    mp2 = round(mp2, 2)
    err = _medio_rechazado(fp1) or (_medio_rechazado(fp2) if fp2 and mp2 > 0 else None)
    if err: return jsonify({"error": err}), 400
    # total_visto (opcional, lo manda la pantalla desde 1.0.20): el total que se ve en el
    # modal. Si la mesa cambio mientras se cobraba (otro dispositivo agrego o quito algo),
    # 409 sin cobrar. Sin total_visto (pantalla vieja en cache), como siempre.
    total_visto = None
    if d.get("total_visto") is not None:
        total_visto = _numero_finito(d.get("total_visto"))
        if total_visto is None:
            return jsonify({"error": "Total inválido (total_visto)"}), 400
    obs = d.get("observaciones", "")
    cfg_ = get_config_dict()
    sym = cfg_.get("moneda", "$")
    tope = _tope_desc_usuario(cfg_)
    corte = _jornada_corte()
    def hacer(db):
        o = _orden_abierta_en(db, oid)
        ahora = _ahora()
        if _cierre_bloquea_en(db, ahora, corte):
            raise _Rechazo(_MSG_CAJA_CERRADA, 403)
        # Una mesa sin productos no se cobra (seria una venta de $0): se libera.
        if not db.execute("SELECT 1 FROM orden_items WHERE orden_id=? AND cantidad>0 LIMIT 1", (oid,)).fetchone():
            raise _Rechazo("La mesa no tiene productos: liberala", 400)
        subtotal = float(o["subtotal"] or 0)
        desc, dpct = _descuento_de(d.get("descuento", 0), subtotal, sym)
        total = max(0, subtotal - desc)
        if total_visto is not None and abs(round(total, 2) - round(total_visto, 2)) > 0.005:
            raise _Rechazo(_MSG_MESA_CAMBIO_COBRO, 409, total=round(total, 2))
        if tope is not None:
            _controlar_tope(tope, desc, dpct, subtotal, _nom_log_en(db, o), sym)
        if dividido and not (0 < mp2 < round(total, 2)):
            raise _Rechazo(f"El monto del segundo método tiene que ser mayor que {_fmt_plata(0, sym)} y menor "
                           f"que el total ({_fmt_plata(total, sym)})", 400)
        cur = db.execute("UPDATE ordenes SET estado='pagada',cerrada_at=?,descuento=?,descuento_pct=?,total=?,forma_pago=?,"
                         "forma_pago2=?,monto_pago2=?,observaciones=?,preticket_at=NULL,cobrado_por=? WHERE id=? AND estado='abierta'",
                         (ahora.isoformat(), desc, dpct, total, fp1, fp2, mp2, obs, g.user.get("nombre", "") or "", oid))
        if cur.rowcount != 1:
            raise _Rechazo(_MSG_ORDEN_NO_ABIERTA, 409)
        pend = db.execute("SELECT COUNT(*) FROM orden_items WHERE orden_id=? AND enviado_cocina=0", (oid,)).fetchone()[0] or 0
        db.execute("UPDATE orden_items SET enviado_cocina=1,enviado_at=? WHERE orden_id=? AND enviado_cocina=0",
                   (datetime.now().isoformat(), oid))
        nom  = _nom_log_en(db, o)
        # Saldo de una mesa con cobros parciales: el log dice cuanto se cobro antes
        np_, tp_ = db.execute("SELECT COUNT(*), COALESCE(SUM(total),0) FROM ordenes WHERE parcial_de=? AND estado='pagada'",
                              (oid,)).fetchone()
        antes = (f" (antes: {np_} parcial{'es' if np_ != 1 else ''}, {_fmt_plata(tp_, sym)})" if np_ else "")
        # Sin descuento y sin centavos, el log de siempre ($12.500). Con descuento o centavos,
        # el monto exacto y el descuento: «$11.250,00 (descuento $1.250,00)».
        if dpct is not None:
            cobro_txt = f"{nom} — {_fmt_plata(total, sym)} (descuento {_desc_pct_txt(dpct)}%: {_fmt_plata(desc, sym)})"
        elif desc or round(total, 2) != int(total):
            cobro_txt = f"{nom} — {_fmt_plata(total, sym)}" + (f" (descuento {_fmt_plata(desc, sym)})" if desc else "")
        else:
            cobro_txt = f"{nom} — {sym}{int(total):,}".replace(",", ".")
        _log_en(db, "Cobró mesa", cobro_txt + antes)
        if pend:
            _log_en(db, "Envió a cocina", f"{nom} — {pend} item{'s' if pend != 1 else ''}")
        return jsonify({"ok":True,"total":total})
    r = _en_tx(hacer)
    _log_tope_rechazado()
    return r

# ─── Cobro parcial ────────────────────────────────────────────────────────────
# Se separan productos de una mesa ABIERTA a una orden nueva ya 'pagada' (parcial_de =
# la original, mismos mesa_id/mesero_id/abierta_at, referencia = nombre de quien paga).
# Los items se MUEVEN (fila entera) o se PARTEN (la fila original baja y la hija recibe
# una copia con los mismos snapshots): nunca se copian ni se recalculan precios, asi
# caja, cierre, reportes y top productos suman cada unidad una sola vez.
#
# Grupo (clave): producto + formato + notas + precio. "Cerveza x6" puede estar en tres
# filas (2+2+2 enviadas en momentos distintos) y se elige como un solo grupo. La clave
# lleva tambien la cantidad que el grupo tenia: si el grupo cambio (otro cobro parcial,
# un agregado o quitado, el segundo toque de un doble clic) el pedido es viejo y se
# responde 409 "La mesa cambió" sin tocar nada.
_MSG_MESA_CAMBIO   = "La mesa cambió mientras elegías: revisá el cobro parcial"
_MSG_PARCIAL_TODO  = "Elegiste todo lo que queda en la mesa: para cobrar todo usá Cobrar"
_MSG_PARCIAL_PEND  = "Hay productos elegidos sin enviar a cocina/barra: enviá primero"
_OBS_MAX = 300

def _clave_grupo(it, cantidad):
    base = json.dumps([it["producto_id"], it["presentacion_id"], it["notas"] or "",
                       round(float(it["precio_snapshot"] or 0), 2)], ensure_ascii=False)
    return hashlib.sha1(base.encode("utf-8")).hexdigest()[:16] + "-" + str(int(cantidad))

def _grupos_en(db, oid):
    """Items de la orden agrupados por producto+formato+notas+precio, en el orden en que
    se cargaron. Cada grupo: clave, nombre, precio, notas, formato, cantidad, pendientes
    (sin enviar a cocina/barra) y filas (Row, de la mas vieja a la mas nueva)."""
    filas = db.execute("SELECT * FROM orden_items WHERE orden_id=? AND cantidad>0 ORDER BY created_at, id", (oid,)).fetchall()
    grupos, orden = {}, []
    for f in filas:
        k = (f["producto_id"], f["presentacion_id"], f["notas"] or "", round(float(f["precio_snapshot"] or 0), 2))
        if k not in grupos:
            grupos[k] = {"nombre": f["nombre_snapshot"], "precio": round(float(f["precio_snapshot"] or 0), 2),
                         "notas": f["notas"] or "", "formato": f["presentacion_nombre"] or "",
                         "producto_id": f["producto_id"], "cantidad": 0, "pendientes": 0, "filas": []}
            orden.append(k)
        gr = grupos[k]
        gr["cantidad"] += int(f["cantidad"]); gr["filas"].append(f)
        if not f["enviado_cocina"]:
            gr["pendientes"] += int(f["cantidad"])
    out = []
    for k in orden:
        gr = grupos[k]; gr["clave"] = _clave_grupo(gr["filas"][0], gr["cantidad"]); out.append(gr)
    return out

def _grupos_publicos(grupos):
    return [{k: v for k, v in gr.items() if k != "filas"} for gr in grupos]

def _separar_items(db, origen, destino, seleccion):
    """Motor de particion (reutilizable: cobro parcial; despues, pasar items entre mesas).
    seleccion = {clave: cantidad}. Valida TODO contra los items actuales de `origen`
    antes de tocar nada (_Rechazo 409 si una clave no existe o no alcanza) y despues
    mueve filas enteras a `destino` (de la mas vieja a la mas nueva) o parte la ultima:
    la original baja su cantidad y `destino` recibe una copia de TODAS sus columnas
    (snapshots, sector, formato, envio a cocina, hora) con la cantidad separada.
    Devuelve [(grupo, cantidad)]. No recalcula totales ni valida estados: eso es del
    llamador, dentro de la misma _tx()."""
    grupos = {gr["clave"]: gr for gr in _grupos_en(db, origen)}
    for clave, cant in seleccion.items():
        gr = grupos.get(clave)
        if gr is None or not (1 <= cant <= gr["cantidad"]):
            raise _Rechazo(_MSG_MESA_CAMBIO, 409)
    cols = ",".join(r[1] for r in db.execute("PRAGMA table_info(orden_items)").fetchall()
                    if r[1] not in ("id", "orden_id", "cantidad"))
    hecho = []
    for clave, cant in seleccion.items():
        falta = cant
        for f in grupos[clave]["filas"]:
            if falta <= 0:
                break
            if f["cantidad"] <= falta:
                db.execute("UPDATE orden_items SET orden_id=? WHERE id=? AND orden_id=?", (destino, f["id"], origen))
                falta -= f["cantidad"]
            else:
                db.execute("UPDATE orden_items SET cantidad=cantidad-? WHERE id=? AND orden_id=?", (falta, f["id"], origen))
                db.execute(f"INSERT INTO orden_items (orden_id,cantidad,{cols}) SELECT ?,?,{cols} FROM orden_items WHERE id=?",
                           (destino, falta, f["id"]))
                falta = 0
        hecho.append((grupos[clave], cant))
    return hecho

def _etiqueta_parcial(k, nombre=""):
    """«Parcial 2 (Raúl)» o «Parcial 2»."""
    return f"Parcial {k}" + (f" ({nombre})" if nombre else "")

def _parciales_en(db, oid):
    """Cobros parciales de la orden original oid, numerados k = 1, 2... por orden de
    creacion (los anulados cuentan: un numero nunca se reusa)."""
    out = []
    for k, r in enumerate(db.execute("SELECT id, referencia, total, forma_pago, cerrada_at, estado, anulada_at, cobrado_por "
                                     "FROM ordenes WHERE parcial_de=? ORDER BY id", (oid,)).fetchall(), 1):
        out.append({"id": r["id"], "parcial_k": k, "etiqueta": _etiqueta_parcial(k, r["referencia"] or ""),
                    "nombre": r["referencia"] or "", "total": r["total"], "forma_pago": r["forma_pago"],
                    "cerrada_at": r["cerrada_at"], "estado": r["estado"], "anulada_at": r["anulada_at"],
                    "cobrado_por": r["cobrado_por"] or ""})
    return out

def _parcial_k_en(db, hija):
    """(k, original) del parcial `hija`; (None, None) si no es un parcial."""
    r = db.execute("SELECT parcial_de FROM ordenes WHERE id=?", (hija,)).fetchone()
    if not r or r["parcial_de"] is None:
        return None, None
    k = db.execute("SELECT COUNT(*) FROM ordenes WHERE parcial_de=? AND id<=?", (r["parcial_de"], hija)).fetchone()[0]
    return int(k), r["parcial_de"]

def _ctx_ticket(orden):
    """Contexto de cobro parcial para imprimir la orden (dict de ordenes):
    - parcial: {"tipo": "parcial", "titulo": "Orden #N · Parcial k (nombre)"} (N = original)
    - cobro final con parciales vigentes: {"tipo": "saldo", "titulo": "Orden #N · Saldo"}
    - mesa abierta con parciales vigentes (pre-ticket): {"tipo": "abierta"}
    Siempre con "vigentes" (parciales pagados de la visita), "n" y "suma". None si la orden
    no tiene nada que ver con parciales: el ticket sale exactamente como antes."""
    db = get_db()
    if orden.get("parcial_de") is not None:
        k, orig = _parcial_k_en(db, orden["id"])
        return {"tipo": "parcial", "titulo": f"Orden #{orig} · " + _etiqueta_parcial(k, orden.get("referencia") or ""),
                "vigentes": [], "n": 0, "suma": 0.0}
    vig = [p for p in _parciales_en(db, orden["id"]) if p["estado"] == "pagada"]
    if not vig:
        return None
    suma = round(sum(float(p["total"] or 0) for p in vig), 2)
    if orden.get("estado") == "pagada":
        return {"tipo": "saldo", "titulo": f"Orden #{orden['id']} · Saldo", "vigentes": vig, "n": len(vig), "suma": suma}
    return {"tipo": "abierta", "titulo": "", "vigentes": vig, "n": len(vig), "suma": suma}

# Caja, Reporte e impresos: la fila de un parcial se ve «Mesa 3 · Parcial 1 (Raúl)».
# Las consultas agregan estas columnas (o = ordenes) y _etiquetar_mesas las saca.
_SQL_COLS_PARCIAL = ("o.parcial_de AS _pd, o.referencia AS _ref, "
                     "(SELECT COUNT(*) FROM ordenes x WHERE x.parcial_de=o.parcial_de AND x.id<=o.id) AS _pk, "
                     "m.tipo AS _tipo, m.numero AS _num, o.mesa_ref AS _mref, "
                     "(SELECT x.referencia FROM ordenes x WHERE x.id=o.parcial_de) AS _ref_orig")

def _etiquetar_mesas(filas):
    out = []
    for r in filas:
        r = dict(r)
        pd, ref, pk = r.pop("_pd", None), r.pop("_ref", None), r.pop("_pk", None)
        dpct = r.pop("_dpct", None)
        if dpct is not None:
            r["descuento_pct"] = dpct
        tipo, num, mref, ref_orig = r.pop("_tipo", None), r.pop("_num", None), r.pop("_mref", None), r.pop("_ref_orig", None)
        if tipo == "individual":
            # Individual: «Individual n · Nombre (Mesa X)»; parcial «Individual n · Parcial k (nombre)»
            if pd is not None:
                r["mesa"] = _nfc(f"Individual {num} · " + _etiqueta_parcial_ind(pk, ref_orig, ref))
            else:
                r["mesa"] = _nfc(_rotulo_individual(num, ref, mref))
        elif pd is not None:
            r["mesa"] = f"{r['mesa']} · " + _etiqueta_parcial(pk, ref or "")
        r["parcial_de"] = pd
        out.append(r)
    return out

def _numero_finito(v):
    if isinstance(v, (bool, list, dict)) or v in (None, ""):
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x and abs(x) != float("inf") else None

@app.post("/api/ordenes/<int:oid>/cobrar-parcial")
@auth_required
def cobrar_parcial(oid):
    """Cobra una parte de una mesa abierta. Cuerpo: {items: [{clave, cantidad}],
    descuento, forma_pago, nombre, observaciones, total_visto}. Todo en una transaccion:
    o se crea la orden pagada con sus items, se descuenta de la mesa y queda el log, o
    no cambia nada. Mismos permisos y misma regla de caja que Cobrar."""
    d = _json_obj()
    o0 = qone("SELECT mesa_id FROM ordenes WHERE id=?", (oid,))
    if not o0:
        return jsonify({"error": "Orden no encontrada"}), 404
    # Cuentas individuales: se cobran completas (con pago dividido si hace falta), nunca en parciales
    if _es_individual(o0["mesa_id"]):
        return jsonify({"error": _MSG_IND_PARCIAL}), 400
    if _estado_caja()["cierre"]:
        return jsonify({"error": _MSG_CAJA_CERRADA}), 403
    sel_raw = d.get("items")
    if not isinstance(sel_raw, list) or not sel_raw:
        return jsonify({"error": "Elegí al menos un producto para el cobro parcial"}), 400
    sel = {}
    for x in sel_raw:
        if not isinstance(x, dict) or not isinstance(x.get("clave"), str) or not x["clave"].strip():
            return jsonify({"error": "Selección inválida"}), 400
        try:
            cant = _cantidad_valida(x.get("cantidad"))
        except _Rechazo as r:
            return jsonify({"error": r.msg}), r.status
        sel[x["clave"].strip()] = sel.get(x["clave"].strip(), 0) + cant
    # Un solo medio por parcial (sin pago dividido)
    if str(d.get("forma_pago2") or "").strip() or (_numero_finito(d.get("monto_pago2")) or 0) != 0:
        return jsonify({"error": "El cobro parcial se paga con un solo medio de pago"}), 400
    fp = str(d.get("forma_pago") or medios_activos()[0]).strip()
    err = _medio_rechazado(fp)
    if err:
        return jsonify({"error": err}), 400
    total_visto = _numero_finito(d.get("total_visto"))
    if total_visto is None:
        return jsonify({"error": "Falta el total que se ve en pantalla (total_visto)"}), 400
    nombre = _ref_cliente(d.get("nombre", ""))
    obs = " ".join(_sin_control(d.get("observaciones", "") or "").split())[:_OBS_MAX]
    cfg_ = get_config_dict()
    sym, corte = cfg_.get("moneda", "$"), _jornada_corte()
    tope = _tope_desc_usuario(cfg_)
    medio_txt = _MEDIO_NOMBRE.get(fp.lower(), fp)
    def hacer(db):
        o = _orden_abierta_en(db, oid)
        if db.execute("SELECT 1 FROM mesas WHERE id=? AND tipo='individual'", (o["mesa_id"],)).fetchone():
            raise _Rechazo(_MSG_IND_PARCIAL, 400)
        ahora = _ahora()
        if _cierre_bloquea_en(db, ahora, corte):
            raise _Rechazo(_MSG_CAJA_CERRADA, 403)
        grupos = {gr["clave"]: gr for gr in _grupos_en(db, oid)}
        for clave, cant in sel.items():
            if clave not in grupos or cant > grupos[clave]["cantidad"]:
                raise _Rechazo(_MSG_MESA_CAMBIO, 409)
        if any(grupos[c]["pendientes"] for c in sel):
            raise _Rechazo(_MSG_PARCIAL_PEND, 409, pendientes=True)
        if sum(sel.values()) >= sum(gr["cantidad"] for gr in grupos.values()):
            raise _Rechazo(_MSG_PARCIAL_TODO, 400, todo=True)
        subtotal = round(sum(grupos[c]["precio"] * n for c, n in sel.items()), 2)
        desc, dpct = _descuento_de(d.get("descuento", 0), subtotal, sym, "del cobro parcial")
        total = round(max(0, subtotal - desc), 2)
        if abs(total - round(total_visto, 2)) > 0.005:
            raise _Rechazo(_MSG_MESA_CAMBIO, 409, total=total)
        if tope is not None:
            _controlar_tope(tope, desc, dpct, subtotal, _nom_log_en(db, o), sym, " (cobro parcial)")
        cur = db.execute(
            "INSERT INTO ordenes (mesa_id,mesero_id,estado,abierta_at,cerrada_at,subtotal,descuento,total,forma_pago,"
            "forma_pago2,monto_pago2,observaciones,referencia,parcial_de,cobrado_por,mesa_ref,descuento_pct) "
            "VALUES (?,?,'pagada',?,?,0,?,0,?,'',0,?,?,?,?,?,?)",
            (o["mesa_id"], o["mesero_id"], o["abierta_at"], ahora.isoformat(), desc, fp, obs, nombre, oid,
             g.user.get("nombre", "") or "", o["mesa_ref"] or "", dpct))
        hija = cur.lastrowid
        hecho = _separar_items(db, oid, hija, sel)
        if abs(_recalc_en(db, hija) - subtotal) > 0.005:      # no deberia pasar nunca
            raise _Rechazo(_MSG_MESA_CAMBIO, 409)
        _recalc_en(db, oid)
        _sin_preticket_en(db, oid)
        k, _ = _parcial_k_en(db, hija)
        etq  = _etiqueta_parcial(k, nombre)
        nom  = _nom_log_en(db, o)
        det  = ", ".join(f"{n}x {gr['nombre']}" for gr, n in hecho)
        _log_en(db, "Cobró parcial",
                f"{nom} · {etq} — {det} — subtotal {_fmt_plata(subtotal, sym)}, "
                + (f"descuento {_desc_pct_txt(dpct)}%: {_fmt_plata(desc, sym)}, " if dpct is not None else f"descuento {_fmt_plata(desc, sym)}, ") +
                f"total {_fmt_plata(total, sym)} — {medio_txt} — orden #{hija} (de #{oid})")
        resto = db.execute("SELECT subtotal FROM ordenes WHERE id=?", (oid,)).fetchone()[0]
        res = {"ok": True, "orden_id": hija, "parcial_de": oid, "parcial_k": k, "etiqueta": etq,
               "subtotal": subtotal, "descuento": desc, "total": total, "resto": resto}
        if dpct is not None:
            res["descuento_pct"] = dpct
        return jsonify(res)
    r = _en_tx(hacer)
    _log_tope_rechazado()
    return r

_MSG_PARCIAL_SALDO_COBRADO = ("La mesa ya se cobró completa (el saldo está cobrado): este parcial ya no se puede anular. "
                              "Si hay que corregir el medio de pago, usá Editar pago")
_MSG_PARCIAL_MESA_CANCELADA = "La mesa de este parcial se canceló o se anuló: el parcial ya no se puede anular"
_MSG_PARCIAL_YA_ANULADO = "Este parcial ya está anulado"

@app.post("/api/ordenes/<int:hid>/anular-parcial")
@auth_required
def anular_parcial(hid):
    """Anula un cobro parcial (D8). Mismos roles que anular una mesa, motivo obligatorio,
    con la caja abierta y la jornada del parcial sin cerrar. Solo si la mesa original
    sigue abierta: los items vuelven a ella (fusionando con las lineas iguales: mismo
    producto, formato, nota, precio y envio a cocina) y el parcial queda cancelado con
    anulada_at/anulada_por/anulada_motivo; su numero k no se reutiliza. Con el saldo ya
    cobrado o la mesa cancelada: bloqueado. Todo en una transaccion."""
    if g.user["rol"] not in ("caja", "admin", "owner"):
        return jsonify({"error": "Sin permiso"}), 403
    motivo = " ".join(_sin_control((_json_obj().get("motivo") or "")).split())[:300]
    if not motivo:
        return jsonify({"error": "Indicá el motivo de la anulación"}), 400
    sym, corte = get_config_dict().get("moneda", "$"), _jornada_corte()
    def hacer(db):
        h = db.execute("SELECT * FROM ordenes WHERE id=?", (hid,)).fetchone()
        if not h:
            raise _Rechazo("Orden no encontrada", 404)
        if h["parcial_de"] is None:
            raise _Rechazo("Esta orden no es un cobro parcial", 400)
        if h["anulada_at"] or h["estado"] != "pagada":
            raise _Rechazo(_MSG_PARCIAL_YA_ANULADO, 409)
        ahora = _ahora()
        if _cierre_bloquea_en(db, ahora, corte):
            raise _Rechazo("Caja cerrada: reabrila para anular", 403)
        jp = jornada_de(h["cerrada_at"], corte).isoformat() if h["cerrada_at"] else None
        if jp and jp != jornada_de(ahora, corte).isoformat() and db.execute(
                "SELECT 1 FROM cierres_caja WHERE fecha=? AND reabierta=0 LIMIT 1", (jp,)).fetchone():
            raise _Rechazo(f"El parcial es de la jornada {jp[8:10]}/{jp[5:7]}, que ya está cerrada: no se puede anular", 409)
        o = db.execute("SELECT * FROM ordenes WHERE id=?", (h["parcial_de"],)).fetchone()
        if not o or o["estado"] == "cancelada":
            raise _Rechazo(_MSG_PARCIAL_MESA_CANCELADA, 409)
        if o["estado"] != "abierta":
            raise _Rechazo(_MSG_PARCIAL_SALDO_COBRADO, 409)
        k, orig = _parcial_k_en(db, hid)
        etq = _etiqueta_parcial(k, h["referencia"] or "")
        filas = db.execute("SELECT * FROM orden_items WHERE orden_id=? ORDER BY created_at, id", (hid,)).fetchall()
        det = ", ".join(f"{f['cantidad']}x {f['nombre_snapshot']}" for f in filas if f["cantidad"] > 0) or "sin productos"
        for f in filas:
            igual = db.execute(
                "SELECT id FROM orden_items WHERE orden_id=? AND cantidad>0 AND producto_id IS ? AND presentacion_id IS ? "
                "AND COALESCE(notas,'')=? AND ROUND(precio_snapshot,2)=ROUND(?,2) AND enviado_cocina=? ORDER BY created_at, id LIMIT 1",
                (orig, f["producto_id"], f["presentacion_id"], f["notas"] or "", f["precio_snapshot"], f["enviado_cocina"])).fetchone()
            if igual:
                db.execute("UPDATE orden_items SET cantidad=cantidad+? WHERE id=?", (f["cantidad"], igual["id"]))
                db.execute("DELETE FROM orden_items WHERE id=?", (f["id"],))
            else:
                db.execute("UPDATE orden_items SET orden_id=? WHERE id=?", (orig, f["id"]))
        _recalc_en(db, orig)
        _sin_preticket_en(db, orig)
        # El parcial conserva su total (lo que se habia cobrado) para «Parciales anulados»
        db.execute("UPDATE ordenes SET estado='cancelada', anulada_at=?, anulada_por=?, anulada_motivo=? WHERE id=?",
                   (_ts(ahora), g.user.get("nombre", "") or "", motivo, hid))
        nom = _nom_log_en(db, o)
        medio = _MEDIO_NOMBRE.get(str(h["forma_pago"] or "").lower(), h["forma_pago"] or "")
        _log_en(db, "Anuló parcial",
                f"{nom} · {etq} — {det} — {_fmt_plata(h['total'] or 0, sym)} ({medio}) — los productos vuelven a la mesa "
                f"(orden #{orig}) — orden #{hid} — motivo: {motivo}")
        return jsonify({"ok": True, "orden_id": orig, "mesa_id": o["mesa_id"], "etiqueta": etq,
                        "resto": db.execute("SELECT subtotal FROM ordenes WHERE id=?", (orig,)).fetchone()[0]})
    return _en_tx(hacer)

@app.put("/api/ordenes/<int:oid>/pago")
@auth_required
def update_orden_pago(oid):
    if g.user["rol"] not in ("caja","admin","owner"):
        return jsonify({"error":"Sin permiso"}), 403
    d      = request.json or {}
    orden  = row_to_dict(qone("SELECT id, mesa_id, total, cerrada_at, forma_pago, forma_pago2, monto_pago2 FROM ordenes WHERE id=? AND estado='pagada'", (oid,)))
    if not orden: return jsonify({"error":"Orden no encontrada"}), 404
    # Editar pago SOLO cambia los medios (y como se reparte el total entre dos). Nunca
    # toca total, subtotal, descuento, items ni el monto cobrado: los campos extra se
    # ignoran y los montos de los medios tienen que sumar exactamente el total.
    total = round(float(orden["total"] or 0), 2)
    fp1 = d.get("forma_pago") or medios_activos()[0]
    fp2 = str(d.get("forma_pago2") or "").strip()
    try:
        mp2 = round(float(d.get("monto_pago2", 0) or 0), 2)
        mp1 = None if d.get("monto_pago1") in (None, "") else round(float(d["monto_pago1"]), 2)
        assert mp2 == mp2 and abs(mp2) != float("inf") and (mp1 is None or (mp1 == mp1 and abs(mp1) != float("inf")))
    except Exception:
        return jsonify({"error": "Monto inválido"}), 400
    msg_suma = f"Los montos de los medios tienen que sumar exactamente el total de la orden ({_fmt_plata(total)})"
    if not fp2:
        if mp2 != 0:
            return jsonify({"error": msg_suma}), 400
        if mp1 is not None and mp1 != total:
            return jsonify({"error": msg_suma}), 400
    else:
        if str(fp2).lower() == str(fp1).lower():
            return jsonify({"error": "Los dos medios de pago tienen que ser distintos"}), 400
        if not (0 < mp2 < total) or (mp1 is not None and round(mp1 + mp2, 2) != total):
            return jsonify({"error": msg_suma}), 400
    # Un medio desactivado se acepta solo si es uno que la orden ya tenia: corregir
    # un pago viejo (o su monto) no obliga a cambiar el medio.
    ya = {str(orden.get("forma_pago") or "").lower(), str(orden.get("forma_pago2") or "").lower()} - {""}
    err = (_medio_rechazado(fp1, fp1 if str(fp1).lower() in ya else None) or
           (_medio_rechazado(fp2, fp2 if str(fp2).lower() in ya else None) if fp2 and mp2 > 0 else None))
    if err: return jsonify({"error": err}), 400
    def txt(a, b, m):
        m = float(m or 0)
        return (a or "efectivo") + (f" + {b} {_fmt_plata(m)}" if b and m > 0 else "")
    antes, despues = txt(orden["forma_pago"], orden["forma_pago2"], orden["monto_pago2"]), txt(fp1, fp2, mp2)
    jo = jornada_de(orden["cerrada_at"]).isoformat() if orden["cerrada_at"] else None
    tarde = ""
    if jo and _cierre_vigente(jo):
        tarde = f" — después del cierre de la jornada {jo}"
    elif jo and jo < jornada_de(_ahora()).isoformat():
        tarde = f" — jornada {jo} ya terminada (sin cierre)"
    q("UPDATE ordenes SET forma_pago=?, forma_pago2=?, monto_pago2=?, pago_modificado_at=? WHERE id=?",
      (fp1, fp2, mp2, _ts(_ahora()), oid))
    mesa = row_to_dict(qone("SELECT nombre FROM mesas WHERE id=?", (orden["mesa_id"],)))
    log_action("Modificó forma de pago",
               f"Orden #{oid} ({mesa['nombre'] if mesa else 'mesa'}, {_fmt_plata(orden['total'] or 0)}): {antes} → {despues}"
               + tarde)
    return jsonify({"ok": True})

_MSG_COBRADA_NO_SE_CANCELA = "Una venta cobrada no se cancela: solo se puede cambiar el medio de pago"

@app.post("/api/ordenes/<int:oid>/cancelar")
@auth_required
def cancelar_orden(oid):
    """Cancelar una mesa ABIERTA (endpoint viejo; ninguna pantalla lo usa): motivo
    obligatorio, mismos roles que "Anular", queda con motivo/usuario/hora, en el log y en
    "Mesas anuladas". Una mesa COBRADA no se cancela: solo se le cambia el medio de pago."""
    if g.user["rol"] not in ("caja", "admin", "owner"):
        return jsonify({"error": "Sin permiso"}), 403
    est = qone("SELECT estado FROM ordenes WHERE id=?", (oid,))
    if est and est["estado"] == "pagada":
        return jsonify({"error": _MSG_COBRADA_NO_SE_CANCELA}), 409
    motivo = str((request.get_json(silent=True) or {}).get("motivo") or "").strip()[:300]
    if not motivo:
        return jsonify({"error": "Indicá el motivo de la cancelación"}), 400
    o = row_to_dict(qone("SELECT o.*, m.nombre AS mesa FROM ordenes o JOIN mesas m ON m.id=o.mesa_id WHERE o.id=?", (oid,)))
    if not o:
        return jsonify({"error": "Orden no encontrada"}), 404
    if o["estado"] != "abierta":
        return jsonify({"error": "La mesa ya está cancelada"}), 409
    q("UPDATE ordenes SET estado='cancelada', cerrada_at=?, anulada_motivo=?, anulada_por=?, preticket_at=NULL WHERE id=?",
      (_ahora().isoformat(), motivo, g.user.get("nombre", ""), oid))
    log_action("Canceló mesa", f"{_nom_log_en(get_db(), o, o['mesa'])} — orden #{oid}, {_fmt_plata(o['total'] or 0)} (abierta) — motivo: {motivo}")
    return jsonify({"ok": True})

@app.post("/api/ordenes/<int:oid>/anular")
@auth_required
def anular_orden(oid):
    """Anula una mesa ABIERTA con consumo sin cobrar (motivo obligatorio). No se borra:
    queda cancelada con motivo, usuario y hora; no cuenta en ningun total; queda en el
    log y se informa en historial y reporte ("Mesas anuladas")."""
    if g.user["rol"] not in ("caja", "admin", "owner"):
        return jsonify({"error": "Sin permiso"}), 403
    motivo = str((request.get_json(silent=True) or {}).get("motivo") or "").strip()[:300]
    if not motivo:
        return jsonify({"error": "Indicá el motivo de la anulación"}), 400
    o = row_to_dict(qone("SELECT o.*, m.nombre AS mesa FROM ordenes o JOIN mesas m ON m.id=o.mesa_id WHERE o.id=?", (oid,)))
    if not o:
        return jsonify({"error": "Orden no encontrada"}), 404
    if o["estado"] != "abierta":
        return jsonify({"error": "Solo se anula una mesa abierta (esta ya está cobrada o cancelada)"}), 409
    items = q("SELECT nombre_snapshot, cantidad FROM orden_items WHERE orden_id=? AND cantidad>0", (oid,))
    ahora = _ahora()
    q("UPDATE ordenes SET estado='cancelada', cerrada_at=?, anulada_motivo=?, anulada_por=?, preticket_at=NULL WHERE id=?",
      (ahora.isoformat(), motivo, g.user.get("nombre", ""), oid))
    det_items = ", ".join(f"{r['cantidad']}x {r['nombre_snapshot']}" for r in items) or "sin productos"
    log_action("Anuló mesa", f"{_nom_log_en(get_db(), o, o['mesa'])} — orden #{oid}, {_fmt_plata(o['total'] or 0)} ({det_items}), "
                             f"abierta {str(o['abierta_at'])[8:10]}/{str(o['abierta_at'])[5:7]} {str(o['abierta_at'])[11:16]} — motivo: {motivo}")
    return jsonify({"ok": True})

@app.post("/api/ordenes/<int:oid>/liberar")
@auth_required
def liberar_mesa(oid):
    """Libera una mesa ABIERTA SIN productos (abierta por error): cualquier usuario, sin
    motivo. El servidor valida que no tenga productos (si tiene: 409, se cancela con
    motivo). Queda cancelada SIN motivo (no es una venta anulada: no cuenta en "Mesas
    anuladas") y en el log como "Liberó mesa" con usuario y hora."""
    o = row_to_dict(qone("SELECT o.*, m.nombre AS mesa FROM ordenes o JOIN mesas m ON m.id=o.mesa_id WHERE o.id=?", (oid,)))
    if not o:
        return jsonify({"error": "Orden no encontrada"}), 404
    if o["estado"] == "pagada":
        return jsonify({"error": _MSG_COBRADA_NO_SE_CANCELA}), 409
    if o["estado"] != "abierta":
        return jsonify({"error": "La mesa ya está liberada o cancelada"}), 409
    if qone("SELECT 1 FROM orden_items WHERE orden_id=? AND cantidad>0 LIMIT 1", (oid,)):
        return jsonify({"error": "La mesa tiene productos: no se libera. Cobrala o cancelala con motivo."}), 409
    q("DELETE FROM orden_items WHERE orden_id=? AND cantidad<=0", (oid,))
    q("UPDATE ordenes SET estado='cancelada', cerrada_at=?, anulada_por=?, preticket_at=NULL WHERE id=? AND estado='abierta'",
      (_ahora().isoformat(), g.user.get("nombre", ""), oid))
    log_action("Liberó mesa", f"{_nom_log_en(get_db(), o, o['mesa'])} — orden #{oid}, sin productos, "
                              f"abierta {str(o['abierta_at'])[8:10]}/{str(o['abierta_at'])[5:7]} {str(o['abierta_at'])[11:16]}")
    return jsonify({"ok": True})

def _sin_preticket(oid):
    """Agregar, cambiar o quitar productos deja vencido el pre-ticket impreso: la mesa
    vuelve a verse como ocupada normal hasta que se imprima otro."""
    q("UPDATE ordenes SET preticket_at=NULL WHERE id=? AND preticket_at IS NOT NULL", (oid,))

def _recalc(oid):
    row = qone("SELECT COALESCE(SUM(cantidad*precio_snapshot),0) AS s FROM orden_items WHERE orden_id=?", (oid,))
    s   = row["s"] if row else 0
    q("UPDATE ordenes SET subtotal=?,total=MAX(0,?-(SELECT descuento FROM ordenes WHERE id=?)) WHERE id=?", (s,s,oid,oid))

# ─── CATEGORÍAS ───────────────────────────────────────────────────────────────
@app.get("/api/productos/categorias")
@auth_required
def get_cats():
    cats = rows_to_list(q("SELECT * FROM categorias WHERE activa=1 ORDER BY orden,nombre"))
    for c in cats:                     # cajero_edita solo viaja si está prendido
        if not c.get("cajero_edita"): c.pop("cajero_edita", None)
    return jsonify(cats)

_RE_COLOR_CAT = _re_red.compile(r"#[0-9A-Fa-f]{6}")
_MSG_COLOR_CAT = "El color tiene que ser #rrggbb (por ejemplo #1a3a5c). No se guardó ningún cambio."

def _color_cat_valido(color, guardado=None):
    """#rrggbb. Un color ya guardado que no cambia se acepta aunque no cumpla (bases viejas)."""
    return (guardado is not None and color == guardado) or (isinstance(color, str) and bool(_RE_COLOR_CAT.fullmatch(color)))

@app.post("/api/productos/categorias")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def create_cat():
    d   = request.json or {}
    if "color" in d and not _color_cat_valido(d["color"]):
        return jsonify({"error": _MSG_COLOR_CAT}), 400
    uid = insert("INSERT INTO categorias (nombre,orden,color,sector) VALUES (?,?,?,?)",
                 (d["nombre"], d.get("orden",0), d.get("color","#1a3a5c"), d.get("sector","cocina")))
    return jsonify({"id":uid,"nombre":d["nombre"]})

@app.put("/api/productos/categorias/<int:cid>")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def update_cat(cid):
    d = request.json or {}
    if "color" in d:
        prev = qone("SELECT color FROM categorias WHERE id=?", (cid,))
        if not _color_cat_valido(d["color"], prev["color"] if prev else None):
            return jsonify({"error": _MSG_COLOR_CAT}), 400
    q("UPDATE categorias SET nombre=?,orden=?,color=?,activa=?,sector=? WHERE id=?",
      (d["nombre"],d.get("orden",0),d.get("color","#1a3a5c"),d.get("activa",1),d.get("sector","cocina"),cid))
    return jsonify({"ok":True})

@app.delete("/api/productos/categorias/<int:cid>")
@auth_required
@role(*_ROLES_ADMIN, msg=_MSG_ESTRUCTURA)
def delete_cat(cid):
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    count = qone("SELECT COUNT(*) FROM productos WHERE categoria_id=? AND activo=1", (cid,))[0]
    if count > 0:
        sin = qone("SELECT id FROM categorias WHERE nombre='Sin Categoría'")
        if not sin:
            sin_id = insert("INSERT INTO categorias (nombre,orden,color,activa) VALUES (?,?,?,1)",
                            ("Sin Categoría", 999, "#626567"))
        else:
            sin_id = sin["id"]
            q("UPDATE categorias SET activa=1 WHERE id=?", (sin_id,))
        movidos = [r[0] for r in q("SELECT id FROM productos WHERE categoria_id=?", (cid,))]
        q("UPDATE productos SET categoria_id=? WHERE categoria_id=?", (sin_id, cid))
        for pid in movidos:                     # pasan a "Sin Categoría": sin formatos de esta
            _descartar_formatos_ajenos(pid, motivo="se borró su categoría")
    q("UPDATE categorias SET activa=0,cajero_edita=0 WHERE id=?", (cid,))
    # Formatos de la categoria: se desactivan si alguna venta los usa (la foto los nombra);
    # sin uso se borran (con la configuracion de productos que quedara).
    for f in rows_to_list(q("SELECT id,nombre FROM formatos WHERE categoria_id=?", (cid,))):
        if _formato_usado_en_ventas(f["id"]):
            q("UPDATE formatos SET activo=0 WHERE id=?", (f["id"],))
        else:
            q("DELETE FROM producto_formatos WHERE formato_id=?", (f["id"],))
            q("DELETE FROM formatos WHERE id=?", (f["id"],))
    return jsonify({"ok":True})

# ─── Imágenes subidas (logos y productos) ─────────────────────────────────────
# Se sirven desde el mismo origen que la app: no se confía en el nombre del archivo ni
# en el content_type que manda el navegador. Pillow abre la imagen y la extensión sale
# del formato REAL (un «logo.html» que dice ser image/png no puede quedar como .html).
# Fotos de celular: se aceptan grandes y se reducen acá (lado mayor 1600 px, rotación
# EXIF aplicada, sin metadatos: el GPS del celular no queda en el servidor; PNG/GIF o con
# transparencia salen PNG, las fotos JPG/WEBP salen JPG calidad 85). Una imagen
# chica, derecha y sin EXIF se guarda tal cual (los logos PNG no pierden calidad).
# Pillow se importa recién al subir: si faltara, el resto del sistema anda igual y la
# subida explica qué pasa (503) sin guardar nada.
import io as _io
_IMG_FORMATOS     = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp", "GIF": ".gif"}
_IMG_MAX_BYTES    = 15 * 1024 * 1024        # lo que se acepta subir
_IMG_MAX_LADO     = 12000                   # píxeles por lado, lo que se acepta subir
_IMG_LADO_GUARDADO = 1600                   # lado mayor de lo que se guarda
_IMG_CALIDAD_JPG  = 85
app.config["MAX_CONTENT_LENGTH"] = _IMG_MAX_BYTES + 1024 * 1024   # 15 MB de imagen + el resto del formulario

class ImagenError(ValueError):
    """Imagen subida que no sirve: 400 (o 503 si falta Pillow) con este mensaje."""
    def __init__(self, msg, status=400):
        super().__init__(msg); self.status = status

_MSG_SIN_PILLOW = ("No se pueden procesar imágenes en esta PC: falta el componente Pillow. "
                   "Ejecutá INSTALAR.bat (o pedí soporte) y probá de nuevo. No se guardó nada.")

def _imagen_valida(file, que="La imagen"):
    """(bytes a guardar, extensión según el formato real) o ImagenError. Nunca escribe."""
    datos = file.read()
    if not datos:
        raise ImagenError(f"{que}: el archivo está vacío. No se guardó nada.")
    if len(datos) > _IMG_MAX_BYTES:
        raise ImagenError(f"{que}: hasta {_IMG_MAX_BYTES // (1024 * 1024)} MB (el archivo tiene {len(datos) / 1048576:.1f} MB). No se guardó nada.")
    try:
        from PIL import Image, ImageOps
    except Exception:
        raise ImagenError(_MSG_SIN_PILLOW, 503)
    no_sirve = f"{que} tiene que ser una imagen PNG, JPG, WEBP o GIF. No se guardó nada."
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")            # DecompressionBombWarning: el tope es el de acá
        viejo_tope, Image.MAX_IMAGE_PIXELS = Image.MAX_IMAGE_PIXELS, _IMG_MAX_LADO * _IMG_MAX_LADO
        try:
            try:
                with Image.open(_io.BytesIO(datos)) as im:
                    fmt, (w, h) = im.format, im.size
                    im.verify()
            except Exception as ex:
                if type(ex).__name__ == "DecompressionBombError":
                    raise ImagenError(f"{que}: hasta {_IMG_MAX_LADO}×{_IMG_MAX_LADO} píxeles. No se guardó nada.")
                raise ImagenError(no_sirve)
            if fmt not in _IMG_FORMATOS:
                raise ImagenError(no_sirve)
            if w > _IMG_MAX_LADO or h > _IMG_MAX_LADO:
                raise ImagenError(f"{que}: hasta {_IMG_MAX_LADO}×{_IMG_MAX_LADO} píxeles (tiene {w}×{h}). No se guardó nada.")
            try:
                with Image.open(_io.BytesIO(datos)) as im:
                    exif = im.getexif()
                    girada = exif.get(0x0112, 1) not in (1, None)
                    animada = getattr(im, "is_animated", False)
                    if max(w, h) <= _IMG_LADO_GUARDADO and not girada and (not exif or animada):
                        return datos, _IMG_FORMATOS[fmt]          # chica, derecha, sin metadatos: tal cual
                    if fmt == "JPEG":
                        im.draft("RGB", (_IMG_LADO_GUARDADO, _IMG_LADO_GUARDADO))   # decodifica ya reducida
                    im = ImageOps.exif_transpose(im)
                    im.thumbnail((_IMG_LADO_GUARDADO, _IMG_LADO_GUARDADO), Image.LANCZOS)
                    alfa = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
                    out = _io.BytesIO()
                    if alfa or fmt in ("PNG", "GIF"):        # logos y dibujos: sin pérdida
                        if im.mode not in ("RGB", "RGBA", "L", "LA", "P"): im = im.convert("RGBA" if alfa else "RGB")
                        im.save(out, "PNG", optimize=True); ext = ".png"
                    else:
                        if im.mode not in ("RGB", "L"): im = im.convert("RGB")
                        im.save(out, "JPEG", quality=_IMG_CALIDAD_JPG, optimize=True, progressive=True); ext = ".jpg"
                    return out.getvalue(), ext
            except ImagenError:
                raise
            except Exception:
                raise ImagenError(no_sirve)
        finally:
            Image.MAX_IMAGE_PIXELS = viejo_tope

@app.errorhandler(413)
def _demasiado_grande(_e):
    return jsonify({"error": f"El archivo es demasiado grande (hasta {_IMG_MAX_BYTES // (1024 * 1024)} MB). No se guardó nada."}), 413

# ─── PRODUCTOS ────────────────────────────────────────────────────────────────
def save_upload(file, folder):
    """Imagen de producto: None si no vino archivo; ImagenError si no es una imagen válida
    (antes se miraba solo el content_type del navegador y la extensión del nombre)."""
    if not file or not file.filename:
        return None
    datos, ext = _imagen_valida(file, "La imagen del producto")
    fname = f"prod_{int(time.time()*1000)}{ext}"
    (folder / fname).write_bytes(datos)
    return fname

@app.get("/api/productos")
@auth_required
def get_productos():
    cat = request.args.get("cat")
    if cat:
        rows = q("""SELECT p.*, c.nombre AS categoria_nombre, c.color AS categoria_color
                    FROM productos p JOIN categorias c ON c.id=p.categoria_id
                    WHERE p.activo=1 AND p.categoria_id=? ORDER BY c.orden,""" + _SQL_ORDEN_PRODUCTOS, (cat,))
    else:
        rows = q("""SELECT p.*, c.nombre AS categoria_nombre, c.color AS categoria_color
                    FROM productos p JOIN categorias c ON c.id=p.categoria_id
                    WHERE p.activo=1 ORDER BY c.orden,""" + _SQL_ORDEN_PRODUCTOS)
    return jsonify(_productos_para(rows_to_list(rows)))

def _productos_para(prods):
    """Productos tal como los ve el usuario actual:
    - todos: precio = precio FINAL de venta (con formatos, el del formato por defecto) y
      formatos = [{id, nombre, precio, defecto}] (vacia si no tiene).
    - admin/owner ademas: precio_base y, por formato, valor, recargo_pct, precio_fijo y
      origen. Mozo y caja no reciben precio base ni recargos."""
    admin = g.user.get("rol") in _ROLES_ADMIN
    redondeo = _redondeo_actual()
    por = _formatos_activos_por_producto()
    out = []
    for p in prods:
        fmts = _formatos_venta(p, redondeo, ver_detalle=admin, fmts=por.get(p["id"], []))
        p = dict(p)
        if admin:
            p["precio_base"] = p["precio"]
        if fmts:
            p["precio"] = next(x for x in fmts if x["defecto"])["precio"]
        p["formatos"] = fmts
        out.append(p)
    return out

@app.post("/api/productos")
@auth_required
def create_producto():
    if g.user["rol"] == "caja": return _cajero_crear_producto()
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    d   = request.form
    precio = d.get("precio_base", d.get("precio"))     # precio = precio_base (factor 1)
    if not d.get("nombre") or not precio:
        return jsonify({"error":"Nombre y precio requeridos"}), 400
    try:
        precio = _precio_base_valido(precio)
        orden  = _orden_valido(d.get("orden"))
    except (PrecioError, OrdenError) as ex:
        return jsonify({"error": str(ex)}), 400
    f     = request.files.get("imagen")
    try:
        fname = save_upload(f, IMG_PROD)
    except ImagenError as ex:
        return jsonify({"error": str(ex)}), ex.status
    imagen = f"/img/productos/{fname}" if fname else ""
    uid = insert("INSERT INTO productos (nombre,categoria_id,precio,descripcion,imagen,orden) VALUES (?,?,?,?,?,?)",
                 (d["nombre"], int(d["categoria_id"]), precio, d.get("descripcion",""), imagen, orden))
    log_action("Creó producto", f"{d['nombre']} — precio base {_fmt_plata(precio)}"
               + (f" — orden {orden}" if orden is not None else ""))
    return jsonify({"id":uid,"imagen":imagen})

def _precio_base_valido(v):
    try:
        x = float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        raise PrecioError("Precio inválido")
    if x != x or x in (float("inf"), float("-inf")) or x < 0:
        raise PrecioError("El precio no puede ser negativo")
    return x

@app.put("/api/productos/<int:pid>")
@auth_required
def update_producto(pid):
    if g.user["rol"] == "caja": return _cajero_editar_producto(pid)
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    old = row_to_dict(qone("SELECT * FROM productos WHERE id=?", (pid,)))
    if not old: return jsonify({"error":"No encontrado"}), 404
    d = request.form
    try:                                   # se valida antes de tocar nada (imagen incluida)
        precio = _precio_base_valido(d.get("precio_base", d.get("precio", old["precio"])))
        orden  = _orden_valido(d.get("orden")) if "orden" in d else old.get("orden")
    except (PrecioError, OrdenError) as ex:
        return jsonify({"error": str(ex)}), 400
    f     = request.files.get("imagen")
    try:
        fname = save_upload(f, IMG_PROD)
    except ImagenError as ex:
        return jsonify({"error": str(ex)}), ex.status
    if fname:
        imagen = f"/img/productos/{fname}"
        if old.get("imagen"):
            try: (BASE_DIR / "public" / old["imagen"].lstrip("/")).unlink(missing_ok=True)
            except: pass
    else:
        imagen = old.get("imagen","")
    q("UPDATE productos SET nombre=?,categoria_id=?,precio=?,descripcion=?,imagen=?,activo=?,orden=? WHERE id=?",
      (d.get("nombre",old["nombre"]), int(d.get("categoria_id",old["categoria_id"])),
       precio, d.get("descripcion",old.get("descripcion","")),
       imagen, int(d.get("activo",1)), orden, pid))
    if float(old["precio"] or 0) != precio:
        log_action("Cambió precio base", f"{old['nombre']}: {_fmt_plata(old['precio'] or 0)} → {_fmt_plata(precio)}")
    if old.get("orden") != orden:
        log_action("Cambió orden de producto", f"{old['nombre']}: {_orden_txt(old.get('orden'))} → {_orden_txt(orden)}")
    descartados = _descartar_formatos_ajenos(pid, motivo="cambió de categoría")
    return jsonify({"ok":True,"imagen":imagen, "formatos_descartados": descartados})

def _descartar_formatos_ajenos(pid, motivo):
    """Borra la configuracion de formatos del producto que no son de su categoria actual
    (solo configuracion: las ventas ya hechas guardan su foto). Devuelve los nombres."""
    filas = rows_to_list(q("""SELECT pf.formato_id, f.nombre FROM producto_formatos pf
                              JOIN formatos f ON f.id=pf.formato_id JOIN productos p ON p.id=pf.producto_id
                              WHERE pf.producto_id=? AND f.categoria_id<>p.categoria_id""", (pid,)))
    if filas:
        q("DELETE FROM producto_formatos WHERE producto_id=? AND formato_id IN (%s)" % ",".join("?" * len(filas)),
          (pid, *[f["formato_id"] for f in filas]))
        nombre = (qone("SELECT nombre FROM productos WHERE id=?", (pid,)) or [""])[0]
        log_action("Descartó formatos de producto", f"{nombre} ({motivo}): " + ", ".join(f["nombre"] for f in filas))
    return [f["nombre"] for f in filas]

@app.delete("/api/productos/<int:pid>")
@auth_required
def delete_producto(pid):
    if g.user["rol"] == "caja": return _cajero_quitar_producto(pid)
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    q("UPDATE productos SET activo=0 WHERE id=?", (pid,))
    return jsonify({"ok":True})

# ─── PRODUCTOS DEL CAJERO (1.0.21) ────────────────────────────────────────────
# categorias.cajero_edita («Permitir modificar por cajero», 0 por defecto; lo cambian solo admin y
# owner, nunca en una categoría con formatos). En esas categorías el cajero puede crear productos,
# cambiarles nombre y precio, y quitarlos. Nada más: ni imagen, ni orden, ni descripción, ni moverlos.
# Sin ninguna categoría permitida, el cajero recibe el mismo 403 de siempre.
_MSG_CAJERO_FORMATOS = "«{}» vende en formatos: ahí los precios los maneja administración y no se puede permitir que los modifique el cajero"

@app.put("/api/productos/categorias/<int:cid>/cajero")
@auth_required
@role(*_ROLES_ADMIN, msg="Solo administración y owner pueden permitir que el cajero modifique una categoría")
def set_categoria_cajero(cid):
    """{cajero_edita: true|false}"""
    v = _json_obj().get("cajero_edita")
    if not isinstance(v, bool):
        return jsonify({"error": "Falta cajero_edita (true o false)"}), 400
    def hacer(db):
        cat = db.execute("SELECT * FROM categorias WHERE id=? AND activa=1", (cid,)).fetchone()
        if not cat:
            raise _Rechazo("Categoría no encontrada", 404)
        if v and cat["usa_formatos"]:
            raise _Rechazo(_MSG_CAJERO_FORMATOS.format(cat["nombre"]), 400)
        db.execute("UPDATE categorias SET cajero_edita=? WHERE id=?", (int(v), cid))
        return cat["nombre"], bool(cat["cajero_edita"]) != v
    r = _en_tx(hacer, ocupada=_MSG_PROD_OCUPADO)
    if not isinstance(r[0], str): return r
    if r[1]:
        log_action("Permiso del cajero en categoría", f"{r[0]}: «Permitir modificar por cajero» {'activado' if v else 'desactivado'}{_rol_log()}")
    return jsonify({"ok": True, "cajero_edita": v})

_MSG_PROD_OCUPADO = "El sistema está ocupado con otra operación: probá de nuevo. No se guardó ningún cambio."
_ROL_NOMBRE = {"caja": "Cajero", "admin": "Administrador", "owner": "Owner"}

def _rol_log():
    return f" — rol: {_ROL_NOMBRE.get(g.user['rol'], g.user['rol'])}"

def _cats_cajero(db=None):
    """{id: nombre} de las categorías que el cajero puede modificar."""
    sql = "SELECT id,nombre FROM categorias WHERE activa=1 AND cajero_edita=1 AND usa_formatos=0"
    return {r["id"]: r["nombre"] for r in (db.execute(sql).fetchall() if db else q(sql))}

def _cajero_datos(permitidos):
    """El formulario del cajero, ya validado: {nombre?, precio?, categoria_id?}. Un campo de más se
    rechaza (no se ignora): el cajero no puede creer que guardó algo que no se guardó."""
    d = request.form
    if (set(d) | set(request.files)) - set(permitidos) - {"precio_base"}:
        raise _Rechazo("El cajero solo puede cambiar el nombre y el precio", 403)
    out = {}
    if "nombre" in d:
        out["nombre"] = " ".join(_nfc(_sin_control(d["nombre"])).split())
        if not out["nombre"]: raise _Rechazo("El producto necesita un nombre", 400)
        if len(out["nombre"]) > 80: raise _Rechazo("El nombre puede tener hasta 80 caracteres", 400)
    if "precio" in d or "precio_base" in d:
        try: out["precio"] = _precio_base_valido(d.get("precio_base", d.get("precio")))
        except PrecioError as ex: raise _Rechazo(str(ex), 400)
    if "categoria_id" in d:
        try: out["categoria_id"] = int(d["categoria_id"])
        except ValueError: raise _Rechazo("Categoría inválida", 400)
    return out

def _cajero_en_tx(fn):
    """fn(db, cats) en una transacción. 403 si no hay ninguna categoría permitida."""
    def hacer(db):
        cats = _cats_cajero(db)
        if not cats: raise _Rechazo("Sin permiso", 403)
        return fn(db, cats)
    return _en_tx(hacer, ocupada=_MSG_PROD_OCUPADO)

def _cajero_producto_en(db, cats, pid):
    p = db.execute("SELECT * FROM productos WHERE id=? AND activo=1", (pid,)).fetchone()
    if not p: raise _Rechazo("El producto ya no está: actualizá la pantalla", 404)
    if p["categoria_id"] not in cats: raise _Rechazo("El cajero no puede modificar los productos de esta categoría", 403)
    return p

def _cajero_nombre_libre(db, nombre, cat_id, cat, salvo=None):
    """Dos productos activos iguales en la categoría no; el de uno desactivado o borrado se reusa."""
    for r in db.execute("SELECT id,nombre FROM productos WHERE categoria_id=? AND activo=1", (cat_id,)).fetchall():
        if r["id"] != salvo and _nfc(r["nombre"]).strip().casefold() == nombre.casefold():
            raise _Rechazo(f"Ya hay un producto «{r['nombre']}» en {cat}", 409)

def _cajero_crear_producto():
    def hacer(db, cats):
        d = _cajero_datos(("nombre", "precio", "categoria_id"))
        if len(d) < 3: raise _Rechazo("Nombre, precio y categoría requeridos", 400)
        cat = cats.get(d["categoria_id"])
        if not cat: raise _Rechazo("El cajero no puede agregar productos en esta categoría", 403)
        _cajero_nombre_libre(db, d["nombre"], d["categoria_id"], cat)
        pid = db.execute("INSERT INTO productos (nombre,categoria_id,precio,descripcion,imagen) VALUES (?,?,?,'','')",
                         (d["nombre"], d["categoria_id"], d["precio"])).lastrowid
        return {"id": pid, "nombre": d["nombre"], "precio": d["precio"], "cat": cat}
    r = _cajero_en_tx(hacer)
    if not isinstance(r, dict): return r
    log_action("Creó producto", f"{r['nombre']} ({r['cat']}) — precio base {_fmt_plata(r['precio'])}{_rol_log()}")
    return jsonify({"id": r["id"], "imagen": ""})

def _cajero_editar_producto(pid):
    def hacer(db, cats):
        p = _cajero_producto_en(db, cats, pid)
        d = _cajero_datos(("nombre", "precio", "categoria_id"))
        if d.get("categoria_id", p["categoria_id"]) != p["categoria_id"]:
            raise _Rechazo("El cajero no puede mover productos de categoría", 403)
        nombre, precio = d.get("nombre", p["nombre"]), d.get("precio", float(p["precio"] or 0))
        cat = cats[p["categoria_id"]]
        if nombre != p["nombre"]:
            _cajero_nombre_libre(db, nombre, p["categoria_id"], cat, salvo=pid)
        db.execute("UPDATE productos SET nombre=?,precio=? WHERE id=?", (nombre, precio, pid))
        return {"antes": dict(p), "nombre": nombre, "precio": precio, "cat": cat}
    r = _cajero_en_tx(hacer)
    if not isinstance(r, dict): return r
    a, det = r["antes"], []
    if a["nombre"] != r["nombre"]: det.append(f"nombre → {r['nombre']}")
    if float(a["precio"] or 0) != r["precio"]: det.append(f"precio base {_fmt_plata(a['precio'] or 0)} → {_fmt_plata(r['precio'])}")
    if det:
        log_action("Cambió producto", f"{a['nombre']} ({r['cat']}): {', '.join(det)}{_rol_log()}")
    return jsonify({"ok": True, "imagen": a.get("imagen") or "", "formatos_descartados": []})

def _cajero_caso_quitar(db, pid):
    """(borrado|en_uso|con_ventas, dónde está en uso): qué pasa si el cajero quita el producto."""
    hay = lambda sql: db.execute(sql + " LIMIT 1", (pid,)).fetchone() is not None
    mesa  = hay("SELECT 1 FROM orden_items i JOIN ordenes o ON o.id=i.orden_id WHERE i.producto_id=? AND i.cantidad>0 AND o.estado='abierta'")
    deliv = hay("SELECT 1 FROM pedido_delivery_items i JOIN pedidos_delivery o ON o.id=i.pedido_id WHERE i.producto_id=? AND o.estado='pendiente'")
    usado = any(hay(f"SELECT 1 FROM {t} WHERE producto_id=?") for t in ("orden_items", "pedido_delivery_items", "bar_ventas"))
    donde = " y en ".join(x for x, si in (("una mesa abierta", mesa), ("un delivery pendiente", deliv)) if si)
    return ("en_uso" if donde else "con_ventas" if usado else "borrado"), donde

@app.get("/api/productos/<int:pid>/quitar")
@auth_required
def aviso_quitar_producto(pid):
    """Qué va a pasar si el cajero lo quita, para la confirmación. No cambia nada."""
    if g.user["rol"] != "caja": return jsonify({"error":"Sin permiso"}), 403
    def hacer(db, cats):
        p = _cajero_producto_en(db, cats, pid)
        return p["nombre"], *_cajero_caso_quitar(db, pid)
    r = _cajero_en_tx(hacer)
    if len(r) != 3: return r
    nombre, res, donde = r
    return jsonify({"nombre": nombre, "resultado": res, "aviso": {
        "en_uso":     f"Está en {donde}: se va a desactivar. Lo ya cargado se cobra igual; no se puede volver a vender.",
        "con_ventas": "Figura en ventas o pedidos anteriores: se va a desactivar. Las ventas y los reportes no cambian.",
        "borrado":    "Nunca se vendió: se va a borrar. No se puede deshacer."}[res]})

def _cajero_quitar_producto(pid):
    """Nunca se usó en una venta: se borra. Si no, se desactiva: las ventas lo referencian y conservan
    el nombre y el precio con que se vendió. {resultado: borrado|en_uso|con_ventas, mensaje}"""
    def hacer(db, cats):
        p = _cajero_producto_en(db, cats, pid)
        res, donde = _cajero_caso_quitar(db, pid)
        if res == "borrado":
            db.execute("DELETE FROM producto_formatos WHERE producto_id=?", (pid,))
            try: db.execute("DELETE FROM productos WHERE id=?", (pid,))
            except sqlite3.IntegrityError: res = "con_ventas"      # otra tabla lo referencia
        if res != "borrado":
            db.execute("UPDATE productos SET activo=0 WHERE id=?", (pid,))
        return {"nombre": p["nombre"], "precio": p["precio"], "cat": cats[p["categoria_id"]], "res": res, "donde": donde}
    r = _cajero_en_tx(hacer)
    if not isinstance(r, dict): return r
    n = r["nombre"]
    msg, log = {
        "en_uso":     (f"«{n}» está en {r['donde']}: se desactivó. Lo ya cargado se cobra igual; no se puede volver a vender.", f"desactivado (está en {r['donde']})"),
        "con_ventas": (f"«{n}» figura en ventas o pedidos anteriores: se desactivó. Las ventas y los reportes no cambian.", "desactivado (figura en ventas o pedidos anteriores)"),
        "borrado":    (f"«{n}» nunca se vendió: se borró.", "borrado (nunca se vendió)")}[r["res"]]
    log_action("Quitó producto", f"{n} ({r['cat']}), precio base {_fmt_plata(r['precio'] or 0)}: {log}{_rol_log()}")
    return jsonify({"ok": True, "resultado": r["res"], "mensaje": msg})

# ─── Formatos: de categoria y de producto (solo admin/owner) ──────────────────
# Todo cambio queda en el log con valor anterior y nuevo (el usuario lo pone log_action).
def _pct_txt(v):
    return "sin recargo" if v is None else f"{'+' if float(v) > 0 else ''}{_num(v)}%"

def _fijo_txt(v):
    return "sin fijo" if v is None else _fmt_plata(v)

def _formato_usado_en_ventas(fid):
    return bool(qone("SELECT 1 FROM orden_items WHERE presentacion_id=? "
                     "UNION ALL SELECT 1 FROM pedido_delivery_items WHERE presentacion_id=? "
                     "UNION ALL SELECT 1 FROM bar_ventas WHERE presentacion_id=? LIMIT 1", (fid,) * 3))

def _n_productos_formato(fid):
    """Productos activos de la categoria del formato que lo venden."""
    return int(qone("""SELECT COUNT(*) FROM producto_formatos pf JOIN productos p ON p.id=pf.producto_id
                       JOIN formatos f ON f.id=pf.formato_id
                       WHERE pf.formato_id=? AND pf.activo=1 AND p.activo=1 AND p.categoria_id=f.categoria_id""", (fid,))[0])

def _n_productos_con_formatos(cid):
    return int(qone("""SELECT COUNT(DISTINCT pf.producto_id) FROM producto_formatos pf
                       JOIN productos p ON p.id=pf.producto_id JOIN formatos f ON f.id=pf.formato_id
                       WHERE p.categoria_id=? AND f.categoria_id=? AND pf.activo=1 AND p.activo=1""", (cid, cid))[0])

def _formatos_categoria(cid):
    rows = rows_to_list(q("SELECT * FROM formatos WHERE categoria_id=? ORDER BY orden,id", (cid,)))
    for r in rows:
        r.update(valor=_valor_txt(r["num"], r["den"]), valor_decimal=_valor_dec(r["num"], r["den"]),
                 n_productos=_n_productos_formato(r["id"]), usado_en_ventas=_formato_usado_en_ventas(r["id"]),
                 activo=bool(r["activo"]), es_referencia=bool(r["es_referencia"]))
    return rows

def _formatos_categoria_resp(cat):
    fmts = _formatos_categoria(cat["id"])
    ref = next((f["nombre"] for f in fmts if f["es_referencia"]), None)
    return {"categoria_id": cat["id"], "categoria": cat["nombre"], "usa_formatos": bool(cat.get("usa_formatos")),
            "referencia": ref, "formatos": fmts}

@app.get("/api/productos/categorias/<int:cid>/formatos")
@auth_required
@role(*_ROLES_ADMIN)
def get_formatos_categoria(cid):
    cat = row_to_dict(qone("SELECT * FROM categorias WHERE id=?", (cid,)))
    if not cat: return jsonify({"error": "Categoría no encontrada"}), 404
    return jsonify(_formatos_categoria_resp(cat))

@app.put("/api/productos/categorias/<int:cid>/formatos")
@auth_required
@role(*_ROLES_ADMIN)
def set_formatos_categoria(cid):
    """{usa_formatos, formatos: [{id?, nombre, valor, orden, activo, es_referencia}], confirmar}
    La lista es COMPLETA: un formato que no viene se borra, salvo que ya se haya usado en
    productos o ventas (409: hay que desactivarlo). Se valida todo antes de grabar nada.
    Cambiar el valor de un formato que venden productos, o apagar "Vender en formatos"
    con productos configurados, pide confirmar (409 con requiere=confirmar y avisos)."""
    cat = row_to_dict(qone("SELECT * FROM categorias WHERE id=?", (cid,)))
    if not cat: return jsonify({"error": "Categoría no encontrada"}), 404
    d = request.get_json(silent=True)
    if not isinstance(d, dict) or not isinstance(d.get("formatos"), list):
        return jsonify({"error": "Falta la lista de formatos"}), 400
    si = lambda v: v in (True, 1, "1", "true")
    usa = 1 if si(d.get("usa_formatos", cat.get("usa_formatos"))) else 0
    if usa and cat.get("cajero_edita"):
        return jsonify({"error": f"El cajero puede modificar «{cat['nombre']}»: para vender en formatos, primero desactivá «Permitir modificar por cajero»"}), 400
    actuales = {f["id"]: f for f in rows_to_list(q("SELECT * FROM formatos WHERE categoria_id=?", (cid,)))}
    nuevos, nombres = [], set()
    try:
        for it in d["formatos"]:
            if not isinstance(it, dict):
                raise PrecioError("Formato inválido")
            fid = it.get("id")
            if fid in (None, ""):
                fid = None
            else:
                try: fid = int(fid)
                except (TypeError, ValueError): raise PrecioError("Formato inválido")
                if fid not in actuales:
                    raise PrecioError("El formato no es de esta categoría")
            nombre = str(it.get("nombre") or "").strip()[:40]
            if not nombre:
                raise PrecioError("Cada formato necesita un nombre")
            if nombre.lower() in nombres:
                raise PrecioError(f"El formato {nombre} está repetido")
            nombres.add(nombre.lower())
            num, den = _parse_valor(it["valor"] if "valor" in it else f"{it.get('num')}/{it.get('den')}")
            try:
                orden = int(it.get("orden") or 0)
            except (TypeError, ValueError):
                raise PrecioError(f"{nombre}: orden inválido")
            nuevos.append({"id": fid, "nombre": nombre, "num": num, "den": den, "orden": orden,
                           "activo": 1 if si(it.get("activo", 1)) else 0, "es_referencia": 1 if si(it.get("es_referencia")) else 0})
        refs = [n for n in nuevos if n["es_referencia"]]
        if usa and not nuevos:
            raise PrecioError("Para vender en formatos cargá al menos el formato de referencia")
        if nuevos:
            if len(refs) != 1:
                raise PrecioError("Tiene que haber exactamente un formato de referencia" if refs else
                                  "Marcá cuál es el formato de referencia (el que vale 1)")
            r = refs[0]
            if _Fr(r["num"], r["den"]) != 1:
                raise PrecioError(f"El formato de referencia ({r['nombre']}) tiene que valer 1 (1/1)")
            if not r["activo"]:
                raise PrecioError(f"El formato de referencia ({r['nombre']}) tiene que estar activo")
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400
    ids = {n["id"] for n in nuevos if n["id"]}
    borrar = [f for fid, f in actuales.items() if fid not in ids]
    for f in borrar:
        if _formato_usado_en_ventas(f["id"]) or qone("SELECT 1 FROM producto_formatos WHERE formato_id=?", (f["id"],)):
            return jsonify({"error": f"{f['nombre']} ya se usó en productos o ventas: desactivalo en lugar de borrarlo"}), 409
    if not si(d.get("confirmar")):
        avisos = []
        for n in nuevos:
            a = actuales.get(n["id"]) if n["id"] else None
            if a and _Fr(a["num"], a["den"]) != _Fr(n["num"], n["den"]):
                k = _n_productos_formato(a["id"])
                if k:
                    avisos.append(f"Cambiar {a['nombre']} de {_valor_txt(a['num'], a['den'])} a {_valor_txt(n['num'], n['den'])} "
                                  f"cambia el precio automático de {k} producto{'s' if k != 1 else ''} de {cat['nombre']} "
                                  f"(los precios fijos no cambian).")
        if cat.get("usa_formatos") and not usa:
            k = _n_productos_con_formatos(cid)
            if k:
                avisos.append(f"{k} producto{'s' if k != 1 else ''} de {cat['nombre']} tiene{'n' if k != 1 else ''} formatos: "
                              f"se van a vender a su precio base, como antes (su configuración se guarda). "
                              f"Las ventas pasadas no cambian.")
        if avisos:
            return jsonify({"requiere": "confirmar", "avisos": avisos, "error": " ".join(avisos)}), 409
    db, log = get_db(), []
    for f in borrar:
        db.execute("DELETE FROM formatos WHERE id=?", (f["id"],))
        log.append(f"borró {f['nombre']}")
    for n in nuevos:
        if n["id"]:
            a = actuales[n["id"]]
            db.execute("UPDATE formatos SET nombre=?,num=?,den=?,orden=?,activo=?,es_referencia=? WHERE id=?",
                       (n["nombre"], n["num"], n["den"], n["orden"], n["activo"], n["es_referencia"], n["id"]))
            det = []
            if a["nombre"] != n["nombre"]:               det.append(f"nombre → {n['nombre']}")
            if (a["num"], a["den"]) != (n["num"], n["den"]): det.append(f"valor {_valor_txt(a['num'], a['den'])} → {_valor_txt(n['num'], n['den'])}")
            if int(a["orden"]) != n["orden"]:            det.append(f"orden {a['orden']} → {n['orden']}")
            if int(a["activo"]) != n["activo"]:          det.append("activo → inactivo" if not n["activo"] else "inactivo → activo")
            if int(a["es_referencia"]) != n["es_referencia"]: det.append("pasa a ser la referencia" if n["es_referencia"] else "deja de ser la referencia")
            if det:
                log.append(f"{a['nombre']}: " + ", ".join(det))
        else:
            db.execute("INSERT INTO formatos (categoria_id,nombre,num,den,orden,activo,es_referencia) VALUES (?,?,?,?,?,?,?)",
                       (cid, n["nombre"], n["num"], n["den"], n["orden"], n["activo"], n["es_referencia"]))
            log.append(f"agregó {n['nombre']} ({_valor_txt(n['num'], n['den'])}{', referencia' if n['es_referencia'] else ''}"
                       f"{'' if n['activo'] else ', inactivo'})")
    if usa != int(cat.get("usa_formatos") or 0):
        db.execute("UPDATE categorias SET usa_formatos=? WHERE id=?", (usa, cid))
        log.append("Vender en formatos: " + ("activado" if usa else "desactivado"))
    db.commit()
    if log:
        log_action("Cambió formatos de categoría", f"{cat['nombre']} — " + "; ".join(log))
    cat["usa_formatos"] = usa
    return jsonify({"ok": True, **_formatos_categoria_resp(cat)})

def _config_formatos(prod, redondeo):
    """Para la ficha del producto: los formatos activos de SU categoria (y los inactivos
    que el producto tenga configurados) con su configuracion y precio resultante. Vacia si
    la categoria no vende en formatos."""
    cat = row_to_dict(qone("SELECT * FROM categorias WHERE id=?", (prod["categoria_id"],)))
    if not cat or not cat.get("usa_formatos"):
        return []
    conf = {r["id"]: r for r in _formatos_de(prod["id"], solo_activos=False)}
    out = []
    for f in rows_to_list(q("SELECT * FROM formatos WHERE categoria_id=? ORDER BY orden,id", (cat["id"],))):
        c = conf.get(f["id"])
        if not f["activo"] and not c:
            continue
        rec, fijo = (c["recargo_pct"], c["precio_fijo"]) if c else (None, None)
        calc = _calc_precio(prod["precio"], _Fr(f["num"], f["den"]), rec, fijo, redondeo)
        out.append({"formato_id": f["id"], "nombre": f["nombre"], "valor": _valor_txt(f["num"], f["den"]),
                    "valor_decimal": _valor_dec(f["num"], f["den"]), "es_referencia": bool(f["es_referencia"]),
                    "activo_formato": bool(f["activo"]), "activo": bool(c and c["activo"]),
                    "recargo_pct": rec, "precio_fijo": fijo, **calc})
    return out

def _formatos_producto_resp(prod):
    cat = row_to_dict(qone("SELECT * FROM categorias WHERE id=?", (prod["categoria_id"],))) or {}
    red = _redondeo_actual()
    fmts = _config_formatos(prod, red)
    return {"producto_id": prod["id"], "categoria_id": prod["categoria_id"], "usa_formatos": bool(cat.get("usa_formatos")),
            "referencia": next((f["nombre"] for f in fmts if f["es_referencia"]), None),
            "precio_base": prod["precio"], "redondeo": red, "formatos": fmts}

@app.get("/api/productos/<int:pid>/formatos")
@auth_required
@role(*_ROLES_ADMIN)
def get_producto_formatos(pid):
    prod = row_to_dict(qone("SELECT * FROM productos WHERE id=?", (pid,)))
    if not prod: return jsonify({"error": "Producto no encontrado"}), 404
    return jsonify(_formatos_producto_resp(prod))

@app.put("/api/productos/<int:pid>/formatos")
@auth_required
@role(*_ROLES_ADMIN)
def set_producto_formatos(pid):
    """{formatos: [{formato_id, activo, recargo_pct, precio_fijo}]}. Solo formatos de la
    categoria del producto. Se valida todo antes de guardar. Solo cambian los que vienen."""
    prod = row_to_dict(qone("SELECT * FROM productos WHERE id=?", (pid,)))
    if not prod: return jsonify({"error": "Producto no encontrado"}), 404
    d = request.get_json(silent=True)
    lista = d.get("formatos") if isinstance(d, dict) else None
    if not isinstance(lista, list):
        return jsonify({"error": "Falta la lista de formatos"}), 400
    cat = row_to_dict(qone("SELECT * FROM categorias WHERE id=?", (prod["categoria_id"],))) or {}
    de_cat = {r["id"]: dict(r) for r in q("SELECT * FROM formatos WHERE categoria_id=?", (prod["categoria_id"],))}
    nuevos = {}
    try:
        if lista and not cat.get("usa_formatos"):
            raise PrecioError(f"La categoría {cat.get('nombre', '')} no vende en formatos")
        for it in lista:
            if not isinstance(it, dict):
                raise PrecioError("Formato inválido")
            try:
                fid = int(it.get("formato_id"))
            except (TypeError, ValueError):
                raise PrecioError("Formato inválido")
            if fid not in de_cat:
                raise PrecioError("El formato no es de la categoría del producto")
            activo = 1 if it.get("activo") in (True, 1, "1", "true") else 0
            if activo and not de_cat[fid]["activo"]:
                raise PrecioError(f"El formato {de_cat[fid]['nombre']} está inactivo en la categoría")
            rec, fijo = _valida_formato_cfg(it)
            nuevos[fid] = (activo, rec, fijo)
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400
    antes = {r["id"]: r for r in _formatos_de(pid, solo_activos=False)}
    cambios, db = [], get_db()
    igual = lambda a, b: (a is None and b is None) or (a is not None and b is not None and float(a) == float(b))
    for fid, (activo, rec, fijo) in nuevos.items():
        a = antes.get(fid) or {"activo": 0, "recargo_pct": None, "precio_fijo": None}
        db.execute("""INSERT INTO producto_formatos (producto_id,formato_id,activo,recargo_pct,precio_fijo)
                      VALUES (?,?,?,?,?) ON CONFLICT(producto_id,formato_id)
                      DO UPDATE SET activo=excluded.activo, recargo_pct=excluded.recargo_pct, precio_fijo=excluded.precio_fijo""",
                   (pid, fid, activo, rec, fijo))
        det = []
        if int(a["activo"] or 0) != activo:  det.append("se vende" if activo else "no se vende")
        if not igual(a["recargo_pct"], rec): det.append(f"recargo {_pct_txt(a['recargo_pct'])} → {_pct_txt(rec)}")
        if not igual(a["precio_fijo"], fijo): det.append(f"precio fijo {_fijo_txt(a['precio_fijo'])} → {_fijo_txt(fijo)}")
        if det:
            cambios.append(f"{de_cat[fid]['nombre']}: " + ", ".join(det))
    db.commit()
    if cambios:
        log_action("Cambió formatos de producto", f"{prod['nombre']} — " + "; ".join(cambios))
    return jsonify({"ok": True, **_formatos_producto_resp(prod)})

@app.post("/api/productos/categorias/<int:cid>/subir-precio")
@auth_required
@role(*_ROLES_ADMIN)
def subir_precio_categoria(cid):
    """PRECIOS MASIVOS por categoria (ventana «Editar precios»). Cambia SOLO productos.precio
    (precio_base); nunca precios fijos ni recargos (los automaticos de los formatos salen
    del precio base al vender, asi que se recalculan solos).
    Cuerpo: {pct, sentido: 'subir'|'bajar', redondeo: 10|20|50|100|500|0, ids, esperados,
    confirmar}. pct positivo; sin 'sentido' se acepta el pct con signo (contrato viejo).
    redondeo 0 = sin redondeo (peso entero); omitido = el de Configuracion.
    - Sin confirmar: vista previa de TODOS los productos activos de la categoria.
    - Con confirmar: ids (de esa categoria y activos) y esperados {id: precio visto}. El
      servidor recalcula con los precios ACTUALES dentro de BEGIN IMMEDIATE; si alguno
      cambio desde la vista previa -> 409 sin aplicar. Todo o nada, con el log adentro."""
    cat = row_to_dict(qone("SELECT * FROM categorias WHERE id=?", (cid,)))
    if not cat: return jsonify({"error": "Categoría no encontrada"}), 404
    d = request.get_json(silent=True)
    if not isinstance(d, dict): d = {}
    try:
        pct, sentido = _pm_porcentaje(d)
        red = _pm_redondeo(d)
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400
    red_txt = f"redondeo ${red}" if red else "sin redondeo"
    pct_txt = f"{'+' if pct > 0 else '-'}{_num(abs(pct))}%"
    if not d.get("confirmar"):
        filas = _pm_filas(get_db(), cid, pct, red)
        get_db().commit()
        return jsonify({"categoria": cat["nombre"], "pct": _num(pct), "sentido": sentido, "redondeo": red,
                        "redondeo_config": _redondeo_actual(), "productos": filas})
    # ── Aplicar ──────────────────────────────────────────────────────────────────
    ids, esperados = d.get("ids"), d.get("esperados")
    try:
        assert isinstance(ids, list) and ids and all(isinstance(x, int) and not isinstance(x, bool) for x in ids)
        assert len(set(ids)) == len(ids)
    except AssertionError:
        return jsonify({"error": "Elegí al menos un producto (ids: lista de números sin repetir)"}), 400
    if not isinstance(esperados, dict) or any(str(i) not in esperados for i in ids):
        return jsonify({"error": "Faltan los precios de la vista previa: volvé a abrir la ventana"}), 400
    sym = get_config_dict().get("moneda", "$")       # antes de la transacción (q() hace commit)
    usuario = g.user.get("nombre", "") if hasattr(g, "user") else ""
    color = g.user.get("color", "") if hasattr(g, "user") else ""
    def plata(x):
        s = f"{abs(float(x)):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
        return f"{'-' if float(x) < 0 else ''}{sym}{s}"
    db = get_db()
    db.commit()                                       # nada pendiente antes de BEGIN
    try:
        db.execute("BEGIN IMMEDIATE")
        filas = {f["id"]: f for f in _pm_filas(db, cid, pct, red)}
        malos = [i for i in ids if i not in filas]
        if malos:
            db.rollback()
            nom = {r["id"]: r["nombre"] for r in db.execute(
                f"SELECT id,nombre FROM productos WHERE id IN ({','.join('?' * len(malos))})", malos)}
            return jsonify({"error": "Hay productos que no son de " + cat["nombre"] + " o están inactivos: "
                                     + ", ".join(nom.get(i, f"#{i}") for i in malos) + ". No se aplicó nada.",
                            "ids_rechazados": malos}), 400
        cambiaron = []
        for i in ids:
            try: visto = float(esperados[str(i)])
            except (TypeError, ValueError): visto = None
            if visto is None or visto != float(filas[i]["antes"]):
                cambiaron.append({"id": i, "nombre": filas[i]["nombre"], "visto": esperados[str(i)], "actual": filas[i]["antes"]})
        if cambiaron:
            db.rollback()
            return jsonify({"error": "Cambió el precio de " + ", ".join(c["nombre"] for c in cambiaron)
                                     + " desde la vista previa. No se aplicó nada: revisá los precios nuevos y volvé a aplicar.",
                            "cambiaron": cambiaron}), 409
        ceros = [filas[i]["nombre"] for i in ids if filas[i]["despues"] <= 0]
        if ceros:
            db.rollback()
            return jsonify({"error": "Quedarían en $0 o menos: " + ", ".join(ceros) + ". No se aplicó nada."}), 400
        log = "INSERT INTO activity_log (usuario_nombre,usuario_color,accion,detalle) VALUES (?,?,?,?)"
        cambiados = 0
        for i in ids:
            f = filas[i]
            db.execute("UPDATE productos SET precio=? WHERE id=? AND categoria_id=? AND activo=1", (f["despues"], i, cid))
            if float(f["antes"]) != float(f["despues"]):
                cambiados += 1
                db.execute(log, (usuario, color or "", "Cambió precio base (precios masivos)",
                                 f"{cat['nombre']} — {f['nombre']}: {plata(f['antes'])} → {plata(f['despues'])} ({pct_txt}, {red_txt})"))
        db.execute(log, (usuario, color or "", "Precios masivos por categoría",
                         f"{cat['nombre']}: {'aumentar' if pct > 0 else 'bajar'} {_num(abs(pct))}% ({red_txt}) — "
                         f"{len(ids)} producto{'s' if len(ids) != 1 else ''} seleccionado{'s' if len(ids) != 1 else ''}, "
                         f"{cambiados} con precio nuevo — usuario {usuario}"))
        db.commit()
    except sqlite3.Error as ex:
        db.rollback()
        return jsonify({"error": f"No se aplicó ningún cambio (error de la base: {ex})"}), 500
    return jsonify({"ok": True, "aplicados": len(ids), "cambiados": cambiados,
                    "productos": [filas[i] for i in ids]})

_PM_MAX_SUBIR, _PM_MAX_BAJAR = 500, 90

def _pm_porcentaje(d):
    """-> (pct con signo como Fraction, sentido). PrecioError si no vale."""
    sentido = d.get("sentido")
    try:
        assert not isinstance(d.get("pct"), bool)
        pct = _fr(d.get("pct"))
    except Exception:
        raise PrecioError("Porcentaje inválido")
    if sentido is None:                               # contrato viejo: pct con signo
        if pct == 0 or not (-_PM_MAX_BAJAR <= pct <= _PM_MAX_SUBIR):
            raise PrecioError(f"Porcentaje inválido: entre -{_PM_MAX_BAJAR} y {_PM_MAX_SUBIR}, distinto de 0")
        return pct, ("subir" if pct > 0 else "bajar")
    if sentido not in ("subir", "bajar"):
        raise PrecioError("Sentido inválido: subir o bajar")
    tope = _PM_MAX_SUBIR if sentido == "subir" else _PM_MAX_BAJAR
    if not (0 < pct <= tope):
        raise PrecioError(f"Porcentaje inválido: mayor que 0 y hasta {tope} % para {'aumentar' if sentido == 'subir' else 'bajar'}")
    return (pct if sentido == "subir" else -pct), sentido

def _pm_redondeo(d):
    if d.get("redondeo") in (None, ""):
        return _redondeo_actual()
    v = d.get("redondeo")
    try:
        assert not isinstance(v, bool) and str(v).strip().isdigit()
        v = int(str(v).strip())
        assert v == 0 or v in REDONDEOS_PERMITIDOS
    except AssertionError:
        raise PrecioError("Redondeo inválido: " + ", ".join(map(str, REDONDEOS_PERMITIDOS)) + " o 0 (sin redondeo)")
    return v

def _pm_nuevo(precio, pct, red):
    """Precio base nuevo: base x (100+pct)/100, half-up exacto al multiplo (0 = peso entero)."""
    return _num(_redondear(_fr(precio or 0) * (100 + pct) / 100, red or 1))

def _pm_filas(db, cid, pct, red):
    """Productos ACTIVOS de la categoria con su precio nuevo. Lee con db.execute (sin el
    commit de q()) para poder usarse dentro de la transaccion del aplicar."""
    fijos = {}
    for r in db.execute(_SQL_FORMATOS_PRODUCTO.format(cond=_COND_FORMATO_VENDIBLE + " AND p.categoria_id=? AND pf.precio_fijo IS NOT NULL"), (cid,)):
        fijos.setdefault(r["producto_id"], []).append(r["nombre"])
    out = []
    for p in db.execute("SELECT id,nombre,precio,orden FROM productos WHERE categoria_id=? AND activo=1 "
                        "ORDER BY orden IS NULL, orden, nombre COLLATE NOCASE", (cid,)):
        antes = _num(_fr(p["precio"] or 0))
        nuevo = _pm_nuevo(p["precio"], pct, red)
        out.append({"id": p["id"], "nombre": p["nombre"], "orden": p["orden"], "antes": antes, "despues": nuevo,
                    "diferencia": _num(_fr(nuevo) - _fr(antes)), "fijos": fijos.get(p["id"], [])})
    return out

@app.post("/api/precios/simular")
@auth_required
@role(*_ROLES_ADMIN)
def simular_precios():
    """Vista previa sin guardar, con la MISMA funcion de calculo.
    - {precio_base, formatos:[{formato_id, recargo_pct, precio_fijo}], redondeo?}
      -> precio y origen de cada uno (ficha del producto).
    - {redondeo, muestra: n} -> formatos que se venden: precio con el redondeo actual y
      con el nuevo (Configuracion), primero los que cambian."""
    d = request.get_json(silent=True) or {}
    actual = _redondeo_actual()
    red = d.get("redondeo", actual)
    try:
        red = int(red)
    except (TypeError, ValueError):
        red = None
    if red not in REDONDEOS_PERMITIDOS:
        return jsonify({"error": "Redondeo inválido: " + ", ".join(map(str, REDONDEOS_PERMITIDOS))}), 400
    if "muestra" in d:
        try: n = max(1, min(int(d.get("muestra") or 4), 20))
        except (TypeError, ValueError): n = 4
        out = []
        por = _formatos_activos_por_producto()
        prods = rows_to_list(q("SELECT id,nombre,precio FROM productos WHERE activo=1 ORDER BY nombre"))
        pares = [(p, x) for p in prods for x in por.get(p["id"], [])]
        afecta = lambda x: x["precio_fijo"] is None and (x["valor"] != 1 or bool(x["recargo_pct"]))
        pares.sort(key=lambda px: (not afecta(px[1]), px[0]["nombre"], px[1]["orden"]))
        for p, x in pares[:n]:
            a = _calc_precio(p["precio"], x["valor"], x["recargo_pct"], x["precio_fijo"], actual)
            b = _calc_precio(p["precio"], x["valor"], x["recargo_pct"], x["precio_fijo"], red)
            out.append({"nombre": _nombre_con_formato(p["nombre"], x["nombre"]),
                        "antes": a["precio"], "despues": b["precio"], "origen": b["origen_txt"]})
        return jsonify({"redondeo_actual": actual, "redondeo": red, "muestra": out})
    try:
        base = _precio_base_valido(d.get("precio_base", 0))
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400
    fmts = {r["id"]: dict(r) for r in q("SELECT * FROM formatos")}
    out = []
    for it in d.get("formatos") or []:
        try:
            fid = int(it.get("formato_id"))
            if fid not in fmts: raise PrecioError("El formato no existe")
            rec, fijo = _valida_formato_cfg(it)
        except (PrecioError, TypeError, ValueError) as ex:
            return jsonify({"error": str(ex) or "Formato inválido"}), 400
        f = fmts[fid]
        out.append({"formato_id": fid, **_calc_precio(base, _Fr(f["num"], f["den"]), rec, fijo, red)})
    return jsonify({"redondeo": red, "formatos": out})

# Hoja con los metadatos de categorías (orden, color, sector) en el Excel de
# productos. Permite migrar el menú completo a una instalación nueva.
_HOJA_CATEGORIAS = "_categorias"
_TITULO_CAJERO   = "Cajero modifica"
_TITULO_HUELLA   = "Instalación"

def _huella_instalacion():
    """Identifica ESTA instalacion en el Excel exportado, sin revelar nada de secret.key:
    HMAC-SHA256 con etiqueta fija, truncado a 12 caracteres. Al importar, los IDs solo se
    usan si la huella coincide (un Excel de otra instalacion se identifica por nombre)."""
    return hmac.new(SECRET.encode(), b"comedorbar/excel-productos/instalacion/v1", hashlib.sha256).hexdigest()[:12]

def _titulo_hoja(nombre, usados):
    """Título de hoja válido para Excel a partir del nombre de la categoría:
    sin / \\ ? * [ ] :, sin apóstrofes en los bordes, máximo 31 caracteres y
    único (sin distinguir mayúsculas). Registra el título en `usados`."""
    import re
    base = re.sub(r"[/\\?*\[\]:]", "-", nombre).strip().strip("'").strip() or "Hoja"
    titulo, n = base[:31].rstrip(), 2
    while titulo.lower() in usados:
        suf    = f" ({n})"
        titulo = base[:31 - len(suf)].rstrip() + suf
        n += 1
    usados.add(titulo.lower())
    return titulo

@app.get("/api/productos/export")
@auth_required
def export_productos():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    import openpyxl, io
    from openpyxl.styles import Font, PatternFill, Alignment
    cats = rows_to_list(q("SELECT * FROM categorias WHERE activa=1 ORDER BY orden,nombre"))
    wb   = openpyxl.Workbook()
    wb.remove(wb.active)
    hdr_font = Font(bold=True, color="FFFFFF")
    hdr_fill = PatternFill("solid", fgColor="1a3a5c")
    usados   = {_HOJA_CATEGORIAS.lower()}
    filas_cat = []
    for cat in cats:
        titulo = _titulo_hoja(cat["nombre"], usados)
        filas_cat.append([titulo, cat["nombre"], cat["orden"], cat["color"] or "", cat.get("sector") or "cocina",
                          "Sí" if cat.get("cajero_edita") else None])
        ws = wb.create_sheet(title=titulo)
        # Cabecera con estilo
        # "Precio base" = productos.precio (factor 1). Orden e ID van AL FINAL (E y F): un
        # Excel nuevo sigue funcionando en una instalacion vieja (lee A-D por posicion).
        ws.append(["Nombre", "Precio base", "Descripcion", "Imagen", "Orden", "ID"])
        for cell in ws[1]:
            cell.font      = hdr_font
            cell.fill      = hdr_fill
            cell.alignment = Alignment(horizontal="center")
        ws.column_dimensions["A"].width = 32
        ws.column_dimensions["B"].width = 12
        ws.column_dimensions["C"].width = 42
        ws.column_dimensions["D"].width = 36
        ws.column_dimensions["E"].width = 8
        ws.column_dimensions["F"].width = 8
        prods = rows_to_list(q(
            "SELECT id, nombre, precio, descripcion, imagen, orden FROM productos p "
            "WHERE categoria_id=? AND activo=1 ORDER BY " + _SQL_ORDEN_PRODUCTOS, (cat["id"],)))
        for p in prods:
            # Guardar solo el nombre del archivo (ej: prod_123.webp), sin la ruta
            img_file = Path(p["imagen"]).name if p["imagen"] else ""
            ws.append([p["nombre"], float(p["precio"]), p["descripcion"] or "", img_file, p["orden"], p["id"]])
    # Hoja de metadatos al final: Hoja -> nombre real, orden, color, sector
    ws = wb.create_sheet(title=_HOJA_CATEGORIAS)
    # Columna G: huella de la instalacion (G1 titulo, G2 valor). Una instalacion vieja lee
    # solo A-E de esta hoja.
    # Columna F: «Permitir modificar por cajero», solo si alguna categoría lo tiene.
    ws.append(["Hoja", "Nombre", "Orden", "Color", "Sector", _TITULO_CAJERO if any(f[5] for f in filas_cat) else None, _TITULO_HUELLA])
    for cell in ws[1]:
        cell.font = hdr_font
        cell.fill = hdr_fill
    for i, fila in enumerate(filas_cat):
        ws.append(fila + [_huella_instalacion()] if i == 0 else fila)
    if not filas_cat:
        ws.append([None] * 6 + [_huella_instalacion()])
    ws.column_dimensions["A"].width = 32
    ws.column_dimensions["B"].width = 40
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return send_file(buf, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                     as_attachment=True, download_name="productos.xlsx")

@app.post("/api/productos/import")
@auth_required
def import_productos():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    import openpyxl, io
    f = request.files.get("archivo")
    if not f: return jsonify({"error":"No se recibió archivo"}), 400
    try:
        wb = openpyxl.load_workbook(io.BytesIO(f.read()), data_only=True)
    except Exception as e:
        return jsonify({"error":f"Archivo inválido: {e}"}), 400

    import re
    # Metadatos de categorías (Excel exportado con la hoja _categorias).
    # Sin esa hoja (Excel viejo): nombre de hoja = nombre de categoría.
    meta_cats = {}
    huella_xls = None
    col_cajero = None
    if _HOJA_CATEGORIAS in wb.sheetnames:
        filas_meta = list(wb[_HOJA_CATEGORIAS].iter_rows(min_row=1, max_row=2, values_only=True))
        if filas_meta:
            tit = [str(x).strip() if x is not None else "" for x in filas_meta[0]]
            col_cajero = tit.index(_TITULO_CAJERO) if _TITULO_CAJERO in tit else None
            if _TITULO_HUELLA in tit and len(filas_meta) > 1:
                k = tit.index(_TITULO_HUELLA)
                v = filas_meta[1][k] if k < len(filas_meta[1]) else None
                huella_xls = str(v).strip() if v is not None else None
        for row in wb[_HOJA_CATEGORIAS].iter_rows(min_row=2, values_only=True):
            row = list(row) + [None] * 5
            hoja = str(row[0]).strip() if row[0] is not None else ""
            if not hoja: continue
            nombre = str(row[1]).strip() if row[1] is not None else ""
            try:
                orden = float(row[2])
                orden = int(orden) if orden.is_integer() and not isinstance(row[2], bool) else 99
            except (TypeError, ValueError):
                orden = 99
            color  = str(row[3]).strip() if row[3] is not None else ""
            if not re.fullmatch(r"#[0-9A-Fa-f]{6}", color): color = "#6b7280"
            sector = str(row[4]).strip().lower() if row[4] is not None else ""
            if sector not in ("cocina", "barra"): sector = "cocina"
            meta_cats[hoja] = {"nombre": nombre or hoja, "orden": orden, "color": color, "sector": sector,
                               "cajero": col_cajero is not None and str(row[col_cajero] or "").strip().lower() in ("sí", "si")}

    # Los IDs (columna ID) solo valen si el Excel se exporto en ESTA instalacion.
    usar_ids = huella_xls is not None and hmac.compare_digest(huella_xls, _huella_instalacion())
    creados = actualizados = errores = imagenes_faltantes = 0
    cambios_precio = []        # precio_base de productos existentes
    cambios_orden  = []
    renombrados    = []
    rechazadas     = []        # filas no aplicadas (se informan; el resto sigue)
    ids_ignorados  = 0         # filas con ID en un Excel de otra instalacion
    for sheet_name in wb.sheetnames:
        if sheet_name == _HOJA_CATEGORIAS: continue
        ws   = wb[sheet_name]
        meta = meta_cats.get(sheet_name.strip())
        cat_nombre = meta["nombre"] if meta else sheet_name.strip()
        if not cat_nombre: continue

        # Obtener o crear categoría. Orden/color/sector del Excel se aplican al
        # crearla, o a una existente que todavía no tiene productos activos
        # (p. ej. las sembradas por init_db en una instalación nueva). Una
        # categoría existente con productos no se modifica.
        cat = qone("SELECT id FROM categorias WHERE LOWER(nombre)=LOWER(?)", (cat_nombre,))
        if cat:
            cat_id = cat["id"]
            if meta and qone("SELECT COUNT(*) FROM productos WHERE categoria_id=? AND activo=1", (cat_id,))[0] == 0:
                q("UPDATE categorias SET orden=?,color=?,sector=? WHERE id=?",
                  (meta["orden"], meta["color"], meta["sector"], cat_id))
        elif meta:
            cat_id = insert("INSERT INTO categorias (nombre,orden,color,sector) VALUES (?,?,?,?)",
                            (cat_nombre, meta["orden"], meta["color"], meta["sector"]))
        else:
            cat_id = insert("INSERT INTO categorias (nombre,orden,color) VALUES (?,?,?)", (cat_nombre, 99, "#6b7280"))
        # El permiso del cajero sigue la misma regla que orden/color/sector: se aplica al crear la
        # categoría o si no tiene productos activos. En una con productos manda lo que tenga esta
        # instalación: importar no lo prende. Y nunca lo apaga.
        if meta and meta["cajero"] and qone("SELECT 1 FROM categorias WHERE id=? AND activa=1 AND cajero_edita=0 AND usa_formatos=0", (cat_id,)) \
           and not qone("SELECT 1 FROM productos WHERE categoria_id=? AND activo=1", (cat_id,)):
            q("UPDATE categorias SET cajero_edita=1 WHERE id=?", (cat_id,))
            log_action("Permiso del cajero en categoría", f"{cat_nombre}: «Permitir modificar por cajero» activado (Excel importado){_rol_log()}")

        # Columnas: por TITULO si la fila 1 es de encabezados (Nombre, Precio base,
        # Descripcion, Imagen, Orden, ID, en cualquier orden); si no, por posicion A-F
        # (un Excel viejo, sin Orden ni ID, se importa igual que antes).
        cab = next(ws.iter_rows(min_row=1, max_row=1, values_only=True), ()) or ()
        norm = lambda x: _re_red.sub(r"\s+", " ", str(x or "").strip().lower()).replace("ó", "o").replace("í", "i")
        alias = {"nombre": "nombre", "precio base": "precio", "precio": "precio", "descripcion": "descripcion",
                 "imagen": "imagen", "orden": "orden", "id": "id"}
        col = {}
        for i, x in enumerate(cab):
            k = alias.get(norm(x))
            if k and k not in col: col[k] = i
        if "nombre" not in col:
            col = {"nombre": 0, "precio": 1, "descripcion": 2, "imagen": 3, "orden": 4, "id": 5}
        def celda(row, k):
            i = col.get(k)
            return row[i] if i is not None and i < len(row) else None
        rows = list(ws.iter_rows(min_row=2, values_only=True))
        for nfila, row in enumerate(rows, start=2):
            if not row or not celda(row, "nombre"): continue
            nombre = str(celda(row, "nombre")).strip()
            if not nombre: continue
            def rechazar(motivo):
                rechazadas.append(f"{sheet_name} fila {nfila} ({nombre[:40]}): {motivo}")
            try:
                v_precio    = celda(row, "precio")
                precio      = float(str(v_precio).replace(",",".")) if v_precio is not None else 0
                v_desc      = celda(row, "descripcion")
                descripcion = str(v_desc).strip() if v_desc else ""
                # Columna Imagen: acepta nombre de archivo o ruta completa
                v_img    = celda(row, "imagen")
                img_raw  = str(v_img).strip() if v_img else ""
                if img_raw:
                    img_name = Path(img_raw).name          # solo el nombre del archivo
                    imagen   = f"/img/productos/{img_name}"
                    # Verificar que el archivo exista en disco; si no, dejar vacío
                    img_disk = IMG_PROD / img_name
                    if not img_disk.exists():
                        imagen = ""
                        imagenes_faltantes += 1
                else:
                    imagen = ""
            except Exception:
                errores += 1
                continue
            # Orden: vacio = no cambia; entero >= 1 = se asigna; otra cosa = fila rechazada
            v_orden = celda(row, "orden")
            if v_orden is None or (isinstance(v_orden, str) and not v_orden.strip()):
                orden = ...                             # no cambia
            else:
                try:
                    orden = _orden_valido(v_orden)
                except OrdenError as ex:
                    rechazar(str(ex)); continue
            # Identificacion: por ID (si el Excel es de esta instalacion), si no por nombre
            v_id = celda(row, "id")
            tiene_id = v_id is not None and str(v_id).strip() != ""
            por_id = False
            if tiene_id and usar_ids:
                try:
                    pid_x = _orden_valido(v_id)          # mismo formato: entero >= 1
                except OrdenError:
                    rechazar(f"ID inválido «{str(v_id)[:20]}»"); continue
                existente = row_to_dict(qone("SELECT id,nombre,precio,imagen,orden,activo,categoria_id FROM productos WHERE id=?", (pid_x,)))
                if not existente:
                    rechazar(f"el ID {pid_x} no existe"); continue
                if not existente["activo"]:
                    rechazar("producto desactivado"); continue
                if existente["categoria_id"] != cat_id:
                    rechazar("está en otra categoría; movelo desde Productos"); continue
                por_id = True
            else:
                if tiene_id:
                    ids_ignorados += 1
                existente = row_to_dict(qone("SELECT id,nombre,precio,imagen,orden FROM productos WHERE LOWER(nombre)=LOWER(?) AND categoria_id=? AND activo=1", (nombre, cat_id)))
            if existente:
                nuevo_nombre = nombre if por_id else existente["nombre"]
                nuevo_orden  = existente["orden"] if orden is ... else orden
                if float(existente["precio"] or 0) != precio:
                    cambios_precio.append(f"{existente['nombre']} {_fmt_plata(existente['precio'] or 0)} → {_fmt_plata(precio)}")
                if nuevo_nombre != existente["nombre"]:
                    renombrados.append(f"{existente['nombre']} → {nuevo_nombre}")
                if nuevo_orden != existente["orden"]:
                    cambios_orden.append(f"{nuevo_nombre}: {_orden_txt(existente['orden'])} → {_orden_txt(nuevo_orden)}")
                q("UPDATE productos SET nombre=?,precio=?,descripcion=?,imagen=?,orden=? WHERE id=?",
                  (nuevo_nombre, precio, descripcion, imagen or existente["imagen"] or "", nuevo_orden, existente["id"]))
                actualizados += 1
            else:
                nuevo_orden = None if orden is ... else orden
                insert("INSERT INTO productos (nombre,categoria_id,precio,descripcion,imagen,orden) VALUES (?,?,?,?,?,?)",
                       (nombre, cat_id, precio, descripcion, imagen, nuevo_orden))
                if nuevo_orden is not None:
                    cambios_orden.append(f"{nombre}: {_orden_txt(None)} → {nuevo_orden}")
                creados += 1

    log_action("Importó productos", f"{creados} creados, {actualizados} actualizados"
               + (f", {imagenes_faltantes} imágenes no encontradas" if imagenes_faltantes else "")
               + (f", {len(rechazadas)} filas rechazadas" if rechazadas else "")
               + (f", IDs ignorados (Excel de otra instalación)" if ids_ignorados else ""))
    def _log_lista(accion, lista):
        if lista:
            det = "; ".join(lista)
            log_action(accion, f"{len(lista)} producto{'s' if len(lista) != 1 else ''}: " + (det if len(det) <= 3000 else det[:3000] + "…"))
    _log_lista("Renombró productos (Excel)", renombrados)
    _log_lista("Cambió orden de productos (Excel)", cambios_orden)
    if cambios_precio:
        det = "; ".join(cambios_precio)
        log_action("Cambió precio base (Excel)", f"{len(cambios_precio)} producto{'s' if len(cambios_precio) != 1 else ''}: "
                   + (det if len(det) <= 3000 else det[:3000] + "…"))
    return jsonify({"creados":creados, "actualizados":actualizados, "errores":errores,
                    "imagenes_faltantes":imagenes_faltantes, "rechazadas": rechazadas,
                    "renombrados": len(renombrados), "ids_ignorados": ids_ignorados,
                    "por_id": usar_ids})

# Logo
@app.post("/api/productos/logo")
@auth_required
def upload_logo():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    f = request.files.get("logo")
    if not f: return jsonify({"error":"Sin archivo"}), 400
    try:
        datos, ext = _imagen_valida(f, "El logo")
    except ImagenError as ex:
        return jsonify({"error": str(ex)}), ex.status        # el logo anterior queda como estaba
    fname = f"logo{ext}"
    for old in IMG_LOGO.glob("logo.*"):
        old.unlink(missing_ok=True)
    (IMG_LOGO / fname).write_bytes(datos)
    ruta = f"/img/logos/{fname}"
    q("UPDATE config SET valor=? WHERE clave='logo'", (ruta,))
    return jsonify({"ok":True,"ruta":ruta})

@app.post("/api/productos/logo-ticket")
@auth_required
def upload_logo_ticket():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    f = request.files.get("logo")
    if not f: return jsonify({"error":"Sin archivo"}), 400
    try:
        datos, ext = _imagen_valida(f, "El logo del ticket")
    except ImagenError as ex:
        return jsonify({"error": str(ex)}), ex.status
    fname = f"logo_ticket{ext}"
    for old in IMG_LOGO.glob("logo_ticket.*"):
        old.unlink(missing_ok=True)
    (IMG_LOGO / fname).write_bytes(datos)
    ruta = f"/img/logos/{fname}"
    q("INSERT OR IGNORE INTO config (clave,valor) VALUES ('logo_ticket','')", ())
    q("UPDATE config SET valor=? WHERE clave='logo_ticket'", (ruta,))
    return jsonify({"ok":True,"ruta":ruta})

# ─── GASTOS ───────────────────────────────────────────────────────────────────
@app.get("/api/gastos")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def get_gastos():
    w = ventana_jornadas(_jornada_arg(request.args.get("fecha")))     # jornada (default: la actual)
    return jsonify(rows_to_list(q(f"SELECT * FROM gastos WHERE {_sql_en('created_at', w)} ORDER BY created_at DESC", _sql_args(w))))

@app.post("/api/gastos")
@auth_required
def create_gasto():
    d = request.json or {}
    if g.user["rol"] not in ("caja","admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    uid = insert("INSERT INTO gastos (categoria,descripcion,monto,usuario_id) VALUES (?,?,?,?)",
                 (d.get("categoria","General"), d["descripcion"], float(d["monto"]), g.user["id"]))
    return jsonify({"id":uid})

@app.delete("/api/gastos/<int:gid>")
@auth_required
def delete_gasto(gid):
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    q("DELETE FROM gastos WHERE id=?", (gid,))
    return jsonify({"ok":True})

# ─── DELIVERY ─────────────────────────────────────────────────────────────────

# ─── JORNADA ──────────────────────────────────────────────────────────────────
# REGLA DE JORNADA: la jornada del dia D va de D <corte> a D+1 <corte> (menos 1 ms) y
# todo lo cobrado en ese rango pertenece al dia D. Ej. con corte 08:00 la jornada del
# 2/12 va del 2/12 08:00:00 al 3/12 07:59:59.999. El corte se define SOLO aca:
# JORNADA_CORTE_DEFAULT, o la clave config.jornada_corte ("HH:MM") si existe.
from datetime import timedelta as _td_jornada
JORNADA_CORTE_DEFAULT = "08:00"

def _jornada_corte():
    v = str(get_config_dict().get("jornada_corte") or JORNADA_CORTE_DEFAULT).strip()
    try:
        h, m = (int(x) for x in v.split(":"))
        if not (0 <= h < 24 and 0 <= m < 60):
            raise ValueError(v)
    except Exception:
        h, m = (int(x) for x in JORNADA_CORTE_DEFAULT.split(":"))
    return _td_jornada(hours=h, minutes=m)

def jornada_de(fecha_hora, corte=None):
    """Fecha (date) de la jornada a la que pertenece un instante. Acepta datetime o
    texto ('2026-12-03 02:00:00', '2026-12-03T02:00:00.123456'). corte: el de
    _jornada_corte() ya leido (adentro de _tx() no se lee config)."""
    if isinstance(fecha_hora, str):
        fecha_hora = datetime.fromisoformat(fecha_hora.strip().replace(" ", "T")[:26])
    # Redondeo al milisegundo como julianday() de SQLite: 07:59:59.9997 es 08:00:00.000
    # tambien aca, asi jornada_de() y los filtros SQL nunca discrepan en el borde.
    us = fecha_hora.microsecond + 500
    fecha_hora = fecha_hora.replace(microsecond=0) + _td_jornada(microseconds=us - us % 1000)
    return (fecha_hora - (corte if corte is not None else _jornada_corte())).date()

def inicio_jornada(dia):
    """Primer instante de la jornada `dia` (date o 'YYYY-MM-DD')."""
    if isinstance(dia, str):
        dia = date.fromisoformat(dia[:10])
    return datetime.combine(dia, datetime.min.time()) + _jornada_corte()

def fin_jornada(dia):
    """Ultimo instante (ms) de la jornada `dia`."""
    return inicio_jornada(dia) + _td_jornada(days=1) - _td_jornada(milliseconds=1)

# Reportes, historial y pantallas filtran por JORNADA con estas funciones (nunca por
# date(col) ni por las columnas "fecha", que son la fecha calendario de creacion).
def _jornada_arg(valor, defecto=None):
    """'YYYY-MM-DD' si es una fecha valida; si no, `defecto` o la jornada actual del
    SERVIDOR (no la fecha del navegador)."""
    try:
        return date.fromisoformat(str(valor).strip()[:10]).isoformat()
    except Exception:
        return defecto or jornada_de(_ahora()).isoformat()

def ventana_jornadas(desde, hasta=None):
    """Jornadas desde..hasta (inclusive) como ventana semiabierta
    [inicio(desde), inicio(hasta + 1 dia)). Se usa con _sql_en / _sql_args."""
    hasta = hasta or desde
    return (_ts(inicio_jornada(desde)), ">=", _ts(inicio_jornada(hasta) + _td_jornada(days=1)), "<")

def _sql_en(col, w):
    """Condicion SQL 'col dentro de la ventana w' (de ventana_jornadas o del turno)."""
    return f"julianday({col}) {w[1]} julianday(?) AND julianday({col}) {w[3]} julianday(?)"

def _sql_args(w):
    return (w[0], w[2])

def _sql_jornada(col):
    """Expresion SQL con la jornada 'YYYY-MM-DD' de una columna fecha-hora, con el
    mismo corte que jornada_de() (prueba de bordes en test_cierre_api, seccion J)."""
    mins = int(_jornada_corte().total_seconds() // 60)
    return f"date({col}, '-{mins} minutes')"

# ─── TURNOS DE CAJA ───────────────────────────────────────────────────────────
# Regla: UN CIERRE VIGENTE POR TURNO, un turno por jornada.
#   - Un turno empieza con una apertura (aperturas_caja; puede traer fondo_inicial)
#     y termina con el cierre vigente (cierres_caja.reabierta=0) creado despues.
#   - La fecha del turno (y de su cierre) es la JORNADA de la apertura: abrir el jue
#     a las 02:00 es abrir la jornada del mie.
#   - Si la jornada actual ya tiene cierre vigente, la caja esta cerrada y no se puede
#     abrir otro turno (409): para seguir operando hay que REABRIR ese cierre.
#   - REABRIR (DELETE /api/cierre/<id>, cualquier rol con acceso a Caja, motivo
#     opcional): solo el cierre vigente de la jornada actual (antes del corte) y si no
#     se abrio un turno posterior. El cierre queda "Reemplazado" (reabierta=1, con
#     quien/cuando/motivo): no se borra ni cuenta. Los cierres son ACUMULATIVOS: al
#     volver a cerrar, la ventana arranca otra vez en el inicio del turno (mismo fondo
#     inicial), asi que el ultimo cierre incluye todo. Cuenta solo el vigente.
#   - Si el ultimo turno cerrado es de una jornada anterior, la caja queda "sin
#     apertura" y se abre un turno nuevo como cualquier dia.
#   - Turno VENCIDO: abierto y sin cerrar cuando su jornada ya termino. NO bloquea:
#     se sigue vendiendo (caja abierta) con un aviso de que la jornada quedo sin
#     cerrar; lo cobrado desde el corte es de la jornada nueva (la ventana de su
#     cierre termina en el corte). Abrir el turno de la jornada nueva sin cerrarlo
#     exige confirmar que queda sin cierre.
#   - Con un cierre VIGENTE en la jornada actual la caja esta cerrada y el servidor
#     rechaza cobrar mesas (como delivery y barra): ese cobro no entraria en ningun
#     cierre (la ventana del proximo turno arranca en el corte). Hay que reabrir.
#   - Ventana del cierre: desde el inicio de la jornada (D <corte>) o el final del
#     ultimo cierre vigente, lo que sea posterior, hasta el momento del cierre, con
#     tope en el fin de la jornada: lo cobrado despues del corte es de la jornada
#     siguiente. Ver _calculo_cierre.
#   - Cierres viejos (version_calculo=1) no se recalculan: diferencia = (efectivo +
#     tarjeta + transferencia) - ventas. Los nuevos (2): diferencia SOLO del efectivo.

# EFECTIVO ESPERADO = fondo inicial + efectivo cobrado en mesas, delivery y barra.
#   - Los gastos los pagan los dueños: NO salen de la caja. Se informan, no restan.
#   - Barra = venta de mostrador de la pantalla "Barra" (bar_ventas, una ficha por
#     producto, sin mesa). Se cobra en el momento en la misma caja: su efectivo entra
#     al cajon y lo demas (transferencia, tarjeta: cualquier medio activo) a su medio
#     "segun el sistema". Las fichas viejas sin medio cuentan como efectivo.
#     total_ventas = mesas + barra + delivery.
#   - Los productos de sector barra de una ORDEN se cobran con la orden (mesas).
CIERRE_VERSION_CALCULO      = 2
# medio de una ficha de barra (vacio/NULL en las viejas -> efectivo)
_SQL_MEDIO_BARRA = "COALESCE(NULLIF(LOWER(TRIM(medio_pago)),''),'efectivo')"

def _barra_por_medio(w):
    """{medio: monto} de las fichas de barra dentro de la ventana w (_sql_en)."""
    return {r[0]: float(r[1] or 0) for r in q(
        f"SELECT {_SQL_MEDIO_BARRA}, COALESCE(SUM(precio),0) FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)} "
        f"GROUP BY 1", _sql_args(w))}
def _fichas_anuladas(w):
    """{cantidad, total} de las fichas de barra ANULADAS en la ventana w. Control para el
    duenio: se muestran en historial y reporte, pero no suman en ningun total."""
    n, tot = qone(f"SELECT COUNT(*), COALESCE(SUM(precio),0) FROM bar_ventas "
                  f"WHERE anulada_at IS NOT NULL AND {_sql_en('created_at', w)}", _sql_args(w))
    return {"cantidad": int(n or 0), "total": float(tot or 0)}

def _txt_anuladas(fa):
    return f"Fichas anuladas: {fa['cantidad']} ({_fmt_plata(fa['total'])})" if fa["cantidad"] else ""

import threading as _threading_caja      # (el import de _threading esta mas abajo, en respaldos)
_CIERRE_LOCK = _threading_caja.Lock()

def _ahora():
    """Reloj de la caja (las pruebas lo reemplazan para simular la madrugada)."""
    return datetime.now()

def _ts(dt):
    return dt.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]

def _turno_actual():
    """(apertura del ultimo turno, su cierre vigente o None). (None, None) si nunca se abrio."""
    ap = row_to_dict(qone("SELECT * FROM aperturas_caja ORDER BY id DESC LIMIT 1"))
    if not ap:
        return None, None
    c = row_to_dict(qone(
        "SELECT * FROM cierres_caja WHERE reabierta=0 AND julianday(created_at) >= julianday(?) "
        "ORDER BY id DESC LIMIT 1", (ap["created_at"],)))
    return ap, c

def _cierre_vigente(fecha=None):
    """Sin fecha: el cierre vigente del turno actual (o None). Con fecha (reportes):
    el cierre vigente de esa jornada."""
    if fecha is None:
        return _turno_actual()[1]
    return row_to_dict(qone(
        "SELECT * FROM cierres_caja WHERE fecha=? AND reabierta=0 ORDER BY id DESC LIMIT 1", (fecha,)))

def _veces_reabierto(fecha):
    """Cuantos cierres de esa jornada quedaron Reemplazados (reaperturas)."""
    return int(qone("SELECT COUNT(*) FROM cierres_caja WHERE fecha=? AND reabierta=1", (fecha,))[0] or 0)

def _con_reaperturas(c):
    """Agrega veces_reabierto a un cierre (dict) o devuelve None."""
    if c:
        c = dict(c); c["veces_reabierto"] = _veces_reabierto(c["fecha"])
    return c

def _jornada_anterior_sin_cerrar(ap):
    """Jornada de la apertura anterior a `ap` si quedo sin cierre vigente (para avisar)."""
    prev = row_to_dict(qone("SELECT * FROM aperturas_caja WHERE id < ? ORDER BY id DESC LIMIT 1", (ap["id"],)))
    if not prev:
        return None
    c = qone("SELECT id FROM cierres_caja WHERE reabierta=0 AND julianday(created_at) >= julianday(?) "
             "AND julianday(created_at) < julianday(?) LIMIT 1", (prev["created_at"], ap["created_at"]))
    return None if c else prev["fecha"]

def _estado_caja():
    """abierta (se puede vender), sin_apertura (hay que abrir un turno), cierre (cierre
    vigente de la jornada actual: bloquea abrir otro y cobrar), turno (apertura del
    turno abierto), turno_vencido (el turno abierto es de una jornada ya terminada:
    se sigue vendiendo y se puede cerrar), jornada (la actual), corte ("HH:MM") y
    jornada_sin_cerrar (para avisar)."""
    hoy = jornada_de(_ahora()).isoformat()
    ap, c = _turno_actual()
    base = {"abierta": False, "sin_apertura": False, "cierre": None, "turno": None,
            "turno_vencido": None, "jornada": hoy, "jornada_sin_cerrar": None,
            "corte": str(_jornada_corte())[:-3].zfill(5)}
    if ap is None:
        ch = _cierre_vigente(hoy)          # base sin aperturas: regla vieja por fecha
        return {**base, "sin_apertura": ch is None, "cierre": ch}
    if c is None:
        if ap["fecha"] >= hoy:
            return {**base, "abierta": True, "turno": ap, "jornada_sin_cerrar": _jornada_anterior_sin_cerrar(ap)}
        # vencido: NO bloquea ventas
        return {**base, "abierta": True, "turno": ap, "turno_vencido": ap, "jornada_sin_cerrar": ap["fecha"]}
    if c["fecha"] == hoy:
        return {**base, "cierre": c}
    return {**base, "sin_apertura": True}

def _caja_esta_abierta():
    """True si hay un turno abierto, aunque este vencido (ver _estado_caja)."""
    return _estado_caja()["abierta"]

def _turno_a_cerrar(est):
    """El turno que se puede cerrar ahora (abierto o vencido)."""
    return est["turno"]

def _ventana_turno(ap, ahora):
    """(desde, hasta, desde_es_cierre, cortado) del turno de la apertura ap.
    cortado = el cierre se hace despues del fin de la jornada (hasta = fin de jornada)."""
    desde = _ts(inicio_jornada(ap["fecha"]))
    ult = qone("""SELECT COALESCE(NULLIF(ventana_hasta,''), created_at) AS fin FROM cierres_caja
                  WHERE reabierta=0 ORDER BY julianday(COALESCE(NULLIF(ventana_hasta,''), created_at)) DESC LIMIT 1""")
    desde_es_cierre = False
    if ult and ult["fin"]:
        mayor = qone("SELECT julianday(?) > julianday(?) AS m", (ult["fin"], desde))
        if mayor and mayor["m"]:
            desde, desde_es_cierre = ult["fin"], True
    tope = fin_jornada(ap["fecha"])
    return desde, _ts(min(ahora, tope)), desde_es_cierre, ahora > tope

def _ventana_de_cierre(c):
    """Ventana que conto un cierre ya hecho (para el historial de los "Reemplazado").
    v2: [ventana_desde, ventana_hasta] guardadas; el inicio es inclusivo si es el inicio
    de la jornada y exclusivo si venia de un cierre anterior (como _ventana_turno).
    v1 (sin ventana guardada): el dia calendario `fecha` hasta la hora del cierre, que
    es lo que sumaba el calculo viejo."""
    if c.get("ventana_desde") and c.get("ventana_hasta"):
        inclusivo = c["ventana_desde"] == _ts(inicio_jornada(c["fecha"]))
        return (c["ventana_desde"], ">=" if inclusivo else ">", c["ventana_hasta"], "<=")
    return (f"{c['fecha']} 00:00:00.000", ">=", c["created_at"], "<=")

def _ventana_pantalla(fecha_arg=None):
    """Ventana de las pantallas del dia (Caja, fichas de barra). Con ?fecha=D: la
    jornada D. Sin fecha y con un turno abierto: la ventana EXACTA del turno, la misma
    que va a cerrar (_calculo_cierre). Si no: la jornada actual. -> (w, info)."""
    if not fecha_arg:
        est = _estado_caja()
        if est["turno"]:
            desde, hasta, desde_es_cierre, cortado = _ventana_turno(est["turno"], _ahora())
            return ((desde, ">" if desde_es_cierre else ">=", hasta, "<="),
                    {"tipo": "turno", "jornada": est["turno"]["fecha"], "desde": desde, "hasta": hasta})
    j = _jornada_arg(fecha_arg)
    w = ventana_jornadas(j)
    return w, {"tipo": "jornada", "jornada": j, "desde": w[0], "hasta": _ts(fin_jornada(j))}

_MSG_JORNADA_CERRADA = "Jornada cerrada: reabrí la caja para modificar"

def _jornada_cerrada(ts):
    """True si la jornada de ese instante ya no admite cambios en sus ventas: tiene un
    cierre vigente o ya paso su corte."""
    if not ts:
        return False
    j = jornada_de(ts).isoformat()
    return j < jornada_de(_ahora()).isoformat() or _cierre_vigente(j) is not None

def _orden_cerrada(oid):
    """Orden pagada de una jornada cerrada (no se le agregan ni quitan productos)."""
    o = qone("SELECT estado, cerrada_at FROM ordenes WHERE id=?", (oid,))
    return bool(o) and o["estado"] == "pagada" and _jornada_cerrada(o["cerrada_at"])

def _delivery_bloqueado(pid):
    """Mensaje si el delivery no se puede modificar (cancelado, o entregado de una
    jornada cerrada); None si se puede."""
    p = qone("SELECT estado FROM pedidos_delivery WHERE id=?", (pid,))
    if p and p["estado"] == "cancelado":
        return "El delivery está cancelado: no se modifica"
    return _MSG_JORNADA_CERRADA if _delivery_cerrado(pid) else None

def _delivery_cerrado(pid):
    """Delivery entregado de una jornada cerrada (no se modifica ni se borra)."""
    p = qone("SELECT estado, entregado_at FROM pedidos_delivery WHERE id=?", (pid,))
    return bool(p) and p["estado"] == "entregado" and _jornada_cerrada(p["entregado_at"])

def _medio_cierre(m):
    """Medio con el que se cuenta un cobro en el cierre ('qr' viejo -> transferencia)."""
    m = (m or "efectivo").strip().lower()
    return MEDIOS_RETIRADOS.get(m, m)

def _calculo_cierre(ap, ahora):
    """Todo lo que el cierre necesita, calculado en la ventana del turno."""
    desde, hasta, desde_es_cierre, cortado = _ventana_turno(ap, ahora)
    op = ">" if desde_es_cierre else ">="
    en_w = lambda col: f"julianday({col}) {op} julianday(:desde) AND julianday({col}) <= julianday(:hasta)"
    w = {"desde": desde, "hasta": hasta}
    cobrado = {m: 0.0 for m in MEDIOS_PAGO}
    qr_viejo = 0.0
    def sumar(medio, monto):
        nonlocal qr_viejo
        if monto <= 0: return
        k = _medio_cierre(medio)
        cobrado[k] = cobrado.get(k, 0.0) + monto
        if (medio or "").strip().lower() in MEDIOS_RETIRADOS: qr_viejo += monto
    ventas = 0.0
    for o in q(f"SELECT total, forma_pago, forma_pago2, monto_pago2 FROM ordenes WHERE estado='pagada' AND {en_w('cerrada_at')}", w):
        tot = float(o["total"] or 0); mp2 = float(o["monto_pago2"] or 0) if o["forma_pago2"] else 0.0
        ventas += tot
        sumar(o["forma_pago"], tot - mp2)
        if mp2 > 0: sumar(o["forma_pago2"], mp2)
    for dv in q(f"SELECT total, forma_pago FROM pedidos_delivery WHERE estado='entregado' AND {en_w('entregado_at')}", w):
        ventas += float(dv["total"] or 0)
        sumar(dv["forma_pago"], float(dv["total"] or 0))
    barra_medio = {}
    for b in q(f"SELECT {_SQL_MEDIO_BARRA} AS medio, COALESCE(SUM(precio),0) AS tot FROM bar_ventas "
               f"WHERE anulada_at IS NULL AND {en_w('created_at')} GROUP BY 1", w):
        tot = float(b["tot"] or 0)
        ventas += tot
        sumar(b["medio"], tot)
        k = _medio_cierre(b["medio"]); barra_medio[k] = barra_medio.get(k, 0.0) + tot
    barra  = sum(barra_medio.values())
    gastos = float(qone(f"SELECT COALESCE(SUM(monto),0)  FROM gastos     WHERE {en_w('created_at')}", w)[0] or 0)
    fondo  = float(ap.get("fondo_inicial") or 0)
    esperado = fondo + cobrado["efectivo"]
    activos = medios_activos()
    r2 = lambda x: round(x + 0.0, 2)
    return {
        "fecha": ap["fecha"], "desde": desde, "hasta": hasta, "apertura_id": ap["id"],
        "fondo_inicial": r2(fondo),
        "cobrado": {k: r2(v) for k, v in cobrado.items()},
        "qr_como_transferencia": r2(qr_viejo),
        # gastos: informativo (no entra en el esperado). Barra: incluida en cobrado y
        # en total_ventas; aca su total y su desglose por medio para mostrarlo.
        "gastos": r2(gastos), "fichas_barra": r2(barra), "total_ventas": r2(ventas),
        "barra": {k: r2(v) for k, v in barra_medio.items()},
        "efectivo_esperado": r2(esperado),
        # autocompletado: solo medios activos (distintos de efectivo) con cobros en la ventana
        "medios_mostrar": [m for m in MEDIOS_PAGO if m != "efectivo" and m in activos and cobrado.get(m, 0) > 0.004],
        "medios_activos": activos,
        "cruza_dias": desde[:10] != hasta[:10],
        "jornada": ap["fecha"], "inicio_jornada": _ts(inicio_jornada(ap["fecha"])),
        "fin_jornada": _ts(fin_jornada(ap["fecha"])),
        "corte_at": _ts(_corte_de(ap["fecha"])),
        # cierre despues del fin de la jornada: lo cobrado desde el corte es de la siguiente
        "cortado_en_fin_jornada": cortado,
    }

# ─── VENTAS POR SECTOR ────────────────────────────────────────────────────────
# Sector de un item vendido: el guardado al venderlo (columna sector); si es un item
# viejo, el sector ACTUAL de la categoria del producto; si no hay, cocina.
_SQL_SECTOR_ITEM = "COALESCE(NULLIF(it.sector,''), NULLIF(c.sector,''), 'cocina')"
_ORDEN_SECTORES = {"cocina": 0, "barra": 1}

def _sector_de(producto_id):
    if not producto_id:
        return "cocina"
    r = qone("SELECT c.sector FROM productos p LEFT JOIN categorias c ON c.id=p.categoria_id WHERE p.id=?", (producto_id,))
    return ((r["sector"] if r else None) or "cocina").strip().lower() or "cocina"

def _ventas_por_sector(w):
    """Unidades e importe por sector y producto en la ventana w (jornadas): items de
    mesas pagadas y de deliveries entregados, y fichas de barra vigentes (1 unidad
    cada una) como "Venta de mostrador" dentro de barra. Concilia con el total de
    ventas: subtotal de items - descuentos (+ ajuste, si algo no cierra) = total."""
    W = _sql_args(w)
    sect = {}
    def fila(sector):
        return sect.setdefault(sector, {"sector": sector, "productos": {}, "unidades": 0, "importe": 0.0})
    for tabla, cab, col, cond in (("orden_items", "ordenes", "orden_id", "o.estado='pagada' AND " + _sql_en("o.cerrada_at", w)),
                                  ("pedido_delivery_items", "pedidos_delivery", "pedido_id", "o.estado='entregado' AND " + _sql_en("o.entregado_at", w))):
        for r in q(f"""SELECT {_SQL_SECTOR_ITEM} AS sector, it.nombre_snapshot AS nombre,
                              SUM(it.cantidad) AS u, SUM(it.cantidad*it.precio_snapshot) AS imp
                       FROM {tabla} it JOIN {cab} o ON o.id=it.{col}
                       LEFT JOIN productos p ON p.id=it.producto_id LEFT JOIN categorias c ON c.id=p.categoria_id
                       WHERE {cond} GROUP BY 1, 2 HAVING SUM(it.cantidad) > 0""", W):
            s = fila(str(r["sector"]).strip().lower())
            pr = s["productos"].setdefault(r["nombre"], {"producto": r["nombre"], "unidades": 0, "importe": 0.0})
            pr["unidades"] += int(r["u"] or 0); pr["importe"] += float(r["imp"] or 0)
    mostr = {"productos": [], "unidades": 0, "importe": 0.0}
    for r in q(f"""SELECT producto_nombre AS nombre, COUNT(*) AS u, COALESCE(SUM(precio),0) AS imp FROM bar_ventas
                   WHERE anulada_at IS NULL AND {_sql_en('created_at', w)} GROUP BY producto_nombre ORDER BY producto_nombre""", W):
        mostr["productos"].append({"producto": r["nombre"], "unidades": int(r["u"]), "importe": float(r["imp"])})
        mostr["unidades"] += int(r["u"]); mostr["importe"] += float(r["imp"])
    if mostr["unidades"]:
        fila("barra")
    sectores = []
    for k in sorted(sect, key=lambda x: (_ORDEN_SECTORES.get(x, 9), x)):
        s = sect[k]
        prods = sorted(s["productos"].values(), key=lambda p: (-p["unidades"], p["producto"]))
        out = {"sector": k, "productos": [{**p, "importe": round(p["importe"], 2)} for p in prods]}
        u = sum(p["unidades"] for p in prods); imp = sum(p["importe"] for p in prods)
        if k == "barra" and mostr["unidades"]:
            out["mostrador"] = {**mostr, "importe": round(mostr["importe"], 2)}
            u += mostr["unidades"]; imp += mostr["importe"]
            # unidades por producto: ordenes y mostrador por separado y sumadas
            por = {}
            for p in prods:
                por.setdefault(p["producto"], {"producto": p["producto"], "ordenes": 0, "mostrador": 0})["ordenes"] += p["unidades"]
            for p in mostr["productos"]:
                por.setdefault(p["producto"], {"producto": p["producto"], "ordenes": 0, "mostrador": 0})["mostrador"] += p["unidades"]
            out["por_producto"] = sorted(({**v, "unidades": v["ordenes"] + v["mostrador"]} for v in por.values()),
                                         key=lambda v: (-v["unidades"], v["producto"]))
        out["unidades"] = u; out["importe"] = round(imp, 2)
        sectores.append(out)
    subtotal = round(sum(s["importe"] for s in sectores), 2)
    # descuentos de las mesas cobradas (los deliveries no tienen descuento)
    desc = float(qone(f"SELECT COALESCE(SUM(descuento),0) FROM ordenes o WHERE o.estado='pagada' AND {_sql_en('o.cerrada_at', w)}", W)[0] or 0)
    total = float(qone(f"SELECT COALESCE(SUM(total),0) FROM ordenes o WHERE o.estado='pagada' AND {_sql_en('o.cerrada_at', w)}", W)[0] or 0)
    total += float(qone(f"SELECT COALESCE(SUM(total),0) FROM pedidos_delivery o WHERE o.estado='entregado' AND {_sql_en('o.entregado_at', w)}", W)[0] or 0)
    total += mostr["importe"]
    ajuste = round(total - (subtotal - desc), 2)        # 0 salvo datos inconsistentes (se muestra)
    return {"sectores": sectores, "subtotal": subtotal, "descuentos": round(desc, 2),
            "ajuste": ajuste if abs(ajuste) >= 0.005 else 0.0, "total": round(total, 2)}

def _deliveries_pendientes():
    """{cantidad, total} de los deliveries cargados y todavia sin entregar (aviso al cerrar:
    no entran en el cierre; se cobran al entregarlos, en la jornada en que se entregan)."""
    # Solo los pendientes reales (venta por cobrar): ni entregados, ni cancelados, ni
    # cualquier otro estado que no sea 'pendiente'.
    n, tot = qone("SELECT COUNT(*), COALESCE(SUM(total),0) FROM pedidos_delivery WHERE estado='pendiente'")
    return {"cantidad": int(n or 0), "total": float(tot or 0)}

def _corte_de(dia):
    """Instante del corte que termina la jornada `dia` (= inicio de la siguiente)."""
    return inicio_jornada(dia) + _td_jornada(days=1)

def _txt_corte(dia):
    c = _corte_de(dia)
    return f"{c.strftime('%d/%m')} {c.strftime('%H:%M')}"

def _fmt_plata(x, sym=None):
    """$1.234,50 (con signo menos si es negativo: el esperado puede serlo si los gastos
    superan al efectivo). sym: la moneda ya leida (adentro de _tx() no se lee config)."""
    if sym is None:
        sym = get_config_dict().get("moneda", "$")
    s = f"{abs(float(x)):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{'-' if float(x) < 0 else ''}{sym}{s}"

def _hace(minutos):
    m = max(0, int(minutos))
    if m < 60:
        return f"{m} minuto{'s' if m != 1 else ''}"
    h = m // 60
    return f"{h} hora{'s' if h != 1 else ''}"

def _mesas_con_consumo(ref=None, abiertas_hasta=None):
    """Mesas ABIERTAS con productos (las vacias se ignoran), la mas antigua primero:
    [{orden_id, mesa_id, mesa, importe, abierta_at, minutos}]. minutos = antiguedad a la
    hora `ref` (por defecto ahora). abiertas_hasta: solo las abiertas hasta ese instante."""
    ref = ref or _ahora()
    extra, args = "", ()
    if abiertas_hasta:
        extra, args = " AND julianday(o.abierta_at) <= julianday(?)", (abiertas_hasta,)
    filas = rows_to_list(q(f"""
        SELECT o.id AS orden_id, m.id AS mesa_id, m.nombre AS mesa, o.abierta_at, o.total AS importe,
               m.tipo AS _tipo, m.numero AS _num, o.referencia AS _ref, o.mesa_ref AS _mref
        FROM ordenes o JOIN mesas m ON m.id=o.mesa_id
        WHERE o.estado='abierta' AND EXISTS (SELECT 1 FROM orden_items oi WHERE oi.orden_id=o.id AND oi.cantidad>0){extra}
        ORDER BY julianday(o.abierta_at), o.id""", args))
    for f in filas:
        tipo, num, ref, mref = f.pop("_tipo", None), f.pop("_num", None), f.pop("_ref", None), f.pop("_mref", None)
        if tipo == "individual":
            f["mesa"] = _nfc(_rotulo_individual(num, ref, mref))
        try:
            ab = datetime.fromisoformat(str(f["abierta_at"]).strip().replace(" ", "T")[:26])
            f["minutos"] = max(0, int((ref - ab).total_seconds() // 60))
        except Exception:
            f["minutos"] = 0
        f["importe"] = float(f["importe"] or 0)
    return filas

def _mesas_anuladas(w):
    """{cantidad, total} de las mesas anuladas con motivo en la ventana w (no suman).
    Las mesas VACIAS (sin consumo) no cuentan: no hubo venta que anular."""
    n, tot = qone(f"SELECT COUNT(*), COALESCE(SUM(total),0) FROM ordenes o WHERE estado='cancelada' "
                  f"AND anulada_motivo IS NOT NULL AND parcial_de IS NULL AND {_sql_en('cerrada_at', w)} "
                  f"AND EXISTS (SELECT 1 FROM orden_items it WHERE it.orden_id=o.id AND it.cantidad>0)", _sql_args(w))
    return {"cantidad": int(n or 0), "total": float(tot or 0)}

def _txt_mesas_anuladas(ma):
    return f"Mesas anuladas: {ma['cantidad']} ({_fmt_plata(ma['total'])})" if ma["cantidad"] else ""

def _parciales_anulados(w):
    """{cantidad, total} de los cobros parciales anulados (D9) cuyo cobro cae en la ventana
    w: no suman en ventas; se informan aparte de «Mesas anuladas»."""
    n, tot = qone(f"SELECT COUNT(*), COALESCE(SUM(total),0) FROM ordenes WHERE parcial_de IS NOT NULL "
                  f"AND estado='cancelada' AND anulada_at IS NOT NULL AND {_sql_en('cerrada_at', w)}", _sql_args(w))
    return {"cantidad": int(n or 0), "total": float(tot or 0)}

def _txt_parciales_anulados(pa, fmt=None):
    """fmt: el formato de importes de quien lo muestra (el reporte impreso usa $11.000, sin decimales)."""
    return f"Parciales anulados: {pa['cantidad']} ({(fmt or _fmt_plata)(pa['total'])})" if pa["cantidad"] else ""

def _deliveries_cancelados(w):
    """{cantidad, total} de los deliveries cancelados con motivo en la ventana w (por
    la hora de la cancelacion). No suman en ningun total."""
    n, tot = qone(f"SELECT COUNT(*), COALESCE(SUM(total),0) FROM pedidos_delivery WHERE estado='cancelado' "
                  f"AND {_sql_en('cancelado_at', w)}", _sql_args(w))
    return {"cantidad": int(n or 0), "total": float(tot or 0)}

def _txt_deliveries_cancelados(dc):
    return f"Deliveries cancelados: {dc['cantidad']} ({_fmt_plata(dc['total'])})" if dc["cantidad"] else ""

def _entrega_at(created_at, hora_entrega):
    """Fecha-hora de entrega de un pedido: la primera vez que llega su hora_entrega
    ("HH:MM") desde que se cargo (con 1 h de tolerancia: un pedido cargado 20:30 para
    las 20:00 es de ese dia, no del siguiente). Cargado 23:50 para las 00:30 -> manana
    00:30. Asi el "atrasado" no depende de la fecha calendario del navegador."""
    try:
        cargado = datetime.fromisoformat(str(created_at).strip().replace(" ", "T")[:19])
        h, m = (int(x) for x in str(hora_entrega).split(":")[:2])
        eta = cargado.replace(hour=h, minute=m, second=0, microsecond=0)
        if eta < cargado - _td_jornada(hours=1):
            eta += _td_jornada(days=1)
        return eta.strftime("%Y-%m-%dT%H:%M:%S")
    except Exception:
        return None

def _recalc_delivery_total(pid):
    t = qone("SELECT COALESCE(SUM(cantidad*precio_snapshot),0) FROM pedido_delivery_items WHERE pedido_id=?", (pid,))[0]
    q("UPDATE pedidos_delivery SET total=? WHERE id=?", (float(t or 0), pid))

@app.get("/api/delivery")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def list_delivery():
    # Los de la JORNADA (cargados o entregados en ella) + TODOS los pendientes, sin
    # importar cuando se cargaron (no desaparecen al cambiar el dia).
    w = ventana_jornadas(_jornada_arg(request.args.get("fecha"))); W = _sql_args(w)
    pedidos = rows_to_list(q(
        f"""SELECT * FROM pedidos_delivery
           WHERE COALESCE(estado,'pendiente') NOT IN ('entregado','cancelado')
              OR ({_sql_en('created_at', w)}) OR ({_sql_en('entregado_at', w)})
           ORDER BY created_at""", W + W))
    for p in pedidos:
        p["entrega_at"] = _entrega_at(p.get("created_at"), p.get("hora_entrega"))
        p["items"] = rows_to_list(q(
            "SELECT * FROM pedido_delivery_items WHERE pedido_id=? ORDER BY created_at", (p["id"],)))
    # por hora de entrega (como antes), con la fecha real: 23:30 antes que 00:30
    pedidos.sort(key=lambda p: (p["entrega_at"] or str(p.get("created_at") or ""), str(p.get("created_at") or "")))
    return jsonify(pedidos)

def _item_delivery(it):
    """Item de delivery listo para guardar. Con producto_id: nombre, precio y formato
    los calcula el servidor (_precio_venta) y se IGNORA cualquier precio del cliente.
    Sin producto_id: item manual (cargo suelto) con nombre y precio del pedido; solo
    llegan aca caja/admin/owner (@role de las rutas de delivery)."""
    prod_id = it.get("producto_id")
    cant = int(it.get("cantidad", 1))
    if prod_id:
        prod = row_to_dict(qone("SELECT * FROM productos WHERE id=?", (prod_id,)))
        if not prod:
            raise LookupError(prod_id)
        v = _precio_venta(prod, it.get("formato_id"))
        return {"producto_id": prod_id, "nombre_snapshot": v["nombre_snapshot"], "precio": v["precio"],
                "cantidad": cant, "notas": _sin_control(it.get("notas", "") or ""), "presentacion_id": v["presentacion_id"],
                "presentacion_nombre": v["presentacion_nombre"]}
    try:
        precio = float(it.get("precio_snapshot", 0) or 0)
    except (TypeError, ValueError):
        raise PrecioError("Precio inválido")
    return {"producto_id": None, "nombre_snapshot": str(it.get("nombre_snapshot") or "").strip(), "precio": precio,
            "cantidad": cant, "notas": _sin_control(it.get("notas", "") or ""), "presentacion_id": None, "presentacion_nombre": None}

def _insert_item_delivery(pedido_id, it):
    insert("INSERT INTO pedido_delivery_items (pedido_id,producto_id,nombre_snapshot,precio_snapshot,cantidad,notas,sector,"
           "presentacion_id,presentacion_nombre) VALUES (?,?,?,?,?,?,?,?,?)",
           (pedido_id, it["producto_id"], it["nombre_snapshot"], it["precio"], it["cantidad"], it["notas"],
            _sector_de(it["producto_id"]), it["presentacion_id"], it["presentacion_nombre"]))

@app.post("/api/delivery")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def create_delivery():
    if not _caja_esta_abierta(): return jsonify({"error":"La caja está cerrada. No se pueden crear pedidos."}), 403
    d = request.json or {}
    if not d.get("nombre"):       return jsonify({"error":"Nombre requerido"}), 400
    if not d.get("hora_entrega"): return jsonify({"error":"Hora de entrega requerida"}), 400
    d["forma_pago"] = d.get("forma_pago") or medios_activos()[0]
    err = _medio_rechazado(d["forma_pago"])
    if err: return jsonify({"error": err}), 400
    # Items opcionales al crear: se validan TODOS antes de crear el pedido
    items = []
    for it in d.get("items", []):
        try:
            items.append(_item_delivery(it))
        except PrecioError as ex:
            return jsonify({"error": str(ex)}), 400
        except LookupError:
            return jsonify({"error": "Producto no encontrado"}), 404
    uid = insert(
        "INSERT INTO pedidos_delivery (nombre,telefono,direccion,forma_pago,hora_entrega,observaciones,usuario_nombre) VALUES (?,?,?,?,?,?,?)",
        (d["nombre"], d.get("telefono",""), d.get("direccion",""),
         d["forma_pago"], d["hora_entrega"],
         d.get("observaciones",""), g.user.get("nombre","")))
    for it in items:
        if it["nombre_snapshot"]:
            _insert_item_delivery(uid, it)
    _recalc_delivery_total(uid)
    log_action("Nuevo delivery", f"#{uid} {d['nombre']}")
    return jsonify({"id": uid})

@app.put("/api/delivery/<int:pid>")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def update_delivery(pid):
    if (e := _delivery_bloqueado(pid)): return jsonify({"error": e}), 409
    d = request.json or {}
    d["forma_pago"] = d.get("forma_pago") or medios_activos()[0]
    err = _medio_rechazado(d["forma_pago"])
    if err: return jsonify({"error": err}), 400
    q("UPDATE pedidos_delivery SET nombre=?,telefono=?,direccion=?,forma_pago=?,hora_entrega=?,observaciones=? WHERE id=?",
      (d.get("nombre",""), d.get("telefono",""), d.get("direccion",""),
       d["forma_pago"], d.get("hora_entrega",""), d.get("observaciones",""), pid))
    return jsonify({"ok": True})

@app.post("/api/delivery/<int:pid>/cancelar")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def cancelar_delivery(pid):
    """Cancela un delivery PENDIENTE (motivo obligatorio; caja/admin/owner, como anular
    una mesa). No se borra: queda estado 'cancelado' con motivo, usuario y hora, en el
    log y en "Deliveries cancelados" (no suma en ningun total). Uno entregado no se
    cancela. Reemplaza al DELETE fisico de antes (borraba sin dejar rastro)."""
    if g.user["rol"] not in ("caja", "admin", "owner"):
        return jsonify({"error": "Sin permiso"}), 403
    p = row_to_dict(qone("SELECT * FROM pedidos_delivery WHERE id=?", (pid,)))
    if not p:
        return jsonify({"error": "Pedido no encontrado"}), 404
    if p["estado"] == "entregado":
        return jsonify({"error": "Un delivery entregado no se cancela"}), 409
    if p["estado"] == "cancelado":
        return jsonify({"error": "El delivery ya está cancelado"}), 409
    if p["estado"] != "pendiente":     # el codigo solo escribe pendiente/entregado/cancelado
        return jsonify({"error": f"Solo se cancela un delivery pendiente (estado: {p['estado'] or 'sin estado'})"}), 409
    motivo = str((request.get_json(silent=True) or {}).get("motivo") or "").strip()[:300]
    if not motivo:
        return jsonify({"error": "Indicá el motivo de la cancelación"}), 400
    ahora = _ahora()
    q("UPDATE pedidos_delivery SET estado='cancelado', cancelado_at=?, cancelado_por=?, cancelado_motivo=? WHERE id=? AND estado='pendiente'",
      (_ts(ahora), g.user.get("nombre", ""), motivo, pid))
    items = q("SELECT nombre_snapshot, cantidad FROM pedido_delivery_items WHERE pedido_id=? AND cantidad>0 ORDER BY id", (pid,))
    det = ", ".join(f"{r['cantidad']}x {r['nombre_snapshot']}" for r in items) or "sin productos"
    log_action("Canceló delivery", f"#{pid} {p['nombre']} — {_fmt_plata(p['total'] or 0)} ({det}) — motivo: {motivo} "
                                   f"— {g.user.get('nombre', '')} {ahora.strftime('%d/%m %H:%M')}")
    return jsonify({"ok": True})

@app.post("/api/delivery/<int:pid>/item")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def add_delivery_item(pid):
    if (e := _delivery_bloqueado(pid)): return jsonify({"error": e}), 409
    d = request.json or {}
    try:
        it = _item_delivery({**d, "nombre_snapshot": d.get("nombre", ""), "precio_snapshot": d.get("precio", 0)})
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400
    except LookupError:
        return jsonify({"error": "Producto no encontrado"}), 404
    _insert_item_delivery(pid, it)
    _recalc_delivery_total(pid)
    return jsonify({"ok": True})

@app.put("/api/delivery/item/<int:iid>")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def update_delivery_item(iid):
    d    = request.json or {}
    item = row_to_dict(qone("SELECT * FROM pedido_delivery_items WHERE id=?", (iid,)))
    if not item: return jsonify({"error":"Item no encontrado"}), 404
    if (e := _delivery_bloqueado(item["pedido_id"])): return jsonify({"error": e}), 409
    new_qty = max(0, int(item["cantidad"]) + int(d.get("delta",0)))
    pid = item["pedido_id"]
    if new_qty == 0: q("DELETE FROM pedido_delivery_items WHERE id=?", (iid,))
    else:            q("UPDATE pedido_delivery_items SET cantidad=? WHERE id=?", (new_qty, iid))
    _recalc_delivery_total(pid)
    return jsonify({"ok": True})

@app.delete("/api/delivery/item/<int:iid>")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def delete_delivery_item(iid):
    item = row_to_dict(qone("SELECT * FROM pedido_delivery_items WHERE id=?", (iid,)))
    if item and (e := _delivery_bloqueado(item["pedido_id"])): return jsonify({"error": e}), 409
    if item:
        q("DELETE FROM pedido_delivery_items WHERE id=?", (iid,))
        _recalc_delivery_total(item["pedido_id"])
    return jsonify({"ok": True})

@app.post("/api/delivery/<int:pid>/imprimir-comanda")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def delivery_imprimir_comanda(pid):
    pedido = row_to_dict(qone("SELECT * FROM pedidos_delivery WHERE id=?", (pid,)))
    if not pedido: return jsonify({"error":"Pedido no encontrado"}), 404
    items = rows_to_list(q("""SELECT di.*, COALESCE(c.sector,'cocina') AS sector
        FROM pedido_delivery_items di
        LEFT JOIN productos p ON p.id=di.producto_id
        LEFT JOIN categorias c ON c.id=p.categoria_id
        WHERE di.pedido_id=? ORDER BY di.created_at""", (pid,)))
    if not items: return jsonify({"ok":True,"skipped":True})
    cfg  = get_config_dict()
    hora = datetime.now().strftime("%H:%M")
    fh   = datetime.now().strftime("%d/%m/%Y %H:%M")
    cocina_items = [it for it in items if it.get("sector","cocina") == "cocina"]
    barra_items  = [it for it in items if it.get("sector","cocina") == "barra"]
    def build(sector_items, label):
        e = ESCPOS().init(cfg)
        e.align(1)
        e.bold(True).size(1,1).text(f"*  {label}  *\n").bold(False)
        e.bold(True).size(2,2).text(f"DELIVERY #{pid}\n").size(1,1).bold(False)
        e.text(f"Cliente: {pedido['nombre']}\n")
        e.text(f"Entrega: {pedido['hora_entrega']}\n")
        if pedido.get("direccion"): e.text(f"{pedido['direccion']}\n")
        e.text("================================\n")
        e.align(0)
        for it in sector_items:
            e.bold(True).size(2,2).text(f"{it['cantidad']}x  {it['nombre_snapshot']}\n").size(1,1).bold(False)
            if it.get("notas"): e.text(f"    > {it['notas']}\n")
        e.align(1).text("================================\n").text(fh+"\n").feed(3).cut()
        return e.build()
    errors = []; printed = 0
    if cfg.get("cocina_activa","1")=="1" and cocina_items:
        try: _enviar_impresora(build(cocina_items,"COCINA"), cfg); printed += 1
        except Exception as ex: errors.append(f"Cocina: {_fallo_impresora(ex, cfg, 'Comanda delivery cocina')}")
    if cfg.get("barra_activa","1")=="1" and barra_items:
        try:
            bc = dict(cfg)
            if cfg.get("printer_ip_barra","").strip():     bc["printer_ip"]     = cfg["printer_ip_barra"]
            if cfg.get("printer_nombre_barra","").strip(): bc["printer_nombre"] = cfg["printer_nombre_barra"]
            _enviar_impresora(build(barra_items,"BARRA"), bc); printed += 1
        except Exception as ex: errors.append(f"Barra: {_fallo_impresora(ex, bc, 'Comanda delivery barra')}")
    if errors:    return jsonify({"error": "; ".join(errors)}), 500
    if printed==0: return jsonify({"ok":True,"skipped":True})
    return jsonify({"ok":True})

@app.post("/api/delivery/<int:pid>/imprimir-ticket")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def delivery_imprimir_ticket(pid):
    pedido = row_to_dict(qone("SELECT * FROM pedidos_delivery WHERE id=?", (pid,)))
    if not pedido: return jsonify({"error":"Pedido no encontrado"}), 404
    items  = rows_to_list(q("SELECT * FROM pedido_delivery_items WHERE pedido_id=? ORDER BY created_at", (pid,)))
    cfg    = get_config_dict()
    sym    = cfg.get("moneda","$")
    LW     = 42
    def fmt(n): return f"{sym}{float(n or 0):,.2f}"
    def row(l, r, w=LW):
        l, r = _nfc(l), _nfc(r)
        ml = w - len(r) - 1
        if len(l) > ml: l = l[:ml-1] + "."
        return l + " " * max(1, w-len(l)-len(r)) + r + "\n"
    e = ESCPOS().init(cfg)
    logo_ruta = cfg.get("logo_ticket") or cfg.get("logo") or ""
    if logo_ruta:
        lp = BASE_DIR / "public" / logo_ruta.lstrip("/")
        if lp.exists(): e.image_raster(str(lp), max_w=200, center=True)
    e.align(1)
    if cfg_nombre(cfg): e.bold(True).size(1,2).text(cfg_nombre(cfg)+"\n").size(1,1).bold(False)
    if cfg.get("direccion"): e.text(cfg["direccion"]+"\n")
    if cfg.get("telefono"):  e.text("Tel: "+cfg["telefono"]+"\n")
    e.text("------------------------------------------\n")
    e.bold(True).size(2,1).text(f"DELIVERY #{pid}\n").size(1,1).bold(False)
    e.text(f"Cliente: {pedido['nombre']}\n")
    if pedido.get("telefono"):  e.text(f"Tel: {pedido['telefono']}\n")
    if pedido.get("direccion"): e.text(f"Dir: {pedido['direccion']}\n")
    e.text(f"Entrega: {pedido['hora_entrega']}\n")
    e.text("------------------------------------------\n")
    e.align(0)
    for it in items:
        tot = int(it["cantidad"]) * float(it["precio_snapshot"])
        e.text(row(f"{it['cantidad']}x {it['nombre_snapshot']}", fmt(tot)))
        if it.get("notas"): e.text(f"   > {it['notas']}\n")
    e.align(1)
    e.text("==========================================\n")
    e.bold(True).size(1,2).text(f"TOTAL  {fmt(pedido['total'])}\n").size(1,1).bold(False)
    e.text("==========================================\n")
    e.text(f"Pago: {pedido.get('forma_pago','').upper()}\n")
    e.text("------------------------------------------\n")
    pie = cfg.get("ticket_pie","!Gracias por su visita!")
    if pie: e.text(pie+"\n")
    e.feed(3).cut()
    try:
        _enviar_impresora(e.build(), cfg)
        return jsonify({"ok":True})
    except Exception as ex:
        return jsonify({"error":_fallo_impresora(ex, cfg, "Ticket delivery")}), 500

@app.post("/api/delivery/<int:pid>/entregar")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_DELIVERY)
def entregar_delivery(pid):
    if not _caja_esta_abierta(): return jsonify({"error":"La caja está cerrada. No se puede cobrar el pedido."}), 403
    pedido = row_to_dict(qone("SELECT * FROM pedidos_delivery WHERE id=?", (pid,)))
    if not pedido: return jsonify({"error":"Pedido no encontrado"}), 404
    if pedido.get("estado") == "entregado": return jsonify({"error":"Ya fue entregado"}), 400
    if pedido.get("estado") == "cancelado": return jsonify({"error":"El delivery está cancelado: no se entrega"}), 409
    err = _medio_rechazado(pedido.get("forma_pago") or "efectivo")
    if err: return jsonify({"error": err + ". Editá el pedido y elegí otra forma de pago."}), 400
    q("UPDATE pedidos_delivery SET estado='entregado', entregado_at=? WHERE id=?",
      (datetime.now().isoformat(), pid))
    log_action("Delivery entregado", f"#{pid} {pedido['nombre']} — {pedido['total']}")
    return jsonify({"ok":True})

# ─── RESUMEN / CIERRE ─────────────────────────────────────────────────────────
@app.get("/api/resumen")
@auth_required
def resumen():
    if g.user["rol"] not in ("caja","admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    _auto_cierre("pantalla Caja")
    # Sin ?fecha: la ventana del turno abierto (= lo que va a cerrar) o la jornada actual.
    w, info = _ventana_pantalla(request.args.get("fecha"))
    fecha, W = info["jornada"], _sql_args(w)
    ventas     = qone(f"SELECT COUNT(*) AS cnt, COALESCE(SUM(total),0) AS tot FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', w)}", W)
    ventas_del = qone(f"SELECT COUNT(*) AS cnt, COALESCE(SUM(total),0) AS tot FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}", W)
    _ordenes_pago = q(f"SELECT total, forma_pago, forma_pago2, monto_pago2 FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', w)}", W)
    pago_map_mesas = {}
    for _o in _ordenes_pago:
        _fp1 = _o["forma_pago"] or "efectivo"
        _mp2 = float(_o["monto_pago2"] or 0)
        _mp1 = float(_o["total"] or 0) - _mp2
        pago_map_mesas[_fp1] = pago_map_mesas.get(_fp1, 0) + _mp1
        if _o["forma_pago2"] and _mp2 > 0:
            _fp2 = _o["forma_pago2"]
            pago_map_mesas[_fp2] = pago_map_mesas.get(_fp2, 0) + _mp2
    por_pago = [{"forma_pago": k, "total": v} for k, v in pago_map_mesas.items()]
    por_pago_del = q(f"SELECT forma_pago, COALESCE(SUM(total),0) AS total FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)} GROUP BY forma_pago", W)
    gastos     = qone(f"SELECT COALESCE(SUM(monto),0) AS tot FROM gastos WHERE {_sql_en('created_at', w)}", W)
    detalle    = _etiquetar_mesas(q(f"""SELECT o.id,m.nombre AS mesa,o.cerrada_at,o.total,o.forma_pago,o.forma_pago2,o.monto_pago2,o.descuento,o.descuento_pct AS _dpct,
                   {_SQL_COLS_PARCIAL}
                   FROM ordenes o JOIN mesas m ON m.id=o.mesa_id
                   WHERE o.estado='pagada' AND {_sql_en('o.cerrada_at', w)} ORDER BY o.cerrada_at""", W))
    # Parciales: si la mesa original sigue abierta (Caja muestra «Anular» solo en ese caso)
    _origs = {d["parcial_de"] for d in detalle if d["parcial_de"] is not None}
    if _origs:
        _abiertas = {r[0] for r in q(f"SELECT id FROM ordenes WHERE estado='abierta' AND id IN ({','.join('?' * len(_origs))})", tuple(_origs))}
        for d in detalle:
            if d["parcial_de"] is not None:
                d["parcial_abierta"] = d["parcial_de"] in _abiertas
    detalle_del = q(f"""SELECT id, nombre AS mesa, entregado_at AS cerrada_at, total, forma_pago, hora_entrega, 0 AS descuento, 1 AS es_delivery
                   FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)} ORDER BY entregado_at""", W)
    bar_medio = _barra_por_medio(w)
    total_bar = sum(bar_medio.values())
    # total_ventas = mesas + barra + delivery (como el cierre)
    tv = float(ventas["tot"] or 0) + float(ventas_del["tot"] or 0) + total_bar
    tg = float(gastos["tot"] or 0)
    # Combinar por_forma_pago (mesas + delivery + barra)
    pago_map = {}
    for r in list(por_pago) + list(por_pago_del) + [{"forma_pago": k, "total": v} for k, v in bar_medio.items()]:
        k = r["forma_pago"] or "efectivo"
        pago_map[k] = pago_map.get(k, 0) + float(r["total"] or 0)
    combined_pago = [{"forma_pago": k, "total": v} for k, v in pago_map.items()]
    cierre = _cierre_vigente(fecha)
    return jsonify({"fecha":fecha, "ventana": info,
                    "cant_ordenes": int(ventas["cnt"] or 0) + int(ventas_del["cnt"] or 0),
                    "total_ventas": tv, "por_forma_pago": combined_pago,
                    "total_bar": total_bar, "bar_por_medio": bar_medio,
                    "total_gastos": tg, "diferencia": tv - tg,
                    "detalle": rows_to_list(detalle),
                    "parciales_anulados": _parciales_anulados(w),
                    "detalle_delivery": rows_to_list(detalle_del),
                    "cierre": cierre})

# ─── CIERRE AUTOMATICO POR CORTE ─────────────────────────────────────────────
# Evaluacion perezosa (sin hilos): al iniciar el servidor, al abrir la caja y en las
# pantallas de caja/cierre/reporte (y al entrar al sistema), si el turno abierto es de
# una jornada que ya termino, se cierra solo:
#   - La ventana termina en el CORTE (fin de la jornada de la apertura), no cuando se
#     detecta: lo cobrado despues del corte es de la jornada nueva.
#   - created_at = el corte (detectado_at = cuando se detecto). Usuario: el de la apertura.
#   - Efectivo pendiente de conteo (efectivo_no_contado=1, conteo_estado='pendiente').
#     Al proximo ingreso se ofrece cargar el conteo ("Conteo posterior": contado_tarde,
#     con usuario y hora) o "No se puede contar" (sin_contar). Se resuelve UNA vez.
#   - Mesas con consumo sin cobrar NO lo frenan: quedan abiertas, el aviso las informa y
#     su cobro va a la jornada en que se cobra.
CONTEO_ESTADOS = {"pendiente": "Pendiente de conteo", "contado_tarde": "Contado tarde", "sin_contar": "Sin contar"}

_MSG_CAJA_OCUPADA = "La caja está ocupada con otra operación: probá de nuevo"

def _auto_cierre(origen=""):
    """Cierra el turno abierto cuya jornada ya termino. Devuelve el id del cierre o None.
    Calculo e INSERT en UNA transaccion (BEGIN IMMEDIATE): un cobro concurrente queda
    adentro del calculo (confirmo antes) o se hace despues, con la hora de despues (ya
    es de la jornada nueva). Si la base esta ocupada, no hace nada (se reintenta al
    proximo pedido que lo evalue)."""
    with _CIERRE_LOCK:
        if not _turno_actual()[0]:
            return None
        res = {}
        try:
            with _tx():
                ap, c = _turno_actual()
                if not ap or c:
                    return None
                ahora = _ahora()
                tope = fin_jornada(ap["fecha"])
                if ahora <= tope:
                    return None
                calc = _calculo_cierre(ap, tope)
                pend = _mesas_con_consumo(ref=_corte_de(ap["fecha"]), abiertas_hasta=_ts(tope))
                aviso = ""
                if pend:
                    n = len(pend)
                    aviso = (f"Quedaron {n} mesa{'s' if n != 1 else ''} abierta{'s' if n != 1 else ''} "
                             f"({_fmt_plata(sum(m['importe'] for m in pend))}, la más antigua de hace "
                             f"{_hace(pend[0]['minutos'])}) y pasa{'n' if n != 1 else ''} al turno siguiente")
                cid = insert("""INSERT INTO cierres_caja (usuario_id,fecha,total_ventas,total_gastos,efectivo,tarjeta,
                                    transferencia,diferencia,observaciones,created_at,efectivo_esperado,ventana_desde,
                                    ventana_hasta,fondo_inicial,version_calculo,efectivo_no_contado,cierre_automatico,
                                    conteo_estado,detectado_at,aviso)
                                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,1,'pendiente',?,?)""",
                             (ap["usuario_id"], calc["fecha"], calc["total_ventas"], calc["gastos"], 0,
                              calc["cobrado"].get("tarjeta", 0), calc["cobrado"].get("transferencia", 0), 0, "",
                              _ts(tope), calc["efectivo_esperado"], calc["desde"], calc["hasta"], calc["fondo_inicial"],
                              CIERRE_VERSION_CALCULO, _ts(ahora), aviso))
                log_action("Cierre automático",
                           f"Turno {calc['fecha']} cerrado por la hora de corte (hasta las {_txt_corte(ap['fecha'])}; detectado "
                           f"{ahora.strftime('%d/%m %H:%M')}{', ' + origen if origen else ''}) — ventas {_fmt_plata(calc['total_ventas'])}"
                           f" — efectivo esperado {_fmt_plata(calc['efectivo_esperado'])}, pendiente de conteo"
                           + (f" — {aviso}" if aviso else ""), nombre="Sistema", color="")
                res["cid"] = cid
        except sqlite3.OperationalError as ex:
            if _base_ocupada(ex):
                return None
            raise
    hacer_respaldo_async("cierre")
    return res["cid"]

def auto_cierre_al_iniciar():
    """Al arrancar el servidor (fuera de un pedido): cierre automatico si corresponde."""
    try:
        with app.app_context():
            return _auto_cierre("al iniciar el servidor")
    except Exception as ex:
        print(f"[cierre automatico] {ex}")
        return None

def _conteos_pendientes():
    """Cierres automaticos vigentes con el efectivo pendiente de conteo (mas viejo primero)."""
    filas = rows_to_list(q("""SELECT id, fecha, created_at, detectado_at, efectivo_esperado, fondo_inicial,
                                     total_ventas, ventana_desde, ventana_hasta, aviso
                              FROM cierres_caja WHERE conteo_estado='pendiente' AND reabierta=0 ORDER BY id"""))
    for f in filas:
        f["corte_txt"] = _txt_corte(f["fecha"])
    return filas

_PANTALLAS_AUTO_CIERRE = {"caja", "reporte", "inicio"}

@app.post("/api/cierre/<int:cid>/conteo")
@auth_required
def conteo_posterior(cid):
    """Resuelve el efectivo de un cierre automatico pendiente, UNA sola vez:
    {efectivo, confirmar_diferencia} -> Contado tarde (mismo flujo de diferencia que el
    cierre: 409 requiere=diferencia), o {no_se_puede_contar: true} -> Sin contar."""
    if g.user["rol"] not in ("caja","admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    d = request.get_json(silent=True) or {}
    no_se_puede = d.get("no_se_puede_contar") is True
    contado = 0.0
    if not no_se_puede:
        raw = d.get("efectivo")
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            return jsonify({"error": "Cargá el efectivo contado o elegí 'No se puede contar'"}), 400
        try:
            contado = float(raw)
        except (TypeError, ValueError):
            return jsonify({"error": "Efectivo contado inválido"}), 400
        if contado < 0:
            return jsonify({"error": "El efectivo contado no puede ser negativo"}), 400
    quien = g.user.get("nombre", "")
    with _CIERRE_LOCK:
        c = row_to_dict(qone("SELECT * FROM cierres_caja WHERE id=?", (cid,)))
        if not c:
            return jsonify({"error": "Cierre no encontrado"}), 404
        if c.get("conteo_estado") != "pendiente":
            ya = CONTEO_ESTADOS.get(c.get("conteo_estado") or "", "no es un cierre automático pendiente")
            return jsonify({"error": f"Este cierre ya no está pendiente de conteo ({ya}): se resuelve una sola vez."}), 409
        ahora = _ts(_ahora())
        if no_se_puede:
            q("UPDATE cierres_caja SET conteo_estado='sin_contar', conteo_por=?, conteo_at=? WHERE id=?", (quien, ahora, cid))
            dif = None
        else:
            esperado = float(c["efectivo_esperado"] or 0)
            dif = round(contado - esperado, 2)
            if abs(dif) >= 0.005:
                conf = d.get("confirmar_diferencia")
                try:
                    ok = conf is not None and round(float(conf), 2) == dif
                except (TypeError, ValueError):
                    ok = False
                if not ok:
                    tipo = "faltante" if dif < 0 else "sobrante"
                    msg = (f"Falta efectivo: {_fmt_plata(abs(dif))}." if dif < 0 else f"Sobra efectivo: {_fmt_plata(dif)}.") + \
                          f" Esperado {_fmt_plata(esperado)}, contado {_fmt_plata(contado)}."
                    return jsonify({"requiere": "diferencia", "tipo": tipo, "diferencia": dif, "efectivo_contado": round(contado, 2),
                                    "calculo": {"fondo_inicial": c["fondo_inicial"], "efectivo_esperado": esperado,
                                                "desde": c["ventana_desde"], "hasta": c["ventana_hasta"]},
                                    "error": msg}), 409
            q("""UPDATE cierres_caja SET efectivo=?, diferencia=?, efectivo_no_contado=0, conteo_estado='contado_tarde',
                 conteo_por=?, conteo_at=? WHERE id=?""", (round(contado, 2), dif, quien, ahora, cid))
    if no_se_puede:
        log_action("Cierre sin contar", f"Cierre automático #{cid} de la jornada {c['fecha']}: no se puede contar el "
                                        f"efectivo (esperado {_fmt_plata(c['efectivo_esperado'] or 0)}) — queda Sin contar")
        return jsonify({"ok": True, "conteo_estado": "sin_contar"})
    det = "sin diferencia" if dif == 0 else ("faltante " if dif < 0 else "sobrante ") + _fmt_plata(abs(dif))
    log_action("Conteo posterior", f"Cierre automático #{cid} de la jornada {c['fecha']}: contado {_fmt_plata(contado)}, "
                                   f"esperado {_fmt_plata(c['efectivo_esperado'] or 0)} — {det}")
    return jsonify({"ok": True, "conteo_estado": "contado_tarde", "diferencia": dif})

@app.get("/api/caja/estado")
@auth_required
def caja_estado():
    if request.args.get("pantalla") in _PANTALLAS_AUTO_CIERRE:
        _auto_cierre(f"pantalla {request.args.get('pantalla')}")
    est = _estado_caja()
    if g.user.get("rol") == "mesero":
        return jsonify(_estado_caja_mesero(est))
    est["conteos_pendientes"] = _conteos_pendientes()
    est["cierre"] = _con_reaperturas(est["cierre"])
    if g.user.get("rol") == "caja" and _cats_cajero():
        est["cajero_productos"] = True         # muestra Productos en su menú; sin permisos, no viaja
    return jsonify(est)

def _estado_caja_mesero(est):
    """Lo que la pantalla del mozo usa del estado de caja, sin importes ni quien abrio:
    abierta, sin_apertura, jornada, corte, jornada_sin_cerrar (una fecha) y, de cierre,
    turno y turno_vencido, solo la jornada. Sin conteos pendientes (son de caja)."""
    solo_fecha = lambda x: {"fecha": x["fecha"]} if x else None
    cierre = {"cerrada": True, "fecha": est["cierre"]["fecha"]} if est["cierre"] else None
    return {"abierta": est["abierta"], "sin_apertura": est["sin_apertura"], "jornada": est["jornada"],
            "corte": est["corte"], "jornada_sin_cerrar": est["jornada_sin_cerrar"], "cierre": cierre,
            "turno": solo_fecha(est["turno"]), "turno_vencido": solo_fecha(est["turno_vencido"]),
            "conteos_pendientes": []}

@app.post("/api/caja/abrir")
@auth_required
def abrir_caja():
    if g.user["rol"] not in ("caja","admin","owner"):
        return jsonify({"error":"Sin permiso"}), 403
    _auto_cierre("al abrir la caja")
    est = _estado_caja()
    if est["cierre"]:
        # Un solo cierre vigente por turno: el turno de hoy ya se cerro; para seguir
        # operando hay que reabrir ese cierre.
        return jsonify({"error": "La caja de hoy ya fue cerrada. Reabrí el cierre para seguir operando.",
                        "cierre_id": est["cierre"]["id"]}), 409
    body = request.json or {}
    if est["abierta"] and not est["turno_vencido"]:
        return jsonify({"error": "La caja ya está abierta"}), 409
    if est["turno_vencido"] and body.get("dejar_sin_cerrar") is not True:
        j = est["turno_vencido"]["fecha"]
        return jsonify({"requiere": "jornada_sin_cerrar", "jornada": j,
                        "error": f"La jornada del {j[8:10]}/{j[5:7]} quedó sin cerrar. Cerrala primero, "
                                 f"o confirmá que querés abrir el turno de hoy dejándola sin cierre."}), 409
    try:
        fondo = float(body.get("fondo_inicial") or 0)
    except (TypeError, ValueError):
        return jsonify({"error": "Fondo inicial inválido"}), 400
    if fondo < 0:
        return jsonify({"error": "El fondo inicial no puede ser negativo"}), 400
    ahora = _ahora()
    q("INSERT INTO aperturas_caja (usuario_id, fecha, created_at, fondo_inicial) VALUES (?,?,?,?)",
      (g.user["id"], jornada_de(ahora).isoformat(), _ts(ahora), fondo))
    if est["turno_vencido"]:
        log_action("Jornada sin cerrar", f"Jornada {est['turno_vencido']['fecha']} quedó sin cierre")
    log_action("Apertura de caja", "Turno abierto" + (f" — fondo inicial {_fmt_plata(fondo)}" if fondo else ""))
    return jsonify({"ok": True, "conteos_pendientes": _conteos_pendientes()})

@app.get("/api/cierre/mesas-abiertas")
@auth_required
def cierre_mesas_abiertas():
    """Mesas con consumo sin cobrar (bloquean el cierre manual)."""
    if g.user["rol"] not in ("caja","admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    return jsonify(_mesas_con_consumo())

def _muestra_esperado(cfg):
    """config cierre_mostrar_esperado (1.0.21): con «1» el efectivo esperado se ve en la pantalla del cierre
    (caja, admin y owner por igual) y sale en su impreso. Ausente o «0»: el cierre es a ciegas."""
    return str(cfg.get("cierre_mostrar_esperado") or "").strip() == "1"

@app.get("/api/cierre/previo")
@auth_required
def cierre_previo():
    """Lo que el sistema sabe del turno abierto (para autocompletar el cierre)."""
    if g.user["rol"] not in ("caja","admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    _auto_cierre("pantalla de cierre")
    est = _estado_caja()
    if not _turno_a_cerrar(est):
        return jsonify({"error": "No hay un turno abierto"}), 409
    r = {**_calculo_cierre(_turno_a_cerrar(est), _ahora()), "deliveries_pendientes": _deliveries_pendientes()}
    if _muestra_esperado(get_config_dict()):
        r["mostrar_esperado"] = True               # solo prendida: apagada, la respuesta es la de siempre
    return jsonify(r)

@app.post("/api/cierre")
@auth_required
def cierre_caja():
    """Cierre del turno abierto (calculo v2).
    Cuerpo: efectivo (lo contado), no_conte (true = se cierra sin contar el efectivo),
    confirmar_diferencia (el monto de diferencia que el usuario vio y acepto),
    observaciones. tarjeta/transferencia del cuerpo se ignoran: los calcula el sistema.
    409 requiere="efectivo": efectivo vacio sin no_conte.
    409 requiere="diferencia": diferencia != 0 y confirmar_diferencia no coincide
        (si entro otro cobro, el monto cambio y se vuelve a preguntar)."""
    if g.user["rol"] not in ("caja","admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    # Mesas con consumo sin cobrar: no se cierra (las abiertas sin productos se ignoran).
    pend = _mesas_con_consumo()
    if pend:
        n = len(pend)
        return jsonify({"requiere": "mesas_abiertas", "mesas": pend,
                        "error": f"Hay {n} mesa{'s' if n != 1 else ''} con consumo sin cobrar "
                                 f"({_fmt_plata(sum(m['importe'] for m in pend))}): "
                                 f"{', '.join(m['mesa'] for m in pend)}. Cobralas o anulalas con motivo."}), 409
    d = request.json or {}
    raw = d.get("efectivo")
    vacio = raw is None or (isinstance(raw, str) and not raw.strip())
    no_conte = d.get("no_conte") is True
    contado = 0.0
    if not vacio:
        try:
            contado = float(raw)
        except (TypeError, ValueError):
            return jsonify({"error": "Efectivo contado inválido"}), 400
        if contado < 0:
            return jsonify({"error": "El efectivo contado no puede ser negativo"}), 400
    obs = (d.get("observaciones") or "").strip()
    # Calculo, controles e INSERT en UNA transaccion (BEGIN IMMEDIATE): un cobro total o
    # parcial concurrente confirma antes (entra en el calculo) o espera y despues ve el
    # cierre vigente (403). Nunca queda afuera de los dos. _CIERRE_LOCK sigue evitando
    # dos cierres a la vez desde este proceso.
    def hacer(db):
        pend = _mesas_con_consumo()
        if pend:
            n = len(pend)
            raise _Rechazo(f"Hay {n} mesa{'s' if n != 1 else ''} con consumo sin cobrar "
                           f"({_fmt_plata(sum(m['importe'] for m in pend))}): "
                           f"{', '.join(m['mesa'] for m in pend)}. Cobralas o anulalas con motivo.", 409,
                           requiere="mesas_abiertas", mesas=pend)
        est = _estado_caja()
        if not _turno_a_cerrar(est):
            raise _Rechazo("No hay un turno abierto para cerrar", 409)
        ahora = _ahora()
        calc  = _calculo_cierre(_turno_a_cerrar(est), ahora)
        esperado = calc["efectivo_esperado"]
        if vacio and not no_conte:
            raise _Rechazo("Falta el efectivo contado. Cargalo o confirmá que no lo contaste.", 409,
                           requiere="efectivo", calculo=calc)
        if vacio:
            dif = 0.0
        else:
            dif = round(contado - esperado, 2)
            if abs(dif) >= 0.005:
                conf = d.get("confirmar_diferencia")
                try:
                    ok = conf is not None and round(float(conf), 2) == dif
                except (TypeError, ValueError):
                    ok = False
                if not ok:
                    tipo = "faltante" if dif < 0 else "sobrante"
                    msg = (f"Falta efectivo: {_fmt_plata(abs(dif))}." if dif < 0 else f"Sobra efectivo: {_fmt_plata(dif)}.") + \
                          f" Esperado {_fmt_plata(esperado)}, contado {_fmt_plata(contado)}."
                    raise _Rechazo(msg, 409, requiere="diferencia", tipo=tipo, diferencia=dif,
                                   efectivo_contado=round(contado, 2), calculo=calc)
        # Sin contar: efectivo_no_contado=1. diferencia queda en 0 solo porque la columna
        # es NOT NULL; las pantallas muestran "Sin contar" y no la diferencia.
        uid = insert("""INSERT INTO cierres_caja (usuario_id,fecha,total_ventas,total_gastos,efectivo,tarjeta,
                            transferencia,diferencia,observaciones,created_at,efectivo_esperado,ventana_desde,
                            ventana_hasta,fondo_inicial,version_calculo,efectivo_no_contado)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                     (g.user["id"], calc["fecha"], calc["total_ventas"], calc["gastos"], round(contado, 2),
                      calc["cobrado"].get("tarjeta", 0), calc["cobrado"].get("transferencia", 0), dif, obs,
                      _ts(ahora), esperado, calc["desde"], calc["hasta"], calc["fondo_inicial"], CIERRE_VERSION_CALCULO,
                      1 if vacio else 0))
        det = "efectivo no contado" if vacio else (
            "sin diferencia" if dif == 0 else ("faltante " if dif < 0 else "sobrante ") + _fmt_plata(abs(dif)))
        log_action("Cerró caja", f"Turno {calc['fecha']} — ventas {_fmt_plata(calc['total_ventas'])} — {det}")
        return {"id": uid, "total_ventas": calc["total_ventas"], "total_gastos": calc["gastos"],
                "diferencia": dif, "efectivo_esperado": esperado, "no_contado": vacio, "calculo": calc}
    with _CIERRE_LOCK:                     # dos pestañas cerrando a la vez: un solo cierre
        r = _en_tx(lambda db: jsonify(hacer(db)), ocupada=_MSG_CAJA_OCUPADA)
    if isinstance(r, tuple):               # rechazo (409/...) o base ocupada
        return r
    out = r.get_json()
    # Respaldo de la base con el cierre ya confirmado (COMMIT hecho). En otro hilo: no
    # demora la respuesta y nunca levanta excepciones.
    hacer_respaldo_async("cierre")
    return jsonify({"id": out["id"], "deliveries_pendientes": _deliveries_pendientes(),
                    "total_ventas": out["total_ventas"], "total_gastos": out["total_gastos"],
                    "diferencia": out["diferencia"], "efectivo_esperado": out["efectivo_esperado"],
                    "no_contado": out["no_contado"], "calculo": out["calculo"]})

@app.delete("/api/cierre/<int:cid>")
@auth_required
def reabrir_caja(cid):
    # Cualquier usuario con acceso a la pantalla Caja (los mismos roles que cierran).
    if g.user["rol"] not in ("admin","caja","owner"): return jsonify({"error":"Sin permiso para reabrir la caja"}), 403
    motivo = str((request.get_json(silent=True) or {}).get("motivo") or "").strip()[:300]
    with _CIERRE_LOCK:
        c = row_to_dict(qone("SELECT * FROM cierres_caja WHERE id=?", (cid,)))
        if not c:
            return jsonify({"error": "Cierre no encontrado"}), 404
        if c["reabierta"]:
            return jsonify({"error": "Ese cierre ya fue reabierto (quedó Reemplazado)."}), 409
        j = c["fecha"]; jtxt = f"{j[8:10]}/{j[5:7]}"
        if qone("SELECT id FROM aperturas_caja WHERE julianday(created_at) > julianday(?) LIMIT 1", (c["created_at"],)):
            return jsonify({"error": f"No se puede reabrir: después de este cierre ya se abrió otro turno. "
                                     f"El cierre de la jornada del {jtxt} queda como está."}), 409
        ahora = _ahora()
        if jornada_de(ahora).isoformat() != j:
            corte = str(_jornada_corte())[:-3].zfill(5)
            return jsonify({"error": f"No se puede reabrir: la jornada del {jtxt} ya terminó (corte {corte}). "
                                     f"Lo cobrado ahora es de la jornada nueva: abrí el turno de hoy."}), 409
        q("UPDATE cierres_caja SET reabierta=1, reabierto_at=?, reabierto_por=?, reabierto_motivo=? WHERE id=?",
          (_ts(ahora), g.user.get("nombre", ""), motivo, cid))
    det = "sin contar" if c.get("efectivo_no_contado") else (
        f"efectivo contado {_fmt_plata(c['efectivo'] or 0)}, diferencia {_fmt_plata(c['diferencia'] or 0)}")
    log_action("Reabrió caja", f"Cierre #{cid} de la jornada {j} (cerrado {str(c['created_at'])[11:16]}, {det}) "
                               f"queda Reemplazado" + (f" — motivo: {motivo}" if motivo else ""))
    return jsonify({"ok": True, "veces_reabierto": _veces_reabierto(j)})

@app.get("/api/cierres")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def get_cierres():
    return jsonify(rows_to_list(q("SELECT cc.*,u.nombre FROM cierres_caja cc JOIN usuarios u ON u.id=cc.usuario_id ORDER BY cc.fecha DESC LIMIT 30")))

@app.get("/api/cierres/historial")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def get_cierres_historial():
    _auto_cierre("historial de cierres")
    hoy   = jornada_de(_ahora()).isoformat()
    desde = _jornada_arg(request.args.get("desde"), hoy[:8] + "01")
    hasta = _jornada_arg(request.args.get("hasta"), hoy)
    cierres = rows_to_list(q("""
        SELECT cc.*, u.nombre AS cajero
        FROM cierres_caja cc
        LEFT JOIN usuarios u ON u.id = cc.usuario_id
        WHERE cc.fecha BETWEEN ? AND ?
        ORDER BY cc.fecha DESC, cc.id DESC
    """, (desde, hasta)))
    for c in cierres:
        f = c["fecha"]
        c["veces_reabierto"] = 0 if c["reabierta"] else _veces_reabierto(f)
        c["corte_txt"] = _txt_corte(f)
        if c.get("cierre_automatico"):
            c["cajero"] = "Automático"
        wj = ventana_jornadas(f)
        # Vigente: subtotales de la JORNADA (suman su total_ventas). Reemplazado: los de
        # SU ventana, lo que ese cierre contaba cuando se hizo.
        w = _ventana_de_cierre(c) if c["reabierta"] else wj; W = _sql_args(w)
        c["subtotales_de"] = "ventana" if c["reabierta"] else "jornada"
        c["sub_mesas"]    = float(qone(f"SELECT COALESCE(SUM(total),0) FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', w)}", W)[0] or 0)
        c["sub_bar"]      = float(qone(f"SELECT COALESCE(SUM(precio),0) FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)}", W)[0] or 0)
        c["sub_delivery"] = float(qone(f"SELECT COALESCE(SUM(total),0) FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}", W)[0] or 0)
        c["sub_gastos"]   = float(qone(f"SELECT COALESCE(SUM(monto),0) FROM gastos WHERE {_sql_en('created_at', w)}", W)[0] or 0)
        # "Editar pago" de una venta de esta jornada hecho despues de este cierre
        c["modificado_despues_cierre"] = bool(qone(
            f"SELECT 1 FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', wj)} "
            f"AND pago_modificado_at IS NOT NULL AND julianday(pago_modificado_at) > julianday(?) LIMIT 1",
            _sql_args(wj) + (c["created_at"],)))
        c["fichas_anuladas"] = _fichas_anuladas(wj)          # de la jornada (no suman)
        c["mesas_anuladas"]  = _mesas_anuladas(wj)
        c["parciales_anulados"] = _parciales_anulados(wj)
        c["deliveries_cancelados"] = _deliveries_cancelados(wj)
    return jsonify(cierres)

@app.get("/api/reporte")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def get_reporte():
    # desde/hasta (o ?fecha=) son JORNADAS (ver jornada_de); por defecto la jornada actual del servidor
    desde = _jornada_arg(request.args.get("desde") or request.args.get("fecha"))
    hasta = _jornada_arg(request.args.get("hasta"), desde)
    w = ventana_jornadas(desde, hasta); W = _sql_args(w)
    mesas = _etiquetar_mesas(q(f"""SELECT o.id, m.nombre AS mesa, o.cerrada_at, o.total,
                              o.forma_pago, o.forma_pago2, o.monto_pago2, o.descuento, o.descuento_pct AS _dpct, {_SQL_COLS_PARCIAL}
               FROM ordenes o JOIN mesas m ON m.id=o.mesa_id
               WHERE o.estado='pagada' AND {_sql_en('o.cerrada_at', w)}
               ORDER BY o.cerrada_at""", W))
    # Ticket promedio POR VISITA: una mesa con parciales es una sola visita (D7)
    vis = qone(f"""SELECT COUNT(DISTINCT COALESCE(parcial_de, id)) AS v, COUNT(parcial_de) AS p
               FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', w)}""", W)
    bar = rows_to_list(q(f"""SELECT producto_nombre, COUNT(*) AS qty, SUM(precio) AS subtotal,
               ROUND(SUM(precio)*1.0/COUNT(*),2) AS precio_prom
               FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)}
               GROUP BY producto_nombre ORDER BY qty DESC""", W))
    delivery = rows_to_list(q(f"""SELECT id, nombre, total, forma_pago, hora_entrega, entregado_at
               FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}
               ORDER BY entregado_at""", W))
    total_gastos   = float((qone(f"SELECT COALESCE(SUM(monto),0) FROM gastos WHERE {_sql_en('created_at', w)}", W) or [0])[0])
    total_mesas    = sum(float(m["total"]    or 0) for m in mesas)
    total_bar      = sum(float(b["subtotal"] or 0) for b in bar)
    total_delivery = sum(float(d["total"]    or 0) for d in delivery)

    # ── Por forma de pago (mesas con split + delivery) ──────────
    fp_map = {}
    for m in mesas:
        mp2 = float(m["monto_pago2"] or 0)
        fp1 = (m["forma_pago"] or "efectivo").lower()
        fp_map[fp1] = fp_map.get(fp1, 0) + float(m["total"] or 0) - mp2
        if m["forma_pago2"] and mp2 > 0:
            fp2 = m["forma_pago2"].lower()
            fp_map[fp2] = fp_map.get(fp2, 0) + mp2
    for d in delivery:
        fp = (d["forma_pago"] or "efectivo").lower()
        fp_map[fp] = fp_map.get(fp, 0) + float(d["total"] or 0)
    bar_por_medio = _barra_por_medio(w)
    for fp, v in bar_por_medio.items():
        fp_map[fp] = fp_map.get(fp, 0) + v
    order_fp = ["efectivo", "tarjeta", "transferencia", "qr"]
    por_forma_pago = [{"forma_pago": k, "monto": round(fp_map.pop(k), 2)}
                      for k in order_fp if k in fp_map]
    por_forma_pago += [{"forma_pago": k, "monto": round(v, 2)} for k, v in sorted(fp_map.items())]

    # ── Ventas por día ──────────────────────────────────────────
    dias_mesas_q = rows_to_list(q(f"""SELECT {_sql_jornada('cerrada_at')} as fecha,
               SUM(total) as mesas, COUNT(*) as cant
               FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', w)}
               GROUP BY 1""", W))
    dias_bar_q   = rows_to_list(q(f"""SELECT {_sql_jornada('created_at')} AS fecha, SUM(precio) as bar_tot
               FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)}
               GROUP BY 1""", W))
    dias_del_q   = rows_to_list(q(f"""SELECT {_sql_jornada('entregado_at')} as fecha, SUM(total) as del_tot
               FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}
               GROUP BY 1""", W))
    dias_map = {}
    for r in dias_mesas_q:
        dias_map.setdefault(r["fecha"], {})["mesas"] = float(r["mesas"] or 0)
        dias_map[r["fecha"]]["cant"] = int(r["cant"] or 0)
    for r in dias_bar_q:
        dias_map.setdefault(r["fecha"], {})["bar"] = float(r["bar_tot"] or 0)
    for r in dias_del_q:
        dias_map.setdefault(r["fecha"], {})["delivery"] = float(r["del_tot"] or 0)
    por_dia = []
    for fd in sorted(dias_map.keys()):
        dv = dias_map[fd]
        m_v = dv.get("mesas", 0); b_v = dv.get("bar", 0); d_v = dv.get("delivery", 0)
        por_dia.append({"fecha": fd, "mesas": m_v, "bar": b_v, "delivery": d_v,
                        "total": m_v + b_v + d_v, "cant": dv.get("cant", 0)})

    # ── Top 10 productos más vendidos (mesas + barra) ───────────
    # Agrupa por producto_id (todos sus formatos juntos, con desglose); las filas sin
    # producto_id caen al nombre. Nombre mostrado: el del producto en la venta mas
    # reciente, sin el formato. Delivery no suma aca (como antes).
    top_mesas_q = rows_to_list(q(f"""SELECT oi.producto_id, oi.nombre_snapshot AS nombre, oi.presentacion_nombre AS pres,
               SUM(oi.cantidad) AS qty, SUM(oi.precio_snapshot * oi.cantidad) AS subtotal, MAX(oi.created_at) AS ult
               FROM orden_items oi JOIN ordenes o ON o.id = oi.orden_id
               WHERE o.estado='pagada' AND {_sql_en('o.cerrada_at', w)}
               GROUP BY oi.producto_id, oi.nombre_snapshot, oi.presentacion_nombre
               ORDER BY oi.nombre_snapshot""", W))
    top_bar_q   = rows_to_list(q(f"""SELECT producto_id, producto_nombre AS nombre, presentacion_nombre AS pres,
               COUNT(*) AS qty, SUM(precio) AS subtotal, MAX(created_at) AS ult
               FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)}
               GROUP BY producto_id, producto_nombre, presentacion_nombre
               ORDER BY producto_nombre""", W))
    top_map = {}
    for r in top_mesas_q + top_bar_q:
        base = r["nombre"]
        if r["pres"] and base.endswith(" – " + r["pres"]):
            base = base[:-len(" – " + r["pres"])]
        k = ("p", r["producto_id"]) if r["producto_id"] else ("n", base)
        t = top_map.setdefault(k, {"nombre": base, "qty": 0, "subtotal": 0.0, "_pres": {}, "_ult": ""})
        if str(r["ult"]) >= t["_ult"]:
            t["nombre"], t["_ult"] = base, str(r["ult"])
        t["qty"]      += int(r["qty"] or 0)
        t["subtotal"] += float(r["subtotal"] or 0)
        pn = r["pres"] or ""
        dp = t["_pres"].setdefault(pn, {"nombre": pn or "Sin formato", "qty": 0, "subtotal": 0.0})
        dp["qty"] += int(r["qty"] or 0); dp["subtotal"] += float(r["subtotal"] or 0)
    for t in top_map.values():
        ps = t.pop("_pres"); t.pop("_ult")
        # desglose solo si el producto se vendio en formatos
        t["formatos"] = (sorted(ps.values(), key=lambda x: -x["qty"]) if any(ps) else [])
    top_productos = sorted(top_map.values(), key=lambda x: x["qty"], reverse=True)[:10]

    # Cierre solo aplica a vista de un día exacto. Solo el vigente (reabierta=0):
    # con la caja reabierta no se muestra "Cierre registrado" ni su diferencia.
    cierre = None
    if desde == hasta:
        cierre = _con_reaperturas(_cierre_vigente(desde))
    return jsonify({"desde":desde, "hasta":hasta, "fecha":desde,
                    "mesas":mesas, "bar":bar, "delivery":delivery,
                    "total_mesas":total_mesas, "total_bar":total_bar,
                    "total_delivery":total_delivery, "total_gastos":total_gastos,
                    "total":total_mesas+total_bar+total_delivery, "cierre":cierre,
                    "por_forma_pago": por_forma_pago, "bar_por_medio": bar_por_medio,
                    "fichas_anuladas": _fichas_anuladas(w),        # del periodo (no suman)
                    "mesas_anuladas": _mesas_anuladas(w),
                    "parciales_anulados": _parciales_anulados(w),
                    "deliveries_cancelados": _deliveries_cancelados(w),   # (no suman)
                    "por_sector": _ventas_por_sector(w),
                    "por_dia": por_dia,
                    "visitas_mesas": int(vis["v"] or 0), "parciales_mesas": int(vis["p"] or 0),
                    "top_productos": top_productos})

# ─── ACTUALIZACIONES ─────────────────────────────────────────────────────────

# Repo público del que se descargan las actualizaciones. Desde 1.0.19 NO se usa la
# API de GitHub (api.github.com permite 60 consultas por hora por IP pública sin
# token, y muchos bares comparten la IP pública del proveedor). Se usan las páginas
# públicas, que no cuentan en ese límite:
#  - versión nueva: github.com/<repo>/releases/latest responde una redirección a
#    .../releases/tag/vX.Y.Z; se lee el Location SIN seguirla (1 pedido por consulta);
#  - descarga: github.com/<repo>/archive/refs/tags/vX.Y.Z.zip (redirige a codeload),
#    con la URL armada ACÁ a partir del tag validado (no viene del navegador);
#  - sumas: github.com/<repo>/releases/download/vX.Y.Z/SHA256SUMS, una suma por archivo
#    (asset que sube "Publicar version.ps1"); si el release no lo tiene, se sigue con
#    version.txt + compilación de app.py y queda registrado en restart_log.txt.
# Al ser público no hace falta token. Si el repo pasara a privado, todo esto dejaría
# de funcionar (cae en "No se pudo verificar") y queda la actualización a mano.
import urllib.parse as _urlparse_upd

_GITHUB_REPO = "DiegoCharry/comedorbar"
# CB_UPDATE_BASE: SOLO para pruebas, apunta a un GitHub simulado local. Sin la variable
# (siempre en los bares) se usa github.com.
_GITHUB_WEB = (os.environ.get("CB_UPDATE_BASE") or "https://github.com").rstrip("/")
_RE_TAG = _re_red.compile(r"^v\d{1,4}\.\d{1,4}\.\d{1,4}$")
_UPDATE_MAX_ZIP  = 40 * 1024 * 1024      # el zip de hoy pesa ~300 KB
_UPDATE_COOLDOWN = 60                    # s entre consultas reales a GitHub (resultado en memoria)
_UPDATE_UA       = {"User-Agent": "comedorbar-updater/2"}

# Archivos de código que se permiten actualizar (el resto se ignora)
_UPDATE_EXACT = {
    "app.py", "requirements.txt", "db/schema.sql", "public/index.html",
    "instalar.ps1", "exportar_datos.ps1", "importar_datos.ps1",
    "actualizar_codigo.bat", "_actualizar_codigo.ps1",
    "Habilitar acceso desde celulares.bat",
    # Lanzadores de instalacion/inicio. Nombre EXACTO como esta en git (la
    # comparacion distingue mayusculas aunque Windows no).
    "INSTALAR.bat", "INICIAR.bat",
}
_UPDATE_PREFIXES = ("public/css/", "public/js/")
# Nada de esto debería poder venir nunca en un ZIP de release legítimo (son
# archivos generados en runtime por el propio actualizador/restart, no
# versionados) — bloqueados igual como defensa en profundidad, para que el
# mecanismo de actualización nunca pueda pisar o extraer sus propios archivos
# de control aunque alguien los commitee por error o arme un ZIP malicioso.
_UPDATE_BLOCKED  = ("db/comedorbar", "db/comedor.db", "db/backups/",
                    "public/img/", "instance/", "_restart", "restart_log.txt",
                    "_update_staging/", ".update_in_progress", "backups/",
                    "pip_update_log.txt", "backup_log.txt", "server_log",
                    "publicar version.bat", "Publicar version.bat")

def _version_tupla(v):
    """(X, Y, Z) de un tag vX.Y.Z; None si no tiene ese formato."""
    v = str(v or "").strip()
    return tuple(int(x) for x in v[1:].split(".")) if _RE_TAG.match(v) else None

def _host_update_ok(url: str) -> bool:
    """Hosts a los que el actualizador se deja redirigir: los de GitHub, por https."""
    u = _urlparse_upd.urlparse(url)
    h = (u.hostname or "").lower()
    if os.environ.get("CB_UPDATE_BASE"):
        prueba = _urlparse_upd.urlparse(_GITHUB_WEB)
        if h == (prueba.hostname or "").lower() and u.scheme == prueba.scheme:
            return True
    return u.scheme == "https" and (h in ("github.com", "codeload.github.com")
                                    or h.endswith(".githubusercontent.com"))

def _version_local() -> str:
    vf = BASE_DIR / "version.txt"
    # utf-8-sig: "Publicar version.ps1" (Set-Content -Encoding utf8 en PS 5.1)
    # escribe version.txt con BOM; sin esto la versión local empezaría con U+FEFF
    # y nunca coincidiría con el tag del release.
    return vf.read_text(encoding="utf-8-sig").strip() if vf.exists() else "v0.0.0"

# ── HTTPS hacia GitHub ──────────────────────────────────────────────────────
# En un Windows recien instalado Python puede no encontrar la CA raiz de GitHub
# en el almacen de Windows (Windows baja las raices bajo demanda) y falla con
# "CERTIFICATE_VERIFY_FAILED unable to get local issuer certificate". En ese
# caso se reintenta UNA vez con el paquete de CAs de certifi. La verificacion
# de certificados y de hostname NUNCA se desactiva: con certifi el certificado
# tiene que seguir siendo valido (un cert vencido o autofirmado falla igual).
def _ssl_context(con_certifi: bool = False):
    """Contexto SSL con verificacion completa. con_certifi=True usa las CAs de
    certifi; devuelve None si certifi no esta instalado (import perezoso: la app
    arranca igual sin certifi, solo que sin el fallback)."""
    import ssl
    if not con_certifi:
        return ssl.create_default_context()
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return None

def _es_error_certificado(ex) -> bool:
    import ssl
    return (isinstance(ex, ssl.SSLCertVerificationError) or
            isinstance(getattr(ex, "reason", None), ssl.SSLCertVerificationError))

def _urlopen(req, timeout):
    """urlopen con el contexto por defecto y, solo si falla la verificacion del
    certificado, un reintento con las CAs de certifi. Si el reintento tambien
    falla (o no hay certifi) se propaga el error."""
    import urllib.request
    try:
        return urllib.request.urlopen(req, timeout=timeout, context=_ssl_context())
    except Exception as ex:
        if not _es_error_certificado(ex):
            raise
        ctx = _ssl_context(con_certifi=True)
        if ctx is None:
            raise
        return urllib.request.urlopen(req, timeout=timeout, context=ctx)

_MSG_ERROR_SSL = ("No se pudo verificar el certificado de GitHub. "
                  "Revisá la fecha y hora de la PC y la conexión.")

# ── Version en ejecucion vs version en disco ─────────────────────────────────
# version.txt se lee del disco en cada pedido; RUNNING_VERSION es la que tenia
# version.txt cuando ESTE proceso arranco. Si difieren, se aplico una
# actualizacion pero el servidor sigue corriendo el codigo viejo en memoria.
RUNNING_VERSION = _version_local()

@app.get("/api/version")
def api_version():
    # Publico (como /api/local-ip): lo usa el auxiliar de reinicio y el sondeo
    # de la UI mientras el servidor vuelve. Solo expone el numero de version.
    return jsonify({"running": RUNNING_VERSION, "disk": _version_local()})

# ── Reinicio del servidor ───────────────────────────────────────────────────
# Lo hace un proceso auxiliar de Python (_restarter.py), no PowerShell oculto:
# en una Windows limpia _restart.ps1 quedo en disco sin ejecutarse y el
# servidor siguio con el codigo viejo sin que nada lo registrara.
# El auxiliar se GENERA desde _RESTARTER_SRC (codigo del app.py que esta
# corriendo, que se sabe que funciona) y no importa app.py: asi puede hacer
# rollback aunque el app.py nuevo este roto.
_RESTART_LOG    = BASE_DIR / "restart_log.txt"
_RESTARTER      = BASE_DIR / "_restarter.py"
# Parametros, marcador y cancelacion llevan un nonce en el nombre
# (_restart_<nonce>.json/.started/.cancel): si un auxiliar anterior todavia esta
# terminando, su limpieza no puede borrar los archivos del reinicio siguiente.
_PIP_LOG        = BASE_DIR / "pip_update_log.txt"
_NO_WINDOW      = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)

_RESTARTER_SRC = r'''# _restarter.py - auxiliar de reinicio de Comedor & Bar.
# Lo GENERA app.py (update_apply y /api/restart) en cada reinicio a partir de
# _RESTARTER_SRC: no se versiona ni se edita a mano. Usa solo la biblioteca
# estandar y NO importa app.py, asi funciona aunque el app.py nuevo este roto.
#
# Uso:   pythonw.exe _restarter.py _restart_params.json
# Pasos: 1. log + marcador "auxiliar iniciado"  2. esperar que el servidor viejo
#        salga  3. liberar el puerto  4. lanzar el servidor nuevo  5. health-check
#        (20 x 2 s)  6. si falla y hay backup: rollback, relanzar, health-check.
import ctypes, json, os, shutil, subprocess, sys, time, traceback
import urllib.error, urllib.request
from datetime import datetime

BASE = os.path.dirname(os.path.abspath(__file__))
LOG  = os.path.join(BASE, "restart_log.txt")
OUT  = os.path.join(BASE, "_restart_stdout.tmp")
ERR  = os.path.join(BASE, "_restart_stderr.tmp")
SLOG = os.path.join(BASE, "server_log.txt")      # salida del servidor ya en marcha (sin consola)

DETACHED_PROCESS          = 0x00000008
CREATE_NEW_PROCESS_GROUP  = 0x00000200
CREATE_BREAKAWAY_FROM_JOB = 0x01000000
CREATE_NO_WINDOW          = 0x08000000

def log(msg):
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write("[%s] %s\n" % (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), msg))
    except Exception:
        pass

_k32 = ctypes.WinDLL("kernel32", use_last_error=True)
_k32.OpenProcess.restype  = ctypes.c_void_p
_k32.OpenProcess.argtypes = (ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32)
_k32.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
_k32.CloseHandle.argtypes = (ctypes.c_void_p,)

def pid_vivo(pid):
    h = _k32.OpenProcess(0x00100000 | 0x1000, False, int(pid))  # SYNCHRONIZE | QUERY_LIMITED
    if not h:
        return ctypes.get_last_error() != 87          # 87: el proceso no existe
    try:
        return _k32.WaitForSingleObject(h, 0) == 0x102  # WAIT_TIMEOUT: sigue vivo
    finally:
        _k32.CloseHandle(h)

def matar(pid):
    # Sin /T: este auxiliar es hijo del servidor viejo y /T lo mataria tambien.
    r = subprocess.run(["taskkill", "/F", "/PID", str(pid)], capture_output=True,
                       creationflags=CREATE_NO_WINDOW)
    return r.returncode == 0

def escuchando(port):
    """PIDs con un socket TCP en escucha en el puerto. Se reconoce la escucha
    por la direccion remota 0.0.0.0:0 / [::]:0, no por la palabra LISTENING
    (que cambia con el idioma de Windows)."""
    try:
        out = subprocess.run(["netstat", "-ano"], capture_output=True, text=True,
                             errors="replace", creationflags=CREATE_NO_WINDOW).stdout
    except Exception as ex:
        log("netstat fallo: %r" % ex)
        return set()
    pids = set()
    for linea in out.splitlines():
        p = linea.split()
        if (len(p) >= 5 and p[0] == "TCP" and p[1].endswith(":%d" % port)
                and p[2] in ("0.0.0.0:0", "[::]:0") and p[-1].isdigit() and p[-1] != "0"):
            pids.add(int(p[-1]))
    return pids

def liberar_puerto(port, seg=10):
    t0 = time.time()
    while True:
        pids = escuchando(port) - {os.getpid()}
        if not pids:
            return True
        if time.time() - t0 > seg:
            log("ERROR: el puerto %d sigue ocupado por %s" % (port, sorted(pids)))
            return False
        for p in pids:
            log("Puerto %d ocupado por pid %d: se termina" % (port, p))
            matar(p)
        time.sleep(0.5)

def lanzar(P):
    env = dict(os.environ)
    env["CB_PORT"] = str(P["port"])
    out, err = open(OUT, "wb"), open(ERR, "wb")
    kw = dict(cwd=BASE, stdin=subprocess.DEVNULL, stdout=out, stderr=err, env=env, close_fds=True)
    # Sin DETACHED_PROCESS: con el, Windows ignora CREATE_NO_WINDOW y el lanzador
    # del venv (.venv\Scripts\python.exe, que crea como hijo al python real) le da
    # a ese hijo una consola NUEVA y VISIBLE (cerrarla apaga el servidor). Con
    # CREATE_NO_WINDOW solo, el lanzador recibe una consola sin ventana y el hijo
    # la hereda, igual que con iniciar_oculto.vbs.
    flags = CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
    cmd = [P["server_python"], "app.py"]
    try:
        try:
            proc = subprocess.Popen(cmd, creationflags=flags | CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:
            proc = subprocess.Popen(cmd, creationflags=flags, **kw)
    finally:
        out.close()
        err.close()
    log("Servidor lanzado: pid %d (%s app.py, puerto %s)" % (proc.pid, P["server_python"], P["port"]))
    return proc

def responde(port):
    try:
        urllib.request.urlopen("http://127.0.0.1:%d/api/local-ip" % port, timeout=5).close()
        return True
    except urllib.error.HTTPError:
        return True                                   # cualquier respuesta HTTP sirve
    except Exception:
        return False

def version_en_ejecucion(port):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/version" % port, timeout=5) as r:
            return json.loads(r.read()).get("running", "?")
    except Exception as ex:
        return "? (%s)" % ex

def health(proc, port, intentos=20, espera=2):
    for i in range(1, intentos + 1):
        time.sleep(espera)
        if proc.poll() is not None:
            log("El servidor nuevo termino solo (codigo %s) en el intento %d" % (proc.returncode, i))
            return False
        if responde(port):
            time.sleep(1)
            if proc.poll() is not None:
                log("El puerto respondio pero el servidor nuevo termino (codigo %s)" % proc.returncode)
                return False
            log("Health-check OK en el intento %d/%d" % (i, intentos))
            return True
    log("Health-check: sin respuesta tras %d intentos de %d s" % (intentos, espera))
    return False

def volcar_salida():
    for nombre, ruta in (("stdout", OUT), ("stderr", ERR)):
        try:
            with open(ruta, encoding="utf-8", errors="replace") as f:
                txt = f.read()[-4000:]
            log("--- %s del servidor nuevo ---\n%s" % (nombre, txt.rstrip() or "(vacio)"))
        except Exception as ex:
            log("--- %s del servidor nuevo: no se pudo leer (%r)" % (nombre, ex))
    # Sin consola visible el servidor pasa su salida a server_log.txt justo antes de
    # atender: un fallo posterior a eso no esta en los .tmp sino aca. Cola de 50 lineas.
    try:
        with open(SLOG, encoding="utf-8", errors="replace") as f:
            cola = f.readlines()[-50:]
        log("--- ultimas %d lineas de server_log.txt ---\n%s" % (len(cola), "".join(cola).rstrip() or "(vacio)"))
    except FileNotFoundError:
        log("--- server_log.txt: no existe")
    except Exception as ex:
        log("--- server_log.txt: no se pudo leer (%r)" % (ex,))

def rollback(P):
    bk, ok, n = P["backup_dir"], True, 0
    for rel in list(P.get("actualizados", [])) + ["version.txt"]:
        src = os.path.join(bk, *rel.split("/"))
        dst = os.path.join(BASE, *rel.split("/"))
        try:
            if os.path.isfile(src):
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copy2(src, dst)
                n += 1
            elif os.path.exists(dst):
                os.remove(dst)        # archivo que trajo la actualizacion y antes no existia
                n += 1
        except Exception as ex:
            ok = False
            log("ERROR restaurando %s: %r" % (rel, ex))
    log("Rollback: %d archivos restaurados/quitados desde %s%s" % (n, bk, "" if ok else " (CON ERRORES)"))
    return ok

def limpiar(P):
    """Borra SOLO los archivos de este reinicio. El script se borra solo si no
    quedo otro reinicio pendiente (otro _restart_<nonce>.json)."""
    for ruta in (P.get("params_file"), P.get("marker")):
        try:
            if ruta and os.path.exists(ruta):
                os.remove(ruta)
        except Exception as ex:
            log("No se pudo borrar %s: %r" % (ruta, ex))
    otros = [f for f in os.listdir(BASE) if f.startswith("_restart_") and f.endswith(".json")]
    if not otros:
        try:
            os.remove(os.path.abspath(__file__))
        except Exception:
            pass

def main():
    log("=== Auxiliar de reinicio iniciado (pid %d, %s) ===" % (os.getpid(), sys.executable))
    try:
        with open(sys.argv[1], encoding="utf-8") as f:
            P = json.load(f)
    except Exception as ex:
        log("ERROR: no se pudieron leer los parametros (%r). No se hace nada." % ex)
        return 2
    try:
        with open(P["marker"], "w", encoding="utf-8") as f:
            f.write(P["nonce"])
    except Exception as ex:
        log("ERROR: no se pudo escribir el marcador (%r). No se hace nada." % ex)
        return 2
    log("auxiliar iniciado. Motivo: %s. Version en ejecucion: %s -> esperada: %s"
        % (P.get("motivo"), P.get("version_anterior"), P.get("version_nueva")))
    port, old = int(P["port"]), int(P["old_pid"])

    # 2. Esperar que el servidor viejo salga (se cierra solo al ver el marcador).
    t0 = time.time()
    while pid_vivo(old):
        if os.path.exists(P["cancel"]):
            log("CANCELADO: el servidor no vio el marcador a tiempo y sigue en marcha "
                "con la version anterior. No se reinicia nada.")
            limpiar(P)
            try:
                os.remove(P["cancel"])
            except Exception:
                pass
            return 3
        if time.time() - t0 > 20:
            log("El servidor viejo (pid %d) no salio en 20 s: se termina a la fuerza" % old)
            matar(old)
            time.sleep(1)
            break
        time.sleep(0.25)
    log("Servidor viejo (pid %d) terminado" % old)

    # 3-5. Liberar el puerto, lanzar el nuevo y verificar.
    liberar_puerto(port)
    proc = lanzar(P)
    if health(proc, port):
        log("=== REINICIO OK. Version en ejecucion: %s ===" % version_en_ejecucion(port))
        limpiar(P)
        return 0

    log("=== El servidor nuevo NO arranco ===")
    volcar_salida()
    if proc.poll() is None:
        matar(proc.pid)
    liberar_puerto(port)
    bk = P.get("backup_dir")
    if not bk:
        log("=== SISTEMA CAIDO: reinicio sin actualizacion, no hay version anterior para "
            "restaurar. Revisar este log y abrir el sistema con INICIAR.bat. ===")
        return 1

    # 6. Rollback.
    log("Iniciando ROLLBACK desde %s" % bk)
    rollback(P)
    proc = lanzar(P)
    if health(proc, port):
        log("=== ROLLBACK APLICADO: el sistema volvio a la version %s. La actualizacion a %s "
            "NO quedo instalada. ===" % (version_en_ejecucion(port), P.get("version_nueva")))
        limpiar(P)
        return 4
    volcar_salida()
    log("=== SISTEMA CAIDO: tampoco arranco la version restaurada. Los archivos previos "
        "estan en %s. Revisar este log. ===" % bk)
    return 1

if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception:
        log("ERROR inesperado en el auxiliar:\n" + traceback.format_exc())
        sys.exit(9)
'''

def _update_log(msg: str):
    """Agrega una linea a restart_log.txt (log del actualizador). Nunca falla."""
    try:
        with open(_RESTART_LOG, "a", encoding="utf-8") as f:
            f.write(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] {msg}\n")
    except Exception:
        pass
    print(f"[update] {msg}")

def _venv_python(sin_ventana: bool = False) -> Path:
    scripts = BASE_DIR / ".venv" / "Scripts"
    if sin_ventana and (scripts / "pythonw.exe").exists():
        return scripts / "pythonw.exe"
    if (scripts / "python.exe").exists():
        return scripts / "python.exe"
    return Path(sys.executable)

def _rmtree_con_reintento(ruta: Path, que: str) -> bool:
    """Borra una carpeta reintentando (antivirus/indexador pueden tener archivos
    abiertos un momento). Si no se puede, lo deja registrado en el log."""
    ultimo = None
    for intento in range(1, 4):
        if not ruta.exists():
            return True
        try:
            shutil.rmtree(ruta)
            return True
        except Exception as ex:
            ultimo = ex
            time.sleep(0.5 * intento)
    if not ruta.exists():
        return True
    _update_log(f"AVISO: no se pudo borrar {que} ({ruta}) tras 3 intentos: {ultimo!r}")
    return False

def _pip_install(req: Path):
    """pip install -r <req> con el python del .venv. Devuelve (ok, detalle).
    Salida completa en pip_update_log.txt."""
    cmd = [str(_venv_python()), "-m", "pip", "install", "-r", str(req),
           "--disable-pip-version-check", "--no-input"]
    rc, salida = None, ""
    try:
        r = subprocess.run(cmd, cwd=BASE_DIR, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=600,
                           creationflags=_NO_WINDOW)
        rc, salida = r.returncode, (r.stdout or "") + (r.stderr or "")
        detalle = f"pip termino con codigo {rc}"
    except subprocess.TimeoutExpired:
        detalle = "pip no termino en 600 s"
    except Exception as ex:
        detalle = f"no se pudo ejecutar pip: {ex!r}"
    try:
        _PIP_LOG.write_text(f"{datetime.now().isoformat()}\n{' '.join(cmd)}\n{detalle}\n\n{salida}",
                            encoding="utf-8")
    except Exception:
        pass
    _update_log(f"pip install -r {req.name}: {detalle}")
    return rc == 0, detalle

def _lanzar_reinicio(motivo: str, backup_dir: Path = None, actualizados=(), version_nueva: str = "") -> bool:
    """Lanza el auxiliar de reinicio y espera hasta 10 s su marcador. Solo si lo
    ve programa la salida de ESTE proceso; si no, cancela el reinicio y el
    servidor sigue vivo. Devuelve True si el reinicio quedo en marcha."""
    import threading
    # Restos de reinicios viejos (auxiliar que nunca corrio, etc.): fuera.
    for viejo in BASE_DIR.glob("_restart_*"):
        try:
            if (viejo.suffix in (".json", ".started", ".cancel")
                    and time.time() - viejo.stat().st_mtime > 3600):
                viejo.unlink()
        except OSError:
            pass
    nonce   = secrets.token_hex(8)
    pfile   = BASE_DIR / f"_restart_{nonce}.json"
    marker  = BASE_DIR / f"_restart_{nonce}.started"
    cancel  = BASE_DIR / f"_restart_{nonce}.cancel"
    params = {
        "motivo": motivo, "nonce": nonce, "port": _PORT, "old_pid": os.getpid(),
        "server_python": str(_venv_python()),
        "marker": str(marker), "cancel": str(cancel), "params_file": str(pfile),
        "backup_dir": str(backup_dir) if backup_dir else None,
        "actualizados": list(actualizados),
        "version_anterior": RUNNING_VERSION, "version_nueva": version_nueva or _version_local(),
    }
    py = _venv_python(sin_ventana=True)
    try:
        _RESTARTER.write_text(_RESTARTER_SRC, encoding="utf-8")
        pfile.write_text(json.dumps(params, indent=1), encoding="utf-8")
        flags = (subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | _NO_WINDOW)
        kw = dict(cwd=BASE_DIR, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                  stderr=subprocess.DEVNULL, close_fds=True)
        cmd = [str(py), str(_RESTARTER), str(pfile)]
        try:   # fuera del Job del proceso padre si se puede (si no, sin breakaway)
            proc = subprocess.Popen(cmd, creationflags=flags | 0x01000000, **kw)
        except OSError:
            proc = subprocess.Popen(cmd, creationflags=flags, **kw)
    except Exception as ex:
        pfile.unlink(missing_ok=True)
        _update_log(f"ERROR: no se pudo lanzar el auxiliar de reinicio ({py}): {ex!r}. "
                    f"El servidor sigue en marcha con la version {RUNNING_VERSION}.")
        return False

    t0 = time.time()
    while time.time() - t0 < 10:
        try:
            if marker.read_text(encoding="utf-8").strip() == nonce:
                break
        except OSError:
            pass
        if proc.poll() is not None and not marker.exists():
            break   # el auxiliar ya termino sin escribir el marcador: no esperar mas
        time.sleep(0.2)
    try:
        confirmado = marker.read_text(encoding="utf-8").strip() == nonce
    except OSError:
        confirmado = False
    if not confirmado:
        # Si el auxiliar arranca tarde: sin parametros no hace nada, y si ya los
        # leyo, ve la cancelacion antes de tocar este servidor.
        try:
            cancel.write_text(nonce, encoding="utf-8")
            pfile.unlink(missing_ok=True)
        except Exception:
            pass
        _update_log(f"ERROR: el auxiliar de reinicio ({py}, pid {proc.pid}, codigo "
                    f"{proc.poll()}) no confirmo su inicio en 10 s. Reinicio cancelado: el "
                    f"servidor sigue en marcha con la version {RUNNING_VERSION}.")
        return False

    _update_log(f"Auxiliar de reinicio confirmado (pid {proc.pid}). Este servidor "
                f"(pid {os.getpid()}, {RUNNING_VERSION}) se cierra para dejar arrancar el nuevo.")
    threading.Thread(target=lambda: (time.sleep(1.0), os._exit(0)), daemon=True).start()
    return True

_MSG_SIN_REINICIO = ("Se actualizaron los archivos pero no se pudo iniciar el reinicio "
                     "automático. Reiniciá el sistema.")

@app.post("/api/restart")
@auth_required
def api_restart():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error": "Sin permiso"}), 403
    if _lanzar_reinicio("reinicio manual desde Configuracion"):
        return jsonify({"ok": True, "reiniciando": True})
    return jsonify({"error": "No se pudo iniciar el reinicio automático. Cerrá el sistema "
                             "y abrilo de nuevo con INICIAR.bat (detalle en restart_log.txt)."}), 503

_MSG_UPD = {
    "limite":   "No se pudo verificar ahora (GitHub está limitando las consultas). "
                "Probá más tarde o actualizá a mano.",
    "red":      "No se pudo verificar ahora: no hay conexión con GitHub. Probá más tarde o actualizá a mano.",
    "timeout":  "No se pudo verificar ahora: GitHub no respondió a tiempo. Probá más tarde o actualizá a mano.",
    "ssl":      _MSG_ERROR_SSL,
    "raro":     "No se pudo verificar ahora. Probá más tarde o actualizá a mano.",
    "descarga": "No se pudo descargar la actualización. Probá más tarde o actualizá a mano. "
                "No se modificó nada.",
}

def _clasificar_error_gh(ex) -> str:
    """Motivo amable de un error de red/HTTP hacia GitHub (el texto crudo va al log)."""
    import urllib.error, socket as _sock
    if _es_error_certificado(ex):
        return "ssl"
    if isinstance(ex, urllib.error.HTTPError):
        return "limite" if ex.code in (403, 429) else "raro"
    r = getattr(ex, "reason", ex)
    if isinstance(r, (_sock.timeout, TimeoutError)) or isinstance(ex, (_sock.timeout, TimeoutError)):
        return "timeout"
    if isinstance(ex, (urllib.error.URLError, OSError)):
        return "red"
    return "raro"

def _abrir_gh(url: str, timeout: float, seguir: bool):
    """GET a GitHub. seguir=False: no sigue redirecciones (urlopen levanta HTTPError
    con el 30x y su Location). seguir=True: sigue SOLO hacia hosts de GitHub. Como
    _urlopen: si falla el certificado, reintenta UNA vez con las CAs de certifi.
    build_opener incluye el proxy de Windows (ProxyHandler) sin configurar nada."""
    import urllib.request, urllib.error

    class _SinRedireccion(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    class _SoloGitHub(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            if not _host_update_ok(newurl):
                raise urllib.error.URLError(f"redireccion a un host no permitido: "
                                            f"{_urlparse_upd.urlparse(newurl).hostname}")
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    def abrir(ctx):
        op = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx),
                                         _SoloGitHub() if seguir else _SinRedireccion())
        return op.open(urllib.request.Request(url, headers=_UPDATE_UA), timeout=timeout)
    try:
        return abrir(_ssl_context())
    except Exception as ex:
        if not _es_error_certificado(ex):
            raise
        ctx = _ssl_context(con_certifi=True)
        if ctx is None:
            raise
        return abrir(ctx)

def _url_zip(tag):       return f"{_GITHUB_WEB}/{_GITHUB_REPO}/archive/refs/tags/{tag}.zip"
def _url_novedades(tag): return f"{_GITHUB_WEB}/{_GITHUB_REPO}/releases/tag/{tag}"

def _consultar_ultima_version():
    """1 pedido a github.com/<repo>/releases/latest sin seguir la redirección.
    Devuelve (tag, None) o (None, motivo)."""
    import urllib.error
    url = f"{_GITHUB_WEB}/{_GITHUB_REPO}/releases/latest"
    try:
        with _abrir_gh(url, 10, seguir=False) as r:
            _update_log(f"Verificar: {url} respondio HTTP {r.status} sin redireccion")
            return None, "raro"
    except urllib.error.HTTPError as ex:
        if ex.code not in (301, 302, 303, 307, 308):
            _update_log(f"Verificar: {url} respondio HTTP {ex.code}")
            return None, _clasificar_error_gh(ex)
        loc = _urlparse_upd.urljoin(url, ex.headers.get("Location", "") or "")
    except Exception as ex:
        _update_log(f"Verificar: fallo la consulta a {url}: {ex!r}")
        return None, _clasificar_error_gh(ex)
    ruta = _urlparse_upd.urlparse(loc).path.rstrip("/")
    tag = _urlparse_upd.unquote(ruta.rsplit("/", 1)[-1])
    if "/releases/tag/" not in ruta or not _RE_TAG.match(tag):
        # Sin ningún release publicado GitHub redirige a /releases (sin tag)
        _update_log(f"Verificar: redireccion sin un tag vX.Y.Z valido: {loc!r}")
        return None, "raro"
    return tag, None

# Último resultado de "Verificar" (éxito o error), por _UPDATE_COOLDOWN s: en ese
# lapso se responde con eso sin volver a consultar a GitHub (varios clics, varias PCs).
_UPDATE_ULTIMA = {"t": 0.0, "tag": None, "motivo": None}
_UPDATE_CHECK_LOCK = _threading_caja.Lock()
_UPDATE_APPLY_LOCK = _threading_caja.Lock()

@app.get("/api/update/check")
@auth_required
def update_check():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error": "Sin permiso"}), 403
    with _UPDATE_CHECK_LOCK:
        ahora = time.time()
        pasado = ahora - _UPDATE_ULTIMA["t"]
        cache = (_UPDATE_ULTIMA["t"] > 0 and 0 <= pasado < _UPDATE_COOLDOWN)
        if not cache:
            tag, motivo = _consultar_ultima_version()
            _UPDATE_ULTIMA.update(t=ahora, tag=tag, motivo=motivo)
            pasado = 0
        tag, motivo = _UPDATE_ULTIMA["tag"], _UPDATE_ULTIMA["motivo"]
    espera = max(1, int(_UPDATE_COOLDOWN - pasado + 0.999))
    if tag is None:
        return jsonify({"error": _MSG_UPD.get(motivo, _MSG_UPD["raro"]), "espera": espera,
                        "cache": cache}), 503
    local = _version_local()
    lt, rt = _version_tupla(local), _version_tupla(tag)
    return jsonify({
        "version_local":   local,
        "version_remota":  tag,
        "nombre":          tag,
        # Sin la API no hay texto del release: la pantalla muestra el link «Ver novedades»
        "changelog":       "",
        # Nunca se ofrece bajar de versión (las PCs de desarrollo suelen ir adelante)
        "hay_update":      bool(rt and (lt is None or rt > lt)),
        "local_mas_nueva": bool(rt and lt and lt > rt),
        "novedades_url":   _url_novedades(tag),
        # Compatibilidad con la pantalla vieja que pueda quedar en caché del navegador:
        # manda esta URL a /api/update/apply, que la ignora (usa solo la versión).
        "zipball_url":     _url_zip(tag),
        "publicado_at":    "",
        "espera":          espera,
        "cache":           cache,
    })

# ── Aplicar: descarga, verificación, respaldo, copia con bitácora ─────────────
# Bitácora .update_in_progress (JSON, escrita con tmp + os.replace):
#   fase "copiando"    -> se están reemplazando archivos (un corte acá se deshace al
#                         arrancar: ver _recuperar_actualizacion_cortada, antes de init_db)
#   fase "reiniciando" -> archivos nuevos en disco, falta el reinicio
#   fase "recuperada"  -> un arranque deshizo una copia cortada (se avisa en el registro)
# Las versiones viejas escribían texto plano ("version=...\ninicio=..."): se sigue
# reconociendo en _check_update_flag.
_UPDATE_FLAG = BASE_DIR / ".update_in_progress"

def _escribir_bitacora(est: dict):
    tmp = _UPDATE_FLAG.with_name(_UPDATE_FLAG.name + ".tmp")
    tmp.write_text(json.dumps(est, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, _UPDATE_FLAG)

def _leer_bitacora():
    try:
        est = json.loads(_UPDATE_FLAG.read_text(encoding="utf-8"))
        return est if isinstance(est, dict) else None
    except Exception:
        return None

def _rel_update_seguro(rel: str):
    """Ruta relativa normalizada con '/', o None si es absoluta, tiene letra de unidad,
    '..', '.', partes vacías o caracteres de control (evita escribir fuera de la carpeta)."""
    p = str(rel).replace("\\", "/")
    partes = p.split("/")
    if (not p or p.startswith("/") or _re_red.match(r"^[A-Za-z]:", p) or ":" in p
            or any(x in ("", ".", "..") for x in partes)
            or any(ord(c) < 32 for c in p)):
        return None
    return p

def _permitido_update(rel: str) -> bool:
    if any(rel.startswith(b) for b in _UPDATE_BLOCKED):
        return False
    return rel in _UPDATE_EXACT or any(rel.startswith(p) for p in _UPDATE_PREFIXES)

def _descargar_zip(tag: str, destino: Path):
    """Descarga archive/refs/tags/<tag>.zip a `destino` en bloques, con tope de
    _UPDATE_MAX_ZIP. Si falla no queda un archivo a medias. Devuelve (ok, detalle)."""
    url = _url_zip(tag)
    try:
        destino.parent.mkdir(parents=True, exist_ok=True)
        with _abrir_gh(url, 60, seguir=True) as r, open(destino, "wb") as f:
            n = 0
            while True:
                b = r.read(65536)
                if not b:
                    break
                n += len(b)
                if n > _UPDATE_MAX_ZIP:
                    raise ValueError(f"el archivo supera {_UPDATE_MAX_ZIP // 2**20} MB")
                f.write(b)
        _update_log(f"Descarga: {url} ({n} bytes)")
        return True, n
    except Exception as ex:
        try:
            destino.unlink(missing_ok=True)
        except OSError:
            pass
        _update_log(f"Descarga FALLIDA: {url}: {ex!r}")
        return False, repr(ex)

def _bajar_sha256sums(tag: str):
    """{ruta: sha256} del asset SHA256SUMS del release, o None si el release no lo
    tiene (404). Cualquier otro error se propaga (se aborta: probar más tarde)."""
    import urllib.error
    url = f"{_GITHUB_WEB}/{_GITHUB_REPO}/releases/download/{tag}/SHA256SUMS"
    try:
        with _abrir_gh(url, 30, seguir=True) as r:
            txt = r.read(2 * 1024 * 1024).decode("utf-8-sig")
    except urllib.error.HTTPError as ex:
        if ex.code == 404:
            return None
        raise
    sums = {}
    for linea in txt.splitlines():
        m = _re_red.match(r"^([0-9a-fA-F]{64}) [ *](.+)$", linea.rstrip("\r"))
        if m:
            sums[m.group(2)] = m.group(1).lower()
    if not sums:
        raise ValueError("SHA256SUMS vacio o con formato desconocido")
    return sums

def _verificar_y_extraer(zpath: Path, tag: str, staging: Path, sums):
    """Valida el ZIP ANTES de tocar la instalación y extrae a `staging` solo la lista
    blanca + version.txt. Devuelve (archivos, None) o (None, motivo legible)."""
    import zipfile, hashlib
    try:
        zf = zipfile.ZipFile(zpath)
    except (zipfile.BadZipFile, OSError):
        return None, "el archivo descargado está dañado (no es un ZIP válido)"
    with zf:
        try:
            malo = zf.testzip()
        except Exception:
            malo = "?"
        if malo:
            return None, "el archivo descargado está dañado"
        nombres = [n for n in zf.namelist() if not n.endswith("/")]
        raices = {n.replace("\\", "/").split("/")[0] for n in zf.namelist()}
        if len(raices) != 1 or not nombres:
            return None, "el ZIP no tiene la estructura esperada"
        pref = raices.pop() + "/"
        # Rutas raras en CUALQUIER entrada (no solo las de la lista blanca): zip-slip
        for n in nombres:
            if not n.replace("\\", "/").startswith(pref) or _rel_update_seguro(n.replace("\\", "/")[len(pref):]) is None:
                return None, f"el ZIP trae una ruta no permitida ({n[:80]!r})"
        try:
            vtxt = zf.read(pref + "version.txt")
        except KeyError:
            return None, "el ZIP no trae version.txt"
        vzip = vtxt.decode("utf-8-sig", errors="replace").strip()
        if vzip != tag:
            return None, f"el ZIP dice ser {vzip[:20]!r} y se pidió {tag}"
        if pref + "app.py" not in nombres:
            return None, "el ZIP no trae app.py"
        try:
            compile(zf.read(pref + "app.py"), "app.py", "exec")
        except SyntaxError as ex:
            return None, f"app.py del ZIP no compila (línea {ex.lineno})"
        if sums is not None and "version.txt" in sums and hashlib.sha256(vtxt).hexdigest() != sums["version.txt"]:
            return None, "version.txt: la suma SHA-256 no coincide"
        if staging.exists():
            shutil.rmtree(staging)
        staging.mkdir(parents=True)
        archivos = []
        for n in nombres:
            rel = n.replace("\\", "/")[len(pref):]
            if not _permitido_update(rel):
                continue
            data = zf.read(n)
            if sums is not None:
                if rel not in sums:
                    return None, f"{rel} no figura en SHA256SUMS"
                if hashlib.sha256(data).hexdigest() != sums[rel]:
                    return None, f"{rel}: la suma SHA-256 no coincide"
            t = staging / Path(rel)
            t.parent.mkdir(parents=True, exist_ok=True)
            t.write_bytes(data)
            archivos.append(rel)
        (staging / "version.txt").write_bytes(vtxt)
    # app.py primero: desde ahí cualquier corte deja en disco un app.py que sabe recuperarse
    archivos.sort(key=lambda r: (r != "app.py", r))
    return archivos, None

def _quitar_solo_lectura(p: Path):
    """Windows: un archivo con el atributo 'solo lectura' no se puede reemplazar."""
    import stat
    try:
        if p.exists() and not os.access(p, os.W_OK):
            os.chmod(p, stat.S_IREAD | stat.S_IWRITE)
    except OSError:
        pass

def _update_rollback(est: dict) -> list:
    """Deshace una copia (en curso o cortada) desde est['backup_dir']: restaura lo
    copiado y borra lo que la actualización agregó. Devuelve la lista de errores."""
    bk, errores = Path(est.get("backup_dir") or ""), []
    for rel in list(est.get("archivos", [])) + ["version.txt"]:
        tmp = BASE_DIR / Path(rel + ".upd_tmp")
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
    for rel in list(dict.fromkeys(list(est.get("copiados", [])) + ["version.txt"])):
        if _rel_update_seguro(rel) is None:
            continue
        src, dst = bk / Path(rel), BASE_DIR / Path(rel)
        try:
            if src.is_file():
                if dst.is_file() and dst.read_bytes() == src.read_bytes():
                    continue                                   # no llegó a cambiar
                _quitar_solo_lectura(dst)
                dst.parent.mkdir(parents=True, exist_ok=True)
                tmp = dst.with_name(dst.name + ".rb_tmp")
                shutil.copy2(src, tmp)
                os.replace(tmp, dst)
            elif rel in est.get("nuevos", []) and dst.exists():
                _quitar_solo_lectura(dst)
                dst.unlink()
        except Exception as ex:
            errores.append(f"{rel}: {ex!r}")
    return errores

def _instalar_update(tag: str, staging: Path, archivos: list, backup_dir: Path, version_anterior: str):
    """Copia staging -> instalación. Antes respalda TODOS los archivos que va a
    reemplazar; escribe cada uno como *.upd_tmp + os.replace (atómico por archivo),
    app.py primero y version.txt al final. Si algo falla, rollback inmediato.
    Devuelve (ok, mensaje_error)."""
    if backup_dir.exists():
        shutil.rmtree(backup_dir)
    backup_dir.mkdir(parents=True)
    est = {"tag": tag, "version_anterior": version_anterior, "fase": "copiando",
           "backup_dir": str(backup_dir), "archivos": archivos, "copiados": [], "nuevos": [],
           "inicio": datetime.now().isoformat(timespec="seconds"), "pid": os.getpid()}
    for rel in archivos + ["version.txt"]:
        src = BASE_DIR / Path(rel)
        if src.exists():
            (backup_dir / Path(rel)).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, backup_dir / Path(rel))
        else:
            est["nuevos"].append(rel)
    _escribir_bitacora(est)
    try:
        for rel in archivos + ["version.txt"]:
            dst = BASE_DIR / Path(rel)
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_name(dst.name + ".upd_tmp")
            shutil.copy2(staging / Path(rel), tmp)
            est["copiados"].append(rel)          # antes del replace: el rollback lo cubre igual
            _escribir_bitacora(est)
            _quitar_solo_lectura(dst)
            os.replace(tmp, dst)
    except Exception as ex:
        _update_log(f"ERROR copiando la actualizacion a {tag}: {ex!r}. Se vuelve a {version_anterior}.")
        errores = _update_rollback(est)
        if errores:
            _update_log("ERROR: el rollback no pudo restaurar: " + "; ".join(errores))
            est["fase"] = "recuperacion_fallida"
            est["errores"] = errores
            try:
                _escribir_bitacora(est)
            except Exception:
                pass
            return False, ("La instalación falló y no se pudieron restaurar todos los archivos. "
                           "No cierres el sistema y pedí ayuda a soporte (detalle en restart_log.txt).")
        _UPDATE_FLAG.unlink(missing_ok=True)
        _update_log(f"Rollback inmediato OK: la instalacion sigue en {version_anterior}")
        return False, ("No se pudo instalar la actualización y se volvió a la versión anterior. "
                       "No se perdió nada. Probá más tarde o actualizá a mano.")
    est["fase"] = "reiniciando"
    _escribir_bitacora(est)
    return True, None

@app.post("/api/update/apply")
@auth_required
def update_apply():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error": "Sin permiso"}), 403
    d = request.json if isinstance(request.json, dict) else {}
    # Solo cuenta la versión: la URL de descarga la arma el servidor. Una pantalla vieja
    # en caché manda también zipball_url, que se ignora.
    tag = str(d.get("version") or "").strip()
    if not _RE_TAG.match(tag):
        return jsonify({"error": "Versión inválida: tiene que ser vX.Y.Z (por ejemplo v1.0.19)."}), 400
    local = _version_local()
    lt, rt = _version_tupla(local), _version_tupla(tag)
    if lt and rt <= lt:
        return jsonify({"error": f"El sistema ya tiene la versión {local}: no se instala {tag} "
                                 f"(no se baja de versión)."}), 400
    if not _UPDATE_APPLY_LOCK.acquire(blocking=False):
        return jsonify({"error": "Ya hay una actualización en curso. Esperá a que termine."}), 409
    try:
        return _aplicar_update(tag, local)
    finally:
        _UPDATE_APPLY_LOCK.release()

def _aplicar_update(tag: str, local: str):
    raiz       = BASE_DIR / "_update_staging"
    zpath      = raiz / f"{tag}.zip"
    staging    = raiz / tag
    backup_dir = BASE_DIR / "backups" / f"pre_update_{tag}"
    quien = g.user.get("nombre") or g.user.get("username") or "?"

    def limpiar():
        try:
            zpath.unlink(missing_ok=True)
        except OSError:
            pass
        _rmtree_con_reintento(staging, "staging de la actualizacion")

    _update_log(f"=== Actualizacion {local} -> {tag} pedida por {quien} ===")
    # 1 — Descarga (URL armada acá con el tag validado; redirecciones solo a GitHub)
    ok, det = _descargar_zip(tag, zpath)
    if not ok:
        return jsonify({"error": _MSG_UPD["descarga"]}), 503
    # 2 — Sumas por archivo (si el release las tiene)
    try:
        sums = _bajar_sha256sums(tag)
    except Exception as ex:
        _update_log(f"SHA256SUMS: no se pudo bajar ({ex!r}): se aborta")
        limpiar()
        return jsonify({"error": _MSG_UPD["descarga"]}), 503
    if sums is None:
        _update_log(f"AVISO: el release {tag} no tiene SHA256SUMS: se verifica solo version.txt, "
                    f"rutas y compilacion de app.py")
    # 3 — Verificación completa antes de tocar nada
    archivos, motivo = _verificar_y_extraer(zpath, tag, staging, sums)
    try:
        zpath.unlink(missing_ok=True)
    except OSError:
        pass
    if archivos is None:
        _update_log(f"Verificacion FALLIDA: {motivo}")
        limpiar()
        return jsonify({"error": f"La actualización descargada no pasó la verificación ({motivo}). "
                                 f"No se modificó nada."}), 500
    _update_log(f"Verificacion OK: {len(archivos)} archivos"
                + (", sumas SHA-256 OK" if sums is not None else ", sin SHA256SUMS"))
    # 3b — Dependencias nuevas: si cambió requirements.txt, pip install desde el staging
    #      ANTES de copiar nada (sin --upgrade). Si falla se aborta sin tocar el destino.
    req_nuevo, req_actual = staging / "requirements.txt", BASE_DIR / "requirements.txt"
    if req_nuevo.exists() and (not req_actual.exists()
                               or req_nuevo.read_bytes() != req_actual.read_bytes()):
        pip_ok, pip_detalle = _pip_install(req_nuevo)
        if not pip_ok:
            limpiar()
            return jsonify({"error": f"No se pudieron instalar las dependencias nuevas "
                                     f"({pip_detalle}). No se modificó ningún archivo: el "
                                     f"sistema sigue con la versión actual. Detalle en "
                                     f"pip_update_log.txt."}), 500
    # 4 — Espacio: respaldo de los archivos + copia temporal + respaldo de la base
    try:
        total = sum((staging / Path(r)).stat().st_size for r in archivos)
        base_db = DB_PATH.stat().st_size if Path(DB_PATH).exists() else 0
        libre = shutil.disk_usage(BASE_DIR).free
    except Exception as ex:
        total, base_db, libre = 0, 0, None
        _update_log(f"AVISO: no se pudo medir el espacio libre: {ex!r}")
    if libre is not None and libre < 2 * total + base_db + 50 * 2**20:
        _update_log(f"Espacio insuficiente: libre {libre}, hace falta {2 * total + base_db + 50 * 2**20}")
        limpiar()
        return jsonify({"error": "No hay espacio suficiente en el disco para actualizar. "
                                 "No se modificó nada."}), 500
    # 5 — Respaldo de la BASE: obligatorio (el código nuevo puede migrarla al arrancar)
    _resp = hacer_respaldo("pre_update", esperar=60)
    if not _resp.get("ok"):
        _update_log(f"Respaldo de la base pre_update NO SE HIZO: {_resp.get('error', '')}: se aborta")
        limpiar()
        return jsonify({"error": "No se pudo hacer el respaldo de la base antes de actualizar. "
                                 "No se modificó nada. Probá de nuevo en unos minutos "
                                 "(detalle en backup_log.txt)."}), 500
    _update_log(f"Respaldo de la base pre_update: {_resp.get('archivo', '')}")
    # 6 — Copia con bitácora y rollback inmediato
    ok, msg = _instalar_update(tag, staging, archivos, backup_dir, local)
    limpiar()
    if not ok:
        return jsonify({"error": msg}), 500
    _update_log(f"Archivos instalados: {len(archivos)} + version.txt ({tag}). Respaldo del codigo en {backup_dir}")
    log_action("Aplicó una actualización del sistema", f"{local} → {tag}")
    # 7 — Reinicio con el auxiliar (ver _lanzar_reinicio): si el servidor nuevo no
    #     levanta, el auxiliar restaura backup_dir y relanza la versión anterior.
    if _lanzar_reinicio(f"actualizacion a {tag}", backup_dir=backup_dir,
                        actualizados=archivos, version_nueva=tag):
        return jsonify({"ok": True, "actualizados": archivos, "reiniciando": True,
                        "aviso_respaldo": None})
    return jsonify({"ok": True, "actualizados": archivos, "reiniciando": False,
                    "aviso": _MSG_SIN_REINICIO, "aviso_respaldo": None})

def _recuperar_actualizacion_cortada() -> bool:
    """Al ARRANCAR (antes de init_db): si la bitácora quedó en fase "copiando" (corte
    de luz o proceso cerrado a mitad de la copia), deshace lo copiado desde el respaldo
    de código. Devuelve True si restauró: el que llama vuelve a lanzar app.py, porque
    este proceso cargó el app.py que se acaba de reemplazar. Solo corre si nadie
    escucha en el puerto (la instalación la hace el servidor en marcha)."""
    est = _leer_bitacora()
    if not est or est.get("fase") != "copiando":
        return False
    tag = est.get("tag", "?")
    print(f"\n  !!! Una actualización a {tag} se cortó a mitad de la copia: se restaura la versión "
          f"anterior ({est.get('version_anterior', '?')}).\n")
    _update_log(f"Arranque: actualizacion a {tag} cortada a mitad ({len(est.get('copiados', []))} de "
                f"{len(est.get('archivos', [])) + 1} archivos): se restaura desde {est.get('backup_dir')}")
    errores = _update_rollback(est)
    if errores:
        est["fase"] = "recuperacion_fallida"
        est["errores"] = errores
        _update_log("ERROR: la recuperacion no pudo restaurar: " + "; ".join(errores))
        try:
            _escribir_bitacora(est)
        except Exception:
            pass
        return False
    est["fase"] = "recuperada"
    _escribir_bitacora(est)
    if _RE_TAG.match(str(tag)):                  # lo que dejó la descarga cortada
        _rmtree_con_reintento(BASE_DIR / "_update_staging" / tag, "staging de la actualizacion")
        try:
            (BASE_DIR / "_update_staging" / f"{tag}.zip").unlink(missing_ok=True)
        except OSError:
            pass
    _update_log(f"Arranque: recuperacion OK, version en disco {_version_local()}")
    return True

# ─── RESPALDOS DE LA BASE ────────────────────────────────────────────────────
# Copias de db/comedorbar.db en backups/db/ con la API de respaldo de SQLite
# (Connection.backup): la base esta en modo WAL y copiar el .db a mano puede dar
# un archivo incompleto (lo que sigue en el -wal no esta) o inconsistente.
#
# Va dentro de app.py y no en un modulo aparte a proposito: el actualizador de las
# instalaciones existentes solo baja archivos de SU lista blanca (_UPDATE_EXACT del
# app.py viejo); un .py nuevo no les llegaria y el app.py nuevo no arrancaria.
#
# Reglas: nunca levanta excepciones hacia quien lo llama, nunca bloquea ventas (corre
# en su hilo, con conexion propia que solo LEE la base; en WAL un lector no frena a
# los escritores), un solo respaldo a la vez (el segundo se omite), y nada se borra
# antes de tener un respaldo nuevo verificado.
import threading as _threading
import re as _re
import urllib.parse as _urlparse
from datetime import timedelta as _timedelta

BACKUP_DB_DIR         = BACKUPS / "db"
_BACKUP_LOG           = BASE_DIR / "backup_log.txt"
_BACKUP_ESTADO        = BACKUP_DB_DIR / "estado_respaldo.json"
_BACKUP_LOCK          = _threading.Lock()
# comedorbar_AAAA-MM-DD_HHMMSS_<motivo>.db — la retencion SOLO mira archivos con
# este nombre exacto (los .tmp, .corrupto y cualquier otro archivo quedan intactos).
_BACKUP_RE            = _re.compile(r"^comedorbar_(\d{4}-\d{2}-\d{2})_(\d{6})_([a-z0-9_]+)\.db$")
# Restos que SI se limpian (ver _backup_limpieza): .tmp de un respaldo cortado y
# .corrupto de verificaciones fallidas, siempre con el mismo patron de nombre.
_BACKUP_TMP_RE        = _re.compile(r"^comedorbar_\d{4}-\d{2}-\d{2}_\d{6}_[a-z0-9_]+\.db\.tmp$")
_BACKUP_CORRUPTO_RE   = _re.compile(r"^comedorbar_(\d{4}-\d{2}-\d{2})_(\d{6})_[a-z0-9_]+\.db\.corrupto$")
_BACKUP_PAGINAS       = 256          # paginas por paso (~1 MB con paginas de 4 KB)
_BACKUP_PAUSA         = 0.005        # pausa entre pasos (s), para repartir la E/S
_BACKUP_MAX_REINICIOS = 5            # ver _backup_copiar
_BACKUP_MAX_SEG       = 120          # tope de la copia por paginas antes del plan B
_BACKUP_MARGEN        = 50 * 1024 * 1024   # espacio libre que se deja SIEMPRE en el disco
_RET_DIAS, _RET_MESES, _RET_PRE_UPDATE = 14, 6, 5
_RET_CORRUPTOS        = 3            # .corrupto que se conservan (los mas recientes)
_RET_PRE_UPDATE_DIRS  = 5            # carpetas backups/pre_update_<v>/ (codigo) que se conservan
_TMP_VIEJO_SEG        = 24 * 3600    # .tmp de mas de 1 dia: resto de un respaldo cortado
_backup_ultimo_intento = None        # copia en memoria de estado_respaldo.json

class _BackupReiniciado(Exception):
    pass

def _backup_log(msg: str):
    """Agrega una linea a backup_log.txt (lo recorta si pasa de 1 MB). Nunca falla."""
    try:
        if _BACKUP_LOG.exists() and _BACKUP_LOG.stat().st_size > 1_000_000:
            _BACKUP_LOG.write_bytes(_BACKUP_LOG.read_bytes()[-200_000:])
        with open(_BACKUP_LOG, "a", encoding="utf-8") as f:
            f.write(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] {msg}\n")
    except Exception:
        pass
    try:
        print(f"[respaldo] {msg}")
    except Exception:
        pass

def _backup_registrar_intento(motivo: str, ok: bool, archivo: str = "", error: str = ""):
    """Guarda el resultado del ultimo intento (en memoria y en estado_respaldo.json,
    para que un fallo siga visible despues de reiniciar)."""
    global _backup_ultimo_intento
    _backup_ultimo_intento = {"fecha": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                              "motivo": motivo, "ok": ok, "archivo": archivo, "error": error}
    try:
        tmp = _BACKUP_ESTADO.with_name(_BACKUP_ESTADO.name + ".tmp")
        tmp.write_text(json.dumps(_backup_ultimo_intento, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, _BACKUP_ESTADO)
    except Exception as ex:
        _backup_log(f"AVISO: no se pudo guardar {_BACKUP_ESTADO.name}: {ex!r}")

def _backup_leer_intento():
    if _backup_ultimo_intento is not None:
        return _backup_ultimo_intento
    try:
        return json.loads(_BACKUP_ESTADO.read_text(encoding="utf-8"))
    except Exception:
        return None

def _backup_fallo(motivo: str, error: str) -> dict:
    _backup_log(f"ERROR respaldo '{motivo}': {error}")
    _backup_registrar_intento(motivo, False, error=error)
    return {"ok": False, "omitido": False, "error": error}

def _backup_listar() -> list:
    """Respaldos validos (nombre con el patron exacto), del mas viejo al mas nuevo.
    La fecha sale del NOMBRE, no de la fecha de modificacion del archivo."""
    res = []
    try:
        for p in BACKUP_DB_DIR.iterdir():
            m = _BACKUP_RE.match(p.name)
            if not m or not p.is_file():
                continue
            try:
                fecha = datetime.strptime(m.group(1) + m.group(2), "%Y-%m-%d%H%M%S")
                tam   = p.stat().st_size
            except (ValueError, OSError):
                continue
            res.append({"ruta": p, "nombre": p.name, "fecha": fecha,
                        "motivo": m.group(3), "tamano": tam})
    except OSError:
        return []
    res.sort(key=lambda a: (a["fecha"], a["nombre"]))
    return res

def _backup_espacio():
    """(alcanza, libre, necesario). Necesario = base + wal con 20 % de holgura,
    mas un margen fijo para no dejar el disco lleno (la base viva necesita lugar)."""
    tam = DB_PATH.stat().st_size
    wal = DB_PATH.with_name(DB_PATH.name + "-wal")
    if wal.exists():
        tam += wal.stat().st_size
    necesario = int(tam * 1.2) + _BACKUP_MARGEN
    libre = shutil.disk_usage(BACKUP_DB_DIR).free
    return libre >= necesario, libre, necesario

def _backup_copiar(destino: Path):
    """Copia la base viva a `destino` con Connection.backup() por paginas.
    Si otra conexion escribe entre dos pasos, SQLite reinicia la copia desde el
    principio. Con mucho movimiento y una base grande eso podria no terminar nunca:
    tras _BACKUP_MAX_REINICIOS reinicios (o _BACKUP_MAX_SEG) se hace la copia en UN
    solo paso, que en WAL tampoco bloquea a los que escriben (es una foto
    consistente dentro de una transaccion de lectura)."""
    src = sqlite3.connect(str(DB_PATH), timeout=10, check_same_thread=False)
    dst = None
    try:
        dst = sqlite3.connect(str(destino), check_same_thread=False)
        t0, seg = time.time(), {"ultimo": None, "reinicios": 0}

        def progreso(status, restantes, total):
            if seg["ultimo"] is not None and restantes > seg["ultimo"]:
                seg["reinicios"] += 1
            seg["ultimo"] = restantes
            if seg["reinicios"] > _BACKUP_MAX_REINICIOS or time.time() - t0 > _BACKUP_MAX_SEG:
                raise _BackupReiniciado()
            if restantes:
                time.sleep(_BACKUP_PAUSA)

        try:
            src.backup(dst, pages=_BACKUP_PAGINAS, progress=progreso)
        except _BackupReiniciado:
            _backup_log(f"La copia por paginas se reinicio {seg['reinicios']} veces "
                        f"({time.time() - t0:.1f} s): se copia en un solo paso")
            src.backup(dst, pages=-1)
        # La copia hereda el modo WAL de la original: se pasa a DELETE para que el
        # respaldo sea UN archivo autonomo (sin -wal/-shm) y abra en solo lectura.
        dst.execute("PRAGMA journal_mode=DELETE")
    finally:
        if dst is not None:
            dst.close()
        src.close()

def _backup_verificar(ruta: Path):
    """Abre la copia en SOLO LECTURA y corre PRAGMA integrity_check. (ok, detalle)."""
    uri = "file:" + _urlparse.quote(ruta.resolve().as_posix()) + "?mode=ro"
    try:
        con = sqlite3.connect(uri, uri=True)
        try:
            filas = con.execute("PRAGMA integrity_check").fetchall()
        finally:
            con.close()
    except Exception as ex:
        return False, f"no se pudo abrir/verificar: {ex!r}"
    if len(filas) == 1 and filas[0][0] == "ok":
        return True, "ok"
    return False, "; ".join(str(f[0]) for f in filas[:5])

def copiar_externo(ruta: Path):
    """PUNTO UNICO para copiar cada respaldo exitoso a un destino externo (pendrive,
    carpeta de red, nube...). SIN IMPLEMENTAR: hoy no hace nada.
    Se llama con la ruta del respaldo ya verificado, desde el hilo del respaldo y con
    el lock tomado. Lo que se agregue aca no debe levantar excepciones (igual esta
    envuelto en try/except) ni tardar demasiado: mientras corre no puede empezar
    otro respaldo."""
    return None

def _backup_retencion(ahora: datetime = None) -> list:
    """Borra respaldos viejos. Se llama SOLO despues de un respaldo exitoso.
    Se conservan (union de todas las reglas):
      - el mas reciente de cada dia de los ultimos 14 dias (sin contar pre_update),
      - el ultimo 'cierre' de cada dia de esos 14 dias (la foto exacta al cerrar),
      - el ultimo de cada mes de los ultimos 6 meses, incluido el actual (idem),
      - los ultimos 5 'pre_update',
      - el respaldo valido mas nuevo y el mas nuevo que no sea pre_update,
      - cualquiera con fecha futura (reloj de la PC cambiado).
    Solo mira archivos con el patron exacto de nombre. Devuelve los borrados."""
    archivos = _backup_listar()
    if not archivos:
        return []
    ahora = ahora or datetime.now()
    hoy   = ahora.date()
    normales = [a for a in archivos if a["motivo"] != "pre_update"]
    pre      = [a for a in archivos if a["motivo"] == "pre_update"]

    desde_dia = hoy - _timedelta(days=_RET_DIAS - 1)
    meses, y, m = set(), hoy.year, hoy.month
    for _ in range(_RET_MESES):
        meses.add((y, m))
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)

    por_dia, cierre_dia, por_mes = {}, {}, {}
    for a in normales:                       # ascendente: el ultimo que entra gana
        d = a["fecha"].date()
        if desde_dia <= d <= hoy:
            por_dia[d] = a["nombre"]
            if a["motivo"] == "cierre":
                cierre_dia[d] = a["nombre"]
        if (d.year, d.month) in meses:
            por_mes[(d.year, d.month)] = a["nombre"]

    conservar = set(por_dia.values()) | set(cierre_dia.values()) | set(por_mes.values())
    conservar |= {a["nombre"] for a in pre[-_RET_PRE_UPDATE:]}
    conservar.add(archivos[-1]["nombre"])
    if normales:
        conservar.add(normales[-1]["nombre"])
    conservar |= {a["nombre"] for a in archivos if a["fecha"].date() > hoy}

    borrados = []
    for a in archivos:
        if a["nombre"] in conservar:
            continue
        try:
            a["ruta"].unlink()
            borrados.append(a["nombre"])
        except OSError as ex:
            _backup_log(f"AVISO: no se pudo borrar el respaldo viejo {a['nombre']}: {ex!r}")
    if borrados:
        _backup_log(f"Retencion: {len(borrados)} respaldo(s) viejo(s) borrado(s): {', '.join(borrados)}")
    return borrados

def _backup_podar_corruptos() -> list:
    """Deja solo los _RET_CORRUPTOS .corrupto mas recientes (por la fecha del
    nombre). Son evidencia para diagnosticar; mas que eso solo ocupa disco."""
    try:
        corr = []
        for p in BACKUP_DB_DIR.iterdir():
            m = _BACKUP_CORRUPTO_RE.match(p.name)
            if m and p.is_file():
                corr.append((m.group(1) + m.group(2), p.name, p))
    except OSError:
        return []
    corr.sort()
    borrados = []
    for _, nombre, p in corr[:max(0, len(corr) - _RET_CORRUPTOS)]:
        try:
            p.unlink()
            borrados.append(nombre)
        except OSError as ex:
            _backup_log(f"AVISO: no se pudo borrar {nombre}: {ex!r}")
    if borrados:
        _backup_log(f"Limpieza: {len(borrados)} .corrupto viejo(s) borrado(s): {', '.join(borrados)}")
    return borrados

def _backup_limpieza(ahora: float = None) -> dict:
    """Limpieza al arrancar. NUNCA toca respaldos .db validos:
      - .tmp de respaldos con mas de 1 dia (quedan si se corta la luz a mitad),
      - .corrupto: quedan los 3 mas recientes,
      - backups/pre_update_<v>/ (copia del CODIGO previo a cada actualizacion):
        quedan las 5 mas recientes por fecha de modificacion. La mas reciente es
        la que usa el rollback del auxiliar de reinicio y nunca se borra.
    Devuelve lo borrado, por tipo. Nunca levanta excepciones."""
    ahora = time.time() if ahora is None else ahora
    res = {"tmp": [], "corrupto": [], "pre_update": []}
    try:
        if BACKUP_DB_DIR.exists():
            for p in BACKUP_DB_DIR.iterdir():
                try:
                    if (_BACKUP_TMP_RE.match(p.name) and p.is_file()
                            and ahora - p.stat().st_mtime > _TMP_VIEJO_SEG):
                        p.unlink()
                        res["tmp"].append(p.name)
                except OSError as ex:
                    _backup_log(f"AVISO: no se pudo borrar {p.name}: {ex!r}")
            if res["tmp"]:
                _backup_log(f"Limpieza: {len(res['tmp'])} .tmp viejo(s) borrado(s): {', '.join(res['tmp'])}")
            res["corrupto"] = _backup_podar_corruptos()

        dirs = []
        if BACKUPS.exists():
            for p in BACKUPS.iterdir():
                try:
                    if p.name.startswith("pre_update_") and p.is_dir() and not p.is_symlink():
                        dirs.append((p.stat().st_mtime, p.name, p))
                except OSError:
                    pass
        dirs.sort()
        for _, nombre, p in dirs[:max(0, len(dirs) - _RET_PRE_UPDATE_DIRS)]:
            try:
                shutil.rmtree(p)
                res["pre_update"].append(nombre)
            except OSError as ex:
                _backup_log(f"AVISO: no se pudo borrar la carpeta {nombre}: {ex!r}")
        if res["pre_update"]:
            _backup_log(f"Limpieza: {len(res['pre_update'])} carpeta(s) pre_update vieja(s) "
                        f"borrada(s): {', '.join(res['pre_update'])}")
    except Exception as ex:
        _backup_log(f"AVISO: fallo la limpieza: {ex!r}")
    return res

def _hacer_respaldo(motivo: str) -> dict:
    t0 = time.time()
    try:
        BACKUP_DB_DIR.mkdir(parents=True, exist_ok=True)
    except Exception as ex:
        return _backup_fallo(motivo, f"no se pudo crear la carpeta {BACKUP_DB_DIR}: {ex!r}")
    if not DB_PATH.exists():
        return _backup_fallo(motivo, f"no existe la base {DB_PATH}")
    try:
        alcanza, libre, necesario = _backup_espacio()
    except Exception as ex:
        return _backup_fallo(motivo, f"no se pudo medir el espacio libre: {ex!r}")
    if not alcanza:
        return _backup_fallo(motivo, f"espacio insuficiente en disco: libres {libre // 1048576} MB, "
                                     f"hacen falta {necesario // 1048576} MB")

    for _ in range(3):                       # dos respaldos en el mismo segundo
        nombre = f"comedorbar_{datetime.now().strftime('%Y-%m-%d_%H%M%S')}_{motivo}.db"
        final  = BACKUP_DB_DIR / nombre
        # Tampoco pisar un .tmp ajeno ni un .corrupto anterior (es evidencia).
        if not any(p.exists() for p in (final, final.with_name(nombre + ".tmp"),
                                         final.with_name(nombre + ".corrupto"))):
            break
        time.sleep(1.0)
    tmp = final.with_name(nombre + ".tmp")

    try:
        _backup_copiar(tmp)
    except Exception as ex:
        try:
            tmp.unlink(missing_ok=True)
        except Exception:
            pass
        return _backup_fallo(motivo, f"fallo la copia: {ex!r}")

    ok, detalle = _backup_verificar(tmp)
    if not ok:
        corrupto = final.with_name(nombre + ".corrupto")
        try:
            os.replace(tmp, corrupto)
            queda = f"quedo como {corrupto.name}"
        except Exception as ex:
            queda = f"no se pudo renombrar a .corrupto: {ex!r}"
        try:
            _backup_podar_corruptos()
        except Exception:
            pass
        return _backup_fallo(motivo, f"integrity_check NO dio ok ({detalle}); {queda}")

    try:
        os.replace(tmp, final)
        tam = final.stat().st_size
    except Exception as ex:
        return _backup_fallo(motivo, f"no se pudo renombrar {tmp.name}: {ex!r}")

    _backup_registrar_intento(motivo, True, archivo=nombre)
    _backup_log(f"OK respaldo '{motivo}': {nombre} ({tam} bytes, {time.time() - t0:.1f} s)")
    try:
        copiar_externo(final)
    except Exception as ex:
        _backup_log(f"AVISO: fallo la copia externa de {nombre}: {ex!r}")
    try:
        _backup_retencion()
    except Exception as ex:
        _backup_log(f"AVISO: fallo la retencion: {ex!r}")
    return {"ok": True, "omitido": False, "archivo": nombre, "tamano": tam}

def hacer_respaldo(motivo: str, esperar: float = 0) -> dict:
    """Hace un respaldo de la base AHORA, en el hilo que llama. NUNCA levanta
    excepciones. Si ya hay uno en curso se omite (o espera hasta `esperar` s).
    Devuelve {"ok", "omitido", "archivo"/"error"}. Desde rutas de venta/caja usar
    hacer_respaldo_async()."""
    motivo = _re.sub(r"[^a-z0-9_]", "", str(motivo or "").lower()) or "manual"
    try:
        tomado = (_BACKUP_LOCK.acquire(timeout=esperar) if esperar > 0
                  else _BACKUP_LOCK.acquire(blocking=False))
    except Exception:
        tomado = False
    if not tomado:
        _backup_log(f"Respaldo '{motivo}' omitido: ya hay otro en curso")
        return {"ok": False, "omitido": True, "error": "ya hay un respaldo en curso"}
    try:
        return _hacer_respaldo(motivo)
    except Exception as ex:                  # red de seguridad: nunca hacia afuera
        try:
            return _backup_fallo(motivo, f"error inesperado: {ex!r}")
        except Exception:
            return {"ok": False, "omitido": False, "error": repr(ex)}
    finally:
        _BACKUP_LOCK.release()

def hacer_respaldo_async(motivo: str) -> bool:
    """Lanza hacer_respaldo(motivo) en un hilo aparte y vuelve enseguida."""
    try:
        _threading.Thread(target=hacer_respaldo, args=(motivo,), daemon=True,
                          name=f"respaldo-{motivo}").start()
        return True
    except Exception as ex:
        _backup_log(f"ERROR: no se pudo lanzar el hilo del respaldo '{motivo}': {ex!r}")
        return False

def _respaldo_inicio():
    """Al arrancar: limpieza de restos (ver _backup_limpieza) y respaldo 'inicio'
    solo si el ultimo exitoso tiene mas de 1 hora (evita llenar el disco si el
    servidor se reinicia muchas veces seguidas)."""
    _backup_limpieza()
    try:
        archivos = _backup_listar()
        if archivos and datetime.now() - archivos[-1]["fecha"] < _timedelta(hours=1):
            _backup_log(f"Respaldo 'inicio' no hace falta: el ultimo ({archivos[-1]['nombre']}) "
                        f"tiene menos de 1 hora")
            return
        hacer_respaldo("inicio")
    except Exception as ex:
        _backup_log(f"ERROR en el respaldo de inicio: {ex!r}")

def backup_estado() -> dict:
    archivos = _backup_listar()
    ultimo   = archivos[-1] if archivos else None
    intento  = _backup_leer_intento()
    res = {
        "cantidad":            len(archivos),
        "en_curso":            _BACKUP_LOCK.locked(),
        "ultimo":              None,
        "antiguedad_horas":    None,
        "ultimo_intento":      intento,
        "ultimo_intento_fallo": bool(intento) and not intento.get("ok", False),
        "carpeta":             str(BACKUP_DB_DIR),
    }
    if ultimo:
        res["ultimo"] = {"archivo": ultimo["nombre"], "motivo": ultimo["motivo"],
                         "fecha": ultimo["fecha"].strftime("%Y-%m-%d %H:%M:%S"),
                         "tamano": ultimo["tamano"]}
        res["antiguedad_horas"] = round((datetime.now() - ultimo["fecha"]).total_seconds() / 3600, 2)
    return res

@app.get("/api/backup/estado")
@auth_required
def backup_estado_api():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error": "Sin permiso"}), 403
    return jsonify(backup_estado())

@app.post("/api/backup/ahora")
@auth_required
def backup_ahora_api():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error": "Sin permiso"}), 403
    if _BACKUP_LOCK.locked():
        return jsonify({"error": "Ya hay un respaldo en curso. Esperá unos segundos."}), 409
    if not hacer_respaldo_async("manual"):
        return jsonify({"error": "No se pudo iniciar el respaldo (ver backup_log.txt)"}), 500
    log_action("Respaldo manual de la base", "")
    return jsonify({"ok": True, "iniciado": True})

# ─── MEDIOS DE PAGO ACTIVABLES ────────────────────────────────────────────────
# config.medios_pago = lista separada por comas de los medios activos. Si la clave
# no existe (instalaciones anteriores) o queda vacia, estan los tres activos.
# Desactivar un medio no borra ni cambia nada de la base: solo impide cobrar con el.
# 'qr' DEJO DE SER un medio de pago (el cobro por QR se registra como transferencia):
# no se acepta en cobros nuevos y se ignora si esta en la configuracion guardada. Los
# cobros viejos con 'qr' quedan como estan: los reportes los muestran con su etiqueta
# y el cierre de caja los cuenta como transferencia (MEDIO_EQUIVALENTE).
MEDIOS_PAGO = ("efectivo", "tarjeta", "transferencia")
MEDIOS_RETIRADOS = {"qr": "transferencia"}          # medio viejo -> medio con el que se cuenta
_MEDIO_NOMBRE = {"efectivo": "Efectivo", "tarjeta": "Tarjeta", "transferencia": "Transferencia", "qr": "QR"}

def _parse_medios(valor):
    elegidos = {x.strip().lower() for x in str(valor or "").split(",") if x.strip()}
    return [m for m in MEDIOS_PAGO if m in elegidos]

def medios_activos():
    row = qone("SELECT valor FROM config WHERE clave='medios_pago'")
    if row is None:
        return list(MEDIOS_PAGO)
    return _parse_medios(row["valor"]) or list(MEDIOS_PAGO)   # guardado vacio/roto: no bloquear la caja

def _medio_rechazado(medio, permitido_extra=None):
    """None si se puede usar el medio; si no, el mensaje de error (para un 400).
    permitido_extra: valor ya guardado que se acepta sin cambios (editar un pago viejo)."""
    m = str(medio or "").strip().lower()
    if m and permitido_extra and m == str(permitido_extra).strip().lower():
        return None
    if m in MEDIOS_RETIRADOS:
        return (f"{_MEDIO_NOMBRE.get(m, m)} ya no es una forma de pago: registrá el cobro como "
                f"{_MEDIO_NOMBRE[MEDIOS_RETIRADOS[m]]}")
    if m not in MEDIOS_PAGO:
        return f"Forma de pago desconocida: '{medio}'"
    if m not in medios_activos():
        return f"La forma de pago {_MEDIO_NOMBRE[m]} está desactivada en Configuración"
    return None

# ─── CONFIG ───────────────────────────────────────────────────────────────────
# GET /api/config:
#  - claves SENSIBLES (token, secret, password, key en el nombre): su valor no sale NUNCA,
#    a ningun rol. admin/owner reciben solo si esta configurada, en "_configuradas":
#    {"<clave>": true}.
#  - mesero y caja: solo lo que leen sus pantallas (App.config() en app.js, ui.js y paginas:
#    nombre y logo del menu, moneda, formas de pago). Configuracion (todo lo demas) es de
#    admin/owner.
_RE_CLAVE_SENSIBLE = _re_red.compile(r"token|secret|password|key", _re_red.I)   # _re_red = modulo re (importado arriba)

def _clave_sensible(nombre):
    """True si la clave de config es sensible: el nombre contiene token, secret, password o
    key (sin distinguir mayusculas). La usan GET (no devuelve el valor) y PUT (no la guarda).
    Ninguna clave legitima coincide: nombre_local, direccion, telefono, logo, logo_ticket,
    ticket_pie, moneda, mostrar_nombre, medios_pago, cocina_activa, barra_activa,
    printer_ip(_barra), printer_nombre(_barra), impresora_tabla, jornada_corte."""
    return bool(_RE_CLAVE_SENSIBLE.search(str(nombre)))
_CONFIG_PANTALLAS  = ("nombre_local", "mostrar_nombre", "logo", "moneda", "medios_pago", "mostrar_orden",
                      "descuento_max_mesero")     # el tope del mozo, para mostrarlo en Cobrar (1.0.20)

@app.get("/api/config")
@auth_required
def get_config():
    rows = q("SELECT clave,valor FROM config")
    cfg = {r["clave"]: r["valor"] for r in rows}
    cfg["medios_pago"] = ",".join(medios_activos())     # siempre presente y normalizado
    cfg.pop(_CLAVE_MARCA, None)     # interna: ni el valor ni si existe
    sensibles = {k: bool(v) for k, v in cfg.items() if _clave_sensible(k)}
    cfg = {k: v for k, v in cfg.items() if k not in sensibles}
    if g.user.get("rol") in ("admin", "owner"):
        cfg["_configuradas"] = sensibles
    else:
        cfg = {k: v for k, v in cfg.items() if k in _CONFIG_PANTALLAS}
    return jsonify(cfg)

# ─── PUT /api/config: lista cerrada ───────────────────────────────────────────
# Solo se guardan estas claves, y sus valores tienen que ser texto (medios_pago acepta
# además una lista de textos). Clave desconocida o tipo inválido -> 400 con el nombre de la
# clave y NO se guarda nada del pedido. Quedan afuera: logo y logo_ticket (se cambian
# subiendo la imagen), verificacion_key y cualquier clave sensible (ver _clave_sensible).
# Un valor que llega IGUAL al guardado se acepta sin validar (la pantalla manda la sección
# entera y una base vieja puede tener, p. ej., una dirección más larga que el tope nuevo):
# solo se valida lo que cambia.
_CFG_TEXTO = {   # clave: (mínimo, máximo, cómo se nombra en el mensaje)
    "nombre_local":         (1, 80,  "el nombre del local"),
    "direccion":            (0, 120, "la dirección"),
    "telefono":             (0, 40,  "el teléfono"),
    "moneda":               (1, 5,   "el símbolo de moneda"),
    "ticket_pie":           (0, 200, "el pie del ticket"),
    "printer_nombre":       (0, 128, "el nombre de la impresora de cocina"),
    "printer_nombre_barra": (0, 128, "el nombre de la impresora de barra"),
}
_CFG_IP = {"printer_ip": "la IP de la impresora de cocina", "printer_ip_barra": "la IP de la impresora de barra"}
_CFG_SI_NO = ("mostrar_nombre", "mostrar_orden", "mostrar_alias_pre_ticket", "cocina_activa", "barra_activa",
              "comanda_cliente_cocina", "comanda_cliente_barra", "individuales_activas",
              "imprimir_caja",                             # 1.0.21, ausente = sí
              "cierre_mostrar_esperado")                   # 1.0.21, ausente = no
_CFG_PROPIAS = ("alias_transferencia", "titular_transferencia", "medios_pago", "impresora_tabla",
                "redondeo_precios", "jornada_corte",          # validadas más abajo, como antes
                "individuales_cantidad",                     # 1.._IND_MAX, ver set_config
                "descuento_max_mesero",                      # 0..100 con hasta 2 decimales, ver set_config
                "impresora_caja")                            # principal (ausente) | barra
_CONFIG_PUT = frozenset(_CFG_TEXTO) | frozenset(_CFG_IP) | frozenset(_CFG_SI_NO) | frozenset(_CFG_PROPIAS)
_RE_CFG_IP = _re_red.compile(r"[A-Za-z0-9.\-]{1,64}")
_CFG_NO_PUT = {"logo": "el logo se cambia subiendo la imagen",
               "logo_ticket": "el logo del ticket se cambia subiendo la imagen"}

def _tipo_json(v):
    return {bool: "verdadero/falso", int: "un número", float: "un número", list: "una lista",
            dict: "un objeto", type(None): "vacío (null)"}.get(type(v), type(v).__name__)

# La moneda se pega en cientos de lugares (pantallas, tickets, reportes) junto a los importes:
# sin caracteres de HTML. Un valor ya guardado que no cambia se acepta igual (ver abajo).
_MONEDA_PROHIBIDOS = ("<", ">", '"', "'", "&")

def _validar_config_put(d, guardado):
    """Devuelve (error, cambios): error = (mensaje, clave) o None; cambios = solo lo que cambia,
    ya normalizado. No toca la base."""
    for k in d:
        if k not in _CONFIG_PUT:
            nom = str(k)[:60]
            extra = _CFG_NO_PUT.get(k, "no es una opción de Configuración")
            return (f"No se puede guardar «{nom}»: {extra}. No se guardó ningún cambio.", nom), None
    for k, v in d.items():
        if isinstance(v, str) or (k == "medios_pago" and isinstance(v, list) and all(isinstance(x, str) for x in v)):
            continue
        return (f"«{k}» tiene que ser texto (llegó {_tipo_json(v)}). No se guardó ningún cambio.", k), None
    cambios = {}
    for k, v in d.items():
        if isinstance(v, str) and k in guardado and str(guardado[k] if guardado[k] is not None else "").strip() == v.strip():
            continue                                    # sin cambios: se deja como está, sin validar
        if k in _CFG_TEXTO:
            mn, mx, nom = _CFG_TEXTO[k]
            v = v.strip()
            if any(ord(c) < 32 or ord(c) == 127 for c in v):
                return (f"Revisá {nom}: tiene que ser una sola línea, sin saltos ni tabulaciones. No se guardó ningún cambio.", k), None
            if len(v) < mn:
                return (f"Revisá {nom}: no puede quedar vacío. No se guardó ningún cambio.", k), None
            if len(v) > mx:
                return (f"Revisá {nom}: hasta {mx} caracteres (tiene {len(v)}). No se guardó ningún cambio.", k), None
            if k == "moneda" and any(c in v for c in _MONEDA_PROHIBIDOS):
                return (f"Revisá {nom}: no puede tener {' '.join(_MONEDA_PROHIBIDOS)} (usá por ejemplo $, US$ o €). "
                        f"No se guardó ningún cambio.", k), None
        elif k in _CFG_IP:
            v = v.strip()
            if v and not _RE_CFG_IP.fullmatch(v):
                return (f"Revisá {_CFG_IP[k]}: usá una IP (por ejemplo 192.168.1.100) o un nombre de equipo "
                        f"(letras, números, punto y guion; hasta 64). No se guardó ningún cambio.", k), None
        elif k in _CFG_SI_NO:
            v = v.strip()
            if v not in ("0", "1"):
                return (f"«{k}» tiene que ser 0 o 1. No se guardó ningún cambio.", k), None
        cambios[k] = v
    return None, cambios

@app.put("/api/config")
@auth_required
def set_config():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        return jsonify({"error": "El pedido tiene que ser un objeto JSON {clave: valor}"}), 400
    d = dict(d)
    # Claves sensibles (token, secret, password, key): no se guardan por la API. Se rechaza
    # TODO el pedido (tampoco se guardan las claves normales que vengan con ellas) y se
    # registra el intento con los NOMBRES de las claves, nunca con sus valores.
    rechazadas = sorted(str(k)[:60] for k in d if _clave_sensible(k))
    if rechazadas:
        log_action("Intento de guardar claves sensibles en Configuración (rechazado)",
                   "Claves: " + ", ".join(rechazadas) + " — no se guardó ningún cambio")
        return jsonify({"error": f"No se puede guardar {', '.join(rechazadas)} desde Configuración: las claves con "
                                 f"token, secret, password o key no se guardan por este medio. No se guardó ningún cambio.",
                        "claves_rechazadas": rechazadas}), 400
    err, d = _validar_config_put(d, get_config_dict())
    if err:
        return jsonify({"error": err[0], "clave": err[1]}), 400
    # Cuentas individuales: se validan ANTES que el resto (un rechazo no deja ningún registro
    # de otros cambios) y se vuelven a validar dentro de la transacción que las guarda.
    ind = [k for k in ("individuales_activas", "individuales_cantidad") if k in d]
    if "individuales_cantidad" in d:
        v = d["individuales_cantidad"].strip()
        if not _re_red.fullmatch(r"[0-9]{1,2}", v) or not (1 <= int(v) <= _IND_MAX):
            return jsonify({"error": f"La cantidad de individuales tiene que ser un número de 1 a {_IND_MAX}. "
                                     f"No se guardó ningún cambio.", "clave": "individuales_cantidad"}), 400
        d["individuales_cantidad"] = str(int(v))
    if ind:
        r = _ind_rechazo(_ind_abiertas_en(get_db()), *_ind_pedido(_ind_config(), d))
        if r:
            return jsonify({"error": r.msg, **r.extra}), r.status
    tope_log = None
    if _CFG_DESC_MAX in d:
        t = _tope_de_texto(d[_CFG_DESC_MAX])
        if t is None:
            return jsonify({"error": "El descuento máximo para mozos tiene que ser un número de 0 a 100, con hasta "
                                     "2 decimales. No se guardó ningún cambio.", "clave": _CFG_DESC_MAX}), 400
        antes_t = _tope_de_texto(get_config_dict().get(_CFG_DESC_MAX))
        antes_t = decimal.Decimal(100) if antes_t is None else antes_t
        d[_CFG_DESC_MAX] = _desc_pct_txt(t).replace(",", ".")
        if t != antes_t:
            tope_log = f"{_desc_pct_txt(antes_t)}% → {_desc_pct_txt(t)}%"
    redondeo_log = None
    for k, sector in (("comanda_cliente_cocina", "cocina"), ("comanda_cliente_barra", "barra")):
        if k in d:
            v = d[k]
            if isinstance(v, bool) or str(v).strip() not in ("0", "1"):
                return jsonify({"error": f"{k} tiene que ser 0 o 1"}), 400
            d[k] = str(v).strip()
    for k, sector in (("comanda_cliente_cocina", "cocina"), ("comanda_cliente_barra", "barra")):
        if k in d:
            antes = ((qone("SELECT valor FROM config WHERE clave=?", (k,)) or ["0"])[0]) or "0"
            if antes != d[k]:
                log_action(f"Cambió imprimir el nombre del cliente en la comanda de {sector}",
                           f"{'sí' if antes == '1' else 'no'} → {'sí' if d[k] == '1' else 'no'}")
    if "impresora_caja" in d:
        v = d["impresora_caja"].strip()
        if v not in _IMPRESORAS_CAJA:
            return jsonify({"error": "impresora_caja tiene que ser principal o barra. No se guardó ningún cambio.",
                            "clave": "impresora_caja"}), 400
        d["impresora_caja"] = v
    if "impresora_tabla" in d:
        v = d["impresora_tabla"]
        if not isinstance(v, str) or v.strip() not in TABLAS_IMPRESORA:
            return jsonify({"error": "impresora_tabla tiene que ser " + " o ".join(TABLAS_IMPRESORA)}), 400
        d["impresora_tabla"] = v.strip()
        antes_t = tabla_impresora({"impresora_tabla": (qone("SELECT valor FROM config WHERE clave='impresora_tabla'") or [""])[0]})
        if antes_t != d["impresora_tabla"]:
            log_action("Cambió la tabla de caracteres de la impresora",
                       f"{TABLAS_IMPRESORA[antes_t]} → {TABLAS_IMPRESORA[d['impresora_tabla']]}")
    if "mostrar_orden" in d:
        v = d["mostrar_orden"]
        if isinstance(v, bool) or str(v).strip() not in ("0", "1"):
            return jsonify({"error": "mostrar_orden tiene que ser 0 o 1"}), 400
        d["mostrar_orden"] = str(v).strip()
        antes_mo = (qone("SELECT valor FROM config WHERE clave='mostrar_orden'") or ["1"])[0]
        if antes_mo != d["mostrar_orden"]:
            log_action("Cambió mostrar orden en las grillas", f"{'sí' if antes_mo == '1' else 'no'} → {'sí' if d['mostrar_orden'] == '1' else 'no'}")
    if "redondeo_precios" in d:
        v = d["redondeo_precios"]
        try:
            assert not isinstance(v, bool) and str(v).strip().isdigit()
            v = int(str(v).strip())
            assert v in REDONDEOS_PERMITIDOS
        except Exception:
            return jsonify({"error": "Redondeo inválido: tiene que ser " + ", ".join(map(str, REDONDEOS_PERMITIDOS))}), 400
        antes_r = _redondeo_actual()
        d["redondeo_precios"] = str(v)
        if v != antes_r:
            redondeo_log = f"{antes_r} → {v}"
    if "medios_pago" in d:
        v = d["medios_pago"]
        lista = [str(x) for x in v] if isinstance(v, list) else str(v or "").split(",")
        lista = [x.strip().lower() for x in lista if x.strip() and x.strip().lower() not in MEDIOS_RETIRADOS]
        malos = [x for x in lista if x not in MEDIOS_PAGO]
        if malos:
            return jsonify({"error": f"Forma de pago desconocida: {', '.join(malos)}"}), 400
        medios = _parse_medios(",".join(lista))
        if not medios:
            return jsonify({"error": "Tiene que quedar al menos una forma de pago activa"}), 400
        antes = medios_activos()
        d["medios_pago"] = ",".join(medios)
        if medios != antes:
            log_action("Formas de pago activas", ", ".join(_MEDIO_NOMBRE[m] for m in medios))
    corte_log = None
    if "jornada_corte" in d:
        # HORA DE CORTE: cambia a que jornada pertenece cada venta. No se cambia con un
        # turno abierto (su ventana y la de su cierre se moverian a mitad del turno).
        v = str(d["jornada_corte"] or "").strip()
        try:
            hh, mm = (int(x) for x in v.split(":"))
            assert len(v) == 5 and 0 <= hh < 24 and 0 <= mm < 60
        except Exception:
            return jsonify({"error": "Hora de corte inválida: usá HH:MM (por ejemplo 08:00)"}), 400
        actual = str(_jornada_corte())[:-3].zfill(5)
        if v != actual:
            # Con cierres guardados (cualquier estado) NO se cambia: el corte vale para
            # todas las jornadas y los reportes anteriores cambiarian. Se registra el intento.
            _auto_cierre("al cambiar la hora de corte")     # un turno ya vencido se cierra antes
            n_cierres = int(qone("SELECT COUNT(*) FROM cierres_caja")[0] or 0)
            ap, c = _turno_actual()
            if n_cierres or (ap and not c):
                msg = ("No se puede cambiar la hora de corte porque ya hay cierres registrados; "
                       "los reportes anteriores cambiarían" if n_cierres else
                       f"No se puede cambiar la hora de corte ({actual}) con un turno abierto: "
                       f"cerrá la caja y cambiala antes de abrir el turno siguiente.")
                log_action("Intento de cambiar la hora de corte (rechazado)",
                           f"{actual} → {v} — " + (f"hay {n_cierres} cierre{'s' if n_cierres != 1 else ''} registrado{'s' if n_cierres != 1 else ''}"
                                                  if n_cierres else "turno abierto"))
                return jsonify({"error": msg}), 409
            corte_log = f"{actual} → {v}"
        d["jornada_corte"] = v
    caja_logs = []
    for k, defecto, accion in (("imprimir_caja", "1", "Cambió imprimir apertura y cierre de caja"),
                               ("impresora_caja", "principal", "Cambió la impresora de los impresos de caja"),
                               ("cierre_mostrar_esperado", "0", "Cambió mostrar el efectivo esperado al cierre de caja")):
        if k in d:
            antes = get_config_dict().get(k) or defecto
            if antes != d[k]:
                nom = {"1": "sí", "0": "no"}
                caja_logs.append((accion, f"{nom.get(antes, antes)} → {nom.get(d[k], d[k])}"))
    alias_logs = []
    for clave, nombre in _ALIAS_CFG:
        if clave in d:
            v = "" if d[clave] is None else d[clave]
            if not isinstance(v, str):
                return jsonify({"error": f"Revisá {nombre}: tiene que ser texto"}), 400
            v = _una_linea(v)
            if len(v) > _ALIAS_MAX:
                return jsonify({"error": f"Revisá {nombre}: hasta {_ALIAS_MAX} caracteres (tiene {len(v)})"}), 400
            antes = ((qone("SELECT valor FROM config WHERE clave=?", (clave,)) or [""])[0]) or ""
            d[clave] = v
            if v != antes:
                alias_logs.append((f"Cambió {nombre[3:] if nombre.startswith('el ') else nombre}",
                                   f"«{antes or '(vacío)'}» → «{v or '(vacío)'}»"))
    if "mostrar_alias_pre_ticket" in d:
        v = str(d["mostrar_alias_pre_ticket"]).strip()
        if v not in ("0", "1"):
            return jsonify({"error": "mostrar_alias_pre_ticket tiene que ser 0 o 1"}), 400
        antes = ((qone("SELECT valor FROM config WHERE clave='mostrar_alias_pre_ticket'") or ["0"])[0]) or "0"
        d["mostrar_alias_pre_ticket"] = v
        if v != antes:
            alias_logs.append(("Cambió mostrar el alias en el pre-ticket", f"{'sí' if antes == '1' else 'no'} → {'sí' if v == '1' else 'no'}"))
    if ind:
        # Las filas de individuales y TODAS las claves del pedido en una sola transacción:
        # una apertura de individual simultánea espera su turno y ve la config ya guardada.
        def escribir(db):
            antes = _ind_config_en(db)
            act, n = _ind_pedido(antes, d)
            _ind_sincronizar_en(db, act, n)
            if act and "individuales_cantidad" not in d:
                d["individuales_cantidad"] = str(n)         # queda guardada la cantidad con que se prendió
            for k, v in d.items():
                db.execute("INSERT OR REPLACE INTO config (clave,valor) VALUES (?,?)", (k, v))
            if act != antes["activas"]:
                _log_en(db, "Cambió las cuentas individuales",
                        f"{'sí' if antes['activas'] else 'no'} → {'sí' if act else 'no'}" + (f" ({n})" if act else ""))
            elif n != antes["cantidad"]:
                _log_en(db, "Cambió la cantidad de cuentas individuales", f"{antes['cantidad']} → {n}")
        try:
            with _tx() as db:
                escribir(db)
        except _Rechazo as r:
            return jsonify({"error": r.msg, **r.extra}), r.status
        except sqlite3.OperationalError as ex:
            if _base_ocupada(ex):
                return jsonify({"error": "Otro usuario está guardando cambios: probá de nuevo. No se guardó ningún cambio."}), 409
            raise
    else:
        for k, v in d.items():
            q("INSERT OR REPLACE INTO config (clave,valor) VALUES (?,?)", (k, v))
    for accion, detalle in caja_logs + alias_logs:
        log_action(accion, detalle)
    if redondeo_log:
        log_action("Cambió el redondeo de precios", redondeo_log)
    if corte_log:
        log_action("Cambió la hora de corte", f"{corte_log} (vale para todas las jornadas, también las anteriores)")
    if tope_log:
        log_action("Cambió el descuento máximo para mozos", tope_log)
    return jsonify({"ok":True})

@app.get("/api/local-ip")
def get_local_ip():
    """URL de la carta digital (Configuracion: QR en pantalla e impreso). Misma eleccion de
    IP que el QR de acceso: red local privada, sin adaptadores virtuales, nunca localhost."""
    validas = _elegir_ips_lan(_interfaces_red(), _local_ip())
    if not validas:
        return jsonify({"error": "No se detectó la red local de esta PC (Wi-Fi o cable): "
                                 "el QR de la carta necesita la dirección de la red."}), 503
    ip = validas[0]["ip"]
    return jsonify({"ip": ip, "url": f"http://{ip}:{_PORT}/carta"})

@app.get("/api/acceso-movil")
@auth_required
def acceso_movil():
    """URL/s para entrar al sistema desde un celular o tablet de la red del local
    (QR del encabezado de Mesas): http://<IP de la LAN>:<puerto real del servidor>."""
    if g.user["rol"] not in ("caja", "admin", "owner"):
        return jsonify({"error": "El QR de acceso es solo para caja, administración y owner"}), 403
    validas = _elegir_ips_lan(_interfaces_red(), _local_ip())
    if not validas:
        return jsonify({"error": "No se detectó la red local de esta PC (Wi-Fi o cable). "
                                 "Conectala a la red del local y volvé a intentar."}), 503
    urls = [{"url": f"http://{i['ip']}:{_PORT}", "ip": i["ip"],
             "interfaz": i.get("nombre") or i.get("descripcion") or "Red local", "principal": n == 0}
            for n, i in enumerate(validas)]
    return jsonify({"puerto": _PORT, "principal": urls[0]["url"], "urls": urls})

@app.post("/api/shortcut")
@auth_required
def create_shortcut():
    if g.user["rol"] not in ("admin","owner"): return jsonify({"error":"Sin permiso"}), 403
    cfg    = get_config_dict()
    nombre = cfg.get("nombre_local", "Comedor & Bar")

    # Ruta del escritorio vía registro de Windows
    try:
        import winreg
        key     = winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders")
        desktop = winreg.QueryValueEx(key, "Desktop")[0]
    except Exception:
        desktop = os.path.join(os.path.expanduser("~"), "Desktop")

    # Convertir logo a .ico si existe
    icon_line = ""
    logo = cfg.get("logo", "")
    if logo:
        logo_file = BASE_DIR / "public" / logo.lstrip("/")
        if logo_file.exists():
            try:
                from PIL import Image
                img = Image.open(logo_file).convert("RGBA")
                img.thumbnail((256, 256), Image.LANCZOS)
                ico_path = BASE_DIR / "uploads" / "shortcut_icon.ico"
                img.save(str(ico_path), format="ICO",
                         sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
                icon_line = f"IconFile={ico_path}\nIconIndex=0\n"
            except Exception:
                pass

    lnk_path = os.path.join(desktop, f"{nombre}.lnk")

    try:
        import win32com.client
        shell = win32com.client.Dispatch("WScript.Shell")
        lnk   = shell.CreateShortCut(lnk_path)
        if getattr(sys, 'frozen', False):
            # Modo exe: el shortcut apunta al ejecutable directamente
            lnk.TargetPath       = str(sys.executable)
            lnk.Arguments        = ""
        else:
            lnk.TargetPath       = "wscript.exe"
            lnk.Arguments        = f'"{BASE_DIR / "iniciar_oculto.vbs"}"'
        lnk.WorkingDirectory = str(BASE_DIR)
        lnk.Description      = f"Iniciar {nombre}"
        if icon_line:
            ico_path = str(BASE_DIR / "uploads" / "shortcut_icon.ico")
            lnk.IconLocation = f"{ico_path},0"
        lnk.Save()
    except Exception:
        # Fallback: acceso directo URL sin ícono personalizado
        lnk_path = os.path.join(desktop, f"{nombre}.url")
        with open(lnk_path, "w", encoding="utf-8") as f:
            f.write(f"[InternetShortcut]\nURL=http://localhost:3000\n")

    return jsonify({"ok": True, "path": lnk_path})

# ─── RESERVAS ─────────────────────────────────────────────────────────────────
_MSG_IND_RESERVA = "Las cuentas individuales no se reservan: elegí una mesa"

def _reserva_a_individual(d):
    """Las individuales quedan fuera de reservas (D18)."""
    mid = d.get("mesa_id") if isinstance(d, dict) else None
    if mid in (None, "") or isinstance(mid, (bool, list, dict)):
        return False
    return bool(qone("SELECT 1 FROM mesas WHERE id=? AND tipo='individual'", (mid,)))
@app.get("/api/reservas")
@auth_required
def get_reservas():
    mes   = request.args.get("mes")   # YYYY-MM
    fecha = request.args.get("fecha") # YYYY-MM-DD
    if mes:
        return jsonify(rows_to_list(q("""SELECT rv.*,m.nombre AS mesa_nombre FROM reservas rv
                                         LEFT JOIN mesas m ON m.id=rv.mesa_id
                                         WHERE rv.fecha LIKE ? ORDER BY rv.fecha,rv.hora""", (mes + "-%",))))
    fecha = fecha or date.today().isoformat()
    return jsonify(rows_to_list(q("""SELECT rv.*,m.nombre AS mesa_nombre FROM reservas rv
                                     LEFT JOIN mesas m ON m.id=rv.mesa_id
                                     WHERE rv.fecha=? ORDER BY rv.hora""", (fecha,))))

@app.post("/api/reservas")
@auth_required
def create_reserva():
    d = request.json or {}
    if _reserva_a_individual(d): return jsonify({"error": _MSG_IND_RESERVA}), 400
    uid = insert("INSERT INTO reservas (nombre,telefono,pax,fecha,hora,mesa_id,notas) VALUES (?,?,?,?,?,?,?)",
                 (d["nombre"],d.get("telefono",""),int(d.get("pax",2)),d["fecha"],d["hora"],d.get("mesa_id"),d.get("notas","")))
    return jsonify({"id":uid})

@app.put("/api/reservas/<int:rid>")
@auth_required
def update_reserva(rid):
    d = request.json or {}
    if _reserva_a_individual(d): return jsonify({"error": _MSG_IND_RESERVA}), 400
    q("UPDATE reservas SET nombre=?,telefono=?,pax=?,fecha=?,hora=?,mesa_id=?,estado=?,notas=? WHERE id=?",
      (d["nombre"],d.get("telefono",""),int(d.get("pax",2)),d["fecha"],d["hora"],
       d.get("mesa_id"),d.get("estado","pendiente"),d.get("notas",""),rid))
    return jsonify({"ok":True})

@app.delete("/api/reservas/<int:rid>")
@auth_required
def delete_reserva(rid):
    q("DELETE FROM reservas WHERE id=?", (rid,))
    return jsonify({"ok":True})

# ─── ESC/POS ─────────────────────────────────────────────────────────────────
# Tabla de caracteres de la impresora (Configuración, clave impresora_tabla):
#   "pc850"       -> FS . + ESC t 2 al iniciar cada trabajo y ¡ ¿ sin reemplazar (por defecto)
#   "sin_cambios" -> solo ESC @ y ¡ ¿ -> ! ? (como hasta 1.0.14)
TABLAS_IMPRESORA = {"pc850": "PC850 (recomendada)", "sin_cambios": "Sin cambios (como hoy)"}
TABLA_IMPRESORA_DEFECTO = "pc850"

def tabla_impresora(cfg):
    v = str((cfg or {}).get("impresora_tabla") or "").strip()
    return v if v in TABLAS_IMPRESORA else TABLA_IMPRESORA_DEFECTO

import unicodedata as _unicodedata

def _nfc(s):
    """Tilde suelta -> letra compuesta: «Sofi\u0301a» (i + acento combinante, como mandan algunos teclados
    o textos pegados) pasa a «Sofía». Es el único normalizador de la impresión: ESCPOS.text lo aplica antes de
    codificar a PC850 (si no, el acento suelto sale como «?») y los cálculos de ancho de columnas lo usan
    para medir lo mismo que se imprime. Un texto ya normal (NFC) no cambia: bytes idénticos."""
    return _unicodedata.normalize("NFC", str(s))

class ESCPOS:
    ESC = b'\x1b'; GS = b'\x1d'; FS = b'\x1c'

    def __init__(self): self._buf = bytearray(); self._tabla = None

    def init(self, cfg=None):
        """Inicio de cada trabajo: ESC @ y, con la tabla «pc850» de Configuración (la que vale
        si no se tocó la opción), FS . (sale del modo kanji/chino que algunas impresoras traen
        de fábrica y que se come el byte siguiente a cada acento) + ESC t 2 (tabla PC850).
        Con «sin_cambios», o sin cfg, solo ESC @: exactamente lo de antes."""
        self._buf += self.ESC + b'@'
        self._tabla = tabla_impresora(cfg) if cfg is not None else "sin_cambios"
        if self._tabla == "pc850":
            self._buf += self.FS + b'.' + self.ESC + b't' + bytes([2])
        return self

    def align(self, a):   # 0=izq 1=centro 2=der
        self._buf += self.ESC + b'a' + bytes([a]); return self

    def bold(self, on=True):
        self._buf += self.ESC + b'E' + bytes([1 if on else 0]); return self

    def size(self, w=1, h=1):   # 1-8
        n = ((min(w,8)-1) << 4) | (min(h,8)-1)
        self._buf += self.GS + b'!' + bytes([n]); return self

    # Caracteres que algunas impresoras no manejan bien (puntuación invertida española)
    # cp850 no tiene guiones largos: "Rubia – Pinta" sale "Rubia - Pinta" (no "Rubia ? Pinta")
    _NORMALIZE = str.maketrans({'¡': '!', '¿': '?', '–': '-', '—': '-'})
    # Con la tabla PC850 pedida al iniciar, ¡ (0xAD) y ¿ (0xA8) salen bien: solo los guiones
    _NORMALIZE_PC850 = str.maketrans({'–': '-', '—': '-'})

    # Caracteres de control (ESC, GS, FS, DLE...) en un texto: la impresora los tomaria como
    # comandos. Se quitan todos menos el salto de linea; el tab pasa a espacio. Un texto sin
    # caracteres de control sale byte por byte igual que antes.
    _CONTROL = {c: None for c in list(range(0, 32)) + [127] if c not in (9, 10)}
    _CONTROL[9] = ' '

    def text(self, s):
        tr = self._NORMALIZE_PC850 if self._tabla == "pc850" else self._NORMALIZE
        self._buf += _nfc(s).translate(self._CONTROL).translate(tr).encode('cp850', errors='replace'); return self

    def lf(self, n=1):
        self._buf += b'\n' * n; return self

    def feed(self, n=4):
        self._buf += self.ESC + b'd' + bytes([n]); return self

    def cut(self):
        self._buf += self.GS + b'V\x41\x03'; return self

    def barcode128(self, data: str, height_dots: int = 32, module_w: int = 2):
        """CODE128 nativo ESC/POS. height_dots ≈ 4 mm a 203 dpi."""
        self._buf += self.GS + b'h' + bytes([min(max(height_dots, 1), 255)])
        self._buf += self.GS + b'w' + bytes([min(max(module_w,     1),   6)])
        self._buf += self.GS + b'H' + bytes([0])          # sin texto HRI
        self._buf += self.GS + b'f' + bytes([0])          # fuente HRI A
        payload = b'{B' + data.encode('ascii', errors='replace')
        self._buf += self.GS + b'k' + bytes([73, len(payload)]) + payload
        return self

    def image_raster(self, path, max_w=576, center=False, paper_w=576):
        try:
            from PIL import Image
            img = Image.open(path).convert('1')
            if img.width > max_w:
                ratio = max_w / img.width
                img = img.resize((max_w, int(img.height * ratio)), Image.LANCZOS)
            w, h   = img.width, img.height
            img_bw = (w + 7) // 8

            if center:
                full_bw = (paper_w + 7) // 8
                pad_bw  = max(0, (full_bw - img_bw) // 2)
            else:
                full_bw = img_bw
                pad_bw  = 0

            header = (self.GS + b'v0' + bytes([0]) +
                      struct.pack('<H', full_bw) + struct.pack('<H', h))
            data = bytearray()
            for y in range(h):
                data += b'\x00' * pad_bw
                for bx in range(img_bw):
                    byte = 0
                    for bit in range(8):
                        x = bx * 8 + bit
                        if x < w and img.getpixel((x, y)) == 0:
                            byte |= (0x80 >> bit)
                    data.append(byte)
                right = full_bw - pad_bw - img_bw
                data += b'\x00' * right
            self._buf += header + bytes(data)
        except Exception as ex:
            print(f"ERROR en image_raster(): no se pudo generar el logo desde '{path}': {ex}")
            log_action("ERROR: fallo al generar logo de ticket", f"{path}: {ex}")
        return self

    def image_pil(self, img):
        """Envía una PIL Image (modo '1') como raster."""
        w, h = img.width, img.height
        bw = (w + 7) // 8
        self._buf += (self.GS + b'v0' + bytes([0]) +
                      struct.pack('<H', bw) + struct.pack('<H', h))
        for y in range(h):
            for bx in range(bw):
                byte = 0
                for bit in range(8):
                    x = bx * 8 + bit
                    if x < w and img.getpixel((x, y)) == 0:
                        byte |= (0x80 >> bit)
                self._buf.append(byte)
        return self

    def build(self): return bytes(self._buf)


def _barcode_str(nombre: str, dt) -> str:
    """
    Genera un string ASCII ≤23 chars para CODE128 en el ticket de bar.
    Formato: 'NOMBRE(12)|DDMMYYHHmm'
    A 203 dpi con module_w=2 → exactamente 576 dots = ancho del papel.
    """
    import unicodedata
    clean = unicodedata.normalize('NFKD', nombre)
    clean = ''.join(c for c in clean if 0x20 <= ord(c) < 0x7F)
    clean = ' '.join(clean.split())[:12]          # máx 12 chars sin espacios dobles
    ts    = dt.strftime('%d%m%y%H%M')             # DDMMYYHHmm  (10 chars)
    return f"{clean}|{ts}"                         # total ≤ 23 chars


def _build_vale(logo_path, nombre, desc, precio_str, hora_str, pago_str=None):
    """Genera un bitmap 576px con logo izquierda / detalle derecha.
    pago_str (1.0.21): «Pago: Efectivo», debajo del precio. Sin él, el vale de siempre."""
    from PIL import Image, ImageDraw, ImageFont
    import os

    FULL_W = 576
    LOGO_W = 190
    GAP    = 14
    TEXT_X = LOGO_W + GAP
    PAD    = 10

    def try_font(names, size):
        bases = [r"C:\Windows\Fonts", "/usr/share/fonts/truetype/liberation",
                 "/usr/share/fonts/truetype/dejavu"]
        for name in names:
            for base in bases:
                try:
                    return ImageFont.truetype(os.path.join(base, name), size)
                except Exception:
                    pass
        try:
            return ImageFont.load_default(size=size)
        except Exception:
            return ImageFont.load_default()

    f_nombre = try_font(["arialbd.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"], 52)
    f_precio = try_font(["arialbd.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"], 36)
    f_hora   = try_font(["arial.ttf",   "LiberationSans-Regular.ttf", "DejaVuSans.ttf"],   19)
    f_desc   = try_font(["arial.ttf",   "LiberationSans-Regular.ttf", "DejaVuSans.ttf"],   18)
    f_pago   = try_font(["arialbd.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"], 24) if pago_str else None

    # Logo
    logo = Image.open(logo_path).convert('L')
    lh = int(logo.height * LOGO_W / logo.width)
    logo = logo.resize((LOGO_W, lh), Image.LANCZOS)

    # Bloques de texto y su alto
    tmp  = Image.new('L', (FULL_W, 600), 255)
    dtmp = ImageDraw.Draw(tmp)

    TEXT_W = FULL_W - TEXT_X

    def th(txt, font):
        bb = dtmp.textbbox((0, 0), txt, font=font)
        return bb[3] - bb[1]

    def tw(txt, font):
        bb = dtmp.textbbox((0, 0), txt, font=font)
        return bb[2] - bb[0]

    def wrap(txt, font, max_w):
        words = txt.split()
        lines, cur = [], ""
        for w in words:
            test = (cur + " " + w).strip()
            if tw(test, font) <= max_w:
                cur = test
            else:
                if cur:
                    lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
        return lines or [txt]

    # Nombre puede ocupar varias líneas
    nombre_lines = wrap(nombre, f_nombre, TEXT_W)

    rows = []
    for i, ln in enumerate(nombre_lines):
        rows.append((ln, f_nombre, 4 if i < len(nombre_lines) - 1 else 6))
    if desc:
        rows.append((desc, f_desc, 4))
    rows.append((precio_str, f_precio, 4))
    if pago_str:
        rows.append((pago_str, f_pago, 4))
    rows.append((hora_str,   f_hora,   0))

    text_block_h = sum(th(t, f) + sp for t, f, sp in rows)
    total_h = max(lh, text_block_h) + PAD * 2

    # Canvas blanco
    img  = Image.new('L', (FULL_W, total_h), 255)
    img.paste(logo, (0, (total_h - lh) // 2))

    draw = ImageDraw.Draw(img)
    y = (total_h - text_block_h) // 2
    for txt, font, spacing in rows:
        draw.text((TEXT_X, y), txt, fill=0, font=font)
        y += th(txt, font) + spacing

    return img.convert('1')


def _enviar_impresora(datos: bytes, cfg: dict):
    ip     = cfg.get('printer_ip','').strip()
    nombre = cfg.get('printer_nombre','POS').strip() or 'POS'
    if ip:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(5)
        s.connect((ip, 9100))
        s.sendall(datos)
        s.close()
    else:
        import win32print
        h = win32print.OpenPrinter(nombre)
        try:
            win32print.StartDocPrinter(h, 1, ("BAR", None, "RAW"))
            win32print.StartPagePrinter(h)
            win32print.WritePrinter(h, datos)
            win32print.EndPagePrinter(h)
            win32print.EndDocPrinter(h)
        finally:
            win32print.ClosePrinter(h)


# Motivo legible de una falla de impresora (1.0.21). Antes la pantalla mostraba str(ex) tal
# cual: «(1801, 'OpenPrinter', 'El nombre de la impresora no es válido.')», «timed out»,
# «[Errno 11001] getaddrinfo failed». Ahora el motivo sin código técnico, con qué revisar;
# el texto crudo queda en el Registro («Error de impresora») para soporte. Una excepción
# que no se reconoce sale como antes (str(ex)).
_WINERR_IMPRESORA = {
    1801: "Windows no encuentra la impresora «{nombre}»: revisá el nombre en Configuración › Sectores de Comanda",
    5:    "Windows no dio permiso para usar la impresora «{nombre}»",
    1722: "el servicio de impresión de Windows no responde: reiniciá la PC o la cola de impresión",
    1726: "el servicio de impresión de Windows no responde: reiniciá la PC o la cola de impresión",
    1797: "falta el controlador de la impresora «{nombre}» en Windows",
}
_SOCK_ERR_INALCANZABLE = {10051, 10065, 113, 101}    # red / equipo inalcanzable (Windows y Linux)

def _motivo_impresora(ex, cfg=None):
    """Texto para la pantalla a partir de la excepción de _enviar_impresora (sin códigos)."""
    cfg    = cfg or {}
    ip     = str(cfg.get("printer_ip") or "").strip()
    nombre = str(cfg.get("printer_nombre") or "").strip() or "POS"
    if isinstance(ex, ImportError):
        return "falta el componente de impresión de Windows: ejecutá INSTALAR.bat"
    if type(ex).__module__ == "pywintypes" or (
            len(getattr(ex, "args", ())) == 3 and isinstance(ex.args[0], int) and isinstance(ex.args[1], str)
            and isinstance(ex.args[2], str) and not isinstance(ex, OSError)):
        cod = ex.args[0] if ex.args else None
        if cod in _WINERR_IMPRESORA:
            return _WINERR_IMPRESORA[cod].format(nombre=nombre)
        txt = str(ex.args[2] if len(ex.args) >= 3 else "").strip().rstrip(".")
        return (f"Windows no pudo usar la impresora «{nombre}»" + (f": {txt[:1].lower() + txt[1:]}" if txt else ""))
    if ip:
        if isinstance(ex, (socket.timeout, TimeoutError)):
            return f"la impresora de red ({ip}) no responde: revisá que esté prendida y conectada"
        if isinstance(ex, ConnectionRefusedError):
            return f"la impresora de red ({ip}) rechazó la conexión: revisá la IP en Configuración › Sectores de Comanda"
        if isinstance(ex, socket.gaierror):
            return f"no se encuentra «{ip}» en la red: revisá la IP en Configuración › Sectores de Comanda"
        if isinstance(ex, OSError) and (getattr(ex, "winerror", None) in _SOCK_ERR_INALCANZABLE
                                        or getattr(ex, "errno", None) in _SOCK_ERR_INALCANZABLE):
            return f"no se llega a la impresora de red ({ip}): revisá el cable o el wifi"
        if isinstance(ex, (ConnectionResetError, BrokenPipeError, ConnectionAbortedError)):
            return f"se cortó la conexión con la impresora de red ({ip})"
    return str(ex)

def _fallo_impresora(ex, cfg=None, que="Impresión"):
    """Motivo legible para la respuesta + línea «Error de impresora» en el Registro con el
    texto crudo (que: «Comanda cocina», «Ficha de barra»…)."""
    try:
        log_action("Error de impresora", f"{que}: {type(ex).__name__}: {ex}")
    except Exception:
        pass
    return _motivo_impresora(ex, cfg)


# ─── IMPRESOS DE CAJA (1.0.21): apertura, reapertura y cierre ─────────────────
# La pantalla los pide DESPUÉS de abrir, reabrir, cerrar o cargar el conteo de un cierre automático:
# esas rutas no cambian, y una falla de la impresora nunca deshace ni demora la operación.
#   - config imprimir_caja: «0» = no se imprime, no se avisa y no hay botones (como la 1.0.20). Ausente = sí.
#   - config impresora_caja: principal (por defecto) o barra (con lo que barra tenga vacío, la principal).
#   - impresiones_caja: una fila por impreso que SALIÓ (si falla, no queda nada).
_LINEA_CAJA = 42
_IMPRESORAS_CAJA = ("principal", "barra")
_NOMBRES_FABRICA = ("", "POS", "POS-80C")      # printer_nombre de una instalación que nunca eligió impresora
_QUE_CAJA = {"apertura": "la apertura", "reapertura": "la reapertura", "cierre": "el cierre"}

def _cfg_impresora_caja(cfg):
    """La config con la impresora que usan los impresos de caja puesta en printer_ip/printer_nombre."""
    c = dict(cfg)
    if str(cfg.get("impresora_caja") or "").strip() == "barra":
        if str(cfg.get("printer_ip_barra") or "").strip():
            c["printer_ip"] = cfg["printer_ip_barra"]
        if str(cfg.get("printer_nombre_barra") or "").strip():
            c["printer_nombre"] = cfg["printer_nombre_barra"]
    return c

def _hay_impresora(cfg):
    """False solo si el local no tiene impresora: sin IP, con el nombre vacío o el de fábrica, y Windows no
    tiene ninguna con ese nombre. Una IP o un nombre elegido por el usuario cuentan como impresora (si
    falla, se avisa)."""
    nombre = str(cfg.get("printer_nombre") or "").strip()
    if str(cfg.get("printer_ip") or "").strip() or nombre not in _NOMBRES_FABRICA:
        return True
    try:
        import win32print
    except ImportError:
        return False
    try:
        win32print.ClosePrinter(win32print.OpenPrinter(nombre or "POS"))
        return True
    except Exception as ex:
        return getattr(ex, "winerror", None) != 1801       # 1801 = no existe; otra falla: la impresora está

def _caja_imprime(cfg):
    return str(cfg.get("imprimir_caja") or "1").strip() != "0" and _hay_impresora(_cfg_impresora_caja(cfg))

_CAJA_SIMBOLOS = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2026": "...", "\u2013": "-",
                                "\u2014": "-", "\u2022": "-", "\u20ac": "EUR", "\u00a0": " "})

def _txt_caja(s):
    """Una línea que la térmica puede imprimir: tildes compuestas, comillas y puntos suspensivos comunes, y
    sin lo que no está en PC850 (emojis: se quitan, no salen como «?»)."""
    s = _nfc(s).translate(_CAJA_SIMBOLOS)
    s = "".join(ch if ch.isprintable() else " " for ch in s).encode("cp850", "ignore").decode("cp850")
    return " ".join(s.split())

def _plata_caja(x, sym):
    s = _fmt_plata(x, _txt_caja(sym))
    return s[:-3] if s.endswith(",00") else s

def _fh_caja(ts):
    try:
        return datetime.fromisoformat(str(ts).strip().replace(" ", "T")[:19]).strftime("%d/%m/%Y %H:%M")
    except ValueError:
        return str(ts or "")

class _PapelCaja:
    """Impreso de caja de 42 columnas, con el mismo inicio, tabla y corte que el pre-ticket."""
    def __init__(self, cfg, titulo, jornada, subtitulo=None):
        self.sym = cfg.get("moneda", "$")
        self.e = ESCPOS().init(cfg)
        self.e.align(1).bold(True).size(1, 2).text(titulo + "\n").size(1, 1).bold(False)
        self.e.text((subtitulo or f"Jornada del {jornada[8:10]}/{jornada[5:7]}/{jornada[:4]}") + "\n").align(0)
    def texto(self, s, negrita=False):
        for parte in textwrap.wrap(_txt_caja(s), _LINEA_CAJA, break_on_hyphens=False):
            if negrita: self.e.bold(True)
            self.e.text(parte + "\n")
            if negrita: self.e.bold(False)
    def raya(self):
        self.e.text("-" * _LINEA_CAJA + "\n")
    def fila(self, izq, der, negrita=False):
        if negrita: self.e.bold(True)
        self.e.text(izq + " " * max(1, _LINEA_CAJA - len(izq) - len(der)) + der + "\n")
        if negrita: self.e.bold(False)
    def plata(self, izq, x, negrita=False):
        self.fila(izq, _plata_caja(x, self.sym), negrita)
    def bytes(self):
        return self.e.feed(3).cut().build()

def _nombre_usuario(uid):
    u = qone("SELECT nombre FROM usuarios WHERE id=?", (uid,))
    return (u["nombre"] if u else "") or "-"

def _papel_apertura(cfg, ap):
    p = _PapelCaja(cfg, "APERTURA DE CAJA", ap["fecha"])
    p.raya()
    p.texto(f"Abierta: {_fh_caja(ap['created_at'])}")
    p.texto(f"Usuario: {_nombre_usuario(ap['usuario_id'])}")
    p.raya()
    p.plata("Fondo inicial", ap.get("fondo_inicial") or 0, True)
    return p.bytes()

def _papel_reapertura(cfg, c):
    p = _PapelCaja(cfg, "REAPERTURA DE CAJA", c["fecha"])
    p.raya()
    p.texto(f"Reabierta: {_fh_caja(c['reabierto_at'])}")
    p.texto(f"Usuario: {c.get('reabierto_por') or '-'}")
    p.texto(f"Motivo: {_txt_caja(c.get('reabierto_motivo') or '') or 'sin motivo'}")
    p.raya()
    p.plata("Fondo inicial (sin cambios)", c.get("fondo_inicial") or 0, True)
    return p.bytes()

def _resultado_cierre(c, sym):
    """Observación del cierre según el efectivo contado."""
    if c.get("efectivo_no_contado"):
        return "Efectivo sin contar"
    d = round(float(c.get("diferencia") or 0), 2)
    return "Sin diferencia" if abs(d) < 0.005 else f"{'Faltante' if d < 0 else 'Sobrante'} {_plata_caja(abs(d), sym)}"

def _papel_cierre(cfg, c):
    """El cierre tal como quedó guardado. Cocina y Barra salen de la ventana exacta del cierre
    (_ventana_de_cierre) y concilian con su total: Cocina + Barra - Descuentos (+ Ajuste, si algo se
    modificó después) = Total. El efectivo esperado (el guardado) sale solo con cierre_mostrar_esperado."""
    p = _PapelCaja(cfg, "CIERRE DE CAJA", c["fecha"])
    if c["reabierta"]:
        p.texto(f"REEMPLAZADO: reabierto {_fh_caja(c.get('reabierto_at'))}", True)
    p.raya()
    if c.get("cierre_automatico"):
        p.texto(f"Cierre automático (corte {_txt_corte(c['fecha'])})")
        p.texto(f"{'No se pudo contar' if c['conteo_estado'] == 'sin_contar' else 'Contado'}: {_fh_caja(c['conteo_at'])}")
        p.texto(f"Usuario: {c.get('conteo_por') or '-'}")
    else:
        p.texto(f"Cerrado: {_fh_caja(c['created_at'])}")
        p.texto(f"Usuario: {_nombre_usuario(c['usuario_id'])}")
    p.raya()
    total = float(c["total_ventas"] or 0)
    # efectivo cobrado = lo que el cierre sumó al fondo inicial (los importes guardados, no se recalculan)
    efectivo = round(float(c["efectivo_esperado"] or 0) - float(c["fondo_inicial"] or 0), 2)
    p.plata("Total ventas", total, True)
    p.plata("  Efectivo", efectivo)
    p.plata("  Transferencia", c["transferencia"] or 0)
    if float(c["tarjeta"] or 0) or "tarjeta" in medios_activos():
        p.plata("  Tarjeta", c["tarjeta"] or 0)
    p.raya()
    v = _ventas_por_sector(_ventana_de_cierre(c))
    sect = {s["sector"]: s for s in v["sectores"]}
    for k in ["cocina", "barra"] + [x for x in sect if x not in _ORDEN_SECTORES]:
        s = sect.get(k) or {"importe": 0}
        p.plata(_txt_caja(k.capitalize()), s["importe"])
        if (s.get("mostrador") or {}).get("importe"):
            p.e.text(f"  (mostrador {_plata_caja(s['mostrador']['importe'], p.sym)})\n")
    if v["descuentos"]:
        p.plata("Descuentos", -v["descuentos"])
    ajuste = round(total - (v["subtotal"] - v["descuentos"]), 2)
    if abs(ajuste) >= 0.005:
        p.plata("Ajuste", ajuste)
    p.plata("= Total", total, True)
    p.raya()
    p.plata("Fondo inicial", c["fondo_inicial"] or 0)
    if _muestra_esperado(cfg):
        p.plata("Efectivo esperado", c["efectivo_esperado"] or 0)
    if c.get("efectivo_no_contado"):
        p.fila("Efectivo contado", "Sin contar")
    else:
        p.plata("Efectivo contado", c["efectivo"] or 0)
    p.texto(f"Obs.: {_resultado_cierre(c, p.sym)}", True)
    if _txt_caja(c.get("observaciones") or ""):
        p.texto(f"Obs.: {c['observaciones']}")
    return p.bytes()

def _cierre_imprimible(c):
    """(mensaje, status) si ese cierre no se puede imprimir; None si se puede."""
    if not c:
        return "Cierre no encontrado", 404
    if (c.get("version_calculo") or 1) < 2:
        return "Ese cierre es de una versión anterior (otro cálculo): no se puede imprimir", 409
    if c.get("conteo_estado") == "pendiente":
        return "El cierre automático se imprime al cargar el conteo del efectivo", 409
    return None

@app.get("/api/caja/impresion")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def caja_impresion_estado():
    """Para los botones Reimprimir: {activa, impreso_at} del cierre ?cierre=<id> o, sin él, de la apertura
    del turno abierto. activa = la impresión de caja está prendida, hay impresora y eso se puede imprimir."""
    cid = request.args.get("cierre", type=int)
    if cid is None:
        ap = _estado_caja()["turno"]
        tipo, ref, puede = "apertura", ap["id"] if ap else 0, bool(ap)
    else:
        c = row_to_dict(qone("SELECT * FROM cierres_caja WHERE id=?", (cid,)))
        tipo, ref, puede = "cierre", cid, _cierre_imprimible(c) is None
    u = qone("SELECT impreso_at FROM impresiones_caja WHERE tipo=? AND ref_id=? ORDER BY id DESC LIMIT 1", (tipo, ref))
    return jsonify({"activa": puede and _caja_imprime(get_config_dict()), "impreso_at": u["impreso_at"] if u else None})

@app.post("/api/caja/imprimir")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def caja_imprimir():
    """{tipo: apertura | reapertura | cierre, id: del cierre (reapertura y cierre)}. La apertura es la del
    turno abierto. Con la impresión de caja apagada o sin impresora: {ok, impreso: false}, sin error."""
    d = request.get_json(silent=True)
    d = d if isinstance(d, dict) else {}
    tipo, cid = d.get("tipo"), d.get("id")
    if not isinstance(tipo, str) or tipo not in _QUE_CAJA:
        return jsonify({"error": "tipo tiene que ser apertura, reapertura o cierre"}), 400
    if tipo != "apertura" and (isinstance(cid, bool) or not isinstance(cid, int)):
        return jsonify({"error": "Falta el id del cierre"}), 400
    cfg = get_config_dict()
    if not _caja_imprime(cfg):
        return jsonify({"ok": True, "impreso": False})
    if tipo == "apertura":
        fila = _estado_caja()["turno"]
        if not fila:
            return jsonify({"error": "No hay un turno abierto"}), 409
    else:
        fila = row_to_dict(qone("SELECT * FROM cierres_caja WHERE id=?", (cid,)))
        no = _cierre_imprimible(fila)
        if no is None and tipo == "reapertura" and not fila["reabierta"]:
            no = ("Ese cierre no fue reabierto", 409)
        if no:
            return jsonify({"error": no[0]}), no[1]
    cfg = _cfg_impresora_caja(cfg)
    datos = {"apertura": _papel_apertura, "reapertura": _papel_reapertura, "cierre": _papel_cierre}[tipo](cfg, fila)
    try:
        _enviar_impresora(datos, cfg)
    except Exception as ex:
        return jsonify({"error": _fallo_impresora(ex, cfg, f"{tipo.capitalize()} de caja")}), 500
    ahora = _ts(_ahora())
    q("INSERT INTO impresiones_caja (tipo, ref_id, impreso_at, usuario) VALUES (?,?,?,?)",
      (tipo, fila["id"], ahora, g.user.get("nombre", "")))
    log_action(f"Imprimió {_QUE_CAJA[tipo]} de caja", f"Jornada {fila['fecha']}")
    return jsonify({"ok": True, "impreso": True, "impreso_at": ahora})


# ─── RESUMEN DEL REPORTE (1.0.21): impreso corto, directo a la impresora de caja ──
# Por jornada: total, medios, sectores, descuentos, cierre y excepciones. Las líneas de ventas son fijas: el
# largo no depende de cuántas mesas hubo. No tiene que ver con imprimir_caja (esa clave es de los impresos
# automáticos): se imprime a pedido. El reporte completo (/print/reporte) no cambia.
_RESUMEN_MAX_DIAS = 62
_DIAS_SEMANA = ("Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo")

def _medios_vendidos(w):
    """{medio: monto} cobrado en la ventana w (mesas con su pago dividido, deliveries y fichas), con el
    criterio del cierre: el QR viejo cuenta como transferencia."""
    tot = {}
    def sumar(medio, monto):
        k = _medio_cierre(medio); tot[k] = tot.get(k, 0.0) + float(monto or 0)
    for o in q(f"SELECT total, forma_pago, forma_pago2, monto_pago2 FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', w)}", _sql_args(w)):
        mp2 = float(o["monto_pago2"] or 0) if o["forma_pago2"] else 0.0
        sumar(o["forma_pago"], float(o["total"] or 0) - mp2)
        if mp2 > 0: sumar(o["forma_pago2"], mp2)
    for d in q(f"SELECT total, forma_pago FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}", _sql_args(w)):
        sumar(d["forma_pago"], d["total"])
    for m, v in _barra_por_medio(w).items():
        sumar(m, v)
    return tot

def _resumen_jornada(f):
    """Datos del resumen de la jornada f (YYYY-MM-DD)."""
    w = ventana_jornadas(f); W = _sql_args(w)
    v = _ventas_por_sector(w)
    cuenta = lambda sql, args=W: int(qone(sql, args)[0] or 0)
    # medios corregidos: ventas de mesa de esta jornada con «Editar pago» y fichas (quedan solo en el Registro)
    en_log = "SELECT COUNT(*) FROM activity_log WHERE accion=? AND created_at >= ? AND created_at < ?"
    lim = (w[0][:19], w[2][:19])
    correg = cuenta(f"SELECT COUNT(*) FROM ordenes WHERE estado='pagada' AND pago_modificado_at IS NOT NULL AND {_sql_en('cerrada_at', w)}") \
           + cuenta(en_log, ("Cambió medio de ficha de barra",) + lim)
    reemp = rows_to_list(q("SELECT * FROM cierres_caja WHERE fecha=? AND reabierta=1 ORDER BY id", (f,)))
    d = {"fecha": f, "total": v["total"], "medios": _medios_vendidos(w),
         "sectores": {s["sector"]: s["importe"] for s in v["sectores"]},
         "mostrador": sum((s.get("mostrador") or {}).get("importe", 0) for s in v["sectores"]),
         "descuentos": v["descuentos"], "ajuste": v["ajuste"],
         "delivery": float(qone(f"SELECT COALESCE(SUM(total),0) FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}", W)[0] or 0),
         "mesas_an": _mesas_anuladas(w), "parciales_an": _parciales_anulados(w), "fichas_an": _fichas_anuladas(w),
         "deliv_an": _deliveries_cancelados(w), "corregidos": correg, "rechazados": cuenta(en_log, (_LOG_TOPE,) + lim),
         "reaperturas": len(reemp), "reemplazado": reemp[-1] if reemp else None, "cierre": _cierre_vigente(f)}
    d["ventas"] = bool(v["sectores"]) or abs(d["total"]) >= 0.005 or any(abs(x) >= 0.005 for x in d["medios"].values())
    d["excepciones"] = bool(correg or d["rechazados"] or reemp or any(d[k]["cantidad"] for k in _ANULADOS))
    return d

_ANULADOS = {"mesas_an": "Mesas anuladas", "parciales_an": "Parciales anulados", "fichas_an": "Fichas anuladas",
             "deliv_an": "Deliveries cancelados"}

def _resumen_ventas(p, d, tarjeta):
    """Total, medios y Cocina + Barra - Descuentos = Total. Todas las líneas salen siempre (también en $0)."""
    p.plata("Total ventas", d["total"], True)
    for m in ("efectivo", "transferencia") + (("tarjeta",) if tarjeta else ()):
        p.plata("  " + _MEDIO_NOMBRE[m], d["medios"].get(m, 0))
    for m in sorted(set(d["medios"]) - {"efectivo", "transferencia", "tarjeta"}):
        p.plata("  " + _txt_caja(m.capitalize()), d["medios"][m])
    p.plata("Cocina", d["sectores"].get("cocina", 0))
    p.plata("Barra", d["sectores"].get("barra", 0))
    p.e.text(f"  (mostrador {_plata_caja(d['mostrador'], p.sym)})\n")
    for s in sorted(set(d["sectores"]) - set(_ORDEN_SECTORES)):
        p.plata(_txt_caja(s.capitalize()), d["sectores"][s])
    p.plata("Descuentos", -d["descuentos"] if d["descuentos"] else 0)
    if abs(d["ajuste"]) >= 0.005:
        p.plata("Ajuste", d["ajuste"])
    p.plata("= Total", d["total"], True)
    p.plata("Delivery (incluido arriba)", d["delivery"])

def _resumen_cierre(p, d, cfg):
    """El cierre vigente de la jornada: fondo, contado y resultado (esperado solo con cierre_mostrar_esperado)."""
    c = d["cierre"]
    if not c:
        t = _estado_caja()["turno"]
        p.texto("Caja abierta, sin cerrar" if t and t["fecha"] == d["fecha"] else "Sin cierre de caja")
        return
    if (c.get("version_calculo") or 1) < 2:
        p.plata("Cierre (cálculo anterior): dif.", c["diferencia"] or 0)
        return
    p.texto(f"Cierre automático (corte {_txt_corte(c['fecha'])})" if c.get("cierre_automatico") else f"Cierre {_fh_caja(c['created_at'])}")
    p.plata("  Fondo inicial", c["fondo_inicial"] or 0)
    if _muestra_esperado(cfg):
        p.plata("  Efectivo esperado", c["efectivo_esperado"] or 0)
    if c.get("conteo_estado") == "pendiente":
        p.fila("  Efectivo contado", "Pendiente", True)
    elif c.get("efectivo_no_contado"):
        p.fila("  Efectivo contado", "Sin contar", True)
    else:
        p.plata("  Efectivo contado", c["efectivo"] or 0)
        p.texto(_resultado_cierre(c, p.sym), True)

def _resumen_excepciones(p, d):
    """Un renglón por tipo de excepción (cantidad e importe), nunca uno por mesa."""
    for k, nom in _ANULADOS.items():
        if d[k]["cantidad"]:
            p.texto(f"{nom}: {d[k]['cantidad']} ({_plata_caja(d[k]['total'], p.sym)})")
    for k, nom in (("corregidos", "Medios de pago corregidos"), ("rechazados", "Descuentos rechazados"), ("reaperturas", "Reaperturas de caja")):
        if d[k]:
            p.texto(f"{nom}: {d[k]}")
    r = d.get("reemplazado")
    if r and (r.get("version_calculo") or 1) >= 2:
        p.texto(f"Antes de reabrir: {_resultado_cierre(r, p.sym)}")

def _papel_resumen(cfg, desde, hasta, dias):
    """dias: las jornadas a imprimir. Cada una es un bloque entero; el papel se corta una sola vez, al final."""
    fd = lambda f: f"{f[8:10]}/{f[5:7]}/{f[:4]}"
    rango = desde != hasta
    con_dia = lambda f: f"{_DIAS_SEMANA[date.fromisoformat(f).weekday()]} {fd(f)}"
    p = _PapelCaja(cfg, "RESUMEN DE VENTAS", desde, f"Del {fd(desde)} al {fd(hasta)}" if rango else con_dia(desde))
    datos = [_resumen_jornada(f) for f in dias]
    tarjeta = "tarjeta" in medios_activos() or any(abs(d["medios"].get("tarjeta", 0)) >= 0.005 for d in datos)
    p.raya()
    for d in datos:
        if not (d["ventas"] or d["cierre"] or d["excepciones"]):
            p.fila(con_dia(d["fecha"]), "Sin movimientos") if rango else p.texto("Sin movimientos")
            p.raya()
            continue
        if rango:
            p.texto(con_dia(d["fecha"]), True)
        if d["ventas"]:
            _resumen_ventas(p, d, tarjeta)
        else:
            p.texto("Sin ventas")
        p.raya()
        _resumen_cierre(p, d, cfg)
        if d["excepciones"]:
            p.texto("Excepciones", True)
            _resumen_excepciones(p, d)
        p.raya()
    if rango:
        t = {k: round(sum(d[k] for d in datos), 2) for k in ("total", "mostrador", "descuentos", "ajuste", "delivery")}
        for k in ("medios", "sectores"):
            t[k] = {x: round(sum(d[k].get(x, 0) for d in datos), 2) for x in {x for d in datos for x in d[k]}}
        for k in _ANULADOS:
            t[k] = {x: sum(d[k][x] for d in datos) for x in ("cantidad", "total")}
        for k in ("corregidos", "rechazados", "reaperturas"):
            t[k] = sum(d[k] for d in datos)
        con_ventas = [d for d in datos if d["ventas"]]
        p.texto(f"TOTAL DEL RANGO ({len(con_ventas)} {'día' if len(con_ventas) == 1 else 'días'} con ventas)", True)
        _resumen_ventas(p, t, tarjeta)
        cs = [d["cierre"] for d in datos if d["cierre"]]
        p.texto(f"Cierres de caja: {len(cs)}")
        contados = [float(c["diferencia"] or 0) for c in cs if (c.get("version_calculo") or 1) >= 2 and not c.get("efectivo_no_contado")
                    and c.get("conteo_estado") != "pendiente"]
        for nom, ds in (("Faltantes", [x for x in contados if x <= -0.005]), ("Sobrantes", [x for x in contados if x >= 0.005])):
            if ds:
                p.texto(f"{nom}: {len(ds)} ({_plata_caja(abs(sum(ds)), p.sym)})", True)
        pend = sum(1 for c in cs if c.get("conteo_estado") == "pendiente")
        sin_contar = sum(1 for c in cs if c.get("efectivo_no_contado")) - pend
        for nom, n in (("Sin contar", sin_contar), ("Pendientes de conteo", pend), ("Días con ventas y sin cierre", sum(1 for d in con_ventas if not d["cierre"]))):
            if n > 0:
                p.texto(f"{nom}: {n}")
        _resumen_excepciones(p, t)
        p.raya()
    p.texto(f"Impreso {_ahora().strftime('%d/%m/%Y %H:%M')} - {g.user.get('nombre') or '-'}")
    return p.bytes()

@app.post("/api/reporte/imprimir-resumen")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def reporte_imprimir_resumen():
    """{desde, hasta}: jornadas YYYY-MM-DD, hasta inclusive (sin hasta: una sola). Las que todavía no
    empezaron no se imprimen."""
    d = _json_obj()
    try:
        desde, hasta = (date.fromisoformat(x) if isinstance(x, str) and len(x) == 10 else None for x in (d.get("desde"), d.get("hasta") or d.get("desde")))
    except ValueError:
        desde = hasta = None
    if not desde or not hasta:
        return jsonify({"error": "Revisá las fechas del resumen"}), 400
    if hasta < desde:
        return jsonify({"error": "La fecha «Hasta» es anterior a «Desde»"}), 400
    if (hasta - desde).days >= _RESUMEN_MAX_DIAS:
        return jsonify({"error": f"El resumen se imprime de hasta {_RESUMEN_MAX_DIAS} días por vez: achicá el rango"}), 400
    tope = max(desde, min(hasta, jornada_de(_ahora())))
    dias = [(desde + _td_jornada(days=i)).isoformat() for i in range((tope - desde).days + 1)]
    cfg = _cfg_impresora_caja(get_config_dict())
    desde, hasta = desde.isoformat(), hasta.isoformat()
    datos = _papel_resumen(cfg, desde, hasta, dias)
    try:
        _enviar_impresora(datos, cfg)
    except Exception as ex:
        return jsonify({"error": _fallo_impresora(ex, cfg, "Resumen del reporte")}), 500
    log_action("Imprimió el resumen del reporte", f"Jornada {desde}" if desde == hasta else f"Jornadas {desde} a {hasta}")
    return jsonify({"ok": True, "impreso": True})


# ─── BAR ──────────────────────────────────────────────────────────────────────
# La pantalla Barra (fichas de mostrador) es de caja, admin y owner: el mozo no la
# usa. Lo que el mozo carga en una mesa sale a la impresora de barra por
# /api/ordenes/<id>/imprimir-comanda, que no pasa por estas rutas.
_ROLES_BARRA   = ("caja", "admin", "owner")
_MSG_NO_BARRA  = "La pantalla Barra es solo para caja, administración y owner"
_ROLES_IMPRES  = ("admin", "owner")      # prueba/listado de impresoras: Configuración
_MSG_NO_IMPRES = "Solo administración y owner pueden probar o listar impresoras"

@app.post("/api/bar/imprimir")
@auth_required
@role(*_ROLES_BARRA, msg=_MSG_NO_BARRA)
def bar_imprimir():
    if not _caja_esta_abierta():
        return jsonify({"error": "La caja está cerrada. No se pueden emitir comandas."}), 403

    d   = request.json or {}
    pid = d.get('producto_id')
    if not pid: return jsonify({"error":"Falta producto_id"}), 400
    medio = str(d.get("medio_pago") or "efectivo").strip().lower()
    err = _medio_rechazado(medio)          # cualquier medio activo de Configuracion
    if err: return jsonify({"error": err}), 400

    prod = row_to_dict(qone(
        "SELECT p.*, c.nombre AS cat_nombre FROM productos p "
        "LEFT JOIN categorias c ON c.id=p.categoria_id WHERE p.id=?", (pid,)))
    if not prod: return jsonify({"error":"Producto no encontrado"}), 404
    try:
        v = _precio_venta(prod, d.get("formato_id"))      # precio del servidor, nunca del cliente
    except PrecioError as ex:
        return jsonify({"error": str(ex)}), 400

    cfg        = get_config_dict()
    sym        = cfg.get('moneda', '$')
    precio     = int(round(float(v['precio'])))
    precio_str = f"{sym}{precio:,}".replace(',', '.')
    hora_str   = datetime.now().strftime('%d/%m/%Y %H:%M')
    nombre     = _nfc(v['nombre_snapshot'])    # "Rubia – Pinta" con formatos; NFC: el vale se dibuja como imagen
    desc       = _nfc(prod.get('descripcion') or '')
    # 1.0.21: la ficha lleva su forma de pago (una sola: las fichas no tienen pago dividido). Nunca vacía:
    # sin medio_pago en el pedido se registra efectivo (arriba) y eso es lo que se imprime. Si después se
    # corrige el medio de la ficha (Caja), no se reimprime.
    pago_str   = f"Pago: {_MEDIO_NOMBRE.get(medio, medio.capitalize())}"

    e = ESCPOS().init(cfg)

    logo_ruta = cfg.get('logo_ticket') or cfg.get('logo') or ''
    logo_abs  = None
    if logo_ruta:
        p = BASE_DIR / 'public' / logo_ruta.lstrip('/')
        if p.exists():
            logo_abs = str(p)

    if logo_abs:
        try:
            bitmap = _build_vale(logo_abs, nombre, desc, precio_str, hora_str, pago_str)
            e.image_pil(bitmap)
        except Exception:
            # Fallback texto si Pillow falla
            logo_abs = None

    if not logo_abs:
        e.align(0).bold(True).size(2, 1).text(nombre + '\n').size(1, 1).bold(False)
        if desc:
            e.text(desc + '\n')
        linea = precio_str + hora_str.rjust(32 - len(precio_str))
        e.bold(True).text(linea + '\n').bold(False)
        e.bold(True).text(pago_str + '\n').bold(False)

    # Código de barras CODE128 — 4 mm alto × ancho completo del papel
    bc = _barcode_str(nombre, datetime.now())
    e.align(0).barcode128(bc, height_dots=32, module_w=2)

    e.feed(2).cut()

    try:
        _enviar_impresora(e.build(), cfg)
        # Registrar en bar_ventas
        q("INSERT INTO bar_ventas (producto_id,producto_nombre,precio,usuario_nombre,medio_pago,presentacion_id,presentacion_nombre) "
          "VALUES (?,?,?,?,?,?,?)",
          (pid, v["nombre_snapshot"], v["precio"], g.user.get("nombre",""), medio, v["presentacion_id"], v["presentacion_nombre"]))
        log_action("Imprimió BAR", f"{v['nombre_snapshot']} — {_MEDIO_NOMBRE.get(medio, medio)}")
        return jsonify({"ok": True})
    except Exception as ex:
        return jsonify({"error": _fallo_impresora(ex, cfg, "Ficha de barra")}), 500


@app.post("/api/bar/test-impresora")
@auth_required
@role(*_ROLES_IMPRES, msg=_MSG_NO_IMPRES)
def bar_test():
    cfg = get_config_dict()
    e = (ESCPOS().init(cfg).align(1)
         .bold(True).size(1,1).text("-- PRUEBA IMPRESORA --\n").bold(False)
         .text((cfg_nombre(cfg) or cfg.get('nombre_local','')) + '\n')
         .text(datetime.now().strftime('%d/%m/%Y %H:%M') + '\n')
         .text("PRUEBA OK\n")
         .feed(2).cut())
    try:
        _enviar_impresora(e.build(), cfg)
        return jsonify({"ok": True})
    except Exception as ex:
        return jsonify({"error": _fallo_impresora(ex, cfg, "Prueba impresora cocina")}), 500


@app.post("/api/bar/test-impresora-barra")
@auth_required
@role(*_ROLES_IMPRES, msg=_MSG_NO_IMPRES)
def bar_test_barra():
    cfg = get_config_dict()
    e = (ESCPOS().init(cfg).align(1)
         .bold(True).size(1,1).text("-- PRUEBA BARRA --\n").bold(False)
         .text((cfg_nombre(cfg) or cfg.get('nombre_local','')) + '\n')
         .text(datetime.now().strftime('%d/%m/%Y %H:%M') + '\n')
         .text("PRUEBA OK\n")
         .feed(2).cut())
    barra_cfg = dict(cfg)
    if cfg.get("printer_ip_barra", "").strip():
        barra_cfg["printer_ip"] = cfg["printer_ip_barra"]
    if cfg.get("printer_nombre_barra", "").strip():
        barra_cfg["printer_nombre"] = cfg["printer_nombre_barra"]
    try:
        _enviar_impresora(e.build(), barra_cfg)
        return jsonify({"ok": True})
    except Exception as ex:
        return jsonify({"error": _fallo_impresora(ex, barra_cfg, "Prueba impresora barra")}), 500


@app.get("/api/bar/impresoras")
@auth_required
@role(*_ROLES_IMPRES, msg=_MSG_NO_IMPRES)
def bar_list_printers():
    try:
        import win32print
        printers = [p[2] for p in win32print.EnumPrinters(win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS)]
        return jsonify({"impresoras": printers})
    except Exception as ex:
        return jsonify({"impresoras": [], "error": _motivo_impresora(ex)})

@app.get("/api/bar/ventas")
@auth_required
@role(*_ROLES_BARRA, msg=_MSG_NO_BARRA)
def get_bar_ventas():
    w, _ = _ventana_pantalla(request.args.get("fecha"))   # turno abierto o jornada
    rows  = rows_to_list(q(
        f"SELECT *, {_SQL_MEDIO_BARRA} AS medio FROM bar_ventas WHERE {_sql_en('created_at', w)} ORDER BY created_at DESC", _sql_args(w)))
    # editable: se puede cambiar el medio o anular (jornada sin cierre vigente ni pasado el corte)
    cerrada = {}
    for r in rows:
        j = jornada_de(r["created_at"]).isoformat()
        if j not in cerrada:
            cerrada[j] = _jornada_cerrada(r["created_at"])
        r["editable"] = not r.get("anulada_at") and not cerrada[j]
    return jsonify(rows)

def _ficha_editable(fid):
    """(ficha, None) si se puede cambiar/anular; si no (None, (respuesta, status))."""
    if g.user["rol"] not in ("caja", "admin", "owner"):
        return None, (jsonify({"error": "Sin permiso"}), 403)
    f = row_to_dict(qone(f"SELECT *, {_SQL_MEDIO_BARRA} AS medio FROM bar_ventas WHERE id=?", (fid,)))
    if not f:
        return None, (jsonify({"error": "Ficha no encontrada"}), 404)
    if _jornada_cerrada(f["created_at"]):        # cierre vigente o pasado el corte
        return None, (jsonify({"error": _MSG_JORNADA_CERRADA}), 409)
    if f.get("anulada_at"):
        return None, (jsonify({"error": "La ficha ya está anulada"}), 409)
    return f, None

def _ficha_txt(f):
    return f"Ficha #{f['id']} ({f['producto_nombre']}, {_fmt_plata(f['precio'] or 0)}, {str(f['created_at'])[11:16]})"

@app.put("/api/bar/ventas/<int:fid>/medio")
@auth_required
@role(*_ROLES_BARRA, msg=_MSG_NO_BARRA)
def cambiar_medio_ficha(fid):
    """Corrige el medio de una ficha de barra (cualquier medio activo) mientras
    su jornada no tenga cierre vigente ni haya pasado el corte. Queda en el log."""
    f, err = _ficha_editable(fid)
    if err: return err
    nuevo = str((request.get_json(silent=True) or {}).get("medio_pago") or "").strip().lower()
    e = _medio_rechazado(nuevo)
    if e: return jsonify({"error": e}), 400
    if nuevo == f["medio"]:
        return jsonify({"ok": True, "sin_cambios": True})
    q("UPDATE bar_ventas SET medio_pago=? WHERE id=?", (nuevo, fid))
    log_action("Cambió medio de ficha de barra",
               f"{_ficha_txt(f)}: {_MEDIO_NOMBRE.get(f['medio'], f['medio'])} → {_MEDIO_NOMBRE[nuevo]}")
    return jsonify({"ok": True})

@app.post("/api/bar/ventas/<int:fid>/anular")
@auth_required
@role(*_ROLES_BARRA, msg=_MSG_NO_BARRA)
def anular_ficha(fid):
    """Anula una ficha suelta (motivo obligatorio). No se borra: queda marcada, no cuenta
    en ningun total y queda en el log. Mismo criterio de jornada que cambiar el medio."""
    f, err = _ficha_editable(fid)
    if err: return err
    motivo = str((request.get_json(silent=True) or {}).get("motivo") or "").strip()[:300]
    if not motivo:
        return jsonify({"error": "Indicá el motivo de la anulación"}), 400
    q("UPDATE bar_ventas SET anulada_at=?, anulada_por=?, anulada_motivo=? WHERE id=?",
      (_ts(_ahora()), g.user.get("nombre", ""), motivo, fid))
    log_action("Anuló ficha de barra", f"{_ficha_txt(f)} — {_MEDIO_NOMBRE.get(f['medio'], f['medio'])} — motivo: {motivo}")
    return jsonify({"ok": True})

@app.get("/print/bar-resumen")
@auth_required
@role(*_ROLES_BARRA, msg=_MSG_NO_BARRA)
def print_bar_resumen():
    w, info = _ventana_pantalla(request.args.get("fecha"))
    fecha  = info["jornada"]
    ventas = rows_to_list(q(
        f"""SELECT producto_nombre, precio, COUNT(*) AS qty, SUM(precio) AS subtotal
           FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)}
           GROUP BY producto_nombre, precio ORDER BY producto_nombre""", _sql_args(w)))
    cfg   = get_config_dict()
    sym   = cfg.get("moneda", "$")
    total = sum(v["subtotal"] for v in ventas)
    cant  = sum(v["qty"] for v in ventas)
    por_medio = _barra_por_medio(w)

    def fmt(n): return f"{_ht(sym)}{int(round(float(n or 0))):,}".replace(",",".")

    filas = "".join(
        f"<tr><td>{_ht(v['producto_nombre'])}</td>"
        f"<td class='c'>{v['qty']}</td>"
        f"<td class='r'>{fmt(v['precio'])}</td>"
        f"<td class='r'>{fmt(v['subtotal'])}</td></tr>"
        for v in ventas) or "<tr><td colspan='4' style='text-align:center;color:#888'>Sin ventas</td></tr>"

    html = f"""<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Resumen BAR</title>
<style>
*{{margin:0;padding:0;box-sizing:border-box}}
html{{display:flex;justify-content:center;min-height:100%;background:#e8e8e8}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:14px;width:80mm;padding:5mm;color:#000;background:#fff;-webkit-print-color-adjust:exact}}
@media print{{html{{display:block;background:#fff}}body{{margin:0}}}}
.c{{text-align:center}}.r{{text-align:right}}.b{{font-weight:700}}
.local{{font-size:16px;font-weight:700;text-align:center;margin-bottom:2px}}
.titulo{{font-size:13px;text-align:center;margin-bottom:4px;color:#444}}
hr{{border:none;border-top:1.5px dashed #000;margin:5px 0}}
table{{width:100%;border-collapse:collapse}}
td{{padding:3px 0;font-size:12px;vertical-align:top}}
td.r{{text-align:right;white-space:nowrap;padding-left:6px}}
td.c{{text-align:center;padding:3px 4px}}
.th td{{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid #000;padding-bottom:3px}}
.tt td{{border-top:2px solid #000;padding-top:5px;font-weight:700;font-size:16px}}
</style></head><body>
{f'<div class="local">{_ht(cfg_nombre(cfg))}</div>' if cfg_nombre(cfg) else ""}
<div class="titulo">Resumen BAR — {fecha}</div>
<hr>
<table>
<tr class="th"><td>Producto</td><td class="c">Qty</td><td class="r">P.Unit</td><td class="r">Total</td></tr>
{filas}
<tr class="tt"><td colspan="2">TOTAL ({cant} items)</td><td></td><td class="r">{fmt(total)}</td></tr>
{"".join(f"<tr><td colspan='3'>{_ht(_MEDIO_NOMBRE.get(m, m))}</td><td class='r'>{fmt(v)}</td></tr>" for m, v in sorted(por_medio.items()))}
</table>
<hr>
<div class="c" style="font-size:11px">{datetime.now().strftime('%d/%m/%Y %H:%M')}</div><br>
<script>window.onload=()=>{{window.print()}}</script>
</body></html>"""
    return html, 200, {"Content-Type": "text/html;charset=utf-8"}


@app.get("/print/reporte")
@auth_required
@role(*_ROLES_CAJA, msg=_MSG_VENTAS)
def print_reporte():
    desde  = _jornada_arg(request.args.get("desde") or request.args.get("fecha"))
    hasta  = _jornada_arg(request.args.get("hasta"), desde)
    w = ventana_jornadas(desde, hasta); W = _sql_args(w)
    rango  = desde != hasta
    mesas  = _etiquetar_mesas(q(f"""SELECT o.id, m.nombre AS mesa, o.cerrada_at, o.total, o.forma_pago, o.forma_pago2, o.monto_pago2,
               {_SQL_COLS_PARCIAL}
               FROM ordenes o JOIN mesas m ON m.id=o.mesa_id
               WHERE o.estado='pagada' AND {_sql_en('o.cerrada_at', w)}
               ORDER BY o.cerrada_at""", W))
    bar    = rows_to_list(q(f"""SELECT producto_nombre, precio, COUNT(*) AS qty, SUM(precio) AS subtotal
               FROM bar_ventas WHERE anulada_at IS NULL AND {_sql_en('created_at', w)}
               GROUP BY producto_nombre, precio ORDER BY producto_nombre""", W))
    deliv  = rows_to_list(q(f"""SELECT id, nombre, total, forma_pago, entregado_at
               FROM pedidos_delivery WHERE estado='entregado' AND {_sql_en('entregado_at', w)}
               ORDER BY entregado_at""", W))
    cfg    = get_config_dict()
    sym    = cfg.get("moneda", "$")
    total_mesas    = sum(float(m["total"] or 0) for m in mesas)
    total_bar      = sum(float(b["subtotal"] or 0) for b in bar)
    total_delivery = sum(float(d["total"] or 0) for d in deliv)
    total_gen      = total_mesas + total_bar + total_delivery
    bar_medio      = _barra_por_medio(w)
    anuladas_txt   = _txt_anuladas(_fichas_anuladas(w))
    mesas_an_txt   = _txt_mesas_anuladas(_mesas_anuladas(w))
    def fmt_txt(n): return f"{sym}{int(round(float(n or 0))):,}".replace(",", ".")   # como fmt, sin escapar (se escapa al armar)
    parc_an_txt    = _txt_parciales_anulados(_parciales_anulados(w), fmt_txt)
    deliv_can_txt  = _txt_deliveries_cancelados(_deliveries_cancelados(w))
    vps            = _ventas_por_sector(w)
    fp_tot = {}                      # por medio: mesas (con pago dividido) + delivery + barra
    for m in mesas:
        mp2 = float(m.get("monto_pago2") or 0) if m.get("forma_pago2") else 0.0
        k = (m["forma_pago"] or "efectivo").lower(); fp_tot[k] = fp_tot.get(k, 0) + float(m["total"] or 0) - mp2
        if mp2 > 0: k2 = m["forma_pago2"].lower(); fp_tot[k2] = fp_tot.get(k2, 0) + mp2
    for d in deliv:
        k = (d["forma_pago"] or "efectivo").lower(); fp_tot[k] = fp_tot.get(k, 0) + float(d["total"] or 0)
    for k, v in bar_medio.items():
        fp_tot[k] = fp_tot.get(k, 0) + v

    def fmt(n): return f"{_ht(sym)}{int(round(float(n or 0))):,}".replace(",",".")
    def fmtt(s):
        if not s: return "—"
        try: return s[11:16]
        except: return s

    titulo = f"Reporte {desde} / {hasta}" if rango else f"Reporte del día — {desde}"
    cierre_html = ""
    if not rango:
        cv = _cierre_vigente(desde)
        if cv:
            partes = ["Cierre automático (corte " + _txt_corte(desde) + ")" if cv.get("cierre_automatico") else
                      "Cierre " + str(cv["created_at"])[8:10] + "/" + str(cv["created_at"])[5:7] + " " + str(cv["created_at"])[11:16]]
            ce = cv.get("conteo_estado")
            if ce == "pendiente":
                partes.append("Pendiente de conteo")
            elif ce == "contado_tarde":
                partes.append(f"Contado tarde ({_ht(cv.get('conteo_por') or '')} {str(cv.get('conteo_at') or '')[8:10]}/{str(cv.get('conteo_at') or '')[5:7]} "
                              f"{str(cv.get('conteo_at') or '')[11:16]}): dif. {fmt(cv['diferencia'])}")
            elif cv.get("efectivo_no_contado"):
                partes.append("Sin contar")
            elif (cv.get("version_calculo") or 1) >= 2:
                partes.append(f"dif. efectivo {fmt(cv['diferencia'])}")
            nre = _veces_reabierto(desde)
            if nre:
                partes.append(f"Reabierto {nre} {'vez' if nre == 1 else 'veces'}")
            cierre_html = f"<div class='titulo'>{' — '.join(partes)}</div>"
            if cv.get("aviso"):
                cierre_html += f"<div class='titulo'><small>{_ht(cv['aviso'])}</small></div>"
        else:
            cierre_html = "<div class='titulo'>Sin cierre</div>"

    filas_bar = "".join(
        f"<tr><td>{_ht(b['producto_nombre'])}</td><td class='c'>{b['qty']}</td>"
        f"<td class='r'>{fmt(b['precio'])}</td><td class='r'>{fmt(b['subtotal'])}</td></tr>"
        for b in bar) or "<tr><td colspan='4' class='c' style='color:#888'>Sin ventas</td></tr>"

    filas_mesas = "".join(
        f"<tr><td>{_ht(m['mesa'])}</td><td class='c'>{fmtt(m['cerrada_at'])}</td>"
        f"<td>{_ht(m['forma_pago'] or '—')}</td><td class='r'>{fmt(m['total'])}</td></tr>"
        for m in mesas) or "<tr><td colspan='4' class='c' style='color:#888'>Sin cobros</td></tr>"

    filas_deliv = "".join(
        f"<tr><td>{_ht(d['nombre'])}</td><td>{_ht(d['forma_pago'] or '—')}</td>"
        f"<td class='r'>{fmt(d['total'])}</td></tr>"
        for d in deliv) or "<tr><td colspan='3' class='c' style='color:#888'>Sin deliveries</td></tr>"

    # Historial de cierres para rango
    historial_html = ""
    if rango:
        cierres_r = rows_to_list(q("""
            SELECT cc.fecha, cc.total_ventas, cc.total_gastos, cc.diferencia, cc.reabierta, cc.version_calculo,
                   cc.efectivo_no_contado, cc.created_at, cc.cierre_automatico, cc.conteo_estado
            FROM cierres_caja cc WHERE cc.fecha BETWEEN ? AND ? ORDER BY cc.fecha DESC, cc.id DESC
        """, (desde, hasta)))
        for c in cierres_r:
            c["veces_reabierto"] = 0 if c["reabierta"] else _veces_reabierto(c["fecha"])
            wj = ventana_jornadas(c["fecha"])
            c["_mod"] = bool(qone(
                f"SELECT 1 FROM ordenes WHERE estado='pagada' AND {_sql_en('cerrada_at', wj)} "
                f"AND pago_modificado_at IS NOT NULL AND julianday(pago_modificado_at) > julianday(?) LIMIT 1",
                _sql_args(wj) + (c["created_at"],)))
            n = c["veces_reabierto"]
            c["_etq"] = ("<br><small>Reemplazado</small>" if c["reabierta"] else
                         f"<br><small>Reabierto {n} {'vez' if n == 1 else 'veces'}</small>" if n else "")
            c["_estilo"] = " style='color:#888'" if c["reabierta"] else ""
            if c.get("cierre_automatico"):
                c["_etq"] += "<br><small>Cierre automático</small>"
                if c.get("conteo_estado") == "contado_tarde":
                    c["_etq"] += "<br><small>Contado tarde</small>"
            if c["_mod"]:
                c["_etq"] += "<br><small>Pago modificado después del cierre</small>"
            for t in (_txt_anuladas(_fichas_anuladas(wj)), _txt_mesas_anuladas(_mesas_anuladas(wj)),
                      _txt_parciales_anulados(_parciales_anulados(wj), fmt_txt),
                      _txt_deliveries_cancelados(_deliveries_cancelados(wj))):
                if t:
                    c["_etq"] += f"<br><small>{_ht(t)}</small>"
        if cierres_r:
            filas_h = "".join(
                f"<tr{c['_estilo']}><td>{c['fecha']}{c['_etq']}</td><td class='r'>{fmt(c['total_ventas'])}</td>"
                f"<td class='r' style='color:#c00'>{fmt(c['total_gastos'])}</td>"
                f"<td class='r'>{fmt(float(c['total_ventas'] or 0)-float(c['total_gastos'] or 0))}</td>"
                + ("<td class='r'>Pendiente de conteo</td></tr>" if c.get('conteo_estado') == 'pendiente' else
                   f"<td class='r'>Sin contar</td></tr>" if c.get('efectivo_no_contado') else
                 f"<td class='r'>{fmt(c['diferencia'])}"
                 f"<br><small>{'efectivo' if (c.get('version_calculo') or 1) >= 2 else 'calc. anterior'}</small></td></tr>")
                for c in cierres_r)
            historial_html = f"""<hr><div class="sec">HISTORIAL CIERRES</div>
<table>
<tr class="th"><td>Fecha</td><td class="r">Ventas</td><td class="r">Gastos</td><td class="r">Neto</td><td class="r">Dif.</td></tr>
{filas_h}
</table>"""

    html = f"""<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>{titulo}</title>
<style>
*{{margin:0;padding:0;box-sizing:border-box}}
html{{display:flex;justify-content:center;min-height:100%;background:#e8e8e8}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:13px;width:80mm;padding:5mm;color:#000;background:#fff}}
@media print{{html{{display:block;background:#fff}}body{{margin:0}}}}
.c{{text-align:center}}.r{{text-align:right}}
.local{{font-size:16px;font-weight:700;text-align:center;margin-bottom:2px}}
.titulo{{font-size:12px;text-align:center;margin-bottom:4px;color:#444}}
.sec{{font-size:13px;font-weight:700;margin:8px 0 3px}}
hr{{border:none;border-top:1.5px dashed #000;margin:5px 0}}
table{{width:100%;border-collapse:collapse}}
td{{padding:2px 0;font-size:11px;vertical-align:top}}
td.r{{text-align:right;white-space:nowrap;padding-left:4px}}
td.c{{text-align:center;padding:2px 4px}}
.th td{{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;border-bottom:1px solid #000;padding-bottom:2px}}
.sub td{{border-top:1px dashed #aaa;padding-top:3px;font-weight:700}}
.tt td{{border-top:2px solid #000;padding-top:5px;font-weight:700;font-size:15px}}
</style></head><body>
{f'<div class="local">{_ht(cfg_nombre(cfg))}</div>' if cfg_nombre(cfg) else ""}
<div class="titulo">{titulo}</div>
{cierre_html}
<hr>
<div class="sec">BARRA</div>
<table>
<tr class="th"><td>Producto</td><td class="c">Qty</td><td class="r">P.Unit</td><td class="r">Total</td></tr>
{filas_bar}
<tr class="sub"><td colspan="2">Subtotal BARRA</td><td></td><td class="r">{fmt(total_bar)}</td></tr>
{"".join(f"<tr><td colspan='3'>&nbsp;&nbsp;{_ht(_MEDIO_NOMBRE.get(k, k))}</td><td class='r'>{fmt(v)}</td></tr>" for k, v in sorted(bar_medio.items()))}
{f"<tr><td colspan='4'><small>{_ht(anuladas_txt)} — no suman</small></td></tr>" if anuladas_txt else ""}
</table>
<hr>
<div class="sec">MESAS</div>
<table>
<tr class="th"><td>Mesa</td><td class="c">Hora</td><td>Pago</td><td class="r">Total</td></tr>
{filas_mesas}
<tr class="sub"><td colspan="3">Subtotal MESAS</td><td class="r">{fmt(total_mesas)}</td></tr>
{f"<tr><td colspan='4'><small>{_ht(mesas_an_txt)} — no suman</small></td></tr>" if mesas_an_txt else ""}{f"<tr><td colspan='4'><small>{_ht(parc_an_txt)} — no suman</small></td></tr>" if parc_an_txt else ""}
</table>
<hr>
<div class="sec">DELIVERY</div>
<table>
<tr class="th"><td>Cliente</td><td>Pago</td><td class="r">Total</td></tr>
{filas_deliv}
<tr class="sub"><td colspan="2">Subtotal DELIVERY</td><td class="r">{fmt(total_delivery)}</td></tr>
{f"<tr><td colspan='3'><small>{_ht(deliv_can_txt)} — no suman</small></td></tr>" if deliv_can_txt else ""}
</table>
<hr>
<div class="sec">VENTAS POR SECTOR</div>
{_html_por_sector(vps, fmt)}
{historial_html}
<hr>
<div class="sec">POR FORMA DE PAGO</div>
<table>{"".join(f"<tr><td colspan='3'>{_ht(_MEDIO_NOMBRE.get(k, k))}</td><td class='r'>{fmt(v)}</td></tr>" for k, v in sorted(fp_tot.items()) if abs(v) > 0.004)}</table>
<table><tr class="tt"><td colspan="3">TOTAL GENERAL</td><td class="r">{fmt(total_gen)}</td></tr></table>
<hr>
<div class="c" style="font-size:10px">{datetime.now().strftime('%d/%m/%Y %H:%M')}</div><br>
<script>window.onload=()=>{{window.print()}}</script>
</body></html>"""
    return html, 200, {"Content-Type": "text/html;charset=utf-8"}


def _html_por_sector(v, fmt):
    """Tabla 'Ventas por sector' de la impresion del reporte."""
    e = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;")
    filas = []
    for s in v["sectores"]:
        filas.append(f"<tr class='th'><td>{e(s['sector'].upper())}</td><td class='c'>Unid.</td><td class='r'>Importe</td></tr>")
        filas += [f"<tr><td>{e(p['producto'])}</td><td class='c'>{p['unidades']}</td><td class='r'>{fmt(p['importe'])}</td></tr>"
                  for p in s["productos"]]
        m = s.get("mostrador")
        if m:
            filas.append(f"<tr><td><b>Venta de mostrador</b></td><td class='c'><b>{m['unidades']}</b></td><td class='r'><b>{fmt(m['importe'])}</b></td></tr>")
            filas += [f"<tr><td>&nbsp;&nbsp;{e(p['producto'])}</td><td class='c'>{p['unidades']}</td><td class='r'>{fmt(p['importe'])}</td></tr>"
                      for p in m["productos"]]
        filas.append(f"<tr class='sub'><td>Subtotal {e(s['sector'].upper())}</td><td class='c'>{s['unidades']}</td><td class='r'>{fmt(s['importe'])}</td></tr>")
        if s.get("por_producto") and m:
            filas.append("<tr><td colspan='3'><small>Unidades por producto (órdenes + mostrador):</small></td></tr>")
            filas += [f"<tr><td colspan='2'><small>&nbsp;&nbsp;{e(p['producto'])}: {p['ordenes']} + {p['mostrador']}</small></td>"
                      f"<td class='r'><small>{p['unidades']}</small></td></tr>" for p in s["por_producto"]]
    if not v["sectores"]:
        filas.append("<tr><td colspan='3' class='c' style='color:#888'>Sin ventas</td></tr>")
    filas.append(f"<tr class='sub'><td colspan='2'>Subtotal productos</td><td class='r'>{fmt(v['subtotal'])}</td></tr>")
    if v["descuentos"]:
        filas.append(f"<tr><td colspan='2'>Descuentos</td><td class='r'>-{fmt(v['descuentos'])}</td></tr>")
    if v["ajuste"]:
        filas.append(f"<tr><td colspan='2'>Ajuste (no explicado por items)</td><td class='r'>{fmt(v['ajuste'])}</td></tr>")
    filas.append(f"<tr class='sub'><td colspan='2'>Total (= total de ventas)</td><td class='r'>{fmt(v['total'])}</td></tr>")
    return "<table>" + "".join(filas) + "</table>"

# ─── IMPRESIÓN ────────────────────────────────────────────────────────────────
# Las páginas /print/ son HTML armado con f-strings y se abren en una ventana del mismo
# origen (con la sesión de quien imprime): todo dato escrito por usuarios pasa por acá.
# En texto alcanza con & < > (comillas y apóstrofes quedan iguales: el HTML con datos
# normales no cambia); en atributos se escapan también las comillas.
def _ht(v):
    return _html.escape(_nfc(v if v is not None else ""), quote=False)

def _ha(v):
    return _html.escape(_nfc(v if v is not None else ""), quote=True)

def get_config_dict():
    return {r["clave"]: r["valor"] for r in q("SELECT clave,valor FROM config")}

# ─── Alias para transferencias (solo en el PRE-ticket) ────────────────────────
# Configuracion -> Informacion del local. Las claves no llevan clave/key/token/secret/
# password (el filtro de claves sensibles de PUT /api/config las rechazaria).
_ALIAS_CFG = (("alias_transferencia", "el alias para transferencias"),
              ("titular_transferencia", "el titular de las transferencias"))
_ALIAS_MAX = 40

def _una_linea(v):
    """Sin saltos de linea ni tabs, espacios recortados y simples."""
    return " ".join(str(v).split())

def _alias_pre_ticket(cfg):
    """Lineas a imprimir debajo del total del pre-ticket: [] si el interruptor esta
    apagado o no hay alias (el ticket queda como antes)."""
    alias = _una_linea(cfg.get("alias_transferencia") or "")
    if cfg.get("mostrar_alias_pre_ticket") != "1" or not alias:
        return []
    titular = _una_linea(cfg.get("titular_transferencia") or "")
    return [("Transferencias: ", alias)] + ([("Titular: ", titular)] if titular else [])

def cfg_nombre(cfg):
    """Devuelve el nombre del local si mostrar_nombre está activo, o cadena vacía."""
    if cfg.get("mostrar_nombre", "1") == "1":
        return cfg.get("nombre_local", "Comedor & Bar")
    return ""

_PALABRA_LARGA = 18      # caracteres: en 80 mm, la columna del producto no da para más sin partir
def _partir_palabras_largas(html):
    """Ticket en pantalla (80 mm): si algún nombre, nota o etiqueta trae una palabra más larga que
    _PALABRA_LARGA («SUPERCALIFRAGILISTICO…», «CAZUELA: QUESO/SALAM/…»), agrega la regla que la parte para
    que nada salga del ancho; los importes (td.r, sin cortes) no se parten. Sin palabras largas el HTML no
    cambia (byte por byte igual a 1.0.16)."""
    cuerpo = _html.unescape(_re_red.sub(r"<[^>]+>", " ", html.split("</style>", 1)[-1].split("<script>", 1)[0]))
    if any(len(w) > _PALABRA_LARGA for w in cuerpo.split()):
        return html.replace("</style>", "td,.mesa,.nota,.pago,.local,.sub{overflow-wrap:anywhere}\n</style>", 1)
    return html

@app.get("/print/ticket/<int:oid>")
@auth_required
def print_ticket(oid):
    orden = row_to_dict(qone("SELECT * FROM ordenes WHERE id=?", (oid,)))
    if not orden: abort(404)
    mesa  = row_to_dict(qone("SELECT * FROM mesas WHERE id=?", (orden["mesa_id"],)))
    items = rows_to_list(q("SELECT * FROM orden_items WHERE orden_id=? ORDER BY created_at", (oid,)))
    cfg   = get_config_dict()
    sym   = cfg.get("moneda","$")

    def fmt(n): return f"{_ht(sym)}{float(n or 0):,.2f}"
    def fdt(s):
        if not s: return ""
        try: d = datetime.fromisoformat(s); return d.strftime("%d/%m/%Y %H:%M")
        except: return s

    # Agrupar items iguales (mismo nombre + precio + nota)
    merged = {}
    for it in items:
        key = (it["nombre_snapshot"], float(it["precio_snapshot"]), it.get("notas") or "")
        if key in merged:
            merged[key]["cantidad"] += int(it["cantidad"])
        else:
            merged[key] = {"nombre": it["nombre_snapshot"],
                           "precio": float(it["precio_snapshot"]),
                           "notas":  it.get("notas") or "",
                           "cantidad": int(it["cantidad"])}

    rows_html = ""
    for it in merged.values():
        tot  = it["cantidad"] * it["precio"]
        nota = f'<span class="nota">({_ht(it["notas"])})</span>' if it["notas"] else ""
        rows_html += f"<tr><td>{_ht(it['nombre'])}{nota}</td><td class='c'>{it['cantidad']}</td><td class='r'>{fmt(tot)}</td></tr>"

    desc_row = f"<tr><td colspan='2'>{_rotulo_descuento(orden)}</td><td style='text-align:right'>-{fmt(orden['descuento'])}</td></tr>" if float(orden.get("descuento",0))>0 else ""
    logo_src = cfg.get("logo_ticket") or cfg.get("logo") or ""
    logo_tag = f'<img src="{_ha(logo_src)}" style="max-height:60px;max-width:64mm;display:block;margin:0 auto 6px" alt="logo">' if logo_src else ""

    # Sin forma de pago es el PRE-ticket: así se titula y no lleva la línea «Pago:».
    # Con forma de pago el HTML queda exactamente como antes.
    tipo_txt  = "Ticket" if orden.get("forma_pago") else "Pre-ticket"
    pago_html = f'<div class="pago">Pago: <b>{_ht(orden.get("forma_pago","—"))}</b></div>\n<hr>\n' if orden.get("forma_pago") else ""
    # Cobro parcial: encabezado «Orden #N · Parcial k (nombre)» / «Orden #N · Saldo», quién
    # cobró, parciales de la visita. Sin parciales (y sin pago dividido) el HTML es el de antes.
    ctx = _ctx_ticket(orden)
    mp2 = float(orden.get("monto_pago2") or 0) if orden.get("forma_pago2") else 0.0
    if orden.get("forma_pago") and (mp2 > 0 or (ctx and orden.get("cobrado_por"))):
        pago_html = (f'<div class="pago">Pago: <b>{_ht(orden.get("forma_pago"))}</b>'
                     + (f' {fmt(float(orden["total"] or 0) - mp2)} + <b>{_ht(orden["forma_pago2"])}</b> {fmt(mp2)}' if mp2 > 0 else "")
                     + "</div>\n"
                     + (f'<div class="pago">Cobró: <b>{_ht(orden["cobrado_por"])}</b></div>\n' if ctx and orden.get("cobrado_por") else "")
                     + "<hr>\n")
    titulo_html = f'{_ht(mesa["nombre"])} &mdash; {tipo_txt} #{oid}'
    if ctx and ctx["titulo"]:
        titulo_html = f'{_ht(mesa["nombre"])} &mdash; {tipo_txt}</div>\n<div class="c mesa">{_ht(ctx["titulo"])}'
    ind = _ind_de_orden_en(get_db(), orden)
    if ind:
        # Individual: el rótulo «Individual n · Nombre (Mesa X)» y debajo el tipo
        titulo_html = (f'{_ht(ind["rotulo"])}</div>\n<div class="c mesa">{tipo_txt}'
                       + (f'</div>\n<div class="c mesa">{_ht(ctx["titulo"])}' if ctx and ctx["titulo"] else f' #{oid}'))
    parciales_html = ""
    if ctx and ctx["tipo"] == "saldo":
        parciales_html = f'<div class="c pago">Parciales cobrados: {ctx["n"]} ({fmt(ctx["suma"])})</div>\n<hr>\n'
    elif ctx and ctx["tipo"] == "abierta" and not orden.get("forma_pago"):
        parciales_html = ('<div class="pago b">Ya cobrado:</div><table>'
                          + "".join(f"<tr><td>{_ht(pv['etiqueta'])}</td><td class='r'>{fmt(pv['total'])}</td></tr>" for pv in ctx["vigentes"])
                          + "</table>\n<hr>\n")
    alias_html = ""
    if not orden.get("forma_pago"):          # misma condición que el pre-ticket ESC/POS
        lineas = _alias_pre_ticket(cfg)
        if lineas:
            alias_html = "".join(f'<div class="c pago">{_html.escape(et)}<b>{_html.escape(va)}</b></div>' for et, va in lineas) + "\n<hr>\n"
    html = f"""<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>{tipo_txt} #{oid}</title>
<style>
*{{margin:0;padding:0;box-sizing:border-box}}
html{{display:flex;justify-content:center;min-height:100%;background:#e8e8e8}}
body{{font-family:Arial,Helvetica,sans-serif;font-size:14px;width:80mm;padding:5mm;color:#000;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@media print{{html{{display:block;background:#fff}}body{{margin:0}}}}
.c{{text-align:center}}.r{{text-align:right}}.b{{font-weight:700}}
.local{{font-size:18px;font-weight:700;letter-spacing:.5px}}
.sub{{font-size:12px;color:#333;margin-top:2px}}
.mesa{{font-size:15px;font-weight:700;margin:3px 0 1px}}
.fecha{{font-size:12px;color:#444}}
hr{{border:none;border-top:1.5px dashed #000;margin:5px 0}}
table{{width:100%;border-collapse:collapse;margin:2px 0}}
td{{padding:3px 0;font-size:13px;vertical-align:top}}
td.r{{text-align:right;white-space:nowrap;padding-left:6px}}
td.c{{text-align:center;white-space:nowrap;padding:3px 4px}}
.th td{{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid #000;padding-bottom:3px}}
.nota{{font-size:11px;color:#555;display:block;padding-left:8px}}
.tt td{{border-top:2px solid #000;padding-top:5px;font-weight:700;font-size:17px}}
.tt .r{{font-size:19px}}
.pago{{font-size:13px;margin:2px 0}}.pie{{font-size:12px;margin-top:4px}}
</style></head><body>
{logo_tag}
{f'<div class="c local">{_ht(cfg_nombre(cfg))}</div>' if cfg_nombre(cfg) else ""}
{f'<div class="c sub">{_ht(cfg["direccion"])}</div>' if cfg.get("direccion") else ""}
{f'<div class="c sub">Tel: {_ht(cfg["telefono"])}</div>' if cfg.get("telefono") else ""}
<hr>
<div class="c mesa">{titulo_html}</div>
<div class="c fecha">{fdt(orden.get("cerrada_at") or datetime.now().isoformat())}</div>
<hr>
<table>
<tr class="th"><td>Producto</td><td class="c">Ctd</td><td class="r">Total</td></tr>
{rows_html}{desc_row}
<tr class="tt"><td colspan="2">TOTAL</td><td class="r">{fmt(orden["total"])}</td></tr>
</table>
<hr>
{parciales_html}{alias_html}{pago_html}<div class="c pie">{_ht(cfg.get("ticket_pie","!Gracias por su visita!"))}</div><br>
<script>window.onload=()=>{{window.print()}}</script></body></html>"""
    return _partir_palabras_largas(html), 200, {"Content-Type":"text/html;charset=utf-8"}

_COMANDA_W = 32          # columnas de la comanda (ancho de los separadores "====")

def _lineas_cliente_comanda(cfg, sector, referencia, ancho=_COMANDA_W, max_lineas=2):
    """Lineas «Cliente: <nombre>» para la comanda de mesa del sector ('cocina'/'barra'):
    [] si el interruptor comanda_cliente_<sector> no esta en "1" o la mesa no tiene
    nombre. Envuelve a `ancho` columnas y corta en `max_lineas`, terminando en "..."
    (cp850 no tiene «…»). ESCPOS.text limpia despues los caracteres raros."""
    if cfg.get(f"comanda_cliente_{sector}") != "1":
        return []
    nombre = _nfc(" ".join(str(referencia or "").split()))
    if not nombre:
        return []
    lineas = textwrap.wrap("Cliente: " + nombre, ancho, break_on_hyphens=False) or []
    if len(lineas) > max_lineas:
        lineas = lineas[:max_lineas]
        lineas[-1] = lineas[-1][:ancho - 3].rstrip() + "..."
    return lineas

@app.post("/api/ordenes/<int:oid>/imprimir-comanda")
@auth_required
def imprimir_comanda_escpos(oid):
    todos = request.args.get("todos") == "1" or (request.json or {}).get("todos", False)
    orden = row_to_dict(qone("SELECT * FROM ordenes WHERE id=?", (oid,)))
    if not orden: return jsonify({"error": "Orden no encontrada"}), 404

    mesa = row_to_dict(qone("SELECT nombre FROM mesas WHERE id=?", (orden["mesa_id"],)))

    sql = """SELECT oi.*, COALESCE(c.sector,'cocina') AS sector
             FROM orden_items oi
             LEFT JOIN productos p ON p.id = oi.producto_id
             LEFT JOIN categorias c ON c.id = p.categoria_id
             WHERE oi.orden_id=?"""
    if not todos:
        sql += " AND oi.enviado_cocina=0"
    sql += " ORDER BY oi.created_at"
    items = rows_to_list(q(sql, (oid,)))

    if not items:
        return jsonify({"ok": True, "skipped": True})

    cfg         = get_config_dict()
    cocina_activa = cfg.get("cocina_activa", "1") == "1"
    barra_activa  = cfg.get("barra_activa",  "1") == "1"
    mesa_nombre   = (mesa["nombre"] if mesa else f"Orden #{oid}").upper()
    ind           = _ind_de_orden_en(get_db(), orden)
    hora          = datetime.now().strftime("%H:%M")
    fecha_hora    = datetime.now().strftime("%d/%m/%Y %H:%M")

    cocina_items = [it for it in items if it.get("sector", "cocina") == "cocina"]
    barra_items  = [it for it in items if it.get("sector", "cocina") == "barra"]

    def build_comanda(sector_items, label):
        e = ESCPOS().init(cfg)
        e.align(1)
        e.bold(True).size(1, 1).text(f"*  {label}  *\n").bold(False)
        if ind:
            # Individual: «MESA 2 · RAUL» / «INDIVIDUAL n · RAUL», sin la línea «Cliente:»
            ax, lineas = _lineas_titulo_comanda(_titulo_comanda_ind(ind))
            e.bold(True).size(ax, 2)
            for linea in lineas:
                e.text(linea + "\n")
            e.size(1, 1).bold(False)
        else:
            e.bold(True).size(2, 2).text(mesa_nombre + "\n").size(1, 1).bold(False)
        e.text(f"#{oid}   {hora}\n")
        # Nombre del cliente (interruptor por sector, apagado por defecto): sin nombre o
        # apagado no se agrega nada y la comanda queda byte por byte como antes.
        for linea in ([] if ind else _lineas_cliente_comanda(cfg, label.lower(), orden.get("referencia"))):
            e.bold(True).text(linea + "\n").bold(False)
        e.text("================================\n")
        e.align(0)
        for it in sector_items:
            e.bold(True).size(2, 2)
            e.text(f"{it['cantidad']}x  {it['nombre_snapshot']}\n")
            e.size(1, 1).bold(False)
            if it.get("notas"):
                e.text(f"    > {it['notas']}\n")
        e.align(1)
        e.text("================================\n")
        e.text(fecha_hora + "\n")
        e.feed(3).cut()
        return e.build()

    errors  = []
    printed = 0
    impresos = []         # sectores cuya comanda salió (1.0.21: la pantalla dice «Enviado a barra»)
    fallidos = set()      # ids de los items cuya comanda no salió (sector con error de impresora)

    if cocina_activa and cocina_items:
        try:
            _enviar_impresora(build_comanda(cocina_items, "COCINA"), cfg)
            printed += 1; impresos.append("cocina")
        except Exception as ex:
            errors.append(f"Cocina: {_fallo_impresora(ex, cfg, f'Comanda cocina #{oid}')}")
            fallidos.update(it["id"] for it in cocina_items)

    if barra_activa and barra_items:
        try:
            barra_cfg = dict(cfg)
            if cfg.get("printer_ip_barra", "").strip():
                barra_cfg["printer_ip"] = cfg["printer_ip_barra"]
            if cfg.get("printer_nombre_barra", "").strip():
                barra_cfg["printer_nombre"] = cfg["printer_nombre_barra"]
            _enviar_impresora(build_comanda(barra_items, "BARRA"), barra_cfg)
            printed += 1; impresos.append("barra")
        except Exception as ex:
            errors.append(f"Barra: {_fallo_impresora(ex, barra_cfg, f'Comanda barra #{oid}')}")
            fallidos.update(it["id"] for it in barra_items)

    if errors:
        # ids_ok: lo que sí salió (o va a un sector sin impresión): «Enviar y cobrar» marca
        # como enviado solo eso. Una pantalla vieja no lo lee y sigue como antes.
        return jsonify({"error": "; ".join(errors),
                        "ids_ok": [it["id"] for it in items if it["id"] not in fallidos]}), 500
    # 1.0.21: con {"sectores": true} (la pantalla nueva) se agrega qué comandas salieron, para decir
    # «Enviado a barra». Sin pedirlo, la respuesta es la de siempre.
    extra = {"sectores": impresos} if (request.get_json(silent=True) or {}).get("sectores") is True else {}
    if printed == 0:
        return jsonify({"ok": True, "skipped": True, **extra})
    return jsonify({"ok": True, **extra})


@app.post("/api/ordenes/<int:oid>/imprimir-ticket")
@auth_required
def imprimir_ticket_escpos(oid):
    orden = row_to_dict(qone("SELECT * FROM ordenes WHERE id=?", (oid,)))
    if not orden: return jsonify({"error": "Orden no encontrada"}), 404

    mesa  = row_to_dict(qone("SELECT nombre FROM mesas WHERE id=?", (orden["mesa_id"],)))
    items = rows_to_list(q("SELECT * FROM orden_items WHERE orden_id=? ORDER BY created_at", (oid,)))
    cfg   = get_config_dict()
    sym   = cfg.get("moneda", "$")

    def fmt(n): return f"{sym}{float(n or 0):,.2f}"

    # Agrupar items iguales
    merged = {}
    for it in items:
        key = (it["nombre_snapshot"], float(it["precio_snapshot"]), it.get("notas") or "")
        if key in merged:
            merged[key]["cantidad"] += int(it["cantidad"])
        else:
            merged[key] = {"nombre": it["nombre_snapshot"],
                           "precio": float(it["precio_snapshot"]),
                           "notas":  it.get("notas") or "",
                           "cantidad": int(it["cantidad"])}

    es_preticket = not orden.get("forma_pago")
    mesa_nombre  = mesa["nombre"] if mesa else f"Orden #{oid}"
    ind          = _ind_de_orden_en(get_db(), orden)
    tipo_label   = "PRE-TICKET" if es_preticket else "TICKET"
    fecha_hora   = ""
    ts = orden.get("cerrada_at") or datetime.now().isoformat()
    try:
        fecha_hora = datetime.fromisoformat(ts).strftime("%d/%m/%Y %H:%M")
    except Exception:
        fecha_hora = datetime.now().strftime("%d/%m/%Y %H:%M")

    e = ESCPOS().init(cfg)

    # Logo
    logo_ruta = cfg.get("logo_ticket") or cfg.get("logo") or ""
    if logo_ruta:
        logo_path = BASE_DIR / "public" / logo_ruta.lstrip("/")
        if logo_path.exists():
            e.image_raster(str(logo_path), max_w=200, center=True)

    # Encabezado
    e.align(1)
    if cfg_nombre(cfg): e.bold(True).size(1, 2).text(cfg_nombre(cfg) + "\n").size(1, 1).bold(False)
    if cfg.get("direccion"):
        e.text(cfg["direccion"] + "\n")
    if cfg.get("telefono"):
        e.text("Tel: " + cfg["telefono"] + "\n")
    e.text("------------------------------------------\n")
    # Cobro parcial (D6): «Orden #N · Parcial k (nombre)» o «Orden #N · Saldo» (N = la
    # orden original). Sin parciales el encabezado queda byte por byte como antes.
    ctx = _ctx_ticket(orden)
    if ind:
        # Individual: «Individual n · Nombre (Mesa X)» (partido a 42) y debajo el tipo
        e.bold(True)
        for parte in textwrap.wrap(ind["rotulo"], 42, break_on_hyphens=False) or [""]:
            e.text(parte + "\n")
        if ctx and ctx["titulo"]:
            e.text(f"{tipo_label}\n")
            for parte in textwrap.wrap(_nfc(" ".join(ctx["titulo"].split())), 42, break_on_hyphens=False) or [""]:
                e.text(parte + "\n")
        else:
            e.text(f"{tipo_label} #{oid}\n")
        e.bold(False)
    elif ctx and ctx["titulo"]:
        e.bold(True).text(f"{mesa_nombre}  --  {tipo_label}\n")
        for parte in textwrap.wrap(_nfc(" ".join(ctx["titulo"].split())), 42, break_on_hyphens=False) or [""]:
            e.text(parte + "\n")
        e.bold(False)
    else:
        e.bold(True).text(f"{mesa_nombre}  --  {tipo_label} #{oid}\n").bold(False)
    e.text(fecha_hora + "\n")
    e.text("------------------------------------------\n")

    # Items
    LINE_W = 42
    def ticket_row(left, right, width=LINE_W):
        left, right = _nfc(left), _nfc(right)
        max_left = width - len(right) - 1
        if len(left) > max_left:
            left = left[:max_left - 1] + "."
        return left + " " * max(1, width - len(left) - len(right)) + right + "\n"

    e.align(0)
    for it in merged.values():
        tot = it["cantidad"] * it["precio"]
        e.text(ticket_row(f"{it['cantidad']}x {it['nombre']}", fmt(tot)))
        if it["notas"]:
            e.text(f"   > {it['notas']}\n")

    # Descuento
    desc = float(orden.get("descuento") or 0)
    if desc > 0:
        e.text("-" * LINE_W + "\n")
        e.text(ticket_row(_rotulo_descuento(orden), f"-{fmt(desc)}"))

    # Total
    e.align(1)
    e.text("==========================================\n")
    e.bold(True).size(1, 2).text(f"TOTAL  {fmt(orden['total'])}\n").size(1, 1).bold(False)
    e.text("==========================================\n")

    # Parciales de la visita: en el saldo, una linea; en el pre-ticket, uno por uno.
    if ctx and ctx["tipo"] == "saldo":
        e.text(f"Parciales cobrados: {ctx['n']} ({fmt(ctx['suma'])})\n")
        e.text("------------------------------------------\n")
    if ctx and ctx["tipo"] == "abierta" and es_preticket:
        e.align(0).text("Ya cobrado:\n")
        for pv in ctx["vigentes"]:
            e.text(ticket_row(" ".join(str(pv["etiqueta"]).split()), fmt(pv["total"])))
        e.align(1).text("------------------------------------------\n")

    # Alias para transferencias: solo en el pre-ticket (orden sin forma de pago), con el
    # interruptor prendido y un alias cargado. Envuelve a LINE_W (80 mm): un alias de
    # hasta 40 caracteres nunca se parte; ESCPOS.text limpia los caracteres raros.
    if es_preticket:
        lineas = _alias_pre_ticket(cfg)
        for etiqueta, valor in lineas:
            for parte in textwrap.wrap(_nfc(etiqueta + valor), LINE_W, break_on_hyphens=False) or [""]:
                e.bold(etiqueta.startswith("Transf")).text(parte + "\n").bold(False)
        if lineas:
            e.text("------------------------------------------\n")

    # Pago
    if not es_preticket:
        mp2 = float(orden.get("monto_pago2") or 0) if orden.get("forma_pago2") else 0.0
        if mp2 > 0:
            # Pago dividido: los dos medios con su monto (antes solo salia el primero)
            e.text(ticket_row(f"Pago: {str(orden.get('forma_pago') or '').upper()}", fmt(float(orden['total'] or 0) - mp2)))
            e.text(ticket_row(f"      {str(orden['forma_pago2']).upper()}", fmt(mp2)))
        else:
            e.text(f"Pago: {orden.get('forma_pago', '').upper()}\n")
        if ctx and ctx["tipo"] in ("parcial", "saldo") and orden.get("cobrado_por"):
            e.text(f"Cobró: {' '.join(str(orden['cobrado_por']).split())}\n")
        e.text("------------------------------------------\n")

    # Pie
    pie = cfg.get("ticket_pie", "¡Gracias por su visita!")
    if pie:
        e.text(pie + "\n")

    e.feed(3).cut()

    try:
        _enviar_impresora(e.build(), cfg)
    except Exception as ex:
        return jsonify({"error": _fallo_impresora(ex, cfg, f"Ticket #{oid}")}), 500
    # Pre-ticket impreso: la mesa lo muestra en Mesas (hora; reimprimir la actualiza).
    # Solo si la impresion salio bien y la mesa sigue abierta.
    if es_preticket:
        q("UPDATE ordenes SET preticket_at=? WHERE id=? AND estado='abierta'",
          (_ahora().strftime("%Y-%m-%d %H:%M:%S"), oid))
    return jsonify({"ok": True})


_CSS_CLI_COMANDA = (".cli{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;"
                    "overflow-wrap:anywhere;margin-top:2px}")

@app.get("/print/comanda/<int:oid>")
@auth_required
def print_comanda(oid):
    orden = row_to_dict(qone("SELECT * FROM ordenes WHERE id=?", (oid,)))
    if not orden: abort(404)
    mesa  = row_to_dict(qone("SELECT nombre FROM mesas WHERE id=?", (orden["mesa_id"],)))
    ind   = _ind_de_orden_en(get_db(), orden)
    sql   = "SELECT * FROM orden_items WHERE orden_id=? AND enviado_cocina=0 ORDER BY created_at" \
            if request.args.get("todos") != "1" else \
            "SELECT * FROM orden_items WHERE orden_id=? ORDER BY created_at"
    items = rows_to_list(q(sql, (oid,)))
    hora  = datetime.now().strftime("%H:%M")
    # Misma condicion que la ESC/POS: nombre de la mesa e interruptor prendido en el
    # sector de alguno de los items de esta comanda (sector de la categoria, como alla).
    cfg   = get_config_dict()
    cli_html = ""
    if orden.get("referencia") and items and not ind:
        sectores = {r["sector"] for r in q("""SELECT DISTINCT COALESCE(c.sector,'cocina') AS sector FROM orden_items oi
                       LEFT JOIN productos p ON p.id=oi.producto_id LEFT JOIN categorias c ON c.id=p.categoria_id
                       WHERE oi.id IN (%s)""" % ",".join("?" * len(items)), tuple(it["id"] for it in items))}
        if any(cfg.get(f"comanda_cliente_{s}") == "1" for s in sectores):
            nombre = " ".join(str(orden["referencia"]).split())
            cli_html = f'<div class="c b cli">Cliente: {_html.escape(nombre)}</div>'

    rows_html = "".join(
        f'<div class="item"><span class="ctd">{it["cantidad"]}x</span> {_ht(it["nombre_snapshot"])}'
        f'{"<div class=nota>→ "+_ht(it["notas"])+"</div>" if it.get("notas") else ""}</div>'
        for it in items
    ) or '<div style="text-align:center">Sin items pendientes</div>'

    html = f"""<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Comanda</title>
<style>*{{margin:0;padding:0;box-sizing:border-box}}body{{font-family:'Courier New',monospace;font-size:13px;width:80mm;padding:4mm;color:#000;background:#fff}}
.c{{text-align:center}}.b{{font-weight:bold}}.xl{{font-size:22px}}hr{{border:none;border-top:2px solid #000;margin:5px 0}}
.item{{margin:3px 0}}.nota{{font-size:11px;margin-left:12px}}.ctd{{font-size:18px;font-weight:bold}}{_CSS_CLI_COMANDA if cli_html else ""}</style></head><body>
<div class="c b">─── COMANDA ───</div>
{f'<div class="c xl b" style="overflow-wrap:anywhere">{_ht(_titulo_comanda_ind(ind))}</div>' if ind else f'<div class="c xl b">{_ht(mesa["nombre"])}</div>'}
<div class="c b">{hora} — #{oid}</div>{cli_html}<hr>{rows_html}<hr>
<script>window.onload=()=>{{window.print()}}</script></body></html>"""
    return html, 200, {"Content-Type":"text/html;charset=utf-8"}

# ─── Serve SPA ────────────────────────────────────────────────────────────────
@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def spa(path):
    full = Path(app.static_folder) / path
    if path and full.exists():
        return send_from_directory(app.static_folder, path)
    return send_from_directory(app.static_folder, "index.html")

# ─── Salida del servidor cuando no hay consola visible ───────────────────────
# Lanzado por el auxiliar de reinicio, stdout/stderr son _restart_stdout/stderr.tmp:
# el servidor los deja abiertos y Werkzeug agrega una linea por peticion (~70 bytes)
# sin limite. Lanzado por iniciar_oculto.vbs la salida iba a una consola oculta y se
# perdia. En esos casos (sin ventana de consola visible) la salida pasa a
# server_log.txt con rotacion, y el log de peticiones de Werkzeug baja a WARNING.
# Se activa justo antes de app.run(): lo que se imprime al arrancar (errores de
# init_db, etc.) sigue yendo a los .tmp, que el auxiliar vuelca en restart_log.txt si
# el health-check falla. Desde una consola visible (desarrollo) no cambia nada.
_SERVER_LOG     = BASE_DIR / "server_log.txt"
_SERVER_LOG_ANT = BASE_DIR / "server_log.1.txt"
_SERVER_LOG_MAX = 1_000_000          # bytes; al pasarlo se rota (queda 1 archivo anterior)

def _consola_visible() -> bool:
    """True si el proceso tiene una ventana de consola visible. Ante la duda, True
    (no se toca la salida)."""
    if os.name != "nt":
        return True
    try:
        import ctypes
        k32, u32 = ctypes.WinDLL("kernel32"), ctypes.WinDLL("user32")
        k32.GetConsoleWindow.restype = ctypes.c_void_p
        h = k32.GetConsoleWindow()
        return bool(h) and bool(u32.IsWindowVisible(ctypes.c_void_p(h)))
    except Exception:
        return True

import io as _io

class _SalidaRotativa(_io.TextIOBase):
    """Reemplazo de sys.stdout/sys.stderr que escribe en server_log.txt y, al pasar
    de _SERVER_LOG_MAX, lo renombra a server_log.1.txt y empieza otro. Seguro con
    varios hilos. Nunca levanta excepciones al escribir."""
    def __init__(self):
        self._lock = _threading.Lock()
        self._f = open(_SERVER_LOG, "a", encoding="utf-8", errors="replace")

    @property
    def encoding(self):
        return "utf-8"

    def writable(self):
        return True

    def write(self, s):
        try:
            with self._lock:
                self._f.write(s)
                self._f.flush()
                if self._f.tell() > _SERVER_LOG_MAX:
                    self._rotar()
        except Exception:
            pass
        return len(s)

    def _rotar(self):
        self._f.close()
        try:
            os.replace(_SERVER_LOG, _SERVER_LOG_ANT)
            modo = "a"
        except OSError:
            modo = "w"           # no se pudo renombrar: se vacia, para no crecer sin limite
        self._f = open(_SERVER_LOG, modo, encoding="utf-8", errors="replace")

    def flush(self):
        try:
            with self._lock:
                self._f.flush()
        except Exception:
            pass

def _redirigir_salida_si_oculto():
    if getattr(sys, "frozen", False) or _consola_visible():
        return                   # el .exe ya va a server.log; con consola visible, no se toca
    try:
        import logging
        salida = _SalidaRotativa()
        sys.stdout = sys.stderr = salida
        logging.getLogger("werkzeug").setLevel(logging.WARNING)
        print(f"\n=== {datetime.now().strftime('%Y-%m-%d %H:%M:%S')} servidor {RUNNING_VERSION} "
              f"(pid {os.getpid()}) iniciando en el puerto {os.environ.get('CB_PORT', 3000)}; "
              f"log de peticiones en nivel WARNING ===", flush=True)
    except Exception:
        pass                     # si algo falla, se sigue con la salida original

# ─── Restablecer contraseña (solo desde la PC del servidor) ───────────────────
# `python app.py --restablecer-password`, en una consola ABIERTA COMO ADMINISTRADOR
# de Windows en la carpeta de la instalación. Usa la base de esa carpeta (BASE_DIR)
# y no abre ninguna ruta web. No hay ningún .bat ni acceso directo a propósito.
def _es_admin_windows():
    """True si este proceso corre con permisos de administrador (elevado).
    Fuera de Windows: root. Ante cualquier error: False (no se arriesga)."""
    try:
        if os.name == "nt":
            import ctypes
            return bool(ctypes.windll.shell32.IsUserAnAdmin())
        return os.geteuid() == 0
    except Exception:
        return False

def _descartar_secret_nuevo():
    """Si ESTE proceso generó instance/secret.key al importar app.py y al final no
    hizo nada, lo borra: abortar o cancelar no deja archivos nuevos."""
    if _SECRET_NUEVO and not os.environ.get("CB_SECRET"):
        try:
            (BASE_DIR / "instance" / "secret.key").unlink()
        except Exception:
            pass

def _cli_restablecer_password(entrada=None, clave=None, salida=print):
    """Diálogo de consola. entrada/clave: funciones para leer (input/getpass;
    reemplazables en pruebas). Devuelve 0 si restableció, 1 si se canceló, 2 sin permisos de administrador."""
    import getpass as _gp
    entrada = entrada or input
    clave = clave or _gp.getpass
    def preguntar(txt):
        try:
            return entrada(txt).strip()
        except (EOFError, KeyboardInterrupt):
            return None
    def si(txt):
        r = preguntar(txt + " (s/n): ")
        return bool(r) and r.lower() in ("s", "si", "sí")

    salida("")
    salida("=" * 52)
    salida("  Comedor & Bar  -  Restablecer contraseña")
    salida("=" * 52)
    # Lo primero: sin permisos de administrador no se abre la base.
    if not _es_admin_windows():
        salida("  Hace falta ejecutarlo con permisos de ADMINISTRADOR de Windows.")
        salida("  Abrí «Símbolo del sistema» con clic derecho > «Ejecutar como administrador»,")
        salida("  andá a la carpeta del sistema y corré:  .venv\\Scripts\\python.exe app.py --restablecer-password")
        salida("  No se modificó nada.")
        _descartar_secret_nuevo()
        return 2
    salida(f"  Base: {DB_PATH}")
    if not DB_PATH.exists():
        salida("  No se encontró la base de esta instalación. No se hizo nada.")
        _descartar_secret_nuevo()
        return 1
    if _SECRET_NUEVO:
        salida("  ATENCIÓN: faltaba instance\\secret.key y se generó uno nuevo. Las demás")
        salida("  contraseñas de esta base dejarán de funcionar (solo la que restablezcas).")
        if not si("  ¿Seguir igual?"):
            salida("  Cancelado. No se modificó nada.")
            _descartar_secret_nuevo()
            return 1
    init_db()
    adoptada = False
    with app.app_context():
        key_distinta = _estado_key() == "distinta"
        if key_distinta:
            salida("")
            salida("  ATENCIÓN: esta base es de una instalación con OTRA clave de seguridad")
            salida("  (instance\\secret.key). Por eso nadie puede entrar con su contraseña.")
            salida("  Después de restablecer, se puede ADOPTAR la clave de esta instalación.")
        usuarios = rows_to_list(q("SELECT id,username,nombre,rol,activo FROM usuarios WHERE eliminado=0 ORDER BY id"))
        roles = {"admin": "Administrador", "caja": "Cajero", "mesero": "Mesero", "owner": "Owner"}
        salida("")
        salida("  Usuarios:")
        for i, u in enumerate(usuarios, 1):
            salida(f"   {i:>2}) {u['username']:<14} {u['nombre']:<20} {roles.get(u['rol'], u['rol']):<14}"
                   f"{'' if u['activo'] else 'INACTIVO'}")
        salida("")
        elegido = None
        for _ in range(3):
            r = preguntar("  Usuario a restablecer (nombre de usuario o número): ")
            if r is None or r == "":
                salida("  Cancelado. No se modificó nada.")
                return 1
            elegido = next((u for i, u in enumerate(usuarios, 1) if r == str(i) or r == u["username"]), None)
            if elegido: break
            salida(f"  No existe el usuario «{r}».")
        if not elegido:
            salida("  Cancelado. No se modificó nada.")
            return 1
        nueva = None
        for _ in range(3):
            try:
                p1 = clave(f"  Contraseña nueva (mínimo {CLAVE_MIN} caracteres, no se ve al escribir): ")
                p2 = clave("  Repetir la contraseña nueva: ")
            except (EOFError, KeyboardInterrupt):
                salida("  Cancelado. No se modificó nada.")
                return 1
            err = _error_clave_nueva(p1, p2, elegido["username"])
            if not err:
                nueva = p1
                break
            salida(f"  {err}.")
        if not nueva:
            salida("  Cancelado. No se modificó nada.")
            return 1
        rol_txt = roles.get(elegido["rol"], elegido["rol"])
        if not si(f"  ¿Restablecer la contraseña de {elegido['username']} ({elegido['nombre']}, {rol_txt})?"):
            salida("  Cancelado. No se modificó nada.")
            return 1
        reactivar = False
        if not elegido["activo"]:
            reactivar = si(f"  {elegido['username']} está INACTIVO. ¿Reactivarlo?")
        q("UPDATE usuarios SET password=?, debe_cambiar_clave=1 WHERE id=?", (hash_pw(nueva), elegido["id"]))
        if reactivar:
            q("UPDATE usuarios SET activo=1 WHERE id=?", (elegido["id"],))
        _cerrar_sesiones(elegido["id"])
        log_action("Restableció la contraseña (desde la PC del servidor)",
                   f"de {elegido['username']} ({elegido['nombre']})" + (" y lo reactivó" if reactivar else "")
                   + "; sus sesiones abiertas se cerraron; al entrar tiene que elegir una nueva",
                   nombre="PC del servidor", color="#607d8b")
        if key_distinta:
            salida("")
            salida("  La base sigue marcada con la otra clave de seguridad. Si la adoptás, el aviso")
            salida("  de la pantalla de inicio desaparece. IMPORTANTE: las DEMÁS cuentas van a seguir")
            salida("  sin poder entrar hasta que restablezcas su contraseña una por una (con esta misma")
            salida("  opción). Si todavía podés recuperar la secret.key original, no la adoptes:")
            salida("  volvé a poner ese archivo en instance\\ y todo vuelve a funcionar.")
            if si("  ¿Adoptar la clave de seguridad de esta instalación?"):
                q("UPDATE config SET valor=? WHERE clave=?", (_marca_actual(), _CLAVE_MARCA))
                log_action("Adoptó la clave de seguridad de esta instalación (desde la PC del servidor)",
                           "las cuentas sin restablecer siguen sin poder entrar",
                           nombre="PC del servidor", color="#607d8b")
                adoptada = True
                salida("  Clave de seguridad adoptada.")
            else:
                salida("  No se adoptó: el aviso sigue en la pantalla de inicio.")
    salida("")
    salida(f"  Listo: {elegido['username']} ya puede entrar con la contraseña nueva (al entrar"
           " va a tener que elegir otra, solo suya)."
           + (" Quedó activo." if reactivar else "")
           + (" La clave de seguridad quedó adoptada." if adoptada else ""))
    return 0

# ─── Arrancar ─────────────────────────────────────────────────────────────────
def _puerto_en_uso(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return True
    except OSError:
        return False

if __name__ == "__main__":
    # Modo consola, sin servidor y solo como administrador (ver _cli_restablecer_password)
    if sys.argv[1:] == ["--restablecer-password"]:
        sys.exit(_cli_restablecer_password())
    # Solo informa (lo usa importar_datos.ps1): 0 = la base y la key coinciden o la base no
    # tiene marca todavía, 3 = la base es de otra key. No escribe nada.
    if sys.argv[1:] == ["--verificar-key"]:
        try:
            _c = sqlite3.connect(DB_PATH); _e = _estado_key(_c); _c.close()
        except Exception:
            _e = "sin_marca"
        print({"ok": "  Clave de seguridad: coincide con la base.",
               "sin_marca": "  Clave de seguridad: la base todavía no tiene marca (se graba al primer inicio de sesión).",
               "distinta": "  ATENCIÓN: la base es de una instalación con OTRA clave de seguridad (secret.key).\n"
                           "  Las contraseñas guardadas no van a funcionar. Si tenés la secret.key de la PC\n"
                           "  de origen, copiala a instance\\ con el sistema cerrado; si no, restablecé\n"
                           "  las contraseñas con:  .venv\\Scripts\\python.exe app.py --restablecer-password"}[_e])
        _descartar_secret_nuevo()
        sys.exit(3 if _e == "distinta" else 0)

    port = int(os.environ.get("CB_PORT", 3000))

    # UNA SOLA INSTANCIA: si ya hay un servidor escuchando en el puerto, salir.
    # En Windows el servidor de Flask usa SO_REUSEADDR y una segunda instancia
    # puede "arrancar" sin recibir conexiones, quedando como proceso sobrante
    # (el acceso directo lanza un Python nuevo en cada doble clic).
    if _puerto_en_uso(port):
        print(f"\n  Comedor & Bar ya esta abierto: hay un servidor escuchando en el puerto {port}.\n"
              f"  Abri http://localhost:{port} en el navegador. Para reiniciarlo usa INICIAR.bat\n"
              f"  o 'Reiniciar sistema' en Configuracion. Esta instancia se cierra.\n")
        sys.exit(2)

    # Actualización cortada a mitad de la copia (corte de luz, proceso cerrado): se
    # restaura la versión anterior y se vuelve a lanzar app.py (este proceso cargó el
    # app.py que se acaba de restaurar). Este proceso queda esperando al nuevo, así
    # INICIAR.bat y el auxiliar de reinicio siguen viendo un proceso vivo.
    if not getattr(sys, "frozen", False) and _recuperar_actualizacion_cortada():
        sys.exit(subprocess.call([sys.executable, str(BASE_DIR / "app.py")] + sys.argv[1:],
                                 cwd=str(BASE_DIR)))

    init_db()
    _avisar_key_al_arrancar()         # base de otra secret.key: aviso en consola y registro
    auto_cierre_al_iniciar()          # turno de una jornada ya terminada: cierre automatico
    # Respaldo de arranque en su hilo (no demora el inicio); solo si el último
    # respaldo exitoso tiene más de 1 hora. Ver _respaldo_inicio().
    _threading.Thread(target=_respaldo_inicio, daemon=True, name="respaldo-inicio").start()

    if getattr(sys, 'frozen', False):
        # Abrir el navegador automáticamente al iniciar el exe
        import threading, webbrowser
        def _abrir_browser():
            time.sleep(1.8)
            webbrowser.open(f"http://localhost:{port}")
        threading.Thread(target=_abrir_browser, daemon=True).start()
    else:
        print(f"\n  Comedor-Bar  ->  http://localhost:{port}")
        print("   admin/admin123  |  caja/caja123  |  mozo/mozo123\n")

    _redirigir_salida_si_oculto()
    app.run(host="0.0.0.0", port=port, debug=False, use_reloader=False)
