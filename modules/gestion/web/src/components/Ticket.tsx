import { createPortal } from 'react-dom'
import type { Emisor } from '../api/emisor'
import { clp } from '../lib/format'
import { fechaHora } from '../lib/format'
import { formatearRut } from '../lib/rut'
import { direccionDeConsulta, piezasDelPapel, renglonDeCantidad, renglonesDelPago } from '../lib/papel-tributario'
import { renglonesDelReceptor, type ReceptorDelPapel } from '../lib/receptor-del-papel'
import { imprimirLaPagina } from '../lib/programa-de-la-caja'

/**
 * Ticket de mostrador para impresora térmica de 80mm.
 *
 * HONESTIDAD FISCAL, leer antes de tocar esto: con folio, este papel ES la
 * boleta que se lleva el cliente, la representación impresa del documento que
 * recibe el SII. Sin folio no lo es, y el papel lo dice. Qué lleva en cada caso
 * lo decide `piezasDelPapel`, que es donde están las reglas del SII y sus pruebas.
 */

export interface LineaTicket {
  descripcion: string
  cantidad: number
  /** 'un', 'kg'... Se imprime cuando no es por unidad, para que se lea "0,755 kg". */
  unidad?: string
  /** Precio unitario final, IVA incluido (el de góndola). */
  precioUnitario: number
  /**
   * Rebaja de la línea en pesos, promociones incluidas. El formato del SII pide
   * imprimir el monto del descuento cuando lo hay: sin él, "2 x $1.000" y un
   * total de $1.500 no cuadran a la vista.
   */
  descuento?: number
  total: number
}

export interface DatosTicket {
  /** Nombre comercial del negocio (cabecera). */
  negocio: string
  /**
   * Datos del local, cargados en Configuración. Van aparte del emisor fiscal:
   * los necesita cualquier comercio, emita o no al SII, y sin ellos el cliente
   * que quiere cambiar algo no sabe a qué local volver ni a qué número llamar.
   * La dirección se imprime solo cuando NO hay emisor: con datos fiscales
   * cargados, la que vale es la declarada al SII y son la misma.
   */
  direccionNegocio?: string | null
  telefonoNegocio?: string | null
  /** Pie del ticket. Sin esto va "Gracias por su compra". */
  mensajePie?: string | null
  /** Logo como data URI. Se imprime en blanco y negro. */
  logo?: string | null
  emisor: Emisor | null
  tipoDocumento: string
  /** Número interno del comprobante. */
  correlativo: number | null
  /** Folio autorizado por el SII. Sin esto, no es un documento tributario. */
  folio: number | null
  /** Se vendió sin folios: el papel dice que la boleta sale al cargarlos (H7 del 03-12-2026). */
  boletaPendiente?: boolean
  /** Código del SII del documento (39 boleta, 33 factura...), para nombrarlo como pide su formato. */
  tipoDte?: number | null
  fecha: string
  lineas: LineaTicket[]
  neto: number
  exento: number
  iva: number
  total: number
  medioPago?: string
  /**
   * Con qué tarjeta se pagó, cuando la máquina integrada lo informa:
   * "Débito · Visa terminada en 4242 · Autorización 123456" (M1-RF9 del PRD del
   * cobro integrado). Va en lugar del medio suelto, que diría lo mismo con menos.
   */
  detalleDelPago?: string | null
  /**
   * El timbre (TED) como imagen PDF417, en URL de objeto o data URI. Solo
   * existe cuando fiscal ya armó el XML firmado, así que la impresión inmediata
   * del POS normalmente no lo trae. Desde 2026 es opcional en el papel de la
   * boleta (Res. Ex. SII N° 207, de 2025): va si ya existe.
   */
  timbrePng?: string | null
  /**
   * El QR con el enlace de la consulta pública, en URL de objeto. Va bajo la
   * leyenda del SII cuando el papel tiene folio: es como el comprador llega a
   * su boleta sin escribir nada.
   */
  qrPng?: string | null
  /** El enlace del QR; debajo se imprime su versión corta ("higestio.com/boleta"). */
  urlConsulta?: string | null
  /**
   * A quién va la factura: RUT, razón social, giro y dirección. Sin esto el
   * papel de la factura no sirve como factura. Solo se imprime en la factura.
   */
  receptor?: ReceptorDelPapel | null
  /** Efectivo recibido, para imprimir el vuelto. */
  paga?: number | null
  /**
   * El vuelto ya calculado, para la pantalla de "Cobrado" cuando se pagó con
   * dos medios: ahí el vuelto sale de la parte en efectivo y no del total. El
   * papel lo trae en `detalleDelPago`.
   */
  vuelto?: number | null
  /** A quién se le fió (o a nombre de quién va la factura), para el papel y para la pantalla. */
  clienteNombre?: string | null
  /**
   * EL DOCUMENTO QUE ESTE PAPEL REFERENCIA: "Anula Boleta N° 42". Lo usa la
   * nota de crédito, que sin esto es un papel con productos y un total del que
   * no se entiende de qué venta sale.
   */
  referencia?: string | null
  /**
   * ES UNA REIMPRESIÓN. El papel dice "COPIA" bien a la vista: con el
   * original y una copia iguales, el cliente podía cambiar dos veces el mismo
   * producto, o pedir la devolución de una boleta que ya devolvió.
   */
  copia?: boolean
}

