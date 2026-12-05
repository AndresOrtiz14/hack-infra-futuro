import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { diaChileno } from '@shared/domain/dia-chileno';
import { ResumenCierre } from '../../domain/value-objects/resumen-cierre.vo';
import { Billetaje } from '../../domain/value-objects/billetaje.vo';
import { armarLineasDeCierre, esperadoPorMedio } from './lineas-de-cierre';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { ArqueoDeCajaPort } from '../ports/arqueo-de-caja.port';
import { SinCobroDelTurno, VentasSinCobroPort } from '../ports/ventas-sin-cobro.port';
import {
  anotarEnEfectivo,
  conceptoDelDescuadre,
  conceptoDelRetiroAlCerrar,
  referenciaDelDescuadre,
  referenciaDelRetiroAlCerrar,
} from './descuadre-al-cerrar';
import {
  BilletajeInvalidoException,
  CierreCajaNoEncontradoException,
  CierreModificadoException,
  CierreYaCerradoException,
  HayVentasSinCobroException,
  RetiroInvalidoException,
} from '../../tesoreria.exceptions';

export interface CerrarCajaInput {
  cierreId: string;
  /** Lo que el cajero CONTÓ en el cajón. Es el único número que aporta él. */
  contado: number;
  /** El conteo corte por corte, si lo hizo: { "10000": 3, "500": 8 }. */
  billetaje?: Record<string, number> | null;
  /**
   * C2: lo declarado para los OTROS medios (tarjeta, transferencia, cheque):
   * el total del voucher de la máquina, la suma de comprobantes. Sin esto se
   * cierra como antes (solo efectivo) y esas líneas quedan sin declaración.
   */
  declarados?: Array<{ medio: string; monto: number; operaciones?: number | null }>;
  /** Cuándo se cierra (reloj explícito, lo pone el controller). */
  fecha: Date;
  /**
   * CUÁNTO QUEDA EN EL CAJÓN PARA MAÑANA (03-11-2026). Lo demás se lo lleva:
   * se anota solo como "Retiro al cerrar la caja". Sin esto, nada se retira
   * (las pantallas de antes).
   */
  dejaEnCajon?: number | null;
  /**
   * CERRAR IGUAL CON VENTAS DEL TURNO SIN COBRO (02-12-2026). Solo vale para
   * un administrador, y queda en la bitácora. Es la salida para no dejar a
   * nadie trabado; lo normal es cobrarlas o anularlas antes.
   */
  cerrarConVentasSinCobro?: boolean;
  /** Si quien cierra es administrador (lo pone el controller desde la sesión). */
  esAdmin?: boolean;
}

export interface CerrarCajaOutput {
  /**
   * Solo cuando un administrador cerró igual con ventas del turno sin cobro:
   * cuántas y por cuánto. Es lo que anota la bitácora.
   */
  cerradaConVentasSinCobro?: SinCobroDelTurno;
  /** El veredicto del arqueo de EFECTIVO: 0 cuadró, negativo faltó, positivo sobró. */
  descuadre: number;
  enCajon: number;
  contado: number;
  /** C2: el veredicto por medio. `descuadre` null = ese medio no se declaró. */
  lineas: Array<{ medio: string; esperado: number; declarado: number | null; descuadre: number | null; operaciones: number | null }>;
  /** C2: hubo cobros con tarjeta y se cerró sin voucher (o con $0). */
  sinVoucher: boolean;
  /**
   * LO QUE NO QUEDÓ ANOTADO (#76 de la lista del 29-11), en palabras para el
   * cajero. El cierre ya quedó grabado; si el movimiento del descuadre o el del
   * retiro falló, la apertura siguiente lo asienta, pero ya no pasa en
   * silencio: la pantalla lo dice. Vacío si todo quedó.
   */
  avisos: string[];
}

/**
 * Cierra la caja del día. El cajero aporta UN dato: cuánto contó (con su
 * billetaje si contó por cortes). Todo lo demás — saldo inicial, cobros,
 * egresos, ventas — lo calcula el servidor desde el kardex, con los mismos
 * números que mostró el arqueo en vivo.
 *
 * Antes el navegador mandaba los cinco totales y acá se le creía todo: un
 * front con un bug (o un curioso con la consola abierta) grababa un cierre
 * que decía lo que quisiera. Publica caja.cerrada; el descuadre lo detecta el
 * resumen y dispara la notificación P9.
 */
export class CerrarCajaUseCase {
  constructor(
    private readonly cierres: CierreCajaRepository,
    private readonly cuentas: CuentaRepository,
    private readonly arqueo: ArqueoDeCajaPort,
    private readonly publisher: EventPublisher,
    /** Las ventas del turno sin cobro. Sin él (pruebas viejas) no se revisa. */
    private readonly ventasSinCobro?: VentasSinCobroPort,
  ) {}

