import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `CertificadoDigital`. */
@Entity({ name: 'certificados_digitales' })
@Index(['tenantId'])
export class CertificadoDigitalOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'rut_contribuyente', type: 'varchar', length: 12 })
  rutContribuyente!: string;

  @Column({ name: 'not_valid_after', type: 'timestamptz' })
  notValidAfter!: Date;

  @Column({ type: 'varchar', length: 100 })
  serie!: string;

  /**
   * El último peldaño de "por vencer" (60, 30, 15 o 7 días) que ya se le avisó
   * al dueño de este certificado. Antes no se guardaba y el aviso se repetía
   * cada día. Lo escribe solo `guardarAlertaVencimiento`.
   */
  @Column({ name: 'ultimo_nivel_notificado', type: 'integer', nullable: true })
  ultimoNivelNotificado!: number | null;

  /**
   * EL ARCHIVO DEL CERTIFICADO Y SU CONTRASEÑA, CIFRADOS.
   *
   * Son la firma del comerciante: con eso se emiten documentos tributarios a su
   * nombre. Están acá y no en una variable del servidor porque la variable es
   * una sola, y con más de un cliente el sistema le firmaría los documentos de
   * todos con el certificado de uno.
   *
   * La llave que los abre NO está en la base: vive en el entorno. Un respaldo
   * filtrado de esta tabla no le sirve a nadie sin ella. Ver `shared/crypto/cofre`.
   *
   * `null` mientras el negocio no haya subido su archivo. En ese caso no se
   * firma nada: no se cae en el certificado de otro.
   */
  @Column({ name: 'pfx_cifrado', type: 'bytea', nullable: true })
  pfxCifrado!: Buffer | null;

  @Column({ name: 'password_cifrado', type: 'bytea', nullable: true })
  passwordCifrado!: Buffer | null;
}
