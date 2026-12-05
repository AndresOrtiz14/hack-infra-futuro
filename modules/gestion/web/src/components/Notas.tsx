import { documentoDeOrigen, opcionDeVenta, type EleccionDeVenta, type VentaNombrable } from '../lib/notas'
import { numeroDeNota } from '../lib/numero-de-nota'
import { etiquetaEstado, tonoEstado } from '../lib/estado-venta'
import { sePuedeVerLaNota } from '../lib/papel-de-la-nota'
import { clp, fecha as fechaFmt } from '../lib/format'
import { Badge, Button, Card, EmptyState, Field, Loading, Select } from './ui'

/**
 * LA LISTA DE NOTAS, UNA SOLA PARA LAS DOS PANTALLAS.
 *
 * Notas de crédito y de débito mostraban la misma tabla escrita dos veces, y por
 * eso no decían lo mismo: la de crédito tenía tarjetas en el celular y el estado
 * traducido ("aceptada en el SII" y no "congelada"); la de débito se salía por
 * la derecha en el teléfono y mostraba la palabra cruda del sistema. Acá está la
 * buena de las dos, para las dos.
 */
export interface NotaEnLista {
  id: string
  correlativo: number | null
  estado: string
  fecha: string
  motivo?: string
  /** La venta que la nota anula o corrige. */
  comprobanteId?: unknown
  totales?: { total: number }
  /** El local donde se hizo la nota. */
  sucursalId?: string | null
}

