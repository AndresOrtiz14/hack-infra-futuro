import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { RegistroDeGastosPort } from '../ports/registro-de-gastos.port';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import {
  CuentaNoEncontradaException,
  GastoYaAnotadoConOtroMontoException,
  MotivoObligatorioException,
  RetiroInvalidoException,
} from '../../tesoreria.exceptions';

export interface PagarGastoDelCajonInput {
  /** La caja de la que sale la plata. */
  cuentaId: string;
  monto: number;
  /** La categoría de gasto (luz, mercadería, aseo). */
  categoriaId: string;
  /** Qué se pagó: "boleta de la luz", "pan". Obligatorio. */
  descripcion: string;
  /** Dos llamadas con la misma clave son UN solo gasto. */
  claveDeGasto?: string;
  /** El que paga no es administrador: el error de "de más" no dice cuánto queda. */
  aCiegas?: boolean;
}

/**
 * SACAR PLATA DEL CAJÓN PARA UN GASTO DEL NEGOCIO, en un paso.
 *
 * Antes eran dos: "Sacar plata" en Caja (que descuenta el cajón) y después
 * anotar el gasto en Gastos (que lo descuenta OTRA vez), o solo el primero, y
 * el gasto no aparecía en ningún informe. Ahora el gasto se registra en Gastos
 * con su categoría, pagado en efectivo con esta caja y fechado hoy, y es ESE
 * registro el que descuenta el cajón (por `gasto.registrado`, una sola vez):
 * entra al cuadre del turno como cualquier salida de efectivo, y queda en la
 * bitácora como todo gasto.
 *
 * Como el retiro: solo con el turno abierto y nunca por más de lo que hay.
 * El cajero no necesita el módulo de Gastos para esto.
 *
 * EL SALDO SE REVISA Y SE DESCUENTA BAJO EL MISMO LOCK. Antes se miraba el
 * saldo afuera y el descuento lo hacía después el gasto por su cuenta: dos
 * gastos de $30.000 a la vez sobre $50.000 pasaban los dos y el cajón quedaba
 * en menos $10.000. Ahora el descuento va primero, en la sección crítica de la
 * caja y con la misma referencia que usa `gasto.registrado` (`gasto:{id}`), y
 * recién después se anota el gasto: cuando su evento llega, el descuento ya
 * está y no se repite. Si compras rechaza el gasto por una regla del negocio,
 * la plata vuelve al cajón con su propio movimiento; si falla otra cosa, el
 * reintento con la misma clave lo termina (el descuento ya está, el gasto entra).
 */
