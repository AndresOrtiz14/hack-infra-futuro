import { createPortal } from 'react-dom'
import type { CierreDelHistorial } from '../api/caja'
import { clp, fechaHora } from '../lib/format'
import { ETIQUETA_DE_MEDIO, type PasoDeCierre } from '../lib/cierre-por-medio'
import { otrasSalidasDelTurno } from '../lib/papel-del-cierre'
import { lineaDelPapelAlAbrir } from '../lib/diferencia-al-abrir'

/**
 * El ticket del cierre de caja, para la térmica de 80mm. Es el papel que el
 * cajero deja engrapado con los billetes o le entrega al dueño: la foto del
 * turno con el descuadre a la vista y quién abrió y cerró.
 *
 * Reusa la infraestructura del ticket de venta: se monta en un portal con
 * `id="ticket"` (el único elemento que sobrevive al CSS de impresión) y se
 * dispara con el mismo `imprimirTicket()`. Nunca conviven los dos: este vive
 * en la pantalla de Caja y el otro en el punto de venta.
 */

export interface DatosCierreImpreso {
  negocio: string
  cierre: CierreDelHistorial
  /**
   * C5: solo el ticket corto "para pegar detrás del voucher": fecha, local,
   * cajero, voucher declarado, esperado de tarjeta, veredicto y número de
   * cierre. Sin el conteo del cajón.
   */
  soloVoucher?: boolean
}

/**
 * El veredicto impreso, con las palabras de todo el sistema: "Cuadró",
 * "Faltó $X", "Sobró $X". Sin descuadre calculado (nada declarado) dice
 * "Sin declarar" y nada más, en vez del guion de antes.
 */
function palabraDelCuadre(descuadre: number | null | undefined): string {
  if (descuadre == null) return 'Sin declarar'
  return descuadre === 0 ? 'Cuadró' : descuadre < 0 ? 'Faltó' : 'Sobró'
}

function montoDelCuadre(descuadre: number | null | undefined): string {
  return descuadre == null || descuadre === 0 ? '' : clp(Math.abs(descuadre))
}

function Fila({ izq, der, fuerte = false }: { izq: string; der: string; fuerte?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: fuerte ? 700 : 400 }}>
      <span>{izq}</span>
      <span>{der}</span>
    </div>
  )
}

