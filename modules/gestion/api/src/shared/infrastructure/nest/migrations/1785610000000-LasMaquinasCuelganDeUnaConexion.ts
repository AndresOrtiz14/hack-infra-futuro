import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LAS MÁQUINAS CUELGAN DE UNA CONEXIÓN (M2 del PRD del cobro integrado).
 *
 * Hasta acá cada máquina guardaba su propia credencial: la API key de TUU o el
 * Access Token de Mercado Pago, pegados a mano. Pero la API key de TUU es del
 * COMERCIO (una para todas sus máquinas) y el token de Mercado Pago se consigue
 * con un botón y se renueva cada seis meses: tiene que vivir en un solo lugar.
 *
 * 1. `pagos_conexiones`: la cuenta del negocio en cada proveedor, con la
 *    credencial cifrada con el cofre.
 * 2. `pagos_terminales` gana `conexion_id`, `sucursal_id` (el local) y
 *    `cuenta_id` (la cuenta de caja donde entra lo que cobra).
 * 3. LO QUE YA EXISTÍA NO SE PIERDE: cada terminal vieja recibe su propia
 *    conexión, con los MISMOS bytes cifrados de su `api_key_cifrada` (el texto
 *    de la API key o del token, cifrado igual que antes: no hace falta la llave
 *    para migrar). Queda en la casa matriz de su negocio. Una conexión por
 *    terminal y no por API key, porque en SQL no se puede saber si dos bloques
 *    cifrados son la misma clave; si un negocio tenía dos máquinas con la misma,
 *    verá dos conexiones TUU, que funcionan igual.
 *
 * AGREGAR PRIMERO, BORRAR DESPUÉS: `api_key_cifrada` NO se borra ni se toca. El
 * código viejo la sigue leyendo durante la rotación del despliegue, y las
 * columnas nuevas son nullable por lo mismo. Se borra en un despliegue
 * siguiente.
 */
export class LasMaquinasCuelganDeUnaConexion1785610000000 implements MigrationInterface {
  name = 'LasMaquinasCuelganDeUnaConexion1785610000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "pagos_conexiones" (
         "id" uuid PRIMARY KEY,
         "tenant_id" uuid NOT NULL,
         "proveedor" varchar(20) NOT NULL,
         "estado" varchar(15) NOT NULL,
         "tipo_credencial" varchar(10) NOT NULL,
         "credencial_cifrada" bytea,
         "token_vence_el" timestamptz,
         "cuenta" varchar(150),
         "cuenta_proveedor_id" varchar(64),
         "motivo" varchar(300),
         "creada_el" timestamptz NOT NULL,
         "actualizada_el" timestamptz NOT NULL,
         "desconectada_el" timestamptz,
         "version" integer NOT NULL DEFAULT 0
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_conexiones_tenant" ON "pagos_conexiones" ("tenant_id")`,
    );
    // Los avisos de Mercado Pago llegan sin sesión: se enrutan por la cuenta del vendedor.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_conexiones_cuenta_proveedor"
         ON "pagos_conexiones" ("proveedor", "cuenta_proveedor_id")
         WHERE "cuenta_proveedor_id" IS NOT NULL`,
    );
    // El barrido diario busca las que vencen pronto.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_conexiones_por_vencer"
         ON "pagos_conexiones" ("token_vence_el")
         WHERE "estado" = 'conectada' AND "tipo_credencial" = 'oauth'`,
    );

    await queryRunner.query(
      `ALTER TABLE "pagos_terminales"
         ADD COLUMN IF NOT EXISTS "conexion_id" uuid,
         ADD COLUMN IF NOT EXISTS "sucursal_id" uuid,
         ADD COLUMN IF NOT EXISTS "cuenta_id" uuid`,
    );

    // Una conexión por cada terminal vieja, con un id derivado del de la
    // terminal: así la migración se puede repetir sin duplicar nada.
    await queryRunner.query(
      `INSERT INTO "pagos_conexiones" (
         "id", "tenant_id", "proveedor", "estado", "tipo_credencial", "credencial_cifrada",
         "motivo", "creada_el", "actualizada_el", "version"
       )
       SELECT md5('conexion-de-la-terminal:' || t."id"::text)::uuid,
              t."tenant_id",
              t."proveedor",
              CASE WHEN t."api_key_cifrada" IS NULL AND t."proveedor" <> 'simulado' THEN 'con_error' ELSE 'conectada' END,
              CASE
                WHEN t."api_key_cifrada" IS NULL THEN 'ninguna'
                WHEN t."proveedor" = 'tuu' THEN 'api_key'
                ELSE 'oauth'
              END,
              t."api_key_cifrada",
              CASE
                WHEN t."api_key_cifrada" IS NULL AND t."proveedor" <> 'simulado'
                THEN 'La máquina se había registrado sin la credencial del comercio.'
              END,
              now(), now(), 1
         FROM "pagos_terminales" t
        WHERE t."conexion_id" IS NULL
       ON CONFLICT ("id") DO NOTHING`,
    );
    await queryRunner.query(
      `UPDATE "pagos_terminales"
          SET "conexion_id" = md5('conexion-de-la-terminal:' || "id"::text)::uuid
        WHERE "conexion_id" IS NULL`,
    );
    // Las viejas no tenían local: quedan en la casa matriz de su negocio.
    await queryRunner.query(
      `UPDATE "pagos_terminales" t
          SET "sucursal_id" = s."id"
         FROM "tenancy_sucursales" s
        WHERE t."sucursal_id" IS NULL
          AND s."tenant_id" = t."tenant_id"
          AND s."es_casa_matriz"`,
    );

    // La misma máquina no puede estar prendida dos veces en la misma conexión:
    // dos pantallas conectándola a la vez terminan con una sola.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pagos_terminales_conexion_serial_activa"
         ON "pagos_terminales" ("tenant_id", "conexion_id", "serial")
         WHERE "activa" AND "conexion_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_pagos_terminales_conexion" ON "pagos_terminales" ("tenant_id", "conexion_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las máquinas de TUU creadas después de esta migración no tienen
    // `api_key_cifrada`: se les devuelve la de su conexión, que tiene el mismo
    // formato. Los tokens de Mercado Pago conseguidos con el botón no vuelven:
    // el código viejo no sabe usarlos.
    await queryRunner.query(
      `UPDATE "pagos_terminales" t
          SET "api_key_cifrada" = c."credencial_cifrada"
         FROM "pagos_conexiones" c
        WHERE t."conexion_id" = c."id"
          AND t."api_key_cifrada" IS NULL
          AND c."tipo_credencial" = 'api_key'`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_pagos_terminales_conexion"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_pagos_terminales_conexion_serial_activa"`);
    await queryRunner.query(
      `ALTER TABLE "pagos_terminales"
         DROP COLUMN IF EXISTS "cuenta_id",
         DROP COLUMN IF EXISTS "sucursal_id",
         DROP COLUMN IF EXISTS "conexion_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "pagos_conexiones"`);
  }
}
