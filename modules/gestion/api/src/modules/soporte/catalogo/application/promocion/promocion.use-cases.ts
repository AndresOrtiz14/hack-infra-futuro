import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  mismaCategoria,
  Promocion,
  PromocionInvalidaException,
  TipoPromocion,
} from '../../domain/entities/promocion.entity';
import { PromocionRepository } from '../../domain/repositories/promocion.repository';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import {
  ClaveDeAdminIncorrectaException,
  ErrorDeCatalogo,
  ProductoNoEncontradoException,
  PromocionPideClaveException,
} from '../../catalogo.exceptions';
import { ConfirmacionDeAdminPort } from '../ports/confirmacion-de-admin.port';

export class PromocionNoEncontradaException extends ErrorDeCatalogo {
  readonly code = 'PROMOCION_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa promoción. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

export interface CrearPromocionInput {
  /** `null` en los combos y en las de una categoría. */
  productoId?: string | null;
  /** La categoría entera, en una promo por cantidad: "cualquier lata, 3 por $3.000". */
  categoria?: string | null;
  /** Los productos del combo, con cuántas unidades de cada uno. */
  items?: Array<{ productoId: string; cantidad: number }>;
  nombre: string;
  tipo: TipoPromocion;
  cantidad?: number | null;
  precio?: number | null;
  porcentaje?: number | null;
  /** 'YYYY-MM-DD', o ausente para "desde siempre". */
  desde?: string | null;
  hasta?: string | null;
  /** La de un administrador, si la promo rebaja más de la mitad (#29). */
  clave?: string | null;
}

/** Lo que contesta guardar o prender una promo: con cuánto rebaja y si pidió la clave, para la bitácora. */
export interface PromocionAutorizada {
  /** Lo que rebaja del precio de lista, en %, o `null` si no se sabe. */
  rebaja: number | null;
  /** `true` si rebaja más de la mitad y la autorizó la clave de un administrador. */
  conClave: boolean;
}

export class CrearPromocionUseCase {
  constructor(
    private readonly promociones: PromocionRepository,
    private readonly productos: ProductoRepository,
    private readonly identidad: ConfirmacionDeAdminPort,
  ) {}

  async execute(input: CrearPromocionInput): Promise<{ id: string } & PromocionAutorizada> {
    // Todos los productos involucrados tienen que existir: uno solo, o los del
    // combo. Una promo sobre un producto borrado no se aplicaría nunca y el
    // comerciante no tendría cómo darse cuenta.
    const ids =
      input.tipo === 'combo'
        ? (input.items ?? []).map((i) => i.productoId)
        : input.productoId == null
          ? []
          : [input.productoId];
    for (const id of ids) {
      if ((await this.productos.buscarPorId(UniqueEntityId.desde(id))) === null) {
        throw new ProductoNoEncontradoException(id);
      }
    }
    // Lo mismo con la categoría: una que ningún producto tiene (mal escrita, o
    // de productos ya apagados) no se aplicaría nunca.
    const categoria = input.categoria?.trim() || null;
    if (categoria !== null) {
      const activos = await this.productos.listarActivos();
      if (!activos.some((p) => mismaCategoria(p.categoria, categoria))) {
        throw new PromocionInvalidaException(
          `ningún producto activo está en la categoría "${categoria}"; revisa cómo está escrita en Productos`,
        );
      }
    }
    const promocion = Promocion.crear({
      ...input,
      desde: input.desde == null ? null : fechaDesdeIso(input.desde),
      hasta: input.hasta == null ? null : fechaDesdeIso(input.hasta),
    });
    const autorizada = await autorizarSiRegala(promocion, this.productos, this.identidad, input.clave);
    await this.promociones.guardar(promocion);
    return { id: promocion.id.toString(), ...autorizada };
  }
}

/**
 * UNA PROMO QUE REBAJA MÁS DE LA MITAD PIDE LA CLAVE DE UN ADMINISTRADOR (#29
 * de la lista del 29-11), al cargarla y al volver a prenderla: con el permiso
 * de Promociones cualquiera cargaba un 100% y regalaba el producto sin dejar
 * rastro. Las de todos los días (hasta la mitad) siguen como siempre. Lo
 * autorizado queda en la bitácora (`promocion.con-clave`, en el controller).
 */
async function autorizarSiRegala(
  promocion: Promocion,
  productos: ProductoRepository,
  identidad: ConfirmacionDeAdminPort,
  clave: string | null | undefined,
): Promise<PromocionAutorizada> {
  const precios = await preciosDeLista(promocion, productos);
  const rebaja = promocion.porcentajeQueRebaja(precios);
  if (!promocion.pideClave(precios)) {
    return { rebaja, conClave: false };
  }
  const tipeada = clave?.trim() ?? '';
  if (tipeada === '') {
    throw new PromocionPideClaveException(rebaja as number);
  }
  if (!(await identidad.confirmar(tipeada))) {
    throw new ClaveDeAdminIncorrectaException();
  }
  return { rebaja, conClave: true };
}

/** Los precios de góndola de lo que lleva la promo: sus productos, o el más caro de su categoría. */
async function preciosDeLista(
  promocion: Promocion,
  productos: ProductoRepository,
): Promise<{ de: (productoId: string) => number | null; masAltoDeLaCategoria: number | null }> {
  const ids = promocion.tipo === 'combo'
    ? promocion.items.map((i) => i.productoId.toString())
    : promocion.productoId === null ? [] : [promocion.productoId.toString()];
  const precioPorId = new Map<string, number>();
  for (const id of ids) {
    const producto = await productos.buscarPorId(UniqueEntityId.desde(id));
    if (producto !== null) precioPorId.set(id, producto.precio.pesos);
  }
  let masAltoDeLaCategoria: number | null = null;
  if (promocion.categoria !== null) {
    const delEstante = (await productos.listarActivos()).filter((p) => mismaCategoria(p.categoria, promocion.categoria));
    masAltoDeLaCategoria = delEstante.length === 0 ? null : Math.max(...delEstante.map((p) => p.precio.pesos));
  }
  return { de: (id) => precioPorId.get(id) ?? null, masAltoDeLaCategoria };
}

export interface PromocionListItem {
  id: string;
  /** `null` en los combos (son varios productos) y en las de una categoría. */
  productoId: string | null;
  /** La categoría entera de una promo por cantidad, o `null` si es de un producto. */
  categoria: string | null;
  /** Qué lleva el combo. Vacío en los otros tipos. */
  items: Array<{ productoId: string; cantidad: number }>;
  nombre: string;
  tipo: TipoPromocion;
  cantidad: number | null;
  precio: number | null;
  porcentaje: number | null;
  desde: string | null;
  hasta: string | null;
  activa: boolean;
  /** `true` si está corriendo AHORA: activa y dentro de fecha. */
  vigente: boolean;
}

export class ListarPromocionesUseCase {
  constructor(private readonly promociones: PromocionRepository) {}

