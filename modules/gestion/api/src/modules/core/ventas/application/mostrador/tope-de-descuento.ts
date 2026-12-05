import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { ErrorDeVentas } from '../../ventas.exceptions';
import { PrecioDeListaPort } from '../ports/precio-de-lista.port';

/**
 * EL TOPE DEL DESCUENTO A MANO, REVISADO POR EL SERVIDOR (19-10-2026).
 *
 * Hasta acá el tope lo miraba solo la pantalla: la clave del administrador se
 * pedía en el mostrador, pero el servidor aceptaba cualquier descuento al crear
 * la venta. Bastaba con no pasar por esa pantalla (o con bajar la cantidad
 * después de autorizar) para regalar la mitad de la cuenta sin rastro.
 *
 * Ahora la venta que trae un renglón sobre el tope tiene que traer también una
 * autorización vigente, emitida por `autorizar-descuento` con la clave de un
 * administrador, por ESE porcentaje o uno mayor. Se gasta una vez: queda atada
 * al intento de cobro que la usó.
 */

/** El tope del negocio, en %. `null` = sin tope. Lo sabe tenancy. */
export abstract class TopeDeDescuentoPort {
  abstract tope(): Promise<number | null>;
}

/** Dónde quedan las autorizaciones que dio un administrador. */
export abstract class AutorizacionesDeDescuentoPort {
  /**
   * Guarda la autorización y devuelve su id, que la pantalla manda con la venta.
   * `autorizadoPor`: el administrador que escribió la clave; sin él, queda la
   * persona de la sesión.
   */
  abstract registrar(autorizacion: {
    porcentaje: number;
    monto: number;
    sobre: string;
    autorizadoPor?: string | null;
  }): Promise<string>;

  /**
   * La gasta para ese intento de cobro, si alcanza: del negocio, emitida desde
   * `vigenteDesde`, por `porcentaje` o más, y sin usar (o usada por ese mismo
   * intento, que es el reintento). Atómico: dos ventas no gastan la misma.
   */
  abstract usar(id: string, porcentaje: number, usadaPor: string, vigenteDesde: Date): Promise<boolean>;
}

/** Media hora: se autoriza para cobrar ahí mismo, no para la semana. */
export const VIGENCIA_DE_LA_AUTORIZACION_MS = 30 * 60 * 1000;

export class DescuentoSinAutorizarException extends ErrorDeVentas {
  readonly code = 'DESCUENTO_SIN_AUTORIZAR';

  constructor(porcentaje: number, tope: number, conAutorizacion: boolean) {
    super(
      conAutorizacion
        ? `El descuento de ${texto(porcentaje)}% pasa el tope de ${texto(tope)}% y la autorización que trae no alcanza o ya se usó. Pide de nuevo la clave de un administrador.`
        : `El descuento de ${texto(porcentaje)}% pasa el tope de ${texto(tope)}%. Pide la clave de un administrador para darlo.`,
    );
  }
}

/**
 * LA VENTA SIN COSTO REGALA LA MERCADERÍA (#4 de la lista del 29-11-2026). La
 * forma de pago `sin_costo` saca los productos del stock y no espera plata, y
 * hasta acá la aceptaba cualquiera con el permiso de Vender, sin clave. Ahora
 * la hace un administrador, o quien traiga su autorización por la venta entera
 * (100 %), con el mismo mecanismo del tope del descuento.
 */
export class SinCostoSinAutorizarException extends ErrorDeVentas {
  readonly code = 'SIN_COSTO_SIN_AUTORIZAR';

  constructor(conAutorizacion: boolean) {
    super(
      conAutorizacion
        ? 'La autorización que trae no es por la venta entera o ya se usó. Pide de nuevo la clave de un administrador.'
        : 'Una venta sin costo regala la mercadería: la autoriza un administrador. Pide su clave.',
    );
  }
}

function texto(n: number): string {
  return n.toLocaleString('es-CL');
}

/**
 * De cuánto es el descuento a mano del renglón, en % de lo que vale, con un
 * decimal. La MISMA cuenta que la pantalla (`porcentajeDelDescuento` en
 * `lib/rastro-del-cajero` del front): si las dos redondearan distinto, un
 * descuento justo en el borde pediría la clave en una y no en la otra.
 */
export function porcentajeDelDescuento(linea: LineaVenta): number {
  if (linea.precioUnitarioBruto === null) return 0;
  const bruto = linea.subtotalBrutoSinDescuento().pesos;
  // El redondeo del precio (el six-pack que no divide exacto) no es rebaja.
  const descuento = linea.descuentoSinRedondeo().pesos;
  if (bruto <= 0 || descuento <= 0) return 0;
  return Math.round((descuento / bruto) * 1000) / 10;
}

