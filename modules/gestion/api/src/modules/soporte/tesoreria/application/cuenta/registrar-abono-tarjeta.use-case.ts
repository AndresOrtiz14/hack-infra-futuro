import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository, ResultadoTransferencia } from '../../domain/repositories/cuenta.repository';
import {
  CuentaNoEncontradaException,
  AbonoDeTarjetaInvalidoException,
  DepositoQueSePisaException,
  MedioSinCuentaConfiguradaException,
} from '../../tesoreria.exceptions';
import {
  AbonoDeTarjeta,
  AbonosDeTarjetaPort,
  ConciliacionDeTarjetaPort,
  MedioDelAbono,
  RECLAMO_DE_ABONO_VIVO_SEG,
} from '../ports/abonos-de-tarjeta.port';
import { CATEGORIA_COMISIONES_DE_TARJETA, RegistroDeGastosPort } from '../ports/registro-de-gastos.port';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { aFechaLocal } from '../fecha-local';

export interface RegistrarAbonoTarjetaInput {
  /** Lo que dice el banco que entró, entero. */
  montoAbonado: number;
  /** El día del abono. */
  fecha: Date;
  /** El período que el abono cubre (opcional). Si viene, lo vendido con tarjeta ahí es lo que se concilia. */
  desde?: Date | null;
  hasta?: Date | null;
  /**
   * Lo que el usuario concilia contra este abono, si prefiere declararlo en vez
   * de calcularlo por período (por ejemplo, lo que dice el portal de Transbank).
   * Manda sobre el período si vienen los dos.
   */
  montoConciliado?: number | null;
  /**
   * De qué medio es el depósito: solo débito, solo crédito o los dos juntos.
   * Con período, se concilia contra lo vendido con ESE medio. Sin este dato,
   * 'ambos' (lo de siempre).
   */
  medio?: MedioDelAbono | null;
  /** La cuenta de "Transbank por cobrar". Si no viene, la configurada para el medio del depósito (C1). */
  origenId?: string | null;
  /** El banco al que llegó la plata. */
  destinoId: string;
  /** Dos llamadas con la misma clave son UN solo abono. */
  clave?: string;
}

export interface RegistrarAbonoTarjetaOutput {
  abono: AbonoDeTarjeta;
  saldoOrigen: number;
  saldoDestino: number;
}

/** Lo que ve el que llegó segundo mientras el primero todavía trabaja. */
const RECLAMO_VIVO =
  'Ese depósito del banco ya se está registrando en otra pantalla. Espera unos segundos y revisa el listado antes de reintentar.';

/**
 * EL ABONO DE TRANSBANK (C4-RF2): la plata de la tarjeta llegó al banco.
 *
 * Es UNA operación de dos partes:
 * 1. Transferencia atómica de "Transbank por cobrar" al Banco por lo abonado
 *    (lo que dice el banco, tal cual: Transbank unifica días y medios y
 *    descuenta la comisión antes de depositar, C4-RN3).
 * 2. Si se conció un monto (por período o declarado) mayor que lo abonado, la
 *    diferencia es la comisión y va como GASTO en "Comisiones de tarjeta" con
 *    `cuentaId` = "Transbank por cobrar" (C4-RN2): tesorería la descuenta de
 *    esa cuenta por el camino que ya existe (`gasto.registrado`). Las dos
 *    partes juntas dejan "por cobrar" en cero para ese abono.
 *
 * POR QUÉ NO ES UNA SOLA TRANSACCIÓN DE BASE: la transferencia es de
 * tesorería y el gasto es de COMPRAS; son dos módulos, dos agregados, dos
 * caminos de eventos. Lo que se garantiza es por COMPENSACIÓN: si el gasto
 * falla después de la transferencia, se revierte la transferencia con la
 * inversa (Banco → "por cobrar", referencia con sufijo `:reversa`) y el error
 * sube. El siguiente que lea esto va a querer "arreglarlo" metiendo la
 * comisión dentro de la transferencia: NO, porque el gasto ya la resta de
 * "por cobrar" y se descontaría dos veces.
 *
 * El abono NO toca el cierre del día ni sus líneas (C4-RN1): el día cierra
 * contra el voucher, el mes cierra contra el banco.
 */
export class RegistrarAbonoTarjetaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly conciliacion: ConciliacionDeTarjetaPort,
    private readonly gastos: RegistroDeGastosPort,
    private readonly abonos: AbonosDeTarjetaPort,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(pedido: RegistrarAbonoTarjetaInput): Promise<RegistrarAbonoTarjetaOutput> {
    // `input` puede quedar reemplazado más abajo por los datos del reclamo que
    // se retoma (ver ahí el porqué); `pedido` es lo que llegó en la request.
    let input = pedido;
    const montoPedido = Money.desdePesos(pedido.montoAbonado);
    if (montoPedido.esNegativo() || montoPedido.esCero()) {
      throw new AbonoDeTarjetaInvalidoException('Lo que depositó el banco tiene que ser mayor que cero');
    }
    const clave = input.clave?.trim() || UniqueEntityId.crear().toString();

    // Idempotencia: el mismo abono dos veces es uno. Un intento que se revirtió
    // no se reintenta con la misma clave (la reversa ya quedó en el kardex):
    // se pide una clave nueva para que el rastro sea legible.
    //
    // Un previo 'en-curso' se RETOMA solo si su reclamo ya está muerto. Antes
    // se seguía de largo sin arbitraje, y ese era justamente el duplicado más
    // común: el segundo toque del doble clic llega 300 ms después, con el
    // claim del primero ya commiteado y visible, así que entraba por esta
    // puerta y corría el flujo entero EN PARALELO con el dueño (que sigue
    // transfiriendo y registrando el gasto, segundos). Ahora la base arbitra
    // con la hora del reclamo: el vivo no se toca y al de al lado se le dice
    // que espere.
    const previo = await this.abonos.buscarPorClave(clave);
    if (previo !== null) {
      const terminado = await this.respuestaSiTermino(previo);
      if (terminado !== null) {
        return terminado;
      }
      if (!(await this.abonos.retomar(clave, RECLAMO_DE_ABONO_VIVO_SEG))) {
        // O el reclamo está vivo, o el dueño terminó entre las dos consultas.
        const ganador = await this.abonos.buscarPorClave(clave);
        const yaEsta = ganador === null ? null : await this.respuestaSiTermino(ganador);
        if (yaEsta !== null) {
          return yaEsta;
        }
        throw new AbonoDeTarjetaInvalidoException(RECLAMO_VIVO);
      }
      // RETOMAR COMPLETA EL MISMO ABONO, con los datos CON QUE SE RECLAMÓ.
      // La clave identifica un acto, no un formulario: si entre el intento que
      // se cayó y este reintento el usuario corrigió el monto, la
      // transferencia ya se hizo (o se hará) por el monto original —su
      // referencia es la clave— y dejar que el segundo pisara comisión y
      // conciliado dejaba el registro contando una cosa y el kardex otra.
      input = {
        ...input,
        montoAbonado: previo.montoAbonado,
        montoConciliado: previo.montoConciliado ?? input.montoConciliado ?? null,
        medio: previo.medio,
        origenId: previo.origenId,
        destinoId: previo.destinoId,
      };
    }
    const abonado = Money.desdePesos(input.montoAbonado);

    const origenId = input.origenId ? UniqueEntityId.desde(input.origenId) : await this.cuentaDeLaMaquina(input.medio ?? 'ambos');
    const destinoId = UniqueEntityId.desde(input.destinoId);
    if (origenId.equals(destinoId)) {
      throw new AbonoDeTarjetaInvalidoException('El banco tiene que ser otra cuenta, no la misma de "por cobrar"');
    }

    // Lo que se concilia: declarado, o lo vendido con tarjeta en el período. Sin
    // ninguno de los dos, no hay comisión que calcular (C4-RN3).
    const periodo = input.desde && input.hasta ? { desde: input.desde, hasta: input.hasta } : null;
    const medio: MedioDelAbono = input.medio ?? 'ambos';
    let conciliado: number | null = input.montoConciliado ?? null;
    if (conciliado === null && periodo !== null) {
      // Solo lo vendido con el medio del depósito: si la máquina deposita el
      // débito aparte, sumarle el crédito del mismo período (que llega otro
      // día) contaba como comisión todo el crédito.
      // Y solo lo cobrado con ESTA máquina (lo que entró a su "por cobrar"):
      // con dos máquinas en el local, el depósito de una no se concilia contra
      // las ventas de la otra.
      const vendido = await this.conciliacion.vendidoConTarjeta(periodo.desde, periodo.hasta, { cuentaId: origenId.toString() });
      conciliado = medio === 'debito' ? vendido.debito : medio === 'credito' ? vendido.credito : vendido.debito + vendido.credito;
    }
    if (conciliado !== null && conciliado < abonado.pesos) {
      throw new AbonoDeTarjetaInvalidoException(
        `El banco depositó $${abonado.pesos.toLocaleString('es-CL')} ` +
          `pero lo vendido${enPalabras(medio)} que cubre suma $${conciliado.toLocaleString('es-CL')}: ` +
          'un depósito del banco no puede ser mayor que lo vendido que cubre. Revisa el período o el monto.',
      );
    }
    // DOS DEPÓSITOS NO CUBREN LOS MISMOS DÍAS CON EL MISMO MEDIO: cada uno
    // concilia contra lo vendido en su período, y la comisión de esos días se
    // anotaba dos veces. El de débito y el de crédito del mismo día sí
    // conviven. Se mira antes de reclamar la clave: un rechazo acá no deja nada
    // pegado. (Dos depósitos que se pisan mandados en el mismo instante pueden
    // pasar los dos; el reporte de conciliación los muestra lado a lado.)
    //
    // Solo contra los de LA MISMA CUENTA y el mismo local: antes miraba el
    // negocio entero, y el depósito del local Norte (o de la otra máquina)
    // bloqueaba el del Centro por los mismos días.
    if (periodo !== null) {
      const pisado = (
        await this.abonos.cubrenElPeriodo(periodo.desde, periodo.hasta, { origenIds: [origenId.toString()] })
      ).find(
        (otro) => otro.clave !== clave && otro.desde !== null && otro.hasta !== null && seCruzan(otro.medio, medio),
      );
      if (pisado !== undefined) {
        throw new DepositoQueSePisaException({
          fecha: pisado.fecha,
          desde: pisado.desde as string,
          hasta: pisado.hasta as string,
          medio: pisado.medio,
        });
      }
    }
    const comision = conciliado === null ? null : conciliado - abonado.pesos;
    const etiquetaPeriodo =
      (periodo ? `${fechaCorta(periodo.desde)} al ${fechaCorta(periodo.hasta)}` : fechaCorta(input.fecha)) + enPalabras(medio);
    const referenciaBase = `abono-tarjeta:${clave}`;

    // 0) LA CLAVE SE RECLAMA ANTES DE MOVER PLATA (P5), con el único
    // (tenant, clave) de la base como árbitro. Antes el único chequeo era el
    // `buscarPorClave` de arriba, y dos requests verdaderamente en paralelo
    // (dos pestañas, un reintento del navegador) lo pasaban los DOS en null:
    // la transferencia la salvaba su propia idempotencia, pero la comisión se
    // registraba como gasto DOS veces y "Transbank por cobrar" quedaba con
    // menos plata de la que corresponde. Ahora solo el dueño del reclamo sigue.
    // El id del abono es UNO por clave: el del reclamo (o el del intento que
    // quedó a medias). Todo `guardar` posterior es la transición de ESA fila
    // — devolver otro id haría que el reintento pareciera otro abono.
    let abonoId = previo?.id ?? null;
    if (previo === null) {
      const reclamo = this.abono(clave, input, origenId, destinoId, conciliado, comision, null, 'en-curso');
      const reclamada = await this.abonos.reclamar(reclamo);
      abonoId = reclamo.id;
      if (!reclamada) {
        // Otro request ganó la clave entre el buscarPorClave y acá. Si ya
        // terminó, este reintento devuelve lo que quedó; si sigue trabajando,
        // se le dice al usuario que espere en vez de duplicar nada.
        const ganador = await this.abonos.buscarPorClave(clave);
        const yaEsta = ganador === null ? null : await this.respuestaSiTermino(ganador);
        if (yaEsta !== null) {
          return yaEsta;
        }
        throw new AbonoDeTarjetaInvalidoException(RECLAMO_VIVO);
      }
    }

    // 1) La transferencia, con el saldo validado ADENTRO del lock (C4-RN4): es
    // el único lugar donde el saldo que se lee es el que se va a escribir. Si
    // el rechazo sale de acá (saldo insuficiente), NADA se movió: se suelta el
    // reclamo para que la clave sirva al reintento corregido.
    let resultado;
    try {
      resultado = await this.transferir(origenId, destinoId, referenciaBase, abonado, comision, etiquetaPeriodo);
    } catch (error) {
      await this.liberarPropio(clave, abonoId);
      throw error;
    }
    if (resultado.estado === 'cuenta-no-encontrada') {
      await this.liberarPropio(clave, abonoId);
      throw new CuentaNoEncontradaException(`${origenId.toString()} o ${destinoId.toString()}`);
    }
    if (resultado.estado === 'ya-aplicado') {
      // La transferencia entró pero el registro del abono no alcanzó a
      // completarse (proceso caído en el medio). Se completa lo que falta —
      // idempotente: la comisión deriva su gasto de la clave.
      return this.completarSinTransferir(clave, abonoId, input, origenId, destinoId, conciliado, comision, etiquetaPeriodo);
    }
    await this.publisher.publish([...resultado.origen.pullDomainEvents(), ...resultado.destino.pullDomainEvents()]);

    // 2) La comisión como gasto. Si falla, se deshace la transferencia.
    let gastoId: string | null = null;
    if (comision !== null && comision > 0) {
      try {
        gastoId = await this.registrarComision(clave, comision, input.fecha, origenId, etiquetaPeriodo);
      } catch (error) {
        await this.revertir(referenciaBase, origenId, destinoId, abonado, etiquetaPeriodo);
        await this.abonos.guardar(
          this.abono(clave, input, origenId, destinoId, conciliado, comision, null, 'revertido', abonoId),
        );
        throw error;
      }
    }

    const abono = this.abono(clave, input, origenId, destinoId, conciliado, comision, gastoId, 'registrado', abonoId);
    await this.abonos.guardar(abono);
    return { abono, saldoOrigen: resultado.origen.saldo.pesos, saldoDestino: resultado.destino.saldo.pesos };
  }

  /**
   * DE QUÉ CUENTA SALE EL DEPÓSITO cuando la pantalla no lo dice: la del medio
   * que se depositó. Antes era siempre la del débito, y con el crédito
   * configurado a otra cuenta (otra máquina, otro "por cobrar") el depósito de
   * crédito vaciaba la cuenta del débito y el crédito quedaba por cobrar para
   * siempre.
   *
   * Con los dos juntos tiene que ser UNA cuenta: si el débito y el crédito
   * entran a cuentas distintas, una transferencia no puede salir de las dos.
   */
  private async cuentaDeLaMaquina(medio: MedioDelAbono): Promise<UniqueEntityId> {
    if (medio !== 'ambos') {
      return this.cuentaPorMedio.resolver(medio);
    }
    const debito = await this.cuentaPorMedio.resolver('debito');
    let credito: UniqueEntityId;
    try {
      credito = await this.cuentaPorMedio.resolver('credito');
    } catch (e) {
      // Sin cuenta para el crédito, lo que se deposita "junto" es del débito.
      if (e instanceof MedioSinCuentaConfiguradaException) return debito;
      throw e;
    }
    if (!credito.equals(debito)) {
      throw new AbonoDeTarjetaInvalidoException(
        'El débito y el crédito entran a cuentas distintas: anota el depósito del débito y el del crédito por separado.',
      );
    }
    return debito;
  }

  /**
   * La respuesta de un abono que YA TERMINÓ, o `null` si sigue en curso.
   *
   * 'registrado' devuelve el mismo abono con los saldos de ahora (el contrato
   * del reintento: la segunda llamada contesta lo de la primera). 'revertido'
   * no se reintenta con la misma clave: la reversa ya quedó en el kardex y
   * reusar la clave dejaría un rastro ilegible.
   */
  private async respuestaSiTermino(abono: AbonoDeTarjeta): Promise<RegistrarAbonoTarjetaOutput | null> {
    if (abono.estado === 'revertido') {
      throw new AbonoDeTarjetaInvalidoException(
        'Ese intento de anotar el depósito del banco falló y se deshizo. Vuelve a anotarlo desde cero.',
      );
    }
    if (abono.estado === 'anulado') {
      throw new AbonoDeTarjetaInvalidoException('Ese depósito del banco se anuló. Si llegó de verdad, anótalo de nuevo desde cero.');
    }
    if (abono.estado !== 'registrado') {
      return null;
    }
    const [origen, destino] = await Promise.all([
      this.cuentas.buscarPorId(UniqueEntityId.desde(abono.origenId)),
      this.cuentas.buscarPorId(UniqueEntityId.desde(abono.destinoId)),
    ]);
    return { abono, saldoOrigen: origen?.saldo.pesos ?? 0, saldoDestino: destino?.saldo.pesos ?? 0 };
  }

  /**
   * Suelta el reclamo PROPIO. El id importa: soltar por (tenant, clave) a
   * secas borraba el reclamo de otro request —vivo, moviendo plata— y dejaba
   * la clave libre para que un tercero corriera en paralelo con él.
   */
  private async liberarPropio(clave: string, abonoId: string | null): Promise<void> {
    if (abonoId !== null) {
      await this.abonos.liberar(clave, abonoId);
    }
  }

  private async transferir(
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    referenciaBase: string,
    abonado: Money,
    comision: number | null,
    etiquetaPeriodo: string,
  ): Promise<ResultadoTransferencia> {
    return this.cuentas.transferirAtomico(origenId, destinoId, referenciaBase, (origen, destino) => {
      const necesario = abonado.pesos + (comision ?? 0);
      if (origen.saldo.pesos < necesario) {
        // El saldo de un cajón no se dice (auditoría del 12-11, S23): la
        // cajera lo cuenta a ciegas al cerrar, y un depósito imposible desde
        // la caja era la forma de leerlo. El de "por cobrar" se ve igual en
        // la lista de cuentas, así que ahí se sigue diciendo.
        const cuanto = origen.tipo.esCaja()
          ? `En ${origen.nombre} no alcanza para este depósito del banco, que necesita`
          : `${origen.nombre} tiene $${origen.saldo.pesos.toLocaleString('es-CL')} y este depósito del banco necesita`;
        throw new AbonoDeTarjetaInvalidoException(
          `${cuanto} $${necesario.toLocaleString('es-CL')} (el depósito${comision ? ' más la comisión' : ''}). ` +
            'Revisa si faltan cobros con tarjeta por registrar.',
        );
      }
      // Lo nuevo se guarda con las palabras del glosario; los movimientos viejos
      // ("Abono Transbank …") los traduce el front al mostrarlos.
      const concepto = `Depósito del banco ${etiquetaPeriodo}`;
      origen.aplicarMovimiento(abonado.negado(), `${concepto} → ${destino.nombre}`);
      destino.aplicarMovimiento(abonado, `${concepto} ← ${origen.nombre}`);
      return {
        salida: MovimientoCuenta.crear({
          cuentaId: origen.id,
          delta: abonado.negado(),
          concepto: `${concepto} → ${destino.nombre}`,
          saldoResultante: origen.saldo,
          referenciaId: `${referenciaBase}:sale`,
          medioPago: MedioPago.desdeCodigo('transferencia'),
        }),
        entrada: MovimientoCuenta.crear({
          cuentaId: destino.id,
          delta: abonado,
          concepto: `${concepto} ← ${origen.nombre}`,
          saldoResultante: destino.saldo,
          referenciaId: `${referenciaBase}:entra`,
          medioPago: MedioPago.desdeCodigo('transferencia'),
        }),
      };
    });
  }

  private async registrarComision(
    clave: string,
    comision: number,
    fecha: Date,
    origenId: UniqueEntityId,
    etiqueta: string,
  ) {
    const categoria = await this.gastos.asegurarCategoria(CATEGORIA_COMISIONES_DE_TARJETA);
    const gasto = await this.gastos.registrarGasto({
      categoriaId: categoria.id,
      descripcion: `Comisión de la máquina de tarjetas ${etiqueta}`,
      monto: comision,
      fecha,
      cuentaId: origenId.toString(),
      // 'transferencia' existe en los dos vocabularios (compras y tesorería):
      // el ACL lo traduce y el handler descuenta de "por cobrar". No es
      // efectivo, así que el arqueo del cajón no lo ve.
      medioPago: 'transferencia',
      // P5: la clave del abono manda sobre el gasto. El reintento (mismo
      // abono, misma clave) produce el MISMO gasto — la fila se reescribe en
      // vez de duplicarse y el descuento de "por cobrar" ya es idempotente por
      // `gasto:{id}`. Es lo que hace inofensivo retomar un abono 'en-curso'.
      claveIdempotencia: `comision-abono:${clave}`,
    });
    return gasto.id;
  }

  /** La transferencia inversa: Banco → "por cobrar", con otra referencia (si no, la idempotencia la traga). */
  private async revertir(
    referenciaBase: string,
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    abonado: Money,
    etiqueta: string,
  ): Promise<void> {
    const reversa = await this.cuentas.transferirAtomico(destinoId, origenId, `${referenciaBase}:reversa`, (banco, porCobrar) => {
      const concepto = `Reversa del depósito del banco ${etiqueta} (falló la comisión)`;
      banco.aplicarMovimiento(abonado.negado(), `${concepto} → ${porCobrar.nombre}`);
      porCobrar.aplicarMovimiento(abonado, `${concepto} ← ${banco.nombre}`);
      return {
        salida: MovimientoCuenta.crear({
          cuentaId: banco.id,
          delta: abonado.negado(),
          concepto: `${concepto} → ${porCobrar.nombre}`,
          saldoResultante: banco.saldo,
          referenciaId: `${referenciaBase}:reversa:sale`,
          medioPago: MedioPago.desdeCodigo('transferencia'),
        }),
        entrada: MovimientoCuenta.crear({
          cuentaId: porCobrar.id,
          delta: abonado,
          concepto: `${concepto} ← ${banco.nombre}`,
          saldoResultante: porCobrar.saldo,
          referenciaId: `${referenciaBase}:reversa:entra`,
          medioPago: MedioPago.desdeCodigo('transferencia'),
        }),
      };
    });
    if (reversa.estado === 'aplicado') {
      await this.publisher.publish([...reversa.origen.pullDomainEvents(), ...reversa.destino.pullDomainEvents()]);
    }
  }

  private async completarSinTransferir(
    clave: string,
    abonoId: string | null,
    input: RegistrarAbonoTarjetaInput,
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    conciliado: number | null,
    comision: number | null,
    etiqueta: string,
  ): Promise<RegistrarAbonoTarjetaOutput> {
    let gastoId: string | null = null;
    if (comision !== null && comision > 0) {
      gastoId = await this.registrarComision(clave, comision, input.fecha, origenId, etiqueta);
    }
    const abono = this.abono(clave, input, origenId, destinoId, conciliado, comision, gastoId, 'registrado', abonoId);
    await this.abonos.guardar(abono);
    const [origen, destino] = await Promise.all([this.cuentas.buscarPorId(origenId), this.cuentas.buscarPorId(destinoId)]);
    return { abono, saldoOrigen: origen?.saldo.pesos ?? 0, saldoDestino: destino?.saldo.pesos ?? 0 };
  }

  /** `id` viene cuando la fila YA existe (el reclamo, o un intento a medias): el mismo abono conserva su id. */
  private abono(
    clave: string,
    input: RegistrarAbonoTarjetaInput,
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    conciliado: number | null,
    comision: number | null,
    gastoId: string | null,
    estado: 'en-curso' | 'registrado' | 'revertido',
    id: string | null = null,
  ): AbonoDeTarjeta {
    return {
      id: id ?? UniqueEntityId.crear().toString(),
      clave,
      fecha: fechaIso(input.fecha),
      montoAbonado: input.montoAbonado,
      montoConciliado: conciliado,
      comision,
      desde: input.desde && input.hasta ? fechaIso(input.desde) : null,
      hasta: input.desde && input.hasta ? fechaIso(input.hasta) : null,
      medio: input.medio ?? 'ambos',
      origenId: origenId.toString(),
      destinoId: destinoId.toString(),
      gastoId,
      estado,
    };
  }
}

function fechaIso(d: Date): string {
  return aFechaLocal(d);
}

/** Débito con débito, crédito con crédito; "ambos" se cruza con cualquiera. */
function seCruzan(a: MedioDelAbono, b: MedioDelAbono): boolean {
  return a === 'ambos' || b === 'ambos' || a === b;
}

/** " con débito" / " con crédito"; nada para los dos juntos (como se decía siempre). */
function enPalabras(medio: MedioDelAbono): string {
  return medio === 'debito' ? ' con débito' : medio === 'credito' ? ' con crédito' : '';
}

function fechaCorta(d: Date): string {
  const [a, m, dd] = fechaIso(d).split('-');
  return `${dd}-${m}-${a}`;
}
