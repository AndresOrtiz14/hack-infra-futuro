import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';

interface EnvioSinVeredictoEvent extends DomainEvent {
  cantidadDocumentos: number;
  tipoSobre: string;
  enviadoEn: string;
  trackId: string | null;
  /** Lo que contestó el SII, si contestó algo que no deja decidir solo. Falta en los eventos viejos. */
  motivo?: string | null;
}

const HORA_DE_CHILE = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "el 19-10 a las 14:05", en la hora de Chile. */
function cuandoSalio(iso: string): string {
  const partes = Object.fromEntries(HORA_DE_CHILE.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `el ${partes.day}-${partes.month} a las ${partes.hour}:${partes.minute}`;
}

/** El texto del aviso: qué pasó, qué documentos y qué hacer. */
export function textoDelEnvioSinVeredicto(
  evento: Pick<EnvioSinVeredictoEvent, 'cantidadDocumentos' | 'tipoSobre' | 'enviadoEn' | 'trackId' | 'motivo'>,
): { titulo: string; mensaje: string } {
  const n = evento.cantidadDocumentos;
  const papeles =
    evento.tipoSobre === 'boleta'
      ? n === 1
        ? 'una boleta'
        : `${n} boletas`
      : n === 1
        ? 'un documento'
        : `${n} documentos`;
  const seguimiento = evento.trackId ? ` El número de seguimiento del SII es ${evento.trackId}.` : '';
  if (evento.motivo) {
    // El SII sí contestó (F4.6 y F4.8 del 01-12), pero algo que no deja saber
    // cuáles documentos aceptó: preguntar de nuevo trae lo mismo.
    return {
      titulo: 'Hay que revisar un envío al SII',
      mensaje:
        `Salió ${cuandoSalio(evento.enviadoEn)} con ${papeles}. El SII contestó "${evento.motivo}", ` +
        'y eso no dice cuáles documentos aceptó. No dimos ninguno por aceptado ni por rechazado: ' +
        'revisa el envío en el sitio del SII.' +
        seguimiento,
    };
  }
  return {
    titulo: 'El SII no ha dicho si aceptó un envío',
    mensaje:
      `Salió ${cuandoSalio(evento.enviadoEn)} con ${papeles}. El SII lo recibió, pero después de dos días ` +
      'preguntándole todavía no dice si lo acepta, y dejamos de preguntar solos. ' +
      'Toca "Volver a consultar" para que le preguntemos de nuevo.' +
      seguimiento,
  };
}

/**
 * Escucha `fiscal.envio-sin-veredicto` y lo pone en la campana de cada
 * administrador (hallazgo F4.4 del ciclo fiscal del 01-12). Antes ese sobre
 * quedaba 'sin_respuesta' con una línea en el log: sus documentos seguían
 * "enviado" para siempre y nadie del negocio sabía que había que volver a
 * consultar.
 *
 * A LOS ADMINISTRADORES, como el envío en duda: volver a consultar es del
 * dueño. Sin administradores activos va para todo el negocio antes que
 * perderse.
 *
 * UNA VEZ POR SOBRE: el evento sale una sola vez, al pasar a 'sin_respuesta',
 * y el único de la campana por (tipo, referencia, día) descarta la doble
 * entrega del bus.
 */
@Injectable()
export class OnEnvioSinVeredictoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('fiscal.envio-sin-veredicto', (evento) => this.manejar(evento as EnvioSinVeredictoEvent));
  }

  async manejar(evento: EnvioSinVeredictoEvent): Promise<void> {
    const { titulo, mensaje } = textoDelEnvioSinVeredicto(evento);
    const referencia = `envio-sin-veredicto:${evento.aggregateId}`;
    const administradores = await this.dueno.administradoresActivos();
    const destinatarios: Array<string | null> = administradores.length > 0 ? administradores : [null];
    for (const destinatarioId of destinatarios) {
      await this.crear.execute({
        tenantId: TenantContext.currentTenantId(),
        tipo: 'envio_sin_veredicto',
        titulo,
        mensaje,
        // Para que la pantalla lleve directo al botón de ESTE envío.
        datosContexto: { sobreId: evento.aggregateId, trackId: evento.trackId },
        destinatarioId,
        referenciaId: destinatarioId === null ? referencia : `${referencia}:${destinatarioId}`,
      });
    }
  }
}
