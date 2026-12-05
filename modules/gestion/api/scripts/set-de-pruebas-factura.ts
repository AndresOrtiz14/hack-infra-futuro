/**
 * EL SET BÁSICO DE CERTIFICACIÓN DE FACTURA.
 *
 * Uso:
 *   # arma los 8 documentos con un CAF de juguete y valida su forma
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/set-de-pruebas-factura.ts <carpeta> --caf-de-juguete
 *
 *   # con los CAF de verdad, el día que haya folios de factura
 *   ... <carpeta> --caf-33 <f.xml> --caf-61 <nc.xml> --caf-56 <nd.xml> [--enviar]
 *
 * LOS CASOS SON LOS DEL ARCHIVO DEL SII (atención 5062265), no un invento:
 * cuatro facturas, tres notas de crédito y una nota de débito. Entre ellas
 * cubren descuento por línea, ítem exento dentro de factura afecta, descuento
 * global sobre los afectos, y las tres razones de nota: corregir texto,
 * corregir montos y anular.
 *
 * POR QUÉ EXISTE EL CAF DE JUGUETE. Para pedir folios de factura hace falta la
 * Verificación de Actividades, que es un trámite con espera. Sin folios no se
 * puede timbrar, y sin timbrar no se puede ni armar el documento para mirarlo.
 * El CAF de juguete rompe ese círculo: permite construir el set entero y
 * comprobar su FORMA contra el esquema del SII hoy, y dejarlo listo para el día
 * que lleguen los folios de verdad.
 *
 * LO QUE EL JUGUETE NO PUEDE: emitir. Un documento timbrado con él no lo firmó
 * el SII, así que este script se niega a mandarlo. La verdad de fondo (si los
 * montos cuadran con lo que el SII recalcula, si las referencias de las notas
 * están bien) solo la dice el Servicio, y eso recién con folios reales.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';
import { credencialesParaFirmar } from '../src/modules/core/fiscal/infrastructure/sii/propio/credenciales-del-certificado';
import { armarCafDePruebas } from '../src/modules/core/fiscal/infrastructure/sii/caf-de-pruebas';
import { construirDocumentoFirmado } from '../src/modules/core/fiscal/infrastructure/sii/propio/documento-firmado';
import {
  construirSetDte,
  envolverSetDte,
  ESPACIOS_DE_NOMBRES_DEL_SOBRE,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/sobre-xml.builder';
import { firmarElementoEnvuelto } from '../src/modules/core/fiscal/infrastructure/sii/propio/xmldsig.firmador';
import {
  obtenerTokenDeFactura,
  servidorDeFactura,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/autenticacion-factura-sii';
import { subirArchivoAlSii } from '../src/modules/core/fiscal/infrastructure/sii/propio/upload-factura-sii';
import { TipoDte } from '../src/modules/core/fiscal/domain/value-objects/tipo-dte.vo';
import { AmbienteSii } from '../src/modules/core/fiscal/domain/value-objects/ambiente-sii.vo';
import { DatosDteOrigen, DetalleDte, ReferenciaDte } from '../src/modules/core/fiscal/domain/datos-dte-origen';
import { validarContraElEsquema } from './validar-xml-del-sii';

const EMISOR = {
  rut: process.env.EMISOR_RUT ?? '78467868-7',
  razonSocial: process.env.EMISOR_RAZON_SOCIAL ?? 'GESTIO SPA',
  giro: process.env.EMISOR_GIRO ?? 'ACTIVIDADES DE CONSULTORIA DE INFORMATICA Y DE GESTION DE INSTALACIONES',
  actividadEconomica: (process.env.EMISOR_ACTECO ?? '620200,620900').split(',').map(Number),
  direccionOrigen: process.env.EMISOR_DIRECCION ?? 'PELANTARO 1042',
  comunaOrigen: process.env.EMISOR_COMUNA ?? 'TOME',
  codigoSucursalSii: null,
  fechaResolucion: process.env.EMISOR_FECHA_RESOLUCION ?? '2026-09-09',
  numeroResolucion: Number(process.env.EMISOR_NUMERO_RESOLUCION ?? '0'),
};

/**
 * A QUIÉN SE LE FACTURA. La factura, a diferencia de la boleta, exige receptor
 * completo: RUT, razón social, giro, dirección y comuna. El set no dice a quién,
 * así que va uno configurable. CONFIRMAR contra el manual de certificación
 * antes de mandar de verdad.
 */
