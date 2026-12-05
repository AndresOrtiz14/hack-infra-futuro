/**
 * LOS LIBROS ELECTRÓNICOS DEL SET DE CERTIFICACIÓN.
 *
 * Uso:
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/libros-de-pruebas.ts <carpeta> --libro ventas|compras|guias [--enviar]
 *
 * SIEMPRE contra CERTIFICACIÓN.
 *
 * El libro no es un DTE: es el resumen de un período, para que el SII pueda
 * cuadrar el IVA. Se exige en la certificación de factura y solo ahí; en la
 * operación diaria lo reemplazó el Registro de Compras y Ventas.
 *
 * EL DE VENTAS se arma con los documentos del set básico, como dice el archivo
 * del SII: "construya el libro de ventas con los documentos con que generó el
 * set básico".
 *
 * EL DE COMPRAS lo dicta el set entero: siete documentos con sus folios, sus
 * montos y sus observaciones. No se inventa nada, y las tres observaciones que
 * importan son IVA de uso común (con factor 0,60), entrega gratuita del
 * proveedor, y compra con retención total del IVA.
 *
 * EL DE GUÍAS es otro esquema y otro libro: se arma con las tres guías del set
 * de guías de despacho, y el SII agrega dos condiciones que no están en los
 * documentos: "el caso 2 corresponde a una guía que se facturó en el período" y
 * "el caso 3 corresponde a una guía anulada".
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';
import { credencialesParaFirmar } from '../src/modules/core/fiscal/infrastructure/sii/propio/credenciales-del-certificado';
import {
  construirEnvioLibro,
  envolverLibro,
  ESPACIOS_DE_NOMBRES_DEL_LIBRO,
  LineaDelLibro,
  TotalDelTipo,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/libro-xml.builder';
import {
  construirEnvioLibroDeGuias,
  envolverLibroDeGuias,
  GuiaDelLibro,
  ResumenDeGuias,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/libro-guias-xml.builder';
import { firmarElementoEnvuelto } from '../src/modules/core/fiscal/infrastructure/sii/propio/xmldsig.firmador';
import {
  obtenerTokenDeFactura,
  servidorDeFactura,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/autenticacion-factura-sii';
import { subirArchivoAlSii } from '../src/modules/core/fiscal/infrastructure/sii/propio/upload-factura-sii';
import { AmbienteSii } from '../src/modules/core/fiscal/domain/value-objects/ambiente-sii.vo';

const EMISOR_RUT = process.env.EMISOR_RUT ?? '78467868-7';
const FECHA_RESOLUCION = process.env.EMISOR_FECHA_RESOLUCION ?? '2026-09-09';
const NUMERO_RESOLUCION = Number(process.env.EMISOR_NUMERO_RESOLUCION ?? '0');

const EMISOR_RAZON_SOCIAL = process.env.EMISOR_RAZON_SOCIAL ?? 'GESTIO SPA';

const CLIENTE = {
  rut: process.env.RECEPTOR_RUT ?? '76123456-0',
  razonSocial: process.env.RECEPTOR_RAZON_SOCIAL ?? 'COMERCIAL LOS ANDES SPA',
};

/**
 * El folio de la notificación con que el SII pide el libro de guías. En
 * certificación no hay tal notificación: va 1, que es lo que llevan los libros
 * que el Servicio ya dio por buenos.
 */
const FOLIO_NOTIFICACION = Number(process.env.FOLIO_NOTIFICACION ?? '1');

const IVA = 0.19;
/** Lo que se recupera del IVA de uso común. Lo fija el set. */
const FACTOR_USO_COMUN = 0.6;

/** El IVA de un neto, redondeado una sola vez. */
const ivaDe = (neto: number) => Math.round(neto * IVA);

/**
 * EL LIBRO DE VENTAS: los ocho documentos del set básico.
 *
 * Los montos son los mismos que emite `set-de-pruebas-factura.ts`, calculados
 * con la misma regla. Si allá cambian, acá también: el SII cuadra el libro
 * contra los documentos que recibió.
 */
