/**
 * Un cierre del historial, listo para mostrar. Incluye quién abrió y quién
 * cerró (nombres, no ids): la trazabilidad es la mitad del valor de un cierre
 * bien hecho — "faltaron cinco lucas" sin un quién no le sirve a nadie.
 */
export interface CierreDelHistorial {
  id: string;
  cuentaId: string;
  /** El local del turno; null en cierres anteriores a multi-local. */
  sucursalId: string | null;
  /**
   * El nombre de ese local (24-10-2026), para "Todos los locales": las cajas
   * suelen llamarse todas "Caja". Opcional para los dobles de prueba de antes.
   */
  local?: string | null;
  /** Apertura, ISO. */
  fecha: string;
  /** Cierre, ISO; null en los cerrados antes de que existiera el dato. */
  cerradoEn: string | null;
  /**
   * Del turno reabierto: hasta dónde cuenta la tarjeta del local, ISO (la hora
   * del cierre original). Opcional para los dobles de prueba de antes.
   */
  corteDelLocal?: string | null;
  estado: 'abierto' | 'cerrado' | 'reemplazado';
  /** C5: si fue reabierto, el id del cierre que lo reemplaza y el motivo. */
  reemplazadoPor: string | null;
  motivoReapertura: string | null;
  saldoAlAbrir: number | null;
  resumen: {
    cobros: number;
    egresos: number;
    ventasDelDia: number;
    saldoInicial: number;
    saldoFinal: number;
    /** 0 cuadró, negativo faltó, positivo sobró. */
    descuadre: number;
  } | null;
  billetaje: Record<string, number> | null;
  /**
   * C2: el cuadre por medio (efectivo, tarjeta, transferencia, cheque). Vacío
   * en los cierres anteriores a C2 (C2-RN1) y en los abiertos. `descuadre`
   * null = ese medio no se declaró.
   */
  lineas: Array<{ medio: string; esperado: number; declarado: number | null; descuadre: number | null; operaciones: number | null }>;
  /** C2: hubo cobros con tarjeta y se cerró sin voucher (o con $0). */
  sinVoucher: boolean;
  /** C5: los retiros del cajón del turno (salidas de efectivo con motivo), del más viejo al más nuevo. */
  retiros: Array<{ fecha: string; monto: number; motivo: string; anulado?: boolean }>;
  /** C5: la suma de esos retiros. */
  retirosTotal: number;
  abrioPor: string | null;
  cerroPor: string | null;
  /**
   * Lo que se ajustó al abrir porque lo contado no era lo anotado: negativo si
   * había menos plata (un retiro que nadie anotó), positivo si había más. 0 si
   * se abrió con lo anotado. No entra en el cuadre del turno: la apertura ya
   * es lo contado.
   */
  ajusteAlAbrir: number;
  /**
   * Si se puede reabrir: solo el último cierre de su local. Reabrir uno más
   * viejo sumaba dos veces lo de los días siguientes.
   */
  reabrible: boolean;
}

/**
 * Puerto de LECTURA del historial de cierres de una cuenta. Es una consulta
 * armada para la pantalla (junta el cierre con los nombres de identidad), no
 * un repositorio de dominio: no rehidrata agregados, devuelve filas.
 */
/** C5-RF4: los filtros del historial. Todos opcionales. */
export interface FiltrosDelHistorial {
  cuentaId?: string;
  desde?: Date;
  hasta?: Date;
  usuarioCierreId?: string;
  /** Solo cierres con algún descuadre distinto de cero, en cualquier medio. */
  soloConDescuadre?: boolean;
  /** Incluir los reemplazados (por defecto sí: se muestran marcados). */
  incluirReemplazados?: boolean;
}

export abstract class HistorialDeCierresPort {
  abstract listar(filtros: FiltrosDelHistorial, limite: number): Promise<CierreDelHistorial[]>;
  /** Un cierre por id, con la misma forma del historial (C3: la cabecera del detalle). */
  abstract buscar(cierreId: string): Promise<CierreDelHistorial | null>;
}