const RECEPTOR = {
  rut: process.env.RECEPTOR_RUT ?? '76123456-0',
  razonSocial: process.env.RECEPTOR_RAZON_SOCIAL ?? 'COMERCIAL LOS ANDES SPA',
  giro: process.env.RECEPTOR_GIRO ?? 'VENTA AL POR MAYOR DE ABARROTES',
  direccion: process.env.RECEPTOR_DIRECCION ?? 'AV LAS CONDES 1234',
  comuna: process.env.RECEPTOR_COMUNA ?? 'LAS CONDES',
  ciudad: null,
};

/** Contado. El set no lo dice y hay que poner algo. */
const FORMA_PAGO_CONTADO = 1;

interface Item {
  nombre: string;
  cantidad: number;
  precio: number;
  /** En porcentaje, como lo escribe el set. */
  descuentoPct?: number;
  exento?: boolean;
  /** Solo cuando el set la pide, como la "Hora" del programador. */
  unidad?: string;
}

/** Los cuatro casos con documento, copiados del archivo del SII. */
const FACTURAS: { caso: number; items: Item[]; descuentoGlobalPct?: number }[] = [
  {
    caso: 1,
    items: [
      { nombre: 'Cajón AFECTO', cantidad: 157, precio: 2873 },
      { nombre: 'Relleno AFECTO', cantidad: 67, precio: 4769 },
    ],
  },
  {
    caso: 2,
    items: [
      { nombre: 'Pañuelo AFECTO', cantidad: 633, precio: 4924, descuentoPct: 8 },
      { nombre: 'ITEM 2 AFECTO', cantidad: 573, precio: 3979, descuentoPct: 19 },
    ],
  },
  {
    caso: 3,
    items: [
      { nombre: 'Pintura B&W AFECTO', cantidad: 49, precio: 5776 },
      { nombre: 'ITEM 2 AFECTO', cantidad: 215, precio: 3710 },
      { nombre: 'ITEM 3 SERVICIO EXENTO', cantidad: 1, precio: 35151, exento: true },
    ],
  },
  {
    caso: 4,
    items: [
      { nombre: 'ITEM 1 AFECTO', cantidad: 334, precio: 4897 },
      { nombre: 'ITEM 2 AFECTO', cantidad: 142, precio: 5809 },
      { nombre: 'ITEM 3 SERVICIO EXENTO', cantidad: 2, precio: 6817, exento: true },
    ],
    descuentoGlobalPct: 18,
  },
];

/**
 * SET FACTURA EXENTA (atención 5062271). Ocho documentos, todos sin IVA.
 *
 * El set lo dice explícito: "No se debe señalar el monto IVA 19% en los
 * documentos de Factura No Afecta o Exenta Electrónica (sólo monto Exento y
 * monto Total)". Por eso todas las líneas van marcadas exentas: así el total
 * sale con `MntExe` y `MntTotal` y sin `MntNeto` ni `IVA`.
 */
const EXENTAS: { caso: number; items: Item[] }[] = [
  {
    caso: 1,
    items: [{ nombre: 'HORAS PROGRAMADOR', cantidad: 15, precio: 8587, exento: true, unidad: 'Hora' }],
  },
  {
    caso: 3,
    items: [
      { nombre: 'SERV CONSULTORIA FACT ELECTRONICA', cantidad: 1, precio: 425437, exento: true },
      { nombre: 'SERV CONSULTORIA GUIA DESPACHO ELECT', cantidad: 1, precio: 285733, exento: true },
    ],
  },
  {
    caso: 6,
    items: [
      { nombre: 'CAPACITACION USO CIGUEÑALES', cantidad: 1, precio: 378322, exento: true },
      { nombre: "CAPACITACION USO PLC's CNC", cantidad: 1, precio: 264053, exento: true },
    ],
  },
];

/**
 * SET GUÍA DE DESPACHO (atención 5062269). Tres guías.
 *
 * El set avisa: "Se debe señalar el tipo de traslado en todos los documentos",
 * y "cuando una Guía señala un Traslado Interno, los datos del receptor deben
 * coincidir con los del emisor". Eso último tiene sentido: en un traslado entre
 * bodegas propias nadie le vende a nadie.
 *
 * El caso 1 no lleva precios, solo cantidades: mover cosas de una bodega a otra
 * no tiene monto.
 */
