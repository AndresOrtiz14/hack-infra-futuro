import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { CodigoProducto } from '../../domain/value-objects/codigo-producto.vo';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { CodigoProductoDuplicadoException } from '../../catalogo.exceptions';

/**
 * Sumar otro código de barras a un producto que ya existe.
 *
 * Es lo que hace el cajero cuando la pistola no encuentra el envase nuevo de
 * algo que el almacén ya vende. Sin esto, la salida era dar de alta el producto
 * de nuevo, y ahí la misma mercadería quedaba en dos fichas con el stock
 * partido: ninguna de las dos decía la verdad y la reposición se calculaba mal.
 */
export class AgregarCodigoProductoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: { id: string; codigo: string }): Promise<void> {
    const id = UniqueEntityId.desde(input.id);
    const producto = await this.productos.buscarPorId(id);
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    const codigo = CodigoProducto.crear(input.codigo);
    // Si el código ya es de OTRO producto, no se lo puede robar: dos fichas que
    // responden al mismo código rompen la búsqueda por lector para las dos. Se
    // dice CUÁL lo tiene, porque el dueño suele estar desactivado y el cajero
    // se queda buscándolo en una lista donde no aparece.
    if (await this.productos.existeCodigo(codigo, id)) {
      const duenio = await this.productos.buscarPorCodigo(codigo);
      throw new CodigoProductoDuplicadoException(
        codigo.valor,
        duenio === null ? undefined : { nombre: duenio.nombre, activo: duenio.activo },
      );
    }
    producto.agregarCodigo(codigo);
    await this.productos.guardar(producto);
  }
}

/** Saca un código de un producto: se lo pusieron al que no era. */
export class QuitarCodigoProductoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: { id: string; codigo: string }): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.quitarCodigo(CodigoProducto.crear(input.codigo));
    await this.productos.guardar(producto);
  }
}
