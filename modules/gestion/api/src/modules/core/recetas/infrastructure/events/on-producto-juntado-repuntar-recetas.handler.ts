import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/** Forma real publicada por `catalogo` — ver `producto-juntado.event.ts`. */
interface ProductoJuntadoEvent extends DomainEvent {
  productoViejoId: string;
  equivalencia: number;
}

/**
 * LAS RECETAS QUE USABAN LA FICHA JUNTADA PASAN A USAR SU BASE (revisión del
 * 24-10).
 *
 * El pan que llevaba 0,004 del saco de harina de 25 kg, después de juntar el
 * saco como presentación del kilo, lleva 0,1 kg del kilo. Sin esto la
 * producción descontaba del saco desactivado y el kilo no bajaba (el inventario
 * ahora traduce igual el movimiento, pero la receta tiene que decir la verdad:
 * es la que se mira y la que se costea).
 *
 * - El renglón sin unidad propia (está en la del insumo) se multiplica por la
 *   equivalencia: 0,004 saco son 0,1 kg.
 * - El renglón con unidad propia ("20 g") solo cambia de insumo: la unidad ya
 *   dice cuánto es, y se convierte contra la del kilo.
 * - Si la receta ya usaba la base, las dos líneas sin unidad se suman en una
 *   (una receta no lleva el mismo insumo dos veces). Con unidades distintas no
 *   se adivina: la línea vieja queda y el inventario la traduce al descontar.
 *
 * Todo en una transacción, e idempotente: la reentrega no encuentra renglones
 * que apunten a la vieja.
 */
@Injectable()
export class OnProductoJuntadoRepuntarRecetasHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.juntado', (evento) => this.manejar(evento as ProductoJuntadoEvent));
  }

  private async manejar(evento: ProductoJuntadoEvent): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const viejo = evento.productoViejoId;
    const base = evento.aggregateId;
    const equivalencia = Number(evento.equivalencia);
    if (!Number.isFinite(equivalencia) || equivalencia <= 0) return;

    await this.dataSource.transaction(async (manager) => {
      const deEsteNegocio = `ri.receta_id IN (SELECT r.id FROM recetas r WHERE r.tenant_id = $1 AND r.plato_id <> $3)`;
      // 1. Recetas que ya llevaban la base: se suman las dos líneas sin unidad.
      await manager.query(
        `UPDATE recetas_insumos b
            SET cantidad = round(b.cantidad + v.cantidad * $4, 3)
           FROM recetas_insumos v
          WHERE b.receta_id = v.receta_id AND b.insumo_id = $3 AND v.insumo_id = $2
            AND b.unidad IS NULL AND v.unidad IS NULL
            AND b.receta_id IN (SELECT r.id FROM recetas r WHERE r.tenant_id = $1)`,
        [tenantId, viejo, base, equivalencia],
      );
      await manager.query(
        `DELETE FROM recetas_insumos ri
          WHERE ri.insumo_id = $2 AND ri.unidad IS NULL AND ${deEsteNegocio}
            AND EXISTS (SELECT 1 FROM recetas_insumos b WHERE b.receta_id = ri.receta_id AND b.insumo_id = $3 AND b.unidad IS NULL)`,
        [tenantId, viejo, base],
      );
      // 2. Las demás cambian de insumo: sin unidad propia, por la equivalencia.
      const sinLaBase = `NOT EXISTS (SELECT 1 FROM recetas_insumos b WHERE b.receta_id = ri.receta_id AND b.insumo_id = $3)`;
      await manager.query(
        `UPDATE recetas_insumos ri SET insumo_id = $3, cantidad = round(ri.cantidad * $4, 3)
          WHERE ri.insumo_id = $2 AND ri.unidad IS NULL AND ${deEsteNegocio} AND ${sinLaBase}`,
        [tenantId, viejo, base, equivalencia],
      );
      await manager.query(
        `UPDATE recetas_insumos ri SET insumo_id = $3
          WHERE ri.insumo_id = $2 AND ri.unidad IS NOT NULL AND ${deEsteNegocio} AND ${sinLaBase}`,
        [tenantId, viejo, base],
      );
    });
  }
}
