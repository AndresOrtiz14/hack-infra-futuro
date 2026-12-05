/**
 * ¿ESTÁ TODO LISTO PARA EMITIR DE VERDAD?
 *
 * Uso:
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register scripts/verificar-simpleapi.ts
 *
 * Revisa, en orden, las cuatro cosas que hacen falta para que un documento
 * llegue al SII, y para cada una dice si está y qué hacer si no:
 *
 *   1. La cuenta de SimpleAPI (la clave y el ambiente).
 *   2. El certificado digital (el archivo y su contraseña).
 *   3. Los datos del emisor (el RUT de la empresa que factura).
 *   4. Que la clave de SimpleAPI funcione de verdad contra su servidor.
 *
 * Por qué existe: sin esto, la primera vez que se intenta emitir fallan varias
 * a la vez y el error que llega es el de la última, que casi nunca es la que
 * importa. Acá se ven todas juntas y en el orden en que hay que resolverlas.
 *
 * NUNCA imprime la contraseña ni la clave de API: solo dice si están.
 */
import * as fs from 'node:fs';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';

const AMBIENTES: Record<string, string> = {
  '0': 'certificación (las pruebas del SII, no son documentos reales)',
  '1': 'PRODUCCIÓN (documentos reales, con valor tributario)',
};

let faltan = 0;

function bien(titulo: string, detalle = ''): void {
  console.log(`  OK    ${titulo}${detalle ? ` — ${detalle}` : ''}`);
}

function falta(titulo: string, comoSeArregla: string): void {
  faltan++;
  console.log(`  FALTA ${titulo}`);
  console.log(`        ${comoSeArregla}`);
}

function revisarSimpleApi(): void {
  console.log('\n1. Cuenta de SimpleAPI');

  if (process.env.SIMPLEAPI_KEY) {
    bien('SIMPLEAPI_KEY', 'configurada');
  } else {
    falta('SIMPLEAPI_KEY', 'Sácala del panel de SimpleAPI y ponla en el .env.');
  }

  const ambiente = process.env.SIMPLEAPI_AMBIENTE;
  if (ambiente === undefined) {
    falta(
      'SIMPLEAPI_AMBIENTE',
      'Pon 0 para certificación (pruebas) o 1 para producción. Empieza SIEMPRE en 0.',
    );
  } else if (AMBIENTES[ambiente] === undefined) {
    falta('SIMPLEAPI_AMBIENTE', `"${ambiente}" no es un ambiente válido: usa 0 o 1.`);
  } else {
    bien('SIMPLEAPI_AMBIENTE', AMBIENTES[ambiente]);
  }

  if (process.env.FISCAL_MODO === 'simpleapi') {
    bien('FISCAL_MODO', 'simpleapi (se emite de verdad)');
  } else {
    falta(
      'FISCAL_MODO',
      `Está en "${process.env.FISCAL_MODO ?? 'sin definir'}", o sea SIMULADO: nada sale al SII. ` +
        'Ponlo en "simpleapi" cuando quieras emitir de verdad.',
    );
  }
}

