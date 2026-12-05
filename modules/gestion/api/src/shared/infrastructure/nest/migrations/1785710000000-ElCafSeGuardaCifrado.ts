import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  abrirTextoGuardado,
  cifrarComoTexto,
  hayLlaveMaestra,
  LLAVE_MAESTRA_ENV,
  PREFIJO_TEXTO_CIFRADO,
} from '../../crypto/cofre';

/**
 * EL CAF SE GUARDA CIFRADO.
 *
 * `cafs.archivo_xml` guardaba el archivo del SII en claro, y adentro va la llave
 * privada (`RSASK`) con que se timbran los folios de ese rango. El certificado
 * del negocio ya vivía cifrado en la bóveda; esta columna no. Un respaldo de la
 * base filtrado alcanzaba para timbrar documentos a nombre del negocio.
 *
 * Desde esta versión el mapper escribe siempre cifrado (`cofre:v1:` + base64,
 * con la misma llave maestra que el certificado) y lee las dos formas. Esta
 * migración convierte las filas que ya existían, para que después del
 * despliegue no quede ningún CAF en claro.
 *
 * POR QUÉ UNA MIGRACIÓN Y NO UNA RUTINA AL ARRANCAR:
 *
 * - Corre UNA vez, en una transacción, antes de que la versión nueva atienda
 *   (`preDeployCommand` en `railway.json`). Si algo falla, no queda nada a medio
 *   convertir y Railway no despliega.
 * - Tiene vuelta atrás (`down`) que deja todo en claro de nuevo, para poder
 *   volver al código anterior si hiciera falta.
 * - Una rutina al arrancar correría en cada reinicio y en cada réplica, y habría
 *   que cuidarla de las carreras entre ellas. Esto no.
 *
 * La llave sale del entorno del servicio, que en Railway es el mismo del
 * `preDeployCommand`. Donde no hay llave (el CI de migraciones, una base local
 * sin configurar) no hace nada: el código nuevo lee las filas en claro igual, y
 * las cifra la primera vez que asigna un folio de ese CAF (cada asignación
 * reescribe la fila entera).
 *
 * MIENTRAS DURA EL DESPLIEGUE la versión anterior sigue atendiendo y no sabe
 * leer un CAF cifrado. No pasa nada grave: el CAF solo se lee entero para
 * firmar el documento, y eso lo hace el cron de los sobres, que deja el
 * documento para la corrida siguiente si falla. Asignar el folio no lo
 * necesita (la versión anterior lee la fila y la escribe tal cual vino).
 *
 * El texto en claro nunca se pasa como parámetro de una consulta al subir: la
 * CLI de TypeORM escribe cada consulta en el log del despliegue.
 */
export class ElCafSeGuardaCifrado1785710000000 implements MigrationInterface {
  name = 'ElCafSeGuardaCifrado1785710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const enClaro = (await queryRunner.query(
      `SELECT "id", "archivo_xml" FROM "cafs" WHERE "archivo_xml" NOT LIKE $1`,
      [`${PREFIJO_TEXTO_CIFRADO}%`],
    )) as Array<{ id: string; archivo_xml: string }>;
    if (enClaro.length === 0) {
      return;
    }
    if (!hayLlaveMaestra()) {
      console.warn(
        `ElCafSeGuardaCifrado: ${enClaro.length} CAF siguen en claro porque falta ${LLAVE_MAESTRA_ENV}. ` +
          'El sistema los lee igual y los cifra al asignar el próximo folio.',
      );
      return;
    }

    for (const fila of enClaro) {
      const cifrado = cifrarComoTexto(fila.archivo_xml);
      // Antes de escribir, comprobar que se puede leer de vuelta. Un CAF que no
      // se abre es un negocio que no puede emitir.
      if (abrirTextoGuardado(cifrado) !== fila.archivo_xml) {
        throw new Error(`ElCafSeGuardaCifrado: el CAF ${fila.id} no se pudo leer de vuelta después de cifrarlo.`);
      }
      // La condición repite la del SELECT: si en el medio la fila ya quedó
      // cifrada (la escribió el código nuevo), no se toca.
      await queryRunner.query(
        `UPDATE "cafs" SET "archivo_xml" = $1 WHERE "id" = $2 AND "archivo_xml" NOT LIKE $3`,
        [cifrado, fila.id, `${PREFIJO_TEXTO_CIFRADO}%`],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const cifrados = (await queryRunner.query(
      `SELECT "id", "archivo_xml" FROM "cafs" WHERE "archivo_xml" LIKE $1`,
      [`${PREFIJO_TEXTO_CIFRADO}%`],
    )) as Array<{ id: string; archivo_xml: string }>;
    if (cifrados.length === 0) {
      return;
    }
    // Sin la llave NO se baja: el código anterior no sabe leer un CAF cifrado,
    // y volver a él con estas filas dejaría al negocio sin poder firmar.
    if (!hayLlaveMaestra()) {
      throw new Error(
        `ElCafSeGuardaCifrado: hay ${cifrados.length} CAF cifrados y falta ${LLAVE_MAESTRA_ENV} para devolverlos a texto. ` +
          'Sin eso el código anterior no los puede leer.',
      );
    }
    for (const fila of cifrados) {
      try {
        await queryRunner.query(`UPDATE "cafs" SET "archivo_xml" = $1 WHERE "id" = $2`, [
          abrirTextoGuardado(fila.archivo_xml),
          fila.id,
        ]);
      } catch {
        // El error de la consulta trae sus parámetros, y uno de ellos es el CAF
        // en claro: no sale al log del despliegue.
        throw new Error(`ElCafSeGuardaCifrado: no se pudo devolver a texto el CAF ${fila.id}.`);
      }
    }
  }
}
