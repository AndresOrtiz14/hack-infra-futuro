import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Producto } from '../../domain/entities/producto.entity';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { CodigoProducto } from '../../domain/value-objects/codigo-producto.vo';
import type { DatosDePresentacion, Presentacion } from '../../domain/presentaciones';
import { CodigoProductoDuplicadoException, ProductoNoEncontradoException } from '../../catalogo.exceptions';

/** Una presentación como llega de la ficha o del mostrador. */
export interface PresentacionInput {
  /** El de una que ya tiene, para corregirla. Sin id, es nueva. */
  id?: string | null;
  nombre: string;
  /** Cuánto de la unidad base trae: 6 latas, 0,25 kg. */
  equivalencia: number;
  /** Lo que se cobra por una. `null` = precio base por la equivalencia. */
  precio?: number | null;
  /**
   * Su código de barras. Ausente no lo toca; `null` o vacío se lo saca. Los
   * otros códigos que trajo al juntar fichas se conservan.
   */
  codigo?: string | null;
  /** Todos sus códigos, cuando se quieren mandar enteros. Gana sobre `codigo`. */
  codigos?: string[];
  paraVender: boolean;
  paraComprar: boolean;
}

/** Lo que el listado devuelve de cada presentación. */
export interface PresentacionListItem {
  id: string;
  nombre: string;
  equivalencia: number;
  /** El precio cargado, o `null` si se cobra el precio base por lo que trae. */
  precio: number | null;
  /** Lo que de verdad se cobra por una: el cargado o la cuenta de la unidad base. */
  precioDeVenta: number;
  /** Su código de barras (el primero), o `null`. */
  codigo: string | null;
  codigos: string[];
  paraVender: boolean;
  paraComprar: boolean;
}

export function presentacionAListItem(producto: Producto, p: Presentacion): PresentacionListItem {
  return {
    id: p.id,
    nombre: p.nombre,
    equivalencia: p.equivalencia,
    precio: p.precio?.pesos ?? null,
    precioDeVenta: producto.precioDePresentacion(p),
    codigo: p.codigos[0]?.valor ?? null,
    codigos: p.codigos.map((c) => c.valor),
    paraVender: p.paraVender,
    paraComprar: p.paraComprar,
  };
}

/** Los códigos que quedan para esa presentación, según la convención de `PresentacionInput`. */
function codigosDe(input: PresentacionInput, anterior: Presentacion | undefined): CodigoProducto[] {
  if (input.codigos !== undefined) {
    return input.codigos.filter((c) => (c ?? '').trim() !== '').map((c) => CodigoProducto.crear(c));
  }
  const otros = anterior?.codigos.slice(1) ?? [];
  if (input.codigo === undefined) return anterior?.codigos ?? [];
  const principal = (input.codigo ?? '').trim();
  return principal === '' ? otros : [CodigoProducto.crear(principal), ...otros];
}

function datosDe(input: PresentacionInput, anterior: Presentacion | undefined): DatosDePresentacion {
  return {
    id: input.id ?? null,
    nombre: input.nombre,
    equivalencia: input.equivalencia,
    precio: input.precio === null || input.precio === undefined ? null : Money.desdePesos(input.precio),
    codigos: codigosDe(input, anterior),
    paraVender: input.paraVender,
    paraComprar: input.paraComprar,
  };
}

/**
 * Un código de presentación no se le roba a otro producto: dos fichas que
 * responden al mismo código rompen la pistola para las dos. Se dice cuál lo
 * tiene, igual que al sumar un código al producto.
 */
async function codigosLibres(productos: ProductoRepository, producto: Producto, codigos: CodigoProducto[]): Promise<void> {
  for (const codigo of codigos) {
    if (await productos.existeCodigo(codigo, producto.id)) {
      const duenio = await productos.buscarPorCodigo(codigo);
      throw new CodigoProductoDuplicadoException(
        codigo.valor,
        duenio === null ? undefined : { nombre: duenio.nombre, activo: duenio.activo },
      );
    }
  }
}

async function cargar(productos: ProductoRepository, id: string): Promise<Producto> {
  const producto = await productos.buscarPorId(UniqueEntityId.desde(id));
  if (producto === null) throw new ProductoNoEncontradoException(id);
  return producto;
}

/**
 * LA LISTA DE PRESENTACIONES DE LA FICHA, ENTERA.
 *
 * La ficha manda todas: las que traen id se corrigen, las nuevas se suman y las
 * que no vienen se sacan. Lista vacía = el producto se vende y se compra solo
 * en su unidad base.
 */
export class DefinirPresentacionesUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    /** Opcional: sin él los precios nuevos no llegan a la bitácora en el momento (sí por el buzón). */
    private readonly publisher?: EventPublisher,
  ) {}

  async execute(input: { id: string; presentaciones: PresentacionInput[] }): Promise<PresentacionListItem[]> {
    const producto = await cargar(this.productos, input.id);
    const datos = input.presentaciones.map((p) =>
      datosDe(p, p.id ? producto.presentacionConId(p.id) : undefined),
    );
    await codigosLibres(this.productos, producto, datos.flatMap((d) => d.codigos ?? []));
    producto.definirPresentaciones(datos);
    await this.productos.guardar(producto);
    await this.publisher?.publish(producto.pullDomainEvents());
    return producto.presentaciones.map((p) => presentacionAListItem(producto, p));
  }
}

/**
 * UNA PRESENTACIÓN MÁS, DESDE EL MOSTRADOR.
 *
 * La pistola lee un código que no existe y era el six-pack de una cerveza que
 * ya se vende suelta: en vez de cargar una ficha nueva (y partir el stock), se
 * le suma la presentación con ese código a la cerveza.
 */
export class AgregarPresentacionUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher?: EventPublisher,
  ) {}

  async execute(input: { id: string } & Omit<PresentacionInput, 'id'>): Promise<PresentacionListItem> {
    const producto = await cargar(this.productos, input.id);
    const datos = datosDe({ ...input, id: null }, undefined);
    await codigosLibres(this.productos, producto, datos.codigos ?? []);
    const nueva = producto.agregarPresentacion(datos);
    await this.productos.guardar(producto);
    await this.publisher?.publish(producto.pullDomainEvents());
    return presentacionAListItem(producto, nueva);
  }
}
