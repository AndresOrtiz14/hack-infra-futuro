-- Segundo candado entre negocios: aunque una consulta olvide filtrar, la base
-- solo entrega las filas del negocio activo. El código entra con
-- SET LOCAL ROLE fidelizacion_negocio y app.negocio_id; sin ese dato no ve nada.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'fidelizacion_negocio') THEN
    CREATE ROLE fidelizacion_negocio NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
GRANT fidelizacion_negocio TO CURRENT_USER;

CREATE FUNCTION negocio_activo() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.negocio_id', true), '')::uuid $$;

GRANT USAGE ON SCHEMA public TO fidelizacion_negocio;
GRANT EXECUTE ON FUNCTION negocio_activo() TO fidelizacion_negocio;
GRANT SELECT, UPDATE ON negocios TO fidelizacion_negocio;
GRANT SELECT, INSERT, UPDATE ON conexiones, clientes, programas, compras, premios TO fidelizacion_negocio;
GRANT SELECT, INSERT, UPDATE, DELETE ON compra_items, movimientos_sellos, apple_registros TO fidelizacion_negocio;
-- `integradores` y `migraciones` quedan sin permisos: un negocio no los alcanza.

ALTER TABLE negocios ENABLE ROW LEVEL SECURITY;
ALTER TABLE conexiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE programas ENABLE ROW LEVEL SECURITY;
ALTER TABLE compras ENABLE ROW LEVEL SECURITY;
ALTER TABLE compra_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE premios ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimientos_sellos ENABLE ROW LEVEL SECURITY;
ALTER TABLE apple_registros ENABLE ROW LEVEL SECURITY;

CREATE POLICY solo_propio ON negocios TO fidelizacion_negocio USING (id = negocio_activo());
CREATE POLICY solo_propio ON conexiones TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON clientes TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON programas TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON compras TO fidelizacion_negocio USING (negocio_id = negocio_activo());
CREATE POLICY solo_propio ON compra_items TO fidelizacion_negocio USING (compra_id IN (SELECT id FROM compras));
CREATE POLICY solo_propio ON premios TO fidelizacion_negocio
  USING (cliente_id IN (SELECT id FROM clientes) AND programa_id IN (SELECT id FROM programas));
CREATE POLICY solo_propio ON movimientos_sellos TO fidelizacion_negocio
  USING (cliente_id IN (SELECT id FROM clientes) AND programa_id IN (SELECT id FROM programas));
CREATE POLICY solo_propio ON apple_registros TO fidelizacion_negocio USING (serial IN (SELECT id::text FROM clientes));