function ventas(fecha: Date): { totales: TotalDelTipo[]; lineas: LineaDelLibro[] } {
  const facturas = [
    { folio: 1, neto: 770584, exento: 0 },
    { folio: 2, neto: 4714314, exento: 0 },
    { folio: 3, neto: 1080674, exento: 35151 },
    { folio: 4, neto: 2017590, exento: 13634 },
  ];
  const notasCredito = [
    { folio: 1, neto: 0, exento: 0 },
    { folio: 2, neto: 2301499, exento: 0 },
    { folio: 3, neto: 1080674, exento: 35151 },
  ];
  const notasDebito = [{ folio: 1, neto: 0, exento: 0 }];

  const aLinea = (tipoDoc: number) => (d: { folio: number; neto: number; exento: number }) => ({
    tipoDoc,
    folio: d.folio,
    fecha,
    rutContraparte: CLIENTE.rut,
    razonSocialContraparte: CLIENTE.razonSocial,
    ...(d.exento ? { montoExento: d.exento } : {}),
    ...(d.neto ? { montoNeto: d.neto, montoIva: ivaDe(d.neto) } : {}),
    montoTotal: d.neto + ivaDe(d.neto) + d.exento,
  });

  const lineas = [
    ...facturas.map(aLinea(33)),
    ...notasCredito.map(aLinea(61)),
    ...notasDebito.map(aLinea(56)),
  ];

  const totalDe = (tipoDoc: number): TotalDelTipo => {
    const suyas = lineas.filter((l) => l.tipoDoc === tipoDoc);
    const suma = (campo: 'montoNeto' | 'montoIva' | 'montoExento' | 'montoTotal') =>
      suyas.reduce((s, l) => s + ((l as Record<string, unknown>)[campo] as number ?? 0), 0);
    return {
      tipoDoc,
      totalDocumentos: suyas.length,
      montoExento: suma('montoExento'),
      montoNeto: suma('montoNeto'),
      montoIva: suma('montoIva'),
      montoTotal: suma('montoTotal'),
    };
  };

  return { totales: [totalDe(33), totalDe(61), totalDe(56)], lineas };
}

/**
 * EL LIBRO DE COMPRAS: los siete documentos que el set dicta, con sus folios.
 *
 * Ojo con los tipos: el set dice "FACTURA" a secas para la de papel, que es el
 * 30, y "FACTURA ELECTRONICA" para el 33. Lo mismo con las notas de crédito:
 * 60 en papel, 61 electrónica.
 */
function compras(fecha: Date): { totales: TotalDelTipo[]; lineas: LineaDelLibro[] } {
  const proveedor = { rut: '77777777-7', razonSocial: 'PROVEEDOR DE PRUEBAS LTDA' };
  const base = { fecha, rutContraparte: proveedor.rut, razonSocialContraparte: proveedor.razonSocial };

  const conCredito = (tipoDoc: number, folio: number, neto: number, exento = 0): LineaDelLibro => ({
    ...base,
    tipoDoc,
    folio,
    ...(exento ? { montoExento: exento } : {}),
    montoNeto: neto,
    montoIva: ivaDe(neto),
    montoTotal: neto + ivaDe(neto) + exento,
  });

  const lineas: LineaDelLibro[] = [
    // 1. Factura de papel del giro, con derecho a crédito.
    conCredito(30, 234, 14258),
    // 2. Factura electrónica del giro, con una parte exenta.
    conCredito(33, 32, 5438, 8450),
    // 3. FACTURA CON IVA DE USO COMÚN. El IVA no va como recuperable sino como
    // de uso común: solo se recupera la proporción del factor.
    {
      ...base,
      tipoDoc: 30,
      folio: 781,
      montoNeto: 29701,
      ivaUsoComun: ivaDe(29701),
      montoTotal: 29701 + ivaDe(29701),
    },
    // 4. Nota de crédito de papel, por un descuento a la factura 234.
    conCredito(60, 451, 2673),
    // 5. ENTREGA GRATUITA DEL PROVEEDOR. Llegó mercadería sin costo, y hay que
    // decirlo: el monto existe pero no se pagó.
    { ...conCredito(33, 67, 9561), sinCosto: true },
    // 6. FACTURA DE COMPRA con RETENCIÓN TOTAL DEL IVA. La emite el comprador,
    // y el IVA lo retiene él entero en vez de pagárselo al vendedor.
    {
      ...base,
      tipoDoc: 46,
      folio: 9,
      esFacturaDeCompra: true,
      montoNeto: 9342,
      ivaRetenidoTotal: ivaDe(9342),
      montoTotal: 9342 + ivaDe(9342),
    },
    // 7. Nota de crédito de papel, por un descuento a la factura electrónica 32.
    conCredito(60, 211, 3455),
  ];

  const totalDe = (tipoDoc: number): TotalDelTipo => {
    const suyas = lineas.filter((l) => l.tipoDoc === tipoDoc);
    const suma = (campo: keyof LineaDelLibro) =>
      suyas.reduce((s, l) => s + ((l[campo] as number) ?? 0), 0);
    const usoComun = suma('ivaUsoComun');
    const retenido = suma('ivaRetenidoTotal');
    return {
      tipoDoc,
      totalDocumentos: suyas.length,
      montoExento: suma('montoExento'),
      montoNeto: suma('montoNeto'),
      montoIva: suma('montoIva'),
      ...(usoComun
        ? {
            operacionesIvaUsoComun: suyas.filter((l) => l.ivaUsoComun).length,
            ivaUsoComun: usoComun,
            factorProporcionalidad: FACTOR_USO_COMUN,
          }
        : {}),
      ...(retenido ? { ivaRetenidoTotal: retenido } : {}),
      montoTotal: suma('montoTotal'),
    };
  };

  return { totales: [totalDe(30), totalDe(33), totalDe(46), totalDe(60)], lineas };
}