const MEDIOS: Record<string, string> = {
  // No es un medio de pago: es que no se pagó. El papel tiene que decirlo, es
  // el comprobante de la deuda que se lleva el cliente.
  fiado: 'Fiado (queda anotado)',
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
}

function Fila({ izq, der, fuerte = false }: { izq: string; der: string; fuerte?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: fuerte ? 700 : 400 }}>
      <span>{izq}</span>
      <span>{der}</span>
    </div>
  )
}

/**
 * Se monta en un portal directo al body (fuera de #root) porque el CSS de
 * impresión esconde todo lo que no sea #ticket: si viviera dentro del layout,
 * se ocultaría junto con su contenedor.
 */
export function Ticket({ datos }: { datos: DatosTicket | null }) {
  if (!datos) return null

  /**
   * Lo decide el TIPO del documento, no el folio: una venta con boleta es
   * boleta aunque su folio todavía no haya llegado, y el papel no puede decir
   * "COMPROBANTE INTERNO" sobre ella.
   */
  const esDocumentoTributario = datos.tipoDocumento !== 'ticket'
  const piezas = piezasDelPapel(datos)

  const contenido = (
    <div id="ticket">
      <div style={{ textAlign: 'center' }}>
        {datos.logo && (
          // Alto acotado: en 80 mm un logo grande empuja el detalle a la
          // segunda hoja y se gasta el doble de papel.
          <img
            src={datos.logo}
            alt=""
            style={{ maxWidth: '40mm', maxHeight: '18mm', margin: '0 auto 2mm', display: 'block' }}
          />
        )}
        <div style={{ fontWeight: 700, fontSize: '13px' }}>{datos.negocio}</div>
        {/* La dirección del local sale UNA vez. Cuando hay datos fiscales, la
            que vale es la de ellos, que es la declarada al SII y la que va en
            el XML; imprimir las dos gastaba una línea de papel para repetir lo
            mismo. */}
        {!datos.emisor && datos.direccionNegocio && <div>{datos.direccionNegocio}</div>}
        {datos.telefonoNegocio && <div>Tel {datos.telefonoNegocio}</div>}
        {datos.emisor && (
          <>
            <div>{datos.emisor.razonSocial}</div>
            <div>RUT {formatearRut(datos.emisor.rut)}</div>
            <div>{datos.emisor.giro}</div>
            <div>
              {datos.emisor.direccionOrigen}
              {datos.emisor.comunaOrigen ? `, ${datos.emisor.comunaOrigen}` : ''}
            </div>
          </>
        )}
      </div>

      <div className="separador" />

      <div style={{ textAlign: 'center', fontWeight: 700 }}>
        {piezas.titulo}
        {/* Cada tipo numera por su cuenta, así que el mismo número existe en
            la boleta y en el comprobante interno: los distingue el título que
            va al lado ("COMPROBANTE INTERNO N° 42"). Decía "NI°", que no lo
            entendía nadie (glosario del 17-10). En el documento tributario el
            número es el FOLIO. */}
        {piezas.numero != null && ` ${piezas.numero}`}
      </div>
      {piezas.folioPendiente && datos.correlativo != null && (
        <div style={{ textAlign: 'center' }}>
          Folio del SII pendiente · referencia interna N° {datos.correlativo}
        </div>
      )}
      {datos.copia && (
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '13px', margin: '1mm 0' }}>COPIA</div>
      )}
      <div style={{ textAlign: 'center' }}>{fechaHora(datos.fecha)}</div>
      {datos.referencia && <div style={{ textAlign: 'center' }}>{datos.referencia}</div>}
      {datos.tipoDocumento === 'factura' && renglonesDelReceptor(datos.receptor).length > 0 && (
        // EL CLIENTE DE LA FACTURA, como lo pide el formato del SII. Sin esto
        // el papel no servía como factura.
        <>
          <div className="separador" />
          {renglonesDelReceptor(datos.receptor).map((renglon) => (
            <div key={renglon}>{renglon}</div>
          ))}
        </>
      )}

      <div className="separador" />

      {datos.lineas.map((l, i) => (
        <div key={i} style={{ marginBottom: '1mm' }}>
          <div>{l.descripcion}</div>
          <Fila
            izq={renglonDeCantidad(l)}
            der={clp(l.total)}
          />
          {l.descuento != null && l.descuento > 0 && <Fila izq="  Descuento" der={`-${clp(l.descuento)}`} />}
        </div>
      ))}

      <div className="separador" />

      {datos.exento > 0 && <Fila izq="Exento" der={clp(datos.exento)} />}
      {datos.iva > 0 && (
        <>
          <Fila izq="Neto" der={clp(datos.neto)} />
          <Fila izq="IVA 19%" der={clp(datos.iva)} />
        </>
      )}
      <Fila izq="TOTAL" der={clp(datos.total)} fuerte />

      {datos.detalleDelPago ? (
        <Fila izq={datos.detalleDelPago} der="" />
      ) : (
        datos.medioPago && <Fila izq={MEDIOS[datos.medioPago] ?? datos.medioPago} der="" />
      )}
      {datos.clienteNombre && <Fila izq="Cliente" der={datos.clienteNombre} />}
      {/* El redondeo del efectivo, con cuánto pagó y el vuelto: total, pago y
          vuelto tienen que cuadrar a la vista (ver `renglonesDelPago`). */}
      {renglonesDelPago(datos).map((r) => (
        <Fila key={r.izq} izq={r.izq} der={r.der} fuerte={r.fuerte} />
      ))}

      <div className="separador" />

      <div style={{ textAlign: 'center' }}>
        {piezas.noValidoComo !== null ? (
          // Sin folio no es boleta, y el papel no puede aparentarlo.
          <div style={{ fontWeight: 700 }}>No válido como {piezas.noValidoComo}</div>
        ) : esDocumentoTributario ? (
          <div>Documento emitido electrónicamente</div>
        ) : (
          // Un comprobante interno no es una boleta y no puede simularlo.
          <div style={{ fontWeight: 700 }}>
            No válido como boleta
            <div style={{ fontWeight: 400 }}>Comprobante interno del negocio</div>
          </div>
        )}
        {piezas.queFaltaDelFolio !== null && (
          // Sin folio no es boleta todavía, y el papel no puede aparentarlo.
          // Vendida sin folios, dice cuándo sale la boleta (H7 del 03-12-2026).
          <div>{piezas.queFaltaDelFolio}</div>
        )}
        {piezas.conTimbre && datos.timbrePng && (
          // El timbre PDF417 del TED, extraído del XML firmado: el mismo que
          // recibe el SII, no uno rehecho.
          <div style={{ marginTop: '2mm', textAlign: 'center' }}>
            <img
              src={datos.timbrePng}
              alt="Timbre electrónico SII"
              style={{ width: '85%', maxWidth: '68mm', imageRendering: 'pixelated' }}
            />
            <div>Timbre Electrónico SII</div>
          </div>
        )}
        {piezas.conLeyendaSii && (
          // Va bajo el timbre cuando lo hay, y sola cuando no: es lo que le dice
          // al comprador dónde verificar su boleta.
          <div>Verifique en www.sii.cl</div>
        )}
        {piezas.conLeyendaSii && datos.qrPng && (
          // EL QR DE LA CONSULTA PÚBLICA, bajo la leyenda del SII. Lleva a la
          // página de esta boleta; el que no puede escanear la busca con los
          // datos que trae el papel.
          <div style={{ marginTop: '2mm', textAlign: 'center' }}>
            <img
              src={datos.qrPng}
              alt="Código para ver tu boleta"
              style={{ width: '26mm', imageRendering: 'pixelated' }}
            />
            <div>Escanea para ver tu boleta</div>
            {direccionDeConsulta(datos.urlConsulta) && (
              <div>o búscala en {direccionDeConsulta(datos.urlConsulta)} con el RUT, el N°, la fecha y el total</div>
            )}
          </div>
        )}
        <div style={{ marginTop: '2mm' }}>{datos.mensajePie || 'Gracias por tu compra'}</div>
      </div>
    </div>
  )

  return createPortal(contenido, document.body)
}

/**
 * Dispara la impresión, dándole a React un instante para pintar el ticket antes
 * de que el navegador tome la foto de la página.
 *
 * Con `requestAnimationFrame` NO: en una pestaña que no está al frente el
 * navegador lo congela y la impresión no se dispara nunca. `setTimeout` sigue
 * corriendo igual.
 *
 * En el programa de la caja sale directo, sin el cuadro de impresión
 * (`lib/programa-de-la-caja`).
 */
export function imprimirTicket(): void {
  setTimeout(() => void imprimirLaPagina(), 60)
}
