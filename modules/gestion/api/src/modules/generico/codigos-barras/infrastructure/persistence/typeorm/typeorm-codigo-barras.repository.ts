import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CodigoBarrasRepository,
  RegistroCodigoBarras,
} from '../../../domain/codigo-barras.repository';
import { CodigoBarrasOrmEntity } from './codigo-barras.orm-entity';

@Injectable()
export class TypeOrmCodigoBarrasRepository implements CodigoBarrasRepository {
  constructor(private readonly dataSource: DataSource) {}

  async buscar(ean: string): Promise<RegistroCodigoBarras | null> {
    const fila = await this.dataSource.manager.findOneBy(CodigoBarrasOrmEntity, { ean });
    if (!fila) {
      return null;
    }
    return {
      ean: fila.ean,
      nombre: fila.nombre,
      marca: fila.marca,
      fuente: fila.fuente,
      vecesUsado: fila.vecesUsado,
    };
  }

  /**
   * `INSERT ... ON CONFLICT DO NOTHING`, nunca `save`: `save` es un upsert, y
   * con dos negocios agregando el mismo EAN a la vez el segundo pisaba al
   * primero. Así el que llega primero queda.
   */
  async agregarSiFalta(registro: RegistroCodigoBarras): Promise<void> {
    await this.dataSource.manager
      .createQueryBuilder()
      .insert()
      .into(CodigoBarrasOrmEntity)
      .values({
        ean: registro.ean,
        nombre: registro.nombre,
        marca: registro.marca,
        fuente: registro.fuente,
        vecesUsado: registro.vecesUsado,
        actualizadoEn: new Date(),
      })
      .orIgnore()
      .execute();
  }

  /** Un solo UPDATE que suma en la base: dos usos a la vez cuentan dos. */
  async contarUso(ean: string): Promise<void> {
    await this.dataSource.manager
      .createQueryBuilder()
      .update(CodigoBarrasOrmEntity)
      .set({ vecesUsado: () => 'veces_usado + 1', actualizadoEn: new Date() })
      .where('ean = :ean', { ean })
      .execute();
  }
}
