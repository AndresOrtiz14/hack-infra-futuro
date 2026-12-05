/**
 * Traduce el código de referencia SII entre su representación HTTP (string
 * legible, lo que reciben los DTO) y la que esperan los casos de uso
 * (número 1|2|3, el código que exige el SII en el detalle de la referencia
 * del DTE: 1=anula documento, 2=corrige texto, 3=corrige montos).
 *
 * Se centraliza acá para que el `@IsIn(...)` de los DTO y el mapeo del
 * controller usen la misma lista de valores válidos y no puedan divergir.
 */
export const CODIGOS_REFERENCIA_SII_API = ['anula', 'corrige_texto', 'corrige_montos'] as const;

export type CodigoReferenciaSiiApi = (typeof CODIGOS_REFERENCIA_SII_API)[number];

const MAPA_CODIGO_REFERENCIA_SII: Record<CodigoReferenciaSiiApi, number> = {
  anula: 1,
  corrige_texto: 2,
  corrige_montos: 3,
};

/**
 * Convierte el código de referencia SII recibido por la API (string) al
 * número que espera `CodigoReferenciaSii.desdeNumero(...)` en los casos de
 * uso. En teoría nunca debería llegar un valor fuera de
 * CODIGOS_REFERENCIA_SII_API porque el ValidationPipe global (whitelist +
 * transform) ya lo filtra vía `@IsIn(CODIGOS_REFERENCIA_SII_API)` en el DTO;
 * si igual llega, es un bug de esta capa y se lanza un error explícito en
 * vez de dejar pasar `undefined` silenciosamente.
 */
export function codRefDesdeApi(codigo: string): number {
  const valor = MAPA_CODIGO_REFERENCIA_SII[codigo as CodigoReferenciaSiiApi];
  if (valor === undefined) {
    throw new Error(`Código de referencia SII no reconocido: "${codigo}"`);
  }
  return valor;
}