const VENTA = 1;
const TRASLADO_INTERNO = 5;
const DESPACHO_POR_EL_COMPRADOR = 1;
const DESPACHO_POR_EL_EMISOR = 2;

const GUIAS: {
  caso: number;
  items: Item[];
  indicadorTraslado: number;
  tipoDespacho?: number;
  aSiMismo?: boolean;
}[] = [
  {
    caso: 1,
    indicadorTraslado: TRASLADO_INTERNO,
    aSiMismo: true,
    items: [
      { nombre: 'ITEM 1', cantidad: 70, precio: 0 },
      { nombre: 'ITEM 2', cantidad: 98, precio: 0 },
      { nombre: 'ITEM 3', cantidad: 61, precio: 0 },
    ],
  },
  {
    caso: 2,
    indicadorTraslado: VENTA,
    tipoDespacho: DESPACHO_POR_EL_EMISOR,
    items: [
      { nombre: 'ITEM 1', cantidad: 245, precio: 5220 },
      { nombre: 'ITEM 2', cantidad: 469, precio: 1372 },
    ],
  },
  {
    caso: 3,
    indicadorTraslado: VENTA,
    tipoDespacho: DESPACHO_POR_EL_COMPRADOR,
    items: [
      { nombre: 'ITEM 1', cantidad: 138, precio: 1641 },
      { nombre: 'ITEM 2', cantidad: 298, precio: 4101 },
    ],
  },
];

/** El motivo de una nota, como lo codifica el SII. */
const ANULA = 1;
const CORRIGE_TEXTO = 2;
const CORRIGE_MONTOS = 3;

function detalles(items: Item[]): DetalleDte[] {
  return items.map((item, indice) => {
    const bruto = item.cantidad * item.precio;
    // EL DESCUENTO SE REDONDEA UNA VEZ Y EL MONTO SALE DE LA RESTA. Redondear
    // los dos por separado deja la línea descuadrada en un peso, que es como
    // nacen los reparos de monto.
    const descuento = item.descuentoPct ? Math.round((bruto * item.descuentoPct) / 100) : 0;
    return {
      numeroLinea: indice + 1,
      nombre: item.nombre,
      cantidad: item.cantidad,
      precioUnitario: item.precio,
      monto: bruto - descuento,
      exenta: item.exento === true,
      unidadMedida: item.unidad ?? '',
      ...(item.descuentoPct ? { descuentoPct: item.descuentoPct, descuentoMonto: descuento } : {}),
    };
  });
}

function totales(lineas: DetalleDte[], descuentoGlobalPct?: number) {
  const afecto = lineas.filter((l) => !l.exenta).reduce((s, l) => s + l.monto, 0);
  const exento = lineas.filter((l) => l.exenta).reduce((s, l) => s + l.monto, 0);
  // El descuento global va sobre los afectos, que es lo que dice el set.
  const descuento = descuentoGlobalPct ? Math.round((afecto * descuentoGlobalPct) / 100) : 0;
  const neto = afecto - descuento;
  const iva = Math.round(neto * 0.19);
  return { neto, exento, iva, total: neto + iva + exento };
}

/** La marca del caso, que es lo que le dice al SII qué está mirando. */
function delSet(caso: number, fecha: Date): ReferenciaDte {
  return {
    tipoDocumento: 'SET',
    numero: caso,
    fecha,
    motivo: `CASO-${caso}`,
    codigoReferencia: 0,
    folioReferencia: null,
    tipoDteReferencia: null,
  };
}

/** La que apunta al documento que la nota corrige. */
function alDocumento(
  tipoDte: number,
  folio: number,
  fecha: Date,
  codigo: number,
  razon: string,
): ReferenciaDte {
  return {
    tipoDocumento: String(tipoDte),
    numero: folio,
    fecha,
    motivo: razon,
    codigoReferencia: codigo,
    folioReferencia: folio,
    tipoDteReferencia: tipoDte,
  };
}

