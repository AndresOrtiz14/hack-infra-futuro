import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import {
  CuentaNoEncontradaException,
  LevantadaInvalidaException,
  MotivoObligatorioException,
} from '../../tesoreria.exceptions';

export interface LevantarPlataInput {
  /** La caja de la que sale la plata. */
  origenId: string;
  /** A dónde va: otra cuenta del negocio (banco, caja fuerte, otra caja). */
  destinoId: string;
  monto: number;
  /** Para qué se levantó. Opcional: hay un texto por defecto. */
  motivo?: string;
  /** Dos llamadas con la misma clave son UNA sola levantada. */
  claveDeLevantada?: string;
  /**
   * Entre dos cuentas cualesquiera (banco a caja, caja chica a banco) el motivo
   * es obligatorio: sin él, en el kardex queda "Sacada a otra cuenta" y nadie
   * sabe por qué la plata cambió de lugar.
   */
  motivoObligatorio?: boolean;
  /** El que la mueve no es administrador: el error de "de más" no dice cuánto queda (conteo a ciegas). */
  aCiegas?: boolean;
}

export interface LevantarPlataOutput {
  saldoOrigen: number;
  saldoDestino: number;
  /** Los nombres de las dos cuentas, para la bitácora. */
  origen?: string;
  destino?: string;
}

/**
 * LEVANTAR PLATA: sacar el excedente del cajón antes de que sea un problema.
 *
 * A media tarde el cajón de un minimarket con buen día tiene más plata que la
 * que nadie quiere tener a mano. Esto la mueve a donde esté segura —el banco,
 * la caja fuerte, la caja del fondo— y deja las dos filas del kardex que lo
 * explican.
 *
 * POR QUÉ SIEMPRE EXIGE UNA CUENTA DESTINO, y no permite "sacar y ya": porque
 * así la plata NUNCA sale del sistema. Si el dueño se la lleva a la casa, crea
 * una cuenta "Caja fuerte" y la transfiere ahí; el saldo sigue estando a la
 * vista y el arqueo de mañana cuadra. Un egreso sin destino haría desaparecer
 * plata del sistema con un clic, y esa es justo la operación que no queremos
 * fácil.
 *
 * POR ESO TAMPOCO PIDE CLAVE: nada se puede perder ni ocultar (todo queda
 * trazado, con quién y cuándo), y ponerle un trámite a la acción que PROTEGE
 * la plata sería empujar al cajero a dejarla en el cajón.
 */
export class LevantarPlataUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: LevantarPlataInput): Promise<LevantarPlataOutput> {
    if (input.origenId === input.destinoId) {
      throw new LevantadaInvalidaException('Elige otra cuenta: la plata no puede ir a la misma caja de la que sale');
    }
    const monto = Money.desdePesos(input.monto);
    if (monto.esNegativo() || monto.esCero()) {
      throw new LevantadaInvalidaException('Lo que sacas a otra cuenta tiene que ser mayor que cero');
    }

    if (input.motivoObligatorio && (input.motivo ?? '').trim().length === 0) {
      throw new MotivoObligatorioException('pasar plata de una cuenta a otra');
    }
    // Lo que se guarda cuando no viene motivo. Los movimientos viejos dicen
    // "Levantada de caja"; nadie compara este texto, así que conviven.
    const motivo = (input.motivo ?? '').trim() || 'Sacada a otra cuenta';
    const referenciaBase = input.claveDeLevantada
      ? `levantada:${input.claveDeLevantada}`
      : `levantada:${UniqueEntityId.crear().toString()}`;

    const resultado = await this.cuentas.transferirAtomico(
      UniqueEntityId.desde(input.origenId),
      UniqueEntityId.desde(input.destinoId),
      referenciaBase,
      (origen, destino) => {
        // La validación del saldo va ACÁ ADENTRO y no antes: es el único lugar
        // donde el saldo que se lee es el mismo que se va a escribir. Afuera,
        // entre el chequeo y la escritura, cabe una venta que cambie el saldo.
        if (origen.saldo.pesos < monto.pesos) {
          throw new LevantadaInvalidaException(
            input.aCiegas
              ? `Eso es más de lo que hay en ${origen.nombre}: revisa el monto`
              : `No puedes sacar a otra cuenta más de lo que hay: ` +
                  `en ${origen.nombre} quedan $${origen.saldo.pesos.toLocaleString('es-CL')}`,
          );
        }
        origen.aplicarMovimiento(monto.negado(), `${motivo} → ${destino.nombre}`);
        destino.aplicarMovimiento(monto, `${motivo} ← ${origen.nombre}`);
        return {
          salida: MovimientoCuenta.crear({
            cuentaId: origen.id,
            delta: monto.negado(),
            concepto: `${motivo} → ${destino.nombre}`,
            saldoResultante: origen.saldo,
            referenciaId: `${referenciaBase}:sale`,
            // Sale efectivo del cajón: el arqueo tiene que contarlo como
            // salida en efectivo, o el cierre daría faltante por lo levantado.
            medioPago: medioDelLado(origen),
          }),
          entrada: MovimientoCuenta.crear({
            cuentaId: destino.id,
            delta: monto,
            concepto: `${motivo} ← ${origen.nombre}`,
            saldoResultante: destino.saldo,
            referenciaId: `${referenciaBase}:entra`,
            medioPago: medioDelLado(destino),
          }),
        };
      },
    );

    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(`${input.origenId} o ${input.destinoId}`);
    }
    if (resultado.estado === 'ya-aplicado') {
      // El reintento de una levantada que ya entró: se devuelven los saldos de
      // ahora, que es lo que la pantalla necesita mostrar.
      const origen = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.origenId));
      const destino = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.destinoId));
      return {
        saldoOrigen: origen?.saldo.pesos ?? 0,
        saldoDestino: destino?.saldo.pesos ?? 0,
        origen: origen?.nombre,
        destino: destino?.nombre,
      };
    }

    await this.publisher.publish([
      ...resultado.origen.pullDomainEvents(),
      ...resultado.destino.pullDomainEvents(),
    ]);
    return {
      saldoOrigen: resultado.origen.saldo.pesos,
      saldoDestino: resultado.destino.saldo.pesos,
      origen: resultado.origen.nombre,
      destino: resultado.destino.nombre,
    };
  }
}

/**
 * Con qué se movió la plata en cada lado: en una caja son billetes
 * (efectivo, que es lo que cuenta el arqueo); en el banco o una billetera es
 * una transferencia. Antes los dos lados iban siempre como efectivo, y un
 * traspaso de banco a banco quedaba anotado como plata en mano.
 */
function medioDelLado(cuenta: Cuenta): MedioPago {
  return cuenta.tipo.esCaja() ? MedioPago.EFECTIVO : MedioPago.TRANSFERENCIA;
}
