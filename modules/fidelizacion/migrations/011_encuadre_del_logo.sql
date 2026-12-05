-- El logo va en un cuadrado fijo y el local lo encuadra: cuánto se acerca y qué punto queda al centro.
-- zoom null es "el logo entero a la vista", lo que se usa apenas se sube.
ALTER TABLE negocios
  ADD COLUMN logo_zoom real CHECK (logo_zoom BETWEEN 0.05 AND 4),
  ADD COLUMN logo_x real NOT NULL DEFAULT 0.5 CHECK (logo_x BETWEEN 0 AND 1),
  ADD COLUMN logo_y real NOT NULL DEFAULT 0.5 CHECK (logo_y BETWEEN 0 AND 1),
  ADD COLUMN logo_relleno text NOT NULL DEFAULT 'blanco' CHECK (logo_relleno IN ('blanco','tarjeta')),
  DROP COLUMN logo_fondo;
-- "Solo el logo" ya no existe: el logo siempre va en su cuadrado, con el nombre al lado.
UPDATE negocios SET tarjeta_cabecera = 'logo_nombre' WHERE tarjeta_cabecera = 'logo';
ALTER TABLE negocios DROP CONSTRAINT negocios_tarjeta_cabecera_check;
ALTER TABLE negocios ADD CONSTRAINT negocios_tarjeta_cabecera_check CHECK (tarjeta_cabecera IN ('nombre','logo_nombre'));
