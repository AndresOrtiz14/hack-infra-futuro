-- Avisos, costumbres y datos del dueño. Todo con el mismo candado por negocio.

ALTER TABLE negocios
  ADD COLUMN fiel_visitas integer NOT NULL DEFAULT 8 CHECK (fiel_visitas > 0),
  ADD COLUMN fiel_dias integer NOT NULL DEFAULT 30 CHECK (fiel_dias BETWEEN 1 AND 365),
  ADD COLUMN avisar_cada_sello boolean NOT NULL DEFAULT false,
  ADD COLUMN regalo_cumple text,
  ADD COLUMN zona_horaria text NOT NULL DEFAULT 'America/Santiago';

-- El grupo de control se sortea una vez, al crear al cliente: 1 de cada 10 no recibe ofertas.
ALTER TABLE clientes
  ADD COLUMN grupo_control boolean NOT NULL DEFAULT (random() < 0.1),
  ADD COLUMN texto_cercania text;

-- El regalo de cumpleaños es un premio con su propia descripción.
ALTER TABLE premios ADD COLUMN descripcion text;

CREATE TABLE ubicaciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id  uuid NOT NULL REFERENCES negocios(id),
  nombre      text NOT NULL,
  latitud     numeric(9,6) NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud    numeric(9,6) NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ubicaciones_negocio ON ubicaciones (negocio_id);

CREATE TABLE ofertas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id  uuid NOT NULL REFERENCES negocios(id),
  fecha       date NOT NULL,
  titulo      text NOT NULL,
  producto    text,              -- si está, va primero a quienes más lo piden
  para        text NOT NULL DEFAULT 'todos' CHECK (para IN ('todos','fieles','se_van')),
  activa      boolean NOT NULL DEFAULT true,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ofertas_dia ON ofertas (negocio_id, fecha);

-- Se recalcula cada noche a partir de las compras.
CREATE TABLE costumbres (
  cliente_id       uuid PRIMARY KEY REFERENCES clientes(id) ON DELETE CASCADE,
  negocio_id       uuid NOT NULL REFERENCES negocios(id),
  visitas_periodo  integer NOT NULL,
  dias_distintos   integer NOT NULL,
  ultima_visita    timestamptz,
  frecuencia_dias  numeric(8,2),
  minuto_habitual  integer,
  favorito         text,
  fiel             boolean NOT NULL,
  se_va            boolean NOT NULL,
  calculado_en     timestamptz NOT NULL
);
CREATE INDEX costumbres_negocio ON costumbres (negocio_id);

CREATE TABLE avisos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id       uuid NOT NULL REFERENCES negocios(id),
  cliente_id       uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  tipo             text NOT NULL CHECK (tipo IN ('sello','primer_sello','mitad','falta_uno','premio',
                     'premio_por_vencer','sellos_por_vencer','cumpleanos','oferta','manual')),
  mensaje          text NOT NULL,
  clave            text NOT NULL,     -- evita mandar dos veces lo mismo
  programado_para  timestamptz NOT NULL DEFAULT now(),
  estado           text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','enviando','enviado','omitido','fallido')),
  motivo_omision   text,
  intentos         integer NOT NULL DEFAULT 0,
  ultimo_error     text,
  reclamado_en     timestamptz,
  enviado_en       timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cliente_id, tipo, clave)
);
CREATE INDEX avisos_por_despachar ON avisos (programado_para) WHERE estado IN ('pendiente','enviando');
CREATE INDEX avisos_cliente ON avisos (cliente_id, enviado_en DESC);

-- Un proceso diario corre una sola vez por día aunque haya varias copias del servicio.
CREATE TABLE procesos_corridos (
  nombre  text NOT NULL,
  dia     date NOT NULL,
  en      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (nombre, dia)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON ubicaciones, ofertas, costumbres TO fidelizacion_negocio;
GRANT SELECT, INSERT, UPDATE ON avisos TO fidelizacion_negocio;

ALTER TABLE ubicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE ofertas ENABLE ROW LEVEL SECURITY;
ALTER TABLE costumbres ENABLE ROW LEVEL SECURITY;
ALTER TABLE avisos ENABLE ROW LEVEL SECURITY;
CREATE POLICY solo_propio ON ubicaciones TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON ofertas TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON costumbres TO fidelizacion_negocio
  USING (negocio_id = negocio_activo() AND cliente_id IN (SELECT id FROM clientes));
CREATE POLICY solo_propio ON avisos TO fidelizacion_negocio
  USING (negocio_id = negocio_activo() AND cliente_id IN (SELECT id FROM clientes));
