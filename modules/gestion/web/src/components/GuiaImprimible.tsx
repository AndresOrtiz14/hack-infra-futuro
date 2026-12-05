import { createPortal } from 'react-dom'
import { clp, fecha as fechaFmt } from '../lib/format'
import { formatearRut } from '../lib/rut'

/**
 * La guía de despacho impresa, en hoja carta.
 *
 * HONESTIDAD FISCAL — leer antes de tocar esto:
 * esto NO es una guía de despacho electrónica (DTE 52) y no puede aparentarlo.
 * La representación legal la genera SimpleAPI con su folio autorizado y su
 * timbre (TED / PDF417), y sin CAF no existe. Mientras tanto, esto es el
 * **papel que el repartidor lleva en el camión**: qué mercadería sale, para
 * quién y a qué dirección. El pie lo dice explícito.
 *
 * Va en hoja CARTA y no en la térmica de 80mm: se firma al entregar y se
 * archiva, y una tira de papel de caja no sirve para eso.
 *
 * CON CARA DE DOCUMENTO (25-10-2026). Danilo: "no se ven formales". Ahora tiene
 * el orden de una guía chilena: quién emite arriba a la izquierda, el recuadro
 * con RUT, nombre y número a la derecha, a quién va en un bloque con borde, la
 * tabla con bordes, los totales en su recuadro y el "Recibí conforme" con sus
 * líneas. El recuadro dice INTERNA y el pie lo repite: la forma es formal, pero
 * no se hace pasar por la guía electrónica, que es el PDF timbrado.
 */

export interface ItemGuia {
  descripcion: string
  cantidad: number
  precioUnitario?: number | null
}

export interface DatosGuia {
  negocio: string
  /** Razón social, RUT y giro del que emite (Configuración, pestaña Negocio). */
  razonSocial?: string | null
  rutNegocio?: string | null
  giroNegocio?: string | null
  direccionNegocio?: string | null
  telefonoNegocio?: string | null
  /** Nombre del local que despacha: el camión sale de uno concreto. */
  local?: string | null
  numero?: number | null
  fecha?: string
  cliente: string
  rutCliente?: string | null
  direccionEntrega?: string | null
  items: ItemGuia[]
  /** `null` cuando la guía salió sin valorizar: se despacha sin precios. */
  total?: number | null
  /** `true` cuando el documento ya tiene folio del SII. Cambia el pie. */
  conFolioSii?: boolean
  /**
   * Para el traspaso entre locales, que usa el mismo papel: el título ("GUÍA
   * INTERNA DE TRASPASO"), cómo se rotula a quién va ("Va a"), dónde se
   * entrega y el pie. Sin esto, la guía de despacho de siempre.
   */
  titulo?: string
  etiquetaCliente?: string
  pie?: string
  /** Lo escrito a mano en el traspaso (quién lo lleva, en qué caja va). */
  nota?: string | null
}

