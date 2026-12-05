import { useState } from 'react'
import { clp } from '../../lib/format'
import { lineaBruto, lineaTotal } from '../../lib/precios'
import { CampoCantidad, CampoPesos } from '../ui'
import { pesosDelDescuento } from '../../lib/descuento-escrito'

/**
 * Lo que el renglón necesita saber del ítem. Es un subconjunto del `Item` del
 * mostrador, dicho acá para que el componente no dependa de la página.
 */
export interface ItemDeCuenta {
  id: string
  productoId: string | null
  descripcion: string
  precio: number
  tasaIva: '19' | '0'
  cantidad: number
  descuento: number
  /** Lo que sobra del redondeo del precio (el six-pack que no divide exacto): no es descuento. */
  redondeo?: number
  unidad: string
}

/** Cómo se llama la unidad cuando se cobra por peso o medida: "el kilo", "el litro". */
function nombreDeUnidad(unidad: string): string {
  const u = unidad.trim().toLowerCase()
  if (u === 'kg') return 'el kilo'
  if (u === 'g' || u === 'gr') return 'el gramo'
  if (u === 'lt' || u === 'l') return 'el litro'
  if (u === 'ml') return 'el mililitro'
  if (u === 'mt' || u === 'm') return 'el metro'
  if (u === 'cm') return 'el centímetro'
  return `por ${unidad}`
}

/**
 * UN RENGLÓN DE LA CUENTA, EN DOS LÍNEAS.
 *
 * Arriba, el nombre entero (hasta tres líneas: "Luckies …" no le sirve a
 * nadie) y el total del renglón, en negrita y con cifras de ancho fijo para
 * que los totales de todos los renglones se apilen. Abajo, lo que se toca:
 * − cantidad + del tamaño de un dedo, el precio unitario en gris (para
 * contestar "¿a cuánto está?"), y a la derecha "Descuento" y la ×.
 *
 * El descuento NO está siempre a la vista: es una palabra que abre el campo. En
 * el mostrador de un almacén se le hace descuento a uno de cada cincuenta
 * renglones, y un campo en cada uno era ruido y una fila entera menos de cuenta
 * a la vista. Con descuento puesto, el total muestra el precio anterior tachado y la palabra
 * queda en color, para que se note que ahí hay algo.
 *
 * Lo pesable no tiene − y +: la cantidad ES el peso (0,750) y se escribe, y el
 * unitario dice "el kilo". La promo aplicada va en una línea verde debajo,
 * con su descuento: el cliente tiene que poder leer por qué paga menos.
 */
/*
 * LA LETRA DE ACÁ CRECE CON EL AJUSTE DE LETRA. Los tamaños van en rem y no en
 * px: con "Letra muy grande", el renglón de la cuenta se quedaba en 15 px
 * mientras el resto de la pantalla crecía, que es justo donde el cajero mira el
 * precio. Lo mismo el ancho a partir del cual se abrevia (`@[21.25rem]`): mide
 * la columna en anchos de letra y no en píxeles.
 */
