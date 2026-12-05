import { Injectable } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { RegistrarGastoUseCase } from '../../../compras/application/gasto/registrar-gasto.use-case';
import { CrearCategoriaGastoUseCase } from '../../../compras/application/categoria-gasto/crear-categoria-gasto.use-case';
import { NombreCategoriaGastoDuplicadoException } from '@modules/compras/compras.exceptions';
import { GastoRepository } from '../../../compras/domain/repositories/gasto.repository';
import { CategoriaGastoRepository } from '../../../compras/domain/repositories/categoria-gasto.repository';
import { RegistroDeGastosPort } from '../../application/ports/registro-de-gastos.port';
import { LocalDeLaCuentaPort } from '@modules/compras/application/ports/local-de-la-cuenta.port';
import { LocalesDelNegocioPort } from '@modules/compras/application/ports/locales-del-negocio.port';

/**
 * Tesorería registra la comisión de Transbank como GASTO en compras (C4-RN2),
 * por los casos de uso de compras y no escribiendo su tabla: así el gasto
 * publica `gasto.registrado` y tesorería lo descuenta de "por cobrar" por el
 * camino que ya existe, con su idempotencia (`gasto:{id}`).
 *
 * La categoría se busca por nombre entre las activas y se crea si falta. Si
 * dos abonos la crean a la vez, el segundo choca con la unicidad de nombre y
 * se resuelve releyendo: idempotente sin locks.
 */
@Injectable()
export class ComprasRegistroDeGastosAdapter implements RegistroDeGastosPort {
  private readonly registrar: RegistrarGastoUseCase;
  private readonly crearCategoria: CrearCategoriaGastoUseCase;

  constructor(
    private readonly gastosRepo: GastoRepository,
    private readonly categorias: CategoriaGastoRepository,
    private readonly publisher: EventPublisher,
    cuentas: LocalDeLaCuentaPort,
    locales: LocalesDelNegocioPort,
  ) {
    this.registrar = new RegistrarGastoUseCase(gastosRepo, publisher, cuentas, locales);
    this.crearCategoria = new CrearCategoriaGastoUseCase(categorias);
  }

  async asegurarCategoria(nombre: string): Promise<{ id: string }> {
    const existente = await this.buscarPorNombre(nombre);
    if (existente) return existente;
    try {
      return await this.crearCategoria.execute({ nombre });
    } catch (e) {
      if (e instanceof NombreCategoriaGastoDuplicadoException) {
        const otra = await this.buscarPorNombre(nombre);
        if (otra) return otra;
      }
      throw e;
    }
  }

  async registrarGasto(input: {
    id?: string;
    categoriaId: string;
    descripcion: string;
    monto: number;
    fecha: Date;
    cuentaId: string;
    medioPago: string;
    claveIdempotencia?: string;
    delLocal?: boolean;
  }): Promise<{ id: string }> {
    // P5: con clave, el id del gasto se DERIVA (uuid determinístico) en vez de
    // sortearse. El mismo acto produce siempre la misma fila: el guardar de
    // compras es un upsert por PK, así que el reintento reescribe en vez de
    // duplicar, y el handler que descuenta la plata ya es idempotente por
    // `gasto:{id}`. El tenant va en la semilla porque el PK del gasto es
    // global: sin él, la misma clave en dos negocios chocaría de fila.
    const id = input.id ?? (input.claveIdempotencia
      ? UniqueEntityId.derivado(
          `gasto:${TenantContext.currentTenantId()}:${input.claveIdempotencia}`,
        ).toString()
      : undefined);
    try {
      // General del negocio: la comisión la cobra el banco al negocio, no a un
      // mostrador, y no se reparte entre los locales (decisión del 18-10-2026).
      const { delLocal, id: _id, ...datos } = input;
      // Quién lo anotó: el cajero que pagó del cajón, o quien registró el depósito.
      const registradoPor = UsuarioContext.actual();
      return await this.registrar.execute(
        delLocal
          ? // Lo pagado con la plata del cajón es del local de esa caja.
            { ...datos, id, localActivo: SucursalContext.filtro(), registradoPor }
          : { ...datos, id, localActivo: null, general: true, registradoPor },
      );
    } catch (error) {
      // Dos reintentos del MISMO acto (id derivado) corriendo exactamente a la
      // vez pueden chocar en el PK: el `save` de compras hace select-e-inserta
      // y los dos pueden pasar el select vacío. El choque significa que el
      // gasto YA quedó escrito por el otro — devolver su id es la respuesta
      // idempotente, no un error. Solo aplica con id derivado: un gasto con id
      // sorteado no puede chocar más que por bug.
      if (id !== undefined && esViolacionDeUnico(error)) {
        return { id };
      }
      throw error;
    }
  }

  async anularGasto(id: string): Promise<void> {
    const gasto = await this.gastosRepo.buscarPorId(UniqueEntityId.desde(id));
    // Ya anulado (o nunca escrito): no hay nada que deshacer.
    if (gasto === null || gasto.estado.esAnulado()) return;
    gasto.anular();
    await this.gastosRepo.guardar(gasto);
    await this.publisher.publish(gasto.pullDomainEvents());
  }

  async listarCategorias(): Promise<Array<{ id: string; nombre: string }>> {
    const activas = await this.categorias.listarActivas();
    return activas.map((c) => ({ id: c.id.toString(), nombre: c.nombre }));
  }

  private async buscarPorNombre(nombre: string): Promise<{ id: string } | null> {
    const objetivo = nombre.trim().toLowerCase();
    const activas = await this.categorias.listarActivas();
    const hallada = activas.find((c) => c.nombre.trim().toLowerCase() === objetivo);
    return hallada ? { id: hallada.id.toString() } : null;
  }
}

/** Código Postgres de "unique_violation": la fila (por PK) ya la escribió otro. */
function esViolacionDeUnico(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === '23505'
  );
}
