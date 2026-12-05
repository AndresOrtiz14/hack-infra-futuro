/**
 * ¿LA LLAVE MAESTRA TODAVÍA ABRE LOS CERTIFICADOS?
 *
 * Uso:
 *   FISCAL_LLAVE_MAESTRA=<la del gestor> DATABASE_URL=<la base a verificar> npm run verificar-certificados
 *
 * Es el paso 4 del restore de `docs/RESPALDOS.md`, y es el que distingue una
 * prueba de restore de verdad de una de juguete.
 *
 * POR QUÉ HACE FALTA UN PASO APARTE. Los certificados digitales viajan CIFRADOS
 * dentro del respaldo, y la llave que los abre no está en la base: vive en
 * `FISCAL_LLAVE_MAESTRA`, fuera del dump. O sea que un respaldo puede
 * restaurarse entero, sin un solo error, y aun así dejar lo fiscal
 * irrecuperable —porque alguien rotó la llave y no avisó, o porque la que se
 * guardó en el gestor de contraseñas no es la que estaba en uso—. Contar filas
 * no detecta nada de eso: hay que abrir una.
 *
 * NO IMPRIME NADA DE LO QUE DESCIFRA. Se descifra para comprobar que se puede,
 * y se informa el largo en bytes; ni el .pfx ni su contraseña salen por
 * pantalla, que si no el procedimiento de recuperación sería, él mismo, la
 * filtración.
 *
 * Tampoco parsea el certificado: para saber si la llave sigue siendo la pareja
 * correcta alcanza con que el descifrado funcione. Leer el RUT y la vigencia de
 * un .pfx es otra cosa y ya la hace `scripts/leer-certificado.ts`.
 */
import 'reflect-metadata';
import { AppDataSource } from '../src/shared/infrastructure/nest/typeorm-datasource';
import { descifrar, descifrarTexto, llaveMaestra } from '../src/shared/infrastructure/crypto/cofre';
import { LlaveMaestraNoDisponibleException } from '../src/shared/shared.exceptions';

/** Lo que se trae de la tabla. Va por SQL para no depender del módulo fiscal. */
interface FilaCertificado {
  rut_contribuyente: string;
  not_valid_after: Date;
  pfx_cifrado: Buffer;
  password_cifrado: Buffer | null;
}

async function main(): Promise<void> {
  // Se pide la llave de entrada y se deja salir el error del cofre tal cual.
  // `hayLlaveMaestra()` acá mentiría: devuelve false igual si falta que si está
  // mal formada, y son dos problemas distintos. El del cofre distingue "no está"
  // de "mide 24 bytes y necesita 32", que es lo que pasa cuando alguien pega la
  // llave equivocada del gestor de contraseñas — o sea, el caso para el que este
  // script existe.
  try {
    llaveMaestra();
  } catch (error) {
    // Se imprime `detalleTecnico` y no `message`: el mensaje de la excepción está
    // escrito para el comerciante ("lo tenemos que revisar nosotros") y acá el
    // que lee es quien está restaurando, que necesita saber si la variable falta
    // o si mide 24 bytes en vez de 32.
    const detalle =
      error instanceof LlaveMaestraNoDisponibleException
        ? error.detalleTecnico
        : error instanceof Error
          ? error.message
          : String(error);
    console.error(`No se puede usar la llave maestra: ${detalle}`);
    console.error('Esta llave NO viene en el respaldo: sale del gestor de contraseñas.');
    console.error('Ver docs/RESPALDOS.md.');
    process.exit(1);
  }

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Falta DATABASE_URL. Sin ella no se sabe qué base verificar.');
    process.exit(1);
  }

  // Se dice contra qué base corre ANTES de correr, por el mismo motivo que
  // `respaldar.ts`: acá el error caro es verificar la base equivocada y quedarse
  // tranquilo con un respaldo que nunca se probó.
  const destino = new URL(url);
  console.log(`Verificando  ${destino.hostname}:${destino.port || 5432}${destino.pathname}`);
  console.log('');

  await AppDataSource.initialize();
  try {
    const filas: FilaCertificado[] = await AppDataSource.query(
      `SELECT rut_contribuyente, not_valid_after, pfx_cifrado, password_cifrado
         FROM certificados_digitales
        WHERE pfx_cifrado IS NOT NULL
        ORDER BY not_valid_after DESC`,
    );

    if (filas.length === 0) {
      // No es "todo bien": es que no se pudo comprobar nada. Sale distinto de 0
      // para que un restore no quede dado por bueno sin haber abierto ninguno.
      console.error('No hay ningún certificado guardado en esta base.');
      console.error('No se verificó nada: la prueba de restore queda SIN completar.');
      process.exit(2);
    }

    let fallaron = 0;
    for (const fila of filas) {
      const vence = new Date(fila.not_valid_after).toISOString().slice(0, 10);
      try {
        const pfx = descifrar(fila.pfx_cifrado);
        if (pfx.length === 0) {
          throw new Error('el descifrado devolvió vacío');
        }
        // La contraseña se descifra para probar que también abre, pero no se
        // imprime: sin ella el .pfx no sirve, así que es tan secreta como él.
        if (fila.password_cifrado !== null) {
          descifrarTexto(fila.password_cifrado);
        }
        console.log(`  ABRE     ${fila.rut_contribuyente}   vence ${vence}   (${pfx.length} bytes)`);
      } catch (error) {
        fallaron++;
        const motivo = error instanceof Error ? error.message : String(error);
        console.error(`  NO ABRE  ${fila.rut_contribuyente}   vence ${vence}   → ${motivo}`);
      }
    }

    console.log('');
    if (fallaron > 0) {
      console.error(`${fallaron} de ${filas.length} certificado(s) NO se pudieron abrir.`);
      console.error('La llave que estás usando no es la que cifró estos datos.');
      console.error('El respaldo está, pero lo fiscal no se recupera con esta llave.');
      process.exit(1);
    }
    console.log(`Los ${filas.length} certificado(s) abren con esta llave. El respaldo sirve.`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
