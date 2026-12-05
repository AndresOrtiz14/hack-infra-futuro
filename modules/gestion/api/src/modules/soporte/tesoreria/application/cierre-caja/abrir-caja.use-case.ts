import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { AperturaDeCajaPort } from '../ports/apertura-de-caja.port';

export interface AbrirCajaInput {
  cuentaId: string;
  /** Lo que se contó en el cajón al abrir. Sin esto se abre con lo anotado, como antes. */
  contado?: number | null;
}

export interface AbrirCajaOutput {
  id: string;
  /** Con cuánto quedó abierta: la foto del saldo al momento de abrir. */
  saldoAlAbrir: number;
  /** Lo que se ajustó porque lo contado no era lo anotado (null si no vino lo contado). */
  ajusteAlAbrir: number | null;
  /** El descuadre del cierre anterior que se asentó recién al abrir (0 si no había). */
  descuadreAnteriorAsentado: number;
}

/**
 * Abre el TURNO del local (queda 'abierto' hasta cerrarlo) sobre la cuenta de
 * efectivo, y CONGELA el saldo de ese momento. Esa foto es la base del cuadre
 * del efectivo: todo lo que el arqueo compare después sale de ahí, no de una
 * reconstrucción. Los otros medios (tarjeta, transferencia) se cuadran al
 * cerrar desde los cobros del turno, así que no necesitan foto.
 *
 * TODA la apertura — caja activa, un turno por cuenta y por local, la hora del
 * servidor y la foto del saldo en el mismo instante — pasa por
 * `AperturaDeCajaPort` como UNA sección crítica: ver el contrato del puerto y
 * los accidentes que cierra. La fecha ya NO la manda el navegador: una tablet
 * con el reloj atrasado abría el turno en el pasado y el arqueo contaba dos
 * veces todo lo del desfase.
 */
export class AbrirCajaUseCase {
  constructor(private readonly apertura: AperturaDeCajaPort) {}

  async execute(input: AbrirCajaInput): Promise<AbrirCajaOutput> {
    const abierta = await this.apertura.abrir(UniqueEntityId.desde(input.cuentaId), input.contado ?? null);
    return {
      id: abierta.cierreId,
      saldoAlAbrir: abierta.saldoAlAbrir,
      ajusteAlAbrir: abierta.ajusteAlAbrir,
      descuadreAnteriorAsentado: abierta.descuadreAnteriorAsentado,
    };
  }
}
