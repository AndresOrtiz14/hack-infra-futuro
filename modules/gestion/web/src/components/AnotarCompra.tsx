import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import {
  comprasApi,
  proveedoresApi,
  type Emparejamiento,
  type FacturaCompra,
  type Proveedor,
  type RecepcionDeFactura,
  type TipoDocumentoCompra,
} from '../api/proveedores'
import { productosApi, type Producto } from '../api/productos'
import { cajaApi, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { useFetch } from '../lib/useFetch'
import { useAvisoAlSalir } from '../lib/aviso-al-salir'
import { hayTecladoFisico } from '../lib/foco-tactil'
import { toast } from '../lib/toast'
import { clp, fecha, hoyLocal } from '../lib/format'
import { comoSePideElPrecio, etiquetaDeDocumento, llevaIvaAparte, totalesDeLaCompraAMano } from '../lib/estado-de-compra'
import { esCodigoIla, rotuloIla, type CodigoIla } from '../lib/impuesto-a-las-bebidas'
import { saldoNegativoTrasPagar } from '../lib/cuenta-sugerida'
import { rotuloDeCuenta } from '../lib/rotulo-de-cuenta'
import {
  buscadorDelSelector,
  elQueEligeElEnter,
  loQueSeVeAlElegir,
  ordenadosPorNombre,
} from '../lib/selector-de-producto'
import {
  agregarLlegada,
  articulosParaRegistrar,
  cambiarEnUna,
  cambiosDeComoViene,
  comoVieneDelRenglon,
  faltaParaCrearElProveedor,
  lineaDelRenglon,
  loQueFaltaParaAnotar,
  loQueLlega,
  opcionesConElRecordado,
  opcionesDeComoViene,
  preguntaPorPreciosRaros,
  productoRecordado,
  proveedorAlAbrir,
  seCuentaDeAUno,
  sePuedeRestarUna,
  subtotalDelRenglon,
  type RenglonDeCompra,
} from '../lib/renglones-de-compra'
import {
  avisoAlAnotar,
  cuentasParaPagarAlAnotar,
  textoDelVencimiento,
  vencimientoPorDefecto,
  type FormaDePagoAlAnotar,
} from '../lib/pagar-al-anotar'
import { useConfirmar } from './Confirmar'
import { normalizarRut } from '../lib/rut'
import { Button, CampoCantidad, CampoPesos, CampoRut, ErrorBox, Field, Input, Modal, Select } from './ui'

/** El pago que no se pudo anotar al terminar, para reintentarlo con la misma clave. */
export interface PagoQueFalta {
  facturaId: string
  etiqueta: string
  total: number
  cuentaId: string
  medioPago: 'efectivo' | 'transferencia'
  /** La identidad de ESTE pago: reintentarlo con ella no paga dos veces. */
  clave: string
  motivo: string
}

/** Cómo terminó la compra, para que la lista muestre lo que quedó pendiente. */
export interface CompraAnotada {
  /** El acuse, solo si algo NO entró al stock. */
  recepcion: RecepcionDeFactura | null
  faltaPagar: PagoQueFalta | null
}

const PAPELES: Array<{ valor: TipoDocumentoCompra; texto: string }> = [
  { valor: 'factura', texto: 'Factura' },
  { valor: 'boleta', texto: 'Boleta' },
  { valor: 'sin_documento', texto: 'Sin documento' },
  { valor: 'nota_credito', texto: 'Nota de crédito' },
]

const FORMAS_DE_PAGO: Array<{ valor: FormaDePagoAlAnotar; texto: string }> = [
  { valor: 'debo', texto: 'La debo' },
  { valor: 'efectivo', texto: 'Efectivo' },
  { valor: 'transferencia', texto: 'Transferencia' },
]

/**
 * LLEGÓ MERCADERÍA: ANOTAR LA COMPRA ESCANEANDO, COMO EN VENDER.
 *
 * Era un cuadro donde cada renglón era una tarjeta alta (producto, cantidad,
 * precio, se tiró, cómo viene en la factura, presentación) y cada renglón se
 * agregaba a mano. Con la caja abierta en el mesón eso son veinte vueltas.
 * Ahora es una pantalla entera dentro de Compras: a la izquierda el campo
 * grande donde se pasa el lector y los renglones de una línea; a la derecha
 * (abajo en el celular) el papel, los totales y si ya se pagó.
 *
 * Pantalla y no cuadro: dos columnas y renglones de una fila no caben en los
 * 896 px del cuadro más ancho, y en el celular un cuadro largo con el teclado
 * abierto deja ver dos renglones. Salir con lo escaneado pregunta, igual que
 * el cuadro.
 *
 * Lo que se decide (cuándo dos lecturas son el mismo renglón, con qué caja
 * nace, cuánto suma, qué se manda) vive en `lib/renglones-de-compra` y
 * `lib/pagar-al-anotar`, que es lo que está probado.
 */
/** El valor del campo Proveedor que abre "Crear proveedor": no es el id de nadie. */
const CREAR_PROVEEDOR = '__crear__'

export function AnotarCompra({
  proveedores: delNegocio,
  proveedorConocido,
  onVolver,
  onAnotada,
  onSubirXml,
  leyendoXml,
}: {
  proveedores: Proveedor[]
  /** El proveedor que ya se sabe (se abrió mirando sus compras): viene elegido. Si no, el campo viene vacío. */
  proveedorConocido?: string
  onVolver: () => void
  onAnotada: (resultado: CompraAnotada) => void
  /** Deja esta pantalla y abre el selector de archivos XML. */
  onSubirXml: () => void
  leyendoXml: boolean
}) {
  const { confirmar, dialogo } = useConfirmar()
  /** Los que se crearon acá mismo (#117), además de los que ya tenía el negocio. */
  const [creados, setCreados] = useState<Proveedor[]>([])
  const proveedores = useMemo(() => [...delNegocio, ...creados], [delNegocio, creados])
  const [creandoProveedor, setCreandoProveedor] = useState<{ nombre: string; rut: string; guardando: boolean; error: string | null } | null>(
    () => (delNegocio.length === 0 ? { nombre: '', rut: '', guardando: false, error: null } : null),
  )
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const productos = useMemo(() => productosQ.data ?? [], [productosQ.data])
  // Vacío salvo que ya se sepa de quién es: el primero de la lista dejaba la
  // deuda a nombre de otro proveedor si nadie miraba el campo.
  const [proveedorId, setProveedorId] = useState(() => proveedorAlAbrir({ proveedores, conocido: proveedorConocido }))
  const [numeroDocumento, setNumeroDocumento] = useState('')
  const [tipoDocumento, setTipoDocumento] = useState<TipoDocumentoCompra>('factura')
  const [fechaDoc, setFechaDoc] = useState(hoyLocal())
  const [renglones, setRenglones] = useState<RenglonDeCompra[]>([])
  /**
   * Espejo de `renglones` para las lecturas que llegan seguidas sin un render
   * entre medio (las que esperaban que cargaran los productos): cada una suma
   * sobre la anterior y no sobre la foto vieja.
   */
  const renglonesRef = useRef(renglones)
  renglonesRef.current = renglones
  /** El último que se escaneó (o el que sumó uno): se pinta como "Recién escaneado". */
  const [destacado, setDestacado] = useState<string | null>(null)
  /** Los renglones con "Más" abierto: lo que se tiró y cómo viene en la factura. */
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set())
  const siguienteId = useRef(0)
  const campoRef = useRef<HTMLInputElement>(null)
  /**
   * EL IMPUESTO A LAS BEBIDAS CORREGIDO A MANO, por código. El proveedor lo
   * redondea a su manera y a veces difiere en un peso: gana lo que dice el
   * papel. Un código que está acá muestra el campo para escribirlo.
   */
  const [correccionesIla, setCorreccionesIla] = useState<Partial<Record<CodigoIla, string>>>({})
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  /**
   * LA NOTA DE CRÉDITO: a qué factura corrige y si se devolvió la mercadería.
   * Las facturas que se ofrecen son las vigentes de ese proveedor.
   */
  const esNota = tipoDocumento === 'nota_credito'
  const [facturaReferenciaId, setFacturaReferenciaId] = useState('')
  const [devuelveMercaderia, setDevuelveMercaderia] = useState(true)
  const facturasDelProveedorQ = useFetch<FacturaCompra[]>(
    () => (esNota && proveedorId !== '' ? comprasApi.facturas(proveedorId) : Promise.resolve([])),
    [esNota, proveedorId],
  )
  const facturasParaCorregir = (facturasDelProveedorQ.data ?? []).filter(
    (f) => (f.tipoDocumento === 'factura' || f.tipoDocumento === 'factura_exenta') && f.estado !== 'anulada',
  )

  /**
   * LO QUE EL SISTEMA YA APRENDIÓ DE ESTE PROVEEDOR.
   *
   * Se pide entero al elegir el proveedor y no de a un renglón: veinte viajes
   * al servidor mientras alguien escanea harían que la propuesta llegara
   * siempre tarde. Un proveedor no tiene miles de artículos distintos. Sirve
   * dos veces: lo escrito como dice su factura encuentra el producto, y el
   * renglón nace en la caja en que este proveedor lo trae.
   */
  const memoriaQ = useFetch<Emparejamiento[]>(
    () => (proveedorId === '' ? Promise.resolve([]) : comprasApi.emparejamientos(proveedorId)),
    [proveedorId],
  )
  const memoria = useMemo(() => memoriaQ.data ?? [], [memoriaQ.data])

  // ---------- ¿La pagaste? ----------
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const [forma, setForma] = useState<FormaDePagoAlAnotar>('debo')
  const [cuentaElegidaId, setCuentaElegidaId] = useState('')
  /** La identidad del pago mientras esta pantalla siga abierta: el reintento no paga dos veces. */
  const [claveDelPago] = useState(() => nuevaClaveDeIntento('abono'))
  /**
   * LA IDENTIDAD DE ESTA COMPRA mientras la pantalla siga abierta. La compra de
   * la feria no trae número, y sin esto el reintento por señal cortada la
   * cargaba dos veces: el stock doble y la deuda doble.
   */
  const [claveDeLaCompra] = useState(() => nuevaClaveDeIntento('compra'))
  const { opciones: cuentasDelMedio, sugerida } = cuentasParaPagarAlAnotar(cuentasQ.data ?? [], destinosQ.data, forma)
  // Mientras la persona no elija, la cuenta sigue al medio: el efectivo a la
  // Caja, la transferencia al Banco. Lo elegido para otro medio no sirve.
  const cuentaPago =
    cuentasDelMedio.find((c) => c.id === cuentaElegidaId) ?? sugerida ?? null
  /**
   * CUÁNDO VENCE LA QUE SE DEBE. `null` = la de siempre, treinta días desde la
   * fecha del papel (y sigue a la fecha si se cambia). '' = sin fecha.
   */
  const [venceElegido, setVenceElegido] = useState<string | null>(null)
  const [cambiandoVence, setCambiandoVence] = useState(false)
  const vence = venceElegido ?? vencimientoPorDefecto(fechaDoc)

  /** Lo corregido a mano, en número. Un campo vacío no corrige nada. */
  const correccionesEnPesos = useMemo(() => {
    const enPesos: Partial<Record<CodigoIla, number>> = {}
    for (const [codigo, texto] of Object.entries(correccionesIla)) {
      const monto = Number((texto ?? '').replace(',', '.'))
      if (esCodigoIla(codigo) && texto !== undefined && texto.trim() !== '' && Number.isFinite(monto)) {
        enPesos[codigo] = monto
      }
    }
    return enPesos
  }, [correccionesIla])

  // La misma cuenta que hace el servidor: neto, IVA por renglón y el impuesto
  // a las bebidas aparte, por código. Sin factura no hay IVA ni impuesto aparte.
  const totales = useMemo(
    () => totalesDeLaCompraAMano(renglones, tipoDocumento, correccionesEnPesos),
    [renglones, tipoDocumento, correccionesEnPesos],
  )
  const precio = comoSePideElPrecio(tipoDocumento)

  const faltaDelPapel = loQueFaltaParaAnotar({
    proveedorId,
    tipoDocumento,
    numeroDocumento,
    fechaDelPapel: fechaDoc,
    facturaReferenciaId,
    renglones,
  })
  const faltaDelPago =
    esNota || forma === 'debo' || cuentaPago !== null
      ? null
      : cuentasQ.error !== null
        ? 'Para pagarla acá necesitas poder ver las cuentas de Caja. Elige La debo y que la pague quien tenga ese permiso.'
        : cuentasQ.data === null
          ? 'Cargando tus cuentas.'
          : forma === 'efectivo'
            ? 'No tienes una caja activa desde la que pagar. Elige La debo o créala en Caja.'
            : 'No tienes una cuenta de banco activa desde la que transferir. Elige La debo o créala en Caja.'
  const loQueFalta = faltaDelPapel ?? faltaDelPago
  const quedaEn = forma === 'debo' || esNota ? null : saldoNegativoTrasPagar(cuentaPago, totales.total)

  // Escanear algo cuenta como escribir: salir del menú pregunta.
  const alSalir = useAvisoAlSalir(renglones.length > 0 && !guardando)

  function productoDe(id: string): Producto | undefined {
    return productos.find((p) => p.id === id)
  }

  function cambiar(id: string, cambios: Partial<RenglonDeCompra>) {
    setRenglones((previos) => previos.map((r) => (r.id === id ? { ...r, ...cambios } : r)))
  }

  function quitar(id: string) {
    setRenglones((previos) => previos.filter((r) => r.id !== id))
    if (destacado === id) setDestacado(null)
  }

  /** Lo que se escaneó (o se eligió de la lista) entra como renglón, arriba. */
  function llego(producto: Producto, consulta: string) {
    const llegada = loQueLlega({ producto, consulta, memoria })
    siguienteId.current += 1
    const r = agregarLlegada(renglonesRef.current, llegada, producto, `r${siguienteId.current}`, tipoDocumento)
    renglonesRef.current = r.renglones
    setRenglones(r.renglones)
    setDestacado(r.destacado)
  }

  /** "Anotar compra" sin proveedores no andaba: se crea ahí mismo (#117). */
  async function crearProveedor() {
    if (creandoProveedor === null) return
    const falta = faltaParaCrearElProveedor(creandoProveedor.nombre, creandoProveedor.rut)
    if (falta !== null) {
      setCreandoProveedor({ ...creandoProveedor, error: falta })
      return
    }
    setCreandoProveedor({ ...creandoProveedor, guardando: true, error: null })
    const nombre = creandoProveedor.nombre.trim()
    const rut = creandoProveedor.rut.trim() === '' ? null : normalizarRut(creandoProveedor.rut)
    try {
      const { id } = await proveedoresApi.crear({ nombre, rut })
      setCreados((antes) => [...antes, { id, nombre, rut, activo: true, telefono: null, email: null, notas: null }])
      setProveedorId(id)
      setCreandoProveedor(null)
      toast(`${nombre} quedó en tus proveedores`)
    } catch (e) {
      setCreandoProveedor((c) =>
        c === null ? c : { ...c, guardando: false, error: e instanceof Error ? e.message : 'No se pudo crear el proveedor.' },
      )
    }
  }

  async function volver() {
    if (renglones.length > 0) {
      const sigue = await confirmar({
        titulo: 'Salir sin anotar',
        texto:
          renglones.length === 1
            ? 'Escaneaste 1 producto y la compra no está anotada. Si sales, se pierde.'
            : `Escaneaste ${renglones.length} productos y la compra no está anotada. Si sales, se pierden.`,
        boton: 'Salir sin anotar',
        peligro: true,
      })
      if (!sigue) return
    }
    onVolver()
  }

  async function subirXml() {
    if (renglones.length > 0) {
      const sigue = await confirmar({
        titulo: 'Subir el XML en vez de esto',
        texto: 'Lo que escaneaste no se anota: la compra se arma con lo que dice el XML de la factura.',
        boton: 'Sí, subir el XML',
      })
      if (!sigue) return
    }
    onSubirXml()
  }

  async function guardar() {
    if (loQueFalta !== null) return
    // UN CERO DE MÁS O DE MENOS: se pregunta una vez, con todas las líneas
    // raras, y lo fácil (Enter incluido) es volver a revisarlas.
    const raros = preguntaPorPreciosRaros(renglones, productoDe, tipoDocumento)
    if (raros !== null) {
      const sigue = await confirmar({
        titulo: 'Revisa estos precios',
        texto: raros,
        boton: 'Anotar igual',
        cancelar: 'Revisar',
        volverEsLoSeguro: true,
      })
      if (!sigue) return
    }
    setGuardando(true)
    setError(null)
    try {
      const correcciones = totales.ila.filter((i) => i.corregido).map((i) => ({ codigo: i.codigo, monto: i.monto }))
      const registrada = await comprasApi.registrar({
        proveedorId,
        // El input date da "2026-08-01"; el backend espera una fecha completa.
        fecha: new Date(`${fechaDoc}T12:00:00`).toISOString(),
        numeroDocumento: numeroDocumento.trim() === '' ? undefined : numeroDocumento.trim(),
        tipoDocumento,
        items: articulosParaRegistrar(renglones, productos, tipoDocumento),
        ...(correcciones.length > 0 ? { correccionesIla: correcciones } : {}),
        // La pagada no vence: el vencimiento es de lo que se debe.
        ...(!esNota && forma === 'debo' && vence !== '' ? { fechaVencimiento: vence } : {}),
        ...(esNota ? { facturaReferenciaId, devuelveMercaderia } : {}),
      }, claveDeLaCompra)
      const id = registrada.id
      const total = registrada.total ?? totales.total

      // LA NOTA NO METE MERCADERÍA: no hay acuse que mirar. Se dice qué rebajó.
      if (esNota) {
        const rebajado = registrada.rebajadoDeLaFactura
        toast(
          rebajado === undefined
            ? 'Nota de crédito anotada.'
            : rebajado >= total
              ? `Nota de crédito anotada: la deuda de esa factura bajó ${clp(rebajado)}.`
              : rebajado > 0
                ? `Nota de crédito anotada: la factura quedó pagada. Los ${clp(total - rebajado)} restantes te los tiene que devolver o descontar el proveedor.`
                : `Nota de crédito anotada. Esa factura ya estaba pagada: los ${clp(total)} te los tiene que devolver o descontar el proveedor.`,
        )
        onAnotada({ recepcion: null, faltaPagar: null })
        return
      }

      /**
       * EL PAGO, DESPUÉS Y POR SEPARADO. La compra ya quedó anotada y la deuda
       * es real: si el pago falla, NO se deshace nada ni se vuelve a mandar la
       * compra. Se dice que falta pagarla y se ofrece reintentarlo con la misma
       * clave, que el servidor reconoce: el reintento no paga dos veces.
       *
       * Va como abono por el total, que es lo que lleva clave; un abono que
       * llega a cero deja la compra pagada, igual que "Pagar".
       */
      let pago: { ok: true; total: number } | { ok: false; motivo: string } | null = null
      const medioPago = forma === 'debo' ? null : forma
      if (medioPago !== null && cuentaPago !== null && total > 0) {
        try {
          await comprasApi.abonar(id, { cuentaId: cuentaPago.id, medioPago, monto: total, claveIdempotencia: claveDelPago })
          pago = { ok: true, total }
        } catch (e) {
          pago = { ok: false, motivo: e instanceof Error ? e.message : 'no se pudo conectar' }
        }
      }

      // SE MIRA, NO SE SUPONE. La factura ya quedó registrada y la deuda con el
      // proveedor es real pase lo que pase con el inventario; lo que falta
      // saber es si la mercadería está.
      const acuse = await comprasApi.recepcion(id).catch(() => null)
      const aviso = avisoAlAnotar({ acuse: acuse?.resumen ?? null, forma, pago })
      toast(aviso.texto, aviso.tono)
      onAnotada({
        // Si algo quedó afuera, el acuse tiene que aparecer mientras todavía
        // hay alguien mirando, no en un reporte que nadie abre.
        recepcion: acuse !== null && acuse.resumen.pendientes > 0 ? acuse : null,
        faltaPagar:
          pago !== null && !pago.ok && medioPago !== null && cuentaPago !== null
            ? {
                facturaId: id,
                etiqueta: etiquetaDeDocumento({ numeroDocumento: numeroDocumento.trim() || null, tipoDocumento }),
                total,
                cuentaId: cuentaPago.id,
                medioPago,
                clave: claveDelPago,
                motivo: pago.motivo,
              }
            : null,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo anotar la compra')
    } finally {
      setGuardando(false)
    }
  }

  const sinProductos = productosQ.data !== null && productos.length === 0

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void volver()}
            aria-label="Volver a Compras"
            title="Volver a Compras"
            className="grid h-11 w-11 place-items-center rounded-lg border border-linea bg-white text-lg text-tinta transition-colors hover:bg-bgsoft"
          >
            ←
          </button>
          <h1 className="text-xl font-semibold tracking-[-0.01em]">
            {esNota ? 'Anotar nota de crédito' : 'Llegó mercadería'}
          </h1>
        </div>
        <Button variant="ghost" onClick={() => void subirXml()} disabled={leyendoXml}>
          {leyendoXml ? 'Leyendo' : 'Subir XML de la factura'}
        </Button>
      </div>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* LA COLUMNA DE LO QUE LLEGÓ. */}
        <div className="min-w-0 flex-1 space-y-3">
          <CampoDeLoQueLlego
            campoRef={campoRef}
            productos={productos}
            memoria={memoria}
            cargando={productosQ.loading}
            onLlego={llego}
            etiqueta={esNota ? 'Escanea o escribe el producto de la nota' : 'Escanea o escribe lo que llegó'}
          />
          <p className="text-xs text-gris">
            Escanear dos veces lo mismo suma uno. Si la caja tiene su propio código, el renglón nace como caja; si no,
            elígela en Cómo viene.
          </p>
          {sinProductos && (
            <p className="rounded-lg border border-linea bg-white px-4 py-3 text-sm text-gris">
              Todavía no tienes productos cargados. Cárgalos en Productos para poder anotar lo que llega.
            </p>
          )}

          {renglones.length > 0 && (
            // UN @container: el renglón va en una sola fila cuando la COLUMNA
            // tiene lugar (no la pantalla, que además lleva el menú y el panel),
            // y si no, el nombre arriba y los campos abajo.
            <div className="@container overflow-hidden rounded-2xl border border-linea bg-white">
              {/* Los nombres de las columnas una vez arriba, cuando el renglón
                  va en una fila. Si no, cada campo dice qué es en su ejemplo. */}
              <div className="hidden items-center gap-2 border-b border-linea bg-bgsoft/70 px-4 py-2 text-xs font-medium text-grisclaro @[48rem]:flex">
                <span className="min-w-0 flex-1">Producto</span>
                <span className="w-32">Cómo viene</span>
                <span className="w-[132px] text-center">Cuántos</span>
                <span className="w-[104px] text-right">{precio.etiqueta}</span>
                <span className="w-[88px] text-right">Subtotal</span>
                <span className="w-[92px]" />
              </div>
              <ul className="divide-y divide-linea">
                {renglones.map((r) => {
                  const producto = productoDe(r.productoId)
                  if (producto === undefined) return null
                  return (
                    <RenglonEscaneado
                      key={r.id}
                      renglon={r}
                      producto={producto}
                      tipoDocumento={tipoDocumento}
                      esNota={esNota}
                      destacado={r.id === destacado}
                      abierto={abiertos.has(r.id)}
                      onAbrir={() =>
                        setAbiertos((a) => {
                          const otro = new Set(a)
                          if (otro.has(r.id)) otro.delete(r.id)
                          else otro.add(r.id)
                          return otro
                        })
                      }
                      onCambiar={(cambios) => cambiar(r.id, cambios)}
                      onQuitar={() => quitar(r.id)}
                      onListo={() => campoRef.current?.focus()}
                    />
                  )
                })}
              </ul>
            </div>
          )}
          {renglones.length > 0 && !esNota && (
            <p className="text-xs text-grisclaro">
              En Más de cada renglón: lo que se tiró (llegó golpeado, se paga igual y queda como merma) y cómo viene
              escrito en la factura, para que la próxima vez el producto se elija solo.
            </p>
          )}
        </div>

        {/* EL PAPEL Y LA PLATA. A la derecha en pantalla ancha, abajo en el
            celular: primero se escanea, después se cierra. */}
        <div className="w-full shrink-0 space-y-3.5 rounded-2xl border border-linea bg-white p-5 lg:sticky lg:top-4 lg:w-[320px]">
          <Field label="Proveedor">
            {/* Ya escaneó y no eligió a quién le compró: el campo se marca, que
                es ahí donde se mira el que no entiende por qué no anota. */}
            <Select
              value={creandoProveedor !== null ? CREAR_PROVEEDOR : proveedorId}
              onChange={(e) => {
                if (e.target.value === CREAR_PROVEEDOR) {
                  setCreandoProveedor({ nombre: '', rut: '', guardando: false, error: null })
                  return
                }
                setCreandoProveedor(null)
                setProveedorId(e.target.value)
              }}
              aria-invalid={proveedorId === '' && renglones.length > 0}
              // Con anillo y no con borde: el borde gris del campo gana en la hoja de estilos.
              className={proveedorId === '' ? (renglones.length > 0 ? 'text-gris ring-2 ring-error' : 'text-gris') : ''}
            >
              <option value="" disabled>
                Elige el proveedor
              </option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
              <option value={CREAR_PROVEEDOR}>+ Crear proveedor</option>
            </Select>
            {creandoProveedor !== null && (
              <div className="mt-2 space-y-2 rounded-lg border border-linea p-3">
                <p className="text-xs text-gris">
                  {delNegocio.length === 0 ? 'Todavía no tienes proveedores: crea este y sigue anotando.' : 'Crea el proveedor y sigue anotando.'}
                </p>
                <Input
                  aria-label="Nombre del proveedor"
                  placeholder="Nombre del proveedor"
                  value={creandoProveedor.nombre}
                  onChange={(e) => setCreandoProveedor({ ...creandoProveedor, nombre: e.target.value, error: null })}
                />
                <CampoRut
                  aria-label="RUT del proveedor (opcional)"
                  placeholder="RUT (opcional)"
                  value={creandoProveedor.rut}
                  onChange={(rut) => setCreandoProveedor({ ...creandoProveedor, rut, error: null })}
                />
                {creandoProveedor.error !== null && <p className="text-xs font-medium text-error">{creandoProveedor.error}</p>}
                <Button type="button" onClick={() => void crearProveedor()} disabled={creandoProveedor.guardando}>
                  {creandoProveedor.guardando ? 'Creando' : 'Crear proveedor'}
                </Button>
              </div>
            )}
            {proveedorId === '' && renglones.length > 0 && (
              <span className="mt-1 block text-xs font-medium text-error">
                Elige a quién le compraste: la deuda queda a su nombre.
              </span>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            {/* CON QUÉ PAPEL LLEGÓ: manda sobre el IVA y sobre si hay que pedir número. */}
            <Field label="Papel">
              <Select value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value as TipoDocumentoCompra)}>
                {PAPELES.map((p) => (
                  <option key={p.valor} value={p.valor}>
                    {p.texto}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={llevaIvaAparte(tipoDocumento) ? 'Número' : 'Número (opcional)'}>
              {/* El ejemplo sin guion: es el número tal como viene en la
                  factura, y en la pantalla no se usan guiones. */}
              <Input
                value={numeroDocumento}
                onChange={(e) => setNumeroDocumento(e.target.value)}
                placeholder={llevaIvaAparte(tipoDocumento) ? '000123' : tipoDocumento === 'sin_documento' ? 'No tiene' : 'Si trae'}
                disabled={tipoDocumento === 'sin_documento'}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>
          <Field label="Fecha del papel">
            <Input type="date" value={fechaDoc} onChange={(e) => setFechaDoc(e.target.value)} />
          </Field>

          {esNota && (
            <>
              <Field label="Qué factura corrige">
                <Select value={facturaReferenciaId} onChange={(e) => setFacturaReferenciaId(e.target.value)}>
                  <option value="">Elige la factura</option>
                  {facturasParaCorregir.map((f) => (
                    <option key={f.id} value={f.id}>
                      {etiquetaDeDocumento(f)} · {fecha(f.fecha)} · {clp(f.total)}
                      {f.estado === 'pendiente' ? ` · se deben ${clp(f.saldo ?? f.total)}` : ' · pagada'}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="rounded-lg border border-linea bg-bgsoft px-3 py-2 text-sm">
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={devuelveMercaderia}
                    onChange={(e) => setDevuelveMercaderia(e.target.checked)}
                  />
                  Le devolví la mercadería al proveedor: sale del stock
                </label>
                <p className="mt-1 text-xs text-gris">
                  Sin marcar, la nota es una rebaja de precio: el stock queda y el costo baja. En los dos casos se
                  descuenta de lo que le debes por esa factura y resta del IVA crédito del mes.
                </p>
              </div>
            </>
          )}

          {!llevaIvaAparte(tipoDocumento) && (
            <p className="text-xs text-grisclaro">
              Esta compra no da crédito fiscal: no va al libro de compras y lo que pagas es costo entero. Sirve igual
              para el stock y para saber cuánto te deja cada producto.
            </p>
          )}

          <div className="space-y-1.5 border-t border-linea pt-3 text-sm">
            {precio.desglosaIva && (
              <>
                <div className="flex justify-between">
                  <span className="text-gris">Neto</span>
                  <span className="font-mono tabular-nums">{clp(totales.neto)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gris">IVA</span>
                  <span className="font-mono tabular-nums">{clp(totales.iva)}</span>
                </div>
                {/* EL IMPUESTO A LAS BEBIDAS, APARTE, como en el papel: una línea
                    por código. Si no calza con la factura se corrige ahí mismo,
                    porque el proveedor redondea a su manera y gana el papel. */}
                {totales.ila.map((i) => {
                  const corrigiendo = correccionesIla[i.codigo] !== undefined
                  return (
                    <div key={i.codigo} className="py-0.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-gris">
                          Impuesto a las bebidas
                          <span className="block text-xs text-grisclaro">{rotuloIla(i.codigo)}</span>
                        </span>
                        {corrigiendo ? (
                          <div className="w-32">
                            <CampoPesos
                              value={correccionesIla[i.codigo] ?? ''}
                              onChange={(v) => setCorreccionesIla((c) => ({ ...c, [i.codigo]: v }))}
                              aria-label={`Impuesto a las bebidas, ${rotuloIla(i.codigo)}, como dice la factura`}
                            />
                          </div>
                        ) : (
                          <span className="font-mono tabular-nums">{clp(i.monto)}</span>
                        )}
                      </div>
                      <div className="text-right text-xs">
                        {corrigiendo ? (
                          <button
                            type="button"
                            className="min-h-8 text-acento hover:underline"
                            onClick={() =>
                              setCorreccionesIla((c) => {
                                const sinEste = { ...c }
                                delete sinEste[i.codigo]
                                return sinEste
                              })
                            }
                          >
                            Volver a {clp(i.calculado)}, el calculado
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="min-h-8 text-acento hover:underline"
                            onClick={() => setCorreccionesIla((c) => ({ ...c, [i.codigo]: String(i.monto) }))}
                          >
                            No calza con la factura
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </>
            )}
            <div className="flex items-baseline justify-between pt-1 text-2xl font-semibold">
              <span>Total</span>
              <span className="font-mono tabular-nums">{clp(totales.total)}</span>
            </div>
            <p className="text-xs text-gris">{precio.nota}</p>
          </div>

          {!esNota && (
            <div className="space-y-2">
              <span className="block text-xs font-medium text-gris">¿La pagaste?</span>
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="¿La pagaste?">
                {FORMAS_DE_PAGO.map((f) => (
                  <button
                    key={f.valor}
                    type="button"
                    aria-pressed={forma === f.valor}
                    onClick={() => {
                      setForma(f.valor)
                      setCuentaElegidaId('')
                    }}
                    className={`min-h-11 rounded-lg px-1 text-[13px] transition-colors ${
                      forma === f.valor
                        ? 'border-2 border-acento bg-acento/5 font-semibold text-acento'
                        : 'border border-linea bg-white text-tinta hover:bg-bgsoft'
                    }`}
                  >
                    {f.texto}
                  </button>
                ))}
              </div>
              {forma === 'debo' ? (
                <div className="text-sm text-gris">
                  {cambiandoVence ? (
                    <Field label="Hay que pagarla hasta el">
                      <Input type="date" value={vence} onChange={(e) => setVenceElegido(e.target.value)} />
                      <span className="mt-1 block text-xs text-grisclaro">
                        Sin fecha, la compra no aparece en lo que vence esta semana de Proveedores.
                      </span>
                    </Field>
                  ) : (
                    <span>
                      {textoDelVencimiento(vence, hoyLocal())}{' '}
                      <button
                        type="button"
                        className="min-h-8 text-acento underline"
                        onClick={() => setCambiandoVence(true)}
                      >
                        cambiar
                      </button>
                    </span>
                  )}
                </div>
              ) : (
                <>
                  {cuentasDelMedio.length > 1 ? (
                    <Field label={forma === 'efectivo' ? 'Sale de la caja' : 'Sale del banco'}>
                      <Select value={cuentaPago?.id ?? ''} onChange={(e) => setCuentaElegidaId(e.target.value)}>
                        {cuentasDelMedio.map((c) => (
                          <option key={c.id} value={c.id}>
                            {rotuloDeCuenta(c)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ) : (
                    cuentaPago !== null && <p className="text-sm text-gris">Sale de {rotuloDeCuenta(cuentaPago)}.</p>
                  )}
                  {quedaEn !== null && cuentaPago !== null && (
                    <p className="text-sm font-medium text-error">
                      {cuentaPago.nombre} queda en {clp(quedaEn)}. Revisa que sea la cuenta desde la que pagaste.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {error !== null && <ErrorBox message={error} />}
          <Button
            className="min-h-[52px] w-full text-base font-semibold"
            onClick={() => void guardar()}
            disabled={guardando || loQueFalta !== null}
          >
            {guardando ? 'Anotando' : esNota ? 'Anotar nota de crédito' : 'Anotar compra'}
          </Button>
          {loQueFalta !== null && !guardando && <p className="text-center text-xs text-gris">{loQueFalta}</p>}
        </div>
      </div>

      {alSalir.pendiente !== null && (
        <Modal open onClose={alSalir.quedarse} title="La compra no está anotada" sinPreguntarAlCerrar>
          <div className="space-y-4">
            <p className="text-sm text-gris">
              {renglones.length === 1
                ? 'Escaneaste 1 producto y no anotaste la compra.'
                : `Escaneaste ${renglones.length} productos y no anotaste la compra.`}{' '}
              Si sales ahora, se pierde.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={alSalir.salir}>
                Salir sin anotar
              </Button>
              <Button onClick={alSalir.quedarse}>Quedarme</Button>
            </div>
          </div>
        </Modal>
      )}
      {dialogo}
    </div>
  )
}

/** El ícono del lector, como el de la maqueta. */
function IconoLector() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M16 8v8" />
    </svg>
  )
}

/**
 * EL CAMPO GRANDE DONDE SE PASA EL LECTOR.
 *
 * Es el buscador de `SelectorDeProducto` (el mismo motor de Vender, ver
 * `lib/selector-de-producto`), pero no se queda con un producto elegido: cada
 * elección agrega un renglón y el campo vuelve a quedar vacío para la
 * siguiente lectura. Enter elige el primero, que es lo que hace servir al
 * lector sin tocar la pantalla. Antes que el buscador manda la memoria del
 * proveedor: lo escrito tal como dice su factura es el producto que ya se
 * emparejó.
 */
function CampoDeLoQueLlego({
  campoRef,
  productos,
  memoria,
  cargando,
  onLlego,
  etiqueta,
}: {
  campoRef: RefObject<HTMLInputElement | null>
  productos: readonly Producto[]
  memoria: readonly Emparejamiento[]
  cargando: boolean
  onLlego: (producto: Producto, consulta: string) => void
  etiqueta: string
}) {
  const [consulta, setConsulta] = useState('')
  /**
   * LO QUE SE PASÓ MIENTRAS CARGABAN LOS PRODUCTOS. El que abre la pantalla y
   * escanea de inmediato no tiene por qué esperar ni repetir: las lecturas se
   * guardan y entran solas apenas llega el catálogo.
   */
  const [enEspera, setEnEspera] = useState<string[]>([])
  const idDeLaLista = useId()
  const ordenados = useMemo(() => ordenadosPorNombre(productos), [productos])
  const buscador = useMemo(() => buscadorDelSelector(productos), [productos])
  const recordado = useMemo(() => productoRecordado(consulta, memoria, productos), [consulta, memoria, productos])
  const { opciones: halladas, aviso, sinResultados } = loQueSeVeAlElegir({ buscador, ordenados, consulta, tope: 8 })
  const opciones = opcionesConElRecordado(halladas, recordado)
  // Con el campo vacío no hay lista: es un lector, no un catálogo para mirar.
  const abierta = consulta.trim() !== ''

  function elegir(producto: Producto) {
    onLlego(producto, consulta)
    setConsulta('')
  }

  // Al llegar el catálogo entran las lecturas que esperaban, en el orden en que
  // se pasaron. La que no se encuentra se dice: no se pierde en silencio.
  useEffect(() => {
    if (cargando || enEspera.length === 0) return
    const noEncontradas: string[] = []
    for (const lectura of enEspera) {
      const producto =
        productoRecordado(lectura, memoria, productos) ??
        elQueEligeElEnter({ consulta: lectura, opciones: buscador.buscar(lectura, 1).primeros })
      if (producto === null) noEncontradas.push(lectura)
      else onLlego(producto, lectura)
    }
    setEnEspera([])
    if (noEncontradas.length > 0) toast(`No encontramos ${noEncontradas.map((l) => `"${l}"`).join(', ')}. Revisa cómo se llama en Productos.`, 'error')
  }, [cargando, enEspera, memoria, productos, buscador, onLlego])

  return (
    <div
      onBlur={(e) => {
        // Al salir del campo la lista se cierra, salvo que el foco haya ido a una de sus opciones.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setConsulta('')
      }}
    >
      {/* El anillo del foco va en el recuadro y no en el campo de adentro: el
          recuadro ya es el campo, y dos marcos uno dentro del otro confunden. */}
      <label className="flex min-h-[60px] items-center gap-3 rounded-[14px] border-2 border-acento bg-white px-4 text-acento focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-acento)_22%,transparent)]">
        <IconoLector />
        <input
          ref={campoRef}
          // El foco va acá al entrar: lo primero es pasar el lector. En pantalla
          // táctil no, porque el teclado taparía la pantalla entera.
          autoFocus={hayTecladoFisico(typeof window === 'undefined' ? undefined : window.matchMedia?.bind(window))}
          role="combobox"
          aria-expanded={abierta}
          aria-controls={idDeLaLista}
          aria-label={etiqueta}
          autoComplete="off"
          placeholder={cargando ? 'Cargando tus productos…' : etiqueta}
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (cargando && consulta.trim() !== '') {
                setEnEspera((cola) => [...cola, consulta.trim()])
                setConsulta('')
                return
              }
              const delEnter = recordado ?? elQueEligeElEnter({ consulta, opciones: halladas })
              if (delEnter !== null) elegir(delEnter)
              // SIN NADA QUE ELEGIR, lo escrito queda marcado: la siguiente
              // pasada del lector lo reemplaza en vez de pegarse detrás
              // ("78012340000247801234000024", que ya no encuentra nada).
              else e.currentTarget.select()
            }
            if (e.key === 'Escape' && consulta !== '') {
              // Frena el Esc de la pantalla: acá solo borra lo escrito.
              e.stopPropagation()
              setConsulta('')
            }
          }}
          style={{ outline: 'none' }}
          className="min-w-0 flex-1 bg-transparent text-[17px] text-tinta placeholder:text-grisclaro"
        />
      </label>

      {enEspera.length > 0 && (
        <p className="mt-1 text-sm text-gris">
          Cargando tus productos: {enEspera.length === 1 ? '1 lectura espera' : `${enEspera.length} lecturas esperan`} y
          entran solas.
        </p>
      )}
      {abierta && (
        <div id={idDeLaLista} role="listbox" className="mt-1 max-h-72 overflow-y-auto rounded-xl border border-linea bg-white">
          {cargando ? (
            <p className="px-4 py-3 text-sm text-gris">Cargando tus productos. Pasa el lector igual: entra apenas carguen.</p>
          ) : sinResultados && recordado === null ? (
            <p className="px-4 py-3 text-sm text-gris">
              No encontramos ese producto. Revisa cómo se llama en Productos, o cárgalo ahí.
            </p>
          ) : (
            opciones.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={i === 0}
                // Sin quitarle el foco al campo: si el campo pierde el foco, la
                // lista se cierra antes de que el toque llegue al botón.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(p)}
                className={`flex min-h-11 w-full items-baseline justify-between gap-3 px-4 py-2 text-left text-sm transition-colors hover:bg-bgsoft ${
                  i === 0 ? 'bg-bgsoft font-medium' : ''
                }`}
              >
                <span className="min-w-0 truncate">{p.nombre}</span>
                <span className="shrink-0 text-xs text-gris">
                  {p.id === recordado?.id ? 'como lo factura este proveedor' : p.unidad}
                </span>
              </button>
            ))
          )}
          {aviso !== null && <p className="px-4 py-2 text-xs text-grisclaro">{aviso}</p>}
        </div>
      )}
    </div>
  )
}

/**
 * UN RENGLÓN EN UNA FILA: qué es, cómo viene, cuántos, a cuánto y cuánto suma.
 * Lo que se usa menos (lo que se tiró, cómo viene escrito en la factura) va en
 * "Más", sin perderse.
 */
function RenglonEscaneado({
  renglon: r,
  producto,
  tipoDocumento,
  esNota,
  destacado,
  abierto,
  onAbrir,
  onCambiar,
  onQuitar,
  onListo,
}: {
  renglon: RenglonDeCompra
  producto: Producto
  tipoDocumento: TipoDocumentoCompra
  esNota: boolean
  destacado: boolean
  abierto: boolean
  onAbrir: () => void
  onCambiar: (cambios: Partial<RenglonDeCompra>) => void
  onQuitar: () => void
  /** Enter en el precio: de vuelta al lector, por el siguiente. */
  onListo: () => void
}) {
  const deAUno = seCuentaDeAUno(producto)
  const opciones = opcionesDeComoViene(producto, r.presentacionId)
  const comoViene = comoVieneDelRenglon(r)
  const nombreDeComoViene = opciones.find((o) => o.valor === comoViene)?.texto ?? ''
  const linea = lineaDelRenglon(r, producto, tipoDocumento)
  const subtotal = subtotalDelRenglon(r)
  const precio = comoSePideElPrecio(tipoDocumento)
  const conAlgoEnMas = r.descartado !== '' || r.descripcion.trim() !== ''
  const borde = destacado ? 'border-acento/40' : 'border-linea'

  return (
    <li className={destacado ? 'bg-acento/5' : ''}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 @[48rem]:flex-nowrap">
        <div className="min-w-[140px] flex-1 basis-[140px]">
          {destacado && <span className="block text-xs font-semibold text-acento">Recién escaneado</span>}
          <span className={`block text-base ${destacado ? 'font-semibold' : 'font-medium'}`}>{producto.nombre}</span>
          {linea !== null && (
            <span
              className={`block text-xs ${
                linea.tono === 'peligro' ? 'font-semibold text-error' : linea.tono === 'alerta' ? 'text-alerta' : 'text-gris'
              }`}
            >
              {linea.texto}
            </span>
          )}
        </div>
        {/* En el celular los campos se acomodan en dos líneas; con lugar, en una. */}
        <div className="flex flex-wrap items-center gap-2 @[48rem]:shrink-0 @[48rem]:flex-nowrap">
          {/* CÓMO VIENE: suelta, el pack o la caja. Con presentaciones de compra
              se elige en cuál viene, y el servidor hace la cuenta con esa. */}
          <div className="w-32">
            {opciones.length > 1 ? (
              <Select
                value={comoViene}
                onChange={(e) => onCambiar(cambiosDeComoViene(e.target.value))}
                aria-label={`Cómo viene ${producto.nombre}`}
              >
                {opciones.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.texto}
                  </option>
                ))}
              </Select>
            ) : (
              <span className="block px-1 text-sm text-gris">{opciones[0]?.texto}</span>
            )}
          </div>
          <div className={`flex items-center rounded-[10px] border bg-white ${borde}`}>
            <button
              type="button"
              aria-label="Una menos"
              disabled={!sePuedeRestarUna(r.cantidad)}
              onClick={() => onCambiar({ cantidad: cambiarEnUna(r.cantidad, -1) })}
              className="grid h-11 w-11 place-items-center text-xl text-tinta disabled:text-grisclaro"
            >
              −
            </button>
            <CampoCantidad
              estiloPropio
              porUnidad={deAUno || comoViene !== ''}
              value={r.cantidad}
              onChange={(cantidad) => onCambiar({ cantidad })}
              // Se selecciona entero al tocarlo: escribir 24 sobre el 1 deja 24, no 124.
              onFocus={(e) => e.currentTarget.select()}
              aria-label={`Cuántos llegaron de ${producto.nombre}`}
              placeholder={deAUno ? '0' : producto.unidad}
              className="h-11 w-11 bg-transparent text-center font-mono text-[17px] tabular-nums outline-none"
            />
            <button
              type="button"
              aria-label="Una más"
              onClick={() => onCambiar({ cantidad: cambiarEnUna(r.cantidad, 1) })}
              className="grid h-11 w-11 place-items-center text-xl text-tinta"
            >
              +
            </button>
          </div>
          {/* "1.000" son mil pesos: se leía 1 y el costo quedaba en $1.
              Con la coma de la factura ("1.234,56") se redondea al peso. */}
          <div className="w-[104px]">
            <CampoPesos
              value={r.precioUnitario}
              onChange={(precioUnitario) => onCambiar({ precioUnitario })}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onListo()
              }}
              aria-label={`${precio.etiqueta}${comoViene !== '' ? `, por ${nombreDeComoViene}` : ''}, ${producto.nombre}`}
              placeholder="Precio"
              className="text-right text-[15px]"
            />
          </div>
          <span className="w-[88px] text-right font-mono text-[15px] tabular-nums">
            {subtotal === null ? <span className="text-grisclaro">$0</span> : clp(subtotal)}
          </span>
          <button
            type="button"
            onClick={onAbrir}
            aria-expanded={abierto}
            className={`min-h-11 w-10 rounded-lg text-sm transition-colors hover:bg-bgsoft ${conAlgoEnMas ? 'font-medium text-acento' : 'text-gris'}`}
          >
            Más
          </button>
          <button
            type="button"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-linea bg-white text-base text-tinta transition-colors hover:bg-bgsoft"
            onClick={onQuitar}
            aria-label={`Quitar ${producto.nombre}`}
            title="Quitar este renglón"
          >
            ×
          </button>
        </div>
      </div>

      {abierto && (
        <div className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-[160px_1fr]">
          {/* LO QUE SE TIRA AL ABRIR EL CAJÓN. Va acá porque es el momento en
              que se sabe: anotarlo más tarde en otra pantalla es lo que nadie
              hace. Se paga igual y sale como merma. */}
          {!esNota && (
            <Field label="Se tiró">
              <CampoCantidad
                porUnidad={deAUno}
                value={r.descartado}
                onChange={(descartado) => onCambiar({ descartado })}
                aria-label={`Se tiró de ${producto.nombre}`}
                placeholder="0"
              />
            </Field>
          )}
          {/* CÓMO VIENE ESCRITO EN LA FACTURA DEL PROVEEDOR.
              El proveedor factura "QUESO GAUDA LAMINADO X 1KG" y en tu
              catálogo el producto se llama "Queso". Escribirlo acá hace dos
              cosas: el renglón queda igual que el papel (para cuando haya que
              revisar la factura contra el sistema) y, la próxima vez que ese
              proveedor facture lo mismo, el producto se elige solo al
              escribirlo arriba. Es opcional. */}
          <Field label="Cómo viene en la factura (opcional)">
            <Input
              value={r.descripcion}
              onChange={(e) => onCambiar({ descripcion: e.target.value })}
              aria-label={`Cómo viene escrito ${producto.nombre} en la factura del proveedor`}
              placeholder="Tal cual dice el papel del proveedor"
            />
          </Field>
          <div className="space-y-1 text-xs text-gris sm:col-span-2">
            {comoViene !== '' && (
              <p>
                El precio va por cada {nombreDeComoViene.toLowerCase()}.{!esNota && ' Lo que se tiró va igual en unidades.'}
              </p>
            )}
            {/* DE DÓNDE SALE EL IMPUESTO DEL TOTAL. Sin esto, la línea del
                total aparece sin que se sepa de qué renglón viene. */}
            {r.codigoIla !== null && llevaIvaAparte(tipoDocumento) && (
              <p>
                Paga impuesto a las bebidas ({rotuloIla(r.codigoIla)}): se suma aparte en el total y va al costo del
                producto.
              </p>
            )}
            {r.tasaIva === '0' && <p>Exento de IVA, como dice su ficha.</p>}
          </div>
        </div>
      )}
    </li>
  )
}
