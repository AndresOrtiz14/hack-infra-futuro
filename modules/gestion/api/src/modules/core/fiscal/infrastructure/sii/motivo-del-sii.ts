/**
 * QUÉ DIJO EL SII, EN TEXTO QUE SE PUEDA MOSTRAR.
 *
 * Cuando el SII rechaza algo, el motivo que da suele ser la respuesta completa
 * al problema del comerciante. El caso que originó esto: al pedir folios de
 * boleta, el SII contestó "No puede descargar folios de boleta electrónica.
 * Contribuyente es usuario de Sistema de Emisión de Boletas Electrónicas SII".
 * Eso le decía al dueño, en una frase, exactamente qué trámite le faltaba. El
 * sistema lo tiró como error crudo y el dueño vio "Error interno del servidor".
 *
 * El texto viene del SII, no de SimpleAPI: la API de folios no es un servicio
 * web, es SimpleAPI leyendo el sitio del SII y devolviendo lo que la página
 * dice. Por eso el motivo llega ya escrito en español y dirigido al
 * contribuyente, y por eso conviene pasarlo tal cual en vez de resumirlo.
 *
 * ESTA FUNCIÓN NO PUEDE FALLAR. Corre dentro del manejo de un error que ya
 * ocurrió: si reventara al parsear, taparía el problema original con uno peor y
 * sin relación. Por eso cada paso tiene salida, y el peor caso devuelve el
 * cuerpo crudo.
 */

/**
 * Un toast no es un log. Más allá de esto el texto deja de leerse y empieza a
 * tapar la pantalla, y una respuesta inesperada puede ser una página HTML
 * entera.
 */
const LARGO_MAXIMO = 400;

/** Las formas en que SimpleAPI y el SII nombran el motivo, en orden de preferencia. */
const CLAVES_CON_EL_MOTIVO = ['mensaje', 'Mensaje', 'message', 'Message', 'error', 'Error'];

export function motivoDelSii(cuerpo: string): string {
  const limpio = aplanar(cuerpo);
  if (!limpio) {
    return 'no dio ningún motivo';
  }

  const desdeJson = motivoDelJson(limpio);
  return recortar(desdeJson ?? limpio);
}

/**
 * Deja el texto en una sola línea. El SII manda saltos de línea de Windows
 * dentro de sus mensajes, y en un toast se ven como cuadraditos.
 */
function aplanar(cuerpo: string): string {
  return cuerpo.replace(/\s+/g, ' ').trim();
}

function motivoDelJson(cuerpo: string): string | null {
  let dato: unknown;
  try {
    dato = JSON.parse(cuerpo);
  } catch {
    // No era JSON. Es lo esperable cuando el SII devuelve su página de error.
    return null;
  }
  if (typeof dato === 'string') {
    return aplanar(dato) || null;
  }
  if (dato === null || typeof dato !== 'object') {
    return null;
  }
  const objeto = dato as Record<string, unknown>;
  for (const clave of CLAVES_CON_EL_MOTIVO) {
    const valor = objeto[clave];
    if (typeof valor === 'string' && aplanar(valor)) {
      return aplanar(valor);
    }
  }
  return null;
}

function recortar(texto: string): string {
  return texto.length <= LARGO_MAXIMO ? texto : `${texto.slice(0, LARGO_MAXIMO)}…`;
}
