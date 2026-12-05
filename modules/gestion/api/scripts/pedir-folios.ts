/**
 * PEDIRLE FOLIOS AL SII PARA UN NEGOCIO.
 *
 * El backend tiene el endpoint desde hace rato (`POST /fiscal/cafs`), pero la
 * pantalla de folios NO tiene botón para llamarlo: hoy solo deja subir a mano
 * el XML que el comerciante baja del sitio del SII. Fue una decisión, no un
 * olvido. Mientras tanto, esto es lo que usamos nosotros para dejarle los
 * folios cargados a un cliente antes de que empiece a vender.
 *
 * Uso:
 *   GESTIO_API=<servidor> npx ts-node scripts/pedir-folios.ts <subdominio> <usuario> <tipoDte> <cantidad>
 *
 * Ejemplo, contra producción:
 *   GESTIO_API=https://higestio.com/api npx ts-node scripts/pedir-folios.ts donclaudiominimarket bastian 39 5
 *
 * EL SERVIDOR SE DICE SIEMPRE. Antes, sin la variable, el script se iba solo a
 * producción: probarlo "en local" sin acordarse de ponerla era pedirle folios
 * de verdad al SII y mandarle la clave a producción. Ahora sin `GESTIO_API` no
 * hace nada, y antes de pedir la clave muestra a qué servidor le va a hablar.
 *
 * LA CLAVE NO VA EN EL COMANDO, se escribe cuando el script la pide y no se ve
 * al tipearla. Puesta como argumento quedaría en el historial del shell y en
 * cualquier captura de pantalla.
 *
 * PEDIR FOLIOS NO SE DESHACE. Con `SIMPLEAPI_AMBIENTE=1` los folios son reales,
 * quedan asociados al RUT del cliente en el SII y vencen a los 6 meses. Por eso
 * el script muestra el estado antes, pide confirmación escrita y muestra el
 * estado después: para que quede claro qué se pidió y qué se recibió.
 *
 * SI NO ESTÁS SEGURO, PEDÍ POCOS PRIMERO. Un lote chico prueba de una sola vez
 * cuatro cosas que no se pueden probar por separado: que el contribuyente está
 * autorizado por el SII, que el certificado se puede abrir con la llave
 * maestra, que la apikey de SimpleAPI sirve, y que los datos del emisor están
 * completos. Si algo falla, fallan 5 folios y no 2000.
 */
import * as readline from 'node:readline';

/** Lo que el SII llama cada tipo de documento, para que el resumen se lea. */
const NOMBRE_DEL_TIPO: Record<number, string> = {
  33: 'factura electrónica',
  34: 'factura exenta',
  39: 'boleta electrónica',
  41: 'boleta exenta',
  52: 'guía de despacho',
  56: 'nota de débito',
  61: 'nota de crédito',
};

/** A qué servidor se le habla. Sin valor por defecto, a propósito: ver arriba. */
const BASE = (process.env.GESTIO_API ?? '').trim().replace(/\/+$/, '');

function preguntar(pregunta: string, ocultar = false): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const salida = process.stdout as NodeJS.WriteStream & { muted?: boolean };
  const escribir = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput.bind(rl);
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
    if (salida.muted) return;
    escribir(s);
  };
  return new Promise((resolver) => {
    rl.question(pregunta, (respuesta) => {
      salida.muted = false;
      rl.close();
      if (ocultar) process.stdout.write('\n');
      resolver(respuesta);
    });
    salida.muted = ocultar;
  });
}

