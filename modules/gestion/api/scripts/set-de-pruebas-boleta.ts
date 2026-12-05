/**
 * EL SET DE PRUEBAS DE BOLETA, EMITIDO DE VERDAD.
 *
 * Uso:
 *   # arma las 5 boletas y las deja en disco, sin mandar nada
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/set-de-pruebas-boleta.ts <ruta-al-CAF.xml> <carpeta-de-salida>
 *
 *   # lo mismo, pero además manda el sobre al ambiente de certificación
 *   ... scripts/set-de-pruebas-boleta.ts <CAF> <carpeta> --enviar
 *
 * SIEMPRE contra CERTIFICACIÓN. Este script no sabe emitir en producción y así
 * tiene que quedarse.
 *
 * LOS CASOS SON LOS DEL ARCHIVO DEL SII, no un invento. Salieron de
 * `Set Prueba BE.txt`, que el SII entrega al pedir el set, y traen tres cosas
 * que no se adivinan:
 *
 *  1. **Los precios vienen CON IVA.** La columna se llama "Precio Unitario con
 *     IVA". El neto y el IVA se calculan hacia atrás desde el bruto, no al
 *     revés, y por eso `neto = redondeo(bruto / 1,19)` y `iva = bruto - neto`:
 *     así la suma cierra exacta contra el total y el SII no reclama por un peso.
 *  2. **Hay que referenciar el caso adentro del XML.** El set lo pide explícito.
 *     Va como `TpoDocRef=SET` y `RazonRef=CASO-N`.
 *  3. **Los textos van tal cual**, con la falta de ortografía incluida
 *     ("Sandwic", sin hache). El set dice "los caracteres deben estar
 *     informados tal cual se encuentran en el Set", y también avisa que le sacó
 *     las tildes. Entre las dos, se copia literal.
 *
 * MANDAR EL SOBRE NO ES PEDIR LA REVISIÓN. Se puede mandar las veces que haga
 * falta hasta que salga limpio; lo que se gasta una sola vez es el `?SET=2`,
 * que se hace a mano en el sitio del SII informando el número de seguimiento.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';
import { credencialesParaFirmar } from '../src/modules/core/fiscal/infrastructure/sii/propio/credenciales-del-certificado';
import { construirDocumentoFirmado } from '../src/modules/core/fiscal/infrastructure/sii/propio/documento-firmado';
import {
  construirSetDte,
  envolverSetDte,
  ESPACIOS_DE_NOMBRES_DEL_SOBRE,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/sobre-xml.builder';
import { firmarElementoEnvuelto } from '../src/modules/core/fiscal/infrastructure/sii/propio/xmldsig.firmador';
import { obtenerToken, servidorDelSii } from '../src/modules/core/fiscal/infrastructure/sii/propio/autenticacion-sii';
import {
  obtenerTokenDeFactura,
  servidorDeFactura,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/autenticacion-factura-sii';
import { subirArchivoAlSii } from '../src/modules/core/fiscal/infrastructure/sii/propio/upload-factura-sii';
import {
  construirDocumentoConsumoFolios,
  envolverConsumoFolios,
  identificadorDelConsumo,
  resumirFolios,
  ESPACIOS_DE_NOMBRES_DEL_CONSUMO,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/rcof-xml.builder';
import {
  consultarEnvioDeBoletas,
  enviarSobreDeBoletas,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/envio-boleta-sii';
import { TipoDte } from '../src/modules/core/fiscal/domain/value-objects/tipo-dte.vo';
import { AmbienteSii } from '../src/modules/core/fiscal/domain/value-objects/ambiente-sii.vo';
import { validarContraElEsquema } from './validar-xml-del-sii';
import {
  CASOS,
  datosDelCaso,
  sinDeclaracion,
  totalesDelCaso,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/casos-del-set-de-boleta';

// ---------------------------------------------------------------------------
// LOS DATOS DE LA EMPRESA
//
// El set avisa: "Para consultar los datos del contribuyente, como el giro,
// razon social, direcciones y sucursales... debe ingresar en la opcion Mi SII".
// O sea que esto NO se inventa: se copia de ahí. Y "se les recomienda no
// utilizar abreviaciones en los giros".
// ---------------------------------------------------------------------------
const EMISOR = {
  rut: process.env.EMISOR_RUT ?? '78467868-7',
  razonSocial: process.env.EMISOR_RAZON_SOCIAL ?? 'GESTIO SPA',
  // OJO CON EL LARGO: el esquema del SII corta en 80 y el nombre oficial del
  // 620200 tiene 84. Cortarlo a la mitad de una palabra queda mal en un
  // documento que revisa una persona, así que se saca la última palabra entera.
  giro:
    process.env.EMISOR_GIRO ??
    'ACTIVIDADES DE CONSULTORIA DE INFORMATICA Y DE GESTION DE INSTALACIONES',
  actividadEconomica: (process.env.EMISOR_ACTECO ?? '620200,620900').split(',').map(Number),
  direccionOrigen: process.env.EMISOR_DIRECCION ?? 'PELANTARO 1042',
  comunaOrigen: process.env.EMISOR_COMUNA ?? 'TOME',
  codigoSucursalSii: null,
  // En certificación no hay resolución: va número 0 y la fecha en que la
  // empresa entró al ambiente de pruebas.
  fechaResolucion: process.env.EMISOR_FECHA_RESOLUCION ?? '2026-09-09',
  numeroResolucion: Number(process.env.EMISOR_NUMERO_RESOLUCION ?? '0'),
};

// Los cinco casos del set viven en `src/`, compartidos con la certificación
// guiada del servidor: `casos-del-set-de-boleta.ts`. Son los mismos, sin cambiar un dato.

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "1-15" o "3" o "1-15,18". */
function leerRango(texto: string): number[] {
  return texto.split(',').flatMap((parte) => {
    const [desde, hasta] = parte.split('-').map(Number);
    return Array.from({ length: (hasta ?? desde) - desde + 1 }, (_, i) => desde + i);
  });
}

