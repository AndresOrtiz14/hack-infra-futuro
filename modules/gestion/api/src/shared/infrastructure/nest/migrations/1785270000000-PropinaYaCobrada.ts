import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cuánta propina de la mesa YA salió en un documento.
 *
 * Con cuentas separadas la propina se cobra de a partes, y la parte de cada
 * pago se deducía de la base: "lo que corresponde a todo lo cobrado hasta acá,
 * menos lo que correspondía a lo cobrado antes". Eso da exacto mientras la mesa
 * no se mueva, y la mesa se mueve todas las noches: se junta con la de al lado,
 * pide un bajativo después de que uno ya pagó, o el primero deja SU propina al
 * pagar. Cada vez que la base cambiaba, la parte del que ya había pagado se
 * recalculaba sobre otra base y la diferencia se la comía —o se la llevaba— el
 * que pagaba después: la mesa dejaba $1.600 de propina y a la caja entraban
 * $2.200. Es plata del mozo, y el cierre de turno declaraba otra cosa.
 *
 * Con esta columna lo cobrado deja de ser una cuenta y pasa a ser un hecho
 * anotado: lo que falta cobrar de propina es siempre `propina - propina_cobrada`.
 *
 * NOT NULL en 0: las mesas que ya existen arrancan en cero y está bien, porque
 * lo que cobraron antes de esta migración ya está en la caja y en su documento.
 */
export class PropinaYaCobrada1785270000000 implements MigrationInterface {
  name = 'PropinaYaCobrada1785270000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas"
         ADD COLUMN IF NOT EXISTS "propina_cobrada" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas" DROP COLUMN IF EXISTS "propina_cobrada"`,
    );
  }
}
