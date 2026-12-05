-- Vuelve "Solo el logo": el logo ancho usa todo el espacio de arriba, 160 x 50, sin recortarse.
ALTER TABLE negocios DROP CONSTRAINT negocios_tarjeta_cabecera_check;
ALTER TABLE negocios ADD CONSTRAINT negocios_tarjeta_cabecera_check CHECK (tarjeta_cabecera IN ('logo_nombre','logo','nombre'));
