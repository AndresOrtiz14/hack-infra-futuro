import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL RECLAMO DEL ABONO DE TARJETA TIENE HORA (P5).
 *
 * `tesoreria_abonos_tarjeta` ya reclamaba la clave antes de mover plata: la
 * fila nace 'en-curso' y solo el que gana el único `(tenant_id, clave)` sigue.
 * Lo que faltaba era poder distinguir un reclamo VIVO (el dueño trabajando,
 * segundos) de uno MUERTO (el proceso que se cayó entre la transferencia y el
 * registro del gasto). Sin esa hora, el segundo request del doble clic —el
 * duplicado MÁS común, el que llega 300 ms después con el claim ya
 * commiteado— entraba por la puerta de "retomar lo que quedó a medias" y
 * corría el flujo entero EN PARALELO con el dueño; y si rebotaba, su
 * `liberar()` borraba el reclamo vivo del otro.
 *
 * Con `reclamado_en`, retomar es un UPDATE condicionado a que el reclamo esté
 * vencido, y quien lo gana refresca la hora: el de al lado ve un reclamo vivo
 * y recibe "se está registrando en otra pantalla" en vez de duplicar la
 * comisión.
 *
 * Aditiva: columna nueva con default. Las filas que ya estaban quedan
 * fechadas al momento de la migración — las terminadas ('registrado' /
 * 'revertido') no la miran, y una 'en-curso' vieja se vuelve retomable apenas
 * pasa el umbral.
 */
export class ElReclamoDelAbonoTieneHora1785440000000 implements MigrationInterface {
  name = 'ElReclamoDelAbonoTieneHora1785440000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_abonos_tarjeta"
         ADD COLUMN IF NOT EXISTS "reclamado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_abonos_tarjeta" DROP COLUMN IF EXISTS "reclamado_en"`,
    );
  }
}
