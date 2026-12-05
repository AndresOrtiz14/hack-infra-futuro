/**
 * UNA BOLETA DE VERDAD, POR EL CAMINO DEL PRODUCTO.
 *
 * Uso:
 *   PFX_PATH=... CERTIFICADO_PASSWORD=... \
 *   npx ts-node -r tsconfig-paths/register scripts/emitir-de-verdad.ts <CAF.xml>
 *
 * SIEMPRE contra CERTIFICACIÓN. Necesita un Postgres local (`docker compose up
 * -d postgres`) y se hace su propia base: no toca ninguna otra.
 *
 * QUÉ PRUEBA ESTO QUE NO PROBÓ EL SET.
 *
 * `set-de-pruebas-boleta.ts` arma el XML, lo timbra, lo firma y lo manda, todo
 * desde el script, con el certificado leído de un archivo y el CAF de otro. Es
 * el camino de las PIEZAS.
 *
 * Acá el certificado se sube por la API y queda cifrado en la bóveda del
 * negocio; el CAF se carga por la API y sus folios salen del repositorio; la
 * boleta nace de una VENTA y la arma el caso de uso, no el script. O sea es el
 * camino del PRODUCTO, que es donde viven los errores que un script no puede
 * tener: el certificado que se guarda bien y se lee mal, el folio que se
 * reserva dos veces, el documento que queda emitido en la base y nunca se
 * manda.
 *
 * Se corre con la aplicación real (mismo `AppModule` que `src/main.ts`) y por
 * sus rutas HTTP reales, con el arnés de los tests de recorrido.
 */
import * as fs from 'node:fs';
import { randomBytes } from 'node:crypto';

// EL ENTORNO VA ANTES QUE CUALQUIER IMPORT DE LA APP. El módulo fiscal lee
// `FISCAL_MODO` al construirse, así que fijarlo después no sirve de nada: la
// app ya quedó armada con el adapter simulado. Por eso los imports de abajo
// son dinámicos.
process.env.NODE_ENV = 'test';
process.env.FISCAL_MODO = 'propio';
// Cualquier cosa distinta de '1' es certificación. Explícito igual, porque
// equivocarse acá es emitir de verdad.
process.env.SII_AMBIENTE = '0';
process.env.DATABASE_URL_TEST =
  process.env.DATABASE_URL_TEST ?? 'postgres://gestio:gestio_dev@localhost:5433/gestio_test_emision_propia';
// Una llave nueva por corrida: la bóveda de esta base es descartable y así no
// hay ninguna llave de verdad escrita en un script.
process.env.FISCAL_LLAVE_MAESTRA = randomBytes(32).toString('base64');
// DOS TIEMPOS DE PRODUCCIÓN, ACORTADOS A CERO PARA PODER MIRARLOS DE UNA.
// Una boleta timbrada NO se manda al toque: se acumula hasta 30 minutos, o
// hasta llenar el sobre. Y el veredicto no se consulta hasta 10 minutos
// después de mandarlo. Las dos cosas son correctas en el mostrador y hacen
// imposible ver el ciclo entero de corrido.
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';

const EMISOR = {
  rut: '78467868-7',
  razonSocial: 'GESTIO SPA',
  giro: 'ACTIVIDADES DE CONSULTORIA DE INFORMATICA Y DE GESTION DE INSTALACIONES',
  actividadEconomica: [620200, 620900],
  direccionOrigen: 'PELANTARO 1042',
  comunaOrigen: 'TOME',
  // En certificación no hay resolución: número 0 y la fecha en que la empresa
  // entró al ambiente de pruebas.
  fechaResolucion: '2026-09-09',
  numeroResolucion: 0,
};

function paso(titulo: string): void {
  console.log(`\n── ${titulo}`);
}

function bien(detalle: string): void {
  console.log(`   OK    ${detalle}`);
}

