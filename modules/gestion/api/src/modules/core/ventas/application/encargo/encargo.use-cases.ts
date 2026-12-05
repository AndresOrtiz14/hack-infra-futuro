import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { DestinoDelAbono, Encargo } from '../../domain/entities/encargo.entity';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { RevisarTopeDeDescuento } from '../mostrador/tope-de-descuento';
import { lineaVentaDesde } from '../linea-venta.input';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import {
  CrearComprobanteBorradorInput,
  CrearComprobanteBorradorUseCase,
} from '../comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '../comprobante/emitir-comprobante.use-case';
import { ConsultarComprobanteUseCase } from '../comprobante/consultar-comprobante.use-case';
import { CajaDeEncargoPort } from '../ports/caja-de-encargo.port';
import { TasaIvaDeProductoPort } from '../ports/tasa-iva-de-producto.port';
import { ErrorDeVentas } from '../../ventas.exceptions';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { AnularVentaUseCase } from '../comprobante/anular-comprobante.use-case';

export class EncargoNoEncontradoException extends ErrorDeVentas {
  readonly code = 'ENCARGO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese encargo. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

export interface EncargoDTO {
  id: string;
  clienteId: string;
  fechaRetiro: string;
  estado: string;
  items: Array<{
    productoId: string | null;
    descripcion: string;
    cantidad: number;
    precioUnitario: number;
  }>;
  /** Lo que vale el encargo completo. */
  total: number;
  /** Lo que dejó adelantado. */
  senia: number;
  /** Lo que le falta pagar al retirar. */
  saldo: number;
  notas: string | null;
  documentoId: string | null;
  /**
   * La parte del abono que no se sabe con qué medio entró (los encargos de
   * antes del 23-10): al devolverla, la pantalla pregunta con qué (24-10-2026).
   */
  abonoSinMedio: number;
}

function aDTO(encargo: Encargo): EncargoDTO {
  return {
    id: encargo.id.toString(),
    clienteId: encargo.clienteId.toString(),
    fechaRetiro: encargo.fechaRetiro.toLocaleDateString('en-CA'),
    estado: encargo.estado,
    items: encargo.items.map((i) => ({
      productoId: i.productoId?.toString() ?? null,
      descripcion: i.descripcion,
      cantidad: i.cantidad,
      precioUnitario: i.precioUnitario.pesos,
    })),
    total: encargo.total.pesos,
    senia: encargo.senia.pesos,
    saldo: encargo.saldo.pesos,
    notas: encargo.notas,
    documentoId: encargo.documentoId?.toString() ?? null,
    abonoSinMedio: Math.max(
      0,
      encargo.senia.pesos - Object.values(encargo.abonoPorMedio).reduce((suma, pesos) => suma + Math.max(0, pesos), 0),
    ),
  };
}

/**
 * EL PRECIO DEL ENCARGO PASA POR EL TOPE DEL DESCUENTO (hallazgo H5 del
 * 03-12-2026). En Vender, un producto de lista $10.000 cobrado a $1 pide la
 * clave de un administrador; como encargo a $1 se tomaba sin preguntar, y el
 * retiro sacaba la boleta por $1. Ahora el precio se compara con la lista al
 * TOMAR y al CORREGIR el encargo, con la misma regla que Vender
 * (`RevisarTopeDeDescuento` contra la lista del cliente). Al RETIRAR no: ahí
 * el precio ya quedó pactado (ver `compararConLaLista` en el borrador).
 *
 * Los renglones como los ve el tope: precio final por unidad, IVA incluido.
 * `yaPactado` dice, por renglón, si su precio ya pasó la revisión: ese
 * renglón va sin producto, así no se compara con la lista.
 */
function lineasParaElTope(
  items: ReadonlyArray<{ productoId: UniqueEntityId | null; descripcion: string; cantidad: number; precioUnitario: Money }>,
  yaPactado: (item: { productoId: UniqueEntityId | null; precioUnitario: Money }) => boolean = () => false,
): LineaVenta[] {
  return items.map((i) =>
    lineaVentaDesde({
      productoId: i.productoId === null || yaPactado(i) ? null : i.productoId.toString(),
      descripcion: i.descripcion,
      cantidad: i.cantidad,
      precioUnitarioBruto: i.precioUnitario.pesos,
      // Con el precio bruto, la tasa no cambia la cuenta del tope.
      tasaIva: '19',
    }),
  );
}

/**
 * TOMA EL ENCARGO Y LA SEÑA.
 *
 * NO emite documento: la venta nace cuando el cliente retira, que es cuando la
 * mercadería sale de verdad. Emitirlo acá declararía al SII una venta que puede
 * no ocurrir nunca.
 *
 * La seña SÍ entra a la caja el día que se deja, porque es plata que de verdad
 * está en el cajón: sin eso el arqueo del sábado nunca cuadra.
 */
export class TomarEncargoUseCase {
  constructor(
    private readonly encargos: EncargoRepository,
    private readonly caja?: CajaDeEncargoPort,
    /** Opcional: sin él el precio no se compara con la lista (pruebas). */
    private readonly tope?: RevisarTopeDeDescuento,
  ) {}

