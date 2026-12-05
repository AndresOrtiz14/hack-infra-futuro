import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Suscripcion } from '../../../domain/entities/suscripcion.entity';
import { SuscripcionRepository } from '../../../domain/repositories/suscripcion.repository';
import { EstadoSuscripcion } from '../../../domain/value-objects/estado-suscripcion.vo';
import {
  ProveedorDeCobro,
  periodicidad,
  planContratado,
  proveedorDeCobro,
} from '../../../domain/value-objects/plan-contratado';
import { SuscripcionOrmEntity } from './suscripcion.orm-entity';

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TypeOrmSuscripcionRepository extends SuscripcionRepository {
  constructor(
    @InjectRepository(SuscripcionOrmEntity)
    private readonly repo: Repository<SuscripcionOrmEntity>,
  ) {
    super();
  }

  /**
   * El `tenant_id` sale de la suscripción y no del contexto: la sincronización
   * diaria y el aviso de pago guardan suscripciones de muchos negocios, y cada
   * una va a su dueño.
   */
  async guardar(suscripcion: Suscripcion): Promise<void> {
    await this.repo.save({
      id: suscripcion.id.toString(),
      tenantId: suscripcion.negocioId,
      proveedor: suscripcion.proveedor,
      plan: suscripcion.plan,
      periodicidad: suscripcion.periodicidad,
      estado: suscripcion.estado.codigo,
      clienteExternoId: suscripcion.clienteExternoId,
      suscripcionExternaId: suscripcion.suscripcionExternaId,
      tarjetaMarca: suscripcion.tarjeta?.marca ?? null,
      tarjetaUltimos4: suscripcion.tarjeta?.ultimos4 ?? null,
      proximoCobro: suscripcion.proximoCobro,
      origenDeVuelta: suscripcion.origenDeVuelta,
      inscripcionToken: suscripcion.inscripcionEnCurso?.token ?? null,
      inscripcionPedidaEl: suscripcion.inscripcionEnCurso?.pedidaEl ?? null,
      mesGratisHasta: suscripcion.mesGratisHasta,
      avisoDeRenovacionPara: suscripcion.avisoDeRenovacionPara,
      creadaEl: suscripcion.creadaEl,
      actualizadaEl: suscripcion.actualizadaEl,
      canceladaEl: suscripcion.canceladaEl,
    });
  }

  async buscarDelNegocioActual(): Promise<Suscripcion | null> {
    const fila = await this.repo.findOne({ where: { tenantId: TenantContext.currentTenantId() } });
    return fila === null ? null : aDominio(fila);
  }

  /** CRUZA NEGOCIOS: la vuelta de la pasarela trae el id y no trae sesión. */
  async buscarPorIdEntreTodosLosNegocios(id: string): Promise<Suscripcion | null> {
    // Un id que no es uuid no es de nadie: se contesta "no existe" en vez de
    // dejar que Postgres lo convierta en un error de formato.
    if (!FORMATO_UUID.test(id)) {
      return null;
    }
    const fila = await this.repo.findOne({ where: { id } });
    return fila === null ? null : aDominio(fila);
  }

  /** CRUZA NEGOCIOS: lo que la pasarela puede estar cobrando, de todos. */
  async listarCobrablesEntreTodosLosNegocios(
    proveedor: ProveedorDeCobro,
    canceladasDesde: Date,
  ): Promise<Suscripcion[]> {
    const filas = await this.repo
      .createQueryBuilder('s')
      .where('s.proveedor = :proveedor', { proveedor })
      .andWhere('s.suscripcion_externa_id IS NOT NULL')
      .andWhere(
        "(s.estado IN ('activa', 'con_problemas') OR (s.estado = 'cancelada' AND s.cancelada_el >= :canceladasDesde))",
        { canceladasDesde },
      )
      .orderBy('s.creada_el', 'ASC')
      .getMany();
    return filas.map(aDominio);
  }

  /** CRUZA NEGOCIOS: las inscripciones de tarjeta sin resolver, pedidas en esa ventana. */
  async listarConInscripcionEnCursoEntreTodosLosNegocios(
    proveedor: ProveedorDeCobro,
    pedidasDesde: Date,
    pedidasHasta: Date,
  ): Promise<Suscripcion[]> {
    const filas = await this.repo
      .createQueryBuilder('s')
      .where('s.proveedor = :proveedor', { proveedor })
      .andWhere('s.inscripcion_token IS NOT NULL')
      .andWhere('s.inscripcion_pedida_el BETWEEN :pedidasDesde AND :pedidasHasta', { pedidasDesde, pedidasHasta })
      .orderBy('s.inscripcion_pedida_el', 'ASC')
      .getMany();
    return filas.map(aDominio);
  }
}

function aDominio(fila: SuscripcionOrmEntity): Suscripcion {
  return Suscripcion.desdePersistencia(
    {
      negocioId: fila.tenantId,
      proveedor: proveedorDeCobro(fila.proveedor),
      plan: planContratado(fila.plan),
      periodicidad: periodicidad(fila.periodicidad),
      estado: EstadoSuscripcion.desdeCodigo(fila.estado),
      clienteExternoId: fila.clienteExternoId,
      suscripcionExternaId: fila.suscripcionExternaId,
      tarjeta:
        fila.tarjetaMarca !== null && fila.tarjetaUltimos4 !== null
          ? { marca: fila.tarjetaMarca, ultimos4: fila.tarjetaUltimos4 }
          : null,
      proximoCobro: fila.proximoCobro,
      origenDeVuelta: fila.origenDeVuelta,
      inscripcionEnCurso:
        fila.inscripcionToken !== null && fila.inscripcionPedidaEl !== null
          ? { token: fila.inscripcionToken, pedidaEl: fila.inscripcionPedidaEl }
          : null,
      mesGratisHasta: fila.mesGratisHasta,
      avisoDeRenovacionPara: fila.avisoDeRenovacionPara,
      creadaEl: fila.creadaEl,
      actualizadaEl: fila.actualizadaEl,
      canceladaEl: fila.canceladaEl,
    },
    UniqueEntityId.desde(fila.id),
  );
}