/**
 * EL PRECIO BAJO EL DE LISTA TAMBIÉN ES DESCUENTO (24-10-2026).
 *
 * Por la API se podía mandar un renglón a un precio más bajo que el del
 * catálogo, sin descuento, y el tope ni se miraba: la rebaja estaba escondida
 * en el precio. Si lo que se cobra por el renglón queda bajo lo que le
 * corresponde según el catálogo (`precioDeReferencia` por unidad: lista,
 * pactado, escalón o presentación), la diferencia cuenta como descuento a mano
 * sobre ese valor. Hasta lo que se va en redondear (un gramo de la etiqueta
 * de la balanza, un peso) no cuenta. Sin precio de referencia, o con el precio
 * de lista o más, es la cuenta de siempre.
 */
export function porcentajeContraLaLista(linea: LineaVenta, precioDeReferencia: number | null): number {
  const deSiempre = porcentajeDelDescuento(linea);
  if (precioDeReferencia === null || !(precioDeReferencia > 0)) return deSiempre;
  const lista = Math.round(precioDeReferencia * linea.cantidad);
  // Lo que se cobra por el renglón, y lo que se cobraría sin la rebaja a mano.
  const cobrado = linea.esBruto()
    ? linea.subtotalBruto().pesos
    : Math.round(linea.subtotal().pesos * (linea.esExento() ? 1 : 1 + linea.tasaIva.porcentaje / 100));
  const sinRebaja = cobrado + (linea.esBruto() ? linea.descuentoSinRedondeo().pesos : 0);
  const tolerancia = 1 + Math.ceil(precioDeReferencia * 0.0005);
  if (lista <= 0 || lista - sinRebaja <= tolerancia) return deSiempre;
  return Math.max(deSiempre, Math.round(((lista - cobrado) / lista) * 1000) / 10);
}

/** Lo que encontró `bajoLaListaSobreElTope`: el tope del negocio y los renglones que lo pasan. */
export interface RenglonesBajoLaLista {
  tope: number;
  /** La venta traía una autorización, pero no alcanzaba para estos renglones. */
  conAutorizacion: boolean;
  renglones: Array<{
    descripcion: string;
    cantidad: number;
    /** Cuánto bajo la lista quedó, en %, con un decimal. */
    porcentaje: number;
    /** El precio por unidad con que se comparó, o `null` si fue un descuento escrito a mano. */
    precioDeLista: number | null;
  }>;
}

export class RevisarTopeDeDescuento {
  constructor(
    private readonly topes: TopeDeDescuentoPort,
    private readonly autorizaciones: AutorizacionesDeDescuentoPort,
    /** Opcional: sin él no se compara el precio con el catálogo (pruebas, procesos internos). */
    private readonly listas?: PrecioDeListaPort,
  ) {}

  /**
   * Lanza si algún renglón pasa el tope sin una autorización que alcance.
   *
   * `usadaPor` identifica el intento de cobro (la clave de idempotencia, o el
   * id de la venta nueva): el reintento del mismo cobro vuelve a pasar con la
   * misma autorización, otra cuenta no.
   */
  async revisar(
    lineas: ReadonlyArray<LineaVenta>,
    autorizacion: { id?: string | null; usadaPor: string } | null,
    ahora: Date = new Date(),
    /**
     * Con esto, el precio de cada renglón se compara con el del catálogo para
     * ese cliente (ver `porcentajeContraLaLista`). Lo pasan las rutas por donde
     * entra un precio desde afuera; los procesos internos que cobran un precio
     * ya pactado (el encargo, el pedido, la guía) no.
     */
    contraLaLista?: { clienteId: string | null },
  ): Promise<void> {
    const referencias = await this.referenciasDe(lineas, contraLaLista);
    const mayor = Math.max(0, ...lineas.map((l, i) => porcentajeContraLaLista(l, referencias[i])));
    if (mayor === 0) return;
    const tope = await this.topes.tope();
    if (tope === null || mayor <= tope) return;
    const id = (autorizacion?.id ?? '').trim();
    if (id === '' || autorizacion === null) {
      throw new DescuentoSinAutorizarException(mayor, tope, false);
    }
    const desde = new Date(ahora.getTime() - VIGENCIA_DE_LA_AUTORIZACION_MS);
    if (!(await this.autorizaciones.usar(id, mayor, autorizacion.usadaPor, desde))) {
      throw new DescuentoSinAutorizarException(mayor, tope, true);
    }
  }

  /**
   * Lanza si la venta sin costo no trae una autorización vigente por la venta
   * entera (100 %). La gasta para ese intento, igual que el descuento: el
   * reintento del mismo cobro pasa, otra venta no.
   */
  async revisarSinCosto(autorizacion: { id?: string | null; usadaPor: string }, ahora: Date = new Date()): Promise<void> {
    const id = (autorizacion.id ?? '').trim();
    if (id === '') throw new SinCostoSinAutorizarException(false);
    const desde = new Date(ahora.getTime() - VIGENCIA_DE_LA_AUTORIZACION_MS);
    if (!(await this.autorizaciones.usar(id, 100, autorizacion.usadaPor, desde))) {
      throw new SinCostoSinAutorizarException(true);
    }
  }