export class PagarGastoDelCajonUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly gastos: RegistroDeGastosPort,
    private readonly publisher: EventPublisher,
    /** Para saber qué pasó con un intento anterior de la misma clave. Opcional para los tests de antes. */
    private readonly movimientos?: MovimientoCuentaRepository,
  ) {}

  async execute(input: PagarGastoDelCajonInput, ahora: Date = new Date()): Promise<{ gastoId: string }> {
    const descripcion = (input.descripcion ?? '').trim();
    if (descripcion.length === 0) {
      throw new MotivoObligatorioException('anotar el gasto');
    }
    if (!Number.isInteger(input.monto) || input.monto <= 0) {
      throw new RetiroInvalidoException('Lo que pagas tiene que ser mayor que cero');
    }
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    const cuenta = await this.cuentas.buscarPorId(cuentaId);
    if (cuenta === null) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (!cuenta.tipo.esCaja()) {
      throw new RetiroInvalidoException(`${cuenta.nombre} no es una caja: un gasto pagado del cajón sale de una caja`);
    }
    if ((await this.cierres.buscarAbiertoPorCuenta(cuentaId)) === null) {
      throw new RetiroInvalidoException('No hay un turno abierto en esta caja: abre la caja antes de sacar plata');
    }
    // El id del gasto se sabe antes de anotarlo: el descuento lleva su
    // referencia. Con clave sale siempre el mismo (la caja va en la semilla y
    // su id ya es único entre negocios), así el reintento es el mismo gasto.
    const clave = input.claveDeGasto?.trim();
    const { gastoId, intento } = await this.idDelGasto(input, clave);
    const monto = Money.desdePesos(input.monto);

    await this.moverElCajon(cuentaId, `gasto:${gastoId}`, `Gasto ${gastoId}`, monto.negado(), (saldo) => {
      if (saldo < input.monto) {
        throw new RetiroInvalidoException(
          input.aCiegas
            ? 'Eso es más de lo que hay en el cajón: revisa el monto'
            : `No puedes sacar más de lo que hay: en ${cuenta.nombre} quedan $${saldo.toLocaleString('es-CL')}`,
        );
      }
    });

    try {
      const registrado = await this.gastos.registrarGasto({
        id: gastoId,
        categoriaId: input.categoriaId,
        descripcion,
        monto: input.monto,
        fecha: ahora,
        cuentaId: input.cuentaId,
        medioPago: 'efectivo',
        claveIdempotencia: clave ? `gasto-del-cajon:${clave}${intento > 0 ? `:${intento}` : ''}` : undefined,
        delLocal: true,
      });
      return { gastoId: registrado.id };
    } catch (error) {
      if (error instanceof ErrorDeNegocio) {
        // Compras no lo aceptó (la categoría, la caja de otro local): el
        // gasto no existe, así que la plata vuelve al cajón.
        await this.moverElCajon(cuentaId, `gasto-no-anotado:${gastoId}`, `Devuelto al cajón: no se anotó el gasto ${gastoId}`, monto);
      }
      throw error;
    }
  }

  /**
   * EL GASTO DE ESTA CLAVE, Y QUÉ PASÓ CON EL INTENTO ANTERIOR (24-10-2026).
   *
   * - Si compras lo rechazó y la plata volvió al cajón (`gasto-no-anotado`),
   *   el próximo envío es otro intento, con otro id: antes el reintento con
   *   la misma clave encontraba el descuento "ya hecho" (y devuelto) y anotaba
   *   el gasto sin que la plata saliera del cajón.
   * - Si ya salió con otro monto (se perdió la respuesta y se cambió la
   *   cifra), no se contesta como si hubiera salido la nueva: se dice cuánto
   *   salió de verdad.
   */
  private async idDelGasto(
    input: PagarGastoDelCajonInput,
    clave: string | undefined,
  ): Promise<{ gastoId: string; intento: number }> {
    if (!clave) return { gastoId: UniqueEntityId.crear().toString(), intento: 0 };
    const base = `gasto-del-cajon:${input.cuentaId}:${clave}`;
    const id = (n: number) => UniqueEntityId.derivado(n === 0 ? base : `${base}:${n}`).toString();
    if (this.movimientos === undefined) return { gastoId: id(0), intento: 0 };
    let intento = 0;
    while (await this.movimientos.existeConReferencia(`gasto-no-anotado:${id(intento)}`)) intento++;
    const previo = await this.movimientos.buscarPorReferencia(`gasto:${id(intento)}`);
    if (previo !== null && -previo.delta.pesos !== input.monto) {
      throw new GastoYaAnotadoConOtroMontoException(-previo.delta.pesos);
    }
    return { gastoId: id(intento), intento };
  }

  /** Un movimiento de efectivo del cajón en la sección crítica de la caja; `revisar` corre con el saldo leído bajo lock. */
  private async moverElCajon(
    cuentaId: UniqueEntityId,
    referenciaId: string,
    concepto: string,
    delta: Money,
    revisar: (saldo: number) => void = () => undefined,
  ): Promise<void> {
    const resultado = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (c) => {
      revisar(c.saldo.pesos);
      c.aplicarMovimiento(delta, concepto);
      return MovimientoCuenta.crear({
        cuentaId: c.id,
        delta,
        concepto,
        saldoResultante: c.saldo,
        referenciaId,
        medioPago: MedioPago.desdeCodigo('efectivo'),
      });
    });
    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(cuentaId.toString());
    }
    if (resultado.estado === 'aplicado') {
      await this.publisher.publish(resultado.cuenta.pullDomainEvents());
    }
  }
}