/**
 * LAS TRES GUÍAS DEL SET.
 *
 * La 1 mueve materiales entre bodegas propias: no es venta, no tiene precios, y
 * el receptor es el propio emisor. La 2 es venta y se facturó en el período. La
 * 3 es venta y se anuló.
 *
 * UNA ANULADA VA CON SUS MONTOS EN CERO. No es que se pierdan: es que una guía
 * anulada no generó IVA, y si se dejaran los montos el SII cobraría débito por
 * una venta que no ocurrió. Queda contada aparte, en `TotGuiaAnulada`.
 */
function guias(fecha: Date): { resumen: ResumenDeGuias; guias: GuiaDelLibro[] } {
  const VENTA = 1;
  const TRASLADO_INTERNO = 5;
  const ANULADA_DESPUES_DE_ENVIARLA = 2;

  // Los mismos ítems que emite `set-de-pruebas-factura.ts --set guias`.
  const neto = (items: [number, number][]) =>
    items.reduce((suma, [cantidad, precio]) => suma + cantidad * precio, 0);
  const netoDeVenta = neto([
    [245, 5220],
    [469, 1372],
  ]);

  /**
   * LA FACTURA QUE FACTURÓ LA GUÍA. El set dice que el caso 2 se facturó, pero
   * no dice con cuál factura, y no manda emitir una. Se apunta a la última del
   * set básico, que existe y está en el libro de ventas: lo que el SII mira acá
   * es que la guía declare que su venta ya viajó en una factura.
   */
  const FACTURA_QUE_FACTURO_LA_GUIA = 4;

  const guias: GuiaDelLibro[] = [
    {
      folio: 1,
      operacion: 1,
      tipoOperacion: TRASLADO_INTERNO,
      fecha,
      rutContraparte: EMISOR_RUT,
      razonSocialContraparte: EMISOR_RAZON_SOCIAL,
    },
    {
      folio: 2,
      operacion: 1,
      tipoOperacion: VENTA,
      fecha,
      rutContraparte: CLIENTE.rut,
      razonSocialContraparte: CLIENTE.razonSocial,
      montoNeto: netoDeVenta,
      tasaImpuesto: IVA * 100,
      iva: ivaDe(netoDeVenta),
      montoTotal: netoDeVenta + ivaDe(netoDeVenta),
      referencia: { tipoDoc: 33, folio: FACTURA_QUE_FACTURO_LA_GUIA, fecha },
    },
    {
      folio: 3,
      anulado: ANULADA_DESPUES_DE_ENVIARLA,
      operacion: 1,
      tipoOperacion: VENTA,
      fecha,
      rutContraparte: CLIENTE.rut,
      razonSocialContraparte: CLIENTE.razonSocial,
      tasaImpuesto: IVA * 100,
    },
  ];

  const deVenta = guias.filter((g) => g.tipoOperacion === VENTA && !g.anulado);

  return {
    resumen: {
      foliosAnulados: 0,
      guiasAnuladas: guias.filter((g) => g.anulado).length,
      guiasDeVenta: deVenta.length,
      montoGuiasDeVenta: deVenta.reduce((s, g) => s + (g.montoTotal ?? 0), 0),
      montoModificado: 0,
      // Las que no son venta, agrupadas por motivo del traslado.
      traslados: [
        {
          tipoTraslado: TRASLADO_INTERNO,
          cantidadGuias: guias.filter((g) => g.tipoOperacion === TRASLADO_INTERNO).length,
          montoGuias: 0,
        },
      ],
    },
    guias,
  };
}

