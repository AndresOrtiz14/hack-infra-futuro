/**
 * EN QUÉ NEGOCIO SE TRABAJA, SIN IMPORTAR `TenantContext`.
 *
 * La vuelta de OAuth, los avisos de Mercado Pago y el barrido que renueva los
 * tokens corren SIN sesión: el negocio lo dice el `state` firmado, la cuenta
 * del aviso o la fila que se recorre. Este puerto abre ese negocio para el
 * trabajo que sigue, igual que lo abre una request con sesión.
 */
export abstract class ContextoDeNegocioPort {
  /** El negocio de la request en curso. */
  abstract negocioActual(): string;

  abstract ejecutarEn<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T>;
}
