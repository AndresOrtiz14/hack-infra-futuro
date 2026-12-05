-- Personas que entran al panel: el dueño ve todo, el cajero solo la caja.
-- Antes cada negocio tenía una sola clave; ahora cada persona tiene la suya.

CREATE TABLE usuarios (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id      uuid NOT NULL REFERENCES negocios(id),
  nombre          text NOT NULL,
  correo          text,
  rol             text NOT NULL CHECK (rol IN ('dueno', 'cajero')),
  clave_hash      text,
  -- La persona en el sistema del integrador (la cajera en su sistema de ventas, por ejemplo).
  externo_id      text,
  activo          boolean NOT NULL DEFAULT true,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  ultimo_ingreso  timestamptz
);
-- Un correo entra a un solo negocio: así entrar no pide elegir local.
CREATE UNIQUE INDEX usuarios_correo ON usuarios (lower(correo)) WHERE correo IS NOT NULL;
CREATE UNIQUE INDEX usuarios_externo ON usuarios (negocio_id, externo_id) WHERE externo_id IS NOT NULL;
CREATE INDEX usuarios_negocio ON usuarios (negocio_id);

-- Enlaces de un solo uso: invitar, recuperar la clave y entrar desde el sistema del integrador.
-- Se guarda solo el hash del token.
CREATE TABLE enlaces_usuario (
  token_hash  text PRIMARY KEY,
  usuario_id  uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  negocio_id  uuid NOT NULL REFERENCES negocios(id),
  tipo        text NOT NULL CHECK (tipo IN ('invitacion', 'recuperar', 'acceso')),
  vence_en    timestamptz NOT NULL,
  usado_en    timestamptz,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX enlaces_usuario_usuario ON enlaces_usuario (usuario_id, tipo);

-- Cada negocio que se inscribió con correo pasa a tener a su dueño con la misma clave.
INSERT INTO usuarios (negocio_id, nombre, correo, rol, clave_hash)
SELECT id, nombre, lower(correo), 'dueno', clave_panel FROM negocios
WHERE correo IS NOT NULL AND integrador_id IS NULL
ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON usuarios, enlaces_usuario TO fidelizacion_negocio;
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE enlaces_usuario ENABLE ROW LEVEL SECURITY;
CREATE POLICY solo_propio ON usuarios TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON enlaces_usuario TO fidelizacion_negocio USING (negocio_id = negocio_activo());