  async execute(): Promise<PromocionListItem[]> {
    const ahora = new Date();
    return (await this.promociones.listar()).map((p) => ({
      id: p.id.toString(),
      productoId: p.productoId?.toString() ?? null,
      categoria: p.categoria,
      items: p.items.map((i) => ({ productoId: i.productoId.toString(), cantidad: i.cantidad })),
      nombre: p.nombre,
      tipo: p.tipo,
      cantidad: p.cantidad,
      precio: p.precio?.pesos ?? null,
      porcentaje: p.porcentaje,
      desde: p.desde === null ? null : p.desde.toLocaleDateString('en-CA'),
      hasta: p.hasta === null ? null : p.hasta.toLocaleDateString('en-CA'),
      activa: p.activa,
      vigente: p.vigenteEl(ahora),
    }));
  }

  /**
   * Solo las que corren AHORA, para el que vende.
   *
   * El mostrador necesita saber qué rebaja va a poner el servidor para cobrar lo
   * mismo que dice la boleta. La lista completa (las apagadas, las del año
   * pasado) es de quien administra las promociones; esta no le abre nada más.
   */
  async vigentes(): Promise<PromocionListItem[]> {
    return (await this.execute()).filter((p) => p.vigente);
  }
}

/**
 * Apagar y prender una promo en vez de borrarla.
 *
 * La del 18 vuelve el año que viene, y volver a cargarla entera para dos
 * semanas es trabajo que el comerciante no hace: termina dejándola prendida
 * todo el año y regalando plata sin darse cuenta.
 */
export class CambiarEstadoPromocionUseCase {
  constructor(
    private readonly promociones: PromocionRepository,
    private readonly productos: ProductoRepository,
    private readonly identidad: ConfirmacionDeAdminPort,
  ) {}

  async execute(input: {
    id: string;
    activa: boolean;
    clave?: string | null;
  }): Promise<{ nombre: string } & PromocionAutorizada> {
    const promocion = await this.promociones.buscarPorId(UniqueEntityId.desde(input.id));
    if (promocion === null) {
      throw new PromocionNoEncontradaException(input.id);
    }
    // Prender una que rebaja más de la mitad es lo mismo que cargarla: pide la
    // clave (#29). Apagarla nunca la pide.
    const autorizada: PromocionAutorizada =
      input.activa && !promocion.activa
        ? await autorizarSiRegala(promocion, this.productos, this.identidad, input.clave)
        : { rebaja: null, conClave: false };
    if (input.activa) promocion.activar();
    else promocion.desactivar();
    await this.promociones.guardar(promocion);
    return { nombre: promocion.nombre, ...autorizada };
  }
}

/**
 * BORRAR LA PROMO MAL CARGADA.
 *
 * Apagarla no alcanza: la que se escribió mal ("Llevando 3, $1.000" con el
 * precio de una) no vuelve nunca y se queda estorbando en la lista, donde hay
 * que leerla cada vez para no confundirla con la buena. Ninguna venta guarda
 * el id de la promo —el descuento queda escrito en la venta—, así que sacarla
 * no toca nada de lo ya vendido.
 */
export class BorrarPromocionUseCase {
  constructor(private readonly promociones: PromocionRepository) {}

  async execute(input: { id: string }): Promise<void> {
    const id = UniqueEntityId.desde(input.id);
    const promocion = await this.promociones.buscarPorId(id);
    if (promocion === null) {
      throw new PromocionNoEncontradaException(input.id);
    }
    await this.promociones.borrar(id);
  }
}

function fechaDesdeIso(iso: string): Date {
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}
