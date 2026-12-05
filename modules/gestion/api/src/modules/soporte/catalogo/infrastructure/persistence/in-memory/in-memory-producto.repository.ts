import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { CodigoProducto } from '../../../domain/value-objects/codigo-producto.vo';
import { Producto } from '../../../domain/entities/producto.entity';
import { Money } from '@shared/domain/value-objects/money.vo';
import { decidirReversionDelCosto } from '../../../domain/reversion-del-costo';
import {
  CuantosHayEnLaLista,
  FiltroDeLaLista,
  ProductoRepository,
  ResultadoCostoDeCompra,
  ResultadoReversionDelCosto,
} from '../../../domain/repositories/producto.repository';
import {
  calzaConLaBusqueda,
  camposDelProducto,
  llaveDeCategoria,
} from '../../../domain/busqueda-de-productos';
import { compararPorColumna, dentroDeLosRangos, type ProductoDeLaLista } from '../../../domain/columnas-de-la-lista';

/** Lo que mira la lista para ordenar y filtrar por columna. */
const paraLaLista = (p: Producto): ProductoDeLaLista => ({
  id: p.id.toString(),
  nombre: p.nombre,
  codigo: p.codigo?.valor ?? null,
  categoria: p.categoria,
  precio: p.precio.pesos,
  costo: p.costo?.pesos ?? null,
  exento: p.tasaIvaDefault.esExenta(),
});

/**
 * Implementación en memoria de `ProductoRepository`. `existeCodigo` sostiene la
 * unicidad del código por tenant (RN-03), que valida el caso de uso.
 */
