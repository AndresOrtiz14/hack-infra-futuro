/**
 * QUÉ CAJA ES ESTE COMPUTADOR (30-10-2026).
 *
 * Los folios que se aparta la caja quedan a nombre de UN computador: el
 * servidor rechaza una boleta con un folio apartado para otra caja. Por eso el
 * computador se inventa un identificador una vez, por negocio, y lo guarda.
 *
 * NO se borra al cerrar sesión (no está en `lib/al-cerrar-sesion`): el
 * cajero que sale y entra sigue en la misma caja, y con un identificador nuevo
 * los folios apartados por el anterior quedarían sin dueño. Las ventas de la
 * cola que llevan el viejo se suben con el viejo, que va dentro de cada una.
 */

const PREFIJO = 'gestio.caja-instalada.dispositivo:'

type AlmacenDelDispositivo = Pick<Storage, 'getItem' | 'setItem'>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Un uuid v4: el servidor exige uno. `randomUUID` donde exista y, si no, el azar del navegador. */
export function uuidNuevo(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

function almacen(): AlmacenDelDispositivo | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** En memoria si no hay dónde guardarlo: vale mientras la pestaña viva. */
const enMemoria = new Map<string, string>()

/**
 * EL IDENTIFICADOR DE ESTA CAJA EN ESE NEGOCIO: el guardado, o uno nuevo que
 * se guarda al tiro. `null` sin negocio (sin sesión no hay a nombre de quién).
 */
export function dispositivoDeLaCaja(negocio: string | null, a: AlmacenDelDispositivo | null = almacen(), nuevo: () => string = uuidNuevo): string | null {
  if (!negocio) return null
  const clave = PREFIJO + negocio
  if (a !== null) {
    try {
      const guardado = a.getItem(clave)
      if (guardado && UUID.test(guardado)) return guardado
      const id = nuevo()
      a.setItem(clave, id)
      return id
    } catch {
      // Sin almacenamiento se sigue con el de memoria.
    }
  }
  // Queda en memoria: los folios que se aparten se piden de nuevo la próxima vez.
  const ya = enMemoria.get(clave)
  if (ya) return ya
  const id = nuevo()
  enMemoria.set(clave, id)
  return id
}