/**
 * EL REPORTE DE CONSUMO DE FOLIOS DEL DÍA DEL SET.
 *
 * Es parte obligatoria de la certificación de boleta, y viaja por el canal
 * VIEJO, el de factura, con otro token. No por donde fueron las boletas.
 *
 * Lo que se declara acá tiene que cuadrar con lo que el SII ya tiene: los
 * folios que aceptó van como utilizados, y los que se quemaron en intentos
 * rechazados van como ANULADOS, que es lo que son una vez anulados en el
 * sistema de folios del SII. Sin eso la correlatividad queda con hoyos.
 */
async function mandarReporte(
  credenciales: ReturnType<typeof credencialesParaFirmar>,
  rutFirmante: string,
  dia: string,
  emitidos: number[],
  anulados: number[],
  secuencia: number,
  enviar: boolean,
  carpeta: string,
): Promise<void> {
  const totales = CASOS.map(({ items }) => totalesDelCaso(items));
  const suma = (campo: 'neto' | 'iva' | 'exento' | 'total') =>
    totales.reduce((acumulado, t) => acumulado + t[campo], 0);

  const momento = new Date();
  const id = identificadorDelConsumo(EMISOR.rut, dia, momento);
  const documento = construirDocumentoConsumoFolios({
    rutEmisor: EMISOR.rut,
    rutEnvia: rutFirmante,
    fechaResolucion: EMISOR.fechaResolucion,
    numeroResolucion: EMISOR.numeroResolucion,
    dia,
    secuenciaDeEnvio: secuencia,
    momento,
    id,
    resumenes: [
      resumirFolios({
        tipoDocumento: 39,
        foliosEmitidos: emitidos,
        foliosAnulados: anulados,
        montoNeto: suma('neto'),
        montoIva: suma('iva'),
        tasaIva: 19,
        montoExento: suma('exento'),
        montoTotal: suma('total'),
      }),
    ],
  });
  const xml = envolverConsumoFolios(
    documento,
    firmarElementoEnvuelto(documento, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_CONSUMO),
  );

  console.log('\nREPORTE DE CONSUMO DE FOLIOS');
  console.log(`  Día         ${dia}  (secuencia ${secuencia})`);
  console.log(`  Utilizados  ${emitidos.length} folios: ${emitidos[0]} al ${emitidos[emitidos.length - 1]}`);
  console.log(`  Anulados    ${anulados.length} folios${anulados.length ? `: ${anulados[0]} al ${anulados[anulados.length - 1]}` : ''}`);
  console.log(`  Montos      neto ${suma('neto')} + iva ${suma('iva')} + exento ${suma('exento')} = ${suma('total')}`);

  fs.writeFileSync(path.join(carpeta, `rcof-${dia}.xml`), xml, 'latin1');
  if (!enviar) {
    console.log('\n  No se mandó. Agrega --enviar.\n');
    return;
  }

  const ambiente = servidorDeFactura(AmbienteSii.CERTIFICACION);
  const token = await obtenerTokenDeFactura(credenciales, ambiente);
  const track = await subirArchivoAlSii(
    { nombre: `RCOF_${dia}.xml`, xml },
    { rutEmpresa: EMISOR.rut, rutFirmante },
    token,
    ambiente,
  );
  console.log(`\n  ENVIADO. seguimiento ${track}`);
  console.log('  El resultado de fondo llega por correo a la casilla de contacto del SII.\n');
}

