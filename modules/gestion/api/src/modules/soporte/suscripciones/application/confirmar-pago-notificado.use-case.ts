import { Logger } from '@nestjs/common';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { PasarelaApagadaException } from '../suscripciones.exceptions';
import { AplicarLoQueDiceLaPasarela } from './aplicar-lo-que-dice-la-pasarela';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { PasarelaDeCobroPort, PagoNotificado, SuscripcionExterna } from './ports/pasarela-de-cobro.port';

/** Cuánto tiempo una suscripción cancelada todavía puede recibir un pago (un reintento del último cobro). */
export const DIAS_QUE_UNA_CANCELADA_PUEDE_COBRAR = 45;

export interface ConfirmarPagoNotificadoInput {
  /** Lo único que manda la pasarela. No prueba nada: con él se le pregunta. */
  token: string;
  ahora?: Date;
}

export interface ConfirmarPagoNotificadoOutput {
  /** Si se encontró la suscripción del pago, o se aplicó lo leído a todas las revisadas. */
  encontrada: boolean;
  revisadas: number;
}

/**
 * EL AVISO DE UN PAGO (O3-RF6).
 *
 * La pasarela avisa con un token y nada más. Lo que se hace con él:
 *
 * 1. Se le pregunta a la pasarela qué pago es (nunca se cree lo que llegó).
 * 2. Se busca a qué suscripción pertenece, consultando en la pasarela las que
 *    pueden estar cobrando, hasta dar con la que tiene ese pago entre sus
 *    cobros. A esa se le aplica lo que la pasarela dice.
 * 3. Si ninguna lo muestra (la documentación de Flow no dice que el cobro de
 *    una suscripción traiga la orden de pago), se aplica a todas las revisadas
 *    lo que se leyó de cada una. Es inofensivo: aplicar es idempotente y es lo
 *    mismo que hace la sincronización diaria.
 *
 * El pago avisado dos veces cuenta una vez (O3-RN1): quien lo registra lo hace
 * por su referencia única, y contesta "ya estaba".
 *
 * COSTO CONOCIDO: una consulta a la pasarela por suscripción revisada. Con
 * decenas de clientes no se nota; con miles convendría guardar el correo con
 * que se creó cada cliente y buscar por el pagador.
 */
export class ConfirmarPagoNotificadoUseCase {
  private readonly logger = new Logger(ConfirmarPagoNotificadoUseCase.name);

  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly aplicador: AplicarLoQueDiceLaPasarela,
  ) {}

  async execute(input: ConfirmarPagoNotificadoInput): Promise<ConfirmarPagoNotificadoOutput> {
    const nombre = this.pasarela.nombre;
    if (nombre === 'apagada') {
      throw new PasarelaApagadaException();
    }
    const ahora = input.ahora ?? new Date();

    const pago = await this.pasarela.consultarPago(input.token);

    const canceladasDesde = new Date(ahora.getTime() - DIAS_QUE_UNA_CANCELADA_PUEDE_COBRAR * 86_400_000);
    const candidatas = await this.suscripciones.listarCobrablesEntreTodosLosNegocios(nombre, canceladasDesde);

    const leidas: Array<{ suscripcion: Suscripcion; externa: SuscripcionExterna }> = [];
    for (const suscripcion of candidatas) {
      const externa = await this.leer(suscripcion);
      if (externa === null) {
        continue;
      }
      if (externa.cobros.some((cobro) => cobro.ordenDePago === pago.ordenDePago)) {
        await this.aplicarBajoCandado(suscripcion, conElPagoAvisado(externa, pago), ahora);
        return { encontrada: true, revisadas: leidas.length + 1 };
      }
      leidas.push({ suscripcion, externa });
    }

    for (const { suscripcion, externa } of leidas) {
      await this.aplicarBajoCandado(suscripcion, externa, ahora);
    }
    return { encontrada: false, revisadas: leidas.length };
  }

  /** Una suscripción que la pasarela no puede leer no deja sin revisar a las demás. */
  private async leer(suscripcion: Suscripcion): Promise<SuscripcionExterna | null> {
    if (suscripcion.suscripcionExternaId === null) {
      return null;
    }
    try {
      return await this.pasarela.consultarSuscripcion(suscripcion.suscripcionExternaId);
    } catch (error) {
      this.logger.warn(
        `No pudimos leer en la pasarela la suscripción ${suscripcion.id.toString()}`,
        error instanceof Error ? error.message : String(error),
      );
      return null;
    }
  }

  private async aplicarBajoCandado(suscripcion: Suscripcion, externa: SuscripcionExterna, ahora: Date): Promise<void> {
    await this.candado.conCandado(suscripcion.negocioId, async () => {
      // Se relee bajo el candado: si mientras tanto el negocio contrató de
      // nuevo, esta lectura es de una suscripción que ya no es la suya.
      const vigente = await this.suscripciones.buscarDelNegocioActual();
      if (vigente === null || vigente.suscripcionExternaId !== externa.id) {
        return;
      }
      await this.aplicador.aplicar(vigente, externa, ahora);
    });
  }
}

/**
 * Si la pasarela dice que ESTE pago fue rechazado, el cobro al que pertenece
 * queda rechazado aunque el cobro todavía no lo muestre.
 */
function conElPagoAvisado(externa: SuscripcionExterna, pago: PagoNotificado): SuscripcionExterna {
  if (pago.estado !== 'rechazado') {
    return externa;
  }
  return {
    ...externa,
    cobros: externa.cobros.map((cobro) =>
      cobro.ordenDePago === pago.ordenDePago && cobro.estado === 'impago' ? { ...cobro, rechazado: true } : cobro,
    ),
  };
}