  async execute(input: {
    clienteId: string;
    fechaRetiro: string;
    items: Array<{
      productoId?: string | null;
      descripcion: string;
      cantidad: number;
      precioUnitario: number;
    }>;
    senia?: number;
    notas?: string | null;
    /** A qué caja entra la seña. Sin esto, la seña no entra a ninguna. */
    cuentaId?: string | null;
    medioPago?: string;
    /** Id derivado de la clave del intento: el reintento es el mismo encargo. */
    id?: string;
    /** La autorización de un administrador para un precio bajo la lista más allá del tope (H5). */
    autorizacionDescuentoId?: string | null;
    /** La sesión es de un administrador: su precio no pide clave (H5). */
    esAdmin?: boolean;
  }): Promise<{ id: string; saldo: number }> {
    const yaEsta = input.id ? await this.encargos.buscarPorId(UniqueEntityId.desde(input.id)) : null;
    // EL ABONO SIEMPRE ENTRA A UNA CAJA (auditoría del front 12-11-2026, S1).
    // Antes, sin medio ni cuenta, la seña quedaba anotada en el encargo sin
    // entrar a ninguna caja, y al entregar se descontaba como "ya cobrado":
    // quien recibió la plata se la podía llevar con el arqueo cuadrado. Sin
    // medio va como efectivo, igual que el abono de después (`AbonarEncargo`).
    const medioDelAbono = input.medioPago != null && input.medioPago !== '' ? input.medioPago : 'efectivo';
    const sinCuenta = input.cuentaId == null || input.cuentaId === '';
    // Y la cuenta del medio se mira ANTES de guardar: si no hay a dónde va la
    // plata, el encargo no se toma, en vez de quedar con la seña y sin la plata.
    if (yaEsta === null && (input.senia ?? 0) > 0 && this.caja !== undefined && sinCuenta) {
      await this.caja.comprobarCuentas?.([medioDelAbono]);
    }
    const encargo = yaEsta ?? Encargo.tomar({
      clienteId: input.clienteId,
      // Mediodía: una fecha sin hora leída como UTC retrocede un día en Chile.
      fechaRetiro: new Date(`${input.fechaRetiro}T12:00:00`),
      items: input.items.map((i) => ({
        productoId: i.productoId == null ? null : UniqueEntityId.desde(i.productoId),
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        precioUnitario: Money.desdePesos(Math.round(i.precioUnitario)),
      })),
      senia: input.senia,
      notas: input.notas,
      // Con qué entró el abono, solo si entra a la caja (la condición de abajo).
      medioDelAbono: this.caja !== undefined ? medioDelAbono : null,
    }, input.id ? UniqueEntityId.desde(input.id) : undefined);
    // EL PRECIO, CONTRA LA LISTA (H5), antes de guardar: un encargo bajo la
    // lista más allá del tope, sin la clave de un administrador, no se toma. El
    // reintento de uno que ya estaba no se vuelve a juzgar.
    if (yaEsta === null && input.esAdmin !== true) {
      await this.tope?.revisar(
        lineasParaElTope(encargo.items),
        { id: input.autorizacionDescuentoId, usadaPor: `encargo:${encargo.id.toString()}` },
        undefined,
        { clienteId: input.clienteId },
      );
    }
    // Si ya estaba, no se reescribe; la seña se pide igual abajo, que es
    // idempotente por su referencia: cubre el corte entre guardar y cobrarla.
    if (yaEsta === null) await this.encargos.guardar(encargo);

    if (encargo.senia.pesos > 0 && this.caja !== undefined) {
      await this.caja.registrarMovimiento({
        cuentaId: sinCuenta ? undefined : (input.cuentaId ?? undefined),
        delta: encargo.senia.pesos,
        concepto: `Abono de encargo (${encargo.id.toString().slice(0, 8)})`,
        medioPago: medioDelAbono,
        // Reintentar por un wifi malo no mete la seña dos veces.
        referenciaId: `encargo:${encargo.id.toString()}:senia`,
      });
    }

    return { id: encargo.id.toString(), saldo: encargo.saldo.pesos };
  }
}

/**
 * Se anula o se entrega desde su local o desde "Todos los locales": su abono
 * está en la caja de su local.
 */
export class EncargoDeOtroLocalException extends ErrorDeVentas {
  readonly code = 'ENCARGO_DE_OTRO_LOCAL';

  constructor(accion: 'anular' | 'entregar' = 'anular') {
    super(
      `Ese encargo es de otro local, y su abono está en la caja de allá. ${
        accion === 'anular' ? 'Anúlalo' : 'Entrégalo'
      } desde su local o desde "Todos los locales".`,
    );
  }
}

/** Lanza si la sesión está parada en un local que no es el del encargo (`null` = "Todos los locales"). */
function comprobarQueEsDelLocal(encargo: Encargo, sesion: string | null, accion: 'anular' | 'entregar'): void {
  if (sesion !== null && encargo.sucursalId !== null && sesion !== encargo.sucursalId) {
    throw new EncargoDeOtroLocalException(accion);
  }
}

/**
 * ANULAR UN ENCARGO CUYA BOLETA YA SALIÓ (hallazgo H2 del 03-12-2026). Un
 * retiro que falló después de emitir deja la venta emitida: anularlo dejaba
 * esa boleta en el SII, sin cobrar, con el stock afuera, y encima devolvía el
 * abono. Lo que corresponde es terminar la entrega.
 */
export class EncargoConBoletaEmitidaException extends ErrorDeVentas {
  readonly code = 'ENCARGO_CON_BOLETA_EMITIDA';

  constructor() {
    super('Ya salió la boleta de este encargo: termina la entrega en vez de anularlo.');
  }
}

/** Lo que hay que tener listo, del día más cercano al más lejano. */
export class ListarEncargosUseCase {
  constructor(private readonly encargos: EncargoRepository) {}

  async execute(): Promise<EncargoDTO[]> {
    return (await this.encargos.listarAbiertos()).map(aDTO);
  }
}

/**
 * CORRIGE EL ENCARGO (29-11-2026): lo encargado, el día del retiro o la nota,
 * mientras no se haya entregado ni anulado. El abono ya cobrado no se toca;
 * contesta lo que vale ahora y lo que le falta pagar.
 */
export class CorregirEncargoUseCase {
  constructor(
    private readonly encargos: EncargoRepository,
    /** Opcional: sin él el precio no se compara con la lista (pruebas). */
    private readonly tope?: RevisarTopeDeDescuento,
  ) {}

