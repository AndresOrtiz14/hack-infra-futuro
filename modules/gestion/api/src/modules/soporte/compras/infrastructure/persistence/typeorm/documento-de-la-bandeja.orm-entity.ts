import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Lo que llegó a la casilla de facturas del negocio.
 *
 * Único por negocio, emisor, tipo, folio y huella: el proveedor manda el mismo
 * documento dos veces con normalidad (un reintento, una copia a otro correo), y
 * el choque es lo que distingue "ya lo tenía" de "es nuevo". Con la huella, dos
 * versiones distintas del mismo folio quedan las dos.
 */
@Entity('compras_bandeja_facturas')
@Index('UQ_compras_bandeja_documento', ['tenantId', 'rutEmisor', 'tipoDte', 'folio', 'huella'], { unique: true })
@Index('IDX_compras_bandeja_recibido', ['tenantId', 'recibidoEn'])
export class DocumentoDeLaBandejaTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'tenant_id' })
  tenantId!: string;

  @Column('int', { name: 'tipo_dte' })
  tipoDte!: number;

  @Column('int')
  folio!: number;

  @Column('varchar', { length: 12, name: 'rut_emisor' })
  rutEmisor!: string;

  @Column('varchar', { length: 255, name: 'razon_social_emisor' })
  razonSocialEmisor!: string;

  @Column('int', { name: 'monto_total' })
  montoTotal!: number;

  @Column('date', { name: 'fecha_emision' })
  fechaEmision!: string;

  @Column('varchar', { length: 320 })
  remitente!: string;

  @Column('varchar', { length: 255, name: 'nombre_archivo' })
  nombreArchivo!: string;

  @Column('text')
  xml!: string;

  @Column('varchar', { length: 64 })
  huella!: string;

  @Column('varchar', { length: 20 })
  timbre!: string;

  @Column('varchar', { length: 255, name: 'motivo_del_timbre', nullable: true })
  motivoDelTimbre!: string | null;

  @Column('timestamptz', { name: 'recibido_en' })
  recibidoEn!: Date;

  @Column('timestamptz', { name: 'descartado_en', nullable: true })
  descartadoEn!: Date | null;
}