export function ListaDeNotas({
  notas,
  ventas,
  trabajando,
  vacio,
  onEmitir,
  onDescartar,
  onVer,
  nombrarOrigen = documentoDeOrigen,
  nombrarLocal,
}: {
  notas: NotaEnLista[]
  /** Las ventas recientes, para nombrar el documento de origen. */
  ventas: VentaNombrable[]
  /**
   * Cómo se dice sobre qué venta va la nota. Notas de crédito lo dice en
   * palabras ("Boleta de la venta 1, sin número del SII"); por defecto, el
   * nombre corto de siempre.
   */
  nombrarOrigen?: (comprobanteId: unknown, ventas: VentaNombrable[]) => string
  /** El id de la nota que está en medio de una acción, o `null`. */
  trabajando: string | null
  vacio: { message: string; hint: string; accion: { texto: string; onClick: () => void } }
  onEmitir: (nota: NotaEnLista) => void
  onDescartar: (nota: NotaEnLista) => void
  /** Abrir la nota para mirarla e imprimirla. Sin esto, la fila no se toca. */
  onVer?: (nota: NotaEnLista) => void
  /**
   * En "Todos los locales", el nombre del local de cada nota: con esto aparece
   * la columna "Local". Parado en un local no va, porque todas son de ahí.
   */
  nombrarLocal?: (nota: NotaEnLista) => string
}) {
  if (notas.length === 0) {
    return (
      <Card>
        <EmptyState message={vacio.message} hint={vacio.hint} accion={vacio.accion} />
      </Card>
    )
  }

  return (
    <Card>
      {/* EN EL CELULAR, UNA TARJETA POR NOTA. En columnas, el motivo quedaba en
          cuatro líneas y el total, el estado y "Emitir" fuera de la pantalla. */}
      <ul className="divide-y divide-linea md:hidden">
        {notas.map((n) => (
          <li key={n.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium">
                  {numeroDeNota(n.correlativo)}
                  <span className="font-normal text-gris">
                    {nombrarOrigen(n.comprobanteId, ventas) && ` · sobre ${nombrarOrigen(n.comprobanteId, ventas)}`}
                  </span>
                </div>
                {n.motivo && <div className="text-sm">{n.motivo}</div>}
                <div className="text-xs text-gris">
                  {fechaFmt(n.fecha)}
                  {nombrarLocal && nombrarLocal(n) && ` · ${nombrarLocal(n)}`}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-mono text-base tabular-nums">{clp(n.totales?.total ?? 0)}</span>
                <Badge tone={tonoEstado(n.estado)}>{etiquetaEstado(n.estado)}</Badge>
              </div>
            </div>
            {(n.estado === 'borrador' || (onVer !== undefined && sePuedeVerLaNota(n.estado))) && (
              <div className="mt-2">
                <Acciones
                  nota={n}
                  trabajando={trabajando}
                  onEmitir={onEmitir}
                  onDescartar={onDescartar}
                  onVer={onVer}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-linea text-left text-xs font-medium text-gris">
              <th className="px-4 py-2.5">N°</th>
              <th className="px-4 py-2.5">Sobre</th>
              <th className="px-4 py-2.5">Motivo</th>
              <th className="px-4 py-2.5">Fecha</th>
              {nombrarLocal && <th className="px-4 py-2.5">Local</th>}
              <th className="px-4 py-2.5 text-right">Total</th>
              <th className="px-4 py-2.5">Estado</th>
              <th className="px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody>
            {notas.map((n) => (
              <tr key={n.id} className="border-b border-linea last:border-0">
                <td
                  className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${n.correlativo == null ? 'text-grisclaro' : 'text-gris'}`}
                >
                  {numeroDeNota(n.correlativo)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">{nombrarOrigen(n.comprobanteId, ventas)}</td>
                <td className="px-4 py-2.5">{n.motivo ?? ''}</td>
                <td className="whitespace-nowrap px-4 py-2.5 text-gris">{fechaFmt(n.fecha)}</td>
                {nombrarLocal && <td className="whitespace-nowrap px-4 py-2.5 text-gris">{nombrarLocal(n)}</td>}
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">{clp(n.totales?.total ?? 0)}</td>
                <td className="px-4 py-2.5">
                  {/* "aceptada en el SII" y no "congelada", como en Mis ventas. */}
                  <Badge tone={tonoEstado(n.estado)}>{etiquetaEstado(n.estado)}</Badge>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right">
                  <Acciones
                    nota={n}
                    trabajando={trabajando}
                    onEmitir={onEmitir}
                    onDescartar={onDescartar}
                    onVer={onVer}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/**
 * LO QUE SE PUEDE HACER CON UNA NOTA. El borrador se emite o se descarta; la
 * que ya salió se abre para mirarla y reimprimir el papel del cliente, que
 * antes no existía: la fila no tenía nada que tocar.
 *
 * "Ver" va SOLO en la que de verdad salió (`sePuedeVerLaNota`). La descartada y
 * la que el SII rechazó no tienen papel: imprimirlas sacaba una hoja titulada
 * "NOTA DE CRÉDITO ELECTRÓNICA" sin folio, de una devolución que no existe.
 */
function Acciones({
  nota,
  trabajando,
  onEmitir,
  onDescartar,
  onVer,
}: {
  nota: NotaEnLista
  trabajando: string | null
  onEmitir: (nota: NotaEnLista) => void
  onDescartar: (nota: NotaEnLista) => void
  onVer?: (nota: NotaEnLista) => void
}) {
  if (nota.estado !== 'borrador') {
    if (onVer === undefined || !sePuedeVerLaNota(nota.estado)) return null
    return (
      <Button variant="ghost" className="px-3 py-1 text-xs" onClick={() => onVer(nota)}>
        Ver
      </Button>
    )
  }
  return (
    <span className="inline-flex gap-2">
      <Button
        variant="ghost"
        className="px-3 py-1 text-xs"
        onClick={() => onEmitir(nota)}
        disabled={trabajando === nota.id}
      >
        {trabajando === nota.id ? 'Emitiendo...' : 'Emitir'}
      </Button>
      {/* DESCARTAR EL BORRADOR. Sin esto, el intento fallido queda para siempre
          en la lista y solo se limpia por base de datos. */}
      <Button
        variant="ghost"
        className="px-3 py-1 text-xs"
        onClick={() => onDescartar(nota)}
        disabled={trabajando === nota.id}
      >
        Descartar
      </Button>
    </span>
  )
}

/**
 * SOBRE QUÉ VENTA VA LA NOTA.
 *
 * Cuando la venta que llegó desde "Mis ventas" no aparece, lo dice y no elige
 * ninguna: antes caía en la última venta del día y la nota se hacía sobre un
 * documento que nadie pidió tocar.
 */
export function ElegirLaVenta<V extends VentaNombrable>({
  label,
  eleccion,
  opciones,
  sinVentas,
  aviso,
  onElegir,
}: {
  label: string
  eleccion: EleccionDeVenta<V>
  opciones: V[]
  sinVentas: { message: string; hint: string }
  /** Lo que se agrega a una venta que no admite la nota ("esperando al SII"). */
  aviso?: (venta: V) => string | null
  onElegir: (id: string) => void
}) {
  if (eleccion.estado === 'buscando') return <Loading label="Buscando la venta" />
  if (eleccion.estado === 'sin-ventas') {
    return <EmptyState message={sinVentas.message} hint={sinVentas.hint} />
  }

  return (
    <Field label={label}>
      <Select
        value={eleccion.estado === 'elegida' ? eleccion.venta.id : ''}
        onChange={(e) => onElegir(e.target.value)}
      >
        {eleccion.estado === 'no-esta' && <option value="">Elige la venta</option>}
        {opciones.map((v) => (
          <option key={v.id} value={v.id}>
            {[opcionDeVenta(v), aviso?.(v)].filter(Boolean).join(' · ')}
          </option>
        ))}
      </Select>
      {eleccion.estado === 'no-esta' && (
        <p className="mt-1 text-sm text-error">
          No encontramos esa venta entre las últimas. Elígela de la lista antes de seguir.
        </p>
      )}
    </Field>
  )
}
