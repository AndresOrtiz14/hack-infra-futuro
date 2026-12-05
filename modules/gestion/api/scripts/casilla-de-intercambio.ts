/**
 * MIRAR Y PROBAR LA CASILLA DE INTERCAMBIO, SIN LEVANTAR EL SISTEMA.
 *
 * Uso:
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/casilla-de-intercambio.ts ver [carpeta]
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/casilla-de-intercambio.ts probar <correo-destino>
 *
 * `ver` lista los correos sin leer que traen un envío de DTE y, si le das una
 * carpeta, guarda los adjuntos ahí. NO los marca como leídos: mirar no es
 * contestar, y el proceso de verdad los quiere sin leer.
 *
 * `probar` manda un correo de prueba, que es la única forma de saber si el SMTP
 * está bien configurado antes de necesitarlo.
 *
 * Contestar de verdad lo hace el sistema, no esto: `POST /fiscal/procesos/intercambio`.
 * Acá no hay base de datos, así que un documento contestado desde este script
 * no quedaría registrado en ninguna parte.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CasillaImapAdapter } from '../src/modules/core/fiscal/infrastructure/sii/casilla-imap.adapter';

async function main(): Promise<void> {
  const que = process.argv[2];
  const casilla = new CasillaImapAdapter();

  if (que === 'ver') {
    const carpeta = process.argv[3];
    const correos = await casilla.documentosSinLeer();

    console.log(`\n  ${correos.length} correos sin leer con documentos\n`);
    for (const correo of correos) {
      console.log(`  ${correo.fecha.toISOString().slice(0, 16).replace('T', ' ')}  ${correo.remitente}`);
      console.log(`    ${correo.asunto}`);
      for (const adjunto of correo.adjuntos) {
        console.log(`    adjunto: ${adjunto.nombre} (${adjunto.contenido.length} bytes)`);
        if (carpeta) {
          fs.mkdirSync(carpeta, { recursive: true });
          const ruta = path.join(carpeta, `${correo.id}-${adjunto.nombre}`);
          fs.writeFileSync(ruta, adjunto.contenido, 'latin1');
          console.log(`    guardado en ${ruta}`);
        }
      }
    }
    console.log('\n  Quedan sin leer: contestarlos es cosa del sistema.\n');
    return;
  }

  if (que === 'probar') {
    const destino = process.argv[3];
    if (!destino) {
      console.error('Uso: casilla-de-intercambio.ts probar <correo-destino>');
      process.exit(1);
    }
    await casilla.responder({
      para: destino,
      asunto: 'Prueba de la casilla de intercambio de HiGestio',
      cuerpo: 'Si estás leyendo esto, el SMTP de la casilla de intercambio funciona.',
      adjuntos: [],
    });
    console.log(`\n  Mandado a ${destino}.\n`);
    return;
  }

  console.error('Uso: casilla-de-intercambio.ts ver [carpeta] | probar <correo-destino>');
  process.exit(1);
}

void main();
