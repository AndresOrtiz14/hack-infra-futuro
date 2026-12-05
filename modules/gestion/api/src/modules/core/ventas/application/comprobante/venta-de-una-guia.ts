import { LineaVentaInput } from '../linea-venta.input';
import { GuiaDeOrigenPort, RenglonDeLaGuia } from '../ports/guia-de-origen.port';
import { LaGuiaYaTieneVentaException, VentaNoCalzaConLaGuiaException } from '../../ventas.exceptions';

export interface VentaDeUnaGuia {
  remitoOrigenId: string;
  clienteId: string;
  lineas?: LineaVentaInput[];
}

/**
 * LA VENTA QUE DICE VENIR DE UNA GUÍA SE REVISA CONTRA LA GUÍA (revisión del
 * 28-11-2026, #56 y #57).
 *
 * Esa venta no descuenta stock y cobra los precios de la guía, no los de la
 * lista. Por eso tiene que ser de verdad la factura de esa guía:
 *
 * - que la guía no tenga ya otra venta viva (#56): facturar son tres pasos, y
 *   si el último fallaba, el reintento sacaba una segunda factura al mismo
 *   cliente. El rechazo trae el id de la que ya existe, para retomarla;
 * - que la guía exista en este negocio y esté por facturar;
 * - que sea del mismo cliente;
 * - que los renglones calcen: el mismo producto, la misma cantidad y el precio
 *   de la guía, sin rebajas. El renglón que salió sin precio toma el que se le
 *   ponga al facturar (la guía puede salir sin valorizar). El orden no importa:
 *   la guía no guarda el orden de sus renglones.
 */
export async function revisarLaVentaDeLaGuia(guias: GuiaDeOrigenPort, venta: VentaDeUnaGuia): Promise<void> {
  const yaFacturada = await guias.ventaQueYaLaFactura(venta.remitoOrigenId);
  if (yaFacturada !== null) throw new LaGuiaYaTieneVentaException(yaFacturada);

  const guia = await guias.buscar(venta.remitoOrigenId);
  if (guia === null) throw new VentaNoCalzaConLaGuiaException('esa guía no existe en este negocio');
  if (guia.estado !== 'emitido') throw new VentaNoCalzaConLaGuiaException('esa guía no está por facturar');
  if (guia.clienteId !== venta.clienteId) throw new VentaNoCalzaConLaGuiaException('la guía es de otro cliente');
  if (!calzan(venta.lineas ?? [], guia.renglones)) {
    throw new VentaNoCalzaConLaGuiaException('los productos, las cantidades o los precios no son los de la guía');
  }
}

function calzan(lineas: LineaVentaInput[], renglones: RenglonDeLaGuia[]): boolean {
  if (lineas.length !== renglones.length) return false;
  const libres = [...renglones];
  // Primero los que tienen precio en la guía, y después los que salieron sin
  // valorizar: así uno sin precio no se queda con la línea de uno que sí tiene.
  const conPrecio = (l: LineaVentaInput) => (r: RenglonDeLaGuia) =>
    r.precioUnitarioBruto !== null && mismoRenglon(l, r) && l.precioUnitarioBruto === r.precioUnitarioBruto;
  const sinPrecio = (l: LineaVentaInput) => (r: RenglonDeLaGuia) => r.precioUnitarioBruto === null && mismoRenglon(l, r);
  const pendientes: LineaVentaInput[] = [];
  for (const linea of lineas) {
    if (!sinRebaja(linea)) return false;
    const i = libres.findIndex(conPrecio(linea));
    if (i === -1) pendientes.push(linea);
    else libres.splice(i, 1);
  }
  for (const linea of pendientes) {
    const i = libres.findIndex(sinPrecio(linea));
    if (i === -1) return false;
    libres.splice(i, 1);
  }
  return true;
}

function mismoRenglon(linea: LineaVentaInput, renglon: RenglonDeLaGuia): boolean {
  return (linea.productoId || null) === renglon.productoId && Math.abs(linea.cantidad - renglon.cantidad) < 1e-6;
}

function sinRebaja(linea: LineaVentaInput): boolean {
  return (linea.descuento ?? 0) === 0 && linea.garantiaEnvase !== true;
}