function mal(detalle: string): never {
  console.log(`   FALLA ${detalle}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const rutaCaf = process.argv[2];
  if (!rutaCaf) mal('Falta la ruta al CAF: emitir-de-verdad.ts <CAF.xml>');
  if (!process.env.PFX_PATH || !process.env.CERTIFICADO_PASSWORD) {
    mal('Faltan PFX_PATH y CERTIFICADO_PASSWORD');
  }

  const cafXml = fs.readFileSync(rutaCaf, 'latin1');
  const rango = cafXml.match(/<D>(\d+)<\/D>\s*<H>(\d+)<\/H>/);
  const pfxBase64 = fs.readFileSync(process.env.PFX_PATH).toString('base64');

  console.log('\nUNA BOLETA POR EL CAMINO DEL PRODUCTO — ambiente de CERTIFICACIÓN');
  console.log(`\n   Emisor  ${EMISOR.rut}  ${EMISOR.razonSocial}`);
  console.log(`   CAF     folios ${rango?.[1]} al ${rango?.[2]}`);

  // `require` y no `import`: los dos difieren la carga, que es lo que hace
  // falta, pero el dinámico de ESM no lo resuelve ts-node en un proyecto
  // CommonJS. El tipo se conserva con el cast.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { crearAppDePruebas, cerrarApp, sembrarConfiguracionDePruebas } =
    require('../test/utils/app-de-pruebas') as typeof import('../test/utils/app-de-pruebas');
  const { DataSource } = require('typeorm') as typeof import('typeorm');

  // EL ARNÉS DE PRUEBAS PISA EL MODO. `test/utils/variables-de-entorno` fuerza
  // `FISCAL_MODO=simulado` al cargarse, y con razón: ninguna suite tiene que
  // poder hablarle al SII por accidente. Acá queremos exactamente lo contrario,
  // así que se vuelve a poner DESPUÉS de ese require y ANTES de compilar el
  // AppModule, que es cuando el módulo fiscal elige su adapter.
  //
  // Se comprueba al final mirando el número de seguimiento: uno que empieza con
  // `SIM-` lo inventó el simulador y no habló con nadie.
  process.env.FISCAL_MODO = 'propio';

  paso('Levantando la aplicación contra la base local');
  const { app, http } = await crearAppDePruebas();
  bien('la app arrancó en modo propio');

  try {
    // SIN ESTO EL NEGOCIO NO EMITE. La emisión es por negocio, no de toda la
    // instalación: un tenant sin `emiteConSii` registra la venta y no genera
    // ningún documento. Un negocio de verdad lo tiene desde el alta.
    await sembrarConfiguracionDePruebas(app.get(DataSource));

    paso('1. Los datos fiscales del negocio');
    const emisor = await http.put('/emisor').send(EMISOR);
    if (emisor.status !== 200) mal(`PUT /emisor devolvió ${emisor.status}: ${JSON.stringify(emisor.body)}`);
    bien(`${EMISOR.razonSocial}, resolución ${EMISOR.numeroResolucion} del ${EMISOR.fechaResolucion}`);

    paso('2. El certificado, subido como lo haría un cliente');
    const cert = await http
      .post('/fiscal/certificados/leer')
      .send({ pfxBase64, password: process.env.CERTIFICADO_PASSWORD });
    if (cert.status !== 201) mal(`El certificado no entró (${cert.status}): ${JSON.stringify(cert.body)}`);
    bien(`queda en la bóveda cifrada: firma ${cert.body.rutTitular ?? '?'}`);

    paso('3. Los folios, cargados desde el archivo del SII');
    const caf = await http.post('/fiscal/cafs/cargar').send({ xml: cafXml, tipoDte: 39 });
    if (caf.status !== 201) mal(`El CAF no entró (${caf.status}): ${JSON.stringify(caf.body)}`);
    const folios = await http.get('/fiscal/folios');
    bien(`disponibles: ${JSON.stringify(folios.body)}`);

    paso('4. Una venta, como en el mostrador');
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    if (cliente.status !== 201) mal(`No se pudo crear el cliente: ${JSON.stringify(cliente.body)}`);

    const venta = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: cliente.body.id,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
    });
    if (venta.status !== 201) mal(`No se pudo abrir la venta: ${JSON.stringify(venta.body)}`);
    const ventaId = venta.body.id;

    const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Cambio de aceite', cantidad: 1, precioUnitario: 16723, tasaIva: '19' },
    });
    if (linea.status !== 201) mal(`No se pudo agregar la línea: ${JSON.stringify(linea.body)}`);
    bien(`venta ${ventaId} con una línea`);

    paso('5. Emitir: acá se timbra y se firma');
    const emitida = await http.post(`/ventas/${ventaId}/emitir`);
    if (emitida.status !== 201) mal(`La emisión falló (${emitida.status}): ${JSON.stringify(emitida.body)}`);

    // EL DTE NO NACE EN LA MISMA LLAMADA. Emitir publica `comprobante.emitido`
    // y el documento lo arma un manejador que lee el buzón de eventos. En
    // producción eso lo despacha un cron; acá se le da el empujón a mano,
    // porque el arnés no corre crons.
    const { ProcesarOutboxPendienteUseCase } = require('../src/shared/infrastructure/outbox/procesar-outbox-pendiente.use-case') as typeof import('../src/shared/infrastructure/outbox/procesar-outbox-pendiente.use-case');
    const corrida = await app.get(ProcesarOutboxPendienteUseCase).execute(50);
    console.log(`   buzón de eventos: ${JSON.stringify(corrida)}`);

    const dte = await http.get(`/dte/por-origen/${ventaId}`);
    if (dte.status !== 200) mal(`La venta no generó DTE: ${JSON.stringify(dte.body)}`);
    bien(`DTE tipo ${dte.body.tipoDte}, folio ${dte.body.folio}, estado ${dte.body.estado}`);

    paso('6. Mandar el sobre al SII');
    const enviados = await http.post('/fiscal/procesos/enviar-sobres');
    if (enviados.status !== 201) mal(`El envío falló (${enviados.status}): ${JSON.stringify(enviados.body)}`);
    console.log(`   ${JSON.stringify(enviados.body)}`);
    if (enviados.body.fallidos > 0) mal('el SII no recibió el sobre; mira el detalle de arriba');
    bien('el SII lo recibió');

    paso('7. Preguntarle al SII cómo le fue');
    const veredictos = await http.post('/fiscal/procesos/consultar-veredictos');
    console.log(`   ${JSON.stringify(veredictos.body)}`);

    const final = await http.get(`/dte/por-origen/${ventaId}`);
    console.log(`\n   Estado final del DTE: ${final.body.estado}, seguimiento ${final.body.trackId ?? '-'}`);

    paso('8. Lo que ve el comprador');
    const publica = await http.get(`/publico/boletas/${final.body.dteId}`);
    if (publica.status !== 200) {
      mal(`La consulta pública no encuentra la boleta (${publica.status})`);
    }
    bien(`/boleta/${final.body.dteId} → ${publica.body.tipoDocumento} folio ${publica.body.folio}`);

    if (String(final.body.trackId ?? '').startsWith('SIM-')) {
      mal('el seguimiento lo inventó el SIMULADOR: no se habló con el SII');
    }
    console.log('\nEL PRODUCTO EMITE. La boleta salió de una venta y el SII la recibió.\n');
  } finally {
    await cerrarApp(app);
  }
}

void main();