  async execute(input: {
    id: string;
    fechaRetiro?: string;
    notas?: string | null;
    items?: Array<{ productoId?: string | null; descripcion: string; cantidad: number; precioUnitario: number }>;
    /** La autorización de un administrador para un precio bajo la lista más allá del tope (H5). */
    autorizacionDescuentoId?: string | null;
    /** La sesión es de un administrador: su precio no pide clave (H5). */
    esAdmin?: boolean;
  }): Promise<{ total: number; saldo: number }> {
    const items = input.items?.map((i) => ({
      productoId: i.productoId == null ? null : UniqueEntityId.desde(i.productoId),
      descripcion: i.descripcion,
      cantidad: i.cantidad,
      precioUnitario: Money.desdePesos(Math.round(i.precioUnitario)),
    }));
    if (items !== undefined) await this.revisarElPrecio(input, items);
    const hecho = await this.encargos.actualizarBajoCandado(UniqueEntityId.desde(input.id), (encargo) =>
      encargo.corregir({
        items,
        // Mediodía, como al tomarlo: una fecha sin hora leída como UTC retrocede un día en Chile.
        fechaRetiro: input.fechaRetiro === undefined ? undefined : new Date(`${input.fechaRetiro}T12:00:00`),
        notas: input.notas,
      }),
    );
    if (hecho === null) throw new EncargoNoEncontradoException(input.id);
    return { total: hecho.encargo.total.pesos, saldo: hecho.encargo.saldo.pesos };
  }

  /**
   * EL PRECIO CORREGIDO, CONTRA LA LISTA (H5). La autorización se gasta una
   * vez por encargo: un renglón cuyo producto ya estaba encargado a ese precio
   * por unidad, o a uno más bajo, ya pasó la revisión al tomarlo (o al
   * corregirlo antes) y no vuelve a pedir clave. Solo se compara lo que entra
   * nuevo o baja de precio. Lanza 409 `DESCUENTO_SIN_AUTORIZAR` si pasa el
   * tope sin la autorización.
   */
  private async revisarElPrecio(
    input: { id: string; autorizacionDescuentoId?: string | null; esAdmin?: boolean },
    items: ReadonlyArray<{ productoId: UniqueEntityId | null; descripcion: string; cantidad: number; precioUnitario: Money }>,
  ): Promise<void> {
    if (this.tope === undefined || input.esAdmin === true) return;
    const encargo = await this.encargos.buscarPorId(UniqueEntityId.desde(input.id));
    if (encargo === null) throw new EncargoNoEncontradoException(input.id);
    // El que ya no se puede corregir lo dice `corregir`, no el tope.
    if (encargo.estado !== 'pendiente' && encargo.estado !== 'listo') return;
    const pactado = new Map<string, number>();
    for (const i of encargo.items) {
      if (i.productoId === null) continue;
      const id = i.productoId.toString();
      pactado.set(id, Math.min(pactado.get(id) ?? Number.POSITIVE_INFINITY, i.precioUnitario.pesos));
    }
    const yaPactado = (i: { productoId: UniqueEntityId | null; precioUnitario: Money }) =>
      i.productoId !== null && i.precioUnitario.pesos >= (pactado.get(i.productoId.toString()) ?? Number.POSITIVE_INFINITY);
    await this.tope.revisar(
      lineasParaElTope(items, yaPactado),
      { id: input.autorizacionDescuentoId, usadaPor: `encargo:${encargo.id.toString()}` },
      undefined,
      { clienteId: encargo.clienteId.toString() },
    );
  }
}

export class MarcarEncargoListoUseCase {
  constructor(private readonly encargos: EncargoRepository) {}

  async execute(id: string): Promise<void> {
    // Con la fila tomada: un abono que llega al mismo tiempo no se pisa.
    const hecho = await this.encargos.actualizarBajoCandado(UniqueEntityId.desde(id), (encargo) => encargo.marcarListo());
    if (hecho === null) throw new EncargoNoEncontradoException(id);
  }
}

/**
 * No lo vino a buscar, o lo canceló. Contesta cuánto abono había dejado.
 *
 * "¿LE DEVOLVISTE EL ABONO?" (24-10-2026). Antes el abono quedaba en la caja y
 * había que sacarlo a mano en Caja, y el que se olvidaba cerraba con plata de
 * más. Ahora la pantalla pregunta:
 *
 * - `devolverAbono: true`: sale de la caja solo, con el medio con que entró
 *   cada peso (lo que no se sabe con qué entró, con el medio que diga la
 *   pantalla). La referencia no se repite: el reintento no lo saca dos veces.
 * - `devolverAbono: false`: el negocio se queda con el abono, que ya está en la
 *   caja como plata que entró. No se mueve nada; la bitácora lo dice.
 * - Sin decir (una pantalla de antes): como antes, no se mueve nada.
 *
 * LA PLATA SALE DE LA CAJA DEL LOCAL DEL ENCARGO, O NO SE ANULA (revisión del
 * 24-10). Antes se anulaba primero y la caja se elegía por el local de la
 * sesión: desde "Todos los locales" la devolución fallaba pero el encargo ya
 * había quedado anulado, con el abono adentro de la caja y fuera de la lista;
 * y el encargo del Norte anulado parado en el Centro sacaba la plata de la
 * caja del Centro. Ahora:
 *
 * 1. Se anula desde su local o desde "Todos los locales", no parado en otro.
 * 2. Antes de anular se comprueba que cada medio tenga su cuenta en el local
 *    del encargo: el error de configuración llega sin tocar nada.
 * 3. Se anula con la fila tomada (un abono que llega al mismo tiempo espera, y
 *    después choca con "anulado" en vez de perderse), y recién ahí sale la
 *    plata, de la caja del local del encargo.
 * 4. Si la plata igual no sale, el encargo vuelve a como estaba.
 *
 * La plata no se mueve DENTRO del candado a propósito: tesorería usa su propia
 * conexión, y diez anulaciones a la vez con la fila tomada esperando otra
 * conexión dejaban sin conexiones a todo el sistema.
 */
export class AnularEncargoUseCase {
  constructor(
    private readonly encargos: EncargoRepository,
    private readonly caja?: CajaDeEncargoPort,
    /** Devolver el abono saca plata: quien no es administrador escribe la clave de uno. */
    private readonly claves?: ClaveDeAdminPort,
    /** Para ver si el retiro ya sacó la boleta. Sin él, no se mira. */
    private readonly comprobantes?: ComprobanteVentaRepository,
  ) {}

