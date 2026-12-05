/** Un turno abierto en un local que tiene hora de cierre configurada. */
export interface TurnoCandidato {
  tenantId: string;
  cierreId: string;
  sucursalId: string;
  local: string;
  /** "HH:MM" hora chilena. */
  horaDeCierre: string;
  /** Cuándo se abrió el turno: el aviso se calcula desde ahí (#77). */
  abiertoEl: Date;
}

/**
 * Lectura CROSS-TENANT (corre fuera de un request, desde el cron): los turnos
 * abiertos de todos los negocios cuyos locales tienen hora de cierre. Es lo
 * único que el cron mira antes de abrir el scope de cada tenant.
 */
export abstract class TurnosSinCerrarPort {
  /** Solo los turnos que TODAVÍA no recibieron su aviso (`aviso_sin_cerrar_en` en null). */
  abstract candidatos(): Promise<TurnoCandidato[]>;
  /**
   * P5: reclama el aviso de UN turno con un UPDATE condicional sobre la marca
   * `aviso_sin_cerrar_en` — `true` = esta corrida ganó y es la que publica;
   * `false` = otra corrida (otra réplica, u otro tick tras un reinicio) ya lo
   * avisó. Es lo que reemplaza al `Set` en memoria del proceso: la decisión
   * "una vez por turno" vive en los DATOS y sobrevive reinicios y réplicas.
   */
  abstract marcarAvisado(cierreId: string): Promise<boolean>;
}
