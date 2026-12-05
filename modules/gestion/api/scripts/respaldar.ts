/**
 * SACAR UN RESPALDO DE LA BASE.
 *
 * Uso:
 *   npm run respaldar
 *
 * Por qué existe: los datos de este sistema tienen valor legal. Los XML
 * firmados de cada DTE SON el documento tributario, y los CAF son folios que el
 * SII autorizó a un RUT concreto y no se vuelven a pedir iguales. Hasta acá no
 * había nada en el repositorio sobre respaldos: ni script, ni política, ni
 * documento. Se asumía lo que diera Railway por defecto, sin que nadie lo
 * hubiera verificado.
 *
 * Esto NO reemplaza al respaldo automático de la plataforma. Sirve para el
 * respaldo a mano antes de algo riesgoso —una migración grande, una limpieza de
 * datos— y para la prueba de restore trimestral que describe
 * `docs/RESPALDOS.md`.
 *
 * OJO CON LA LLAVE MAESTRA. Este dump trae los certificados digitales y los
 * CAF (los archivos de folios, con su llave privada) CIFRADOS. La llave que los abre (`FISCAL_LLAVE_MAESTRA`) vive en una variable
 * de entorno y NO en la base, así que este archivo por sí solo no alcanza para
 * recuperarlos. Ver `docs/RESPALDOS.md`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const CARPETA = 'respaldos';

function marcaDeTiempo(): string {
  // `2026-08-18T14-30-05`: ordenable alfabéticamente y sin caracteres que
  // molesten en un nombre de archivo.
  return new Date().toISOString().replace(/\..+$/, '').replace(/:/g, '-');
}

function main(): void {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Falta DATABASE_URL. Sin ella no se sabe qué base respaldar.');
    process.exit(1);
  }

  // Se imprime a qué base apunta ANTES de correr: el error caro acá es sacarle
  // el respaldo a la base equivocada y creer que se tiene el de producción.
  const destino = new URL(url);
  console.log(`Respaldando  ${destino.hostname}:${destino.port || 5432}${destino.pathname}`);

  if (!existsSync(CARPETA)) {
    mkdirSync(CARPETA, { recursive: true });
  }
  const archivo = join(CARPETA, `gestio-${marcaDeTiempo()}.dump`);

  // Formato `custom` (-Fc) y no SQL plano: se restaura con `pg_restore`, que
  // permite restaurar tablas sueltas y no obliga a todo o nada.
  const resultado = spawnSync('pg_dump', ['--format=custom', '--no-owner', '--file', archivo, url], {
    stdio: 'inherit',
  });

  if (resultado.error) {
    console.error(
      'No se pudo ejecutar pg_dump. ¿Está instalado y en el PATH? ' +
        'Viene con el cliente de Postgres (postgresql-client).',
    );
    process.exit(1);
  }
  if (resultado.status !== 0) {
    console.error(`pg_dump terminó con código ${resultado.status}. El respaldo NO se generó.`);
    process.exit(resultado.status ?? 1);
  }

  console.log(`Listo        ${archivo}`);
  console.log('');
  console.log('Este archivo NO alcanza para recuperar los certificados digitales ni los CAF:');
  console.log('van cifrados y la llave (FISCAL_LLAVE_MAESTRA) vive aparte, fuera de la base.');
  console.log('El procedimiento completo está en docs/RESPALDOS.md.');
}

main();
