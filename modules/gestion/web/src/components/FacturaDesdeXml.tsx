import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { comprasApi, type FacturaLeida, type RecepcionDeFactura } from '../api/proveedores'
import { productosApi, type Producto } from '../api/productos'
import {
  avisoDeCaja,
  comoSeReconocio,
  eleccionesIniciales,
  loQueImpideConfirmar,
  propuestaDeIla,
  renglonesParaCargar,
  textoDeLaCaja,
  type Eleccion,
} from '../lib/factura-desde-xml'
import { avisosDeFactura, type GravedadDelAviso } from '../lib/avisos-de-factura-xml'
import { clp, fecha } from '../lib/format'
import { esCodigoIla, rotuloIla } from '../lib/impuesto-a-las-bebidas'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { presentacionesDe } from '../lib/presentaciones'
import { AcuseDeRecibo } from './AcuseDeRecibo'
import { ParesDeLaFoto } from './ParesDeLaFoto'
import { SelectorDeProducto } from './SelectorDeProducto'
import { Badge, Button, ErrorBox, Loading, Modal } from './ui'

/** En el selector de la caja: "en bultos" sin decir cuál, la presentación de compra de siempre. */
const EN_LA_DE_SIEMPRE = '__de_siempre'

/** Rojo lo que puede dejar mal el stock, amarillo lo que conviene revisar, gris lo que solo informa. */
const COLOR_DEL_AVISO: Record<GravedadDelAviso, string> = {
  peligro: 'border-errorlinea bg-errorbg font-medium text-error',
  revisar: 'border-alertalinea bg-alertabg text-tinta',
  informa: 'border-linea bg-bgsoft text-gris',
}

/** Una factura leída del XML, con el archivo del que salió. */
export interface FacturaEnCola {
  archivo: string
  nombreArchivo: string
  factura: FacturaLeida
  /**
   * La factura llegó por foto: arriba va el resumen, después solo lo que hay
   * que mirar, y lo reconocido queda plegado. Se puede abrir la foto.
   */
  fotoId?: string
}

/**
 * REVISAR LA FACTURA DEL XML Y CONFIRMARLA CON UN CLIC.
 *
 * El servidor ya leyó la factura, cuadró los montos y propuso el producto de
 * cada renglón. Acá la persona mira lo que quedó marcado (lo parecido, lo que
 * no se reconoció) y confirma. Si subió varias, van una detrás de otra: el que
 * carga veinte facturas un lunes no tiene que volver a abrir nada.
 */
export function RevisarFacturasDelXml({
  cola,
  onTerminar,
}: {
  cola: FacturaEnCola[]
  /** Se llama al cerrar, haya cargado o no; `cargadas` dice cuántas entraron. */
  onTerminar: (cargadas: number) => void
}) {
  const [indice, setIndice] = useState(0)
  const [cargadas, setCargadas] = useState(0)
  const [recepcion, setRecepcion] = useState<RecepcionDeFactura | null>(null)
  /**
   * Los RUT de los proveedores que se agregaron en esta misma tanda. El envío
   * suele traer varias facturas del mismo proveedor, y la segunda se leyó
   * cuando todavía no existía: sin esto seguiría diciendo "es nuevo".
   */
  const [agregados, setAgregados] = useState<string[]>([])
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())

  const actual = cola[indice]

  function siguiente(sumar: number) {
    const total = cargadas + sumar
    setCargadas(total)
    if (indice + 1 >= cola.length) onTerminar(total)
    else setIndice(indice + 1)
  }

  // LO QUE NO ENTRÓ AL STOCK, ANTES DE PASAR A LA SIGUIENTE. La factura ya está
  // cargada; lo que falta es que quien la cargó se entere a tiempo.
  if (recepcion !== null) {
    return (
      <AcuseDeRecibo
        recepcion={recepcion}
        titulo="La compra quedó anotada"
        onCambio={setRecepcion}
        onCerrar={() => {
          setRecepcion(null)
          siguiente(1)
        }}
      />
    )
  }

  return (
    <Modal
      open
      onClose={() => onTerminar(cargadas)}
      title={cola.length > 1 ? `Factura ${indice + 1} de ${cola.length}` : 'Revisa la factura'}
      // Con la foto al lado hace falta más ancho para que se lea.
      ancho={actual.fotoId === undefined ? 'xl' : '2xl'}
    >
      {productosQ.loading && <Loading label="Cargando tus productos" />}
      {productosQ.error !== null && <ErrorBox message={productosQ.error} />}
      {productosQ.data !== null && (
        <UnaFactura
          // La llave reinicia las elecciones al pasar a la siguiente.
          key={`${actual.nombreArchivo}-${actual.factura.tipoDte}-${actual.factura.folio}`}
          enCola={actual}
          productos={productosQ.data}
          hayMas={indice + 1 < cola.length}
          proveedorYaAgregado={agregados.includes(actual.factura.emisor.rut)}
          onCargada={(acuse) => {
            setAgregados((antes) => [...antes, actual.factura.emisor.rut])
            if (acuse !== null && acuse.resumen.pendientes > 0) {
              setRecepcion(acuse)
              return
            }
            siguiente(1)
          }}
          onSaltar={() => siguiente(0)}
          onProductosCambiaron={productosQ.reload}
        />
      )}
    </Modal>
  )
}

