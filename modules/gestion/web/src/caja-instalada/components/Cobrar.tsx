import { useEffect, useRef, useState } from 'react'
import type { Cliente } from '../../api/clientes'
import { clp } from '../../lib/format'
import { loQueFaltaParaCobrar } from '../lib/clientes'
import { loQueNoSePuedeSinInternet } from '../lib/sin-internet'
import {
  avisoDelRedondeo,
  billetesRapidos,
  totalACobrar,
  vueltoDe,
  type DocumentoDeLaCaja,
  type MedioDeLaCaja,
} from '../lib/cobro'
import { documentoAlCobrar, documentosDeLaCaja, LETRA_DEL_DOCUMENTO, LETRA_DEL_MEDIO, letraDelCobro } from '../lib/teclas'
import { BuscadorDeCliente } from './BuscadorDeCliente'
import { TeclaDelAtajo } from './iconos'

export interface LoQueSeCobra {
  tipoDocumento: DocumentoDeLaCaja
  medio: MedioDeLaCaja
  /** Con cuánto pagó en efectivo; `null` si fue justo o no es efectivo. */
  paga: number | null
}

/**
 * Cómo se llama cada documento en el selector. Con SII, el interno ya no se
 * ofrece (H4 del 03-12-2026, ver `documentosDeLaCaja`).
 */
const NOMBRE_DEL_DOCUMENTO: Record<DocumentoDeLaCaja, string> = {
  boleta: 'Boleta',
  factura: 'Factura',
  ticket: 'Interno',
}

const MEDIOS: Array<{ medio: MedioDeLaCaja; texto: string }> = [
  { medio: 'efectivo', texto: 'Efectivo' },
  { medio: 'debito', texto: 'Débito' },
  { medio: 'credito', texto: 'Crédito' },
  { medio: 'fiado', texto: 'Fiado' },
]

/**
 * EL CUADRO DE COBRAR, encima de la venta (A2 del diseño).
 *
 * Arranca en Efectivo y con boleta, que es lo de todos los días. En efectivo
 * se escribe con cuánto paga (o se toca un billete) y se ve el vuelto sobre lo
 * redondeado a $10. Enter cobra e imprime; con "Paga con" vacío se entiende
 * que pagó justo.
 */
