import { momentoChileno } from '../../../../../../shared/domain/dia-chileno';

/**
 * COMPARAR NUESTRO TIMBRE CONTRA EL QUE HOY FUNCIONA.
 *
 * El proveedor devuelve el documento ya firmado, y adentro viene SU timbre. Eso
 * lo convierte en el mejor juez posible: es un timbre que el SII acepta, para
 * un documento del que tenemos todos los datos de entrada. Si el nuestro sale
 * idéntico, sabemos que sabemos, sin haberle mandado nada al SII y sin
 * arriesgar una venta.
 *
 * POR QUÉ HACE FALTA COMPARAR POR CAMPO Y NO CON UN `===`.
 *
 * Un timbre son dos mil caracteres en una sola línea. Saber que "no calzan" no
 * sirve de nada: hay que saber que el monto salió con centavos, o que la razón
 * social se cortó un carácter antes, o que lo único distinto es la firma (que
 * significa que el problema está en los bytes y no en los datos). Por eso esto
 * devuelve el campo, lo nuestro y lo de ellos.
 *
 * EL DETALLE DEL RELOJ. El `<TSTED>` lleva el momento en que se generó el
 * timbre, así que dos timbres del mismo documento hechos en segundos distintos
 * jamás serían iguales, y toda la comparación sería inútil. Por eso existe
 * `momentoDelTimbre`: se le saca la hora al timbre del proveedor y se construye
 * el nuestro con ESA hora. Así lo único que puede diferir son cosas reales.
 */

export interface DiferenciaDeTimbre {
  /** `MNT`, `RSR`, `CAF`, `FRMT`... El nombre de la etiqueta que no calza. */
  campo: string;
  nuestro: string;
  delProveedor: string;
}

/** Los campos del `<DD>`, en el orden del SII. El CAF y la firma van aparte. */
const CAMPOS_DEL_DD = ['RE', 'TD', 'F', 'FE', 'RR', 'RSR', 'MNT', 'IT1', 'TSTED'] as const;

/** Saca el `<TED>` de un documento ya firmado. `null` si ese XML no trae timbre. */
export function extraerTimbre(xmlFirmado: string): string | null {
  const encontrado = xmlFirmado.match(/<TED\b[^>]*>[\s\S]*?<\/TED>/);
  return encontrado ? encontrado[0] : null;
}

/**
 * La hora que el otro timbre puso en `<TSTED>`, para poder reproducirla.
 *
 * Se arma con los componentes sueltos y no con `new Date(texto)`: el SII escribe
 * la hora sin zona horaria, y el constructor de `Date` interpreta ese formato
 * como UTC en algunos entornos y como local en otros. Ese desfase movería la
 * hora y la comparación fallaría por una diferencia que no existe.
 *
 * Y es hora de CHILE, no la del servidor (F2.1 del 01-12): el timbre la escribe
 * así. Chile va 3 o 4 horas detrás de UTC según la época; vale el candidato que,
 * escrito en hora de Chile, da el mismo texto.
 */
export function momentoDelTimbre(ted: string): Date | null {
  const encontrado = ted.match(/<TSTED>(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})<\/TSTED>/);
  if (!encontrado) return null;
  const comoUtc = Date.parse(`${encontrado[1]}Z`);
  const candidatos = [3, 4].map((horas) => new Date(comoUtc + horas * 60 * 60 * 1000));
  return candidatos.find((c) => momentoChileno(c) === encontrado[1]) ?? candidatos[0];
}

export function compararTimbres(nuestro: string, delProveedor: string): DiferenciaDeTimbre[] {
  const mio = camposDelTimbre(nuestro);
  const suyo = camposDelTimbre(delProveedor);

  const diferencias: DiferenciaDeTimbre[] = [];
  for (const campo of [...CAMPOS_DEL_DD, 'CAF', 'FRMT']) {
    const a = mio.get(campo) ?? '(no está)';
    const b = suyo.get(campo) ?? '(no está)';
    if (a !== b) {
      diferencias.push({ campo, nuestro: a, delProveedor: b });
    }
  }
  return diferencias;
}

/**
 * El CAF se compara como un bloque entero y no campo por campo: viene firmado
 * por el SII y lo único que importa es si lo entregamos tal cual o le movimos
 * algo. Partirlo escondería justo el error que buscamos.
 */
function camposDelTimbre(ted: string): Map<string, string> {
  const campos = new Map<string, string>();

  for (const campo of CAMPOS_DEL_DD) {
    const encontrado = ted.match(new RegExp(`<${campo}>([\\s\\S]*?)</${campo}>`));
    if (encontrado) campos.set(campo, encontrado[1]);
  }

  const caf = ted.match(/<CAF\b[^>]*>[\s\S]*?<\/CAF>/);
  if (caf) campos.set('CAF', caf[0]);

  const firma = ted.match(/<FRMT\b[^>]*>([\s\S]*?)<\/FRMT>/);
  if (firma) campos.set('FRMT', firma[1]);

  return campos;
}

/** Para el registro del modo sombra: una línea por diferencia, legible. */
export function resumirDiferencias(diferencias: DiferenciaDeTimbre[]): string {
  if (diferencias.length === 0) return 'calzan';
  return diferencias
    .map((d) => `${d.campo}: nuestro "${recortar(d.nuestro)}" vs proveedor "${recortar(d.delProveedor)}"`)
    .join(' | ');
}

function recortar(texto: string): string {
  return texto.length <= 60 ? texto : `${texto.slice(0, 60)}…`;
}
