-- ============================================================
--  Comedor-Bar  |  Schema Base de Datos
-- ============================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode  = WAL;

-- ── USUARIOS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS usuarios (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT    UNIQUE NOT NULL,
  password   TEXT    NOT NULL,
  nombre     TEXT    NOT NULL,
  rol        TEXT    NOT NULL CHECK(rol IN ('admin','caja','mesero','owner')),
  color      TEXT    NOT NULL DEFAULT '#e67e22',
  activo     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── MESAS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS mesas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  numero     INTEGER NOT NULL,
  nombre     TEXT,           -- alias opcional  ej: "Terraza 1"
  capacidad  INTEGER NOT NULL DEFAULT 4,
  zona       TEXT    DEFAULT 'Salon',
  activa     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── CATEGORIAS ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categorias (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre     TEXT    UNIQUE NOT NULL,
  orden      INTEGER NOT NULL DEFAULT 0,
  color      TEXT    DEFAULT '#1a3a5c',   -- color hex del botón
  activa     INTEGER NOT NULL DEFAULT 1
);

-- ── PRODUCTOS ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS productos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre       TEXT    NOT NULL,
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  precio       REAL    NOT NULL DEFAULT 0,
  descripcion  TEXT    DEFAULT '',
  imagen       TEXT    DEFAULT '',   -- ruta relativa  /img/productos/xxx.jpg
  activo       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── ORDENES (mesas abiertas) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS ordenes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  mesa_id      INTEGER NOT NULL REFERENCES mesas(id),
  mesero_id    INTEGER REFERENCES usuarios(id),
  estado       TEXT    NOT NULL DEFAULT 'abierta'
                       CHECK(estado IN ('abierta','pagada','cancelada')),
  abierta_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  cerrada_at   TEXT,
  subtotal     REAL    NOT NULL DEFAULT 0,
  descuento    REAL    NOT NULL DEFAULT 0,
  total        REAL    NOT NULL DEFAULT 0,
  forma_pago   TEXT    DEFAULT '',
  forma_pago2  TEXT    DEFAULT '',
  monto_pago2  REAL    DEFAULT 0,
  observaciones TEXT   DEFAULT ''
);

-- ── ITEMS DE ORDEN ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS orden_items (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  orden_id        INTEGER NOT NULL REFERENCES ordenes(id) ON DELETE CASCADE,
  producto_id     INTEGER NOT NULL REFERENCES productos(id),
  nombre_snapshot TEXT    NOT NULL,   -- nombre en el momento del pedido
  precio_snapshot REAL    NOT NULL,   -- precio en el momento del pedido
  cantidad        INTEGER NOT NULL DEFAULT 1,
  notas           TEXT    DEFAULT '',
  enviado_cocina  INTEGER NOT NULL DEFAULT 0,
  enviado_at      TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── GASTOS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS gastos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  categoria   TEXT    NOT NULL DEFAULT 'General',
  descripcion TEXT    NOT NULL,
  monto       REAL    NOT NULL,
  usuario_id  INTEGER REFERENCES usuarios(id),
  fecha       TEXT    NOT NULL DEFAULT (date('now','localtime')),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── CIERRES DE CAJA ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cierres_caja (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id      INTEGER NOT NULL REFERENCES usuarios(id),
  fecha           TEXT    NOT NULL DEFAULT (date('now','localtime')),
  total_ventas    REAL    NOT NULL DEFAULT 0,
  total_gastos    REAL    NOT NULL DEFAULT 0,
  efectivo        REAL    NOT NULL DEFAULT 0,
  tarjeta         REAL    NOT NULL DEFAULT 0,
  transferencia   REAL    NOT NULL DEFAULT 0,
  diferencia      REAL    NOT NULL DEFAULT 0,
  observaciones   TEXT    DEFAULT '',
  backup_file     TEXT    DEFAULT '',
  created_at      TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── APERTURAS DE CAJA ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS aperturas_caja (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  fecha      TEXT    NOT NULL DEFAULT (date('now','localtime')),
  created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── RESERVAS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reservas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre     TEXT    NOT NULL,
  telefono   TEXT    DEFAULT '',
  pax        INTEGER NOT NULL DEFAULT 2,
  fecha      TEXT    NOT NULL,
  hora       TEXT    NOT NULL,
  mesa_id    INTEGER REFERENCES mesas(id),
  estado     TEXT    NOT NULL DEFAULT 'pendiente'
             CHECK(estado IN ('pendiente','confirmada','cancelada','completada')),
  notas      TEXT    DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ── CONFIG DEL LOCAL ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

-- ── INDICES ─────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_ordenes_mesa    ON ordenes(mesa_id);
CREATE INDEX IF NOT EXISTS idx_ordenes_estado  ON ordenes(estado);
CREATE INDEX IF NOT EXISTS idx_items_orden     ON orden_items(orden_id);
CREATE INDEX IF NOT EXISTS idx_productos_cat   ON productos(categoria_id);
CREATE INDEX IF NOT EXISTS idx_gastos_fecha    ON gastos(fecha);
CREATE INDEX IF NOT EXISTS idx_reservas_fecha  ON reservas(fecha);