  async execute(
    id: string,
    opciones: {
      devolverAbono?: boolean;
      medioPago?: string;
      cuentaId?: string | null;
      /** El local donde está parada la sesión; `null` = "Todos los locales". */
      localDeLaSesion?: string | null;
      /** La clave de un administrador, cuando quien devuelve el abono no lo es. */
      clave?: string | null;
      /** Si la sesión es de un administrador: entonces no hace falta la clave. */
      esAdmin?: boolean;
    } = {},
  ): Promise<{ senia: number; abonoDevuelto: boolean | null; devuelto: number }> {
    const sesion = opciones.localDeLaSesion ?? null;
    const delLocal = (encargo: Encargo) => comprobarQueEsDelLocal(encargo, sesion, 'anular');
    const leido = await this.encargos.buscarPorId(UniqueEntityId.desde(id));
    if (leido === null) throw new EncargoNoEncontradoException(id);
    delLocal(leido);
    await this.comprobarQueNoSalioLaBoleta(leido);
    const devolucion = this.devolucionDe(leido, opciones);
    // DEVOLVER EL ABONO SACA PLATA DE LA CAJA (24-10-2026): como el resto de
    // lo que saca plata, quien no es administrador escribe la clave de uno.
    if (devolucion.length > 0 && this.claves !== undefined && opciones.esAdmin !== true) {
      const clave = (opciones.clave ?? '').trim();
      if (clave === '' || !(await this.claves.confirmar(clave))) {
        throw new ClaveDeAdminIncorrectaException();
      }
    }
    if (devolucion.length > 0 && this.caja?.comprobarCuentas !== undefined) {
      await this.caja.comprobarCuentas(
        devolucion.filter((d) => d.cuentaId === undefined).map((d) => d.medioPago),
        leido.sucursalId ?? undefined,
        devolucion.flatMap((d) => (d.cuentaId === undefined ? [] : [d.cuentaId])),
      );
    }

    // Un anulado no se vuelve a anular con otra decisión (ver `Encargo.anular`):
    // antes "me quedo con el abono" y después "devolver" sacaba la plata sin
    // bitácora. El reintento de la misma decisión vuelve a pedir la plata,
    // que por su referencia no sale dos veces.
    const destino: DestinoDelAbono =
      opciones.devolverAbono === undefined ? 'sin_decir' : opciones.devolverAbono ? 'devuelto' : 'retenido';
    const hecho = await this.encargos.actualizarBajoCandado(leido.id, (encargo) => {
      delLocal(encargo);
      const antes = encargo.estado;
      return { antes, recien: encargo.anular(destino) };
    });
    if (hecho === null) throw new EncargoNoEncontradoException(id);
    const { encargo } = hecho;
    const { antes: estadoAnterior, recien } = hecho.resultado;
    const senia = encargo.senia.pesos;
    if (opciones.devolverAbono === undefined || senia <= 0) {
      return { senia, abonoDevuelto: senia > 0 ? (opciones.devolverAbono ?? null) : null, devuelto: 0 };
    }
    if (!opciones.devolverAbono || this.caja === undefined) {
      return { senia, abonoDevuelto: opciones.devolverAbono, devuelto: 0 };
    }

    try {
      // Con lo que dice la fila tomada: si llegó otro abono antes, sale también.
      for (const movimiento of this.devolucionDe(encargo, opciones)) {
        await this.caja.registrarMovimiento(movimiento);
      }
    } catch (error) {
      // La plata no salió: el encargo vuelve a estar abierto y en la lista.
      if (recien) await this.encargos.actualizarBajoCandado(encargo.id, (e) => e.deshacerAnulacion(estadoAnterior));
      throw error;
    }
    return { senia, abonoDevuelto: true, devuelto: senia };
  }

  /** Ver `EncargoConBoletaEmitidaException`. Un borrador que quedó a medias no frena nada. */
  private async comprobarQueNoSalioLaBoleta(encargo: Encargo): Promise<void> {
    if (this.comprobantes === undefined || encargo.retirado) return;
    const venta = await this.comprobantes.buscarPorClave(encargo.claveDelRetiro);
    if (venta !== null && !venta.estado.esBorrador() && venta.estado.codigo !== 'anulada') {
      throw new EncargoConBoletaEmitidaException();
    }
  }

