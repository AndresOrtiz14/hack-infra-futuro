-- Cada local hace suya la tarjeta: nombre, ícono y estilo de los sellos, fondo de la franja,
-- código y sus datos en el reverso. El color ya vivía en negocios.color.
ALTER TABLE negocios
  ADD COLUMN tarjeta_nombre text CHECK (char_length(tarjeta_nombre) BETWEEN 1 AND 24),
  ADD COLUMN sello_icono text NOT NULL DEFAULT 'estrella'
    CHECK (sello_icono IN ('taza','pan','pizza','helado','hamburguesa','estrella','corazon','hoja')),
  ADD COLUMN sello_estilo text NOT NULL DEFAULT 'circulos' CHECK (sello_estilo IN ('circulos','timbres','barra')),
  ADD COLUMN franja_fondo text NOT NULL DEFAULT 'brillo' CHECK (franja_fondo IN ('brillo','liso','patron')),
  ADD COLUMN codigo_tipo text NOT NULL DEFAULT 'barras' CHECK (codigo_tipo IN ('barras','qr','ninguno')),
  ADD COLUMN datos_local text CHECK (char_length(datos_local) <= 150),
  -- Al cambiar el diseño hay que repartirlo a todas las tarjetas guardadas; el latido lo hace.
  ADD COLUMN tarjeta_disenada_en timestamptz,
  ADD COLUMN tarjeta_repartida_en timestamptz;

-- El logo va aparte para no cargar la imagen cada vez que se lee el negocio.
CREATE TABLE logos_negocio (
  negocio_id  uuid PRIMARY KEY REFERENCES negocios(id) ON DELETE CASCADE,
  imagen      bytea NOT NULL CHECK (octet_length(imagen) <= 1048576),
  tipo        text NOT NULL CHECK (tipo IN ('image/png','image/jpeg')),
  cambiado_en timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON logos_negocio TO fidelizacion_negocio;
ALTER TABLE logos_negocio ENABLE ROW LEVEL SECURITY;
CREATE POLICY solo_propio ON logos_negocio TO fidelizacion_negocio USING (negocio_id = negocio_activo());
