import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { fechaEnPalabras } from '@shared/domain/dia-chileno';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { mandarAvisoCritico } from './mandar-aviso-critico';

/** Forma real publicada por ventas: ver `boleta-de-la-caja-descartada.event.ts`. */
interface BoletaDeLaCajaDescartadaEvent extends DomainEvent {
  folio: number;
  total: number;
  /** `Date` por el camino rápido, texto si llegara por el buzón. */
  hechaEn: Date | string;
}

/**
 * SE DESCARTÓ UNA BOLETA QUE YA ESTABA IMPRESA (28-11-2026).
 *
 * La caja instalada vendió sin internet con un folio propio y la venta no
 * subió: un administrador la descartó con su clave. Ese folio está en el papel
 * del cliente y no llegó al SII, y anularlo es trámite del dueño. Va a los
 * administradores (por su tipo) y al correo del dueño, igual que el cobro sin
 * venta: es un documento ante el SII.
 *
 * Uno por venta descartada: la referencia es la clave de la venta.
 */
@Injectable()
export class OnBoletaDeLaCajaDescartadaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnBoletaDeLaCajaDescartadaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno?: DuenoDelNegocioPort,
    private readonly correo?: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('caja.boleta-descartada', (evento) => this.manejar(evento as BoletaDeLaCajaDescartadaEvent));
  }

  async manejar(evento: BoletaDeLaCajaDescartadaEvent): Promise<void> {
    const folio = evento.folio.toLocaleString('es-CL');
    const titulo = `La boleta N° ${folio} de la caja no llegó al SII`;
    const mensaje =
      `Se descartó con la clave de un administrador una venta de la caja instalada por $${evento.total.toLocaleString('es-CL')}, ` +
      `hecha el ${fechaEnPalabras(new Date(evento.hechaEn))}. Su boleta ya había salido impresa con el folio ${folio}, ` +
      'y ese folio no llegó ni va a llegar al SII. Anúlalo en el sitio del SII; quién la descartó está en la bitácora.';
    const { creada } = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'folio_sin_enviar',
      titulo,
      mensaje,
      datosContexto: { claveIdempotencia: evento.aggregateId, folio: evento.folio },
      referenciaId: `boleta-descartada:${evento.aggregateId}`,
    });
    if (creada) {
      await mandarAvisoCritico(this.logger, this.dueno, this.correo, {
        titulo,
        mensaje,
        ruta: '/bitacora',
        boton: 'Ver la bitácora',
      });
    }
  }
}
