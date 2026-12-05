import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { OutboxEventOrmEntity } from './outbox-event.orm-entity';

/**
 * Desde cuándo un `next_attempt_at` a futuro deja de ser backoff y pasa a ser
 * una mano humana.
 *
 * El backoff normal tiene techo en `OUTBOX_BACKOFF_TECHO_SEG` (una hora), y el
 * reclamo de un lote dura quince minutos. Nada que el buzón haga por su cuenta
 * aparta una fila más de un día. Así que si una fila está apartada más allá de
 * eso, alguien la estacionó a mano.
 */
export const RETENIDO_DESDE_HORAS = 24;

/**
 * Por qué esta fila no va a salir sola.
 *
 * - `fracasado` — el buzón se rindió: agotó los intentos o un handler dijo que
 *   reintentar no servía.
 * - `retenido` — nadie se rindió: una persona la apartó para que dejara de
 *   sonar mientras se arreglaba la causa.
 *
 * Las dos significan lo mismo para el negocio (esa plata no llegó), y por eso
 * viven en la misma bandeja. Pero no se arreglan igual, así que se distinguen.
 */
export type EstadoDetenido = 'fracasado' | 'retenido';

/**
 * Una fila detenida, contada para la persona que mira la bandeja: qué evento
 * era, cuántas veces se intentó y cuál fue el error final. El payload no viaja
 * entero a propósito: es jsonb interno y en la bandeja solo confunde; para la
 * cirugía fina está la base.
 */
export interface EventoFracasadoResumen {
  id: string;
  evento: string;
  agregadoId: string;
  intentos: number;
  ultimoError: string | null;
  ocurrioEl: Date;
  estado: EstadoDetenido;
  /** Cuándo se rindió el buzón. `null` en las retenidas: nadie se rindió. */
  fracasoEl: Date | null;
}

/**
 * La bandeja de detenidos del negocio actual. Existe porque un fracaso que
 * solo vive en `last_error` es indistinguible del silencio (el incidente del
 * 23-08: 15 cobros reintentando 34 veces sin que nadie se enterara). La
 * campana avisa; esta bandeja es donde el admin ve el detalle y decide.
 *
 * Muestra las fracasadas Y las retenidas. Que falten las retenidas es el mismo
 * silencio con otra ropa: el 24-08 se estacionaron 17 cobros en el año 2099
 * para que no dispararan diecisiete campanas de golpe, y quedaron invisibles
 * justo en la pantalla hecha para verlos. Apartar una fila para no molestar al
 * comerciante es legítimo; esconderla de quien tiene que arreglarla, no.
 */
@Injectable()
export class ListarEventosFracasadosUseCase {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async execute(): Promise<EventoFracasadoResumen[]> {
    const filas = await this.dataSource
      .getRepository(OutboxEventOrmEntity)
      .createQueryBuilder('e')
      .where('e.tenant_id = :tenant', { tenant: TenantContext.currentTenantId() })
      .andWhere(
        '(e.fracasado_en IS NOT NULL OR (e.published_at IS NULL AND e.next_attempt_at > :umbral))',
        { umbral: new Date(Date.now() + RETENIDO_DESDE_HORAS * 3600 * 1000) },
      )
      // Lo más reciente arriba, sea por dónde haya entrado a la bandeja.
      .orderBy('COALESCE(e.fracasado_en, e.occurred_on)', 'DESC')
      .take(100)
      .getMany();
    return filas.map((fila) => ({
      id: fila.id,
      evento: fila.eventName,
      agregadoId: fila.aggregateId,
      intentos: fila.attempts,
      ultimoError: fila.lastError,
      ocurrioEl: fila.occurredOn,
      estado: fila.fracasadoEn === null ? 'retenido' : 'fracasado',
      fracasoEl: fila.fracasadoEn,
    }));
  }
}

/**
 * Devuelve una fila detenida al lote de pendientes, con los intentos en cero.
 * Sirve para las dos formas de estar detenida: la que fracasó y la que alguien
 * retuvo.
 *
 * Es acción humana a propósito: el fracaso significa "reintentar no lo iba a
 * arreglar", así que reencolar sin haber corregido la causa (prender la cuenta
 * apagada, crear la ficha que faltaba) es fabricar el mismo fracaso de nuevo —
 * con su aviso, eso sí, porque el ciclo completo vuelve a correr.
 *
 * El UPDATE es condicional y acotado al negocio actual: dos admins apretando
 * "reintentar" a la vez producen UN reencolado (el segundo recibe `false`),
 * y nadie puede reencolar filas de otro negocio. La condición se apaga sola en
 * los dos casos — la fracasada deja de tener `fracasado_en`, y la retenida deja
 * de estar a futuro — así que la carrera se cierra igual por los dos caminos.
 * `last_error` se conserva: es la historia de por qué estuvo acá. Y exige
 * `published_at IS NULL`: una fila publicada no se reencola jamás, aunque
 * algún estado cruzado viejo la muestre también como fracasada — reencolarla
 * seria despachar dos veces un evento que ya salió.
 */
@Injectable()
export class ReencolarEventoFracasadoUseCase {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async execute(id: string): Promise<boolean> {
    const resultado = await this.dataSource
      .getRepository(OutboxEventOrmEntity)
      .createQueryBuilder()
      .update()
      .set({ fracasadoEn: null, attempts: 0, nextAttemptAt: new Date() })
      .where(
        'id = :id AND tenant_id = :tenant AND published_at IS NULL' +
          ' AND (fracasado_en IS NOT NULL OR next_attempt_at > :umbral)',
        {
          id,
          tenant: TenantContext.currentTenantId(),
          umbral: new Date(Date.now() + RETENIDO_DESDE_HORAS * 3600 * 1000),
        },
      )
      .execute();
    return (resultado.affected ?? 0) > 0;
  }
}
