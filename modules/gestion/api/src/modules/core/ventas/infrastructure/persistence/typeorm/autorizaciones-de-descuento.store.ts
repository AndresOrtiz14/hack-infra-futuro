import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { AutorizacionesDeDescuentoPort } from '../../../application/mostrador/tope-de-descuento';
import { AutorizacionesDeInternoPort } from '../../../application/mostrador/comprobante-interno';

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cumple `AutorizacionesDeDescuentoPort` con la tabla `ventas_autorizaciones_descuento`. */
@Injectable()
export class AutorizacionesDeDescuentoStore implements AutorizacionesDeDescuentoPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async registrar(autorizacion: {
    porcentaje: number;
    monto: number;
    sobre: string;
    autorizadoPor?: string | null;
  }): Promise<string> {
    const id = UniqueEntityId.crear().toString();
    await this.dataSource.query(
      `INSERT INTO ventas_autorizaciones_descuento (id, tenant_id, porcentaje, monto, sobre, usuario_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        TenantContext.currentTenantId(),
        autorizacion.porcentaje,
        autorizacion.monto,
        autorizacion.sobre,
        autorizacion.autorizadoPor ?? UsuarioContext.actual(),
      ],
    );
    return id;
  }

  /**
   * Un solo UPDATE condicionado: o la toma este intento, o nadie. Dos ventas a
   * la vez con la misma autorización no pueden pasar las dos, porque la fila
   * queda con `usada_por` de la primera y la segunda ya no cumple el WHERE.
   */
  async usar(id: string, porcentaje: number, usadaPor: string, vigenteDesde: Date): Promise<boolean> {
    if (!ES_UUID.test(id)) return false;
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `UPDATE ventas_autorizaciones_descuento
          SET usada_por = $3, usada_en = COALESCE(usada_en, now())
        WHERE id = $1 AND tenant_id = $2
          AND porcentaje >= $4
          AND creada_en >= $5
          AND (usada_por IS NULL OR usada_por = $3)
        RETURNING id`,
      [id, TenantContext.currentTenantId(), usadaPor.slice(0, 150), porcentaje, vigenteDesde],
    );
    // `query` de un UPDATE ... RETURNING en pg devuelve [filas, cantidad].
    const devueltas = Array.isArray(filas[0]) ? (filas[0] as unknown as Array<{ id: string }>) : filas;
    return devueltas.length > 0;
  }
}

/**
 * Las autorizaciones de vender sin boleta, en la MISMA tabla que las del
 * descuento (sin migración): llevan `porcentaje` 0, así que no sirven para
 * ningún descuento sobre el tope, y este `sobre` fijo, así que una
 * autorización de descuento no sirve para vender sin boleta.
 */
export const SOBRE_DEL_INTERNO = 'comprobante interno';

@Injectable()
export class AutorizacionesDeInternoStore implements AutorizacionesDeInternoPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async registrar(autorizadoPor?: string | null): Promise<string> {
    const id = UniqueEntityId.crear().toString();
    // Quien escribió la clave, no el cajero de la sesión (H10 del 03-12-2026).
    await this.dataSource.query(
      `INSERT INTO ventas_autorizaciones_descuento (id, tenant_id, porcentaje, monto, sobre, usuario_id)
       VALUES ($1, $2, 0, 0, $3, $4)`,
      [id, TenantContext.currentTenantId(), SOBRE_DEL_INTERNO, autorizadoPor ?? UsuarioContext.actual()],
    );
    return id;
  }

  /** El mismo UPDATE condicionado que la del descuento: o la toma este intento, o nadie. */
  async usar(id: string, usadaPor: string, vigenteDesde: Date): Promise<{ autorizadoPor: string | null } | null> {
    if (!ES_UUID.test(id)) return null;
    const filas: Array<{ id: string; usuario_id: string | null }> = await this.dataSource.query(
      `UPDATE ventas_autorizaciones_descuento
          SET usada_por = $3, usada_en = COALESCE(usada_en, now())
        WHERE id = $1 AND tenant_id = $2
          AND sobre = $4 AND porcentaje = 0
          AND creada_en >= $5
          AND (usada_por IS NULL OR usada_por = $3)
        RETURNING id, usuario_id`,
      [id, TenantContext.currentTenantId(), usadaPor.slice(0, 150), SOBRE_DEL_INTERNO, vigenteDesde],
    );
    const devueltas = Array.isArray(filas[0])
      ? (filas[0] as unknown as Array<{ id: string; usuario_id: string | null }>)
      : filas;
    return devueltas.length > 0 ? { autorizadoPor: devueltas[0].usuario_id ?? null } : null;
  }
}
