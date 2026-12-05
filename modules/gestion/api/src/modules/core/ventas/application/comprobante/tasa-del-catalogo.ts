import { LineaVentaInput } from '../linea-venta.input';
import { TasaIvaDeProductoPort } from '../ports/tasa-iva-de-producto.port';

/**
 * EL IVA DE UN PRODUCTO DEL CATÁLOGO LO PONE EL CATÁLOGO (auditoría del front
 * 12-11-2026, S40 y S47).
 *
 * El servidor usaba la tasa que venía en cada renglón y dejaba marcar
 * cualquiera como "garantía de envase", que va sin IVA. Un cajero podía emitir
 * una boleta que declaraba exento un pisco de $5.000 que lleva IVA: el negocio
 * pagaba $798 menos de IVA y la multa era del dueño. Y la factura de una guía
 * de despacho declaraba 19 % también en los productos exentos, porque la
 * pantalla manda la tasa fija.
 *
 * Ahora, cuando el renglón trae un producto del catálogo, la tasa es la de su
 * ficha. Y un renglón con producto nunca es el casco: el casco se arma sin
 * producto, en la pantalla y en `agregar-con-envase`. Lo que viene sin
 * producto (el "Varios" a precio libre y el casco) queda como llega.
 *
 * Si el catálogo no contesta, la tasa queda como vino: la venta no se cae por
 * eso, igual que el costo del momento.
 */
export async function conLaTasaDelCatalogo(
  lineas: LineaVentaInput[],
  tasas?: TasaIvaDeProductoPort,
): Promise<LineaVentaInput[]> {
  const sinCascoConProducto = lineas.map((linea) =>
    tieneProducto(linea) && linea.garantiaEnvase === true ? { ...linea, garantiaEnvase: false } : linea,
  );
  const ids = sinCascoConProducto.filter(tieneProducto).map((linea) => linea.productoId as string);
  if (tasas === undefined || ids.length === 0) return sinCascoConProducto;

  let delCatalogo: Map<string, string>;
  try {
    delCatalogo = await tasas.tasasDe(ids);
  } catch {
    return sinCascoConProducto;
  }
  return sinCascoConProducto.map((linea) => {
    const tasa = tieneProducto(linea) ? delCatalogo.get(linea.productoId as string) : undefined;
    return tasa !== undefined && tasa !== linea.tasaIva ? { ...linea, tasaIva: tasa } : linea;
  });
}

function tieneProducto(linea: LineaVentaInput): boolean {
  return typeof linea.productoId === 'string' && linea.productoId !== '';
}
