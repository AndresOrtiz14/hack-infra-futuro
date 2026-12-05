import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Between, DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  ServicioDeTerceros,
  TipoComision,
} from '../../../domain/entities/servicio-de-terceros.entity';
import { OperacionDeServicio } from '../../../domain/entities/operacion-de-servicio.entity';
import {
  OperacionDeServicioRepository,
  ServicioDeTercerosRepository,
} from '../../../domain/repositories/servicio-de-terceros.repository';
import {
  OperacionDeServicioOrmEntity,
  RendicionDeServicioOrmEntity,
  ServicioDeTercerosOrmEntity,
} from './servicio-de-terceros.orm-entity';

@Injectable()
export class TypeOrmServicioDeTercerosRepository implements ServicioDeTercerosRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(servicio: ServicioDeTerceros): Promise<void> {
    const fila = new ServicioDeTercerosOrmEntity();
    fila.id = servicio.id.toString();
    fila.tenantId = TenantContext.currentTenantId();
    fila.nombre = servicio.nombre;
    fila.tipoComision = servicio.tipoComision;
    fila.valor = String(servicio.valor);
    fila.activo = servicio.activo;
    await this.dataSource.manager.save(ServicioDeTercerosOrmEntity, fila);
  }

  async buscarPorId(id: UniqueEntityId): Promise<ServicioDeTerceros | null> {
    const fila = await this.dataSource.manager.findOne(ServicioDeTercerosOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    return fila === null ? null : rehidratarServicio(fila);
  }

  async listar(): Promise<ServicioDeTerceros[]> {
    const filas = await this.dataSource.manager.find(ServicioDeTercerosOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId() },
      order: { nombre: 'ASC' },
    });
    return filas.map(rehidratarServicio);
  }
}

@Injectable()
export class TypeOrmOperacionDeServicioRepository implements OperacionDeServicioRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(operacion: OperacionDeServicio): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const existente = await this.dataSource.manager.findOne(OperacionDeServicioOrmEntity, {
      where: { id: operacion.id.toString(), tenantId },
      select: { id: true, sucursalId: true },
    });
    const fila = new OperacionDeServicioOrmEntity();
    fila.id = operacion.id.toString();
    fila.tenantId = tenantId;
    fila.sucursalId =
      existente?.sucursalId ?? SucursalContext.paraEscribir('registrar una recarga');
    fila.servicioId = operacion.servicioId.toString();
    fila.nombreServicio = operacion.nombreServicio;
    fila.recibido = operacion.recibido;
    fila.comision = operacion.comision;
    fila.referencia = operacion.referencia;
    fila.cuentaId = operacion.cuentaId.toString();
    fila.medioPago = operacion.medioPago;
    fila.fecha = operacion.fecha;
    fila.anuladaEn = operacion.anuladaEn;
    fila.motivoAnulacion = operacion.motivoAnulacion;
    await this.dataSource.manager.save(OperacionDeServicioOrmEntity, fila);
  }

  async buscarPorId(id: UniqueEntityId): Promise<OperacionDeServicio | null> {
    const fila = await this.dataSource.manager.findOne(OperacionDeServicioOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    return fila === null ? null : rehidratarOperacion(fila);
  }

  async saldosPorServicio(): Promise<Array<{ servicioId: string; aRendir: number; rendido: number }>> {
    const local = SucursalContext.filtro();
    const params: unknown[] = [TenantContext.currentTenantId()];
    if (local !== null) params.push(local);
    const filtroLocal = local !== null ? 'AND sucursal_id = $2' : '';
    const filas: Array<{ servicio_id: string; a_rendir: string; rendido: string }> = await this.dataSource.query(
      `WITH cobrado AS (
         SELECT servicio_id, sum(recibido - comision) AS a_rendir
           FROM tesoreria_operaciones_servicio
          WHERE tenant_id = $1 AND anulada_en IS NULL ${filtroLocal}
          GROUP BY servicio_id
       ),
       pagado AS (
         SELECT servicio_id, sum(monto) AS rendido
           FROM tesoreria_servicios_rendiciones
          WHERE tenant_id = $1 ${filtroLocal}
          GROUP BY servicio_id
       )
       SELECT COALESCE(c.servicio_id, p.servicio_id) AS servicio_id,
              COALESCE(c.a_rendir, 0) AS a_rendir,
              COALESCE(p.rendido, 0) AS rendido
         FROM cobrado c
         FULL JOIN pagado p ON p.servicio_id = c.servicio_id`,
      params,
    );
    return filas.map((f) => ({ servicioId: f.servicio_id, aRendir: Number(f.a_rendir), rendido: Number(f.rendido) }));
  }

  async buscarRendicion(id: string): Promise<{ servicioId: string; monto: number } | null> {
    const fila = await this.dataSource.manager.findOne(RendicionDeServicioOrmEntity, {
      where: { id, tenantId: TenantContext.currentTenantId() },
      select: { servicioId: true, monto: true },
    });
    return fila === null ? null : { servicioId: fila.servicioId, monto: fila.monto };
  }

  async registrarRendicion(rendicion: {
    id: string;
    servicioId: string;
    monto: number;
    cuentaId: string;
    medioPago: string;
    fecha: Date;
  }): Promise<void> {
    const fila = new RendicionDeServicioOrmEntity();
    fila.id = rendicion.id;
    fila.tenantId = TenantContext.currentTenantId();
    fila.sucursalId = SucursalContext.paraEscribir('anotar un pago a la compañía');
    fila.servicioId = rendicion.servicioId;
    fila.monto = rendicion.monto;
    fila.cuentaId = rendicion.cuentaId;
    fila.medioPago = rendicion.medioPago;
    fila.fecha = rendicion.fecha;
    // El reintento por señal cortada trae el mismo id: no se anota dos veces.
    await this.dataSource.manager
      .createQueryBuilder()
      .insert()
      .into(RendicionDeServicioOrmEntity)
      .values(fila)
      .orIgnore()
      .execute();
  }

  async listarEntre(desde: Date, hasta: Date): Promise<OperacionDeServicio[]> {
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(OperacionDeServicioOrmEntity, {
      where: {
        tenantId: TenantContext.currentTenantId(),
        fecha: Between(desde, hasta),
        ...(local !== null ? { sucursalId: local } : {}),
      },
      order: { fecha: 'DESC' },
    });
    return filas.map(rehidratarOperacion);
  }
}

function rehidratarServicio(fila: ServicioDeTercerosOrmEntity): ServicioDeTerceros {
  return ServicioDeTerceros.desdePersistencia(
    {
      nombre: fila.nombre,
      tipoComision: fila.tipoComision as TipoComision,
      // `numeric` vuelve como string del driver.
      valor: Number(fila.valor),
      activo: fila.activo,
    },
    UniqueEntityId.desde(fila.id),
  );
}

function rehidratarOperacion(fila: OperacionDeServicioOrmEntity): OperacionDeServicio {
  return OperacionDeServicio.desdePersistencia(
    {
      servicioId: UniqueEntityId.desde(fila.servicioId),
      nombreServicio: fila.nombreServicio,
      recibido: fila.recibido,
      comision: fila.comision,
      referencia: fila.referencia,
      cuentaId: UniqueEntityId.desde(fila.cuentaId),
      medioPago: fila.medioPago,
      fecha: fila.fecha,
      anuladaEn: fila.anuladaEn ?? null,
      motivoAnulacion: fila.motivoAnulacion ?? null,
    },
    UniqueEntityId.desde(fila.id),
  );
}