export function RenglonDeCuenta({
  item,
  promo,
  promoReemplazada,
  topeDelDescuento,
  sePesa,
  paso,
  onCantidad,
  onQuitar,
  onRebaja,
  compacto = false,
  onAbrir,
}: {
  item: ItemDeCuenta
  /** La promoción que le está bajando el precio, si hay. */
  promo?: { nombre: string; descuento: number } | null
  /** La promo que le tocaba y que el descuento a mano dejó sin efecto. */
  promoReemplazada?: { nombre: string; descuento: number } | null
  /** El tope del negocio, cuando este descuento lo pasa: al cobrar se pide la clave. */
  topeDelDescuento?: number | null
  sePesa: boolean
  /** Cuánto suma o resta cada toque de − y +. */
  paso: number
  onCantidad: (cantidad: number) => void
  onQuitar: () => void
  onRebaja: (pesos: number) => void
  /**
   * En una línea, para que la cuenta entera quepa en una pantalla baja (ver
   * `lib/renglones-compactos`). Un toque lo abre (`onAbrir`).
   */
  compacto?: boolean
  onAbrir?: () => void
}) {
  const [rebajaAbierta, setRebajaAbierta] = useState(false)
  const conRebaja = item.descuento > 0
  const mostrarRebaja = rebajaAbierta || conRebaja
  const bruto = lineaBruto(item)
  const total = lineaTotal(item)
  const unitario = sePesa
    ? `${clp(item.precio)} ${nombreDeUnidad(item.unidad)}`
    : `${clp(item.precio)} c/u`

  if (compacto) {
    const cantidad = sePesa ? `${item.cantidad.toLocaleString('es-CL')} ${item.unidad}` : `${item.cantidad} ×`
    return (
      <button
        type="button"
        data-renglon={item.id}
        onClick={onAbrir}
        aria-label={`${item.descripcion}, ${cantidad.replace(' ×', '')}, ${clp(total)}. Toca para cambiarlo`}
        className="flex min-h-11 w-full items-center gap-2 py-1.5 text-left transition-colors hover:bg-bgsoft"
      >
        <span className="shrink-0 font-mono text-[0.8125rem] tabular-nums text-gris">{cantidad}</span>
        <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{item.descripcion}</span>
        {conRebaja && <span className="shrink-0 text-xs text-acento">con descuento</span>}
        <span className="shrink-0 font-mono text-[0.9375rem] font-medium tabular-nums">{clp(total)}</span>
      </button>
    )
  }

  return (
    <div data-renglon={item.id} className="py-3">
      {/* LÍNEA 1: qué es y cuánto suma. */}
      <div className="flex items-start justify-between gap-3">
        <div className="line-clamp-3 min-w-0 flex-1 text-[0.9375rem] font-medium leading-snug" title={item.descripcion}>
          {item.descripcion}
          {item.productoId === null && <span className="font-normal text-grisclaro"> · precio manual</span>}
        </div>
        <div className="shrink-0 whitespace-nowrap pt-0.5 text-right font-mono text-[0.9375rem] font-medium tabular-nums">
          {conRebaja && <s className="mr-1.5 text-xs font-normal text-grisclaro">{clp(bruto)}</s>}
          {clp(total)}
        </div>
      </div>

      {/* LÍNEA 2: lo que se toca. */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          {!sePesa && (
            <button
              type="button"
              // Bajar del último saca el renglón: es lo que el cajero espera
              // del botón de menos. Escribir 0 en el campo, en cambio, no lo
              // borra (se pasa por 0 al tipear).
              onClick={() => (item.cantidad - paso <= 0 ? onQuitar() : onCantidad(item.cantidad - paso))}
              aria-label="Restar"
              data-ph-capture-attribute-elemento="renglon-restar"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-linea text-xl text-gris transition-colors hover:border-grisclaro hover:bg-bgsoft"
            >
              −
            </button>
          )}
          <div className={`relative shrink-0 ${sePesa ? 'w-28' : 'w-14'}`}>
            {/* Con coma: "0,5" es medio kilo. El campo numérico del navegador
                botaba la coma y el medio kilo de pan se cobraba como 105 kg. */}
            <CampoCantidad
              estiloPropio
              porUnidad={!sePesa}
              value={String(item.cantidad)}
              onChange={(valor) => {
                if (valor === '') return
                onCantidad(Number(valor))
              }}
              aria-label={sePesa ? `Cantidad en ${item.unidad}` : 'Cantidad'}
              className={`h-11 w-full rounded-lg border border-linea text-center font-mono text-[0.9375rem] tabular-nums transition-colors focus:border-acento ${
                sePesa ? 'pr-8' : ''
              }`}
            />
            {sePesa && (
              <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-grisclaro">
                {item.unidad}
              </span>
            )}
          </div>
          {!sePesa && (
            <button
              type="button"
              onClick={() => onCantidad(item.cantidad + paso)}
              aria-label="Sumar"
              data-ph-capture-attribute-elemento="renglon-sumar"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-linea text-xl text-gris transition-colors hover:border-grisclaro hover:bg-bgsoft"
            >
              +
            </button>
          )}
          {/* En una columna angosta (tablet, o el notebook chico) el unitario
              baja a su propia línea: la lista es un @container. */}
          <span className="ml-1.5 hidden truncate text-[0.8125rem] text-grisclaro @[21.25rem]:inline">{unitario}</span>
        </div>
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => setRebajaAbierta((v) => !v)}
            aria-expanded={mostrarRebaja}
            data-ph-capture-attribute-elemento="renglon-rebaja"
            className={`min-h-11 rounded-lg px-1.5 text-[0.8125rem] transition-colors hover:bg-bgsoft ${
              conRebaja ? 'font-semibold text-acento' : 'text-gris hover:text-tinta'
            }`}
          >
            Descuento
          </button>
          <button
            type="button"
            onClick={onQuitar}
            aria-label={`Quitar ${item.descripcion}`}
            title="Quitar de la cuenta"
            data-ph-capture-attribute-elemento="renglon-quitar"
            className="grid h-11 w-11 place-items-center rounded-lg text-xl text-grisclaro transition-colors hover:bg-errorbg hover:text-error"
          >
            ×
          </button>
        </div>
      </div>
      <div className="mt-1 text-[0.8125rem] text-grisclaro @[21.25rem]:hidden">{unitario}</div>

      {/* EL DESCUENTO, solo cuando se pidió o cuando ya hay uno. */}
      {mostrarRebaja && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gris">
          <label className="flex items-center gap-2">
            <span>Descuento de</span>
            {/* "1.000" son mil pesos de descuento, no uno; "10%" es el diez por ciento (`lib/descuento-escrito`). */}
            <CampoPesos
              estiloPropio
              aceptaPorcentaje
              autoFocus={!conRebaja}
              value={item.descuento === 0 ? '' : String(item.descuento)}
              onChange={(escrito) => onRebaja(pesosDelDescuento(escrito, bruto))}
              placeholder="0"
              aria-label={`Descuento en pesos para ${item.descripcion}`}
              className="h-11 w-24 rounded-lg border border-linea px-2 text-center font-mono tabular-nums outline-none focus:border-acento"
            />
            <span>pesos</span>
          </label>
          {conRebaja ? (
            <>
              <span>· queda en {clp(total)}</span>
              <button
                type="button"
                onClick={() => {
                  onRebaja(0)
                  setRebajaAbierta(false)
                }}
                className="min-h-11 px-2 font-medium text-acento hover:underline"
              >
                Quitar el descuento
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setRebajaAbierta(false)}
              className="min-h-11 px-2 text-gris hover:text-tinta hover:underline"
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {/* EL DESCUENTO A MANO REEMPLAZA LA PROMO: un renglón entra en una sola
          rebaja. Sin esto, el cajero ponía $100 sobre una promo que rebajaba
          $200 y el cliente pagaba más que sin tocar nada. */}
      {conRebaja && topeDelDescuento != null && (
        <div className="mt-2 text-xs text-gris">
          Pasa del {topeDelDescuento}% que se da sin clave: al cobrar se pide la clave de un administrador.
        </div>
      )}
      {conRebaja && promoReemplazada && (
        <div className="mt-2 rounded-lg border border-alertalinea bg-alertabg px-2.5 py-1 text-xs text-alerta">
          Este descuento reemplaza la promo {promoReemplazada.nombre}, que rebajaba {clp(promoReemplazada.descuento)}.
          {promoReemplazada.descuento > item.descuento && ' Con la promo paga menos: quita el descuento.'}
        </div>
      )}
      {/* LA PROMO, a la vista: el cliente tiene que poder leer por qué le cobran
          menos, y el cajero decírselo sin hacer ninguna cuenta. */}
      {promo && (
        <div className="mt-2 inline-block rounded-lg border border-oklinea bg-okbg px-2.5 py-1 text-xs text-ok">
          {promo.nombre} · descuento de {clp(promo.descuento)}
        </div>
      )}
    </div>
  )
}