export function GuiaImprimible({ datos }: { datos: DatosGuia | null }) {
  if (!datos) return null

  const titulo =
    datos.titulo ?? (datos.conFolioSii === true ? 'GUÍA DE DESPACHO' : 'GUÍA DE DESPACHO INTERNA')
  // La razón social manda arriba; el nombre de fantasía va debajo si es otro.
  const nombreFormal = datos.razonSocial?.trim() || datos.negocio
  const fantasia =
    datos.razonSocial?.trim() && datos.negocio.trim().toLowerCase() !== datos.razonSocial.trim().toLowerCase()
      ? datos.negocio
      : null
  const valorizada = datos.total != null

  const contenido = (
    <div id="guia">
      <div className="cabecera">
        <div className="emisor">
          <div className="razon">{nombreFormal}</div>
          {fantasia && <div>{fantasia}</div>}
          {datos.giroNegocio && <div>Giro: {datos.giroNegocio}</div>}
          {datos.direccionNegocio && <div>{datos.direccionNegocio}</div>}
          {datos.telefonoNegocio && <div>Teléfono: {datos.telefonoNegocio}</div>}
          {datos.local && <div>Sale de: {datos.local}</div>}
        </div>
        {/* EL RECUADRO, como en todo documento chileno: RUT, nombre y número.
            "INTERNA" mientras no tenga folio del SII: el papel del camión no
            puede leerse como la guía electrónica. */}
        <div className="recuadro">
          {datos.rutNegocio && <div>R.U.T.: {formatearRut(datos.rutNegocio)}</div>}
          <div className="nombre">{titulo}</div>
          {datos.numero != null && <div>N° {datos.numero}</div>}
        </div>
      </div>

      <div className="receptor">
        <div>
          <span className="rotulo">{datos.etiquetaCliente ?? 'Señor(es)'}</span>
          {datos.cliente}
        </div>
        {datos.fecha && (
          <div>
            <span className="rotulo">Fecha</span>
            {fechaFmt(datos.fecha)}
          </div>
        )}
        {datos.rutCliente && (
          <div>
            <span className="rotulo">R.U.T.</span>
            {formatearRut(datos.rutCliente)}
          </div>
        )}
        {datos.direccionEntrega && (
          <div className="ancho">
            <span className="rotulo">Entregar en</span>
            {datos.direccionEntrega}
          </div>
        )}
        {datos.nota && (
          <div className="ancho">
            <span className="rotulo">Nota</span>
            {datos.nota}
          </div>
        )}
      </div>

      <table>
        <thead>
          <tr>
            <th className="cantidad">Cantidad</th>
            <th>Detalle</th>
            {valorizada && <th className="derecha">Precio unitario</th>}
            {valorizada && <th className="derecha">Total</th>}
          </tr>
        </thead>
        <tbody>
          {datos.items.map((item, i) => (
            <tr key={i}>
              <td className="cantidad">{String(item.cantidad).replace('.', ',')}</td>
              <td>{item.descripcion}</td>
              {valorizada && (
                <td className="derecha">
                  {item.precioUnitario != null ? clp(item.precioUnitario) : ''}
                </td>
              )}
              {valorizada && (
                <td className="derecha">
                  {item.precioUnitario != null
                    ? clp(Math.round(item.precioUnitario * item.cantidad))
                    : ''}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {valorizada && (
        <div className="totales">
          <div>
            <span>Total</span>
            <span>{clp(datos.total ?? 0)}</span>
          </div>
        </div>
      )}

      {/* Las firmas son la mitad del sentido del papel: sin la del que recibe,
          el reparto no se puede probar. */}
      <div className="final">
        <div className="entrego">
          <div className="linea" />
          Entregó
        </div>
        <div className="acuse">
          <div className="titulo-acuse">Recibí conforme</div>
          <div className="campo">Nombre</div>
          <div className="campo">R.U.T.</div>
          <div className="campo">Fecha</div>
          <div className="campo">Firma</div>
        </div>
      </div>

      <div className="pie">
        {datos.pie ??
          (datos.conFolioSii === true
          ? 'La representación legal de este documento es el PDF timbrado por el SII.'
          : 'Documento interno de despacho. No es una guía electrónica y no tiene valor tributario.')}
      </div>
    </div>
  )

  return createPortal(contenido, document.body)
}

/**
 * Imprime la guía en hoja carta.
 *
 * Marca el `body` antes de imprimir para que el CSS sepa QUÉ documento se está
 * imprimiendo: la app tiene dos, y el del mostrador va en térmica de 80mm. Sin
 * la marca, la guía saldría en una tira de papel de caja.
 *
 * La marca se saca en `afterprint`, no con un `setTimeout`: el diálogo de
 * impresión puede quedar abierto un rato largo, y limpiar antes dejaría la
 * página en blanco justo cuando el usuario aprieta Imprimir.
 */
export function imprimirGuia(): void {
  document.body.dataset.imprimiendo = 'guia'
  const limpiar = () => {
    delete document.body.dataset.imprimiendo
    window.removeEventListener('afterprint', limpiar)
  }
  window.addEventListener('afterprint', limpiar)
  setTimeout(() => window.print(), 60)
}
