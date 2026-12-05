import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Tenant } from '../../../domain/entities/tenant.entity';
import { Dominio } from '../../../domain/entities/dominio.entity';
import { TenantRepository } from '../../../domain/repositories/tenant.repository';
import { Subdominio } from '../../../domain/value-objects/subdominio.vo';
import { TenantOrmEntity } from './tenant.orm-entity';
import { DominioOrmEntity } from './dominio.orm-entity';
import { EstadoTenant } from '../../../domain/value-objects/estado-tenant.vo';
import { Plan } from '../../../domain/value-objects/plan.vo';
import { Rubro } from '../../../domain/value-objects/rubro.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { VigenciaDelPlanCache } from '../../nest/vigencia-del-plan.cache';

@Injectable()
export class TypeOrmTenantRepository implements TenantRepository {
  constructor(
    @InjectRepository(TenantOrmEntity)
    private readonly repo: Repository<TenantOrmEntity>,
    // El guard del plan recuerda el estado medio minuto: quien lo cambia le
    // avisa, para que en esta réplica se note al tiro. Opcional porque el
    // repositorio también se arma a mano dentro de una transacción.
    @Optional() private readonly vigencia?: VigenciaDelPlanCache,
  ) {}

  async guardar(tenant: Tenant): Promise<void> {
    const ormEntity = this.repo.create({
      id: tenant.id.toString(),
      nombre: tenant.nombre,
      subdominio: tenant.subdominio.valor,
      rut: tenant.rut?.valor ?? null,
      rubro: tenant.rubro.codigo,
      plan: tenant.plan.codigo,
      sucursalesAdicionales: tenant.adicionales.sucursales,
      usuariosAdicionales: tenant.adicionales.usuarios,
      packsDeUsuarios: tenant.adicionales.packs,
      adicionalesProximos: tenant.adicionalesProximos,
      adicionalesBajanEl: tenant.adicionalesBajanEl,
      estado: tenant.estado.codigo,
      trialHasta: tenant.trialHasta,
      pagadoHasta: tenant.pagadoHasta,
      ultimoUmbralAvisado: tenant.ultimoUmbralAvisado,
      estadoAntesDeSuspender: tenant.estadoAntesDeSuspender?.codigo ?? null,
      dominios: tenant.dominios.map((d: Dominio) => {
        const dOrm = new DominioOrmEntity();
        dOrm.id = d.id.toString();
        dOrm.tenantId = tenant.id.toString();
        dOrm.hostname = d.hostname;
        dOrm.esPrincipal = d.esPrincipal;
        return dOrm;
      }),
      terminosVersion: tenant.terminos?.version ?? null,
      terminosAceptadosEl: tenant.terminos?.aceptadosEl ?? null,
    });
    // EL NEGOCIO NACE ENTERO O NO NACE (P6, auditoría 24-08). Este era, junto
    // con el de sucursales, uno de los DOS únicos repositorios de agregados con
    // eventos que guardaban con `repo.save` pelado, sin encolar en el buzón: si
    // el camino rápido fallaba (un hipo de la base al publicar), `tenant.creado`
    // no quedaba escrito EN NINGUNA PARTE y el negocio nacía sin cuentas, sin
    // categorías de gasto, sin admin y sin Consumidor Final — la misma forma
    // del incidente de don Claudio (cobros apuntando a donde no hay nada), pero
    // en el alta. Ahora el evento entra en la MISMA transacción que la fila:
    // si esto commitea, la siembra tiene su respaldo durable en `outbox_events`;
    // si revienta, no queda ni el negocio ni el evento.
    //
    // El evento se encola ANTES del INSERT a propósito: dentro de una
    // transacción el orden no cambia el resultado, pero así el test de
    // concurrencia puede probar el rollback de verdad (un subdominio duplicado
    // revienta el INSERT y tiene que llevarse puesto el evento ya encolado).
    //
    // El tenant de la fila del buzón es EL PROPIO agregado, no el del contexto:
    // el alta es pública y corre sin sesión (o con la sesión de otro), así que
    // `TenantContext` acá diría `__sin_tenant__` — y el poller reabriría el
    // scope del negocio equivocado al despachar la siembra.
    await this.repo.manager.transaction(async (manager) => {
      await encolarEnOutbox(manager, tenant.id.toString(), tenant.id.toString(), tenant.domainEvents);
      await manager.save(ormEntity);
    });
    this.vigencia?.olvidar(tenant.id.toString());
  }

