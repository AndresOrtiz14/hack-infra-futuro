import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { AbonosDeTarjetaPort } from '../ports/abonos-de-tarjeta.port';
import { RegistroDeGastosPort } from '../ports/registro-de-gastos.port';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import {
  AbonoDeTarjetaInvalidoException,
  ClaveIncorrectaException,
  CuentaNoEncontradaException,
  MotivoObligatorioException,
} from '../../tesoreria.exceptions';

export interface AnularAbonoTarjetaInput {
  abonoId: string;
  /** La clave de un ADMIN, tipeada de nuevo. Lo que autoriza es la clave, no la sesión. */
  clave: string;
  /** Por qué se anula. Obligatorio. */
  motivo: string;
}

export interface AnularAbonoTarjetaOutput {
  abonoId: string;
  montoAbonado: number;
  /** "Depósito del banco del 18-08-2026", para la bitácora y el aviso. */
  descripcion: string;
}

/**
 * ANULAR UN DEPÓSITO DE LA MÁQUINA MAL ANOTADO.
 *
 * Un depósito anotado con el monto o los días equivocados quedaba para
 * siempre: bloqueaba esos días a cualquier otro depósito, y su comisión
 * quedaba en Gastos. Ahora se anula con la clave de un administrador y un
 * motivo, y se deshace lo que hizo, sin borrar nada:
 * 1. la transferencia inversa, del banco a "por cobrar", con su propia
 *    referencia (`abono-tarjeta:{clave}:anulacion`): el kardex muestra las dos;
 * 2. el gasto de la comisión se anula en Gastos, y ese camino de siempre
 *    (`gasto.anulado`) le devuelve la comisión a "por cobrar";
 * 3. el depósito queda 'anulado', con quién, cuándo y por qué, y deja de
 *    cubrir sus días.
 *
 * Cada paso es idempotente: si algo se cae a la mitad, repetir la anulación
 * completa lo que falta. La bitácora la anota el endpoint (`@Auditar`).
 */
export class AnularAbonoTarjetaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly abonos: AbonosDeTarjetaPort,
    private readonly gastos: RegistroDeGastosPort,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AnularAbonoTarjetaInput): Promise<AnularAbonoTarjetaOutput> {
    const motivo = (input.motivo ?? '').trim();
    // Primero si existe y recién después la clave: al revés, un id inventado
    // servía para saber cuándo se acertó la clave.
    const abono = await this.abonos.buscarPorId(input.abonoId);
    if (abono === null) {
      throw new AbonoDeTarjetaInvalidoException('No encontramos ese depósito del banco. Actualiza la pantalla.');
    }
    if (!(await this.identidad.confirmar(input.clave))) {
      throw new ClaveIncorrectaException();
    }
    if (motivo.length === 0) {
      throw new MotivoObligatorioException('anular el depósito del banco');
    }
    if (abono.estado === 'revertido') {
      throw new AbonoDeTarjetaInvalidoException('Ese depósito ya se deshizo solo cuando se anotó: no hay nada que anular.');
    }
    if (abono.estado === 'en-curso') {
      throw new AbonoDeTarjetaInvalidoException(
        'Ese depósito todavía se está anotando. Espera unos segundos, actualiza la pantalla y vuelve a intentarlo.',
      );
    }

    const descripcion = `Depósito del banco del ${fechaCorta(abono.fecha)}`;
    const monto = Money.desdePesos(abono.montoAbonado);
    const origenId = UniqueEntityId.desde(abono.origenId);
    const destinoId = UniqueEntityId.desde(abono.destinoId);
    const referenciaBase = `abono-tarjeta:${abono.clave}:anulacion`;

    // (1) La plata vuelve del banco a "por cobrar". Sin chequeo de saldo: es
    // deshacer lo que entró, y si el banco ya no la tiene, el saldo negativo
    // es justamente lo que el dueño tiene que ver.
    const resultado = await this.cuentas.transferirAtomico(destinoId, origenId, referenciaBase, (banco, porCobrar) => {
      const concepto = `Anulado: ${descripcion.charAt(0).toLowerCase()}${descripcion.slice(1)} (${motivo})`.slice(0, 150);
      banco.aplicarMovimiento(monto.negado(), `${concepto} → ${porCobrar.nombre}`);
      porCobrar.aplicarMovimiento(monto, `${concepto} ← ${banco.nombre}`);
      return {
        salida: MovimientoCuenta.crear({
          cuentaId: banco.id,
          delta: monto.negado(),
          concepto: `${concepto} → ${porCobrar.nombre}`,
          saldoResultante: banco.saldo,
          referenciaId: `${referenciaBase}:sale`,
          medioPago: MedioPago.desdeCodigo('transferencia'),
        }),
        entrada: MovimientoCuenta.crear({
          cuentaId: porCobrar.id,
          delta: monto,
          concepto: `${concepto} ← ${banco.nombre}`,
          saldoResultante: porCobrar.saldo,
          referenciaId: `${referenciaBase}:entra`,
          medioPago: MedioPago.desdeCodigo('transferencia'),
        }),
      };
    });
    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(`${abono.origenId} o ${abono.destinoId}`);
    }
    if (resultado.estado === 'aplicado') {
      await this.publisher.publish([...resultado.origen.pullDomainEvents(), ...resultado.destino.pullDomainEvents()]);
    }

    // (2) La comisión sale de Gastos (y vuelve a "por cobrar" por su camino).
    if (abono.gastoId !== null) {
      await this.gastos.anularGasto(abono.gastoId);
    }

    // (3) El depósito queda anulado. Si otra anulación ganó, ya está.
    await this.abonos.marcarAnulado(abono.id, motivo);
    return { abonoId: abono.id, montoAbonado: abono.montoAbonado, descripcion };
  }
}

function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}-${m}-${a}`;
}
