import type { PreparacionFiscal } from '../api/preparacion-fiscal'
import type { EstadoDeLasBoletas } from '../api/boletas'
import { useAuth } from '../lib/auth'
import { puedeVerLaRuta } from '../lib/permisos'
import { resumenDeLaEmision } from '../lib/preparacion-fiscal'

const TONOS = {
  ok: 'bg-okbg text-ok ring-oklinea',
  alerta: 'bg-alertabg text-alerta ring-alertalinea',
  neutro: 'bg-bgsoft text-gris ring-linea',
} as const

/**
 * LA LÍNEA DEL SII EN EL RESUMEN.
 *
 * Decía "Facturación al día con el SII" con solo tener el módulo encendido,
 * aunque cada venta fallara al emitir por falta de folios. Ahora lo dice solo
 * cuando es verdad, y si falta algo dice lo primero que falta (a quien no ve la
 * lista de "Para dejar todo andando", ver abajo).
 *
 * Como un Badge, pero la frase puede bajar de renglón: "te falta completar tus
 * datos fiscales" no entra en una línea del celular.
 */
export function EstadoDeLaEmision({
  preparacion,
  encendida,
  boletas = null,
}: {
  preparacion: PreparacionFiscal | null
  encendida: boolean
  /** Cuántas boletas están trabadas o sin salir: con algo así, no está "al día". */
  boletas?: EstadoDeLasBoletas | null
}) {
  const { user, config } = useAuth()
  const emision = resumenDeLaEmision(preparacion, encendida, boletas)
  if (emision === null) return null
  const puedeArreglarlo = puedeVerLaRuta(user, '/configuracion', config?.modulosActivos)
  /**
   * LO QUE FALTA YA LO DICE "PARA DEJAR TODO ANDANDO". Al que puede entrar a
   * Configuración la misma lista de arriba le pide eso mismo con su botón, y
   * acá abajo se repetía: el Resumen nombraba los datos fiscales tres veces.
   * Queda la línea verde de "al día", y lo que falta solo para quien no ve la
   * lista (el cajero), que igual tiene que saber que sus ventas no salen al SII.
   * Las boletas trabadas, igual: el administrador las ve arriba, en su aviso
   * con el botón para emitirlas.
   */
  if (emision.tono !== 'ok' && puedeArreglarlo) return null

  // Sin enlace: lo que queda a la vista es "al día" (no hay a dónde ir) o lo
  // ve quien no puede entrar a Configuración.
  return (
    <div className="mt-3">
      <span
        className={`inline-block rounded-lg px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONOS[emision.tono]}`}
      >
        {emision.texto}
      </span>
    </div>
  )
}