  /** Lo que sale de la caja si se devuelve el abono: un movimiento por medio. */
  private devolucionDe(
    encargo: Encargo,
    opciones: { devolverAbono?: boolean; medioPago?: string; cuentaId?: string | null },
  ): Array<Parameters<CajaDeEncargoPort['registrarMovimiento']>[0] & { medioPago: string }> {
    const senia = encargo.senia.pesos;
    if (opciones.devolverAbono !== true || senia <= 0 || this.caja === undefined) return [];
    const corto = encargo.id.toString().slice(0, 8);
    // De la caja del local donde entró, no del de la sesión.
    const sucursalId = encargo.sucursalId ?? undefined;
    const porMedio = Object.entries(encargo.abonoPorMedio).filter(([, pesos]) => pesos > 0);
    const sabido = porMedio.reduce((suma, [, pesos]) => suma + pesos, 0);
    const medioDeLaPantalla = opciones.medioPago ?? 'efectivo';
    const movimientos = porMedio.map(([medio, pesos]) => ({
      cuentaId: medio === medioDeLaPantalla ? (opciones.cuentaId ?? undefined) : undefined,
      delta: -pesos,
      concepto: `Devolución del abono del encargo (${corto})`,
      medioPago: medio,
      referenciaId: `encargo:${encargo.id.toString()}:abono-devuelto:${medio}`,
      sucursalId,
    }));
    // Lo de antes del 23-10 no sabe con qué entró: sale con el medio elegido.
    if (senia - sabido > 0) {
      movimientos.push({
        cuentaId: opciones.cuentaId ?? undefined,
        delta: -(senia - sabido),
        concepto: `Devolución del abono del encargo (${corto})`,
        medioPago: medioDeLaPantalla,
        referenciaId: `encargo:${encargo.id.toString()}:abono-devuelto`,
        sucursalId,
      });
    }
    return movimientos;
  }
}

/**
 * "VUELVO EL JUEVES CON OTROS DIEZ MIL": suma un abono a un encargo abierto.
 *
 * Primero se guarda el encargo con el abono sumado y su clave anotada, y recién
 * después entra la plata a la caja, con una referencia que no se repite. Así el
 * reintento por señal cortada no lo suma dos veces (la clave ya está) y, si se
 * cortó entre los dos pasos, igual mete la plata que faltaba (la referencia es
 * idempotente en tesorería).
 */
export class AbonarEncargoUseCase {
  constructor(
    private readonly encargos: EncargoRepository,
    private readonly caja?: CajaDeEncargoPort,
  ) {}

  async execute(input: {
    id: string;
    monto: number;
    medioPago?: string;
    cuentaId?: string | null;
    /** Clave del intento: la misma clave dos veces es UN abono. */
    claveIdempotencia: string;
  }): Promise<{ senia: number; saldo: number }> {
    const clave = input.claveIdempotencia.trim();
    const medio = input.medioPago ?? 'efectivo';
    // EL ABONO NO QUEDA SUMADO SIN PLATA (28-11-2026). Antes se sumaba al
    // encargo y recién después se buscaba a qué caja iba: con un medio sin
    // cuenta, el encargo quedaba con el abono y la caja sin la plata, y si la
    // cajera cambiaba a efectivo (otra clave) se sumaba de nuevo. Ahora la
    // cuenta del medio se mira ANTES de sumar, igual que al tomar el encargo,
    // y si la plata igual no entra, el abono se saca.
    if (this.caja !== undefined && (input.cuentaId == null || input.cuentaId === '')) {
      await this.caja.comprobarCuentas?.([medio]);
    }
    // Con la fila tomada: dos abonos a la vez se suman los dos, en vez de que
    // el segundo pise al primero (la plata de los dos ya entraba a la caja).
    const hecho = await this.encargos.actualizarBajoCandado(UniqueEntityId.desde(input.id), (e) =>
      e.abonar(input.monto, clave, this.caja !== undefined ? medio : null),
    );
    if (hecho === null) throw new EncargoNoEncontradoException(input.id);
    const { encargo, resultado: recienSumado } = hecho;
    if (this.caja !== undefined) {
      try {
        await this.caja.registrarMovimiento({
          cuentaId: input.cuentaId ?? undefined,
          delta: Math.round(input.monto),
          concepto: `Otro abono del encargo (${encargo.id.toString().slice(0, 8)})`,
          medioPago: medio,
          referenciaId: `encargo:${encargo.id.toString()}:abono:${clave}`,
        });
      } catch (error) {
        // Solo el que lo sumó lo saca: el reintento de una clave que ya estaba
        // no sabe si la plata de la primera vez entró.
        if (recienSumado) {
          await this.encargos.actualizarBajoCandado(encargo.id, (e) => e.deshacerAbono(input.monto, clave, medio));
        }
        throw error;
      }
    }
    return { senia: encargo.senia.pesos, saldo: encargo.saldo.pesos };
  }
}

/**
 * SE LO LLEVA: sale la venta y se cobra el saldo.
 *
 * CÓMO CUADRA LA PLATA, que es la parte delicada. La seña entró a la caja el
 * día que la dejó. Acá se emite la venta por el TOTAL —que es lo que vale la
 * mercadería y lo que el documento tiene que decir— y se cobra el total contra
 * esa venta, para que quede pagada entera y el cliente no arrastre una deuda
 * fantasma. Como ese cobro acredita la caja por el total, se saca de la caja la
 * seña que ya estaba adentro.
 *
 * El neto es exacto: el día 1 entró la seña, hoy entra el saldo. Y el kardex de
 * la caja explica cada peso, en vez de tener una diferencia que nadie sabe de
 * dónde salió.
 *
 * TODO O NADA, desde el 19-10-2026. Antes se marcaba "retirado" ANTES de
 * cobrar: si el cobro fallaba (un medio sin cuenta, la señal que se corta), el
 * encargo quedaba entregado sin el saldo en la caja, y el reintento chocaba con
 * "Un encargo retirado no puede pasar a retirado". Ahora cada paso se puede
 * repetir sin duplicar nada (la venta por su clave, la emisión porque devuelve
 * la que ya salió, el cobro por su clave y la seña por su referencia) y el
 * encargo se marca retirado AL FINAL, cuando la plata ya está adentro. Si ya
 * estaba retirado, el reintento contesta lo mismo que la primera vez.
 *
 * UN ABONO QUE LLEGA MIENTRAS SE ENTREGA ESPERA (24-10-2026). Antes se leía,
 * se cobraba y se guardaba al final sin candado: un abono que llegaba en esos
 * segundos entraba a la caja y el guardado de la entrega lo pisaba, así que la
 * caja recibía de más y el encargo decía de menos. Ahora la entrega empieza
 * anotándolo con la fila tomada (`empezarEntrega`), el abono y la anulación
 * chocan con "lo están entregando" mientras dura, y el final también se guarda
 * con la fila tomada. La fila no queda tomada mientras se emite y se cobra: eso
 * usa otras conexiones, y esperarlas con la fila tomada podía dejar sin
 * conexiones a todo el sistema.
 */
export class RetirarEncargoUseCase {
  constructor(
    private readonly encargos: EncargoRepository,
    private readonly crearBorrador: CrearComprobanteBorradorUseCase,
    private readonly emitir: EmitirComprobanteUseCase,
    private readonly consultar: ConsultarComprobanteUseCase,
    private readonly caja?: CajaDeEncargoPort,
    private readonly tasas?: TasaIvaDeProductoPort,
    /** Para ver la venta que dejó un intento anterior (H3). Sin él, se usa la de la clave, sea cual sea. */
    private readonly comprobantes?: ComprobanteVentaRepository,
    /** Para descartar el borrador de un intento anterior que ya no sirve (H3). */
    private readonly descartar?: AnularVentaUseCase,
  ) {}

