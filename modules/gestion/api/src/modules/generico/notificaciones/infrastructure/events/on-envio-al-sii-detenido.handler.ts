import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';

interface EnvioAlSiiDetenidoEvent extends DomainEvent {
  /** 'sii-no-disponible', 'boletas-atrasadas' o 'documentos-atrasados'. */
  aggregateId: string;
  cantidadDocumentos: number;
  tipoSobre: string;
  motivo?: string | null;
}

/** El texto del aviso: qué pasa y qué hacer. */
export function textoDelEnvioDetenido(
  evento: Pick<EnvioAlSiiDetenidoEvent, 'aggregateId' | 'cantidadDocumentos' | 'tipoSobre' | 'motivo'>,
): { titulo: string; mensaje: string } {
  const n = evento.cantidadDocumentos;
  if (evento.aggregateId === 'sii-no-disponible') {
    const papeles = evento.tipoSobre === 'boleta' ? 'las boletas saldrán solas' : 'las facturas y notas saldrán solas';
    return {
      titulo: 'El SII no está disponible',
      mensaje:
        `El SII no está disponible; ${papeles} cuando vuelva. ` +
        'No tienes que volver a emitir nada.',
    };
  }
  const revisar = '. Revisa en Configuración, SII, que el certificado digital esté vigente y que queden folios cargados.';
  if (evento.aggregateId === 'documentos-atrasados') {
    const facturas = n === 1 ? 'una factura o nota que lleva' : `${n} facturas o notas que llevan`;
    return {
      titulo: 'Hay facturas que no han salido al SII',
      mensaje: `Hay ${facturas} más de 1 día sin salir al SII` + (evento.motivo ? `. ${evento.motivo}` : '') + revisar,
    };
  }
  const boletas = n === 1 ? 'una boleta que lleva' : `${n} boletas que llevan`;
  return {
    titulo: 'Hay boletas que no han salido al SII',
    mensaje:
      `Hay ${boletas} más de 1 hora sin salir al SII` +
      (evento.motivo ? `. ${evento.motivo}` : '') +
      revisar,
  };
}

/**
 * La clave del aviso: el problema y el tipo de sobre (R2.5 del repaso
 * fiscal). Antes era solo el problema, y la caída avisada por las boletas
 * tapaba la de las facturas el mismo día.
 */
export function referenciaDelDetenido(evento: Pick<EnvioAlSiiDetenidoEvent, 'aggregateId' | 'tipoSobre'>): string {
  return `${evento.aggregateId}:${evento.tipoSobre}`;
}

/**
 * Escucha `fiscal.envio-al-sii-detenido` y lo pone en la campana de cada
 * administrador (R1.1 y R1.7 del repaso fiscal).
 *
 * UNO POR DÍA, POR PROBLEMA Y POR TIPO DE SOBRE. La cola lo publica en cada
 * corrida (cada minuto) mientras dure; la referencia es el problema, no el
 * sobre ni el documento, así que el único de la tabla por (tipo, referencia,
 * día) deja pasar el primero del día y descarta el resto. El día lo pone ese
 * índice, en UTC (migración 1785430000000), no este código.
 */
@Injectable()
export class OnEnvioAlSiiDetenidoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('fiscal.envio-al-sii-detenido', (evento) => this.manejar(evento as EnvioAlSiiDetenidoEvent));
  }

  async manejar(evento: EnvioAlSiiDetenidoEvent): Promise<void> {
    const { titulo, mensaje } = textoDelEnvioDetenido(evento);
    const referencia = referenciaDelDetenido(evento);
    const administradores = await this.dueno.administradoresActivos();
    const destinatarios: Array<string | null> = administradores.length > 0 ? administradores : [null];
    for (const destinatarioId of destinatarios) {
      await this.crear.execute({
        tenantId: TenantContext.currentTenantId(),
        tipo: 'envio_en_duda',
        titulo,
        mensaje,
        destinatarioId,
        referenciaId: destinatarioId === null ? referencia : `${referencia}:${destinatarioId}`,
      });
    }
  }
}
