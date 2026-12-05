import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { AvisoAcumulado, NotificacionRepository } from '../../domain/repositories/notificacion.repository';

/** Forma real publicada por ventas: ver `venta-sin-boleta-de-la-caja.event.ts`. */
interface VentaSinBoletaEvent extends DomainEvent {
  correlativo: number;
  dispositivoId: string | null;
  /** En pesos. */
  total: number;
}

const TIPO = 'venta_sin_boleta_de_la_caja';
const ZONA = 'America/Santiago';

/** Lo que el aviso lleva guardado: las ventas que ya cuenta, para no contar dos veces un reintento. */
export interface VentasSinBoletaDelDia {
  dispositivoId: string | null;
  /** El día de las ventas, en Chile: `2026-12-03`. */
  dia: string;
  ventas: string[];
  cantidad: number;
  total: number;
}

/** El día de Chile en que se hizo la venta, `2026-12-03`. */
export function diaEnChile(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    fecha,
  );
}

/** El título y el mensaje del aviso, con lo que va del día. */
export function textoDelAviso(datos: VentasSinBoletaDelDia): { titulo: string; mensaje: string } {
  const [anio, mes, dia] = datos.dia.split('-');
  const fecha = `${dia}-${mes}-${anio}`;
  const caja = datos.dispositivoId !== null ? `La caja instalada ${datos.dispositivoId.slice(0, 8)}` : 'Una caja instalada';
  const cuantas = datos.cantidad === 1 ? '1 venta sin boleta' : `${datos.cantidad} ventas sin boleta`;
  return {
    titulo: `${caja} vendió sin boleta el ${fecha}`,
    mensaje:
      `${cuantas} por $${datos.total.toLocaleString('es-CL')} en total, hechas el ${fecha}. ` +
      'El negocio emite con el SII y nadie las autorizó con la clave de un administrador. ' +
      'Como la caja ya las había vendido, quedaron registradas; en la bitácora ves cada una, con su hora y quién la subió.',
  };
}

/** Suma la venta a lo que ya tenía el aviso, o `null` si ya estaba contada. */
export function sumarVenta(previos: unknown, evento: VentaSinBoletaEvent, dia: string): AvisoAcumulado | null {
  const antes = leer(previos);
  if (antes.ventas.includes(evento.aggregateId)) return null;
  const datos: VentasSinBoletaDelDia = {
    dispositivoId: evento.dispositivoId ?? antes.dispositivoId,
    dia,
    ventas: [...antes.ventas, evento.aggregateId],
    cantidad: antes.cantidad + 1,
    total: antes.total + totalDe(evento),
  };
  return { ...textoDelAviso(datos), datosContexto: { ...datos } };
}

function leer(previos: unknown): Omit<VentasSinBoletaDelDia, 'dia'> {
  const p = (previos ?? {}) as Partial<VentasSinBoletaDelDia>;
  const ventas = Array.isArray(p.ventas) ? p.ventas.filter((v): v is string => typeof v === 'string') : [];
  return {
    dispositivoId: typeof p.dispositivoId === 'string' ? p.dispositivoId : null,
    ventas,
    cantidad: typeof p.cantidad === 'number' ? p.cantidad : ventas.length,
    total: typeof p.total === 'number' ? p.total : 0,
  };
}

function totalDe(evento: VentaSinBoletaEvent): number {
  return typeof evento.total === 'number' && Number.isFinite(evento.total) ? evento.total : 0;
}

/**
 * LA CAJA INSTALADA VENDIÓ SIN BOLETA EN UN NEGOCIO QUE EMITE, SIN LA CLAVE DE
 * NADIE (hallazgo H4 de la revisión del hallazgo D, 03-12-2026): aviso al que
 * administra. No frena nada: la caja ya vendió sin internet.
 *
 * UNO POR CAJA Y POR DÍA, no uno por venta: la referencia es la caja y el día
 * de Chile en que se vendió, y cada venta nueva suma al aviso que ya existe
 * (cuántas y por cuánto). El aviso guarda las ventas que cuenta, así que el
 * reintento de la misma subida no suma dos veces.
 */
@Injectable()
export class OnVentaSinBoletaDeLaCajaHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('venta.caja-sin-boleta', (evento) => this.manejar(evento as VentaSinBoletaEvent));
  }

  async manejar(evento: VentaSinBoletaEvent): Promise<void> {
    const dia = diaEnChile(new Date(evento.occurredOn));
    const referenciaId = `venta-sin-boleta-de-la-caja:${evento.dispositivoId ?? 'sin-caja'}:${dia}`;
    const sumar = (previos: unknown) => sumarVenta(previos, evento, dia);
    if (await this.sumarAlQueHay(referenciaId, sumar)) return;
    const primero = sumar(null);
    if (primero === null) return;
    const { creada } = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: TIPO,
      titulo: primero.titulo,
      mensaje: primero.mensaje,
      datosContexto: primero.datosContexto,
      referenciaId,
      soloAdministradores: true,
    });
    // Otra venta de la misma caja lo creó justo antes: se suma a ese.
    if (!creada) await this.sumarAlQueHay(referenciaId, sumar);
  }

  private async sumarAlQueHay(
    referenciaId: string,
    sumar: (previos: unknown) => AvisoAcumulado | null,
  ): Promise<boolean> {
    if (this.notificaciones.acumular === undefined) return false;
    return this.notificaciones.acumular(TIPO, referenciaId, sumar);
  }
}
