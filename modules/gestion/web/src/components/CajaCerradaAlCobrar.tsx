import { useRef, useState } from 'react'
import { cajaApi, type Cuenta } from '../api/caja'
import { abrirContando } from '../lib/apertura-de-caja'
import { useAuth } from '../lib/auth'
import { montoEscritoAlAbrir, veLoQueDeberiaHaber } from '../lib/caja-a-ciegas'
import { intentoDeLaCaja, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { mensajeAlAbrir, preguntarSiEsLaPrimeraApertura } from '../lib/diferencia-al-abrir'
import { montoParaAbrirDesdeVender } from '../lib/turno-al-cobrar'
import { clp } from '../lib/format'
import { toast } from '../lib/toast'
import { Button, CampoPesos, Field, Modal } from './ui'

/**
 * LA CAJA ESTÁ CERRADA: ¿LA ABRES? (auditoría del 03-11-2026)
 *
 * Sale en Vender al tocar Cobrar con la caja cerrada (ver
 * `hayQuePreguntarPorLaCajaCerrada`). Lo de siempre es abrirla con lo que hay
 * en el cajón, con un toque y sin salir del mostrador; quien no puede abrirla
 * (no tiene Caja) o no quiere, cobra igual sabiendo que esa venta queda fuera
 * del cuadre.
 */
export function CajaCerradaAlCobrar({
  cuenta,
  puedeAbrirla,
  onAbierta,
  onCobrarSinAbrir,
  onClose,
}: {
  /** La caja del local. Sin ella no hay qué abrir y solo se ofrece cobrar igual. */
  cuenta: Cuenta | null
  puedeAbrirla: boolean
  /** La caja quedó abierta: se cobra la venta que estaba esperando. */
  onAbierta: () => void
  onCobrarSinAbrir: () => void
  onClose: () => void
}) {
  const { user } = useAuth()
  // Hallazgo B de la revisión del 30-11: quien no es administrador cuenta a
  // ciegas. El campo venía con "0" (no ve el saldo) y un Enter abría la caja en
  // $0: el faltante se le cargaba al que cerró anoche. Ahora llega vacío, como
  // en Caja, y no se abre sin escribir lo contado.
  const aCiegas = !veLoQueDeberiaHaber(user)
  const [monto, setMonto] = useState(() => montoEscritoAlAbrir(montoParaAbrirDesdeVender(cuenta?.saldo), aCiegas))
  const [abriendo, setAbriendo] = useState(false)
  // Corregir el monto tras un corte es otro intento, con otra clave (#10, `intentoDeLaCaja`).
  const intento = useRef<IntentoDeGuardado | null>(null)
  const abrible = puedeAbrirla && cuenta !== null
  // Vacío no es $0: hay que escribir lo que se contó, aunque sea cero.
  const sinContar = monto.trim() === ''

  async function abrir() {
    if (!cuenta || abriendo || sinContar) return
    setAbriendo(true)
    try {
      const contado = Number(monto)
      intento.current = intentoDeLaCaja(intento.current, 'apertura', { cuentaId: cuenta.id, monto: contado })
      // La primera vez no hay cierre con qué comparar, como en Caja (hallazgo 8 del 28-11).
      const primeraVez = await preguntarSiEsLaPrimeraApertura(cajaApi.historial, cuenta.id)
      const { saldoAlAbrir, ajuste } = await abrirContando(cajaApi, cuenta.id, contado, intento.current.clave)
      // A ciegas no se dice cuánto había anotado (hallazgo B del 30-11).
      const aviso = mensajeAlAbrir({ contado, anotado: contado - ajuste, saldoAlAbrir, primeraVez, aCiegas })
      toast(aviso.texto, aviso.tono)
      onAbierta()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo abrir la caja', 'error')
      setAbriendo(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="La caja está cerrada" sinPreguntarAlCerrar>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (abrible) void abrir()
          else onCobrarSinAbrir()
        }}
      >
        <p className="text-sm leading-relaxed text-gris">
          Lo que cobres con la caja cerrada queda fuera del cuadre del día.
          {!abrible && ' Pídele a quien abre la caja que la abra, o cobra igual.'}
        </p>
        {abrible && (
          <div className="mt-3">
          <Field label="Abres la caja con">
            <CampoPesos
              autoFocus
              value={monto}
              onChange={setMonto}
              // Lo propuesto queda marcado: lo que se escribe lo reemplaza.
              onFocus={(e) => e.currentTarget.select()}
              disabled={abriendo}
              aria-label="Con cuánto abres la caja"
            />
          </Field>
          </div>
        )}
        <div className="mt-4 flex flex-col gap-2">
          {abrible ? (
            <>
              <Button type="submit" disabled={abriendo || sinContar}>
                {abriendo ? 'Abriendo la caja' : `Abrir con ${clp(Number(monto || '0'))} y cobrar`}
              </Button>
              <Button type="button" variant="ghost" onClick={onCobrarSinAbrir} disabled={abriendo}>
                Cobrar sin abrir la caja
              </Button>
            </>
          ) : (
            <>
              <Button type="submit" autoFocus>
                Cobrar igual
              </Button>
              <Button type="button" variant="ghost" onClick={onClose}>
                Volver
              </Button>
            </>
          )}
        </div>
      </form>
    </Modal>
  )
}
