import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { EventPublisher } from '@shared/application/event-publisher';
import { Producto } from '../../domain/entities/producto.entity';
import { CodigoProducto } from '../../domain/value-objects/codigo-producto.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { CodigoProductoDuplicadoException } from '../../catalogo.exceptions';
import { skuLibre } from './sku-libre';
import { exigirPrecioConfirmado } from './precio-confirmado';

export interface CrearProductoInput {
  nombre: string;
  precio: number;
  /** Código de IVA: '19' o '0'. */
  tasaIva: string;
  codigo?: string | null;
  unidad?: string;
  /** La marca, para la rotación. */
  marca?: string;
  /** La categoría ("Cervezas", "Confites"), texto libre. */
  categoria?: string;
  costo?: number | null;
  stockMinimo?: number;
  /** `true` si es bebida alcohólica (queda sujeta a la restricción horaria). */
  esAlcohol?: boolean;
  /** Lo arma la cocina: no lleva stock propio. */
  sePrepara?: boolean;
  /** El impuesto a las bebidas que paga, o nada. */
  codigoIla?: CodigoIla | null;
  /** El código propio del negocio, único en el negocio. */
  sku?: string | null;
  /** El precio no calza con el costo y quien lo escribió dijo que sí (ver `precio-fuera-de-rango`). */
  confirmarPrecio?: boolean;
}

export interface CrearProductoOutput {
  id: string;
}

export class CrearProductoUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CrearProductoInput): Promise<CrearProductoOutput> {
    const codigo = input.codigo ? CodigoProducto.crear(input.codigo) : null;
    if (codigo != null && (await this.productos.existeCodigo(codigo))) {
      // Quién lo tiene, y si está desactivado: casi siempre el que carga
      // mercadería quiere reactivar ese, no cargar una ficha nueva. (RN-03)
      const duenio = await this.productos.buscarPorCodigo(codigo);
      throw new CodigoProductoDuplicadoException(
        codigo.valor,
        duenio ? { nombre: duenio.nombre, activo: duenio.activo } : undefined,
      );
    }
    // Un producto nuevo no tiene precio de antes: solo se compara con el costo.
    exigirPrecioConfirmado({
      precioNuevo: input.precio,
      precioAnterior: null,
      costo: input.costo ?? null,
      exento: input.tasaIva === '0',
      confirmado: input.confirmarPrecio === true,
    });
    const sku = await skuLibre(this.productos, input.sku);
    const producto = Producto.crear({
      sku,
      nombre: input.nombre,
      precio: Money.desdePesos(input.precio),
      tasaIvaDefault: TasaIva.desdeCodigo(input.tasaIva),
      codigo,
      unidad: input.unidad,
      costo: input.costo != null ? Money.desdePesos(input.costo) : null,
      stockMinimo: input.stockMinimo,
      esAlcohol: input.esAlcohol,
      sePrepara: input.sePrepara,
      marca: input.marca ?? null,
      categoria: input.categoria ?? null,
      codigoIla: input.codigoIla ?? null,
    });
    await this.productos.guardar(producto);
    await this.publisher.publish(producto.pullDomainEvents());
    return { id: producto.id.toString() };
  }
}
