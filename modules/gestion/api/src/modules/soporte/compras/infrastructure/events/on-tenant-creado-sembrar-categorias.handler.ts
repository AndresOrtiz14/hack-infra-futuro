import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';
import { CategoriaGasto } from '../../domain/entities/categoria-gasto.entity';

/**
 * LAS CATEGORÍAS DE GASTO CON LAS QUE NACE UN NEGOCIO.
 *
 * Antes el primer gasto obligaba a inventar la categoría ("¿En qué?" solo
 * ofrecía "Nueva categoría"): para una persona que recién llega al sistema es
 * una pregunta más de las que no sabe cómo contestar. Estas seis son las de
 * cualquier local chico y se pueden renombrar o apagar. Idempotente: si ya
 * existe una con ese nombre, no se repite.
 */
export const CATEGORIAS_POR_DEFECTO = ['Mercadería', 'Luz y agua', 'Arriendo', 'Sueldos', 'Insumos y bolsas', 'Otros'];

@Injectable()
export class OnTenantCreadoSembrarCategoriasHandler implements OnModuleInit {
  private readonly logger = new Logger(OnTenantCreadoSembrarCategoriasHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly categorias: CategoriaGastoRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('tenant.creado', (evento) => this.manejar(evento));
  }

  async manejar(evento: DomainEvent): Promise<void> {
    await TenantContext.run(evento.aggregateId, async () => {
      let creadas = 0;
      for (const nombre of CATEGORIAS_POR_DEFECTO) {
        const categoria = CategoriaGasto.crear({ nombre });
        if (await this.categorias.existeNombre(categoria.nombre)) continue;
        await this.categorias.guardar(categoria);
        creadas += 1;
      }
      if (creadas > 0) {
        this.logger.log(`${creadas} categorías de gasto por defecto sembradas para el tenant ${evento.aggregateId}`);
      }
    });
  }
}
