import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { DesactivacionDeCuentaPort } from '../../../application/ports/desactivacion-de-cuenta.port';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import { CierreCajaOrmEntity } from './cierre-caja.orm-entity';
import { cuentaDesdeOrm } from './tesoreria-orm.mapper';
import {
  CuentaConTurnoAbiertoException,
  CuentaEsDestinoDeMedioException,
  CuentaNoEncontradaException,
} from '../../../tesoreria.exceptions';

/**
 * Adapter TypeORM de `DesactivacionDeCuentaPort`: la sección crítica completa
 * de sacar una cuenta de circulación. Ver el contrato (y el incidente que lo
 * motivó) en el puerto.
 *
 * ORDEN DE ADQUISICIÓN: fila de `tesoreria_cajas` (FOR UPDATE) y después
 * lecturas de cierres y destinos, sin más locks. Es el mismo primer candado
 * que toman `aplicarMovimientoAtomico`, la apertura de caja y el guardado del
 * mapa medio → cuenta: todos serializan sobre la fila de la caja, así que
 * ninguna combinación se cicla y ningún cruce ve estado a medias.
 */
@Injectable()
export class DesactivarCuentaAtomicoStore implements DesactivacionDeCuentaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async desactivar(cuentaId: UniqueEntityId): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      // Mismo motivo que en TypeOrmCuentaRepository: un holder trabado sin
      // timeout congela el poller del outbox para todos los tenants.
      await manager.query(`SET LOCAL lock_timeout = '5s'`);

      // (1) La fila con lock. Igual que en el movimiento: lo que se decida de
      // acá para abajo es sobre el estado REAL, no sobre una foto.
      const local = SucursalContext.filtro();
      const consulta = manager
        .createQueryBuilder(CuentaOrmEntity, 'cuenta')
        .setLock('pessimistic_write')
        .where('cuenta.id = :id', { id: cuentaId.toString() })
        .andWhere('cuenta.tenant_id = :tenantId', { tenantId });
      if (local !== null) {
        consulta.andWhere('(cuenta.sucursal_id = :localActivo OR cuenta.sucursal_id IS NULL)', {
          localActivo: local,
        });
      }
      const fila = await consulta.getOne();
      if (fila === null) {
        throw new CuentaNoEncontradaException(cuentaId.toString());
      }
      if (!fila.activa) {
        return; // ya estaba desactivada: no-op, como siempre fue
      }

      // (2) El saldo FRESCO decide: `desactivar()` lanza CuentaConSaldoException
      // con el saldo leído bajo el lock, no con el de una pantalla vieja.
      const cuenta = cuentaDesdeOrm(fila);
      cuenta.desactivar();

      // (3) El turno abierto, dentro de la MISMA transacción. El cruce con
      // abrir-caja lo resuelve el lock de la fila de la cuenta (los dos lados
      // lo toman) y, como última palabra, el índice único de turno abierto.
      const turno = await manager.findOne(CierreCajaOrmEntity, {
        where: { tenantId, cuentaId: cuentaId.toString(), estado: 'abierto' },
      });
      if (turno !== null) {
        throw new CuentaConTurnoAbiertoException(cuenta.nombre, turno.fecha);
      }

      // (4) ¿Es destino de algún medio? La verificación inversa que faltó el
      // 23-08. Se mira el mapa COMPLETO del negocio (todos los locales y la
      // configuración sin local): un solo uso alcanza para frenar, y el error
      // nombra el medio y la sucursal para que el dueño sepa qué tocar.
      const usos: Array<{ medio_pago: string; local: string | null }> = await manager.query(
        `SELECT d.medio_pago, s.nombre AS local
           FROM tesoreria_destino_por_medio d
           LEFT JOIN tenancy_sucursales s ON s.id = d.sucursal_id
          WHERE d.tenant_id = $1 AND d.cuenta_id = $2
          ORDER BY d.medio_pago`,
        [tenantId, cuentaId.toString()],
      );
      if (usos.length > 0) {
        throw new CuentaEsDestinoDeMedioException(
          cuenta.nombre,
          usos.map((u) => ({ medio: u.medio_pago, local: u.local })),
        );
      }

      // (5) UPDATE selectivo: jamás `saldo_actual` (P2). El dominio ya soltó
      // la marca de principal en `desactivar()`.
      await manager.update(
        CuentaOrmEntity,
        { id: cuentaId.toString(), tenantId },
        { activa: false, esPrincipal: false },
      );
    });
  }
}
