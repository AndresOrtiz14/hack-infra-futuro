/**
 * PEDIRLE FOLIOS AL SII CON NUESTRO PROPIO CÓDIGO.
 *
 * Uso:
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/pedir-folios-propio.ts <tipoDte> <cantidad> [carpeta]
 *
 * Sin `SII_AMBIENTE=1` es CERTIFICACIÓN, donde los folios no valen nada y se
 * pueden pedir de a montones para probar. Con `SII_AMBIENTE=1` son REALES.
 *
 * PEDIR FOLIOS NO SE DESHACE. El SII asigna el rango cuando confirma, y ese
 * rango queda gastado aunque después falle la descarga. Por eso esto muestra lo
 * que va a hacer y pide que lo escribas, igual que `pedir-folios.ts`.
 *
 * La diferencia con ese otro script: aquel le pide los folios a un proveedor que
 * cobra por mes; este le habla al SII directo, con el certificado del
 * contribuyente. El recorrido es el mismo que hace una persona en el sitio.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { credencialesParaFirmar } from '../src/modules/core/fiscal/infrastructure/sii/propio/credenciales-del-certificado';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';
import { solicitarFoliosAlSii, servidorDeFolios } from '../src/modules/core/fiscal/infrastructure/sii/propio/folios-sii';
import { AmbienteSii } from '../src/modules/core/fiscal/domain/value-objects/ambiente-sii.vo';

const NOMBRE_DEL_TIPO: Record<number, string> = {
  33: 'factura electrónica',
  34: 'factura exenta',
  39: 'boleta electrónica',
  41: 'boleta exenta',
  43: 'liquidación factura',
  46: 'factura de compra',
  52: 'guía de despacho',
  56: 'nota de débito',
  61: 'nota de crédito',
};

function preguntar(pregunta: string): Promise<string> {
  const consola = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolver) =>
    consola.question(pregunta, (respuesta) => {
      consola.close();
      resolver(respuesta.trim());
    }),
  );
}

async function main(): Promise<void> {
  const tipoDte = Number(process.argv[2]);
  const cantidad = Number(process.argv[3]);
  const carpeta = process.argv[4] ?? '.';
  if (!tipoDte || !cantidad) {
    console.error('Uso: pedir-folios-propio.ts <tipoDte> <cantidad> [carpeta]');
    process.exit(1);
  }

  const rutEmpresa = process.env.EMISOR_RUT ?? '';
  if (rutEmpresa === '') {
    console.error('Falta EMISOR_RUT: sin eso no se sabe para quién son los folios.');
    process.exit(1);
  }

  const pfx = fs.readFileSync(process.env.PFX_PATH!);
  const password = process.env.CERTIFICADO_PASSWORD!;
  const certificado = leerCertificadoPfx(pfx, password);
  const ambiente = process.env.SII_AMBIENTE === '1' ? AmbienteSii.PRODUCCION : AmbienteSii.CERTIFICACION;
  const esReal = ambiente.esProduccion();

  console.log(`\n  ${esReal ? 'FOLIOS REALES' : 'folios de certificación'}`);
  console.log(`  empresa      ${rutEmpresa}`);
  console.log(`  documento    ${tipoDte} ${NOMBRE_DEL_TIPO[tipoDte] ?? ''}`);
  console.log(`  cantidad     ${cantidad}`);
  console.log(`  firma        ${certificado.rutTitular}, vence ${certificado.validoHasta.toISOString().slice(0, 10)}`);
  console.log(`  servidor     ${servidorDeFolios(ambiente)}\n`);

  if (esReal) {
    // En producción el rango queda asociado al RUT del cliente en el SII y
    // vence a los seis meses. Escribirlo es la forma de no hacerlo sin querer.
    const respuesta = await preguntar('  Son folios de verdad. Escribe SI PEDIR para seguir: ');
    if (respuesta !== 'SI PEDIR') {
      console.log('  No se pidió nada.\n');
      return;
    }
  }

  const folios = await solicitarFoliosAlSii(
    { rutEmpresa, tipoDte, cantidad },
    credencialesParaFirmar(pfx, password),
    ambiente,
  );

  fs.mkdirSync(carpeta, { recursive: true });
  const ruta = path.join(carpeta, `caf-${tipoDte}-${folios.desde}-${folios.hasta}.xml`);
  fs.writeFileSync(ruta, folios.xmlCaf, 'latin1');

  console.log(`  AUTORIZADOS del ${folios.desde} al ${folios.hasta}`);
  console.log(`  ${ruta}\n`);
}

void main();