function revisarCertificado(): void {
  console.log('\n2. Certificado digital');

  const password = process.env.CERTIFICADO_PASSWORD;
  const base64 = process.env.PFX_BASE64 ?? process.env.CERTIFICADO_PFX_BASE64;
  const ruta = process.env.PFX_PATH ?? process.env.CERTIFICADO_PFX_PATH;

  if (!password) {
    falta('CERTIFICADO_PASSWORD', 'La contraseña del .pfx. Va en el .env, no en el código.');
  }
  if (!base64 && !ruta) {
    falta(
      'El archivo .pfx',
      'Configura PFX_PATH (ruta al archivo) o PFX_BASE64 (el archivo en base64, para Railway).',
    );
    return;
  }
  if (ruta && !fs.existsSync(ruta)) {
    falta('El archivo .pfx', `PFX_PATH apunta a un archivo que no existe: ${ruta}`);
    return;
  }
  if (!password) return;

  // Se abre de verdad: es la única forma de saber que la contraseña es la que
  // corresponde. Fallar acá ahora es mucho mejor que fallar al emitir.
  try {
    const pfx = base64 ? Buffer.from(base64, 'base64') : fs.readFileSync(ruta as string);
    const datos = leerCertificadoPfx(pfx, password);
    const dias = Math.floor((datos.validoHasta.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
    bien('El archivo se abre con esa contraseña');
    bien('Firma', `${datos.nombreTitular ?? datos.rutTitular} (${datos.rutTitular})`);
    if (dias < 0) {
      falta('Vigencia', `VENCIÓ hace ${-dias} días. Con uno vencido el SII rechaza todo.`);
    } else if (dias < 30) {
      falta('Vigencia', `Le quedan ${dias} días. Renuévalo antes de que te deje sin emitir.`);
    } else {
      bien('Vigencia', `${dias} días (hasta ${datos.validoHasta.toLocaleDateString('es-CL')})`);
    }
  } catch (error) {
    falta(
      'El certificado',
      error instanceof Error ? error.message : 'no se pudo leer',
    );
  }
}

function revisarEmisor(): void {
  console.log('\n3. Datos del emisor (quién factura)');
  console.log('        Son los de la EMPRESA, no los de quien firma.');

  // El emisor real vive en la base, por negocio. Estas variables son el
  // respaldo para instalaciones de un solo contribuyente.
  const rut = process.env.EMISOR_RUT;
  if (rut) {
    bien('EMISOR_RUT (respaldo del .env)', rut);
  } else {
    console.log(
      '  AVISO Sin EMISOR_RUT en el .env. No es un problema SI el negocio ya cargó sus datos\n' +
        '        fiscales en Configuración, que es lo normal. Si no los cargó, el sistema usa\n' +
        '        este respaldo y los documentos saldrían con un RUT que no es el suyo.',
    );
  }
}

async function revisarConexion(): Promise<void> {
  console.log('\n4. Conexión con SimpleAPI');

  const apiKey = process.env.SIMPLEAPI_KEY;
  if (!apiKey) {
    console.log('  (se omite: falta SIMPLEAPI_KEY)');
    return;
  }
  const url = process.env.SIMPLEAPI_URL || 'https://api.simpleapi.cl/api/v1';

  try {
    const respuesta = await fetch(`${url}/suscripcion/status`, {
      method: 'GET',
      headers: { Authorization: apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (!respuesta.ok) {
      falta(
        'La clave de SimpleAPI',
        `El servidor respondió ${respuesta.status}. Revisa que la clave sea la del ambiente correcto.`,
      );
      return;
    }
    // LA CUOTA, EN TABLA. Es el dato que decide si hay que comprar plan, y
    // venía como un JSON crudo ilegible. Cada llamada a `dte/generar` cuenta,
    // y esa es UNA POR BOLETA (ver el docstring de `simple-api-dte.adapter.ts`),
    // así que el número de acá es lo que hay que mirar antes de pagar.
    bien('La clave funciona');
    const cuerpo = await respuesta.text();
    try {
      const servicios: Array<{ servicio: string; uso: number; maximo: number }> = JSON.parse(cuerpo);
      console.log('\n        Consumo de tu cuenta este mes:');
      for (const s of servicios) {
        const libre = s.maximo - s.uso;
        console.log(
          `          ${s.servicio.padEnd(30)} ${String(s.uso).padStart(6)} de ${String(s.maximo).padStart(6)}` +
            `   (quedan ${libre})`,
        );
      }
      const dte = servicios.find((s) => s.servicio === 'SimpleAPI');
      if (dte) {
        // Descontando el sobre: 100 boletas por sobre y 3 llamadas por sobre.
        const boletas = Math.floor((dte.maximo - dte.uso) / 1.03);
        console.log(
          `\n        Con lo que queda alcanzan unas ${boletas} boletas más este mes\n` +
            '        (1 llamada por boleta, más 3 por cada sobre de hasta 100).',
        );
      }
    } catch {
      console.log(`        ${cuerpo}`);
    }
  } catch (error) {
    falta(
      'La conexión',
      `No pudimos llegar a ${url}: ${error instanceof Error ? error.message : 'error de red'}`,
    );
  }
}

async function main(): Promise<void> {
  console.log('Revisando si se puede emitir de verdad al SII\n');
  console.log('='.repeat(70));

  revisarSimpleApi();
  revisarCertificado();
  revisarEmisor();
  await revisarConexion();

  console.log('\n' + '='.repeat(70));
  if (faltan === 0) {
    console.log('\nTodo listo por este lado.');
    console.log('Lo que falta es del SII y no se puede revisar desde acá: que la empresa esté');
    console.log('autorizada como emisor electrónico y que tenga folios (CAF) vigentes.');
    console.log('Los folios se cargan en Configuración, o se piden con POST /fiscal/cafs.\n');
  } else {
    console.log(`\nFaltan ${faltan} cosas. Resuélvelas de arriba hacia abajo: la de más arriba`);
    console.log('suele ser la causa de las de abajo.\n');
    process.exit(1);
  }
}

void main();
