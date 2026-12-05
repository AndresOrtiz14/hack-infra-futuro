/**
 * QUÉ DICE MI CERTIFICADO DIGITAL.
 *
 * Uso:
 *   npx ts-node -r tsconfig-paths/register scripts/leer-certificado.ts <ruta-al-.pfx>
 *
 * Pide la contraseña por teclado, SIN mostrarla y sin que quede en el historial
 * del terminal (por eso no se pasa como argumento). Abre el archivo en memoria,
 * imprime sus datos públicos y no guarda nada: ni el archivo, ni la contraseña,
 * ni la llave privada.
 *
 * Para qué sirve: es la misma lectura que hace el sistema cuando el comerciante
 * sube su certificado en la puesta en marcha. Corriéndolo a mano se comprueba,
 * contra un certificado de verdad, que leemos bien el RUT, la serie y la
 * vigencia — los tres datos que antes había que copiar a mano.
 */
import * as fs from 'node:fs';
import * as readline from 'node:readline';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';

/** Pregunta la contraseña con el eco apagado: no se ve al escribirla. */
function pedirClave(pregunta: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    const salida = process.stdout as NodeJS.WriteStream & { muted?: boolean };
    const escribirOriginal = salida.write.bind(salida);
    salida.write = ((texto: string, ...resto: unknown[]) =>
      salida.muted === true ? true : escribirOriginal(texto, ...(resto as []))) as typeof salida.write;

    rl.question(pregunta, (respuesta) => {
      salida.write = escribirOriginal;
      escribirOriginal('\n');
      rl.close();
      resolve(respuesta);
    });
    salida.muted = true;
  });
}

async function main(): Promise<void> {
  const ruta = process.argv[2];
  if (!ruta) {
    console.error('Falta la ruta al archivo .pfx.');
    console.error('Uso: npx ts-node -r tsconfig-paths/register scripts/leer-certificado.ts <ruta-al-.pfx>');
    process.exit(1);
  }
  if (!fs.existsSync(ruta)) {
    console.error(`No existe el archivo: ${ruta}`);
    process.exit(1);
  }

  const password = await pedirClave('Contraseña del certificado (no se muestra): ');

  try {
    const datos = leerCertificadoPfx(fs.readFileSync(ruta), password);
    const dias = Math.floor((datos.validoHasta.getTime() - Date.now()) / (24 * 60 * 60 * 1000));

    console.log('');
    console.log('Esto es lo que el sistema lee de tu certificado:');
    console.log('');
    console.log(`  RUT del titular      ${datos.rutTitular}`);
    console.log(`  Nombre               ${datos.nombreTitular ?? '(no lo trae)'}`);
    console.log(`  Número de serie      ${datos.serie}`);
    console.log(`  Vigente desde        ${datos.validoDesde.toLocaleDateString('es-CL')}`);
    console.log(`  Vigente hasta        ${datos.validoHasta.toLocaleDateString('es-CL')}`);
    console.log(`  Le quedan            ${dias} días`);
    console.log(`  Emitido por          ${datos.autoridad ?? '(no lo trae)'}`);
    console.log('');
    console.log('Nada de esto quedó guardado.');
  } catch (error) {
    console.error('');
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

void main();
