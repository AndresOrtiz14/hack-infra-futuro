/**
 * LOS FALLOS QUE PASAN ANTES DE QUE SALGA UN BYTE: el nombre del servidor no
 * se resolvió, nadie contestó al conectar, no hay ruta. Con estos el SII no
 * pudo recibir nada y reintentar es seguro. Todo lo demás (el corte por
 * tiempo, la conexión que se cae a mitad, lo que no se reconoce) se trata
 * como que el sobre pudo haber llegado: ante la duda, el folio no vuelve a
 * viajar solo.
 */
const NO_ALCANZO_A_SALIR = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

export function pudoHaberLlegado(error: unknown): boolean {
  const causa = (error as { cause?: { code?: unknown } } | null)?.cause;
  const codigo = typeof causa?.code === 'string' ? causa.code : (error as { code?: unknown } | null)?.code;
  return !(typeof codigo === 'string' && NO_ALCANZO_A_SALIR.has(codigo));
}

/**
 * LOS FALLOS QUE NO SON UNA CAÍDA, SINO UNA CONFIGURACIÓN QUE NO SIRVE (R2.3
 * del repaso fiscal): el certificado TLS del otro lado no se pudo validar, se
 * habló TLS con quien no lo habla, el nombre del servidor no existe o la
 * dirección está mal escrita. No se arreglan solos esperando: antes se
 * contaban como "el SII no está disponible", la boleta se reintentaba cada
 * minuto para siempre y el aviso decía que no había nada que hacer.
 *
 * `EAI_AGAIN` (el DNS no contestó) NO va acá: eso sí es pasajero.
 */
const DE_CONFIGURACION = new Set(['ENOTFOUND', 'ERR_INVALID_URL', 'EPROTO']);

function codigosDelError(error: unknown): string[] {
  const codigos: string[] = [];
  let actual: unknown = error;
  for (let nivel = 0; nivel < 4 && actual !== null && typeof actual === 'object'; nivel++) {
    const codigo = (actual as { code?: unknown }).code;
    if (typeof codigo === 'string') codigos.push(codigo);
    actual = (actual as { cause?: unknown }).cause;
  }
  return codigos;
}

function esDeConfiguracion(codigo: string): boolean {
  return (
    DE_CONFIGURACION.has(codigo) ||
    codigo.startsWith('ERR_TLS_') ||
    codigo.startsWith('ERR_SSL_') ||
    codigo.startsWith('CERT_') ||
    codigo.startsWith('UNABLE_TO_') ||
    codigo.includes('SELF_SIGNED')
  );
}

/**
 * Si el fallo de red es de configuración, el motivo que ve el dueño; si no
 * (una caída de verdad), `null`.
 */
export function motivoDeConfiguracion(error: unknown): string | null {
  const codigo = codigosDelError(error).find(esDeConfiguracion);
  if (codigo === undefined) {
    return null;
  }
  const queFallo =
    codigo === 'ENOTFOUND' || codigo === 'ERR_INVALID_URL'
      ? 'la dirección del SII no existe o está mal escrita'
      : 'no se pudo establecer una conexión segura con el SII';
  return `${queFallo} (${codigo}). No es una caída: revisa la configuración de la conexión con el SII`;
}