  async execute(input: {
    id: string;
    tipoDocumento?: string;
    /** La caja que recibe el saldo. Sin esto, la venta sale pero no se cobra. */
    cuentaId?: string | null;
    medioPago?: string;
    /**
     * El local donde está parada la sesión; `null` = "Todos los locales". Como
     * al anular (hallazgo H12 del 03-12-2026): parado en otro local, la venta y
     * el stock salían de ese local y el abono quedaba en la caja del suyo.
     */
    localDeLaSesion?: string | null;
  }): Promise<{ ventaId: string; cobrado: number; sobrante?: number }> {
    const sesion = input.localDeLaSesion ?? null;
    const inicio = await this.encargos.actualizarBajoCandado(UniqueEntityId.desde(input.id), (encargo) => {
      // El reintento de uno que ya salió completo: misma respuesta, sin tocar nada.
      if (encargo.retirado && encargo.documentoId !== null) return false;
      comprobarQueEsDelLocal(encargo, sesion, 'entregar');
      // Un anulado no llega a emitir: el choque va antes de la boleta, no después.
      encargo.empezarEntrega();
      return true;
    });
    if (inicio === null) throw new EncargoNoEncontradoException(input.id);
    const { encargo, resultado: empezo } = inicio;
    if (!empezo && encargo.documentoId !== null) {
      // Lo cobrado de verdad: el total de la boleta que salió, no el de lista.
      const venta = await this.consultar.execute(encargo.documentoId.toString());
      const totalDeLaVenta = venta?.totales.total ?? encargo.total.pesos;
      return { ventaId: encargo.documentoId.toString(), cobrado: Math.max(0, totalDeLaVenta - encargo.senia.pesos) };
    }
    let ventaId: string;
    let sobrante: number;
    let total: number;
    try {
      ({ ventaId, sobrante, total } = await this.emitirYCobrar(encargo, input));
    } catch (error) {
      // No terminó: se suelta para que el abono, la anulación o el reintento puedan.
      await this.encargos.actualizarBajoCandado(encargo.id, (e) => e.soltarEntrega()).catch(() => undefined);
      throw error;
    }

    // Recién con la plata adentro queda entregado. Con la fila tomada, y si otra
    // entrega del mismo encargo (un doble clic) ya lo cerró con esta venta, listo.
    await this.encargos.actualizarBajoCandado(encargo.id, (e) => {
      if (e.retirado && e.documentoId?.toString() === ventaId) return;
      e.retirar(ventaId);
    });

    // `cobrado`: lo que se cobró de verdad, la boleta menos el abono. Antes era
    // el saldo de lista, y con una promo la pantalla nunca se enteraba del real.
    // `sobrante`: lo que el abono pasaba de la venta y salió de la caja para
    // devolvérselo. Solo si hubo, para que la respuesta de siempre no cambie.
    return { ventaId, cobrado: Math.max(0, total - encargo.senia.pesos), ...(sobrante > 0 ? { sobrante } : {}) };
  }

  /**
   * CUÁNTO SE COBRA AL ENTREGAR, ANTES DE COBRARLO (revisión del 28-11-2026).
   *
   * La boleta del retiro pasa por las promociones, así que puede salir más
   * barata que el encargo. La pantalla decía "Cobrar $20.000" con el saldo de
   * lista, la caja esperaba los $17.000 de la boleta y el cliente pagaba de
   * más. Esto arma la misma boleta que el retiro, sin guardarla, y dice cuánto
   * es de verdad.
   */
  async saldoDelRetiro(input: { id: string; tipoDocumento?: string }): Promise<{
    total: number;
    abono: number;
    saldo: number;
    sobrante: number;
  }> {
    const encargo = await this.encargos.buscarPorId(UniqueEntityId.desde(input.id));
    if (encargo === null) throw new EncargoNoEncontradoException(input.id);
    // Con la venta que de verdad se va a cobrar (H3): la que ya salió, o el
    // borrador que sirve; si no, la que se armaría ahora.
    const datos = await this.ventaDelEncargo(encargo, input.tipoDocumento);
    const { venta, sirve } = await this.ventaDeLaClave(encargo, datos);
    const total =
      venta !== null && sirve ? venta.totales().total.pesos : await this.crearBorrador.totalSinGuardar(datos);
    const abono = encargo.senia.pesos;
    return { total, abono, saldo: Math.max(0, total - abono), sobrante: Math.max(0, abono - total) };
  }

