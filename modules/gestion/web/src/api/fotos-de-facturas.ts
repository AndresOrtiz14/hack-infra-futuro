/**
 * LO QUE LLAMA EL CELULAR QUE SACA LA FOTO, SIN SESIÓN.
 *
 * El QR pegado junto a la caja abre `/foto/<llave>`. Esa llave solo deja mandar
 * fotos a ese negocio; no sirve para ver ni tocar nada más. Por eso no pasa
 * por el cliente con sesión: el que saca la foto puede no tener cuenta.
 */

const BASE = import.meta.env.VITE_API_URL ?? '/api'

export interface DeQuienEsElQr {
  negocio: string
  /** Si la lectura con IA está encendida. Apagada, no tiene sentido sacar la foto. */
  encendido: boolean
}

/** El mensaje del servidor, o uno que diga qué hacer. */
async function mensajeDe(res: Response): Promise<string> {
  const cuerpo = (await res.json().catch(() => null)) as { message?: unknown } | null
  if (typeof cuerpo?.message === 'string') return cuerpo.message
  if (res.status === 404) return 'Este QR ya no sirve. Pide el QR nuevo en Compras, en el computador.'
  return 'No se pudo conectar. Revisa la señal y vuelve a intentarlo.'
}

export async function deQuienEsElQr(llave: string): Promise<DeQuienEsElQr> {
  const res = await fetch(`${BASE}/fotos-de-facturas/${encodeURIComponent(llave)}`)
  if (!res.ok) throw new Error(await mensajeDe(res))
  return (await res.json()) as DeQuienEsElQr
}

/** La hoja entera y, si se pudo, sus dos mitades ampliadas: la letra chica se lee mejor. */
export async function mandarFotoDeFactura(
  llave: string,
  fotos: { entera: Blob; arriba: Blob | null; abajo: Blob | null },
): Promise<{ id: string }> {
  const cuerpo = new FormData()
  cuerpo.append('entera', fotos.entera, 'hoja.jpg')
  if (fotos.arriba !== null && fotos.abajo !== null) {
    cuerpo.append('arriba', fotos.arriba, 'arriba.jpg')
    cuerpo.append('abajo', fotos.abajo, 'abajo.jpg')
  }
  const res = await fetch(`${BASE}/fotos-de-facturas/${encodeURIComponent(llave)}`, { method: 'POST', body: cuerpo })
  if (!res.ok) throw new Error(await mensajeDe(res))
  return (await res.json()) as { id: string }
}
