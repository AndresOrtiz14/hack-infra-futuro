-- La tarjeta aurora pasa a ser la tarjeta de todos (18-11): horizontal, con la forma de la wallet, y la aurora
-- sale del color del local. El local elige qué tan rápido se mueve en la web y si lleva el brillo que la cruza.
ALTER TABLE negocios ADD COLUMN IF NOT EXISTS tarjeta_movimiento text NOT NULL DEFAULT 'suave';
ALTER TABLE negocios DROP CONSTRAINT IF EXISTS negocios_tarjeta_movimiento_check;
ALTER TABLE negocios ADD CONSTRAINT negocios_tarjeta_movimiento_check CHECK (tarjeta_movimiento IN ('quieta','suave','viva'));
ALTER TABLE negocios ADD COLUMN IF NOT EXISTS tarjeta_brillo boolean NOT NULL DEFAULT true;
ALTER TABLE negocios ALTER COLUMN franja_fondo SET DEFAULT 'aurora';
UPDATE negocios SET franja_fondo = 'aurora' WHERE franja_fondo IS DISTINCT FROM 'aurora';
