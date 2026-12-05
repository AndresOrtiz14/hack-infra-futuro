import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { EventPublisher } from '@shared/application/event-publisher';
import { CodigoProducto } from '../../domain/value-objects/codigo-producto.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { CodigoProductoDuplicadoException } from '../../catalogo.exceptions';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { skuLibre } from './sku-libre';
import { exigirPrecioConfirmado } from './precio-confirmado';

/**
 * Corrige un producto ya cargado, en UNA sola operación.
 *
 * Convención de los campos: ausente (`undefined`) es "no lo toques"; `null` en
 * `codigo` y `costo` es "déjalo sin definir". Sin esa distinción no había forma
 * de sacarle el código de barras a un producto mal cargado.
 *
 * POR QUÉ TODO JUNTO: antes cada campo tenía su endpoint y el front los llamaba
 * en paralelo. Si el nombre salía bien y el precio fallaba, el producto quedaba
 * a medio corregir, y como cada llamada lee-modifica-guarda el agregado
 * completo, dos que terminaban a la vez se pisaban el cambio entre ellas.
 */
export interface ActualizarProductoInput {
  id: string;
  nombre?: string;
  precio?: number;
  costo?: number | null;
  /** Código de barras o interno. `null` se lo saca. */
  codigo?: string | null;
  unidad?: string;
  /** La marca. `null` o vacío la saca. */
  marca?: string | null;
  /** La categoría. `null` o vacío la saca. */
  categoria?: string | null;
  /** '19' o '0'. Solo afecta a las ventas futuras: las emitidas guardan su tasa. */
  tasaIva?: string;
  /** El precio no calza y quien lo escribió dijo que sí (ver `precio-fuera-de-rango`). */
  confirmarPrecio?: boolean;
  stockMinimo?: number;
  /** `true` si es bebida alcohólica (queda sujeta a la restricción horaria). */
  esAlcohol?: boolean;
  sePrepara?: boolean;
  /** `null` lo saca: vuelve a venderse de a uno. */
  minimoDeVenta?: number | null;
  /** Dónde está guardado en el depósito. */
  ubicacion?: string | null;
  /** El impuesto a las bebidas que paga. `null` se lo saca. */
  codigoIla?: CodigoIla | null;
  /** El código propio del negocio. `null` o vacío se lo saca. */
  sku?: string | null;
}

export class ActualizarProductoUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: ActualizarProductoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto === null) {
      throw new ProductoNoEncontradoException(input.id);
    }

    // Las validaciones que necesitan ver a los OTROS productos van acá; las del
    // producto en sí las hace `corregir`, todas juntas antes de tocar nada.
    let codigo: CodigoProducto | null | undefined;
    if (input.codigo !== undefined) {
      codigo = input.codigo ? CodigoProducto.crear(input.codigo) : null;
      // Contra los OTROS: guardar sin tocar el código no puede fallar por
      // chocar consigo mismo (RN-03).
      if (codigo != null && (await this.productos.existeCodigo(codigo, producto.id))) {
        const duenio = await this.productos.buscarPorCodigo(codigo);
        throw new CodigoProductoDuplicadoException(
          codigo.valor,
          duenio ? { nombre: duenio.nombre, activo: duenio.activo } : undefined,
        );
      }
    }

    const sku = input.sku === undefined ? undefined : await skuLibre(this.productos, input.sku, producto.id);

    if (input.precio !== undefined) {
      // Con el costo y la tasa que va a quedar: si se corrigen en la misma
      // llamada, el margen se mide contra los nuevos.
      const costo = input.costo === undefined ? (producto.costo?.pesos ?? null) : input.costo;
      exigirPrecioConfirmado({
        precioNuevo: input.precio,
        precioAnterior: producto.precio.pesos,
        costo,
        exento: (input.tasaIva ?? producto.tasaIvaDefault.codigo) === '0',
        confirmado: input.confirmarPrecio === true,
      });
    }

    producto.corregir({
      sku,
      nombre: input.nombre,
      codigo,
      unidad: input.unidad,
      marca: input.marca,
      categoria: input.categoria,
      precio: input.precio !== undefined ? Money.desdePesos(input.precio) : undefined,
      costo:
        input.costo === undefined ? undefined : input.costo === null ? null : Money.desdePesos(input.costo),
      tasaIvaDefault: input.tasaIva !== undefined ? TasaIva.desdeCodigo(input.tasaIva) : undefined,
      stockMinimo: input.stockMinimo,
      esAlcohol: input.esAlcohol,
      sePrepara: input.sePrepara,
      minimoDeVenta: input.minimoDeVenta,
      ubicacion: input.ubicacion,
      codigoIla: input.codigoIla,
    });

    // Un solo guardado: o queda todo corregido, o no cambia nada.
    await this.productos.guardar(producto);
    await this.publisher.publish(producto.pullDomainEvents());
  }
}
