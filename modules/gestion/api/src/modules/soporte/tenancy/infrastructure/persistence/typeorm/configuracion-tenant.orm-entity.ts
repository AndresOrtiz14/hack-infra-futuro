import { Entity, Column, PrimaryColumn } from 'typeorm';

@Entity('tenancy_configuraciones')
export class ConfiguracionTenantOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid', unique: true })
  tenantId!: string;

  @Column()
  rubro!: string;

  @Column({ type: 'jsonb', name: 'jsonb_terminologia' })
  terminologia!: any;

  @Column({ type: 'jsonb', name: 'jsonb_colores' })
  colores!: { primario: string; secundario: string };

  @Column({ type: 'jsonb', name: 'jsonb_modulos' })
  modulos!: any;

  /**
   * Las claves del catálogo que el negocio tiene encendidas.
   *
   * Nullable para las configuraciones anteriores a la columna: el repositorio
   * las completa derivándolas de los cuatro flags viejos, así ninguna empresa
   * abre el sistema con todo apagado.
   */
  @Column({ type: 'jsonb', name: 'jsonb_modulos_activos', nullable: true })
  modulosActivos!: string[] | null;

  /**
   * Cuándo sale la mercadería y cuándo se emite el documento:
   * `al_entregar` o `con_guia`. Ver la entidad para el porqué de cada una.
   */
  @Column({ name: 'circuito_despacho', type: 'varchar', length: 15, nullable: true })
  circuitoDespacho!: string | null;

  /**
   * Si cada compra recalcula sola el costo del producto por promedio
   * ponderado. Nace encendido: un costo que no se actualiza nunca es la razón
   * por la que el margen de los reportes era ficción.
   */
  @Column({ name: 'el_costo_lo_actualiza_la_compra', type: 'boolean', default: true })
  elCostoLoActualizaLaCompra!: boolean;

  /** Qué trae la etiqueta de la balanza: 'peso', 'precio' o null si no pesa. */
  @Column({ name: 'formato_balanza', type: 'varchar', length: 10, nullable: true })
  formatoBalanza!: string | null;

  /** Cuántos dígitos fijos trae la etiqueta antes del producto: 2 (de fábrica) o 1. */
  @Column({ name: 'prefijo_balanza', type: 'smallint', default: 2 })
  prefijoBalanza!: number;

  /** Hasta qué % de descuento a mano no se pide la clave de un administrador. NULL = sin tope. */
  @Column({ name: 'tope_descuento_manual', type: 'smallint', nullable: true, default: 20 })
  topeDescuentoManual!: number | null;

  /** La caja con banco y tarjetas (`true`) o la simple. Era el módulo "Caja completa". */
  @Column({ name: 'caja_con_banco', type: 'boolean', default: false })
  cajaConBanco!: boolean;
  /** A qué hora termina el día del negocio ('HH:MM', hora de Chile). Ver `dia-del-negocio`. */
  @Column({ name: 'hora_fin_del_dia', type: 'varchar', length: 5, default: '00:00' })
  horaFinDelDia!: string;

  /**
   * Lo que contestó a las preguntas del alta: `{ "emite": true, "stock": false, ... }`.
   * NULL en los negocios que no pasaron por ellas (todos los de antes del 24-10-2026).
   */
  @Column({ name: 'respuestas_del_alta', type: 'jsonb', nullable: true })
  respuestasDelAlta!: Record<string, boolean> | null;

  @Column({ type: 'varchar', nullable: true })
  logo!: string | null;

  /**
   * Los datos del negocio: los que van en el ticket (nombre de fantasía,
   * dirección, teléfono, mensaje de pie) y su identidad tributaria (RUT, tipo
   * de contribuyente, razón social, giro, correo). Default `{}` para las
   * configuraciones que ya existían.
   *
   * `rutVerificadoEl` viaja como texto ISO porque jsonb no tiene fecha: el
   * repositorio lo vuelve a convertir a `Date` al leerlo.
   */
  @Column({ type: 'jsonb', name: 'jsonb_negocio', default: () => "'{}'::jsonb" })
  negocio!: Partial<{
    nombreFantasia: string | null;
    direccion: string | null;
    telefono: string | null;
    mensajePie: string | null;
    rut: string | null;
    tipoContribuyente: string | null;
    razonSocial: string | null;
    giro: string | null;
    email: string | null;
    rutVerificadoEl: string | Date | null;
    rutConsultadoEl: string | Date | null;
  }>;

  @Column()
  moneda!: string;
}
