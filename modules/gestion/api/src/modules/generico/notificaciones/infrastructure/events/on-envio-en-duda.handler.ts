import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';

interface EnvioEnDudaEvent extends DomainEvent {
  cantidadDocumentos: number;
  tipoSobre: string;
  enviadoEn: string;
  /** Si viene, el SII rechazó la subida esas veces seguidas (F4.5 del ciclo fiscal). */
  rechazosSeguidos?: number | null;
  motivo?: string | null;
  /** El documento no se pudo firmar esas veces seguidas: ni salió (F5.4 del ciclo fiscal). */
  noSeFirmo?: boolean;
  /** Si no se firmó, por qué: la clave del aviso (R1.2 del repaso fiscal). */
  causa?: string | null;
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

/** El texto del aviso: qué pasó, qué folios y qué hacer. */
export function textoDelEnvioEnDuda(
  evento: Pick<EnvioEnDudaEvent, 'cantidadDocumentos' | 'tipoSobre' | 'enviadoEn' | 'rechazosSeguidos' | 'motivo' | 'noSeFirmo'>,
): {
  titulo: string;
  mensaje: string;
} {
  const n = evento.cantidadDocumentos;
  const papeles =
    evento.tipoSobre === 'boleta'
      ? n === 1
        ? 'una boleta'
        : `${n} boletas`
      : n === 1
        ? 'una factura o nota'
        : `${n} facturas o notas`;
  if (evento.noSeFirmo) {
    return {
      titulo: n === 1 ? 'Un documento no se pudo firmar' : 'Hay documentos que no se pudieron firmar',
      mensaje:
        `No pudimos firmar ${papeles}` +
        (evento.rechazosSeguidos ? ` en ${evento.rechazosSeguidos} intentos` : '') +
        `, así que no ${n === 1 ? 'salió' : 'salieron'} al SII.` +
        (evento.motivo ? ` ${evento.motivo}` : '') +
        ' Seguimos intentando solos, cada vez con más espera, y lo demás sigue saliendo.',
    };
  }
  if (evento.rechazosSeguidos) {
    return {
      titulo: 'El SII no está recibiendo un envío',
      mensaje:
        `El SII rechazó ${evento.rechazosSeguidos} veces seguidas un envío con ${papeles}` +
        (evento.motivo ? `. Dijo: ${evento.motivo}` : '') +
        '. Seguimos intentando solos, cada vez con más espera, pero conviene revisarlo con el SII.',
    };
  }
  return {
    titulo: 'Un envío al SII quedó sin respuesta',
    mensaje:
      `Salió ${cuandoSalio(evento.enviadoEn)} con ${papeles} y el SII no contestó si lo recibió. ` +
      'Esos folios quedan esperando y no se vuelven a mandar solos: revísalo con el SII desde el Resumen.',
  };
}

/**
 * Un resumen corto y estable de lo que dijo el SII, para la clave del aviso
 * (R2.5 del repaso fiscal). Se saca el paso ("al subir EnvioDTE_123.xml a
 * certificación"), que cambia en cada intento; si trae un código (STATUS 7,
 * código 99) se usa el código, y si no, las primeras palabras sin
 * tildes ni mayúsculas. Lo que viene después (el detalle, el cuerpo de la
 * respuesta) no entra: el mismo problema dicho con otro detalle es el mismo
 * aviso.
 */
export function resumenDelMotivo(motivo: string | null | undefined): string {
  if (!motivo) {
    return 'sin-motivo';
  }
  const sinPaso = motivo.replace(/^El SII [^(:]*\([^)]*\):\s*/, '');
  const plano = sinPaso
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const codigo = /\b(status|estado|codigo)\s*[:=]?\s*(-?\d+)\b/.exec(plano);
  if (codigo) {
    return `${codigo[1]}-${codigo[2]}`;
  }
  const palabras = plano.match(/[a-z0-9]+/g) ?? [];
  return palabras.slice(0, 5).join('-').slice(0, 40) || 'sin-motivo';
}

/**
 * LA CLAVE DEL AVISO ES EL PROBLEMA, NO EL INTENTO (R1.2 del repaso fiscal).
 * Cada reintento de un rechazo es un sobre nuevo, así que la clave por sobre
 * dejaba pasar un aviso por intento: tres horas de rechazos llenaban la
 * campana. El rechazo repetido va por negocio, tipo de sobre y motivo: un
 * rechazo por otra razón el mismo día es otro problema y no se tapa (R2.5).
 * El sobre en duda sí sigue siendo uno por sobre: cada uno se revisa por
 * separado.
 */
export function referenciaDelAviso(
  evento: Pick<EnvioEnDudaEvent, 'aggregateId' | 'tipoSobre' | 'rechazosSeguidos' | 'motivo' | 'noSeFirmo' | 'causa'>,
): string {
  // Lo que no se pudo firmar va por tipo de sobre y causa: cada vez es otro
  // documento, y las boletas no tapan a las facturas (R2.5).
  if (evento.noSeFirmo) {
    return `no-se-firma:${evento.tipoSobre}:${evento.causa ?? 'sin-causa'}`;
  }
  if (evento.rechazosSeguidos) {
    return `envio-rechazado:${evento.tipoSobre}:${resumenDelMotivo(evento.motivo)}`;
  }
  return `envio-en-duda:${evento.aggregateId}`;
}

/**
 * Escucha `fiscal.envio-en-duda` y lo pone en la campana de cada
 * administrador. Hasta ahora ese sobre quedaba avisado solo en el log del
 * servidor: sus folios se quedaban quietos y nadie del negocio se enteraba.
 *
 * A LOS ADMINISTRADORES: revisarlo con el SII y decir si llegó es del dueño;
 * el cajero no tiene qué hacer con eso. Sin administradores activos va para
 * todo el negocio antes que perderse.
 *
 * UNA VEZ POR DÍA Y POR SOBRE (el rechazo repetido, por problema: ver
 * `referenciaDelAviso`). El envío lo publica en cada corrida (cada minuto)
 * mientras siga en duda: el único de la tabla por (tipo, referencia, día) deja pasar el primero de cada día y descarta el resto, así que el aviso
 * vuelve al día siguiente si nadie lo resolvió. El día lo pone ese índice, en
 * UTC (migración 1785430000000), no este código.
 */
@Injectable()
export class OnEnvioEnDudaHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('fiscal.envio-en-duda', (evento) => this.manejar(evento as EnvioEnDudaEvent));
  }

  async manejar(evento: EnvioEnDudaEvent): Promise<void> {
    const { titulo, mensaje } = textoDelEnvioEnDuda(evento);
    const referencia = referenciaDelAviso(evento);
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
