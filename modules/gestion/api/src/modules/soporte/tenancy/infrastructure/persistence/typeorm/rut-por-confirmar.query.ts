import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * QUIÉNES ESTÁN ESPERANDO QUE EL SII LOS RECONOZCA.
 *
 * Consulta CROSS-tenant, igual que la de los crons fiscales: los repositorios
 * de dominio filtran por el tenant activo, así que esto es el paso previo que
 * decide qué scopes abrir.
 *
 * El caso que resuelve: un negocio que recién parte carga su RUT, le
 * preguntamos al SII y todavía no figura porque no pidió la autorización de
 * facturación electrónica. Semanas después el SII lo tiene. Si esperáramos a
 * que el comerciante se acuerde de apretar el botón de nuevo, se quedaría en
 * "sin comprobar" para siempre.
 */
@Injectable()
export class RutPorConfirmarQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Tenants con RUT cargado, todavía sin confirmar, y a los que no le
   * preguntamos al SII en los últimos `diasDeEspera` días.
   *
   * La espera existe para no golpear al SII todos los días por un negocio que
   * está esperando un trámite que tarda semanas.
   */
  async pendientes(ahora: Date, diasDeEspera: number): Promise<string[]> {
    const desde = new Date(ahora.getTime() - diasDeEspera * 24 * 60 * 60 * 1000);
    const filas: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT tenant_id FROM tenancy_configuraciones
        WHERE jsonb_negocio->>'rut' IS NOT NULL
          AND jsonb_negocio->>'rutVerificadoEl' IS NULL
          AND (
            jsonb_negocio->>'rutConsultadoEl' IS NULL
            OR (jsonb_negocio->>'rutConsultadoEl')::timestamptz <= $1
          )`,
      [desde.toISOString()],
    );
    return filas.map((f) => f.tenant_id);
  }
}
