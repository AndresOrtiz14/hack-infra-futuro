import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `DocumentoTributario`. `datosOrigen` (el `DatosDteOrigen` que
 * arma el handler de `comprobante.emitido`) se guarda entero como jsonb: ya es
 * un DTO plano (interfaces, no VOs), es inmutable una vez creado el DTE, y
 * nadie necesita filtrar por sus campos internos en SQL — normalizarlo en
 * columnas no aportaría nada.
 *
 * `(tenant_id, documento_origen_id)` es ÚNICO (migración `1784540000000`): una
 * venta tiene UN DTE y nada más. `EmitirDteParaVentaUseCase` ya lo chequeaba con
 * `buscarPorOrigen`, pero eso es leer-y-después-escribir y desde que el poller
 * del outbox funciona hay dos procesos emitiendo en paralelo. Acá el duplicado
 * no es un renglón de más: son dos folios quemados y dos documentos ante el SII
 * por una sola boleta.
 */
@Entity({ name: 'documentos_tributarios' })
@Index(['tenantId'])
@Index(['tenantId', 'estado'])
@Index(['documentoOrigenId'])
@Index(['tenantId', 'documentoOrigenId'], { unique: true })
// Un folio se usa UNA vez, y lo dice la base (P7, migración 1785425000000):
// cualquier camino que produzca un folio repetido —contador rebobinado, CAF
// duplicado, un script de mañana— tiene que explotar acá, al escribir, y no
// semanas después en el SII con los dos papeles ya entregados.
@Index(['tenantId', 'tipoDte', 'folio', 'ambiente'], { unique: true, where: '"folio" IS NOT NULL' })
export class DocumentoTributarioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  @Column({ name: 'documento_origen_id', type: 'uuid' })
  documentoOrigenId!: string;

  @Column({ type: 'varchar', length: 25 })
  estado!: string;

  @Column({ type: 'integer', nullable: true })
  folio!: number | null;

  /**
   * De qué ambiente del SII salió el folio ('certificacion' o 'produccion'),
   * estampado por los métodos atómicos del repositorio en la MISMA transacción
   * que asigna el folio. Existe porque los folios de certificación y de
   * producción son numeraciones INDEPENDIENTES (cada CAF nace en un ambiente):
   * sin esta columna, el único de folio trataba el folio 1 del set de pruebas
   * y el folio 1 real como el mismo número, y la primera boleta de producción
   * moría contra el índice. Nullable: los documentos anteriores a la columna
   * no declaran ambiente y el único los deja tranquilos (NULL es distinto de
   * NULL para un índice único de Postgres).
   *
   * No viaja en el mapper a propósito: `save()` ignora las propiedades
   * indefinidas, así que ningún otro camino de guardado puede pisarla.
   */
  @Column({ type: 'varchar', length: 20, nullable: true })
  ambiente!: string | null;

  @Column({ name: 'timbrado_en', type: 'timestamptz', nullable: true })
  timbradoEn!: Date | null;

  @Column({ name: 'track_id', type: 'varchar', nullable: true })
  trackId!: string | null;

  @Column({ name: 'sobre_id', type: 'uuid', nullable: true })
  sobreId!: string | null;

  @Column({ name: 'xml_firmado', type: 'text', nullable: true })
  xmlFirmado!: string | null;

  /**
   * Hasta cuándo este DTE está RECLAMADO por un armador de sobres (P6,
   * migración 1785427000000). Null = libre. El mapper de dominio NO la toca:
   * la escriben solo `reclamarPendientesDeEnvio` / `liberarReclamo`, y vence
   * sola si el proceso muere con el lote a medias — mismo diseño que el
   * `next_attempt_at` adelantado del outbox.
   */
  @Column({ name: 'reclamado_hasta', type: 'timestamptz', nullable: true })
  reclamadoHasta?: Date | null;

  /**
   * Lo que dijo el SII al rechazarlo (migración 1785920000000). Null mientras
   * no esté rechazado; se limpia al volver a mandarlo con folio nuevo.
   */
  @Column({ name: 'motivo_rechazo', type: 'varchar', length: 400, nullable: true })
  motivoRechazo?: string | null;

  /**
   * Cuántas veces seguidas el SII no lo recibió (migración 1788195500000). De
   * acá salen la espera antes del próximo intento y el aviso. Null en los
   * documentos de antes: cuenta como cero.
   */
  @Column({ name: 'intentos_de_subida', type: 'integer', nullable: true })
  intentosDeSubida?: number | null;

  /**
   * Cuántas veces el SII rechazó el sobre entero en que iba (migración
   * 1788195600000, R1.4 del repaso fiscal). Null en los de antes: cero.
   */
  @Column({ name: 'rechazos_del_sobre_entero', type: 'integer', nullable: true })
  rechazosDelSobreEntero?: number | null;

  @Column({ name: 'datos_origen', type: 'jsonb' })
  datosOrigen!: Record<string, unknown>;
}