async function main(): Promise<void> {
  const [rutaCaf, carpeta] = process.argv.slice(2);
  const enviar = process.argv.includes('--enviar');
  if (!rutaCaf || !carpeta) {
    console.error('Uso: set-de-pruebas-boleta.ts <CAF.xml> <carpeta-de-salida> [--enviar]');
    process.exit(1);
  }

  const cafXml = fs.readFileSync(rutaCaf, 'latin1');
  const rangoDelCaf = cafXml.match(/<D>(\d+)<\/D>\s*<H>(\d+)<\/H>/);
  const tipoDelCaf = cafXml.match(/<TD>(\d+)<\/TD>/)?.[1];
  if (tipoDelCaf !== '39') {
    console.error(`El CAF es del tipo ${tipoDelCaf}, y el set necesita boleta electrónica (39).`);
    process.exit(1);
  }
  // Cada intento quema su tanda de folios: un documento rechazado no devuelve
  // el número. Por eso se puede arrancar más arriba en el rango del CAF, y por
  // eso conviene pedir más folios que casos tiene el set.
  const desde = process.argv.indexOf('--desde-folio');
  const primerFolio = desde > 0 ? Number(process.argv[desde + 1]) : Number(rangoDelCaf?.[1] ?? 1);

  const pfx = fs.readFileSync(process.env.PFX_PATH!);
  const password = process.env.CERTIFICADO_PASSWORD!;
  const certificado = leerCertificadoPfx(pfx, password);
  const credenciales = credencialesParaFirmar(pfx, password);
  const momento = new Date();
  const fecha = new Date(momento.getFullYear(), momento.getMonth(), momento.getDate());

  console.log('\nSET DE PRUEBAS DE BOLETA — ambiente de CERTIFICACIÓN\n');
  console.log(`  Emisor      ${EMISOR.rut}  ${EMISOR.razonSocial}`);
  console.log(`  Giro        ${EMISOR.giro}`);
  console.log(`  Dirección   ${EMISOR.direccionOrigen}, ${EMISOR.comunaOrigen}`);
  console.log(`  Firma       ${certificado.rutTitular}`);
  console.log(`  CAF         tipo 39, folios ${rangoDelCaf?.[1]} al ${rangoDelCaf?.[2]}`);
  console.log('\n  REVISA EL GIRO Y LA DIRECCIÓN CONTRA "Mi SII" ANTES DE PEDIR LA REVISIÓN.\n');

  fs.mkdirSync(carpeta, { recursive: true });

  // El reporte del día va aparte: las boletas ya están aceptadas y lo único que
  // falta es declarar qué folios se usaron y cuáles se anularon.
  if (process.argv.includes('--reporte')) {
    const anular = process.argv.indexOf('--anulados');
    const sec = process.argv.indexOf('--secuencia');
    await mandarReporte(
      credenciales,
      certificado.rutTitular,
      process.env.DIA_DEL_REPORTE ?? [fecha.getFullYear(), String(fecha.getMonth() + 1).padStart(2, '0'), String(fecha.getDate()).padStart(2, '0')].join('-'),
      CASOS.map((_, i) => primerFolio + i),
      anular > 0 ? leerRango(process.argv[anular + 1]) : [],
      sec > 0 ? Number(process.argv[sec + 1]) : 1,
      enviar,
      carpeta,
    );
    return;
  }

  const documentos: string[] = [];

  for (const [indice, { caso, items }] of CASOS.entries()) {
    const folio = primerFolio + indice;
    const datos = datosDelCaso(caso, items, fecha, EMISOR);
    const t = datos.totales;
    const dte = construirDocumentoFirmado({
      datos,
      tipoDte: TipoDte.BOLETA,
      folio,
      cafXml,
      credenciales,
      momento,
    });
    documentos.push(sinDeclaracion(dte));
    fs.writeFileSync(path.join(carpeta, `caso-${caso}-folio-${folio}.xml`), dte, 'latin1');

    const detalle = items
      .map((i) => `${i.nombre} x${i.cantidad}${i.exento ? ' (exento)' : ''}${i.unidad ? ` [${i.unidad}]` : ''}`)
      .join(', ');
    console.log(`  CASO-${caso}  folio ${folio}  neto ${t.neto} + iva ${t.iva}` +
      `${t.exento ? ` + exento ${t.exento}` : ''} = ${t.total}`);
    console.log(`            ${detalle}`);
  }

  const idDelSobre = `SET_BOLETA_${EMISOR.rut.replace('-', '')}_${primerFolio}`;
  const setDte = construirSetDte({
    rutEmisor: EMISOR.rut,
    rutEnvia: certificado.rutTitular,
    fechaResolucion: EMISOR.fechaResolucion,
    numeroResolucion: EMISOR.numeroResolucion,
    documentos,
    tipoDte: 39,
    esBoleta: true,
    id: idDelSobre,
    momento,
  });
  const sobre = envolverSetDte(
    setDte,
    firmarElementoEnvuelto(setDte, idDelSobre, credenciales, ESPACIOS_DE_NOMBRES_DEL_SOBRE),
    true,
  );
  const rutaSobre = path.join(carpeta, 'sobre-EnvioBOLETA.xml');
  fs.writeFileSync(rutaSobre, sobre, 'latin1');
  console.log(`\n  Sobre armado: ${rutaSobre} (${Buffer.from(sobre, 'latin1').length} bytes)`);

  // ANTES DE GASTAR UN FOLIO, comprobar lo que se puede comprobar gratis. El
  // SII rechaza por esquema sin nombrar el campo, y averiguarlo cuesta una
  // vuelta entera y los folios del intento.
  const { valido, problemas } = await validarContraElEsquema(rutaSobre);
  if (problemas.length > 0) {
    console.log(`\n  ${valido ? 'AVISO' : 'NO CUMPLE EL FORMATO'}:`);
    for (const problema of problemas) console.log(`    ${problema}`);
  } else {
    console.log('  Cumple el formato del SII.');
  }
  if (!valido && !process.argv.includes('--igual-mandalo')) {
    console.log('\n  No se manda. Si el esquema se quedó atrás del formato real y sabés que');
    console.log('  el SII lo acepta igual, repetí con --igual-mandalo.\n');
    return;
  }

  if (!enviar) {
    console.log('\n  No se mandó nada. Agrega --enviar para subirlo a certificación.\n');
    return;
  }

  /*
   * POR QUÉ HAY DOS PUERTAS PARA EL MISMO SOBRE.
   *
   * En producción las boletas van por el canal REST nuevo (pangal). Pero el
   * revisor del SET es un sistema viejo, y el 11-09-2026 rechazó dos envíos
   * distintos con "El Documento no esta en el envio" en los cinco casos,
   * después de que el propio SII hubiera aceptado esas mismas boletas con cero
   * reparos. La sospecha es que no sabe leer los envíos del canal nuevo.
   *
   * La guía del SII dice "enviar las boletas XML por upload", y `upload` es el
   * nombre del endpoint viejo (`cgi_dte/UPL/DTEUpload`), el mismo por donde va
   * el reporte de folios. Por eso esta puerta existe: para probar esa lectura
   * sin tocar nada de cómo se emite en producción.
   */
  if (process.argv.includes('--por-upload')) {
    const viejo = servidorDeFactura(AmbienteSii.CERTIFICACION);
    const track = await subirArchivoAlSii(
      { nombre: 'set-boleta.xml', xml: sobre },
      { rutEmpresa: EMISOR.rut, rutFirmante: certificado.rutTitular },
      await obtenerTokenDeFactura(credenciales, viejo),
      viejo,
    );
    console.log(`\n  ENVIADO POR EL CANAL VIEJO. seguimiento ${track}`);
    console.log('  Con ese número se pide la validación del set.\n');
    return;
  }

  const ambiente = servidorDelSii(AmbienteSii.CERTIFICACION);
  const token = await obtenerToken(credenciales, ambiente);
  const recepcion = await enviarSobreDeBoletas(
    { nombre: 'set-boleta.xml', xml: sobre },
    { rutEmpresa: EMISOR.rut, rutFirmante: certificado.rutTitular },
    token,
    ambiente,
  );
  console.log(`\n  ENVIADO. seguimiento ${recepcion.trackId}, estado ${recepcion.estado}`);

  // El SII pide esperar antes de la primera consulta. Consultar antes gasta
  // cupo del límite de peticiones sin traer nada nuevo.
  for (let intento = 1; intento <= 10; intento++) {
    await dormir(intento === 1 ? 60_000 : 60_000);
    const estado = await consultarEnvioDeBoletas(EMISOR.rut, recepcion.trackId, token, ambiente);
    console.log(`  [${intento}] estado ${estado.estado}` +
      estado.estadistica.map((e) => ` tipo ${e.tipo}: ${e.aceptados} aceptadas, ${e.rechazados} rechazadas, ${e.reparos} con reparo`).join(''));
    for (const reparo of estado.reparos) {
      console.log(`      folio ${reparo.folio ?? '?'} ${reparo.estado}: ${reparo.descripcion}`);
      for (const error of reparo.errores) {
        console.log(`        ${error.seccion} [${error.codigo}] ${error.descripcion}`);
      }
    }
    if (estado.estado !== 'REC' && estado.estado !== 'PDR' && estado.estado !== 'SOK') break;
  }
}

void main();
