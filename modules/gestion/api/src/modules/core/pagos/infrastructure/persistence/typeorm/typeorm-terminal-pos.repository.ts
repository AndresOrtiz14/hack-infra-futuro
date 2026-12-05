import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not, QueryFailedError } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TerminalPos } from '../../../domain/entities/terminal-pos.entity';
import { TerminalPosRepository } from '../../../domain/repositories/terminal-pos.repository';
import { MaquinaYaConectadaException, TerminalPosNoEncontradaException } from '../../../pagos.exceptions';
import { TerminalPosOrmEntity } from './terminal-pos.orm-entity';
import { terminalAOrm, terminalDesdeOrm } from './pagos-orm.mapper';

/** El índice que no deja la misma máquina prendida dos veces en la misma conexión. */
const UNA_MAQUINA_ACTIVA_POR_SERIAL = 'UQ_pagos_terminales_conexion_serial_activa';

/** Adapter TypeORM de `TerminalPosRepository`. */
@Injectable()
export class TypeOrmTerminalPosRepository implements TerminalPosRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(terminal: TerminalPos): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // EL ID NO PUEDE SER EL DE LA MÁQUINA DE OTRO NEGOCIO (13-11-2026). El alta
    // acepta el id que manda la pantalla, y `save` escribe por clave primaria
    // sin mirar de quién es la fila: con el id de una máquina ajena, la fila
    // cambiaba de negocio y su dueño se quedaba sin máquina. `buscarPorId`
    // filtra por negocio, así que desde el caso de uso esa fila no se ve.
    const ajena = await this.dataSource.manager.count(TerminalPosOrmEntity, {
      where: { id: terminal.id.toString(), tenantId: Not(tenantId) },
    });
    if (ajena > 0) {
      throw new TerminalPosNoEncontradaException(terminal.id.toString());
    }
    try {
      await this.dataSource.manager.save(TerminalPosOrmEntity, terminalAOrm(terminal, tenantId));
    } catch (error) {
      // Dos pantallas conectando la misma máquina a la vez: la base decide, y
      // el segundo recibe el mensaje en palabras en vez de un 500.
      const driver = (error as QueryFailedError).driverError as { code?: string; constraint?: string } | undefined;
      if (error instanceof QueryFailedError && driver?.code === '23505' && driver.constraint === UNA_MAQUINA_ACTIVA_POR_SERIAL) {
        throw new MaquinaYaConectadaException(null);
      }
      throw error;
    }
  }

  async buscarPorId(id: UniqueEntityId): Promise<TerminalPos | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(TerminalPosOrmEntity, {
      where: { id: id.toString(), tenantId, conexionId: Not(IsNull()) },
    });
    return fila !== null ? terminalDesdeOrm(fila as TerminalPosOrmEntity & { conexionId: string }) : null;
  }

  async listar(): Promise<TerminalPos[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(TerminalPosOrmEntity, {
      where: { tenantId, conexionId: Not(IsNull()) },
      order: { nombre: 'ASC' },
    });
    return filas.map((fila) => terminalDesdeOrm(fila as TerminalPosOrmEntity & { conexionId: string }));
  }

  async listarPorConexion(conexionId: UniqueEntityId): Promise<TerminalPos[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(TerminalPosOrmEntity, {
      where: { tenantId, conexionId: conexionId.toString() },
      order: { nombre: 'ASC' },
    });
    return filas.map((fila) => terminalDesdeOrm(fila as TerminalPosOrmEntity & { conexionId: string }));
  }
}
