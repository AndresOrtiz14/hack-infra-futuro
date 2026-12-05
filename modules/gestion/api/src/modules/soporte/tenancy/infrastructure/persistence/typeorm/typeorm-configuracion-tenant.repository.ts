import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { type CircuitoDespacho, type FormatoBalanza, type PrefijoBalanza, type TipoContribuyente, ConfiguracionTenant, DATOS_NEGOCIO_VACIOS } from '../../../domain/entities/configuracion-tenant.entity';
import { modulosDesdeFlagsLegado } from './modulos-desde-flags-legado';
import { traducirClavesModulo } from '@shared/domain/catalogo-modulos';
import { ConfiguracionTenantRepository } from '../../../domain/repositories/configuracion-tenant.repository';
import { ConfiguracionTenantOrmEntity } from './configuracion-tenant.orm-entity';
import { Rubro } from '../../../domain/value-objects/rubro.vo';
import { completarRespuestas } from '../../../domain/preguntas-del-alta';
import { ColorHex } from '../../../domain/value-objects/color-hex.vo';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { VigenciaDelPlanCache } from '../../nest/vigencia-del-plan.cache';

@Injectable()
export class TypeOrmConfiguracionTenantRepository implements ConfiguracionTenantRepository {
  constructor(
    @InjectRepository(ConfiguracionTenantOrmEntity)
    private readonly repo: Repository<ConfiguracionTenantOrmEntity>,
    // El guard de módulos recuerda medio minuto qué tiene encendido cada
    // negocio: al guardar se le avisa, para que apagar un módulo se note al
    // tiro en esta réplica. Opcional por las pruebas que arman el repositorio
    // a mano.
    @Optional() private readonly vigencia?: VigenciaDelPlanCache,
  ) {}

  async guardar(configuracion: ConfiguracionTenant): Promise<void> {
    const ormEntity = this.repo.create({
      id: configuracion.id.toString(),
      tenantId: configuracion.tenantId.toString(),
      rubro: configuracion.rubro.codigo,
      terminologia: configuracion.terminologia,
      colores: {
        primario: configuracion.colorPrimario.valor,
        secundario: configuracion.colorSecundario.valor,
      },
      // `jsonb_modulos` ya NO es un dato del negocio: es la copia calculada de
      // la lista, y se sigue escribiendo por dos razones. La columna es NOT
      // NULL, y una configuración vieja sin `jsonb_modulos_activos` se rehidrata
      // desde acá (ver más abajo). El agregado no la lee nunca.
      modulos: configuracion.modulos,
      modulosActivos: configuracion.modulosActivos,
      circuitoDespacho: configuracion.circuitoDespacho,
      elCostoLoActualizaLaCompra: configuracion.elCostoLoActualizaLaCompra,
      formatoBalanza: configuracion.formatoBalanza,
      prefijoBalanza: configuracion.prefijoBalanza,
      topeDescuentoManual: configuracion.topeDescuentoManual,
      cajaConBanco: configuracion.cajaConBanco,
      horaFinDelDia: configuracion.horaFinDelDia,
      respuestasDelAlta: configuracion.respuestasDelAlta,
      logo: configuracion.logo,
      negocio: configuracion.datosNegocio,
      moneda: configuracion.moneda,
    });
    const tenantId = configuracion.tenantId.toString();
    await this.repo.manager.transaction(async (manager) => {
      await manager.save(ConfiguracionTenantOrmEntity, ormEntity);
      await encolarEnOutbox(manager, tenantId, configuracion.id.toString(), configuracion.domainEvents);
    });
    this.vigencia?.olvidar(tenantId);
  }

  async buscarPorTenantId(tenantId: UniqueEntityId): Promise<ConfiguracionTenant | null> {
    const entity = await this.repo.findOne({ where: { tenantId: tenantId.toString() } });
    if (!entity) return null;
    return ConfiguracionTenant.desdePersistencia(
      {
        tenantId: UniqueEntityId.desde(entity.tenantId),
        rubro: Rubro.desdeCodigo(entity.rubro),
        terminologia: entity.terminologia,
        colorPrimario: ColorHex.crear(entity.colores.primario),
        colorSecundario: ColorHex.crear(entity.colores.secundario),
        // Las configuraciones anteriores a la columna se derivan de los cuatro
        // interruptores viejos: sin esto, un negocio que ya venía andando
        // abriría el sistema con TODO apagado. Es el ÚNICO lugar que todavía
        // los lee, y solo cuando la lista no existe.
        //
        // Y una lista con claves de antes del catálogo nuevo (24-10-2026) se
        // lee con las de hoy: la migración ya las tradujo, pero una réplica
        // vieja pudo guardar una durante el despliegue.
        modulosActivos: traducirClavesModulo(entity.modulosActivos ?? modulosDesdeFlagsLegado(entity.modulos)),
        // Las configuraciones viejas no lo tienen: el circuito más simple es el
        // que ya venían usando sin saberlo.
        circuitoDespacho: (entity.circuitoDespacho ?? 'al_entregar') as CircuitoDespacho,
        // Los negocios anteriores a la columna arrancan con la función encendida.
        elCostoLoActualizaLaCompra: entity.elCostoLoActualizaLaCompra !== false,
        formatoBalanza: (entity.formatoBalanza ?? null) as FormatoBalanza,
        prefijoBalanza: (entity.prefijoBalanza === 1 ? 1 : 2) as PrefijoBalanza,
        topeDescuentoManual: entity.topeDescuentoManual ?? null,
        cajaConBanco: entity.cajaConBanco === true,
        horaFinDelDia: entity.horaFinDelDia ?? undefined,
        // Los negocios de antes de las preguntas del alta no las contestaron.
        // Si alguna vez se guarda algo raro, se completa con lo del rubro.
        respuestasDelAlta:
          entity.respuestasDelAlta == null
            ? null
            : completarRespuestas(Rubro.desdeCodigo(entity.rubro).codigo, entity.respuestasDelAlta),
        logo: entity.logo,
        // Las configuraciones anteriores a la columna traen `{}`: se completan
        // con los vacíos para que el agregado nunca vea un campo indefinido.
        // La fecha en que el SII confirmó el RUT vuelve del jsonb como texto:
        // el dominio la trabaja como fecha, así que se rehidrata acá.
        datosNegocio: {
          ...DATOS_NEGOCIO_VACIOS,
          ...(entity.negocio ?? {}),
          tipoContribuyente: (entity.negocio?.tipoContribuyente ?? null) as TipoContribuyente | null,
          rutVerificadoEl:
            entity.negocio?.rutVerificadoEl == null
              ? null
              : new Date(entity.negocio.rutVerificadoEl),
          rutConsultadoEl:
            entity.negocio?.rutConsultadoEl == null
              ? null
              : new Date(entity.negocio.rutConsultadoEl),
        },
        moneda: entity.moneda,
      },
      UniqueEntityId.desde(entity.id),
    );
  }
}