async function main(): Promise<void> {
  const carpeta = process.argv[2];
  const cual = process.argv[process.argv.indexOf('--libro') + 1];
  const enviar = process.argv.includes('--enviar');
  if (!carpeta || !['ventas', 'compras', 'guias'].includes(cual)) {
    console.error('Uso: libros-de-pruebas.ts <carpeta> --libro ventas|compras|guias [--enviar]');
    process.exit(1);
  }

  const pfx = fs.readFileSync(process.env.PFX_PATH!);
  const password = process.env.CERTIFICADO_PASSWORD!;
  const certificado = leerCertificadoPfx(pfx, password);
  const credenciales = credencialesParaFirmar(pfx, password);

  const hoy = new Date();
  const fecha = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const periodo = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;

  const id = `LIBRO_${cual.toUpperCase()}_${EMISOR_RUT.replace('-', '')}_${periodo.replace('-', '')}`;
  const identificacion = {
    rutEmisor: EMISOR_RUT,
    rutEnvia: certificado.rutTitular,
    periodo,
    fechaResolucion: FECHA_RESOLUCION,
    numeroResolucion: NUMERO_RESOLUCION,
  };

  console.log(`\nLIBRO DE ${cual.toUpperCase()} — período ${periodo}\n`);

  let envio: string;
  if (cual === 'guias') {
    const libro = guias(fecha);
    for (const g of libro.guias) {
      console.log(
        `  guía ${String(g.folio).padEnd(5)}` +
          ` neto ${String(g.montoNeto ?? 0).padStart(9)}` +
          ` iva ${String(g.iva ?? 0).padStart(8)}` +
          ` total ${String(g.montoTotal ?? 0).padStart(9)}` +
          `${g.tipoOperacion === 5 ? '  (traslado interno)' : ''}` +
          `${g.referencia ? `  (facturada con la ${g.referencia.tipoDoc} folio ${g.referencia.folio})` : ''}` +
          `${g.anulado ? '  (anulada)' : ''}`,
      );
    }
    envio = construirEnvioLibroDeGuias({
      caratula: { ...identificacion, folioNotificacion: FOLIO_NOTIFICACION, tipoEnvio: 'TOTAL' },
      resumen: libro.resumen,
      guias: libro.guias,
      id,
    });
  } else {
    const { totales, lineas } = cual === 'ventas' ? ventas(fecha) : compras(fecha);
    for (const l of lineas) {
      console.log(
        `  tipo ${String(l.tipoDoc).padEnd(3)} folio ${String(l.folio).padEnd(5)}` +
          ` neto ${String(l.montoNeto ?? 0).padStart(9)}` +
          ` iva ${String(l.montoIva ?? l.ivaUsoComun ?? l.ivaRetenidoTotal ?? 0).padStart(8)}` +
          ` total ${String(l.montoTotal).padStart(9)}` +
          `${l.ivaUsoComun ? '  (IVA uso común)' : ''}` +
          `${l.sinCosto ? '  (sin costo)' : ''}` +
          `${l.esFacturaDeCompra ? '  (factura de compra, IVA retenido)' : ''}`,
      );
    }
    envio = construirEnvioLibro({
      caratula: {
        ...identificacion,
        operacion: cual === 'ventas' ? 'VENTA' : 'COMPRA',
        tipoLibro: 'MENSUAL',
        tipoEnvio: 'TOTAL',
      },
      totales,
      lineas,
      id,
    });
  }

  const firma = firmarElementoEnvuelto(envio, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_LIBRO);
  const xml = cual === 'guias' ? envolverLibroDeGuias(envio, firma) : envolverLibro(envio, firma);

  fs.mkdirSync(carpeta, { recursive: true });
  const ruta = path.join(carpeta, `libro-${cual}-${periodo}.xml`);
  fs.writeFileSync(ruta, xml, 'latin1');
  console.log(`\n  ${ruta} (${Buffer.from(xml, 'latin1').length} bytes)`);

  if (!enviar) {
    console.log('\n  No se mandó. Agrega --enviar.\n');
    return;
  }

  const ambiente = servidorDeFactura(AmbienteSii.CERTIFICACION);
  const track = await subirArchivoAlSii(
    { nombre: path.basename(ruta), xml },
    { rutEmpresa: EMISOR_RUT, rutFirmante: certificado.rutTitular },
    await obtenerTokenDeFactura(credenciales, ambiente),
    ambiente,
  );
  console.log(`\n  ENVIADO. seguimiento ${track}\n`);
}

void main();
