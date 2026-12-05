import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `IntentoCobroPos`. El id es también la clave de idempotencia
 * ante el proveedor.
 *
 * Los índices viven en las migraciones (`1785140000000-TerminalesPos` y
 * `1785600000000-ElCobroConMaquinaNoSeDuplica`); acá se declaran para que se
 * lean junto a las columnas. El que importa es el único parcial: una venta no
 * puede tener dos cobros vivos, ni uno vivo y otro aprobado.
 */
@Entity({ name: 'pagos_intentos_pos' })
@Index(['tenantId'])
@Index(['tenantId', 'estado'])
@Index('UQ_pagos_intento_vivo_o_aprobado_por_venta', ['tenantId', 'ventaId'], {
  unique: true,
  where: `"venta_id" IS NOT NULL AND "estado" IN ('pendiente', 'en_terminal', 'sin_respuesta', 'expirado', 'aprobado')`,
})
export class IntentoCobroPosOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'terminal_id', type: 'uuid' })
  terminalId!: string;

  @Column({ name: 'venta_id', type: 'uuid', nullable: true })
  ventaId!: string | null;

  @Column({ name: 'monto_pesos', type: 'bigint' })
  montoPesos!: string;

  /** Preferencia de la caja. NULL = la elige el cliente en la máquina. */
  @Column({ name: 'medio_pago', type: 'varchar', length: 10, nullable: true })
  medioPago!: string | null;

  @Column({ type: 'varchar', length: 140, nullable: true })
  descripcion!: string | null;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ name: 'referencia_proveedor', type: 'varchar', length: 64, nullable: true })
  referenciaProveedor!: string | null;

  @Column({ name: 'motivo_rechazo', type: 'varchar', length: 300, nullable: true })
  motivoRechazo!: string | null;

  /**
   * La respuesta CRUDA del proveedor al resolverse (jsonb): material de
   * conciliación. La columna se sigue llamando `autorizacion` porque así nació;
   * el código de autorización propiamente tal va en `codigo_autorizacion`.
   */
  @Column({ name: 'autorizacion', type: 'jsonb', nullable: true })
  respuestaProveedor!: Record<string, unknown> | null;

  @Column({ name: 'codigo_autorizacion', type: 'varchar', length: 64, nullable: true })
  codigoAutorizacion!: string | null;

  @Column({ name: 'tarjeta_marca', type: 'varchar', length: 30, nullable: true })
  tarjetaMarca!: string | null;

  @Column({ name: 'tarjeta_ultimos4', type: 'varchar', length: 4, nullable: true })
  tarjetaUltimos4!: string | null;

  @Column({ name: 'tarjeta_tipo', type: 'varchar', length: 10, nullable: true })
  tarjetaTipo!: string | null;

  /** El local, la caja del turno y quién lo mandó. NULL en los intentos anteriores a guardarlos. */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ name: 'caja_id', type: 'uuid', nullable: true })
  cajaId!: string | null;

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId!: string | null;

  @Column({ type: 'timestamptz' })
  creado!: Date;

  @Column({ type: 'timestamptz' })
  vence!: Date;

  @Column({ name: 'consultado_en', type: 'timestamptz', nullable: true })
  consultadoEn!: Date | null;

  @Column({ name: 'resuelto_en', type: 'timestamptz', nullable: true })
  resueltoEn!: Date | null;

  @Column({ name: 'venta_revisada_en', type: 'timestamptz', nullable: true })
  ventaRevisadaEn!: Date | null;

  @Column({ name: 'sin_venta_desde', type: 'timestamptz', nullable: true })
  sinVentaDesde!: Date | null;

  /** Por qué la venta no se completó (migración 1785620100000). NULL fuera de la bandeja. */
  @Column({ name: 'motivo_sin_venta', type: 'varchar', length: 300, nullable: true })
  motivoSinVenta!: string | null;

  /**
   * M0-RF4: versión optimista. Toda escritura de un intento existente es un
   * UPDATE condicional `WHERE version = :v` (ver
   * `TypeOrmIntentoCobroPosRepository.guardar`). Deliberadamente SIN
   * `@VersionColumn`, igual que `restaurant_comandas` y los cierres de caja.
   */
  @Column({ type: 'integer', default: 0 })
  version!: number;
}
