-- Plataforma: un integrador (un software de ventas) crea negocios por API.
-- Un negocio sin integrador se inscribió solo.

CREATE TABLE integradores (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      text NOT NULL UNIQUE,
  llave_hash  text NOT NULL UNIQUE,
  activo      boolean NOT NULL DEFAULT true,
  creado_en   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE negocios
  ADD COLUMN integrador_id uuid REFERENCES integradores(id),
  ADD COLUMN externo_id    text,
  ADD COLUMN correo        text,
  ADD COLUMN estado        text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo','suspendido'));

CREATE UNIQUE INDEX negocios_externo ON negocios (integrador_id, externo_id) WHERE integrador_id IS NOT NULL;
CREATE UNIQUE INDEX negocios_correo ON negocios (lower(correo)) WHERE integrador_id IS NULL AND correo IS NOT NULL;

ALTER TABLE conexiones ADD COLUMN prefijo text NOT NULL DEFAULT '';
