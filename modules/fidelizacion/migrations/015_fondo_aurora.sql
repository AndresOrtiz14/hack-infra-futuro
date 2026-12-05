-- La tarjeta aurora (18-11): un fondo más para la tarjeta del cliente. Los colores salen del color del local.
ALTER TABLE negocios DROP CONSTRAINT IF EXISTS negocios_franja_fondo_check;
ALTER TABLE negocios ADD CONSTRAINT negocios_franja_fondo_check CHECK (franja_fondo IN ('brillo','liso','patron','aurora'));