  async execute(input: CerrarCajaInput): Promise<CerrarCajaOutput> {
    const cierre = await this.cierres.buscarPorId(UniqueEntityId.desde(input.cierreId));
    if (cierre == null) {
      throw new CierreCajaNoEncontradoException(input.cierreId);
    }

    // El billetaje, si vino, tiene que sumar EXACTO lo declarado: si el conteo
    // dice otra cosa que el total, uno de los dos está mal y cerrar igual
    // grabaría un arqueo que nadie hizo.
    const billetaje = this.billetajeValidado(input);
    const seLleva = this.loQueSeLleva(input);
    const cerradaConVentasSinCobro = await this.revisarVentasSinCobro(cierre.id.toString(), cierre.estado.esAbierto(), input);

    // EL CORTE DE ARRIBA ES LA HORA DEL CIERRE (P2): lo que entre después de
    // este instante cae entero del lado del turno siguiente. Sin corte, un
    // cobro que entraba mientras el cajero contaba quedaba dentro del cajón
    // pero fuera del resumen congelado, y el sobrante se le anotaba al cajero
    // para siempre en su ficha de descuadres.
    const calculado = await this.arqueo.calcular(cierre.cuentaId.toString(), cierre.fecha, input.fecha, cierre.corteDelLocal);
    let saldoInicial = cierre.saldoAlAbrir?.pesos ?? null;
    if (saldoInicial === null) {
      const cuenta = await this.cuentas.buscarPorId(cierre.cuentaId);
      saldoInicial = (cuenta?.saldo.pesos ?? 0) - calculado.deltaTotal;
    }

    // Solo efectivo en cobros y egresos: el descuadre se calcula contra lo que
    // hay que CONTAR, y lo que entró por tarjeta no está en el cajón.
    const resumen = ResumenCierre.crear({
      cobros: Money.desdePesos(calculado.entradasEfectivo),
      egresos: Money.desdePesos(calculado.salidasEfectivo),
      ventasDelDia: Money.desdePesos(calculado.ventasDelDia),
      saldoInicial: Money.desdePesos(saldoInicial),
      saldoFinal: Money.desdePesos(input.contado),
    });
    // C2: el cuadre por medio, con la MISMA cuenta que mostró el arqueo en vivo.
    const lineas = armarLineasDeCierre(esperadoPorMedio(calculado, saldoInicial), input.contado, input.declarados);
    // "Sin voucher": hubo cobros con tarjeta y el cajero no declaró nada o
    // declaró $0. No se bloquea (la máquina se queda sin papel), se marca.
    const tarjeta = lineas.find((l) => l.medio === 'tarjeta');
    const sinVoucher =
      tarjeta !== undefined && tarjeta.esperado.pesos > 0 && (tarjeta.declarado === null || tarjeta.declarado.pesos === 0);

    // Lo que se lleva queda escrito en el cierre, en la misma escritura: si su
    // movimiento de caja falla más abajo, la apertura siguiente lo asienta.
    const retiroAlCerrar = seLleva > 0 ? Money.desdePesos(seLleva) : null;
    cierre.cerrar(resumen, { billetaje, cerradoEn: input.fecha, lineas, sinVoucher, retiroAlCerrar }); // lanza si ya estaba cerrado
    // `cerrar()` valida sobre la COPIA en memoria, que se leyó sin lock: dos
    // cierres del mismo turno ven los dos 'abierto'. El árbitro real es el
    // UPDATE condicional por versión del repositorio (P4): el segundo afecta
    // cero filas y acá se le traduce al error que el cajero entiende — "este
    // turno ya se cerró" — releyendo el estado que ganó. Antes el segundo
    // PISABA el arqueo del primero y salían dos avisos de caja cerrada.
    try {
      await this.cierres.guardar(cierre);
    } catch (error) {
      if (error instanceof CierreModificadoException) {
        const fresco = await this.cierres.buscarPorId(cierre.id);
        if (fresco !== null && !fresco.estado.esAbierto()) {
          throw new CierreYaCerradoException(diaChileno(fresco.fecha));
        }
      }
      throw error;
    }
    await this.publisher.publish(cierre.pullDomainEvents());

    // LA CAJA QUEDA EN LO CONTADO: el descuadre entra al kardex (ver
    // `descuadre-al-cerrar.ts`). Si esto falla, el cierre ya quedó bien
    // grabado y no se le devuelve un error al cajero por algo que no puede
    // arreglar: la apertura siguiente asienta el mismo descuadre, con la misma
    // referencia, antes de comparar lo que se cuenta.
    const descuadre = resumen.descuadre().pesos;
    const avisos: string[] = [];
    if (descuadre !== 0) {
      const quedo = await anotarEnEfectivo(this.cuentas, this.publisher, {
        cuentaId: cierre.cuentaId,
        delta: descuadre,
        concepto: conceptoDelDescuadre(descuadre),
        referenciaId: referenciaDelDescuadre(cierre.id.toString()),
        // Siempre DESPUÉS del corte: así no entra en el turno que se cerró.
        fecha: new Date(Math.max(Date.now(), input.fecha.getTime() + 1)),
      }).catch(() => false);
      if (!quedo) {
        avisos.push(
          `El ${descuadre < 0 ? 'faltante' : 'sobrante'} de ${conPuntos(Math.abs(descuadre))} no quedó anotado en la caja todavía. ` +
            'El cierre sí quedó; se anota solo cuando abras la caja de nuevo.',
        );
      }
    }

    // Después del descuadre: el retiro sale de lo contado, que ya es lo anotado.
    // Si falla no se le devuelve el error al cajero (el cierre ya quedó): el
    // monto está en el cierre y la apertura siguiente lo asienta con la misma
    // referencia, antes de comparar lo que se cuenta (revisión del 28-11).
    if (seLleva > 0) {
      const quedo = await anotarEnEfectivo(this.cuentas, this.publisher, {
        cuentaId: cierre.cuentaId,
        delta: -seLleva,
        concepto: conceptoDelRetiroAlCerrar(seLleva),
        referenciaId: referenciaDelRetiroAlCerrar(cierre.id.toString()),
        fecha: new Date(Math.max(Date.now(), input.fecha.getTime() + 2)),
      }).catch(() => false);
      if (!quedo) {
        avisos.push(
          `Lo que te llevaste (${conPuntos(seLleva)}) no quedó anotado como retiro todavía. ` +
            'Quedó escrito en el cierre y se anota solo cuando abras la caja de nuevo.',
        );
      }
    }

    return {
      ...(cerradaConVentasSinCobro === null ? {} : { cerradaConVentasSinCobro }),
      descuadre,
      enCajon: saldoInicial + calculado.entradasEfectivo - calculado.salidasEfectivo,
      contado: input.contado,
      lineas: lineas.map((l) => ({ ...l.aRegistro(), descuadre: l.descuadre()?.pesos ?? null })),
      sinVoucher,
      avisos,
    };
  }

