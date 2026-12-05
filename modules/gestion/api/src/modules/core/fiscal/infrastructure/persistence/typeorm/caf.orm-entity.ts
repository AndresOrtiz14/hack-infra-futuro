import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `Caf`. `archivoXml` guarda el contenido del `ArchivoCaf` (XML del
 * SII) CIFRADO con la llave maestra (`cofre:v1:` + base64), porque adentro va la
 * llave privada que timbra los folios. Las filas de antes de 1785710000000
 * estaban en claro; el mapper lee las dos formas.
 */
@Entity({ name: 'cafs' })
@Index(['tenantId'])
@Index(['tipoDte'])
// Un lote de folios se carga UNA vez (P7, migración 1785426000000): el mismo
// rango del mismo tipo y ambiente no puede existir dos veces — el doble clic
// en "Subir" creaba dos lotes con saldo completo y el segundo repartía los
// folios del primero de nuevo. El ambiente es parte de la identidad: cada SII
// (certificación/producción) emite sus rangos por separado.
@Index(['tenantId', 'tipoDte', 'ambiente', 'rangoDesde', 'rangoHasta'], { unique: true })
export class CafOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  /**
   * 'certificacion' o 'produccion'. Se guarda el nombre y no el numero porque
   * esta columna se lee en medio de un problema. Ver `AmbienteSii`.
   */
  @Column({ name: 'ambiente', type: 'varchar', length: 20, default: 'certificacion' })
  ambiente!: string;

  @Column({ name: 'rango_desde', type: 'integer' })
  rangoDesde!: number;

  @Column({ name: 'rango_hasta', type: 'integer' })
  rangoHasta!: number;

  @Column({ name: 'archivo_xml', type: 'text' })
  archivoXml!: string;

  @Column({ name: 'fecha_autorizacion', type: 'timestamptz' })
  fechaAutorizacion!: Date;

  @Column({ name: 'ultimo_folio_asignado', type: 'integer', nullable: true })
  ultimoFolioAsignado!: number | null;

  @Column({ name: 'ultimo_nivel_notificado', type: 'integer', nullable: true })
  ultimoNivelNotificado!: number | null;

  /**
   * El RUT que el SII escribió en el archivo (`<RE>`), sin puntos. Para saber
   * si otro negocio ya cargó estos folios (migración 1788170000000). NULL en
   * los lotes cargados antes del 01-12-2026.
   */
  @Column({ name: 'rut_emisor', type: 'varchar', length: 20, nullable: true })
  rutEmisor!: string | null;
}
