import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { diaChileno } from '@shared/domain/dia-chileno';
import { ErrorDeCatalogo } from '../../catalogo.exceptions';

/**
 * DESDE CUÁNTO DESCUENTO UNA PROMO PIDE LA CLAVE DE UN ADMINISTRADOR (#29 de la
 * lista del 29-11): más de la mitad del precio de lista. Bajo eso es una oferta
 * de todos los días; sobre eso es casi regalar.
 */
export const REBAJA_QUE_PIDE_CLAVE = 50;

export class PromocionInvalidaException extends ErrorDeCatalogo {
  readonly code = 'PROMOCION_INVALIDA';

  constructor(motivo: string) {
    super(`La promoción no se puede guardar: ${motivo}.`);
  }
}

/**
 * `llevando` es la del cartel: "llevando 3, $1.000".
 * `porcentaje` es la del otro cartel: "20% off en toda la línea".
 */
/**
 * `llevando` es la del cartel: "llevando 3, $1.000".
 * `porcentaje` es la del otro cartel: "20% off en toda la línea".
 * `combo` cruza productos DISTINTOS: "6 cervezas y el hielo, $12.000". Es la
 * forma de vender de la botillería y no se puede armar con las otras dos,
 * porque ninguna sabe mirar más de un producto a la vez.
 */
export type TipoPromocion = 'llevando' | 'porcentaje' | 'combo';

/** Un producto del combo y cuántas unidades suyas hacen falta. */
export interface ItemDeCombo {
  productoId: UniqueEntityId;
  cantidad: number;
}

export interface PromocionProps {
  /** El producto en promoción. `null` en los combos (son varios) y en las de una categoría. */
  productoId: UniqueEntityId | null;
  /**
   * LA CATEGORÍA ENTERA, en vez de un producto (24-10-2026): "cualquier lata,
   * 3 por $3.000" suma latas DISTINTAS de esa categoría. Solo en `llevando`.
   * `null` (y ausente en las de antes) = la promo es de un producto.
   */
  categoria?: string | null;
  /** Qué lleva el combo. Vacío en los otros dos tipos. */
  items: ItemDeCombo[];
  nombre: string;
  tipo: TipoPromocion;
  /** Cuántas unidades hay que llevar. Solo en `llevando`. */
  cantidad: number | null;
  /** Lo que se paga por ESAS unidades, en total. Solo en `llevando`. */
  precio: Money | null;
  /** Cuánto se rebaja, de 1 a 100. Solo en `porcentaje`. */
  porcentaje: number | null;
  /** `null` = desde siempre / para siempre. */
  desde: Date | null;
  hasta: Date | null;
  activa: boolean;
}

/**
 * "LLEVANDO 3, $1.000".
 *
 * Es con lo que el almacén de barrio le compite al minimarket, y hasta acá el
 * sistema no la tenía: la única forma era que el cajero tipeara el descuento a
 * mano en cada venta. Eso falla de las dos maneras: se olvida —y el cliente
 * paga de más, se va enojado y no vuelve— o se equivoca de monto y el negocio
 * regala plata sin enterarse. Ninguna de las dos se ve en ningún reporte.
 *
 * La promo se define UNA vez y el punto de venta la aplica solo.
 *
 * POR QUÉ EL DESCUENTO Y NO OTRO PRECIO: el documento tiene que declarar el
 * precio de lista y la rebaja por separado, que es como el SII espera ver una
 * oferta y como el cliente entiende el ticket ("valía $1.200, pagaste $1.000").
 * Cambiar el precio unitario escondería la promo y haría imposible saber cuánto
 * se resignó por ofertas en el mes.
 */