export function Cobrar({
  total,
  enLinea,
  emiteConSii,
  boletasSinInternet = 0,
  puedeFiar,
  clientes,
  clienteId,
  onElegirCliente,
  deudaDe,
  enviando,
  error,
  onVolver,
  onCobrar,
}: {
  total: number
  /** Sin internet la venta va a la cola; fiar y facturar no se pueden (ver `lib/sin-internet`). */
  enLinea: boolean
  emiteConSii: boolean
  /**
   * Las boletas con folio propio que la caja puede imprimir sin internet para
   * ESTA venta (0 si no lleva: exenta, sin emisor, sin folios). Ver `lib/folios-propios`.
   */
  boletasSinInternet?: number
  puedeFiar: boolean
  clientes: Cliente[]
  clienteId: string
  onElegirCliente: (id: string) => void
  deudaDe: (id: string) => number
  enviando: boolean
  error: string | null
  onVolver: () => void
  onCobrar: (cobro: LoQueSeCobra) => void
}) {
  const [tipoDocumento, setTipoDocumento] = useState<DocumentoDeLaCaja>(emiteConSii ? 'boleta' : 'ticket')
  const [medio, setMedio] = useState<MedioDeLaCaja>('efectivo')
  const [pagaTexto, setPagaTexto] = useState('')
  const pagaRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  const aCobrar = totalACobrar(total, medio)
  const paga = pagaTexto === '' ? null : Number(pagaTexto)
  const vuelto = medio === 'efectivo' ? vueltoDe(paga, aCobrar) : null
  const cliente = clientes.find((c) => c.id === clienteId) ?? null
  const falta = loQueFaltaParaCobrar({ medio, tipoDocumento, cliente, deuda: cliente ? deudaDe(cliente.id) : 0, total })
  const noAlcanza = vuelto !== null && 'falta' in vuelto
  const pideCliente = medio === 'fiado' || tipoDocumento === 'factura'
  const sinInternet = enLinea ? null : loQueNoSePuedeSinInternet({ medio, tipoDocumento })
  const listo = !enviando && falta === null && !noAlcanza && sinInternet === null

  // En efectivo el foco va a "Paga con": el cajero escribe el billete y Enter.
  useEffect(() => {
    if (medio === 'efectivo') pagaRef.current?.focus()
    else formRef.current?.focus()
  }, [medio])

  // Esc vuelve a la venta, salvo mientras se manda: ahí no se suelta nada.
  // Con una letra se elige el medio o el documento (`lib/teclas`); en el
  // buscador del cliente las letras son del nombre.
  useEffect(() => {
    const alApretar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !enviando) {
        onVolver()
        return
      }
      if (enviando) return
      const enTexto =
        (e.target instanceof HTMLInputElement && e.target.id !== 'paga-con') || e.target instanceof HTMLTextAreaElement
      const r = letraDelCobro(e, enTexto, emiteConSii)
      if (r === null) return
      if (r.tipo === 'medio' && (r.medio !== 'fiado' || puedeFiar)) {
        e.preventDefault()
        setMedio(r.medio)
      } else if (r.tipo === 'documento') {
        e.preventDefault()
        setTipoDocumento(r.documento)
      }
    }
    window.addEventListener('keydown', alApretar)
    return () => window.removeEventListener('keydown', alApretar)
  }, [enviando, onVolver, puedeFiar, emiteConSii])

  function enviar(e: { preventDefault: () => void }) {
    e.preventDefault()
    if (!listo) return
    onCobrar({ tipoDocumento: documentoAlCobrar(tipoDocumento, emiteConSii), medio, paga: medio === 'efectivo' ? paga : null })
  }

  const redondeo = medio === 'efectivo' ? avisoDelRedondeo(total, clp) : null

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-tinta/30" onClick={() => !enviando && onVolver()} />
      <form
        ref={formRef}
        tabIndex={-1}
        onSubmit={enviar}
        // Enter cobra desde cualquier parte del cuadro, no solo desde "Paga con":
        // con débito no hay campo, y el foco queda en el botón del medio.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) enviar(e)
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Cobrar"
        className="absolute left-1/2 top-1/2 flex max-h-[calc(100dvh-32px)] w-[560px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-2xl border border-linea bg-white p-7 shadow-[0_24px_64px_rgba(26,34,49,0.24)] outline-none"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[15px] font-semibold text-gris">Cobrar</div>
            <div className="mt-0.5 font-mono text-[40px] font-semibold leading-tight tracking-[-0.02em]">{clp(aCobrar)}</div>
            {redondeo && <div className="mt-0.5 text-[13px] text-grisclaro">{redondeo}</div>}
          </div>
          {emiteConSii ? (
            <div className="inline-flex rounded-[10px] border border-linea bg-bgsoft p-[3px]" role="group" aria-label="Documento">
              {documentosDeLaCaja(emiteConSii).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setTipoDocumento(d)}
                  aria-pressed={tipoDocumento === d}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold ${
                    tipoDocumento === d ? 'bg-white text-tinta shadow-[0_1px_2px_rgba(26,34,49,0.12)]' : 'text-gris'
                  }`}
                >
                  {NOMBRE_DEL_DOCUMENTO[d]}
                  <span className="font-mono text-[11px] font-medium text-grisclaro">{LETRA_DEL_DOCUMENTO[d]}</span>
                </button>
              ))}
            </div>
          ) : (
            <span className="rounded-[10px] border border-linea bg-bgsoft px-4 py-2 text-sm font-semibold text-gris">Comprobante interno</span>
          )}
        </div>

        <div className={`grid gap-2 ${puedeFiar ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {MEDIOS.filter((m) => m.medio !== 'fiado' || puedeFiar).map((m) => (
            <button
              key={m.medio}
              type="button"
              onClick={() => setMedio(m.medio)}
              aria-pressed={medio === m.medio}
              className={`relative h-14 rounded-[10px] text-base font-semibold ${
                medio === m.medio ? 'border-[1.5px] border-acento bg-acento/10 text-acento' : 'border border-linea bg-white text-tinta hover:bg-bgsoft'
              }`}
            >
              {m.texto}
              <span className="absolute right-2 top-1.5 font-mono text-[11px] font-medium text-grisclaro">{LETRA_DEL_MEDIO[m.medio]}</span>
            </button>
          ))}
        </div>

        {medio === 'efectivo' && (
          <div className="flex flex-col gap-2.5">
            <label htmlFor="paga-con" className="text-sm font-semibold text-gris">
              Paga con
            </label>
            <input
              id="paga-con"
              ref={pagaRef}
              inputMode="numeric"
              autoComplete="off"
              value={pagaTexto === '' ? '' : clp(Number(pagaTexto))}
              onChange={(e) => setPagaTexto(e.target.value.replace(/\D/g, '').slice(0, 9))}
              placeholder={`${clp(aCobrar)} justo`}
              className="h-14 rounded-[10px] border-[1.5px] border-acento px-4 font-mono text-2xl font-semibold text-tinta placeholder:text-grisclaro outline-none!"
            />
            <div className="grid grid-cols-4 gap-2">
              {[aCobrar, ...billetesRapidos(aCobrar)].map((monto, i) => {
                const elegido = paga === monto
                return (
                  <button
                    key={`${i}-${monto}`}
                    type="button"
                    onClick={() => setPagaTexto(String(monto))}
                    className={`h-10 whitespace-nowrap rounded-lg px-1 font-mono text-[13px] font-medium ${
                      elegido ? 'border-[1.5px] border-acento bg-acento/10 text-acento' : 'border border-linea bg-white text-tinta hover:bg-bgsoft'
                    }`}
                  >
                    {i === 0 ? `Justo ${clp(monto)}` : clp(monto)}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {(medio === 'debito' || medio === 'credito') && (
          <p className="rounded-xl bg-bgsoft px-[18px] py-4 text-[15px] leading-relaxed text-gris">
            Cobra <span className="font-mono font-semibold text-tinta">{clp(aCobrar)}</span> en la máquina de tarjetas y, cuando
            salga aprobado, aprieta Cobrar e imprimir.
          </p>
        )}

        {!enLinea && sinInternet === null && (
          <p className="rounded-xl border border-alertalinea bg-alertabg px-[18px] py-3 text-sm leading-relaxed text-alerta">
            {tipoDocumento === 'boleta' && boletasSinInternet > 0
              ? 'Sin internet: sale la boleta con su folio y la venta queda guardada en este computador. Se sube sola al volver la conexión.'
              : tipoDocumento === 'ticket'
                ? 'Sin internet: la venta queda guardada en este computador y se sube sola al volver la conexión. Sale un comprobante provisorio.'
                : 'Sin internet: la venta queda guardada en este computador y se sube sola al volver la conexión. Sale un comprobante provisorio; la boleta se emite al subir.'}
          </p>
        )}

        {sinInternet !== null && (
          <p role="alert" className="rounded-xl border border-alertalinea bg-alertabg px-[18px] py-3 text-sm font-semibold leading-relaxed text-alerta">
            {sinInternet}
          </p>
        )}

        {pideCliente && sinInternet === null && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-gris">{medio === 'fiado' ? '¿A quién se le fía?' : '¿A quién va la factura?'}</span>
            <BuscadorDeCliente
              clientes={clientes}
              elegidoId={cliente?.esConsumidorFinal ? '' : clienteId}
              onElegir={onElegirCliente}
              deudaDe={deudaDe}
              pregunta="Nombre, RUT o teléfono"
            />
          </div>
        )}

        {vuelto !== null && 'vuelto' in vuelto && (
          <div className="flex items-baseline justify-between rounded-xl bg-okbg px-[18px] py-4">
            <span className="text-[17px] font-semibold text-ok">Vuelto</span>
            <span className="font-mono text-[34px] font-semibold text-ok">{clp(vuelto.vuelto)}</span>
          </div>
        )}
        {vuelto !== null && 'falta' in vuelto && (
          <div className="flex items-baseline justify-between rounded-xl bg-alertabg px-[18px] py-4">
            <span className="text-[17px] font-semibold text-alerta">Faltan</span>
            <span className="font-mono text-[34px] font-semibold text-alerta">{clp(vuelto.falta)}</span>
          </div>
        )}

        {falta !== null && pideCliente && cliente !== null && !cliente.esConsumidorFinal && (
          <p className="rounded-lg bg-alertabg px-4 py-3 text-sm text-alerta">{falta}</p>
        )}
        {error !== null && (
          <p role="alert" className="rounded-lg border border-errorlinea bg-errorbg px-4 py-3 text-sm text-error">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onVolver}
            disabled={enviando}
            className="h-[52px] rounded-[10px] border border-linea bg-white px-[18px] text-[15px] font-semibold text-tinta hover:bg-bgsoft disabled:opacity-50"
          >
            Volver
          </button>
          <button
            type="submit"
            disabled={!listo}
            className="inline-flex h-[52px] items-center gap-2 rounded-[10px] bg-acento px-[18px] text-base font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
          >
            {enviando ? 'Cobrando' : 'Cobrar e imprimir'}
            {!enviando && <TeclaDelAtajo>Enter</TeclaDelAtajo>}
          </button>
        </div>
      </form>
    </div>
  )
}
