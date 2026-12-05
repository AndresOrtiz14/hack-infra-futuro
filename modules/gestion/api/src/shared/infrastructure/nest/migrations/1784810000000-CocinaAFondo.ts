import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La cocina a fondo: estaciones y tiempos.
 *
 * **Estación en la CATEGORÍA de la carta, no en el producto.** Un restaurant
 * chico piensa "lo de la barra lo hace la barra": asignar estación a cinco
 * categorías es un minuto; asignarla a cuarenta platos no lo hace nadie. El
 * plato hereda la estación de la parte de la carta donde está.
 *
 * **`preparada_en` en la línea.** Sin la hora en que el plato salió no se puede
 * responder la pregunta que el dueño hace todas las semanas: cuánto tarda mi
 * cocina. También ordena el pase: el plato que lleva más rato listo se enfría
 * primero.
 */
export class CocinaAFondo1784810000000 implements MigrationInterface {
  name = 'CocinaAFondo1784810000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_menu_categorias"
         ADD COLUMN IF NOT EXISTS "estacion" varchar(40)`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas"
         ADD COLUMN IF NOT EXISTS "preparada_en" timestamptz`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas" DROP COLUMN IF EXISTS "preparada_en"`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurant_menu_categorias" DROP COLUMN IF EXISTS "estacion"`,
    );
  }
}
