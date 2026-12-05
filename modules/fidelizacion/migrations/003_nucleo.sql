-- Núcleo definido en la planificación: inscribe la cajera, sin RUT, con ID corto.
-- `codigo` pasa a ser el ID que el cliente dicta, y es único dentro de cada negocio.

ALTER TABLE clientes DROP CONSTRAINT clientes_negocio_id_rut_key;
ALTER TABLE clientes DROP CONSTRAINT clientes_codigo_key;
ALTER TABLE clientes DROP COLUMN rut;
ALTER TABLE clientes ALTER COLUMN acepto_datos_en DROP NOT NULL;
ALTER TABLE clientes
  ADD COLUMN acepto_marketing_en timestamptz,
  ADD COLUMN cumple_dia smallint CHECK (cumple_dia BETWEEN 1 AND 31),
  ADD COLUMN cumple_mes smallint CHECK (cumple_mes BETWEEN 1 AND 12);
CREATE UNIQUE INDEX clientes_id_tarjeta ON clientes (negocio_id, codigo);
CREATE UNIQUE INDEX clientes_telefono ON clientes (negocio_id, telefono);

ALTER TABLE programas
  ADD COLUMN sellos_iniciales integer NOT NULL DEFAULT 0 CHECK (sellos_iniciales >= 0),
  ADD COLUMN vigencia_sellos_dias integer NOT NULL DEFAULT 180 CHECK (vigencia_sellos_dias > 0),
  ADD COLUMN vigencia_premio_dias integer NOT NULL DEFAULT 30 CHECK (vigencia_premio_dias > 0);

-- La clave solo se ve en la tarjeta: decir el ID no alcanza para canjear.
ALTER TABLE premios
  ADD COLUMN vence_en timestamptz NOT NULL DEFAULT now() + interval '30 days',
  ADD COLUMN clave text NOT NULL DEFAULT '0000';
ALTER TABLE premios ALTER COLUMN vence_en DROP DEFAULT;
ALTER TABLE premios ALTER COLUMN clave DROP DEFAULT;
ALTER TABLE premios DROP CONSTRAINT premios_estado_check;
ALTER TABLE premios ADD CONSTRAINT premios_estado_check CHECK (estado IN ('disponible','canjeado','revertido','vencido'));

ALTER TABLE movimientos_sellos DROP CONSTRAINT movimientos_sellos_motivo_check;
ALTER TABLE movimientos_sellos ADD CONSTRAINT movimientos_sellos_motivo_check
  CHECK (motivo IN ('compra','premio','anulacion','premio_revertido','inicial','vencimiento'));
CREATE UNIQUE INDEX movimientos_inicial_una_vez ON movimientos_sellos (cliente_id, programa_id) WHERE motivo = 'inicial';