/** Lee el cuerpo aunque el servidor conteste texto plano en vez de JSON. */
async function cuerpo(res: Response): Promise<unknown> {
  const texto = await res.text();
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

function reventar(paso: string, res: Response, datos: unknown): never {
  console.error(`\nFalló ${paso}: HTTP ${res.status}`);
  console.error(typeof datos === 'string' ? datos : JSON.stringify(datos, null, 2));
  process.exit(1);
}

async function main(): Promise<void> {
  const [subdominio, usuario, tipoTexto, cantidadTexto] = process.argv.slice(2);
  if (!subdominio || !usuario || !tipoTexto || !cantidadTexto) {
    console.error(
      'Uso: GESTIO_API=<servidor> npx ts-node scripts/pedir-folios.ts <subdominio> <usuario> <tipoDte> <cantidad>',
    );
    console.error(
      'Ejemplo: GESTIO_API=https://higestio.com/api npx ts-node scripts/pedir-folios.ts donclaudiominimarket bastian 39 5',
    );
    process.exit(1);
  }
  if (!BASE) {
    console.error('Falta GESTIO_API: el servidor al que se le piden los folios. No hay uno por defecto.');
    console.error('  Producción:    GESTIO_API=https://higestio.com/api');
    console.error('  Esta máquina:  GESTIO_API=http://localhost:3220');
    process.exit(1);
  }

  const tipoDte = Number(tipoTexto);
  const cantidad = Number(cantidadTexto);
  if (!Number.isInteger(tipoDte) || !NOMBRE_DEL_TIPO[tipoDte]) {
    console.error(`Tipo de documento desconocido: ${tipoTexto}. Se aceptan ${Object.keys(NOMBRE_DEL_TIPO).join(', ')}.`);
    process.exit(1);
  }
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    console.error('La cantidad tiene que ser un número entero de 1 para arriba.');
    process.exit(1);
  }

  // 1. Del subdominio al identificador del negocio. El login lo pide así.
  const resNegocio = await fetch(`${BASE}/tenants/por-subdominio/${subdominio}`);
  const negocio = (await cuerpo(resNegocio)) as { id?: string; nombre?: string };
  if (!resNegocio.ok || !negocio.id) reventar('buscar el negocio', resNegocio, negocio);

  console.log(`\nServidor: ${BASE}`);
  console.log(`Negocio:  ${negocio.nombre} (${subdominio})`);
  console.log(`Pedido:   ${cantidad} folios de ${NOMBRE_DEL_TIPO[tipoDte]}`);

  const clave = await preguntar(`\nClave de "${usuario}" (no se ve al escribir): `, true);
  if (!clave) {
    console.error('Sin clave no hay nada que hacer.');
    process.exit(1);
  }

  const comunes = { 'Content-Type': 'application/json', 'X-Tenant': negocio.id };

  const resLogin = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: comunes,
    body: JSON.stringify({ username: usuario, password: clave }),
  });
  const sesion = (await cuerpo(resLogin)) as { accessToken?: string };
  if (!resLogin.ok || !sesion.accessToken) reventar('iniciar sesión', resLogin, sesion);

  const conSesion = { ...comunes, Authorization: `Bearer ${sesion.accessToken}` };

  // 2. Cómo está antes. Sirve para comparar y para no pedir de más sin querer.
  const resAntes = await fetch(`${BASE}/fiscal/folios`, { headers: conSesion });
  const antes = await cuerpo(resAntes);
  if (!resAntes.ok) reventar('consultar los folios', resAntes, antes);

  console.log('\nFolios que tiene hoy:');
  console.log(JSON.stringify(antes, null, 2));

  // 3. El punto sin retorno. En producción esto le pide folios de verdad al SII
  //    a nombre del cliente, y no se devuelven.
  const confirmacion = await preguntar(
    `\nEsto le pide ${cantidad} folios AL SII a nombre de ${negocio.nombre}, por ${BASE}. No se deshace.\nEscribe "si" para seguir: `,
  );
  if (confirmacion.trim().toLowerCase() !== 'si') {
    console.log('Cancelado. No se pidió nada.');
    process.exit(0);
  }

  const resPedido = await fetch(`${BASE}/fiscal/cafs`, {
    method: 'POST',
    headers: conSesion,
    body: JSON.stringify({ tipoDte, cantidad }),
  });
  const pedido = await cuerpo(resPedido);
  if (!resPedido.ok) reventar('pedir los folios', resPedido, pedido);

  console.log(`\nListo. Quedó guardado el CAF ${(pedido as { id?: string }).id}`);

  // 4. Cómo quedó. Es la prueba de que los folios entraron y en qué rango.
  const resDespues = await fetch(`${BASE}/fiscal/folios`, { headers: conSesion });
  console.log('\nFolios que tiene ahora:');
  console.log(JSON.stringify(await cuerpo(resDespues), null, 2));
}

main().catch((error) => {
  console.error('\nNo se pudo:', error instanceof Error ? error.message : error);
  process.exit(1);
});
