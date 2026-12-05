import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `CierreCaja`. El `resumen` es una foto inmutable de VOs (todo
 * `Money`) — se guarda desnormalizado en columnas propias (no jsonb) porque
 * son pocos campos y simples de tipar; queda `null` mientras el cierre sigue
 * abierto (`resumen` del dominio es `null` hasta `cerrar(resumen)`).
 */
@Entity({ name: 'tesoreria_cierres_caja' })
@Index(['tenantId'])
@Index(['cuentaId'])
export class CierreCajaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** Quién ABRIÓ la caja. Nullable: los procesos automáticos no tienen usuario. */
  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId?: string | null;

  /** Quién la CERRÓ. Puede no ser el mismo que abrió (cambio de turno). */
  @Column({ name: 'usuario_cierre_id', type: 'uuid', nullable: true })
  usuarioCierreId?: string | null;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId!: string;

  /** El local donde se hizo el arqueo. */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  /** Saldo de la cuenta al momento de abrir. Null solo en filas anteriores al dato. */
  @Column({ name: 'saldo_al_abrir', type: 'integer', nullable: true })
  saldoAlAbrir!: number | null;

  /** Cuándo se cerró. Null mientras siga abierto (y en cierres viejos). */
  @Column({ name: 'cerrado_en', type: 'timestamptz', nullable: true })
  cerradoEn!: Date | null;

  /** El conteo corte por corte: { "10000": 3, "500": 8 }. Null si no se contó así. */
  @Column({ type: 'jsonb', nullable: true })
  billetaje!: Record<string, number> | null;

  @Column({ name: 'resumen_cobros', type: 'integer', nullable: true })
  resumenCobros!: number | null;

  @Column({ name: 'resumen_egresos', type: 'integer', nullable: true })
  resumenEgresos!: number | null;

  @Column({ name: 'resumen_ventas_del_dia', type: 'integer', nullable: true })
  resumenVentasDelDia!: number | null;

  @Column({ name: 'resumen_saldo_inicial', type: 'integer', nullable: true })
  resumenSaldoInicial!: number | null;

  @Column({ name: 'resumen_saldo_final', type: 'integer', nullable: true })
  resumenSaldoFinal!: number | null;

  /** C2: el cuadre por medio. `[]` en los cierres anteriores a que existiera. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  lineas!: Array<{ medio: string; esperado: number; declarado: number | null; operaciones?: number | null }>;

  /** C2: hubo tarjeta y se cerró sin voucher (o con $0). */
  @Column({ name: 'sin_voucher', type: 'boolean', default: false })
  sinVoucher!: boolean;

  /** C5: si fue reabierto, el cierre que lo reemplaza y el motivo. */
  @Column({ name: 'reemplazado_por', type: 'uuid', nullable: true })
  reemplazadoPor!: string | null;

  @Column({ name: 'motivo_reapertura', type: 'varchar', length: 200, nullable: true })
  motivoReapertura!: string | null;

  /**
   * Del turno reabierto: la hora en que se cerró el original. Las ventas y la
   * tarjeta del local cuentan hasta ahí (lo de después es de la caja que abrió
   * después). NULL = sin corte.
   */
  @Column({ name: 'corte_del_local', type: 'timestamptz', nullable: true })
  corteDelLocal!: Date | null;

  /**
   * Lo que el cajero se llevó al cerrar (lo contado menos lo que dejó). La
   * apertura siguiente lo asienta si el movimiento no quedó anotado. NULL en
   * los cierres sin retiro y en los anteriores a la columna.
   */
  @Column({ name: 'retiro_al_cerrar', type: 'integer', nullable: true })
  retiroAlCerrar!: number | null;

  /**
   * P4: versión optimista. Toda escritura del turno es un UPDATE condicional
   * `WHERE version = :v` (ver `TypeOrmCierreCajaRepository.guardar`); el que
   * llega segundo afecta cero filas en vez de pisar el arqueo del primero.
   * Deliberadamente SIN `@VersionColumn`: la condición la escribe el
   * repositorio a mano, igual que en `restaurant_comandas`.
   */
  @Column({ type: 'integer', default: 0 })
  version!: number;

  /**
   * Cuándo se avisó "este turno sigue abierto" (C5-RF2). NULL = todavía no.
   * Es la marca que hace idempotente el recordatorio POR DATOS: el cron la
   * reclama con un UPDATE condicional, así que ni un reinicio del proceso ni
   * una segunda réplica pueden duplicar el aviso.
   */
  @Column({ name: 'aviso_sin_cerrar_en', type: 'timestamptz', nullable: true })
  avisoSinCerrarEn!: Date | null;
}