  /**
   * LA CLAVE DEL RETIRO AVANZA (hallazgo H3 del 03-12-2026). La venta del
   * retiro va con una clave fija para que el reintento no saque dos boletas.
   * Pero un intento que falló después de crear el borrador (factura a un
   * cliente sin RUT) lo dejaba pegado: al pedir boleta volvía el borrador de
   * factura, con el mismo 409 para siempre; y si el encargo se corregía, se
   * cobraba la venta vieja. Ahora:
   *  - si la venta de la clave ya tiene correlativo, salió: se usa tal cual;
   *  - si es un borrador del mismo tipo y con lo mismo encargado, se usa;
   *  - si no, se descarta y el retiro sigue con la clave del intento siguiente.
   */
  private async laVentaQueSeCobra(encargo: Encargo, tipoDocumento?: string): Promise<CrearComprobanteBorradorInput> {
    const datos = await this.ventaDelEncargo(encargo, tipoDocumento);
    const { venta, sirve } = await this.ventaDeLaClave(encargo, datos);
    if (venta === null || sirve) return datos;
    if (venta.estado.esBorrador() && this.descartar !== undefined) {
      await this.descartar.execute({ documentoId: venta.id.toString() });
    }
    const hecho = await this.encargos.actualizarBajoCandado(encargo.id, (e) => e.otroIntentoDelRetiro());
    if (hecho === null) throw new EncargoNoEncontradoException(encargo.id.toString());
    // La copia de esta entrega sigue con la clave nueva.
    while ((encargo.intentoDelRetiro ?? 0) < hecho.resultado) encargo.otroIntentoDelRetiro();
    return { ...datos, claveIdempotencia: encargo.claveDelRetiro };
  }

  /** La venta que ya existe con la clave del retiro de ahora, y si sirve para este retiro. */
  private async ventaDeLaClave(
    encargo: Encargo,
    datos: CrearComprobanteBorradorInput,
  ): Promise<{ venta: ComprobanteVenta | null; sirve: boolean }> {
    if (this.comprobantes === undefined) return { venta: null, sirve: true };
    const venta = await this.comprobantes.buscarPorClave(encargo.claveDelRetiro);
    if (venta === null) return { venta: null, sirve: true };
    if (venta.correlativo !== null) return { venta, sirve: true };
    return { venta, sirve: venta.estado.esBorrador() && esElMismoBorrador(venta, datos) };
  }

  /**
   * La clave de la venta del retiro que vale hoy (ver `Encargo.claveDelRetiro`):
   * con ella se reconoce el reintento de un retiro cuya venta ya salió.
   */
  async claveDelRetiro(id: string): Promise<string> {
    const encargo = await this.encargos.buscarPorId(UniqueEntityId.desde(id));
    if (encargo === null) throw new EncargoNoEncontradoException(id);
    return encargo.claveDelRetiro;
  }

  /** La venta que sale al entregar: la misma para cobrarla y para decir cuánto es. */
  private async ventaDelEncargo(encargo: Encargo, tipoDocumento?: string): Promise<CrearComprobanteBorradorInput> {
    // La tasa de cada producto, la misma con la que sale en el mostrador: un
    // exento encargado también es exento. Lo hecho a pedido va con 19%.
    const conProducto = encargo.items.flatMap((i) => (i.productoId === null ? [] : [i.productoId.toString()]));
    const tasas = this.tasas !== undefined && conProducto.length > 0
      ? await this.tasas.tasasDe(conProducto)
      : new Map<string, string>();

    return {
      tipoDocumento: tipoDocumento ?? 'boleta',
      clienteId: encargo.clienteId.toString(),
      fecha: new Date(),
      formaPago: 'contado',
      lineas: encargo.items.map((i) => ({
        productoId: i.productoId?.toString() ?? null,
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        precioUnitarioBruto: i.precioUnitario.pesos,
        tasaIva: (i.productoId !== null ? tasas.get(i.productoId.toString()) : undefined) ?? '19',
      })),
      // El encargo se retira UNA vez: si el mostrador reintenta, no salen dos
      // boletas por la misma torta.
      claveIdempotencia: encargo.claveDelRetiro,
    };
  }


