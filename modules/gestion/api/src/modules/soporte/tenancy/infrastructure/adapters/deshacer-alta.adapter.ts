import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DeshacerAltaPort } from '../../domain/ports/deshacer-alta.port';

/**
 * Cumple `DeshacerAltaPort` borrando, en una transacción, lo que el alta pudo
 * alcanzar a escribir. Solo se usa con un negocio que nació hace milisegundos:
 * nadie entró todavía y no hay ventas ni nada propio que perder.
 *
 * El `tenant.creado` del buzón se borra solo si no se publicó: el poller deja
 * pasar unos segundos antes de tomar un evento fresco (el margen del camino
 * rápido), así que en un alta que falla todavía está ahí.
 */
@Injectable()
export class DeshacerAltaAdapter extends DeshacerAltaPort {
  private readonly logger = new Logger(DeshacerAltaAdapter.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async deshacer(tenantId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`DELETE FROM outbox_events WHERE tenant_id = $1 AND published_at IS NULL`, [tenantId]);
      await manager.query(`DELETE FROM identidad_usuarios WHERE tenant_id = $1`, [tenantId]);
      await manager.query(`DELETE FROM tenancy_sucursales WHERE tenant_id = $1`, [tenantId]);
      await manager.query(`DELETE FROM tenancy_configuraciones WHERE tenant_id = $1`, [tenantId]);
      // Los dominios se van con el negocio (ON DELETE CASCADE).
      await manager.query(`DELETE FROM tenancy_tenants WHERE id = $1`, [tenantId]);
    });
    this.logger.warn(`El alta del negocio ${tenantId} falló a medias: se deshizo lo que alcanzó a quedar.`);
  }
}
