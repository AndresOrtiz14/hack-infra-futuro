import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FACTURA DE COMPRA ANULADA LIBERA SU NÚMERO.
 *
 * El índice único (negocio, proveedor, número) contaba también las anuladas.
 * El caso de todos los días: se carga la factura 4512 con un precio mal
 * tipeado, se anula para rehacerla, y al cargarla de nuevo con su número real
 * el sistema contestaba "El sistema tuvo un problema". La única salida era
 * inventarle otro número ("4512b"), y ese número inventado es el que terminaba
 * en el libro de compras que se le entrega al contador.
 *
 * Anular es decir "esta carga estaba mal". El papel del proveedor sigue
 * existiendo con su número, así que el índice pasa a vigilar solo las que
 * siguen valiendo (pendientes y pagadas). Lo que protege sigue igual: la misma
 * factura no se puede tener dos veces cargada y vigente, que es lo que duplica
 * la deuda y mete la mercadería dos veces al stock. El libro sigue mostrando
 * la anulada marcada, al lado de la buena.
 *
 * Y EL TIPO DE PAPEL ENTRA AL ÍNDICE. Cada tipo lleva su propia numeración: la
 * boleta 100 y la factura 100 del mismo proveedor son dos papeles distintos, y
 * el índice viejo las hacía chocar (`tipo_documento` llegó con CompraSinFactura
 * y nadie tocó el índice). Esto solo afloja la regla: nada que hoy entre deja
 * de entrar.
 *
 * EL ÍNDICE VIEJO SE BUSCA POR SUS COLUMNAS, NO POR SU NOMBRE. El nombre
 * `UQ_a885...` lo calculó TypeORM, y si en alguna base quedó con otro nombre,
 * borrarlo por nombre con IF EXISTS no haría nada en silencio: el índice viejo
 * seguiría rechazando la recarga y el arreglo parecería aplicado sin estarlo.
 *
 * No toca datos: ninguna fila cambia.
 */
export class LaFacturaAnuladaLiberaSuNumero1785593100000 implements MigrationInterface {
  name = 'LaFacturaAnuladaLiberaSuNumero1785593100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_compras_facturas_folio_vigente"
         ON "compras_facturas" ("tenant_id", "proveedor_id", "tipo_documento", "numero_documento")
         WHERE "estado" <> 'anulada'`,
    );
    await queryRunner.query(
      `DO $$
       DECLARE
         restriccion record;
       BEGIN
         FOR restriccion IN
           SELECT c.conname
             FROM pg_constraint c
            WHERE c.conrelid = 'compras_facturas'::regclass
              AND c.contype = 'u'
              AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
                     FROM unnest(c.conkey) AS k(attnum)
                     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum)
                  = ARRAY['numero_documento', 'proveedor_id', 'tenant_id']
         LOOP
           EXECUTE format('ALTER TABLE "compras_facturas" DROP CONSTRAINT %I', restriccion.conname);
         END LOOP;
       END $$`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Si ya se volvió a cargar alguna factura anulada con su número, reponer el
    // índice viejo falla, y está bien que falle: la otra salida sería
    // inventarle un número a una factura real, que es justo lo que esto evita.
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_compras_facturas_folio_vigente"`);
    await queryRunner.query(
      `ALTER TABLE "compras_facturas"
         ADD CONSTRAINT "UQ_a885dd6a6df960b05c86e92c9f9" UNIQUE ("tenant_id", "proveedor_id", "numero_documento")`,
    );
  }
}