export function CierreImprimible({ datos }: { datos: DatosCierreImpreso | null }) {
  if (!datos || !datos.cierre.resumen) return null
  const { cierre } = datos
  const resumen = cierre.resumen!
  if (datos.soloVoucher) {
    return createPortal(<TicketDelVoucher negocio={datos.negocio} cierre={cierre} />, document.body)
  }
  // C2: el cuadre de los otros medios. Los cierres viejos no tienen líneas y
  // se imprimen igual que siempre.
  const otrosMedios = (cierre.lineas ?? []).filter((l) => l.medio !== 'efectivo')
  // Lo que salió en efectivo y no es un "Sacó plata" con motivo: lo sacado a
  // otra cuenta (el banco o la caja fuerte), lo pagado con la caja (gastos, compras) y la
  // plata devuelta al anular o con nota de crédito. Por eso la línea no dice
  // "gastos y compras" nomás: una devolución no es un gasto.
  const otrasSalidas = otrasSalidasDelTurno(resumen.egresos, cierre.retirosTotal ?? 0)
  const alAbrir = lineaDelPapelAlAbrir(cierre.ajusteAlAbrir)
  const cortes = cierre.billetaje
    ? Object.entries(cierre.billetaje)
        .map(([corte, cantidad]) => ({ corte: Number(corte), cantidad }))
        .sort((a, b) => b.corte - a.corte)
    : null

  const contenido = (
    <div id="ticket">
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: '13px' }}>{datos.negocio}</div>
        <div style={{ marginTop: '1mm', fontWeight: 700 }}>CIERRE DE CAJA</div>
        <div>Abierta el {fechaHora(cierre.fecha)}</div>
        {cierre.cerradoEn && <div>Cerrada el {fechaHora(cierre.cerradoEn)}</div>}
      </div>

      <div className="separador" />

      {otrosMedios.length > 0 && <div style={{ fontWeight: 700 }}>Efectivo</div>}
      <Fila izq="Al abrir" der={clp(resumen.saldoInicial)} />
      {/* Lo que faltaba o sobraba al abrir contra lo anotado: se ajustó antes de
          abrir, así que no entra en el cuadre, pero tiene que quedar en el papel. */}
      {alAbrir && <Fila izq={alAbrir.izq} der={alAbrir.der} />}
      <Fila izq="Entró en efectivo" der={clp(resumen.cobros)} />
      <Fila izq="Salió en efectivo" der={clp(resumen.egresos)} />
      <Fila izq="Debería haber" der={clp(resumen.saldoInicial + resumen.cobros - resumen.egresos)} />
      <Fila izq="Contado" der={clp(resumen.saldoFinal)} fuerte />
      {/* Cuadró, Faltó, Sobró: las mismas palabras que en la pantalla. */}
      <Fila izq={palabraDelCuadre(resumen.descuadre)} der={montoDelCuadre(resumen.descuadre)} fuerte />

      {cortes && (
        <>
          <div className="separador" />
          <div style={{ fontWeight: 700 }}>Conteo del cajón</div>
          {cortes.map((c) => (
            <Fila key={c.corte} izq={`${c.cantidad} × ${clp(c.corte)}`} der={clp(c.corte * c.cantidad)} />
          ))}
        </>
      )}

      {otrosMedios.length > 0 && (
        <>
          <div className="separador" />
          <div style={{ fontWeight: 700 }}>Otros medios</div>
          {otrosMedios.map((l) => (
            <div key={l.medio} style={{ marginTop: '1mm' }}>
              <div style={{ fontWeight: 700 }}>{ETIQUETA_DE_MEDIO[l.medio as PasoDeCierre] ?? l.medio}</div>
              <Fila izq="Sistema" der={clp(l.esperado)} />
              {/* Sin nada anotado al cerrar (la caja simple no pregunta por las
                  transferencias) no hay cuadre que imprimir: se dice una vez. */}
              {l.declarado === null ? (
                <Fila izq="Sin comparar al cerrar" der="" />
              ) : (
                <>
                  <Fila izq="Declarado" der={clp(l.declarado)} />
                  <Fila izq={palabraDelCuadre(l.descuadre)} der={montoDelCuadre(l.descuadre)} fuerte />
                </>
              )}
            </div>
          ))}
          {cierre.sinVoucher && <div style={{ marginTop: '1mm', fontWeight: 700 }}>CERRADO SIN VOUCHER</div>}
        </>
      )}

      {((cierre.retiros ?? []).length > 0 || otrasSalidas > 0) && (
        <>
          <div className="separador" />
          <div style={{ fontWeight: 700 }}>Sacó plata</div>
          {(cierre.retiros ?? []).map((r, i) => (
            <Fila key={i} izq={`${fechaHora(r.fecha).slice(11)} ${r.motivo}`} der={clp(r.monto)} />
          ))}
          {(cierre.retiros ?? []).length > 0 && <Fila izq="Plata sacada" der={clp(cierre.retirosTotal)} fuerte />}
          {otrasSalidas > 0 && <Fila izq="A otra cuenta, pagos y devoluciones" der={clp(otrasSalidas)} />}
        </>
      )}

      <div className="separador" />
      <Fila izq="Ventas del turno" der={clp(resumen.ventasDelDia)} />

      <div className="separador" />
      <div style={{ textAlign: 'center' }}>
        {cierre.abrioPor && <div>Abrió: {cierre.abrioPor}</div>}
        {cierre.cerroPor && <div>Cerró: {cierre.cerroPor}</div>}
        {cierre.estado === 'reemplazado' && <div style={{ fontWeight: 700 }}>REEMPLAZADO POR OTRO CIERRE</div>}
        <div style={{ marginTop: '2mm' }}>Cierre N° {cierre.id.slice(0, 8).toUpperCase()}</div>
        <div>Documento interno de control</div>
      </div>
    </div>
  )

  return createPortal(contenido, document.body)
}

/**
 * EL TICKET CORTO PARA PEGAR DETRÁS DEL VOUCHER (C5-RF3): lo justo para que
 * el papel de la máquina quede engrapado con lo que el sistema esperaba.
 */
function TicketDelVoucher({ negocio, cierre }: { negocio: string; cierre: CierreDelHistorial }) {
  const tarjeta = cierre.lineas.find((l) => l.medio === 'tarjeta')
  return (
    <div id="ticket">
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: '13px' }}>{negocio}</div>
        <div style={{ marginTop: '1mm', fontWeight: 700 }}>VOUCHER DE TARJETA</div>
        <div>Turno del {fechaHora(cierre.fecha)}</div>
        {cierre.cerradoEn && <div>Cerrado el {fechaHora(cierre.cerradoEn)}</div>}
      </div>
      <div className="separador" />
      {cierre.cerroPor && <Fila izq="Cajero" der={cierre.cerroPor} />}
      <Fila izq="Sistema (tarjeta)" der={tarjeta ? clp(tarjeta.esperado) : ''} />
      <Fila izq="Voucher declarado" der={tarjeta?.declarado == null ? 'sin declarar' : clp(tarjeta.declarado)} fuerte />
      {tarjeta?.operaciones != null && <Fila izq="Operaciones" der={String(tarjeta.operaciones)} />}
      <Fila izq={palabraDelCuadre(tarjeta?.descuadre ?? null)} der={montoDelCuadre(tarjeta?.descuadre ?? null)} fuerte />
      {cierre.sinVoucher && <div style={{ fontWeight: 700 }}>CERRADO SIN VOUCHER</div>}
      <div className="separador" />
      <div style={{ textAlign: 'center' }}>
        <div>Cierre N° {cierre.id.slice(0, 8).toUpperCase()}</div>
        <div>Pegar detrás del voucher de cierre</div>
      </div>
    </div>
  )
}
