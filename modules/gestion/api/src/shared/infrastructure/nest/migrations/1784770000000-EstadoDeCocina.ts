import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El estado de cada plato en la cocina.
 *
 * DÓNDE VIVE: en la LÍNEA de la comanda, no en la comanda. Una mesa tiene la
 * entrada servida, el fondo en la plancha y el postre sin pedir, todo al mismo
 * tiempo. Un estado por comanda no podría representar eso, que es justamente lo
 * que la cocina necesita ver.
 *
 * `pedida_en` es la hora en que el plato entró: sin ella la cocina no sabe qué
 * mesa está esperando hace veinte minutos, que es LA pregunta de un servicio
 * lleno. Se guarda y no se calcula porque la línea se reescribe entera cada vez
 * que se toca la comanda.
 *
 * Lo existente arranca en `servida`: son comandas viejas, de antes de que
 * hubiera cocina, y dejarlas en `en_cocina` llenaría la pantalla el primer día
 * con platos que ya se comieron.
 */
export class EstadoDeCocina1784770000000 implements MigrationInterface {
  name = 'EstadoDeCocina1784770000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas"
         ADD COLUMN IF NOT EXISTS "estado" varchar(12) NOT NULL DEFAULT 'servida'`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas"
         ADD COLUMN IF NOT EXISTS "pedida_en" timestamptz NOT NULL DEFAULT now()`,
    );
    // El default de la columna es 'servida' solo para no ensuciar la pantalla
    // con lo viejo; los platos nuevos los inserta el repositorio con su estado
    // real, así que a partir de acá el default no se usa.
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas" ALTER COLUMN "estado" SET DEFAULT 'en_cocina'`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_lineas_estado"
         ON "restaurant_comandas_lineas" ("estado")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_restaurant_lineas_estado"`);
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas" DROP COLUMN IF EXISTS "pedida_en"`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas" DROP COLUMN IF EXISTS "estado"`,
    );
  }
}