export class Promocion extends AggregateRoot<PromocionProps> {
  private constructor(props: PromocionProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: {
    /** `null` en los combos y en las de una categoría. */
    productoId?: string | null;
    /** La categoría entera, en una `llevando`: "cualquier lata, 3 por $3.000". */
    categoria?: string | null;
    /** Los productos del combo, con cuántas unidades de cada uno. */
    items?: Array<{ productoId: string; cantidad: number }>;
    nombre: string;
    tipo: TipoPromocion;
    cantidad?: number | null;
    precio?: number | null;
    porcentaje?: number | null;
    desde?: Date | null;
    hasta?: Date | null;
  }): Promocion {
    const nombre = datos.nombre.trim();
    if (nombre === '') {
      throw new PromocionInvalidaException('necesita un nombre, que es lo que ve el cliente');
    }
    const categoria = datos.categoria?.trim() || null;
    if (categoria !== null && datos.tipo !== 'llevando') {
      throw new PromocionInvalidaException(
        'por categoría solo va la promo por cantidad ("cualquier lata, 3 por $3.000")',
      );
    }
    if (categoria !== null && datos.productoId != null) {
      throw new PromocionInvalidaException('es de un producto o de una categoría entera, no de las dos');
    }
    if (datos.tipo === 'llevando') {
      if (!Number.isInteger(datos.cantidad) || (datos.cantidad as number) < 2) {
        throw new PromocionInvalidaException(
          'una promo por cantidad empieza en 2 unidades; con 1 no es una promo, es el precio',
        );
      }
      if (datos.precio == null || datos.precio <= 0) {
        throw new PromocionInvalidaException('falta cuánto se paga por esas unidades');
      }
    }
    if (datos.tipo === 'porcentaje') {
      const p = datos.porcentaje;
      if (p == null || p <= 0 || p > 100) {
        throw new PromocionInvalidaException('el porcentaje va entre 1 y 100');
      }
    }
    if (datos.tipo === 'combo') {
      const items = datos.items ?? [];
      if (items.length < 2) {
        throw new PromocionInvalidaException(
          'un combo cruza al menos dos productos distintos; con uno solo es una promo por cantidad',
        );
      }
      if (items.some((i) => !Number.isInteger(i.cantidad) || i.cantidad < 1)) {
        throw new PromocionInvalidaException('cada producto del combo lleva al menos una unidad');
      }
      if (new Set(items.map((i) => i.productoId)).size !== items.length) {
        throw new PromocionInvalidaException('un producto no puede ir dos veces en el mismo combo');
      }
      if (datos.precio == null || datos.precio <= 0) {
        throw new PromocionInvalidaException('falta cuánto sale el combo');
      }
    } else if (datos.productoId == null && categoria === null) {
      throw new PromocionInvalidaException('falta a qué producto o a qué categoría se le aplica');
    }
    if (datos.desde != null && datos.hasta != null && datos.desde > datos.hasta) {
      throw new PromocionInvalidaException('la fecha de inicio es posterior a la de término');
    }
    return new Promocion({
      productoId: datos.productoId == null ? null : UniqueEntityId.desde(datos.productoId),
      categoria,
      items:
        datos.tipo === 'combo'
          ? (datos.items ?? []).map((i) => ({
              productoId: UniqueEntityId.desde(i.productoId),
              cantidad: i.cantidad,
            }))
          : [],
      nombre,
      tipo: datos.tipo,
      cantidad: datos.tipo === 'llevando' ? (datos.cantidad as number) : null,
      precio:
        datos.tipo === 'llevando' || datos.tipo === 'combo'
          ? Money.desdePesos(datos.precio as number)
          : null,
      porcentaje: datos.tipo === 'porcentaje' ? (datos.porcentaje as number) : null,
      desde: datos.desde ?? null,
      hasta: datos.hasta ?? null,
      activa: true,
    });
  }

  static desdePersistencia(props: PromocionProps, id: UniqueEntityId): Promocion {
    return new Promocion(props, id);
  }

  get productoId(): UniqueEntityId | null {
    return this.props.productoId;
  }

  /** La categoría entera de una promo por cantidad, o `null` si es de un producto. */
  get categoria(): string | null {
    return this.props.categoria ?? null;
  }