function UnaFactura({
  enCola,
  productos,
  hayMas,
  proveedorYaAgregado,
  onCargada,
  onSaltar,
  onProductosCambiaron,
}: {
  enCola: FacturaEnCola
  productos: Producto[]
  hayMas: boolean
  proveedorYaAgregado: boolean
  onCargada: (acuse: RecepcionDeFactura | null) => void
  onSaltar: () => void
  /** Se creó un producto desde la factura: vuelve a traer la lista. */
  onProductosCambiaron: () => void
}) {
  const { factura, archivo, fotoId } = enCola
  const [elecciones, setElecciones] = useState<Record<number, Eleccion>>(() => eleccionesIniciales(factura))
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /**
   * HASTA CUÁNDO HAY PARA PAGARLA. Nace con la del XML (FchVenc) y se puede
   * corregir: el proveedor que da 30 días a veces la manda en blanco.
   */
  const [vence, setVence] = useState(factura.fechaVencimiento ?? '')
  /** La nota de crédito: si la mercadería volvió al proveedor. Nace con lo que dice su referencia. */
  const nota = factura.tipoDte === 61 ? (factura.notaDeCredito ?? null) : null
  const [devuelve, setDevuelve] = useState(nota?.devuelveMercaderia ?? true)

  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos])
  const impide = loQueImpideConfirmar(factura, elecciones)
  /** Lo que la factura cobra aparte que no es impuesto a las bebidas. */
  const otrosSinIla =
    factura.totales.otrosImpuestos - (factura.ilaPorCodigo ?? []).reduce((suma, i) => suma + i.monto, 0)
  /** La que no se puede cargar se muestra para leer, sin nada que elegir. */
  const soloLectura = factura.impedimento !== null
  const proveedorNuevo = factura.proveedor === null && !proveedorYaAgregado && !soloLectura

  function cambiar(numero: number, cambios: Partial<Eleccion>) {
    setElecciones((actuales) => ({ ...actuales, [numero]: { ...actuales[numero], ...cambios } }))
  }

  async function confirmar() {
    setCargando(true)
    setError(null)
    try {
      const { id, productosConIlaNuevo, rebajadoDeLaFactura, total } = await comprasApi.cargarXml({
        archivo,
        tipoDte: factura.tipoDte,
        folio: factura.folio,
        rutEmisor: factura.emisor.rut,
        renglones: renglonesParaCargar(factura, elecciones),
        // Solo si se cambió: lo que trae el XML ya lo guarda el servidor.
        ...(vence !== '' && vence !== (factura.fechaVencimiento ?? '') ? { fechaVencimiento: vence } : {}),
        ...(factura.tipoDte === 61 ? { devuelveMercaderia: devuelve } : {}),
      })
      // LA NOTA DE CRÉDITO NO METE MERCADERÍA: no hay acuse. Se dice qué rebajó.
      if (factura.tipoDte === 61) {
        toast(
          rebajadoDeLaFactura === undefined || rebajadoDeLaFactura === 0
            ? `Nota de crédito N° ${factura.folio} anotada. No había deuda que rebajar: lo de la nota te lo tiene que devolver o descontar el proveedor.`
            : rebajadoDeLaFactura < total
              ? `Nota de crédito N° ${factura.folio} anotada: la factura quedó pagada y sobran ${clp(total - rebajadoDeLaFactura)} a tu favor.`
              : `Nota de crédito N° ${factura.folio} anotada: la deuda de la factura bajó ${clp(rebajadoDeLaFactura)}.`,
        )
        onCargada(null)
        return
      }
      // SE MIRA, NO SE SUPONE: la factura ya quedó, falta saber si la
      // mercadería está.
      const acuse = await comprasApi.recepcion(id).catch(() => null)
      // Lo que se aprendió para el catálogo, dicho: si no, la ficha cambia sin
      // que nadie sepa por qué.
      const fichas = productosConIlaNuevo?.length ?? 0
      const conIla =
        fichas === 0
          ? ''
          : fichas === 1
            ? ' Se guardó el impuesto a las bebidas en la ficha de 1 producto.'
            : ` Se guardó el impuesto a las bebidas en la ficha de ${fichas} productos.`
      toast(
        (acuse === null
          ? `Compra anotada: factura N° ${factura.folio}.`
          : `Compra anotada: factura N° ${factura.folio}. Entraron al stock ${acuse.resumen.entraron} de ${acuse.resumen.lineas} renglones.`) +
          conIla,
      )
      onCargada(acuse)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo anotar la compra')
    } finally {
      setCargando(false)
    }
  }

  /**
   * Lo que se ajusta de un renglón además del producto: en qué caja viene, si
   * no es mercadería, el impuesto a las bebidas y los avisos. Lo usan la lista
   * del XML y los pares de la foto.
   */
  function extrasDelRenglon(r: FacturaLeida['renglones'][number], conOmitir: boolean) {
    const e = elecciones[r.numero]
    const producto = e?.productoId ? porId.get(e.productoId) : undefined
    const caja = producto === undefined ? null : textoDeLaCaja(producto)
    // Las cajas en que se compra este producto (y la que propuso el
    // servidor por su código, aunque no esté marcada para comprar).
    const cajas =
      producto === undefined
        ? []
        : presentacionesDe(producto).filter((pr) => pr.paraComprar || pr.id === e?.presentacionId)
    const aviso = avisoDeCaja(e, producto)
    const ila = soloLectura ? null : propuestaDeIla(r, e, producto)
    // Sin nada que mostrar no va la fila: en los pares de la foto dejaba un hueco.
    const hayCaja = !e?.omitir && (cajas.length > 0 || caja !== null || e?.enBultos === true)
    return (
      <>
              {!soloLectura && (hayCaja || conOmitir) && (
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gris">
                  {/* EN QUÉ CAJA VIENE, cuando el producto tiene presentaciones:
                      la de 24 o la de 12, y el servidor convierte con esa. */}
                  {!e?.omitir && cajas.length > 0 && (
                    <label className="flex items-center gap-2">
                      <span>Viene en</span>
                      <select
                        value={e?.presentacionId || (e?.enBultos ? EN_LA_DE_SIEMPRE : '')}
                        onChange={(ev) => {
                          const v = ev.target.value
                          cambiar(r.numero, {
                            presentacionId: v === EN_LA_DE_SIEMPRE ? '' : v,
                            enBultos: v !== '',
                          })
                        }}
                        className="min-h-11 rounded-lg border border-linea bg-white px-2 text-sm text-tinta"
                      >
                        <option value="">unidades sueltas</option>
                        {/* La propuesta dijo "en cajas" sin decir cuál (vino el
                            código de la caja del proveedor): la de compra de siempre. */}
                        {e?.enBultos && !e.presentacionId && (
                          <option value={EN_LA_DE_SIEMPRE}>{caja ?? 'cajas'}</option>
                        )}
                        {cajas.map((pr) => (
                          <option key={pr.id} value={pr.id}>
                            {pr.nombre} (trae {String(pr.equivalencia).replace('.', ',')})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!e?.omitir && cajas.length === 0 && (caja !== null || e?.enBultos) && (
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={e?.enBultos ?? false}
                        onChange={(ev) => cambiar(r.numero, { enBultos: ev.target.checked })}
                      />
                      <span>Viene en cajas{caja !== null ? ` (${caja})` : ''}</span>
                    </label>
                  )}
                  {conOmitir && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={e?.omitir ?? false}
                      onChange={(ev) => cambiar(r.numero, { omitir: ev.target.checked })}
                    />
                    <span>No es mercadería (flete, servicio)</span>
                  </label>
                  )}
                </div>
              )}
              {aviso !== null && <div className="mt-1 text-xs text-alerta">{aviso}</div>}
              {/* EL CATÁLOGO SE COMPLETA CON LAS COMPRAS. La factura del
                  proveedor trae el código del impuesto a las bebidas; si la
                  ficha no lo tiene, se guarda al anotar la compra (marcado por
                  defecto, se puede desmarcar). Así nadie tiene que revisar dos
                  mil productos a mano, y la compra a mano lo suma sola. */}
              {ila?.tipo === 'guardar' && (
                <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-lg border border-linea bg-bgsoft px-3 py-2 text-xs">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={e?.guardarIla ?? false}
                    onChange={(ev) => cambiar(r.numero, { guardarIla: ev.target.checked })}
                  />
                  <span>
                    {ila.texto}
                    <span className="block text-gris">Se guarda al anotar la compra.</span>
                  </span>
                </label>
              )}
              {ila?.tipo === 'distinto' && <div className="mt-1 text-xs text-alerta">{ila.texto}</div>}
      </>
    )
  }

  /** Un renglón con lo que se elige de él. */
  function renglon(r: FacturaLeida['renglones'][number]) {
          const e = elecciones[r.numero]
          const reconocido = e?.productoId === r.propuesta?.productoId ? comoSeReconocio(r.propuesta?.por) : null
          return (
            <li key={r.numero} className={`px-4 py-3 ${e?.omitir ? 'bg-bgsoft' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className={`font-medium ${e?.omitir ? 'text-gris line-through' : ''}`}>{r.nombre}</div>
                  <div className="text-xs text-gris">
                    {r.cantidad.toLocaleString('es-CL')} {r.unidad ?? ''} · {clp(r.precioUnitario)} neto c/u
                    {r.impuestoAdicional > 0 && ` · más ${clp(r.impuestoAdicional)} de impuesto a las bebidas`}
                    {r.exento && ' · exento'}
                    {r.codigo !== null && ` · código ${r.codigo}`}
                  </div>
                </div>
                <div className="shrink-0 font-mono text-sm tabular-nums">{clp(r.montoNeto)}</div>
              </div>

              {!soloLectura && !e?.omitir && (
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <SelectorDeProducto
                      productos={productos}
                      value={e?.productoId ?? ''}
                      onChange={(productoId) => cambiar(r.numero, { productoId, presentacionId: '' })}
                      etiqueta={`Cuál de tus productos es ${r.nombre}`}
                      placeholder="Cuál de tus productos es"
                      detalle={(p) => p.unidad}
                    />
                  </div>
                  {reconocido !== null && <Badge tone={reconocido.tono}>{reconocido.texto}</Badge>}
                </div>
              )}

              {extrasDelRenglon(r, true)}
            </li>
          )
  }

  return (
    <ConLaFoto fotoId={fotoId} total={factura.totales.total} renglones={factura.renglones.length}>
    <div className="space-y-4">

      <div>
        <div className="text-xs text-gris">
          {factura.nombreDocumento} N° {factura.folio} · {fecha(factura.fecha)}
        </div>
        {nota !== null && (
          <div className="mt-2 rounded-lg border border-linea bg-bgsoft px-3 py-2 text-sm">
            <div>
              {nota.folioDeLaFactura === null
                ? 'La nota no dice qué factura corrige.'
                : nota.facturaId === null
                  ? `Corrige la factura N° ${nota.folioDeLaFactura}, que no tienes cargada: se anota igual, sin deuda que rebajar.`
                  : `Corrige la factura N° ${nota.folioDeLaFactura}${
                      nota.saldoDeLaFactura !== null && nota.saldoDeLaFactura > 0
                        ? `, de la que debes ${clp(nota.saldoDeLaFactura)}: se descuenta de ahí.`
                        : ', que ya está pagada: lo de la nota te lo tiene que devolver o descontar el proveedor.'
                    }`}
              {nota.razon && <span className="text-gris"> ({nota.razon})</span>}
            </div>
            <label className="mt-1 flex items-center gap-2">
              <input type="checkbox" checked={devuelve} onChange={(e) => setDevuelve(e.target.checked)} />
              Le devolví la mercadería al proveedor: sale del stock
            </label>
          </div>
        )}
        {factura.tipoDte !== 61 && (
        <label className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gris">
          <span>Vence el</span>
          <input
            type="date"
            value={vence}
            onChange={(e) => setVence(e.target.value)}
            className="rounded-lg border border-linea px-2 py-1 text-sm text-tinta outline-none focus:border-acento"
          />
          {factura.fechaVencimiento === null && vence === '' && <span>(la factura no lo trae: anótalo si lo sabes)</span>}
        </label>
        )}
        <div className="text-base font-medium">{factura.proveedor?.nombre ?? factura.emisor.razonSocial}</div>
        <div className="text-xs text-gris">
          RUT {factura.emisor.rutFormateado}
          {proveedorNuevo && ' · es un proveedor nuevo: se agrega a tu lista al confirmar'}
        </div>
      </div>

      {factura.impedimento !== null && <ErrorBox message={factura.impedimento.mensaje} />}

      {/* Cada aviso en su cuadro y con el color de su gravedad: juntos en uno
          amarillo, la guía de despacho (que puede sumar el stock dos veces)
          se leía igual que la garantía de los envases, que solo informa. */}
      {factura.advertencias.length > 0 && (
        <ul className="space-y-2 text-sm">
          {avisosDeFactura(factura.avisos ?? factura.advertencias).map((a, i) => (
            <li key={`${i}-${a.texto}`} className={`rounded-lg border px-4 py-2.5 ${COLOR_DEL_AVISO[a.gravedad]}`}>
              {a.texto}
            </li>
          ))}
        </ul>
      )}

      {fotoId === undefined ? (
        <ul className="divide-y divide-linea rounded-lg border border-linea">{factura.renglones.map(renglon)}</ul>
      ) : (
        <ParesDeLaFoto
          renglones={factura.renglones}
          elecciones={elecciones}
          productos={productos}
          soloLectura={soloLectura}
          onCambiar={cambiar}
          onProductoCreado={onProductosCambiaron}
          extras={(r) => extrasDelRenglon(r, false)}
        />
      )}

      <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
        <dt className="text-gris">Neto</dt>
        <dd className="text-right font-mono tabular-nums">{clp(factura.totales.neto)}</dd>
        <dt className="text-gris">IVA</dt>
        <dd className="text-right font-mono tabular-nums">{clp(factura.totales.iva)}</dd>
        {/* El impuesto a las bebidas con su nombre, uno por código, como en el
            papel. Lo que quede (una retención, otro impuesto) va como "Otros". */}
        {(factura.ilaPorCodigo ?? []).map((i) =>
          esCodigoIla(i.codigo) ? (
            <Fragment key={i.codigo}>
              <dt className="text-gris">
                Impuesto a las bebidas
                <span className="block text-xs text-grisclaro">{rotuloIla(i.codigo)}</span>
              </dt>
              <dd className="text-right font-mono tabular-nums">{clp(i.monto)}</dd>
            </Fragment>
          ) : null,
        )}
        {otrosSinIla !== 0 && (
          <>
            <dt className="text-gris">Otros impuestos</dt>
            <dd className="text-right font-mono tabular-nums">{clp(otrosSinIla)}</dd>
          </>
        )}
        <dt className="font-medium">Total</dt>
        <dd className="text-right font-mono font-medium tabular-nums">{clp(factura.totales.total)}</dd>
      </dl>

      {error !== null && <ErrorBox message={error} />}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {/* Lo que impide cargarla ya está arriba en rojo: acá se repetiría. */}
        {impide !== null && !soloLectura && <div className="text-sm text-gris sm:mr-auto">{impide}</div>}
        <Button variant="ghost" onClick={onSaltar} disabled={cargando}>
          {hayMas ? 'Saltar esta' : factura.impedimento !== null ? 'Cerrar' : 'Ahora no'}
        </Button>
        {factura.impedimento === null && (
          <Button onClick={() => void confirmar()} disabled={impide !== null || cargando}>
            {cargando ? 'Anotando' : 'Anotar compra'}
          </Button>
        )}
      </div>
    </div>
    </ConLaFoto>
  )
}

/**
 * LA FACTURA LEÍDA DE UNA FOTO, CON LA FOTO AL LADO. En pantalla ancha la foto
 * queda fija a la derecha mientras se revisan los productos: antes había que
 * abrirla arriba y subir y bajar para comparar. En el celular se abre a mano.
 */
function ConLaFoto({
  fotoId,
  total,
  renglones,
  children,
}: {
  fotoId: string | undefined
  total: number
  renglones: number
  children: ReactNode
}) {
  const [ancha] = useState(() => window.matchMedia?.('(min-width: 1024px)').matches ?? false)
  if (fotoId === undefined) return <>{children}</>
  if (!ancha) {
    return (
      <div className="space-y-4">
        <ResumenDeLaFoto fotoId={fotoId} total={total} renglones={renglones} />
        {children}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,26rem)] gap-6">
      <div className="min-w-0 space-y-4">
        <ResumenDeLaFoto fotoId={fotoId} total={total} renglones={renglones} alLado />
        {children}
      </div>
      <aside className="sticky top-0 self-start">
        <LaFoto fotoId={fotoId} />
      </aside>
    </div>
  )
}

/** La imagen de la foto. Un clic la agranda para leer la letra chica; otro la achica. */
function LaFoto({ fotoId }: { fotoId: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [cerca, setCerca] = useState(false)

  useEffect(() => {
    let vigente = true
    let creada: string | null = null
    void comprasApi.imagenDeLaFoto(fotoId).then((u) => {
      if (vigente) {
        creada = u
        setUrl(u)
      } else if (u !== null) URL.revokeObjectURL(u)
    })
    return () => {
      vigente = false
      if (creada !== null) URL.revokeObjectURL(creada)
    }
  }, [fotoId])

  if (url === null) {
    return (
      <div className="rounded-lg border border-linea bg-bgsoft p-3">
        <Loading label="Abriendo la foto" />
      </div>
    )
  }
  return (
    <div className="space-y-1">
      <div className="max-h-[calc(100dvh-10rem)] overflow-auto rounded-lg border border-linea bg-bgsoft p-2">
        <button
          type="button"
          onClick={() => setCerca((c) => !c)}
          className={`block ${cerca ? 'w-[220%] max-w-none cursor-zoom-out' : 'w-full cursor-zoom-in'}`}
          aria-label={cerca ? 'Achicar la foto' : 'Agrandar la foto'}
        >
          <img src={url} alt="La foto de la factura" className="w-full" />
        </button>
      </div>
      <div className="text-center text-xs text-gris">{cerca ? 'Clic para achicarla' : 'Clic para agrandarla'}</div>
    </div>
  )
}

/**
 * ARRIBA DE LA FACTURA QUE LLEGÓ POR FOTO: el total y que las sumas del papel
 * cuadraron (si no, no estaría acá), con la foto a mano para comparar.
 */
function ResumenDeLaFoto({
  fotoId,
  total,
  renglones,
  alLado = false,
}: {
  fotoId: string
  total: number
  renglones: number
  /** La foto ya está a la derecha: no hace falta el botón. */
  alLado?: boolean
}) {
  const [viendo, setViendo] = useState(false)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-linea px-4 py-3">
        <div>
          <div className="font-mono text-xl font-medium tabular-nums">{clp(total)}</div>
          <div className="text-xs text-gris">
            {renglones === 1 ? '1 renglón' : `${renglones} renglones`} leídos de la foto
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="green">Las sumas cuadran</Badge>
          {!alLado && (
            <Button variant="ghost" onClick={() => setViendo((v) => !v)}>
              {viendo ? 'Ocultar la foto' : 'Ver la foto'}
            </Button>
          )}
        </div>
      </div>
      {viendo && !alLado && <LaFoto fotoId={fotoId} />}
    </div>
  )
}
