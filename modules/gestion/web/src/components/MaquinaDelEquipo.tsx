import type { MaquinaDeCobro } from '../api/cobro-integrado'
import { clp } from '../lib/format'

/**
 * "ESTE EQUIPO COBRA CON", chico y debajo de los medios de pago.
 *
 * Se elige una vez por local y queda guardado en el navegador: el cajero no
 * elige máquina en cada venta (principio 2 del PRD). Aparece solo si el local
 * tiene máquinas conectadas; un negocio sin máquinas no ve nada nuevo.
 *
 * "A mano" es el cobro de siempre: el monto se marca en la máquina y se cobra
 * con Débito o Crédito.
 */
export function MaquinaDelEquipo({
  maquinas,
  elegidaId,
  aManoEstaVenta,
  monto,
  deshabilitado,
  onElegir,
  onVolverALaMaquina,
}: {
  maquinas: MaquinaDeCobro[]
  /** La máquina de este equipo, o null si cobra a mano. */
  elegidaId: string | null
  /** La máquina falló y esta venta se cobra a mano. */
  aManoEstaVenta: boolean
  monto: number
  deshabilitado: boolean
  onElegir: (terminalId: string | null) => void
  onVolverALaMaquina: () => void
}) {
  if (maquinas.length === 0) return null
  return (
    <div className="mt-1.5">
      <label className="flex items-center gap-2 text-xs text-gris">
        <span className="shrink-0">Este equipo cobra con</span>
        <select
          value={elegidaId ?? ''}
          onChange={(e) => onElegir(e.target.value === '' ? null : e.target.value)}
          disabled={deshabilitado}
          className="min-h-9 min-w-0 flex-1 rounded-lg border border-linea bg-white px-2 text-xs text-tinta transition-colors hover:border-grisclaro focus:border-acento disabled:bg-bgsoft disabled:text-grisclaro"
        >
          {maquinas.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nombre}
            </option>
          ))}
          <option value="">A mano</option>
        </select>
      </label>
      {aManoEstaVenta && elegidaId !== null && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-alertalinea bg-alertabg px-3 py-1.5 text-xs text-alerta">
          <span>
            Esta venta va a mano: marca {clp(monto)} en la máquina y cobra con Débito o Crédito.
          </span>
          <button
            type="button"
            onClick={onVolverALaMaquina}
            disabled={deshabilitado}
            className="min-h-9 font-medium underline underline-offset-2"
          >
            Volver a la máquina
          </button>
        </div>
      )}
    </div>
  )
}