  /** Qué lleva el combo. Vacío si no es un combo. */
  get items(): readonly ItemDeCombo[] {
    return this.props.items;
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get tipo(): TipoPromocion {
    return this.props.tipo;
  }

  get cantidad(): number | null {
    return this.props.cantidad;
  }

  get precio(): Money | null {
    return this.props.precio;
  }

  get porcentaje(): number | null {
    return this.props.porcentaje;
  }

  get desde(): Date | null {
    return this.props.desde;
  }

  get hasta(): Date | null {
    return this.props.hasta;
  }

  get activa(): boolean {
    return this.props.activa;
  }

  /**
   * CUÁNTO DEL PRECIO DE LISTA REGALA, en porcentaje (#29 de la lista del
   * 29-11). Una promo que rebaja más de la mitad pide la clave de un
   * administrador (`REBAJA_QUE_PIDE_CLAVE`): con el permiso de Promociones
   * cualquiera cargaba un 100% y regalaba el producto sin dejar rastro.
   *
   * - Porcentaje: el porcentaje.
   * - Llevando N de un producto: lo que se deja de cobrar de N unidades.
   * - Llevando N de una categoría: con el producto más caro del estante, que es
   *   el que más rebaja (la promo mete primero los más caros).
   * - Combo: lo que se deja de cobrar de lo que lleva.
   *
   * `null` si falta un precio para saberlo (un producto que ya no está).
   */
  porcentajeQueRebaja(precios: { de: (productoId: string) => number | null; masAltoDeLaCategoria?: number | null }): number | null {
    if (this.props.tipo === 'porcentaje') return this.props.porcentaje;
    const precioDeLaPromo = (this.props.precio as Money).pesos;
    let deLista: number | null;
    if (this.props.tipo === 'combo') {
      deLista = 0;
      for (const item of this.props.items) {
        const unitario = precios.de(item.productoId.toString());
        if (unitario === null) return null;
        deLista += unitario * item.cantidad;
      }
    } else {
      const unitario = this.categoria !== null
        ? (precios.masAltoDeLaCategoria ?? null)
        : this.props.productoId === null
          ? null
          : precios.de(this.props.productoId.toString());
      deLista = unitario === null ? null : unitario * (this.props.cantidad as number);
    }
    if (deLista === null || deLista <= 0) return null;
    return Math.max(0, Math.round(((deLista - precioDeLaPromo) / deLista) * 100));
  }

  /** ¿Rebaja más de la mitad del precio? Entonces pide la clave de un administrador. */
  pideClave(precios: Parameters<Promocion['porcentajeQueRebaja']>[0]): boolean {
    const rebaja = this.porcentajeQueRebaja(precios);
    return rebaja !== null && rebaja > REBAJA_QUE_PIDE_CLAVE;
  }

  activar(): void {
    this.props.activa = true;
  }

  desactivar(): void {
    this.props.activa = false;
  }

  /**
   * ¿Está corriendo hoy?
   *
   * La vigencia se compara por DÍA y no por instante: una promo que va "hasta el
   * domingo" tiene que valer todo el domingo, y guardada como las 00:00 del
   * domingo dejaba de aplicar justo el día que el cartel decía que valía.
   *
   * Y EL DÍA ES EL CHILENO, no el del reloj del servidor. Con la fecha local
   * del servidor, uno en UTC ya está en el lunes a las 21:00 del domingo de
   * Chile, y la promo "hasta el domingo" dejaba de cobrarse las últimas horas
   * del domingo. Hoy producción corre en hora de Chile, así que no fallaba;
   * esto la deja a salvo de que eso cambie.
   */
  vigenteEl(momento: Date): boolean {
    if (!this.props.activa) return false;
    const hoy = diaChileno(momento);
    if (this.props.desde !== null && hoy < diaCalendario(this.props.desde)) return false;
    if (this.props.hasta !== null && hoy > diaCalendario(this.props.hasta)) return false;
    return true;
  }

  /**
   * CUÁNTO SE REBAJA por llevar esa cantidad, en pesos de la línea completa.
   *
   * En "llevando 3, $1.000" con 7 unidades a $400: entran DOS grupos de 3
   * (pagan $2.000 en vez de $2.400) y la unidad suelta que sobra se paga al
   * precio normal. Es como lo cobra el almacén de verdad, y es lo que el
   * cliente espera cuando lleva 7.
   *
   * Nunca devuelve más que el valor de la línea ni un número negativo: una
   * promo mal cargada puede regalar mercadería, pero no puede hacer que el
   * negocio le pague al cliente.
   */
  descuentoPara(cantidad: number, precioUnitario: Money | number): number {
    if (cantidad <= 0) return 0;
    // Un número puede traer decimales: el six-pack que no divide exacto vale
    // $998,33 la lata (ver `precioRealPorUnidad` en ventas).
    const unitario = typeof precioUnitario === 'number' ? precioUnitario : precioUnitario.pesos;
    const valorDeLaLinea = Math.round(unitario * cantidad);
    let descuento = 0;

    if (this.props.tipo === 'llevando') {
      const porGrupo = this.props.cantidad as number;
      const precioDelGrupo = (this.props.precio as Money).pesos;
      // Solo los grupos COMPLETOS: llevar 2 de una promo de 3 no da nada, que
      // es exactamente lo que dice el cartel.
      const grupos = Math.floor(cantidad / porGrupo);
      if (grupos === 0) return 0;
      const sinPromo = Math.round(unitario * porGrupo * grupos);
      descuento = sinPromo - precioDelGrupo * grupos;
    } else {
      descuento = Math.round((valorDeLaLinea * (this.props.porcentaje as number)) / 100);
    }

    return Math.max(0, Math.min(descuento, valorDeLaLinea));
  }

  /**
   * "CUALQUIER LATA, 3 POR $3.000": la rebaja de una promo por cantidad de UNA
   * CATEGORÍA, sumando productos distintos de esa categoría (24-10-2026).
   *
   * Se juntan todas las unidades de la categoría y entran los grupos completos
   * (con 7 latas y "3 por", dos grupos; la séptima va a precio normal). Si las
   * latas no valen todas lo mismo, a los grupos entran PRIMERO LAS MÁS CARAS:
   * es la cuenta que le conviene al cliente y la que espera cuando lee el
   * cartel ("cualquier lata"), y nunca hace que pague más que sin la promo.
   *
   * Devuelve cuánto se rebaja de cada línea (por su posición en `lineas`), a
   * prorrata de lo que cada línea puso en los grupos: así ninguna línea queda
   * con más rebaja que su propio valor. Sin rebaja (o una promo que sale más
   * cara que suelto) devuelve todo en cero.
   */
  descuentosDeCategoria(lineas: ReadonlyArray<{ cantidad: number; precioUnitario: number }>): number[] {
    if (this.props.tipo !== 'llevando' || this.categoria === null) return lineas.map(() => 0);
    return this.repartirGruposCompletos(lineas);
  }

  /**
   * LA PROMO DE UN PRODUCTO SOBRE TODOS SUS RENGLONES (#28 de la lista del
   * 29-11). "Llevando 12, $X" mira las unidades del producto en la cuenta
   * entera, no renglón por renglón: dos six-packs son dos renglones de 6, y
   * pesar dos veces el mismo queso son dos renglones, pero el cliente lleva lo
   * que lleva. Se juntan igual que en las de una categoría (entran los grupos
   * completos, las más caras primero) y la rebaja se reparte entre los
   * renglones. El porcentaje va renglón por renglón: da lo mismo juntarlos.
   *
   * Con un solo renglón da exactamente lo mismo que `descuentoPara`.
   */
  descuentosDelProducto(lineas: ReadonlyArray<{ cantidad: number; precioUnitario: number }>): number[] {
    if (this.props.tipo === 'combo') return lineas.map(() => 0);
    if (this.props.tipo === 'porcentaje') return lineas.map((l) => this.descuentoPara(l.cantidad, l.precioUnitario));
    return this.repartirGruposCompletos(lineas);
  }

  /** Los grupos completos de una promo "llevando", sobre varias líneas, a prorrata. */
  private repartirGruposCompletos(lineas: ReadonlyArray<{ cantidad: number; precioUnitario: number }>): number[] {
    const ceros = lineas.map(() => 0);
    const porGrupo = this.props.cantidad as number;
    const precioDelGrupo = (this.props.precio as Money).pesos;
    const total = lineas.reduce((suma, l) => suma + Math.max(0, l.cantidad), 0);
    const grupos = Math.floor(total / porGrupo);
    if (grupos === 0) return ceros;

    // Las más caras primero; a igual precio, en el orden del carrito.
    const orden = lineas
      .map((l, i) => ({ i, precio: l.precioUnitario, cantidad: Math.max(0, l.cantidad) }))
      .sort((a, b) => b.precio - a.precio || a.i - b.i);
    let faltan = grupos * porGrupo;
    const valorEnLaPromo = lineas.map(() => 0);
    for (const l of orden) {
      if (faltan <= 0) break;
      const entran = Math.min(l.cantidad, faltan);
      valorEnLaPromo[l.i] = Math.round(entran * l.precio);
      faltan -= entran;
    }
    const valorTotal = valorEnLaPromo.reduce((a, b) => a + b, 0);
    const descuento = Math.min(valorTotal, valorTotal - precioDelGrupo * grupos);
    if (descuento <= 0 || valorTotal <= 0) return ceros;

    // A prorrata, y a la última que puso algo se le carga el resto para que la
    // suma dé exacta: repartir y redondear cada parte deja pesos sueltos.
    const conValor = valorEnLaPromo.map((v, i) => ({ v, i })).filter((x) => x.v > 0);
    const partes = lineas.map(() => 0);
    let repartido = 0;
    conValor.forEach(({ v, i }, k) => {
      const parte = k === conValor.length - 1 ? descuento - repartido : Math.round((descuento * v) / valorTotal);
      partes[i] = Math.max(0, Math.min(parte, v));
      repartido += partes[i];
    });
    return partes;
  }

  /**
   * CUÁNTAS VECES ENTRA EL COMBO en lo que el cliente lleva.
   *
   * Con "6 cervezas y el hielo" y un carrito de 13 cervezas y 2 hielos, entran
   * DOS combos: manda el producto que menos alcanza. La cerveza número 13 y lo
   * que sobre se cobran al precio de siempre, que es como lo cobra la
   * botillería de verdad.
   */
  vecesQueEntraEn(cantidadPorProducto: Map<string, number>): number {
    if (this.props.tipo !== 'combo' || this.props.items.length === 0) return 0;
    let veces = Number.POSITIVE_INFINITY;
    for (const item of this.props.items) {
      const enElCarrito = cantidadPorProducto.get(item.productoId.toString()) ?? 0;
      veces = Math.min(veces, Math.floor(enElCarrito / item.cantidad));
      if (veces === 0) return 0;
    }
    return veces === Number.POSITIVE_INFINITY ? 0 : veces;
  }

  /**
   * LA REBAJA DEL COMBO, RENGLÓN POR RENGLÓN, valorizando con las unidades de
   * cada renglón (24-10-2026).
   *
   * Antes el precio de cada producto lo ponía el ÚLTIMO renglón de ese producto,
   * así que el mismo carrito daba dos rebajas distintas según el orden: con un
   * six-pack a $1.000 la lata y una suelta a $1.500, "6 cervezas + hielo $5.000"
   * rebajaba $5.000 si la suelta iba al final y $2.000 si iba primero. Ahora al
   * combo entran PRIMERO LAS UNIDADES MÁS BARATAS (a igual precio, en el orden
   * del carrito): es lo que valen de verdad las que entran, y no depende del
   * orden. Lo que sobra se cobra al precio de siempre.
   *
   * Devuelve cuánto se rebaja de cada línea (por su posición), a prorrata de lo
   * que cada una puso en el combo, sin pasar de eso: así ninguna queda con más
   * rebaja que su propio valor. Si el combo sale más caro que suelto, todo cero.
   */
  descuentosDelCombo(lineas: ReadonlyArray<{ productoId: string; cantidad: number; precioUnitario: number }>): number[] {
    const ceros = lineas.map(() => 0);
    if (this.props.tipo !== 'combo' || this.props.items.length === 0) return ceros;
    const cantidadPorProducto = new Map<string, number>();
    for (const l of lineas) {
      cantidadPorProducto.set(l.productoId, (cantidadPorProducto.get(l.productoId) ?? 0) + Math.max(0, l.cantidad));
    }
    const veces = this.vecesQueEntraEn(cantidadPorProducto);
    if (veces === 0) return ceros;

    const valorEnElCombo = lineas.map(() => 0);
    for (const item of this.props.items) {
      const id = item.productoId.toString();
      let faltan = item.cantidad * veces;
      const delProducto = lineas
        .map((l, i) => ({ i, precio: l.precioUnitario, cantidad: Math.max(0, l.cantidad) }))
        .filter((l) => lineas[l.i].productoId === id)
        .sort((a, b) => a.precio - b.precio || a.i - b.i);
      for (const l of delProducto) {
        if (faltan <= 0) break;
        const entran = Math.min(l.cantidad, faltan);
        valorEnElCombo[l.i] += Math.round(entran * l.precio);
        faltan -= entran;
      }
    }
    const suelto = valorEnElCombo.reduce((a, b) => a + b, 0);
    const descuento = Math.min(suelto, suelto - (this.props.precio as Money).pesos * veces);
    if (descuento <= 0 || suelto <= 0) return ceros;

    const conValor = valorEnElCombo.map((v, i) => ({ v, i })).filter((x) => x.v > 0);
    const partes = lineas.map(() => 0);
    let repartido = 0;
    conValor.forEach(({ v, i }, k) => {
      const parte = k === conValor.length - 1 ? descuento - repartido : Math.round((descuento * v) / suelto);
      partes[i] = Math.max(0, Math.min(parte, v));
      repartido += partes[i];
    });
    return partes;
  }

  /**
   * Cuánto se rebaja en total por armar N veces el combo.
   *
   * Es la diferencia entre lo que esas unidades valen sueltas y lo que sale el
   * combo. Nunca negativa: si el combo salió más caro que comprarlo suelto —una
   * promo mal cargada, o un precio que subió después—, el cliente paga lo de
   * siempre y no se le cobra de más por una oferta.
   */
  descuentoDelCombo(veces: number, precioUnitario: Map<string, number>): number {
    if (veces <= 0 || this.props.tipo !== 'combo') return 0;
    let suelto = 0;
    for (const item of this.props.items) {
      const precio = precioUnitario.get(item.productoId.toString());
      // Sin el precio de alguno de los productos no se puede comparar: mejor no
      // descontar nada que inventar una rebaja.
      if (precio === undefined) return 0;
      suelto += Math.round(precio * item.cantidad);
    }
    const conCombo = (this.props.precio as Money).pesos;
    return Math.max(0, (suelto - conCombo) * veces);
  }
}

/**
 * El día del cartel, 'AAAA-MM-DD'. `desde` y `hasta` son días de calendario
 * (columna `date`, rehidratada con el constructor de partes), así que se leen
 * con sus partes locales, que son las mismas con que se armaron.
 */
function diaCalendario(fecha: Date): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

/**
 * Si un producto es de la categoría de la promo. Sin importar mayúsculas ni
 * espacios de más: "Latas" y "latas " son el mismo estante para el que lo
 * escribió en dos días distintos.
 */
export function mismaCategoria(delProducto: string | null | undefined, deLaPromo: string | null | undefined): boolean {
  const a = (delProducto ?? '').trim().toLocaleLowerCase('es');
  const b = (deLaPromo ?? '').trim().toLocaleLowerCase('es');
  return a !== '' && a === b;
}