function datos(
  lineas: DetalleDte[],
  fecha: Date,
  referencias: ReferenciaDte[],
  extra: {
    descuentoGlobalPct?: number;
    indicadorTraslado?: number;
    tipoDespacho?: number;
    /** Traslado interno: el receptor es el propio emisor. */
    aSiMismo?: boolean;
  } = {},
): DatosDteOrigen {
  const { descuentoGlobalPct } = extra;
  return {
    emisor: EMISOR,
    fechaEmision: fecha,
    formaPago: FORMA_PAGO_CONTADO,
    ...(extra.indicadorTraslado !== undefined ? { indicadorTraslado: extra.indicadorTraslado } : {}),
    ...(extra.tipoDespacho !== undefined ? { tipoDespacho: extra.tipoDespacho } : {}),
    // En el traslado interno el receptor son los datos del propio emisor, que
    // es lo que el set pide: nadie le está vendiendo a nadie.
    receptor: extra.aSiMismo
      ? {
          rut: EMISOR.rut,
          razonSocial: EMISOR.razonSocial,
          giro: EMISOR.giro,
          direccion: EMISOR.direccionOrigen,
          comuna: EMISOR.comunaOrigen,
          ciudad: null,
        }
      : RECEPTOR,
    totales: totales(lineas, descuentoGlobalPct),
    detalles: lineas,
    ...(descuentoGlobalPct
      ? {
          descuentosGlobales: [
            { tipo: 'D' as const, glosa: 'DESCUENTO GLOBAL', tipoValor: '%' as const, valor: descuentoGlobalPct },
          ],
        }
      : {}),
    referencia: referencias[0] ?? null,
    referencias,
  };
}