export class InMemoryProductoRepository
  extends InMemoryRepository<Producto>
  implements ProductoRepository
{
  /** Espejo del único parcial del historial de costos por (tenant, referencia). */
  private readonly ponderacionesAplicadas = new Set<string>();

  async buscarPorCodigo(codigo: CodigoProducto): Promise<Producto | null> {
    const formas = codigo.formas;
    return (
      this.todos().find((p) => p.codigo != null && p.codigo.valor === codigo.valor) ??
      this.todos().find((p) => p.codigo != null && formas.includes(p.codigo.valor)) ??
      // Los alternativos y los de sus presentaciones, como el adapter real.
      this.todos().find((p) =>
        [...p.codigosAlternativos, ...p.codigosDePresentaciones].some((c) => formas.includes(c.valor)),
      ) ??
      null
    );
  }

  async guardarJuntos(productos: Producto[]): Promise<void> {
    for (const producto of productos) await this.guardar(producto);
  }

  buscarPorSku(sku: string): Promise<Producto | null> {
    const limpio = sku.trim().toUpperCase();
    return Promise.resolve(this.todos().find((p) => p.sku !== null && p.sku === limpio) ?? null);
  }

  /**
   * Mismo contrato que el adapter real, incluida la marca: en memoria no hay
   * concurrencia que romper, pero la idempotencia del reintento sí se prueba
   * acá y tiene que comportarse igual.
   */
  async aplicarCostoDeCompraAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (producto: Producto) => void,
    _origen?: unknown,
  ): Promise<ResultadoCostoDeCompra> {
    const producto = await this.buscarPorId(productoId);
    if (producto === null) return 'producto-no-encontrado';
    if (referenciaId !== null && this.ponderacionesAplicadas.has(referenciaId)) {
      return 'ya-aplicado';
    }
    const costoAnterior = producto.costo?.pesos ?? null;
    aplicar(producto);
    producto.pullDomainEvents(); // el historial es de la transacción, no del handler
    const costoNuevo = producto.costo?.pesos ?? null;
    const hayCambio = costoNuevo !== null && costoNuevo !== costoAnterior;
    // La marca se deja IGUAL aunque el costo no se haya movido — ver el
    // contrato del puerto. Si no, la reentrega tardía de una compra al mismo
    // precio repondera contra un costo que otra compra ya cambió.
    if (!hayCambio && (referenciaId === null || costoNuevo === null)) return 'sin-cambio';
    if (hayCambio) await this.guardar(producto);
    if (referenciaId !== null) {
      this.ponderacionesAplicadas.add(referenciaId);
    }
    if (hayCambio) this.cambiosDeCosto.set(productoId.toString(), (this.cambiosDeCosto.get(productoId.toString()) ?? 0) + 1);
    if (referenciaId !== null && costoNuevo !== null) {
      this.aportes.set(referenciaId, {
        productoId: productoId.toString(),
        costoAnterior,
        costoNuevo,
        sinCambio: !hayCambio,
        cambiosHastaAca: this.cambiosDeCosto.get(productoId.toString()) ?? 0,
      });
    }
    return hayCambio ? 'aplicado' : 'sin-cambio';
  }

  /** Mismo contrato que el adapter real, con el historial simulado en memoria. */
  async revertirCostoDeCompraAtomico(referenciaCompra: string): Promise<ResultadoReversionDelCosto> {
    const aporte = this.aportes.get(referenciaCompra);
    if (aporte === undefined) return { estado: 'sin-aporte' };
    if (this.reversiones.has(referenciaCompra)) return { estado: 'ya-revertido' };
    const producto = await this.buscarPorId(UniqueEntityId.desde(aporte.productoId));
    if (producto === null) return { estado: 'sin-aporte' };
    const costoActual = producto.costo?.pesos ?? null;
    const decision = decidirReversionDelCosto({
      costoActual,
      aporte,
      huboCambiosDespues: (this.cambiosDeCosto.get(aporte.productoId) ?? 0) > aporte.cambiosHastaAca,
    });
    if (!decision.revertir) return { estado: 'no-se-puede', productoId: aporte.productoId, motivo: decision.motivo };
    producto.actualizarCosto(Money.desdePesos(decision.costo), 'anulacion');
    producto.pullDomainEvents();
    await this.guardar(producto);
    this.reversiones.add(referenciaCompra);
    this.cambiosDeCosto.set(aporte.productoId, (this.cambiosDeCosto.get(aporte.productoId) ?? 0) + 1);
    return { estado: 'revertido', productoId: aporte.productoId, costoAnterior: costoActual ?? 0, costoNuevo: decision.costo };
  }

  /** Cuántas veces cambió el costo de cada producto por compra (espejo del historial). */
  private readonly cambiosDeCosto = new Map<string, number>();
  private readonly aportes = new Map<
    string,
    { productoId: string; costoAnterior: number | null; costoNuevo: number; sinCambio: boolean; cambiosHastaAca: number }
  >();
  private readonly reversiones = new Set<string>();

  async listarActivos(): Promise<Producto[]> {
    return this.todos().filter((p) => p.activo);
  }

  async listarTodos(): Promise<Producto[]> {
    return this.todos();
  }

  async existeCodigo(codigo: CodigoProducto, exceptoId?: UniqueEntityId): Promise<boolean> {
    const otro = await this.buscarPorCodigo(codigo);
    if (otro == null) return false;
    return exceptoId === undefined || !otro.id.equals(exceptoId);
  }

  contarParaLaLista(filtro: FiltroDeLaLista): Promise<CuantosHayEnLaLista> {
    const todos = this.todos();
    return Promise.resolve({
      activos: todos.filter((p) => p.activo).length,
      inactivos: todos.filter((p) => !p.activo).length,
      calzan: this.deLaLista(filtro).length,
    });
  }

  paginaDeLaLista(filtro: FiltroDeLaLista, desde: number, cuantos: number): Promise<Producto[]> {
    return Promise.resolve(this.deLaLista(filtro).slice(desde, desde + cuantos));
  }

  categoriasEscritas(): Promise<Array<{ texto: string; productos: number }>> {
    const veces = new Map<string, number>();
    for (const p of this.todos()) {
      const texto = (p.categoria ?? '').trim();
      if (texto !== '') veces.set(texto, (veces.get(texto) ?? 0) + 1);
    }
    return Promise.resolve([...veces.entries()].map(([texto, productos]) => ({ texto, productos })));
  }

  buscarPorIds(ids: UniqueEntityId[]): Promise<Producto[]> {
    const porId = new Map(this.todos().map((p) => [p.id.toString(), p]));
    return Promise.resolve(
      ids.map((id) => porId.get(id.toString())).filter((p): p is Producto => p !== undefined),
    );
  }

  /** La regla de `domain/busqueda-de-productos.ts`, la misma que el adapter real hace en SQL. */
  private deLaLista(filtro: FiltroDeLaLista): Producto[] {
    return this.todos()
      .filter((p) => p.activo === (filtro.estado === 'activos'))
      .filter((p) => filtro.categoria === null || llaveDeCategoria(p.categoria) === filtro.categoria)
      .filter((p) => calzaConLaBusqueda(camposDelProducto(p), filtro.palabras))
      .filter((p) => dentroDeLosRangos(paraLaLista(p), filtro.rangos ?? []))
      .sort((a, b) => compararPorColumna(filtro.orden ?? null)(paraLaLista(a), paraLaLista(b)));
  }
}
