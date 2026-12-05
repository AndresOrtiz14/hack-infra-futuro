import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '../tenant-context';
import { diaChileno } from '@shared/domain/dia-chileno';

/**
 * SI EL CIRCUITO FISCAL ESTÁ SANO, EN NÚMEROS.
 *
 * El circuito es asíncrono y silencioso: un DTE se timbra, espera un cron que
 * lo mande en un sobre, y otro cron que consulte el veredicto. Si cualquiera de
 * esos dos pasos deja de funcionar, el sistema sigue respondiendo 200 y
 * vendiendo con normalidad, y el comerciante se entera cuando el SII le
 * reclama. Antes de esto, las preguntas de acá abajo solo se podían contestar
 * entrando a la base a mano.
 *
 * Va por SQL y no por los repositorios de fiscal a propósito: es una lectura de
 * operación, no una regla de negocio, y no tiene por qué rehidratar agregados
 * para contar filas. Es el mismo criterio que ya usa
 * `ConciliacionDeTarjetaQuery`, que lee los gastos de compras por SQL en vez de
 * importar el módulo entero para un SUM.
 */

/** El plazo legal de la boleta electrónica: una hora desde que se timbra. */
export const HORAS_PARA_ENVIAR_LA_BOLETA = 1;
/** Pasadas 48 h sin veredicto, el sobre dejó de ser "el SII está lento". */
export const HORAS_PARA_TENER_VEREDICTO = 48;

export interface SaludFiscal {
  ok: boolean;
  /** DTE timbrados que llevan más de una hora sin salir en un sobre. */
  timbradosSinEnviar: number;
  /** Sobres mandados hace más de 48 h que siguen sin veredicto del SII. */
  sobresSinVeredicto: number;
  /** Eventos de dominio esperando en el outbox, y hace cuánto el más viejo. */
  outboxPendientes: number;
  outboxMasViejoEnMinutos: number | null;
  /** El reporte diario de boletas de ayer: 'aceptado', 'enviado', 'rechazado' o null si no corrió. */
  rcofDeAyer: string | null;
  /** Qué está mal, en palabras. Vacío cuando `ok` es true. */
  alertas: string[];
}

@Injectable()
export class SaludFiscalQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async consultar(ahora: Date = new Date()): Promise<SaludFiscal> {
    const tenantId = TenantContext.currentTenantId();

    const [timbrados, sobres, outbox, rcof] = await Promise.all([
      this.timbradosSinEnviar(tenantId, ahora),
      this.sobresSinVeredicto(tenantId, ahora),
      this.outbox(tenantId, ahora),
      this.rcofDeAyer(tenantId, ahora),
    ]);

    const alertas: string[] = [];
    if (timbrados > 0) {
      alertas.push(
        `${timbrados} documento(s) llevan más de ${HORAS_PARA_ENVIAR_LA_BOLETA} h timbrados sin salir en un sobre. ` +
          'El plazo legal de la boleta es de una hora: mira si el cron de envío de sobres está corriendo.',
      );
    }
    if (sobres > 0) {
      alertas.push(
        `${sobres} sobre(s) llevan más de ${HORAS_PARA_TENER_VEREDICTO} h sin veredicto del SII. ` +
          'Mira si el cron de consulta de veredictos está corriendo.',
      );
    }
    if (outbox.pendientes > 0 && outbox.masViejoEnMinutos !== null && outbox.masViejoEnMinutos > 15) {
      alertas.push(
        `El outbox tiene ${outbox.pendientes} evento(s) sin publicar, el más viejo de hace ` +
          `${outbox.masViejoEnMinutos} min. El poller corre cada 30 s, así que se está acumulando.`,
      );
    }
    if (rcof === null) {
      alertas.push(
        'No hay reporte diario de boletas (RCOF) de ayer. O no hubo boletas, o el cron no corrió.',
      );
    } else if (rcof === 'rechazado') {
      alertas.push('El reporte diario de boletas (RCOF) de ayer salió rechazado por el SII.');
    }

    return {
      ok: alertas.length === 0,
      timbradosSinEnviar: timbrados,
      sobresSinVeredicto: sobres,
      outboxPendientes: outbox.pendientes,
      outboxMasViejoEnMinutos: outbox.masViejoEnMinutos,
      rcofDeAyer: rcof,
      alertas,
    };
  }

  /**
   * Timbrados que no salieron en ningún sobre.
   *
   * `sobre_id IS NULL` es la definición de "todavía no salió": el caso que el
   * estado solo no distingue, porque un DTE queda en `timbrado` tanto si recién
   * se timbró como si el cron que arma sobres dejó de correr hace tres días.
   */
  private async timbradosSinEnviar(tenantId: string, ahora: Date): Promise<number> {
    const [fila] = await this.dataSource.query<Array<{ cantidad: number }>>(
      `SELECT count(*)::int AS cantidad
         FROM documentos_tributarios
        WHERE tenant_id = $1
          AND estado = 'timbrado'
          AND sobre_id IS NULL
          AND timbrado_en IS NOT NULL
          AND timbrado_en < $2`,
      [tenantId, new Date(ahora.getTime() - HORAS_PARA_ENVIAR_LA_BOLETA * 3_600_000)],
    );
    return fila.cantidad;
  }

  private async sobresSinVeredicto(tenantId: string, ahora: Date): Promise<number> {
    const [fila] = await this.dataSource.query<Array<{ cantidad: number }>>(
      `SELECT count(*)::int AS cantidad
         FROM sobres_envio
        WHERE tenant_id = $1
          AND estado = 'enviado'
          AND enviado_en < $2`,
      [tenantId, new Date(ahora.getTime() - HORAS_PARA_TENER_VEREDICTO * 3_600_000)],
    );
    return fila.cantidad;
  }

  private async outbox(
    tenantId: string,
    ahora: Date,
  ): Promise<{ pendientes: number; masViejoEnMinutos: number | null }> {
    const [fila] = await this.dataSource.query<Array<{ pendientes: number; mas_viejo: Date | null }>>(
      `SELECT count(*)::int AS pendientes, min(created_at) AS mas_viejo
         FROM outbox_events
        WHERE tenant_id = $1
          AND published_at IS NULL`,
      [tenantId],
    );

    return {
      pendientes: fila.pendientes,
      masViejoEnMinutos:
        fila.mas_viejo === null
          ? null
          : Math.floor((ahora.getTime() - new Date(fila.mas_viejo).getTime()) / 60_000),
    };
  }

  /**
   * El RCOF de ayer, en días chilenos.
   *
   * El día se calcula con `diaChileno` y no con UTC porque la columna guarda el
   * día de calendario del comerciante: consultar "ayer" en UTC, a las 21:00 en
   * Chile, preguntaría por hoy.
   */
  private async rcofDeAyer(tenantId: string, ahora: Date): Promise<string | null> {
    const ayer = diaChileno(new Date(ahora.getTime() - 24 * 3_600_000));
    const [fila] = await this.dataSource.query<Array<{ estado: string }>>(
      `SELECT estado
         FROM fiscal_rcof_envios
        WHERE tenant_id = $1 AND dia = $2::date
        ORDER BY secuencia DESC
        LIMIT 1`,
      [tenantId, ayer],
    );

    return fila?.estado ?? null;
  }
}
