import { useEffect, useState } from 'react'
import { fiscalApi, TIPOS_DTE, type PedidoAutomatico } from '../api/fiscal'
import { useAuth } from '../lib/auth'
import { capturar, detalleDelFallo } from '../lib/analitica'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import {
  AVISO_AL_ENCENDER,
  SIN_CONSUMO_MEDIDO,
  avisoAlGuardar,
  avisoDeDetenido,
  avisoDeFallos,
  cuantosQuedan,
  estadoDelUltimoIntento,
  estimacion,
  formularioDe,
  hayCambios,
  leerCantidadDelPedido,
  loQueSeGuarda,
  loQueVaAPasar,
  nombreEnLaFrase,
  opcionesDeFrecuencia,
  ordenarPedidos,
  pideConfirmacion,
  textoDeApagado,
  textoDeProximaRevision,
  type FormularioDelPedido,
} from '../lib/pedido-automatico-de-folios'
import { useConfirmar, type Pregunta } from './Confirmar'
import { Button, ErrorBox, Field, Input, Select } from './ui'

/**
 * PEDIR FOLIOS SOLO: que el sistema le pida folios al SII cuando se están por
 * acabar, sin que el dueño se acuerde.
 *
 * Una fila por documento, la boleta primero. Cada fila se guarda por su cuenta:
 * es un pedido al SII a nombre del negocio, y no tiene por qué cambiar la
 * factura el que solo quiso encender la boleta.
 *
 * Solo un administrador lo cambia (el servidor lo exige); los demás ven cómo
 * está y cómo le fue, sin poder tocarlo. Si el servidor todavía no tiene esta
 * ruta, la sección no aparece.
 *
 * `cambiaronLosFolios` sube cada vez que la tarjeta de arriba pide o carga
 * folios a mano, para que "Quedan" no quede atrasado.
 */
export function PedidoAutomaticoDeFolios({
  sinCertificado,
  cambiaronLosFolios,
  alGuardar,
}: {
  /** Sin certificado vigente el SII no entrega folios: no se deja encender. */
  sinCertificado: boolean
  cambiaronLosFolios: number
  /** Avisa a la tarjeta de folios, por si al guardar ya se pidieron. */
  alGuardar: () => void
}) {
  const { user } = useAuth()
  const esAdmin = user?.esAdmin === true
  const { data, loading, error, reload } = useFetch<PedidoAutomatico[] | null>(() => fiscalApi.pedidoAutomatico())
  const { confirmar, dialogo } = useConfirmar()

  useEffect(() => {
    if (cambiaronLosFolios > 0) reload()
  }, [cambiaronLosFolios, reload])

  // El servidor todavía no lo tiene: nada que mostrar, y nada roto.
  if (!loading && error === null && data == null) return null
  // Al que no es administrador no se le muestra un error de algo que no puede tocar.
  if (error !== null && !esAdmin) return null

  const pedidos = ordenarPedidos(data ?? [])

  return (
    <div className="mt-4 space-y-3 border-t border-linea pt-4">
      <div className="text-sm font-medium">Pedir folios solo</div>
      <p className="text-xs leading-relaxed text-gris">
        Si lo enciendes, el sistema revisa cuántos folios te quedan y le pide más al SII antes de que se
        acaben, con tu certificado digital. Si falla tres veces seguidas, se detiene hasta que se vuelva a
        guardar.
      </p>
      {!esAdmin && (
        <p className="rounded-lg border border-linea bg-bgsoft px-3 py-2 text-xs text-gris">
          Lo cambia un administrador del negocio.
        </p>
      )}
      {esAdmin && sinCertificado && (
        <p className="rounded-lg border border-linea bg-bgsoft px-3 py-2 text-xs text-gris">
          Se puede encender cuando tengas tu certificado digital cargado.
        </p>
      )}

      {loading && <p className="text-xs text-gris">Revisando…</p>}
      {error !== null && <ErrorBox message={error} />}

      {!loading && error === null && pedidos.length === 0 && (
        <p className="text-xs text-gris">
          Cuando tengas folios cargados de algún documento, acá eliges si los pedimos solos.
        </p>
      )}

      {pedidos.length > 0 && (
        <div className="space-y-3">
          {pedidos.map((p) => (
            <FilaDelPedido
              key={p.tipoDte}
              pedido={p}
              esAdmin={esAdmin}
              sinCertificado={sinCertificado}
              confirmar={confirmar}
              alGuardar={() => {
                reload()
                alGuardar()
              }}
            />
          ))}
        </div>
      )}
      {dialogo}
    </div>
  )
}