  async buscarPorId(id: UniqueEntityId): Promise<Tenant | null> {
    const entity = await this.repo.findOne({
      where: { id: id.toString() },
      relations: { dominios: true },
    });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async buscarPorSubdominio(subdominio: Subdominio): Promise<Tenant | null> {
    const entity = await this.repo.findOne({
      where: { subdominio: subdominio.valor },
      relations: { dominios: true },
    });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async existeSubdominio(subdominio: Subdominio): Promise<boolean> {
    const count = await this.repo.count({ where: { subdominio: subdominio.valor } });
    return count > 0;
  }

  async buscarConVencimientoAntesDe(limite: Date, opciones: { tambienEnConsulta?: boolean } = {}): Promise<Tenant[]> {
    // Dos condiciones y no una columna calculada: un activo sin `pagado_hasta`
    // (don Claudio) no puede aparecer por su `trial_hasta` viejo.
    const entities = await this.repo.find({
      where: [
        { estado: EstadoTenant.TRIAL.codigo, trialHasta: LessThanOrEqual(limite) },
        { estado: EstadoTenant.ACTIVO.codigo, pagadoHasta: LessThanOrEqual(limite) },
        // El que pagó y quedó en modo consulta, para avisarle (#159).
        ...(opciones.tambienEnConsulta === true
          ? [{ estado: EstadoTenant.SOLO_LECTURA.codigo, pagadoHasta: LessThanOrEqual(limite) }]
          : []),
      ],
      relations: { dominios: true },
    });
    return entities.map((e) => this.mapToDomain(e));
  }

  async modificarPlanConBloqueo(
    id: UniqueEntityId,
    cambio: (tenant: Tenant) => boolean,
  ): Promise<{ tenant: Tenant; cambiado: boolean } | null> {
    const resultado = await this.repo.manager.transaction(async (manager) => {
      // Un lock trabado no congela el barrido de todos los negocios: a los 5 s
      // falla este negocio y el barrido sigue con el siguiente.
      await manager.query(`SET LOCAL lock_timeout = '5s'`);
      const tomada: Array<{ id: string }> = await manager.query(
        `SELECT id FROM tenancy_tenants WHERE id = $1 FOR UPDATE`,
        [id.toString()],
      );
      if (tomada.length === 0) return null;
      // Se lee DESPUÉS del lock y con la conexión de la transacción: lo que se
      // decide es sobre lo que hay ahora, no sobre lo que se leyó antes.
      const tenant = await new TypeOrmTenantRepository(manager.getRepository(TenantOrmEntity)).buscarPorId(id);
      if (tenant === null) return null;
      const cambiado = cambio(tenant);
      if (cambiado) {
        await encolarEnOutbox(manager, id.toString(), id.toString(), tenant.domainEvents);
        await manager.update(TenantOrmEntity, { id: id.toString() }, columnasDelPlan(tenant));
      }
      return { tenant, cambiado };
    });
    if (resultado?.cambiado) this.vigencia?.olvidar(id.toString());
    return resultado;
  }

  private mapToDomain(ormEntity: TenantOrmEntity): Tenant {
    const dominios = ormEntity.dominios.map((d: DominioOrmEntity) =>
      Dominio.desdePersistencia(
        { hostname: d.hostname, esPrincipal: d.esPrincipal },
        UniqueEntityId.desde(d.id),
      ),
    );
    return Tenant.desdePersistencia(
      {
        nombre: ormEntity.nombre,
        subdominio: Subdominio.crear(ormEntity.subdominio),
        rut: ormEntity.rut ? Rut.crear(ormEntity.rut) : null,
        rubro: Rubro.desdeCodigo(ormEntity.rubro),
        plan: Plan.desdeCodigo(ormEntity.plan),
        adicionales: {
          sucursales: ormEntity.sucursalesAdicionales ?? 0,
          usuarios: ormEntity.usuariosAdicionales ?? 0,
          packs: ormEntity.packsDeUsuarios ?? 0,
        },
        adicionalesProximos: ormEntity.adicionalesProximos ?? null,
        adicionalesBajanEl: ormEntity.adicionalesBajanEl ?? null,
        estado: EstadoTenant.desdeCodigo(ormEntity.estado),
        trialHasta: ormEntity.trialHasta,
        pagadoHasta: ormEntity.pagadoHasta ?? null,
        ultimoUmbralAvisado: ormEntity.ultimoUmbralAvisado ?? null,
        estadoAntesDeSuspender: ormEntity.estadoAntesDeSuspender
          ? EstadoTenant.desdeCodigo(ormEntity.estadoAntesDeSuspender)
          : null,
        dominios,
        terminos:
          ormEntity.terminosVersion !== null && ormEntity.terminosAceptadosEl !== null
            ? { version: ormEntity.terminosVersion, aceptadosEl: ormEntity.terminosAceptadosEl }
            : null,
      },
      UniqueEntityId.desde(ormEntity.id),
    );
  }
}

/**
 * Las columnas que dicen en qué está el plan del negocio, y solo esas.
 *
 * Las escrituras con la fila tomada (el barrido, los pagos, la consola) guardan
 * esto y nada más: así no pisan un cambio de nombre o de dirección que otro
 * haya hecho en el mismo segundo.
 */
export function columnasDelPlan(
  tenant: Tenant,
): Pick<
  TenantOrmEntity,
  | 'estado'
  | 'plan'
  | 'trialHasta'
  | 'pagadoHasta'
  | 'ultimoUmbralAvisado'
  | 'estadoAntesDeSuspender'
  | 'sucursalesAdicionales'
  | 'usuariosAdicionales'
  | 'packsDeUsuarios'
  | 'adicionalesProximos'
  | 'adicionalesBajanEl'
> {
  return {
    estado: tenant.estado.codigo,
    plan: tenant.plan.codigo,
    trialHasta: tenant.trialHasta,
    pagadoHasta: tenant.pagadoHasta,
    ultimoUmbralAvisado: tenant.ultimoUmbralAvisado,
    estadoAntesDeSuspender: tenant.estadoAntesDeSuspender?.codigo ?? null,
    sucursalesAdicionales: tenant.adicionales.sucursales,
    usuariosAdicionales: tenant.adicionales.usuarios,
    packsDeUsuarios: tenant.adicionales.packs,
    adicionalesProximos: tenant.adicionalesProximos,
    adicionalesBajanEl: tenant.adicionalesBajanEl,
  };
}
