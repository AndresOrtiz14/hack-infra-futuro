import { DatosDteOrigen, DetalleDte, EmisorFiscal } from '../../../domain/datos-dte-origen';

/**
 * LOS CASOS DEL SET DE PRUEBAS DE BOLETA, compartidos entre el script
 * (`scripts/set-de-pruebas-boleta.ts`) y la certificación guiada del servidor.
 *
 * Vivían adentro del script. Se sacaron tal cual, sin cambiar un dato, porque
 * con ellos el SII aprobó el set de GESTIO SPA (11-09-2026) y el de don Claudio
 * (13-09-2026): cambiarlos es volver a pagar los rechazos.
 *
 * SALIERON DEL ARCHIVO DEL SII (`Set Prueba BE.txt`), y traen tres cosas que no
 * se adivinan:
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
 */

/** En boleta a consumidor final el receptor es este RUT, no uno real. */
export const CONSUMIDOR_FINAL = {
  rut: '66666666-6',
  razonSocial: null,
  giro: null,
  direccion: null,
  comuna: null,
  ciudad: null,
};

export interface ItemDelSet {
  nombre: string;
  cantidad: number;
  /** Con IVA incluido, como lo entrega el set. */
  precioConIva: number;
  exento?: boolean;
  unidad?: string;
}

/** Los cinco casos, copiados del archivo del SII. */
export const CASOS: { caso: number; items: ItemDelSet[] }[] = [
  {
    caso: 1,
    items: [
      { nombre: 'Cambio de aceite', cantidad: 1, precioConIva: 19900 },
      { nombre: 'Alineacion y balanceo', cantidad: 1, precioConIva: 9900 },
    ],
  },
  {
    caso: 2,
    items: [{ nombre: 'Papel de regalo', cantidad: 17, precioConIva: 120 }],
  },
  {
    caso: 3,
    items: [
      { nombre: 'Sandwic', cantidad: 2, precioConIva: 1500 },
      { nombre: 'Bebida', cantidad: 2, precioConIva: 550 },
    ],
  },
  {
    // "El item 1 es un servicio afecto. El item 2 es un servicio exento."
    caso: 4,
    items: [
      { nombre: 'item afecto 1', cantidad: 8, precioConIva: 1590 },
      { nombre: 'item exento 2', cantidad: 2, precioConIva: 1000, exento: true },
    ],
  },
  {
    // "Se debe informar en el XML Unidad de medida en Kg."
    caso: 5,
    items: [{ nombre: 'Arroz', cantidad: 5, precioConIva: 700, unidad: 'Kg' }],
  },
];

/**
 * Los totales, calculados hacia atrás desde el bruto.
 *
 * El orden importa: el neto se redondea y el IVA sale de la resta, nunca al
 * revés. Si los dos se redondean por su cuenta, la suma se va en un peso y el
 * SII rechaza el documento por descuadre.
 */
export function totalesDelCaso(items: ItemDelSet[]) {
  const bruto = (i: ItemDelSet) => i.cantidad * i.precioConIva;
  const total = items.reduce((suma, i) => suma + bruto(i), 0);
  const exento = items.filter((i) => i.exento).reduce((suma, i) => suma + bruto(i), 0);
  const afectoBruto = total - exento;
  const neto = Math.round(afectoBruto / 1.19);
  return { neto, exento, iva: afectoBruto - neto, total };
}

export function detalles(items: ItemDelSet[]): DetalleDte[] {
  return items.map((item, indice) => ({
    numeroLinea: indice + 1,
    nombre: item.nombre,
    cantidad: item.cantidad,
    precioUnitario: item.precioConIva,
    monto: item.cantidad * item.precioConIva,
    exenta: item.exento === true,
    unidadMedida: item.unidad ?? '',
  }));
}

export function datosDelCaso(caso: number, items: ItemDelSet[], fecha: Date, emisor: EmisorFiscal): DatosDteOrigen {
  return {
    emisor,
    fechaEmision: fecha,
    // El set entrega los precios CON IVA ("Precio Unitario con IVA"), así que
    // las líneas van brutas y no lleva `IndMntNeto`. Es al revés que una venta
    // del sistema, que guarda sus líneas en neto.
    lineasConIva: true,
    receptor: CONSUMIDOR_FINAL,
    totales: totalesDelCaso(items),
    detalles: detalles(items),
    // CÓMO SE MARCA UN DOCUMENTO DEL SET, Y POR QUÉ VAN LOS CUATRO CAMPOS.
    //
    // El archivo del set dice: "Debe referenciar el caso correspondiente a cada
    // boleta en el XML. Ejemplo: <CodRef> SET, <RazonRef> CASO-1". Se mandó
    // exactamente eso el 11-09-2026 y el SII contestó "El Documento no esta en
    // el envio" en los cinco casos, revisando el envío correcto (32151126), que
    // él mismo había aceptado con 5 boletas y cero reparos.
    //
    // O sea el archivo del set muestra solo los dos campos que cambian, y da
    // por sabido el andamiaje que usa la certificación de factura desde
    // siempre: `TpoDocRef=SET` con el número del caso en `FolioRef`. Se mandan
    // los cuatro porque los cuatro son válidos en el esquema de boleta
    // (`TpoDocRef` es ALFA de 3 y sin validación cuando es alfabético), así que
    // cubrirse no cuesta nada y una vuelta perdida son folios y tiempo.
    referencia: {
      tipoDocumento: 'SET',
      numero: caso,
      fecha,
      motivo: `CASO-${caso}`,
      codigoReferencia: 0,
      codigoTexto: 'SET',
      folioReferencia: null,
      tipoDteReferencia: null,
    },
  };
}

/** El sobre lleva los `<DTE>` sin su declaración de XML. */
export function sinDeclaracion(xml: string): string {
  return xml.replace(/^<\?xml[^?]*\?>\r?\n?/, '');
}
