-- Arreglos de la revisión adversaria del 14-11.

-- El iPhone solo baja la tarjeta si su fecha de cambio avanza: el texto de
-- cercanía y las ubicaciones también deben moverla.
ALTER TABLE clientes ADD COLUMN tarjeta_cambiada_en timestamptz NOT NULL DEFAULT now();
ALTER TABLE negocios ADD COLUMN ubicaciones_cambiadas_en timestamptz NOT NULL DEFAULT now();

-- Si Apple falla y Google no, el reintento no vuelve a mandarle el mensaje a Google.
ALTER TABLE avisos ADD COLUMN canales_ok text[] NOT NULL DEFAULT '{}';
