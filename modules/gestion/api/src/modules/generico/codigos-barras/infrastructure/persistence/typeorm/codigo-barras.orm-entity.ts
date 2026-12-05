import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Tabla GLOBAL (sin tenantId, a propósito): diccionario compartido
 * ean → nombre/marca. Ver el contrato de privacidad en
 * `domain/codigo-barras.repository.ts`.
 */
@Entity({ name: 'codigos_barras' })
export class CodigoBarrasOrmEntity {
  @PrimaryColumn({ type: 'varchar', length: 14 })
  ean!: string;

  @Column({ type: 'text' })
  nombre!: string;

  @Column({ type: 'text', nullable: true })
  marca!: string | null;

  @Column({ type: 'varchar', length: 16 })
  fuente!: 'comunidad' | 'off';

  @Column({ name: 'veces_usado', type: 'integer', default: 0 })
  vecesUsado!: number;

  @Column({ name: 'actualizado_en', type: 'timestamptz', default: () => 'now()' })
  actualizadoEn!: Date;
}