function FilaDelPedido({
  pedido,
  esAdmin,
  sinCertificado,
  confirmar,
  alGuardar,
}: {
  pedido: PedidoAutomatico
  esAdmin: boolean
  sinCertificado: boolean
  confirmar: (pregunta: Pregunta) => Promise<boolean>
  alGuardar: () => void
}) {
  const [formulario, setFormulario] = useState<FormularioDelPedido>(() => formularioDe(pedido))
  /**
   * LO QUE ESTÁ ESCRIBIENDO NO SE PISA AL RECARGAR. Guardar otra fila recarga
   * la lista entera: si esta tenía cambios sin guardar, se quedan. Si no
   * tenía, toma lo que diga el servidor.
   */
  const [base, setBase] = useState(pedido)
  if (pedido !== base) {
    setBase(pedido)
    if (!hayCambios(base, formulario)) setFormulario(formularioDe(pedido))
  }

  const [guardando, setGuardando] = useState(false)
  const [errorAlGuardar, setErrorAlGuardar] = useState<string | null>(null)

  const nombre = TIPOS_DTE.find((t) => t.codigo === pedido.tipoDte)?.nombre ?? 'Documento electrónico'
  const documento = nombreEnLaFrase(pedido.tipoDte)
  const lectura = leerCantidadDelPedido(formulario.cantidad)
  const cambios = hayCambios(pedido, formulario)
  const calculo =
    formulario.activo && lectura.cantidad !== null
      ? estimacion({
          cantidad: lectura.cantidad,
          cadaDias: formulario.cadaDias,
          usadosUltimos30Dias: pedido.usadosUltimos30Dias,
        })
      : null
  const estado = estadoDelUltimoIntento(pedido.ultimoIntento)
  const detenido = avisoDeDetenido(pedido, esAdmin)
  const fallos = avisoDeFallos(pedido, esAdmin)
  const proxima = pedido.activo && !pedido.detenido ? textoDeProximaRevision(pedido.proximaRevision) : null
  // Uno detenido se destraba guardando, aunque no haya nada distinto que guardar.
  const hayQueGuardar = cambios || detenido !== null

  function cambiar(cambio: Partial<FormularioDelPedido>) {
    setFormulario((f) => ({ ...f, ...cambio }))
    setErrorAlGuardar(null)
  }

  async function guardar() {
    if (guardando) return
    const aGuardar = loQueSeGuarda(pedido, formulario)
    if (aGuardar.cambio === null) return
    // ENCENDERLO PREGUNTA ANTES: desde ahí el sistema pide a nombre del
    // negocio, y lo que el SII entrega no se devuelve. Apagarlo no pregunta.
    if (pideConfirmacion(pedido, formulario)) {
      const sigue = await confirmar({
        titulo: `Pedir folios de ${documento} solo`,
        texto: AVISO_AL_ENCENDER,
        boton: 'Sí, encenderlo',
      })
      if (!sigue) return
    }
    setGuardando(true)
    setErrorAlGuardar(null)
    const propiedades = {
      paso: 'pedido_automatico_guardado',
      tipo_dte: pedido.tipoDte,
      activo: aGuardar.cambio.activo,
      cada_dias: aGuardar.cambio.cadaDias,
    }
    try {
      const guardado = await fiscalApi.guardarPedidoAutomatico(pedido.tipoDte, aGuardar.cambio)
      capturar('sii_paso', { ...propiedades, resultado: 'ok' })
      if (guardado) setFormulario(formularioDe(guardado))
      toast(avisoAlGuardar(pedido.tipoDte, aGuardar.cambio))
      alGuardar()
    } catch (e) {
      // Queda escrito en la fila: el motivo (un tope, el certificado) se lee con calma.
      capturar('sii_paso', { ...propiedades, resultado: 'fallo', ...detalleDelFallo(e) })
      setErrorAlGuardar(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  const borde = detenido !== null ? 'border-errorlinea' : 'border-linea'

  return (
    <div className={`rounded-xl border p-4 ${borde}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium">{nombre}</div>
          <div className="text-xs text-gris">{cuantosQuedan(pedido.disponibles)}</div>
        </div>
        <Interruptor
          encendido={formulario.activo}
          etiqueta={`Pedir folios de ${documento} solo`}
          // Apagarlo se puede siempre; encenderlo, con certificado.
          disabled={!esAdmin || guardando || (sinCertificado && !formulario.activo)}
          alCambiar={(activo) => cambiar({ activo })}
        />
      </div>

      {formulario.activo ? (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <Field label="Cuántos pedir cada vez">
              <Input
                inputMode="numeric"
                autoComplete="off"
                className="font-mono tabular-nums disabled:bg-bgsoft disabled:text-gris aria-[invalid=true]:border-error"
                value={formulario.cantidad}
                disabled={!esAdmin || guardando}
                aria-invalid={lectura.error !== null ? true : undefined}
                onChange={(e) => cambiar({ cantidad: e.target.value })}
                onBlur={() => {
                  // Al salir del campo queda escrito como se lee: "1.000".
                  if (lectura.cantidad !== null) cambiar({ cantidad: lectura.cantidad.toLocaleString('es-CL') })
                }}
              />
              {lectura.error !== null && <span className="mt-1 block text-xs text-error">{lectura.error}</span>}
            </Field>
            <Field label="Cada cuánto revisar">
              <Select
                className="disabled:bg-bgsoft disabled:text-gris"
                value={formulario.cadaDias}
                disabled={!esAdmin || guardando}
                onChange={(e) => cambiar({ cadaDias: Number(e.target.value) })}
              >
                {opcionesDeFrecuencia(formulario.cadaDias).map((f) => (
                  <option key={f.cadaDias} value={f.cadaDias}>
                    {f.nombre}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {lectura.cantidad !== null && (
            <div className="mt-3 space-y-1.5">
              <p className="text-sm leading-relaxed">
                {loQueVaAPasar({ tipoDte: pedido.tipoDte, cantidad: lectura.cantidad, cadaDias: formulario.cadaDias })}
              </p>
              <p className="text-xs leading-relaxed text-gris">{calculo !== null ? calculo.frase : SIN_CONSUMO_MEDIDO}</p>
              {calculo?.advertencia?.tono === 'alerta' && (
                <p className="rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-xs leading-relaxed text-alerta">
                  {calculo.advertencia.texto}
                </p>
              )}
              {calculo?.advertencia?.tono === 'suave' && (
                <p className="text-xs leading-relaxed text-alerta">{calculo.advertencia.texto}</p>
              )}
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-xs text-gris">{textoDeApagado(pedido.tipoDte)}</p>
      )}

      {(estado !== null || proxima !== null || detenido !== null) && (
        <div className="mt-3 space-y-1 border-t border-linea pt-3 text-xs leading-relaxed">
          {estado !== null && (
            <p className={estado.tono === 'ok' ? 'text-ok' : 'text-error'}>
              {estado.texto}
              {/* La fecha no se corta en dos líneas: "11-" arriba y "10" abajo no se lee. */}
              {estado.detalle !== null && <span className="whitespace-nowrap text-gris"> {estado.detalle}</span>}
            </p>
          )}
          {fallos !== null && <p className="text-gris">{fallos}</p>}
          {detenido !== null && (
            <p role="alert" className="rounded-lg border border-errorlinea bg-errorbg px-3 py-2 font-medium text-error">
              {detenido}
            </p>
          )}
          {proxima !== null && <p className="text-gris">{proxima}</p>}
        </div>
      )}

      {errorAlGuardar !== null && (
        <div className="mt-3">
          <ErrorBox message={errorAlGuardar} />
        </div>
      )}

      {esAdmin && hayQueGuardar && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => void guardar()} disabled={guardando || (formulario.activo && lectura.cantidad === null)}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
          {cambios && (
            <Button
              variant="ghost"
              disabled={guardando}
              onClick={() => {
                setFormulario(formularioDe(pedido))
                setErrorAlGuardar(null)
              }}
            >
              Deshacer
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * EL INTERRUPTOR, con su estado escrito al lado: un color solo no dice si está
 * prendido para el que no distingue bien el acento del negocio.
 */
function Interruptor({
  encendido,
  etiqueta,
  disabled,
  alCambiar,
}: {
  encendido: boolean
  etiqueta: string
  disabled: boolean
  alCambiar: (encendido: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={encendido}
      aria-label={etiqueta}
      disabled={disabled}
      onClick={() => alCambiar(!encendido)}
      className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-1 text-xs font-medium text-gris disabled:cursor-not-allowed"
    >
      <span className={encendido ? 'text-tinta' : ''}>{encendido ? 'Encendido' : 'Apagado'}</span>
      <span
        aria-hidden
        className={`relative inline-block h-6 w-11 rounded-full transition-colors ${
          encendido ? 'bg-acento' : 'bg-grisclaro/40'
        } ${disabled ? 'opacity-50' : ''}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform ${
            encendido ? 'translate-x-5' : ''
          }`}
        />
      </span>
    </button>
  )
}
