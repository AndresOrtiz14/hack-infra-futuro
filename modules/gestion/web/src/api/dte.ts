import { abrirArchivo, bajarComoUrl, http } from './client'

/** El documento tributario de una venta, como lo contesta `GET /dte/por-origen/:id`. */
export interface DteDeLaVenta {
  dteId: string
  tipoDte: number
  tipoDteDescripcion: string
  folio: number | null
  estado: string
  trackId: string | null
  /** La página donde el comprador ve su boleta. Un servidor anterior no la manda. */
  urlConsulta?: string | null
  /** Lo que dijo el SII al rechazarlo. Un servidor anterior no lo manda. */
  motivoRechazo?: string | null
  /** Los folios que quemó al volver a mandarse ("el 4567 quedó anulado"). */
  foliosAnulados?: number[]
}

/**
 * SI LA FACTURA YA LE LLEGÓ AL CLIENTE, como lo contesta
 * `GET /dte/por-origen/:id/envio-al-cliente`. Un servidor anterior no tiene la
 * ruta: ahí `envioAlCliente` devuelve `null` y la venta no muestra nada.
 */
export interface EnvioAlCliente {
  /** `false` en la boleta y en lo del consumidor final. */
  corresponde: boolean
  /** `null` mientras el SII no la acepte o no se haya intentado. */
  estado: 'pendiente' | 'enviado' | 'sin_correo' | 'fallo' | null
  correo: string | null
  enviadoEn: string | null
  motivo: string | null
  intentos: number
  /** Al que saldría si se manda ahora. */
  correoSugerido: string | null
}

/** Lo que el papel necesita del SII. */
export interface DocumentoParaElPapel {
  tipoDte: number | null
  folio: number | null
  /** El timbre como URL de objeto, o null si todavía no existe. */
  timbrePng: string | null
  /**
   * EL QR DE LA CONSULTA PÚBLICA, como URL de objeto. El papel decía "Verifique
   * en www.sii.cl" y nada más: la página del comprador existía, pero solo se
   * abría con un identificador que el papel no traía. `null` con un servidor
   * anterior o si todavía no hay folio.
   */
  qrPng: string | null
  /** La dirección que lleva el QR, para imprimir la versión corta debajo. */
  urlConsulta: string | null
}

const SIN_DOCUMENTO: DocumentoParaElPapel = { tipoDte: null, folio: null, timbrePng: null, qrPng: null, urlConsulta: null }

function esperar(ms: number): Promise<void> {
  return new Promise((listo) => setTimeout(listo, ms))
}

/** `window.print` saca la foto al instante: una imagen a medio cargar sale en blanco. */
async function precargar(url: string): Promise<void> {
  if (typeof Image === 'undefined') return
  await new Promise<void>((listo) => {
    const img = new Image()
    img.onload = () => listo()
    img.onerror = () => listo()
    img.src = url
  })
}

export const dteApi = {
  /** Cómo va el envío de la factura al cliente. `null` si no hay documento o el servidor es anterior. Nunca lanza. */
  envioAlCliente: (origenId: string): Promise<EnvioAlCliente | null> =>
    http.get<EnvioAlCliente>(`/dte/por-origen/${origenId}/envio-al-cliente`).catch(() => null),
  /**
   * Le manda (de nuevo) la factura al cliente, con su XML y su PDF. Con `correo`,
   * ese queda además en la ficha del cliente como su correo de intercambio.
   */
  mandarAlCliente: (origenId: string, correo?: string): Promise<EnvioAlCliente> =>
    http.post<EnvioAlCliente>(`/dte/por-origen/${origenId}/envio-al-cliente`, correo ? { correo } : {}),
  /** La copia cedible de la factura (con el acuse de recibo), en una pestaña nueva. */
  abrirCopiaCedible: (origenId: string): Promise<void> => abrirArchivo(`/dte/por-origen/${origenId}/pdf?copia=cedible`),
  /** El documento de la venta ante el SII, o `null` si no tiene (o el servidor no contesta). Nunca lanza. */
  deLaVenta: (origenId: string): Promise<DteDeLaVenta | null> =>
    http.get<DteDeLaVenta>(`/dte/por-origen/${origenId}`).catch(() => null),
  /**
   * EL FOLIO PARA EL PAPEL, APENAS SE EMITE LA VENTA.
   *
   * Fiscal asigna el folio en la misma llamada que emite la venta, así que existe
   * desde ese instante. El papel no lo traía porque lo esperaba de la venta, y la
   * venta recién lo recibe cuando el SII acepta el documento, media hora después
   * o más. Mientras tanto el cliente se iba con "Folio del SII pendiente", que no
   * es una boleta.
   *
   * NUNCA LANZA. Si no hay folio (el negocio se quedó sin folios, se cortó la
   * conexión), devuelve todo en null y el que llama decide cómo avisar: el
   * mostrador no se frena por esto. Antes de rendirse pregunta un par de veces,
   * por si el documento tarda un instante en aparecer.
   */
  async paraElPapel(
    origenId: string,
    { intentos = 3, esperaMs = 300 }: { intentos?: number; esperaMs?: number } = {},
  ): Promise<DocumentoParaElPapel> {
    let dte: DteDeLaVenta | null = null
    for (let intento = 1; intento <= intentos; intento++) {
      dte = await http.get<DteDeLaVenta>(`/dte/por-origen/${origenId}`).catch(() => null)
      if (dte?.folio != null) break
      if (intento < intentos) await esperar(esperaMs)
    }
    if (dte?.folio == null) return SIN_DOCUMENTO

    // El timbre es opcional en el papel de la boleta (Res. Ex. SII N° 207, de
    // 2025): si ya existe va, y si no, el papel sale igual con su folio.
    const [timbrePng, qrPng] = await Promise.all([
      bajarComoUrl(`/dte/por-origen/${origenId}/timbre`).catch(() => null),
      bajarComoUrl(`/dte/por-origen/${origenId}/qr`).catch(() => null),
    ])
    await Promise.all([timbrePng, qrPng].map((url) => (url ? precargar(url) : Promise.resolve())))
    return { tipoDte: dte.tipoDte, folio: dte.folio, timbrePng, qrPng, urlConsulta: dte.urlConsulta ?? null }
  },
}
