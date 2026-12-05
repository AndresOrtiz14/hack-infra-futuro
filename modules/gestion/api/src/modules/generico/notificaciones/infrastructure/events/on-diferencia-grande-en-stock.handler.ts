import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

/** Forma real publicada por inventario: ver `diferencia-grande.event.ts`. */
interface DiferenciaGrandeEvent extends DomainEvent {
  origen: 'conteo' | 'ajuste' | 'merma';
  plata: number;
  plataMovida: number;
  porcentaje: number;
  productos: Array<{ descripcion: string; diferencia: number; plata: number | null }>;
  cuantosProductos: number;
  sucursalId: string | null;
}

const pesos = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString('es-CL')}`;

/** "Coca 1,5 L (-12), Pan (+3)": los primeros tres y cuántos más. */
export function textoDeLaDiferencia(evento: Pick<DiferenciaGrandeEvent, 'productos' | 'cuantosProductos'>): string {
  const lista = (evento.productos ?? []).slice(0, 3).map((p) => {
    const signo = p.diferencia > 0 ? '+' : '';
    return `${p.descripcion} (${signo}${p.diferencia.toLocaleString('es-CL')})`;
  });
  const total = Math.max(evento.cuantosProductos ?? 0, lista.length);
  const mas = total > lista.length ? ` y ${total - lista.length} más` : '';
  return `${lista.join(', ')}${mas}`;
}

/**
 * CONTARON O AJUSTARON EL STOCK CON UNA DIFERENCIA GRANDE: aviso al que
 * administra (re-auditoría del 19-10). No frena nada: el conteo ya quedó. Es
 * para que el dueño pregunte qué pasó antes de que sea tarde para saberlo.
 *
 * Uno por conteo o ajuste: la referencia es el conteo, y el reenvío choca
 * contra el índice único de la campana.
 */
@Injectable()
export class OnDiferenciaGrandeEnStockHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('stock.diferencia-grande', (evento) => this.manejar(evento as DiferenciaGrandeEvent));
  }

  async manejar(evento: DiferenciaGrandeEvent): Promise<void> {
    if (evento.origen === 'merma') return this.mermaGrande(evento);
    const que = evento.origen === 'ajuste' ? 'Ajustaron el stock' : 'Contaron el inventario';
    const balance =
      evento.plata < 0
        ? `faltan ${pesos(evento.plata)} a costo`
        : evento.plata > 0
          ? `sobran ${pesos(evento.plata)} a costo`
          : `se movieron ${pesos(evento.plataMovida)} a costo entre lo que faltó y lo que sobró`;
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'diferencia_grande_en_stock',
      titulo: `${que} con una diferencia grande: ${balance}`,
      mensaje:
        `${textoDeLaDiferencia(evento)}. Es el ${evento.porcentaje.toLocaleString('es-CL')} % de lo que el sistema tenía de esos productos. ` +
        'Ya quedó corregido; si no lo esperabas, mira el detalle en la bitácora y pregunta qué pasó.',
      datosContexto: { origen: evento.origen, plata: evento.plata, productos: evento.productos },
      referenciaId: `diferencia-grande:${evento.aggregateId}`,
      soloAdministradores: true,
    });
  }

  /**
   * UNA SALIDA A MANO GRANDE (revisión del 28-11-2026): la merma, o la
   * corrección que saca mercadería, que pasa el mismo umbral del conteo. El
   * porqué (se venció, se rompió, robo) queda en la bitácora.
   */
  private async mermaGrande(evento: DiferenciaGrandeEvent): Promise<void> {
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'diferencia_grande_en_stock',
      titulo: `Sacaron mercadería a mano por ${pesos(evento.plataMovida)} a costo`,
      mensaje:
        `${textoDeLaDiferencia(evento)}. Es el ${evento.porcentaje.toLocaleString('es-CL')} % de lo que el sistema tenía de ese producto. ` +
        'Ya quedó anotado; el motivo y quién fue están en la bitácora.',
      datosContexto: { origen: evento.origen, plata: evento.plata, productos: evento.productos },
      referenciaId: `diferencia-grande:${evento.aggregateId}`,
      soloAdministradores: true,
    });
  }
}