  /**
   * NO SE CIERRA CON VENTAS DEL TURNO SIN COBRO (02-12-2026). Lo frenaba solo
   * la pantalla (hallazgos K y 1.2): por la API, o desde una pantalla vieja,
   * se cerraba igual. Es la misma lista que la bandeja (`VentasSinCobroPort`),
   * así que lo que el servidor frena es lo que la pantalla muestra.
   *
   * Un administrador puede cerrar igual con `cerrarConVentasSinCobro`: lo que
   * devuelve es lo que se dejó sin cobrar, para la bitácora. Un turno que ya
   * no está abierto no se revisa: `cerrar()` contesta lo de siempre.
   */
  private async revisarVentasSinCobro(
    cierreId: string,
    abierto: boolean,
    input: CerrarCajaInput,
  ): Promise<SinCobroDelTurno | null> {
    if (this.ventasSinCobro === undefined || !abierto) return null;
    const delTurno = await this.ventasSinCobro.delTurno(cierreId);
    if (delTurno.cantidad === 0) return null;
    const esAdmin = input.esAdmin === true;
    if (input.cerrarConVentasSinCobro === true && esAdmin) return delTurno;
    throw new HayVentasSinCobroException(delTurno.cantidad, delTurno.pendiente, esAdmin);
  }

  /**
   * Lo que se lleva = lo contado menos lo que deja. Se valida ANTES de cerrar:
   * dejar más de lo que hay no es un retiro, es un error de tipeo.
   */
  private loQueSeLleva(input: CerrarCajaInput): number {
    if (input.dejaEnCajon === undefined || input.dejaEnCajon === null) return 0;
    if (input.dejaEnCajon > input.contado) {
      throw new RetiroInvalidoException(
        `Contaste ${conPuntos(input.contado)} y no se puede dejar más que eso (${conPuntos(input.dejaEnCajon)}). Revisa lo que dejas para mañana.`,
      );
    }
    return input.contado - input.dejaEnCajon;
  }

  private billetajeValidado(input: CerrarCajaInput): Billetaje | null {
    if (input.billetaje == null || Object.keys(input.billetaje).length === 0) {
      return null;
    }
    const billetaje = Billetaje.crear(input.billetaje);
    const total = billetaje.total().pesos;
    if (total !== input.contado) {
      throw new BilletajeInvalidoException(
        `el conteo suma $${total} pero se declaró $${input.contado} contado`,
      );
    }
    return billetaje;
  }
}

/** $1.234.567, con el punto de miles chileno. */
function conPuntos(pesos: number): string {
  return `$${String(Math.round(pesos)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}
