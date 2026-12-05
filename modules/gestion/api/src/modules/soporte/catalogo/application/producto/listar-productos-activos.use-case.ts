import type { Producto } from '../../domain/entities/producto.entity';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { presentacionAListItem, type PresentacionListItem } from './presentaciones.use-cases';

export interface ProductoListItem {
  id: string;
  nombre: string;
  codigo: string | null;
  /**
   * Los OTROS códigos de barra del mismo producto.
   *
   * Viaja en el listado porque el punto de venta resuelve el escaneo contra lo
   * que ya tiene en pantalla: sin esto, el envase nuevo no lo encontraría
   * aunque el producto lo tenga cargado.
   */
  codigosAlternativos: string[];
  /** La marca, para agrupar y para la rotación. `null` si no se cargó. */
  marca: string | null;
  /** La categoría ("Cervezas", "Confites"). `null` si no se cargó. */
  categoria: string | null;
  precio: number;
  /** Costo en CLP; null si no está definido. Alimenta el margen en la UI. */
  costo: number | null;
  /** Código de tasa de IVA del producto: '19' o '0' (exento). Lo necesita el POS. */
  tasaIva: string;
  /**
   * Unidad en que se vende: 'un', 'kg', 'lt'... El catálogo ya la guardaba pero
   * no la devolvía, así que el POS no tenía cómo saber qué se vende por peso y
   * cobraba todo por unidad entera. Vacío se normaliza a 'un'.
   */
  unidad: string;
  /**
   * Umbral de alerta de stock (RN-07). Se devuelve para poder EDITARLO: el
   * formulario lo pedía al crear el producto y después no había forma de verlo
   * ni corregirlo.
   */
  stockMinimo: number;
  activo: boolean;
  /**
   * Cómo se COMPRA, cuando se compra distinto de como se vende ("Saco de 25
   * kg"). Viaja en el listado porque la pantalla de stock lo necesita para
   * ofrecer cargar en bultos sin una llamada extra por producto.
   */
  presentacion: string | null;
  unidadesPorBulto: number | null;
  /** `true` si es bebida alcohólica: el POS lo usa para avisar antes de cobrar. */
  esAlcohol: boolean;
  /** Lo arma la cocina: no lleva stock propio. */
  sePrepara: boolean;
  /** Pack de venta: cuántas unidades lleva el cliente y a qué precio. */
  unidadesPorPack: number | null;
  precioPack: number | null;
  /** Lo que se cobra por el envase si el cliente no trae uno vacío. */
  depositoEnvase: number | null;
  /** La segunda forma de venderlo ("unidad"), o null si se vende de una sola. */
  unidadAlternativa: string | null;
  precioUnidadAlternativa: number | null;
  /** Cuánto de la unidad base entra en una alternativa (una palta = 0,25 kg). */
  equivalenciaUnidadAlternativa: number | null;
  /** La lista mayorista: desde tantas unidades, tanto el precio. */
  escalonesDePrecio: Array<{ desde: number; precio: number }>;
  /** Lo mínimo que se puede llevar; null = de a uno. */
  minimoDeVenta: number | null;
  /** El pasillo o el rack donde está guardado. */
  ubicacion: string | null;
  /**
   * El impuesto a las bebidas que paga ('24', '25', '26', '27', '271'), o null.
   * Lo usa la compra a mano para sumarlo al costo, y la factura del XML para
   * proponerlo cuando el proveedor lo cobra y la ficha no lo tiene.
   */
  codigoIla: string | null;
  /** El código propio del negocio ("CR-470"), aparte del de barras. `null` si no tiene. */
  sku: string | null;
  /**
   * La lata, el six-pack y la caja: las presentaciones del producto, con su
   * código de barras. Viajan en el listado por la misma razón que los códigos
   * alternativos: el mostrador resuelve el escaneo contra lo que ya tiene en
   * pantalla. Vacía = se vende y se compra solo en su unidad.
   */
  presentaciones: PresentacionListItem[];
}

export class ListarProductosActivosUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  /** Por defecto lista solo activos; con `incluirInactivos` trae el catálogo completo. */
  async execute(opts?: { incluirInactivos?: boolean }): Promise<ProductoListItem[]> {
    const productos = opts?.incluirInactivos
      ? await this.productos.listarTodos()
      : await this.productos.listarActivos();
    return productos.map(productoAListItem);
  }
}

/**
 * Un producto como viaja en las listas. Uno solo para la lista entera, la
 * paginada y la ficha suelta: si cada una armara el suyo, tarde o temprano el
 * mostrador y la pantalla Productos dirían cosas distintas del mismo producto.
 */
export function productoAListItem(p: Producto): ProductoListItem {
  return {
    id: p.id.toString(),
    nombre: p.nombre,
    codigo: p.codigo ? p.codigo.valor : null,
    codigosAlternativos: p.codigosAlternativos.map((c) => c.valor),
    marca: p.marca,
    categoria: p.categoria,
    precio: p.precio.pesos,
    costo: p.costo ? p.costo.pesos : null,
    tasaIva: p.tasaIvaDefault.codigo,
    // Los productos anteriores tienen unidad '' (default de la columna): se
    // normaliza acá para que el front nunca reciba vacío.
    unidad: (p.unidad ?? '').trim() || 'un',
    stockMinimo: p.stockMinimo,
    activo: p.activo,
    presentacion: p.presentacion,
    unidadesPorBulto: p.unidadesPorBulto,
    esAlcohol: p.esAlcohol,
    sePrepara: p.sePrepara,
    unidadesPorPack: p.unidadesPorPack,
    precioPack: p.precioPack?.pesos ?? null,
    depositoEnvase: p.depositoEnvase?.pesos ?? null,
    unidadAlternativa: p.unidadAlternativa,
    precioUnidadAlternativa: p.precioUnidadAlternativa?.pesos ?? null,
    equivalenciaUnidadAlternativa: p.equivalenciaUnidadAlternativa,
    escalonesDePrecio: p.escalonesDePrecio.map((e) => ({ desde: e.desde, precio: e.precio.pesos })),
    minimoDeVenta: p.minimoDeVenta,
    ubicacion: p.ubicacion,
    codigoIla: p.codigoIla,
    sku: p.sku,
    presentaciones: p.presentaciones.map((presentacion) => presentacionAListItem(p, presentacion)),
  };
}
