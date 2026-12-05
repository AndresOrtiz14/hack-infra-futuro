import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Outbox transaccional (Track F6): un evento de dominio se inserta ACÁ en la
 * MISMA transacción que persiste el agregado que lo originó (nunca en un paso
 * separado después de guardar — ese "separado" es exactamente el bug que el
 * outbox existe para cerrar, ver docs/arquitectura.md, deuda técnica ítem 8/25 y
 * sección "Bus de eventos"). Un poller (`ProcesarOutboxPendienteUseCase`) lee las
 * filas con `publishedAt IS NULL`, las redespacha por el bus, y solo marca
 * `publishedAt` si TODOS los handlers terminaron sin lanzar — si alguno lanza,
 * la fila queda pendiente y se reintenta más tarde (`attempts` sube y
 * `nextAttemptAt` la aparta un rato, para poder alertar sobre eventos atascados
 * sin que copen el lote de cada corrida).
 */
@Entity({ name: 'outbox_events' })
@Index(['publishedAt'])
export class OutboxEventOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /**
   * El local donde ocurrió el evento. `null` para lo que no es de ningún local
   * (un producto nuevo, un cliente nuevo). El poller lo usa para reabrir el
   * scope de sucursal: sin él, redespachar una venta no sabría de qué local
   * descontar el stock.
   */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ name: 'aggregate_id', type: 'uuid' })
  aggregateId!: string;

  @Column({ name: 'event_name', type: 'varchar', length: 100 })
  eventName!: string;

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  @Column({ name: 'occurred_on', type: 'timestamptz' })
  occurredOn!: Date;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt!: Date;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;

  /**
   * Cuándo vuelve a ser elegible tras un fallo (backoff exponencial). `null` =
   * elegible ya, que es como nace toda fila nueva y como quedaron las viejas al
   * migrar. Sin esto, una fila envenenada se reintenta cada 30 s para siempre y
   * —como el poller lee las más viejas primero con un límite por corrida— tapa
   * la cola: las filas nuevas nunca llegan a leerse.
   */
  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt!: Date | null;

  /**
   * Cuándo el buzón se rindió con esta fila: agotó el tope de intentos
   * (`OUTBOX_MAX_INTENTOS`) o un handler lanzó `ErrorDefinitivoDeEvento`.
   * `null` = sigue en juego. Una fila fracasada SALE del lote de pendientes
   * (deja de reintentar y de consultar la base cada hora para siempre, que es
   * lo que hacían los 15 cobros del 23-08) y aparece en la bandeja de
   * fracasados, desde donde un admin puede reencolarla con intentos en cero.
   * Es una marca de tiempo y no un booleano por la misma razón que
   * `published_at`: el CUÁNDO es el primer dato que se necesita al mirar un
   * fracaso.
   */
  @Column({ name: 'fracasado_en', type: 'timestamptz', nullable: true })
  fracasadoEn!: Date | null;
}