  /**
   * LOS RENGLONES COBRADOS BAJO LA LISTA MÁS ALLÁ DEL TOPE, SIN FRENAR NADA
   * (hallazgo R2.4 del ciclo fiscal, 02-12-2026). Es para la boleta que la caja
   * ya imprimió con su folio: no se puede rechazar, porque está en manos del
   * cliente, pero el administrador tiene que enterarse.
   *
   * Con `vigenteDesde`, cada renglón se compara con el precio de lista MÁS
   * BAJO que rigió desde esa hora hasta hoy: si el dueño subió el precio
   * mientras la caja estaba sin internet, la boleta al precio de antes no es
   * un descuento del cajero, aunque la venta sea posterior al cambio.
   *
   * LO QUE UN ADMINISTRADOR AUTORIZÓ NO SE AVISA (hallazgo R3.2 del ciclo
   * fiscal, 02-12-2026). Si la venta trae una autorización, se gasta para
   * este intento de cobro igual que en `revisar` (el reintento con el mismo
   * `usadaPor` vuelve a pasar), por el mayor porcentaje que alcance: los
   * renglones hasta ese porcentaje quedan cubiertos y no se cuentan. Si
   * cubre todos, no hay aviso.
   *
   * Devuelve `null` si no hay tope o nada lo pasa, y nunca lanza: un aviso
   * que falla no puede dejar la venta a medias.
   */
  async bajoLaListaSobreElTope(
    lineas: ReadonlyArray<LineaVenta>,
    contraLaLista: { clienteId: string | null; vigenteDesde?: Date },
    autorizacion?: { id?: string | null; usadaPor: string; vigenteDesde: Date },
  ): Promise<RenglonesBajoLaLista | null> {
    try {
      const referencias = await this.referenciasDe(lineas, contraLaLista);
      const porcentajes = lineas.map((l, i) => porcentajeContraLaLista(l, referencias[i]));
      if (!porcentajes.some((p) => p > 0)) return null;
      const tope = await this.topes.tope();
      if (tope === null) return null;
      const sobreElTope = lineas
        .map((linea, i) => ({ linea, porcentaje: porcentajes[i], referencia: referencias[i] }))
        .filter((r) => r.porcentaje > tope);
      if (sobreElTope.length === 0) return null;
      const id = (autorizacion?.id ?? '').trim();
      const cubierto = autorizacion === undefined || id === '' ? 0 : await this.cubiertoPor(id, sobreElTope, autorizacion);
      const renglones = sobreElTope
        .filter((r) => r.porcentaje > cubierto)
        .map(({ linea, porcentaje, referencia }) => ({
          descripcion: linea.descripcion,
          cantidad: linea.cantidad,
          porcentaje,
          precioDeLista: referencia,
        }));
      return renglones.length === 0 ? null : { tope, conAutorizacion: id !== '', renglones };
    } catch {
      return null;
    }
  }

  /**
   * Hasta qué porcentaje cubre la autorización, o 0. Prueba del mayor al
   * menor: `usar` no dice de cuánto es, solo si alcanza, y un intento que no
   * alcanza no cambia nada.
   */
  private async cubiertoPor(
    id: string,
    sobreElTope: ReadonlyArray<{ porcentaje: number }>,
    autorizacion: { usadaPor: string; vigenteDesde: Date },
  ): Promise<number> {
    const porcentajes = [...new Set(sobreElTope.map((r) => r.porcentaje))].sort((a, b) => b - a);
    for (const porcentaje of porcentajes) {
      if (await this.autorizaciones.usar(id, porcentaje, autorizacion.usadaPor, autorizacion.vigenteDesde)) return porcentaje;
    }
    return 0;
  }

  /** El precio de catálogo de cada renglón con producto, o `null`. Si el catálogo no contesta, no se compara. */
  private async referenciasDe(
    lineas: ReadonlyArray<LineaVenta>,
    contraLaLista: { clienteId: string | null; vigenteDesde?: Date } | undefined,
  ): Promise<Array<number | null>> {
    const sinReferencia = lineas.map(() => null);
    if (this.listas === undefined || contraLaLista === undefined) return sinReferencia;
    const conProducto = lineas
      .map((l, i) => ({ i, productoId: l.productoId?.toString() ?? null, cantidad: l.cantidad }))
      .filter((l): l is { i: number; productoId: string; cantidad: number } => l.productoId !== null);
    if (conProducto.length === 0) return sinReferencia;
    try {
      const precios = await this.listas.preciosDeReferencia(conProducto, contraLaLista.clienteId, contraLaLista.vigenteDesde);
      const referencias: Array<number | null> = [...sinReferencia];
      conProducto.forEach((l, k) => {
        referencias[l.i] = precios[k] ?? null;
      });
      return referencias;
    } catch {
      return sinReferencia;
    }
  }
}
