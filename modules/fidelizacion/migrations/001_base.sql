-- Fidelización: un negocio, sus conexiones de venta, sus clientes y sus sellos.
-- Los sellos son un libro de movimientos: el saldo se suma, nunca se pisa.

CREATE TABLE negocios (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  nombre        text NOT NULL,
  color         text NOT NULL DEFAULT '#1f2937',
  clave_panel   text NOT NULL,
  creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE conexiones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id  uuid NOT NULL REFERENCES negocios(id),
  tipo        text NOT NULL CHECK (tipo IN ('generica','higestio','restaurant','fudo','toteat')),
  nombre      text NOT NULL,
  llave_hash  text NOT NULL UNIQUE,
  activa      boolean NOT NULL DEFAULT true,
  creado_en   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE clientes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id      uuid NOT NULL REFERENCES negocios(id),
  rut             text NOT NULL,
  correo          text NOT NULL,
  telefono        text NOT NULL,
  nombre          text NOT NULL,
  codigo          text NOT NULL UNIQUE,
  token_wallet    text NOT NULL UNIQUE,
  acepto_datos_en timestamptz NOT NULL,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (negocio_id, rut)
);

CREATE TABLE programas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id    uuid NOT NULL REFERENCES negocios(id),
  nombre        text NOT NULL,
  premio        text NOT NULL,
  meta          integer NOT NULL CHECK (meta > 0),
  modo          text NOT NULL CHECK (modo IN ('por_compra','por_unidad')),
  categoria     text,            -- null: cualquier categoría
  canal         text,            -- null: cualquier canal
  monto_minimo  integer NOT NULL DEFAULT 0,
  activo        boolean NOT NULL DEFAULT true,
  creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE compras (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id   uuid NOT NULL REFERENCES negocios(id),
  conexion_id  uuid NOT NULL REFERENCES conexiones(id),
  cliente_id   uuid REFERENCES clientes(id),
  externo_id   text NOT NULL,
  fecha        timestamptz NOT NULL,
  total        integer NOT NULL,
  canal        text NOT NULL,
  medio_pago   text NOT NULL,
  local        text NOT NULL,
  anulada      boolean NOT NULL DEFAULT false,
  original     jsonb NOT NULL,
  creado_en    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conexion_id, externo_id)
);
CREATE INDEX compras_cliente ON compras (cliente_id, fecha DESC);
CREATE INDEX compras_sin_cliente ON compras (negocio_id, fecha DESC) WHERE cliente_id IS NULL;

CREATE TABLE compra_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compra_id        uuid NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
  sku              text,
  nombre           text NOT NULL,
  categoria        text NOT NULL,
  cantidad         numeric(12,3) NOT NULL,
  precio_unitario  integer NOT NULL,
  total            integer NOT NULL
);
CREATE INDEX compra_items_compra ON compra_items (compra_id);

CREATE TABLE premios (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id   uuid NOT NULL REFERENCES clientes(id),
  programa_id  uuid NOT NULL REFERENCES programas(id),
  compra_id    uuid REFERENCES compras(id),
  estado       text NOT NULL DEFAULT 'disponible' CHECK (estado IN ('disponible','canjeado','revertido')),
  emitido_en   timestamptz NOT NULL DEFAULT now(),
  canjeado_en  timestamptz
);
CREATE INDEX premios_cliente ON premios (cliente_id, estado);

CREATE TABLE movimientos_sellos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id   uuid NOT NULL REFERENCES clientes(id),
  programa_id  uuid NOT NULL REFERENCES programas(id),
  compra_id    uuid REFERENCES compras(id),
  premio_id    uuid REFERENCES premios(id),
  delta        integer NOT NULL,
  motivo       text NOT NULL CHECK (motivo IN ('compra','premio','anulacion','premio_revertido')),
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX movimientos_saldo ON movimientos_sellos (cliente_id, programa_id);
-- Una compra suma una sola vez por programa, y se anula una sola vez.
CREATE UNIQUE INDEX movimientos_una_vez ON movimientos_sellos (compra_id, programa_id, motivo)
  WHERE motivo IN ('compra','anulacion');

-- Teléfonos registrados en Apple Wallet para avisarles cuando cambia la tarjeta.
CREATE TABLE apple_registros (
  dispositivo  text NOT NULL,
  serial       text NOT NULL,
  push_token   text NOT NULL,
  creado_en    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dispositivo, serial)
);