function leerArg(nombre: string): string | undefined {
  const i = process.argv.indexOf(nombre);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const carpeta = process.argv[2];
  const juguete = process.argv.includes('--caf-de-juguete');
  const subSet = (leerArg('--set') ?? 'basico') as 'basico' | 'exenta' | 'guias';
  if (!['basico', 'exenta', 'guias'].includes(subSet)) {
    console.error(`--set ${subSet} no existe. Son: basico, exenta, guias.`);
    process.exit(1);
  }
  const enviar = process.argv.includes('--enviar');
  if (!carpeta) {
    console.error('Uso: set-de-pruebas-factura.ts <carpeta> (--caf-de-juguete | --caf-33 ... --caf-61 ... --caf-56 ...)');
    process.exit(1);
  }
  if (juguete && enviar) {
    console.error('NO. Un documento timbrado con el CAF de juguete no lo autorizó el SII: no se manda.');
    process.exit(1);
  }

  const cafs: Record<number, string> = {};
  const TIPOS: Record<string, number[]> = { basico: [33, 61, 56], exenta: [34, 61, 56], guias: [52] };
  for (const tipo of TIPOS[subSet]) {
    const ruta = leerArg(`--caf-${tipo}`);
    if (ruta) cafs[tipo] = fs.readFileSync(ruta, 'latin1');
    else if (juguete)
      cafs[tipo] = armarCafDePruebas({
        rutEmisor: EMISOR.rut,
        razonSocial: EMISOR.razonSocial,
        tipoDte: tipo,
      }).xml;
    else {
      console.error(`Falta --caf-${tipo} (o usá --caf-de-juguete para solo armar y validar)`);
      process.exit(1);
    }
  }

  const pfx = fs.readFileSync(process.env.PFX_PATH!);
  const password = process.env.CERTIFICADO_PASSWORD!;
  const certificado = leerCertificadoPfx(pfx, password);
  const credenciales = credencialesParaFirmar(pfx, password);
  const momento = new Date();
  const fecha = new Date(momento.getFullYear(), momento.getMonth(), momento.getDate());

  console.log(`\nSET DE FACTURA (${subSet.toUpperCase()}) — ${juguete ? 'CAF DE JUGUETE (no se puede emitir)' : 'CAF real'}\n`);
  console.log(`  Emisor    ${EMISOR.rut}  ${EMISOR.razonSocial}`);
  console.log(`  Receptor  ${RECEPTOR.rut}  ${RECEPTOR.razonSocial}`);
  console.log(`  Firma     ${certificado.rutTitular}\n`);

  fs.mkdirSync(carpeta, { recursive: true });
  const documentos: string[] = [];
  const folioDelCaso = new Map<number, number>();
  const folio: Record<number, number> = { 33: 0, 34: 0, 52: 0, 61: 0, 56: 0 };

  const emitir = (
    caso: number,
    tipo: TipoDte,
    lineas: DetalleDte[],
    referencias: ReferenciaDte[],
    extra: Parameters<typeof datos>[3] = {},
  ) => {
    const n = (folio[tipo.codigo as 33 | 34 | 52 | 61 | 56] += 1);
    const d = datos(lineas, fecha, referencias, extra);
    const dte = construirDocumentoFirmado({
      datos: d,
      tipoDte: tipo,
      folio: n,
      cafXml: cafs[tipo.codigo],
      credenciales,
      momento,
    });
    documentos.push(dte.replace(/^<\?xml[^?]*\?>\r?\n?/, ''));
    fs.writeFileSync(path.join(carpeta, `caso-${caso}-tipo-${tipo.codigo}-folio-${n}.xml`), dte, 'latin1');
    folioDelCaso.set(caso, n);
    const t = d.totales;
    console.log(
      `  CASO-${caso}  tipo ${tipo.codigo} folio ${n}  neto ${t.neto} + iva ${t.iva}` +
        `${t.exento ? ` + exento ${t.exento}` : ''} = ${t.total}`,
    );
    return n;
  };

  if (subSet === 'basico') {
    for (const { caso, items, descuentoGlobalPct } of FACTURAS) {
      emitir(caso, TipoDte.FACTURA, detalles(items), [delSet(caso, fecha)], { descuentoGlobalPct });
    }

    // CASO 5: corrige el giro del receptor. Lo que se corrige es un texto, así
    // que el documento va en cero y su línea solo explica qué se corrigió.
    const folioNc5 = emitir(
      5,
      TipoDte.NOTA_CREDITO,
      detalles([{ nombre: 'CORRIGE GIRO DEL RECEPTOR', cantidad: 1, precio: 0 }]),
      [alDocumento(33, folioDelCaso.get(1)!, fecha, CORRIGE_TEXTO, 'CORRIGE GIRO DEL RECEPTOR'), delSet(5, fecha)],
    );

    // CASO 6: devolución. Las líneas llevan el MISMO precio y el MISMO descuento
    // de la factura original: se devuelve lo que se vendió, no otra cosa.
    emitir(
      6,
      TipoDte.NOTA_CREDITO,
      detalles([
        { nombre: 'Pañuelo AFECTO', cantidad: 232, precio: 4924, descuentoPct: 8 },
        { nombre: 'ITEM 2 AFECTO', cantidad: 388, precio: 3979, descuentoPct: 19 },
      ]),
      [alDocumento(33, folioDelCaso.get(2)!, fecha, CORRIGE_MONTOS, 'DEVOLUCION DE MERCADERIAS'), delSet(6, fecha)],
    );

    // CASO 7: anula la factura del caso 3, así que repite sus montos completos.
    emitir(7, TipoDte.NOTA_CREDITO, detalles(FACTURAS[2].items), [
      alDocumento(33, folioDelCaso.get(3)!, fecha, ANULA, 'ANULA FACTURA'),
      delSet(7, fecha),
    ]);

    // CASO 8: anula la nota de crédito del caso 5, y espeja sus montos.
    emitir(
      8,
      TipoDte.NOTA_DEBITO,
      detalles([{ nombre: 'ANULA NOTA DE CREDITO ELECTRONICA', cantidad: 1, precio: 0 }]),
      [alDocumento(61, folioNc5, fecha, ANULA, 'ANULA NOTA DE CREDITO ELECTRONICA'), delSet(8, fecha)],
    );
  }

  if (subSet === 'exenta') {
    for (const { caso, items } of EXENTAS) {
      emitir(caso, TipoDte.FACTURA_EXENTA, detalles(items), [delSet(caso, fecha)]);
    }

    // CASO 2: modifica el monto de la factura del caso 1. El set da el valor
    // unitario nuevo y no la cantidad, así que se toma la MISMA cantidad del
    // documento original, que es lo que "modifica monto" significa.
    // CONFIRMAR con el resultado del SII: es la única lectura que el archivo
    // deja abierta.
    emitir(
      2,
      TipoDte.NOTA_CREDITO,
      detalles([{ nombre: 'HORAS PROGRAMADOR', cantidad: 15, precio: 1073, exento: true, unidad: 'Hora' }]),
      [alDocumento(34, folioDelCaso.get(1)!, fecha, CORRIGE_MONTOS, 'MODIFICA MONTO'), delSet(2, fecha)],
    );

    // CASO 4: corrige el giro de la factura del caso 3. En cero.
    const folioNc4 = emitir(
      4,
      TipoDte.NOTA_CREDITO,
      detalles([{ nombre: 'CORRIGE GIRO', cantidad: 1, precio: 0, exento: true }]),
      [alDocumento(34, folioDelCaso.get(3)!, fecha, CORRIGE_TEXTO, 'CORRIGE GIRO'), delSet(4, fecha)],
    );

    // CASO 5: anula esa nota de crédito.
    emitir(
      5,
      TipoDte.NOTA_DEBITO,
      detalles([{ nombre: 'ANULA NOTA DE CREDITO ELECTRONICA', cantidad: 1, precio: 0, exento: true }]),
      [alDocumento(61, folioNc4, fecha, ANULA, 'ANULA NOTA DE CREDITO ELECTRONICA'), delSet(5, fecha)],
    );

    // CASO 7: modifica el monto de una línea de la factura del caso 6.
    emitir(
      7,
      TipoDte.NOTA_CREDITO,
      detalles([{ nombre: 'CAPACITACION USO CIGUEÑALES', cantidad: 1, precio: 189161, exento: true }]),
      [alDocumento(34, folioDelCaso.get(6)!, fecha, CORRIGE_MONTOS, 'MODIFICA MONTO'), delSet(7, fecha)],
    );

    // CASO 8: nota de DÉBITO que modifica monto, y referencia la FACTURA del
    // caso 6, no la nota anterior. Así lo dice el set.
    emitir(
      8,
      TipoDte.NOTA_DEBITO,
      detalles([{ nombre: "CAPACITACION USO PLC's CNC", cantidad: 1, precio: 52811, exento: true }]),
      [alDocumento(34, folioDelCaso.get(6)!, fecha, CORRIGE_MONTOS, 'MODIFICA MONTO'), delSet(8, fecha)],
    );
  }

  if (subSet === 'guias') {
    for (const { caso, items, indicadorTraslado, tipoDespacho, aSiMismo } of GUIAS) {
      emitir(caso, TipoDte.GUIA_DESPACHO, detalles(items), [delSet(caso, fecha)], {
        indicadorTraslado,
        tipoDespacho,
        aSiMismo,
      });
    }
  }

  const id = `SET_FACTURA_${EMISOR.rut.replace('-', '')}`;
  const setDte = construirSetDte({
    rutEmisor: EMISOR.rut,
    rutEnvia: certificado.rutTitular,
    fechaResolucion: EMISOR.fechaResolucion,
    numeroResolucion: EMISOR.numeroResolucion,
    documentos,
    tipoDte: TIPOS[subSet][0],
    // El inventario del sobre sale de lo que de verdad se emitió, no de una
    // lista escrita a mano: el SII lo contrasta contra el contenido y si no
    // cuadra rechaza el sobre entero.
    tipos: Object.entries(folio)
      .filter(([, cantidad]) => cantidad > 0)
      .map(([tipoDte, cantidad]) => ({ tipoDte: Number(tipoDte), cantidad })),
    esBoleta: false,
    id,
    momento,
  });
  const sobre = envolverSetDte(
    setDte,
    firmarElementoEnvuelto(setDte, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_SOBRE),
    false,
  );
  const rutaSobre = path.join(carpeta, 'sobre-EnvioDTE.xml');
  fs.writeFileSync(rutaSobre, sobre, 'latin1');
  console.log(`\n  Sobre: ${rutaSobre} (${Buffer.from(sobre, 'latin1').length} bytes)`);

  const { valido, problemas } = await validarContraElEsquema(rutaSobre);
  if (problemas.length === 0) console.log('  Cumple el formato del SII.');
  else {
    console.log(`\n  ${valido ? 'AVISO' : 'NO CUMPLE EL FORMATO'}:`);
    for (const p of problemas) console.log(`    ${p}`);
  }

  if (!enviar) {
    console.log(
      juguete
        ? '\n  Con CAF de juguete no se manda: el SII no lo autorizó. Esto comprueba la FORMA.\n'
        : '\n  No se mandó. Agrega --enviar.\n',
    );
    return;
  }
  if (!valido && !process.argv.includes('--igual-mandalo')) {
    console.log('\n  No se manda algo que ya se sabe que no cumple. Forzá con --igual-mandalo.\n');
    return;
  }

  const ambiente = servidorDeFactura(AmbienteSii.CERTIFICACION);
  const track = await subirArchivoAlSii(
    { nombre: 'set-factura.xml', xml: sobre },
    { rutEmpresa: EMISOR.rut, rutFirmante: certificado.rutTitular },
    await obtenerTokenDeFactura(credenciales, ambiente),
    ambiente,
  );
  console.log(`\n  ENVIADO. seguimiento ${track}\n`);
}

void main();