  private async emitirYCobrar(
    encargo: Encargo,
    input: { tipoDocumento?: string; cuentaId?: string | null; medioPago?: string },
  ): Promise<{ ventaId: string; sobrante: number; total: number }> {
    const datos = await this.laVentaQueSeCobra(encargo, input.tipoDocumento);
    // LAS CUENTAS SE MIRAN ANTES DE EMITIR (hallazgo H1 del 03-12-2026). Antes
    // un medio sin cuenta recién fallaba al cobrar el saldo, con la boleta ya
    // emitida y el abono ya imputado: el encargo quedaba trabado. Ahora, si
    // alguno de los medios que se van a mover (el del retiro y los del abono)
    // no tiene a qué cuenta ir, el retiro se rechaza sin emitir nada.
    if (this.caja?.comprobarCuentas !== undefined && (input.cuentaId != null || input.medioPago != null)) {
      const medio = input.medioPago ?? 'efectivo';
      const sinCuenta = input.cuentaId == null || input.cuentaId === '';
      const medios = new Set<string>(sinCuenta ? [medio] : []);
      for (const [delAbono, pesos] of Object.entries(encargo.abonoPorMedio)) {
        if (pesos > 0 && (delAbono !== medio || sinCuenta)) medios.add(delAbono);
      }
      // La cuenta elegida a mano también (03-12-2026): una que no existe o
      // está desactivada recién fallaba al cobrar, con la boleta ya emitida.
      const cuentas = input.cuentaId == null || input.cuentaId === '' ? [] : [input.cuentaId];
      if (medios.size > 0 || cuentas.length > 0) {
        await this.caja.comprobarCuentas([...medios], undefined, cuentas);
      }
    }
    const { id: ventaId } = await this.crearBorrador.execute(datos);
    await this.emitir.execute({ documentoId: ventaId });
    const venta = await this.consultar.execute(ventaId);
    const total = venta?.totales.total ?? encargo.total.pesos;
    let sobrante = 0;

    if (this.caja !== undefined && (input.cuentaId != null || input.medioPago != null)) {
      const medio = input.medioPago ?? 'efectivo';
      const corto = encargo.id.toString().slice(0, 8);
      // EL ABONO SE COBRA CON SU MEDIO (23-10-2026). Antes la venta se cobraba
      // entera con el medio del retiro, y el abono en efectivo aparecía en los
      // informes como débito. Ahora la parte del abono que entró con OTRO
      // medio se imputa a la venta con ese medio, y se saca de la misma cuenta
      // en el mismo momento (ya había entrado el día que la dejó): en el cajón
      // no cambia nada, en los informes dice con qué se pagó.
      //
      // EL ABONO PAGA HASTA LO QUE VALE LA VENTA (24-10-2026). Una promoción
      // puede dejar la venta más barata que lo que ya abonó: antes se le
      // imputaba el abono entero y el encargo no se podía entregar. Ahora se
      // aplica hasta el total, y lo que sobra se le devuelve (abajo).
      //
      // EL REINTENTO COBRA LO MISMO, CON EL MEDIO QUE SEA (hallazgo H1 del
      // 03-12-2026). Antes el abono del mismo medio que el retiro iba sumado al
      // cobro del saldo: un intento con transferencia imputaba el abono en
      // efectivo y fallaba en el saldo, y el reintento con efectivo cobraba el
      // total con la clave del saldo, que excedía lo pendiente, para siempre.
      // Ahora cada medio del abono se imputa con su propia clave, sea o no el
      // del retiro, y el cobro del saldo es siempre el total menos eso: los
      // montos no dependen del medio que se elija al reintentar.
      let porAplicar = Math.min(encargo.senia.pesos, total);
      const aplicable = porAplicar;
      const sinAplicar: Array<[string, number]> = [];
      const conMedio = Object.entries(encargo.abonoPorMedio).filter(([, pesos]) => pesos > 0);
      for (const [delAbono, pesos] of conMedio) {
        const aplica = Math.min(pesos, porAplicar);
        if (pesos - aplica > 0) sinAplicar.push([delAbono, pesos - aplica]);
        if (aplica <= 0) continue;
        porAplicar -= aplica;
        // El del mismo medio que el retiro sale de la caja que eligió la pantalla.
        const cuenta = delAbono === medio ? (input.cuentaId ?? undefined) : undefined;
        await this.caja.registrarCobro({
          ventaId,
          clienteId: encargo.clienteId.toString(),
          monto: aplica,
          medioPago: delAbono,
          ...(cuenta !== undefined ? { cuentaId: cuenta } : {}),
          claveIdempotencia: `encargo:${encargo.id.toString()}:cobro:${delAbono}`,
        });
        await this.caja.registrarMovimiento({
          ...(cuenta !== undefined ? { cuentaId: cuenta } : {}),
          delta: -aplica,
          concepto: `Abono ya cobrado del encargo (${corto})`,
          medioPago: delAbono,
          referenciaId: `encargo:${encargo.id.toString()}:senia-aplicada:${delAbono}`,
        });
      }
      const yaCobrado = aplicable - porAplicar;
      // Lo que va con el medio del retiro: el saldo, más el abono del que no se
      // sabe el medio (los de antes del 23-10).
      if (total - yaCobrado > 0) {
        await this.caja.registrarCobro({
          ventaId,
          clienteId: encargo.clienteId.toString(),
          monto: total - yaCobrado,
          medioPago: medio,
          cuentaId: input.cuentaId ?? undefined,
          // Un cobro por encargo: el reintento devuelve el que ya entró.
          claveIdempotencia: `encargo:${encargo.id.toString()}:cobro`,
        });
      }
      const seniaSinMedio = porAplicar;
      if (seniaSinMedio > 0) {
        // La seña ya había entrado el día que la dejó: sin sacarla, entraría
        // dos veces y el arqueo del día del retiro daría de más.
        await this.caja.registrarMovimiento({
          cuentaId: input.cuentaId ?? undefined,
          delta: -seniaSinMedio,
          concepto: `Abono ya cobrado del encargo (${corto})`,
          medioPago: medio,
          referenciaId: `encargo:${encargo.id.toString()}:senia-aplicada`,
        });
      }
      // LO QUE SOBRÓ DEL ABONO se le devuelve: sale de la caja con el medio con
      // que entró (primero lo que no se alcanzó a aplicar de cada medio, el
      // resto con el del retiro). La pantalla avisa cuánto devolverle.
      sobrante = encargo.senia.pesos - aplicable;
      let porDevolver = sobrante;
      for (const [otro, pesos] of sinAplicar) {
        const devuelve = Math.min(pesos, porDevolver);
        if (devuelve <= 0) continue;
        porDevolver -= devuelve;
        await this.caja.registrarMovimiento({
          ...(otro === medio && input.cuentaId != null ? { cuentaId: input.cuentaId } : {}),
          delta: -devuelve,
          concepto: `Abono que sobró del encargo, devuelto al cliente (${corto})`,
          medioPago: otro,
          referenciaId: `encargo:${encargo.id.toString()}:sobrante:${otro}`,
        });
      }
      if (porDevolver > 0) {
        await this.caja.registrarMovimiento({
          cuentaId: input.cuentaId ?? undefined,
          delta: -porDevolver,
          concepto: `Abono que sobró del encargo, devuelto al cliente (${corto})`,
          medioPago: medio,
          referenciaId: `encargo:${encargo.id.toString()}:sobrante`,
        });
      }
    }

    return { ventaId, sobrante, total };
  }
}

/** El borrador de un intento anterior es esta misma venta: del mismo tipo y con lo mismo encargado. */
function esElMismoBorrador(venta: ComprobanteVenta, datos: CrearComprobanteBorradorInput): boolean {
  if (venta.tipoDocumento.codigo !== datos.tipoDocumento) return false;
  const lineas = datos.lineas ?? [];
  if (venta.lineas.length !== lineas.length) return false;
  return venta.lineas.every((l, i) => {
    const pedida = lineas[i];
    return (
      (l.productoId?.toString() ?? null) === (pedida.productoId ?? null) &&
      l.descripcion === pedida.descripcion.trim() &&
      l.cantidad === pedida.cantidad &&
      (l.precioUnitarioBruto?.pesos ?? null) === (pedida.precioUnitarioBruto ?? null)
    );
  });
}
