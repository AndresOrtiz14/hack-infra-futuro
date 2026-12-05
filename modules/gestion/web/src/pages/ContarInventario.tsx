import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { productosApi, type Producto } from '../api/productos'
import { inventarioApi, type ResultadoDelConteo, type Stock } from '../api/inventario'
import { reportesApi } from '../api/reportes'
import { tokens } from '../api/client'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { useFetch } from '../lib/useFetch'
import { useAuth } from '../lib/auth'
import { puedeVer } from '../lib/permisos'
import { useEsConsolidado } from '../lib/sucursal'
import { useDeAPoco } from '../lib/useDeAPoco'
import { buscadorDe, camposDeProducto } from '../lib/buscar'
import { clp, cantidad as cantidadConUnidad } from '../lib/format'
import { descargarCsv } from '../lib/exportar'
import { leerPlanilla, PlanillaIlegibleError, PESO_MAXIMO_DE_LA_PLANILLA } from '../lib/planilla'
import { toast } from '../lib/toast'
import {
  claveDelBorrador,
  contadosValidos,
  diferenciaEnPalabras,
  enTandas,
  juntarDiferencias,
  guardarBorrador,
  leerBorrador,
  leerPlanillaDelConteo,
  lecturaDelConteo,
  resumenDelConteo,
  type BorradorDelConteo,
} from '../lib/conteo-de-inventario'
import {
  avanceDelConteo,
  borradorAntesDeMandar,
  borradorDespuesDeMandar,
  cambiosDelConteo,
  claveDelEstante,
  cuentasDeLasPestanas,
  enIntentos,
  estadoDeLaFila,
  estantesDelLocal,
  filasDeLaPestana,
  loQueSeManda,
  moverElContado,
  notaDePresentaciones,
  olvidarGuardadosViejos,
  pareceUnCodigo,
  PASO_DEL_BOTON,
  pideConfirmar,
  textoDeLosCambios,
  seCuentaDeAUno,
  seEsconde,
  SIN_CATEGORIA,
  type EstadoDeLaFila,
  type Estante,
  type Pestana,
} from '../lib/contar-por-estante'
import { useConfirmar } from '../components/Confirmar'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { CuantosHay, VerMas } from '../components/ListaDeAPoco'
import { Button, CampoCantidad, Card, EmptyState, ErrorBox, EsqueletoDeTabla, Input, Select } from '../components/ui'

interface Fila {
  producto: Producto
  sistema: number
  /** Apagado en este local: no se vende acá, pero su stock existe y se cuenta. */
  apagado: boolean
}

/** Entre tecla y tecla de la pistola: más rápido que esto no escribe una persona. */
const RAFAGA_MS = 60

/** Tres meses para atrás: lo que no se vendió en ese tiempo y el sistema dice 0 no vale la pena buscarlo. */
const DIAS_SIN_VENDER = 90

/**
 * CONTAR INVENTARIO: la toma de un local, de a un estante (la opción E que
 * eligió Danilo el 25-10-2026: "el contar tiene que ser más cómodo").
 *
 * Auditoría del 19-10: solo se podía recontar de a un producto en una ventana,
 * y el número se fijaba al guardar, así que lo vendido entre contar y guardar
 * se borraba. Acá cada fila recuerda a qué hora se escribió, y el servidor
 * aplica la diferencia contra lo que había a esa hora.
 *
 * Desde el 25-10 la lista ya no es una sola de 2.150 productos: los estantes
 * son las categorías, cada uno dice cuánto lleva, y se termina y se ajusta de a
 * uno. Lo que no se contó queda como está. Para el que cuenta todo el local
 * junto sigue "Guardar todo lo contado", y la planilla de siempre.
 */
export function ContarInventario() {
  const { user, config } = useAuth()
  const consolidado = useEsConsolidado()
  const productosQ = useFetch<Producto[]>(() => productosApi.listar(), [])
  const stocksQ = useFetch<Stock[]>(() => inventarioApi.listarStocks(), [tokens.sucursal])
  // Lo apagado en este local se cuenta igual, marcado: no se vende acá, pero
  // su stock está en el estante (revisión del 24-10).
  const apagadosQ = useFetch<string[]>(() => inventarioApi.apagadosAqui(), [tokens.sucursal])
  /**
   * LO QUE SE VENDIÓ EN LOS ÚLTIMOS TRES MESES, para esconder lo parado. Es el
   * reporte de Reportes (`/reportes/ventas/productos`, de todos los locales),
   * así que solo se pide si el negocio y la persona lo tienen: sin él la
   * casilla esconde solo lo que el sistema dice 0, y lo dice así.
   */
  const conVentas = puedeVer(user, 'reportes', config?.modulosActivos)
  const vendidosQ = useFetch<Set<string> | null>(async () => {
    if (!conVentas) return null
    const hasta = new Date()
    const desde = new Date(hasta.getTime() - DIAS_SIN_VENDER * 24 * 60 * 60 * 1000)
    const r = await reportesApi.productosDelPeriodo(desde.toISOString(), hasta.toISOString())
    return new Set(r.porProducto.flatMap((p) => (p.productoId ? [p.productoId] : [])))
  }, [conVentas])
  const { confirmar, dialogo } = useConfirmar()

  const claveLocal = user ? claveDelBorrador(user.tenantId, user.usuarioId, tokens.sucursal) : null
  const [borrador, setBorrador] = useState<BorradorDelConteo>(() => {
    const leido = claveLocal ? leerBorrador(claveLocal) : null
    return leido
      ? olvidarGuardadosViejos(leido, new Date())
      : { clave: nuevaClaveDeIntento('conteo'), contados: {}, guardados: {} }
  })
  /**
   * LO CONTADO SE GUARDA EN ESTE APARATO MIENTRAS SE CUENTA, para seguir
   * mañana. Si el navegador no deja (ventana privada), se cuenta igual y la
   * pantalla avisa que no se cierre sin terminar.
   */
  const [seGuardaAca, setSeGuardaAca] = useState(true)
  useEffect(() => {
    if (claveLocal) setSeGuardaAca(guardarBorrador(claveLocal, borrador))
  }, [claveLocal, borrador])

  // La hora con que se decide qué está vencido: se renueva cada minuto, no en cada dibujo.
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const t = window.setInterval(() => setAhora(new Date()), 60_000)
    return () => window.clearInterval(t)
  }, [])

  const [elegido, setElegido] = useState<string | null>(null)
  const [pestana, setPestana] = useState<Pestana>('faltan')
  /** Las filas tocadas desde que se eligió esta pestaña: no se escapan de la lista (ver `filasDeLaPestana`). */
  const [siguen, setSiguen] = useState<ReadonlySet<string>>(new Set())
  const [reciente, setReciente] = useState<string | null>(null)
  const [enfocar, setEnfocar] = useState<string | null>(null)
  /** `null` = lo que viene por defecto: escondido si se sabe qué se vendió. */
  const [esconderElegido, setEsconderElegido] = useState<boolean | null>(null)
  const [q, setQ] = useState('')
  const [codigo, setCodigo] = useState('')
  const [guardando, setGuardando] = useState<{ hechos: number; total: number } | null>(null)
  const [resultado, setResultado] = useState<ResultadoDelConteo | null>(null)
  const [problemasDePlanilla, setProblemasDePlanilla] = useState<Array<{ fila: number; motivo: string }>>([])
  /**
   * CUÁNDO SE CONTÓ LO DE LA PLANILLA. Se contó en papel antes de subirla: si
   * valiera la hora de subirla, lo vendido entre contar y subir se perdería,
   * que es justo lo que este conteo arregla.
   */
  const [horaDeLaPlanilla, setHoraDeLaPlanilla] = useState(() => horaLocalParaElCampo(new Date()))
  const archivoRef = useRef<HTMLInputElement>(null)
  const escanerRef = useRef<HTMLInputElement>(null)

  /** Las fichas del local con su producto. Lo que arma la cocina no tiene ficha y no se cuenta. */
  const filas = useMemo<Fila[]>(() => {
    const productos = new Map((productosQ.data ?? []).map((p) => [p.id, p]))
    const apagados = new Set(apagadosQ.data ?? [])
    return (stocksQ.data ?? [])
      .flatMap((s) => {
        const producto = productos.get(s.productoId)
        return producto ? [{ producto, sistema: s.cantidad, apagado: apagados.has(producto.id) }] : []
      })
      .sort((a, b) => a.producto.nombre.localeCompare(b.producto.nombre))
  }, [productosQ.data, stocksQ.data, apagadosQ.data])
  const porId = useMemo(() => new Map(filas.map((f) => [f.producto.id, f])), [filas])

  // Mientras llegan las ventas no se esconde nada: esconder todo lo que dice 0
  // y después devolver la mitad sería una lista que salta.
  const criterio: 'ventas' | 'cargando' | 'cero' =
    conVentas && vendidosQ.data instanceof Set ? 'ventas' : conVentas && vendidosQ.loading ? 'cargando' : 'cero'
  const esconder = esconderElegido ?? criterio !== 'cero'
  const vendidos = criterio === 'ventas' ? (vendidosQ.data ?? null) : null
  const aContar = useMemo(
    () => (esconder && criterio !== 'cargando' ? filas.filter((f) => !seEsconde(f, vendidos, borrador)) : filas),
    [filas, esconder, criterio, vendidos, borrador],
  )
  const escondidos = filas.length - aContar.length

  const estantes = useMemo(() => estantesDelLocal(aContar, borrador), [aContar, borrador])
  const avance = avanceDelConteo(estantes)
  // Sin elegir, se abre donde se quedó: el estante con algo escrito, o el primero sin terminar.
  const estante: Estante | undefined =
    estantes.find((e) => e.clave === elegido) ??
    estantes.find((e) => e.porGuardar > 0) ??
    estantes.find((e) => !e.listo) ??
    estantes[0]
  // Y una vez abierto, se queda: si no, al terminarlo (ya sin nada escrito)
  // la pantalla saltaría sola a otro estante.
  if (elegido === null && estante !== undefined) setElegido(estante.clave)
  const delEstante = useMemo(
    () => (estante === undefined ? [] : aContar.filter((f) => claveDelEstante(f.producto.categoria) === estante.clave)),
    [aContar, estante],
  )
  const idsDelEstante = useMemo(() => new Set(delEstante.map((f) => f.producto.id)), [delEstante])

  // La búsqueda va por todo el local, también lo escondido: el que busca algo
  // puntual no sabe en qué estante quedó.
  const buscador = useMemo(() => buscadorDe(filas.map((f) => f.producto), camposDeProducto), [filas])
  const buscando = q.trim() !== ''
  const base = useMemo(() => {
    if (!buscando) return delEstante
    const calza = buscador.filtro(q)
    return filas.filter((f) => calza(f.producto))
  }, [buscando, delEstante, buscador, q, filas])
  const cuentas = cuentasDeLasPestanas(base, borrador, ahora)
  const lista = filasDeLaPestana(base, pestana, borrador, ahora, siguen).filter((f) => f.producto.id !== reciente)
  const tramo = useDeAPoco(lista, `${estante?.clave ?? ''}|${pestana}|${q}|${esconder}`)
  const filaReciente = reciente === null ? undefined : porId.get(reciente)

  const delEstanteParaMandar = loQueSeManda(borrador.contados, idsDelEstante, ahora)
  const todoParaMandar = loQueSeManda(borrador.contados, null, ahora)
  const vencidasEnTotal = todoParaMandar.vencidas

  /** EL ESCÁNER DE MANO TECLEA DONDE ESTÉ EL FOCO: si quedó en un "+", se lo lleva al campo de escanear. */
  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return
      const donde = e.target instanceof HTMLElement ? e.target : null
      if (donde?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"]')) return
      escanerRef.current?.focus()
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [])

  function elegirEstante(clave: string) {
    setElegido(clave)
    setPestana('faltan')
    setSiguen(new Set())
    setQ('')
  }

  function elegirPestana(p: Pestana) {
    setPestana(p)
    setSiguen(new Set())
  }

  function anotar(productoId: string, valor: string) {
    setResultado(null)
    setSiguen((s) => (s.has(productoId) ? s : new Set([...s, productoId])))
    setBorrador((b) => ({
      ...b,
      contados: { ...b.contados, [productoId]: { valor, momento: new Date().toISOString() } },
    }))
  }

  /** "+" y "−": desde lo escrito, o desde lo que ya se guardó en esta toma. */
  function mover(productoId: string, cuanto: number) {
    const escrito = borrador.contados[productoId]?.valor
    const guardado = borrador.guardados?.[productoId]
    const desde = escrito !== undefined && escrito.trim() !== '' ? escrito : guardado ? String(guardado.contado) : undefined
    anotar(productoId, moverElContado(desde, cuanto))
  }

  /** "Contar": la fila parte en 0 y el foco queda en el número, para escribir lo que hay. */
  function empezarFila(productoId: string) {
    anotar(productoId, '0')
    setEnfocar(productoId)
  }

  /**
   * EL ESCÁNER SUMA UNO, O LO QUE TRAE LA CAJA. Se cuenta pasando cada envase
   * por el lector, o se escribe el total en la fila: las dos cosas sirven, y la
   * fila escaneada queda arriba como "Recién escaneado". El código de una caja o
   * un six-pack suma lo que trae, y el SKU también sirve (revisión del 24-10).
   */
  function escanear(e: FormEvent) {
    e.preventDefault()
    const leido = codigo.trim()
    setCodigo('')
    leerCodigo(leido)
  }

  function leerCodigo(leido: string) {
    if (leido === '') return
    // UPC-A o EAN-13, lo que mande la pistola: la misma regla del mostrador.
    // Se busca en todo el local, también lo escondido: si se escanea, está.
    const lectura = lecturaDelConteo(
      leido,
      filas.map((f) => f.producto),
    )
    const fila = lectura === undefined ? undefined : porId.get(lectura.producto.id)
    if (fila === undefined || lectura === undefined) {
      toast(`No encontramos el código ${leido} en este local`, 'error')
      return
    }
    mover(fila.producto.id, lectura.suma)
    if (lectura.presentacion) toast(`${lectura.presentacion} de ${fila.producto.nombre}: suma ${lectura.suma}`)
    setReciente(fila.producto.id)
  }

  async function subirPlanilla(archivo: File) {
    if (archivo.size > PESO_MAXIMO_DE_LA_PLANILLA) {
      toast('El archivo pesa demasiado: sube solo la hoja del conteo', 'error')
      return
    }
    try {
      const planilla = await leerPlanilla(archivo)
      const leida = leerPlanillaDelConteo(
        planilla,
        filas.map((f) => f.producto),
      )
      const contadoA = new Date(horaDeLaPlanilla)
      const momento = Number.isNaN(contadoA.getTime()) ? new Date().toISOString() : contadoA.toISOString()
      setResultado(null)
      setBorrador((b) => {
        const nuevos = { ...b.contados }
        for (const e of leida.encontrados) {
          if (porId.has(e.productoId)) nuevos[e.productoId] = { valor: String(e.contado), momento }
        }
        return { ...b, contados: nuevos }
      })
      setProblemasDePlanilla(leida.problemas)
      toast(
        leida.encontrados.length === 1
          ? 'Se cargó 1 producto de la planilla'
          : `Se cargaron ${leida.encontrados.length} productos de la planilla`,
        leida.encontrados.length === 0 ? 'error' : undefined,
      )
    } catch (err) {
      toast(err instanceof PlanillaIlegibleError ? err.message : 'No pudimos leer el archivo', 'error')
    }
  }

  /**
   * MANDAR LO CONTADO: de un estante ("Terminar Cervezas y ajustar stock") o de
   * todo el local ("Guardar todo lo contado"). Va SOLO lo escrito: lo que no se
   * contó queda como está.
   */
  async function mandar(ids: ReadonlySet<string> | null, nombreDelEstante: string | null) {
    const { lineas, vencidas, momento } = loQueSeManda(borrador.contados, ids, new Date(), borrador.clave)
    if (lineas.length === 0 || momento === null) {
      if (vencidas > 0) toast('Lo que contaste hace más de 7 días ya no se puede guardar: vuelve a contarlo', 'error')
      return
    }
    const resumen = resumenDelConteo(
      lineas.flatMap((l) => {
        const f = porId.get(l.productoId)
        return f ? [{ contado: l.contado, sistema: f.sistema, costo: f.producto.costo }] : []
      }),
    )
    const cuantos = `${lineas.length} ${lineas.length === 1 ? 'producto' : 'productos'}`
    const cambios = cambiosDelConteo(lineas, porId)
    // TERMINAR UN ESTANTE VA DE UNA (Danilo, 25-10-2026): un aviso por estante
    // era un paso más cada vez. Lo que no calza se ve en la pestaña "No calzan"
    // antes de tocar el botón. "Guardar todo" sí pregunta: ajusta el local entero.
    // SALVO QUE EL CAMBIO SEA GRANDE (revisión del 28-11-2026, #108): un
    // producto que queda en 0 o más de $20.000 a costo se muestra antes, uno
    // por uno ("Cerveza: 48 → 0"), y se pide confirmar.
    if (nombreDelEstante !== null && vencidas > 0) {
      toast(`${vencidas === 1 ? '1 producto contado' : `${vencidas} productos contados`} hace más de 7 días no va: vuelve a contarlos.`, 'error')
    }
    if (nombreDelEstante !== null && pideConfirmar(cambios)) {
      const conCuidado = await confirmar({
        titulo: `Terminar ${nombreDelEstante}`,
        texto:
          `Vas a ajustar:\n${textoDeLosCambios(cambios)}\n\n` +
          'Revisa que no haya quedado en 0 algo que no contaste. Lo que no contaste de este estante queda como está.',
        boton: 'Sí, ajustar el stock',
        volverEsLoSeguro: true,
      })
      if (!conCuidado) return
    }
    const siguio = nombreDelEstante !== null || (await confirmar({
      titulo: nombreDelEstante === null ? 'Guardar todo lo contado' : `Terminar ${nombreDelEstante}`,
      texto:
        (nombreDelEstante === null ? `Vas a ajustar el stock de ${cuantos}` : `Vas a ajustar ${cuantos} de ${nombreDelEstante}`) +
        (resumen.conDiferencia > 0
          ? `: ${resumen.conDiferencia} no ${resumen.conDiferencia === 1 ? 'calza' : 'calzan'} (${[
              resumen.faltan > 0 ? `faltan ${clp(resumen.faltan)}` : null,
              resumen.sobran > 0 ? `sobran ${clp(resumen.sobran)}` : null,
            ]
              .filter(Boolean)
              .join(', ') || 'sin costo cargado'}, al costo).`
          : ', y todos calzan con el sistema.') +
        (nombreDelEstante === null ? '' : ' Lo que no contaste de este estante queda como está.') +
        ' Lo vendido mientras contabas no se pierde.' +
        (cambios.length > 0 ? `\n\nVas a ajustar:\n${textoDeLosCambios(cambios)}` : '') +
        (vencidas > 0 ? ` ${vencidas === 1 ? '1 producto contado' : `${vencidas} productos contados`} hace más de 7 días no va: vuelve a contarlos.` : ''),
      boton: nombreDelEstante === null ? 'Sí, guardar' : 'Sí, ajustar el stock',
    }))
    if (!siguio) return
    const juntos: ResultadoDelConteo = { lineas: [], corregidos: 0, coinciden: 0 }
    setGuardando({ hechos: 0, total: lineas.length })
    // Cada número sale con su clave anotada: si la respuesta no llega, el
    // reintento de ese mismo número va con la misma (#109).
    setBorrador((b) => borradorAntesDeMandar(b, lineas))
    try {
      for (const intento of enIntentos(lineas)) {
        for (const tanda of enTandas(intento.lineas)) {
          // La misma clave en cada tanda y en el reintento: el servidor no corrige dos veces.
          const r = await inventarioApi.contar(
            intento.momento,
            intento.clave,
            tanda.map((l) => ({ productoId: l.productoId, contado: l.contado, momento: l.momento })),
          )
          juntos.lineas.push(...r.lineas)
          juntos.corregidos += r.corregidos
          juntos.coinciden += r.coinciden
          // La diferencia en plata que mide el servidor, sumando las tandas (24-10-2026).
          juntos.diferencia = juntarDiferencias(juntos.diferencia, r.diferencia)
          setGuardando((g) => (g === null ? g : { ...g, hechos: g.hechos + tanda.length }))
        }
      }
      setResultado(juntos)
      // Lo que el servidor confirmó queda como guardado; lo que no se pudo, escrito para corregirlo.
      setBorrador((b) => borradorDespuesDeMandar(b, juntos, lineas, () => nuevaClaveDeIntento('conteo'), new Date()))
      setSiguen(new Set())
      stocksQ.reload()
      toast(
        `${nombreDelEstante === null ? 'Conteo guardado' : `${nombreDelEstante} terminado`}: ${juntos.corregidos} corregidos, ${juntos.coinciden} calzaban`,
      )
    } catch (err) {
      // Lo que alcanzó a volver de las tandas queda guardado; lo demás sigue
      // escrito con su clave: volver a guardar no corrige dos veces lo que
      // alcanzó a entrar, y lo que se corrija va con una clave nueva (#109).
      setBorrador((b) => borradorDespuesDeMandar(b, juntos, lineas, () => nuevaClaveDeIntento('conteo'), new Date()))
      if (juntos.lineas.length > 0) stocksQ.reload()
      toast(err instanceof Error ? err.message : 'No se pudo guardar el conteo. Vuelve a intentarlo.', 'error')
    } finally {
      setGuardando(null)
    }
  }

  async function empezarDeNuevo() {
    const siguio = await confirmar({
      titulo: 'Empezar de nuevo',
      texto:
        'Se borra lo que llevas contado en esta pantalla y los estantes vuelven a cero. Lo que ya ajustaste se queda ajustado.',
      boton: 'Sí, borrar lo contado',
      peligro: true,
    })
    if (!siguio) return
    setBorrador({ clave: nuevaClaveDeIntento('conteo'), contados: {}, guardados: {} })
    setResultado(null)
    setProblemasDePlanilla([])
    setReciente(null)
    setSiguen(new Set())
  }

  const cargando = productosQ.loading || stocksQ.loading
  const nombreDe = (id: string) => porId.get(id)?.producto.nombre ?? 'Producto'
  const hayAlgo = contadosValidos(borrador.contados).length > 0 || Object.keys(borrador.guardados ?? {}).length > 0
  const textoDeLaCasilla =
    criterio === 'cero'
      ? 'Esconder los que el sistema dice 0'
      : 'Esconder los que no se venden hace 3 meses y el sistema dice 0'

  function filaDe(f: Fila, destacada: boolean) {
    const c = borrador.contados[f.producto.id]
    const guardado = borrador.guardados?.[f.producto.id]
    const estanteDeLaFila = claveDelEstante(f.producto.categoria)
    return (
      <FilaDelConteo
        key={f.producto.id}
        fila={f}
        valor={c !== undefined && c.valor.trim() !== '' ? c.valor : guardado ? String(guardado.contado) : null}
        estado={estadoDeLaFila(f.producto.id, f.sistema, borrador, ahora)}
        destacada={destacada}
        enfocar={enfocar === f.producto.id}
        otroEstante={
          (destacada || buscando) && estanteDeLaFila !== estante?.clave
            ? (f.producto.categoria ?? '').trim() || SIN_CATEGORIA
            : null
        }
        onIrAlEstante={() => elegirEstante(estanteDeLaFila)}
        onCambiar={(valor) => anotar(f.producto.id, valor)}
        onMover={(cuanto) => mover(f.producto.id, cuanto)}
        onEmpezar={() => empezarFila(f.producto.id)}
        onEnter={(texto, antes) => {
          // La pistola tecleó en la cantidad: se devuelve el número de antes y
          // se toma como lectura. Con un número de verdad, Enter vuelve a escanear.
          if (pareceUnCodigo(texto)) {
            anotar(f.producto.id, antes)
            leerCodigo(texto.trim())
          }
          escanerRef.current?.focus()
        }}
      />
    )
  }

  return (
    <div>
      {dialogo}
      {/* ARRIBA: qué se hace acá y cuánto va del local entero. */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.01em]">Contar inventario</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-gris">
            Cuenta de a un estante. Lo que no cuentes queda como está.
          </p>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-72">
          {!consolidado && avance.total > 0 && (
            <>
              <span className="text-sm text-gris sm:text-right">
                <strong className="font-semibold text-tinta">{avance.contados.toLocaleString('es-CL')}</strong> de{' '}
                {avance.total.toLocaleString('es-CL')} contados · {avance.porcentaje}%
              </span>
              <span
                role="progressbar"
                aria-label="Avance del conteo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={avance.porcentaje}
                className="block h-2 rounded-full bg-linea"
              >
                <span className="block h-2 rounded-full bg-acento" style={{ width: `${avance.porcentaje}%` }} />
              </span>
            </>
          )}
          <Link to="/inventario" className="text-sm font-medium text-acento underline sm:text-right">
            Volver a Stock
          </Link>
        </div>
      </div>
      <AvisoConsolidado accion="contar el inventario" />

      {consolidado ? (
        <Card className="p-4">
          <p className="text-sm text-tinta">El conteo es de un local: elige arriba en cuál estás contando.</p>
        </Card>
      ) : (
        <>
          {resultado !== null && <ResultadoDelGuardado resultado={resultado} nombreDe={nombreDe} />}
          {stocksQ.error && <ErrorBox message={stocksQ.error} />}

          {cargando ? (
            <EsqueletoDeTabla columnas={4} />
          ) : filas.length === 0 ? (
            <Card>
              <EmptyState message="Este local todavía no tiene productos con stock." />
            </Card>
          ) : (
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
              {/* IZQUIERDA: los estantes. En el celular pasan a un selector arriba. */}
              <Card className="p-2 lg:w-64 lg:shrink-0">
                <label className="block px-2 pb-1 pt-2 text-xs font-semibold text-gris" htmlFor="estante-elegido">
                  Estantes
                </label>
                <div className="px-1 pb-1 lg:hidden">
                  <Select
                    id="estante-elegido"
                    value={estante?.clave ?? ''}
                    onChange={(e) => elegirEstante(e.target.value)}
                    className="text-base"
                  >
                    {estantes.map((e) => (
                      <option key={e.clave} value={e.clave}>
                        {e.nombre} · {e.listo ? `Listo · ${e.total}` : `${e.contados} de ${e.total}`}
                      </option>
                    ))}
                  </Select>
                </div>
                <nav aria-label="Estantes" className="hidden flex-col gap-0.5 lg:flex">
                  {estantes.map((e) => {
                    const activo = e.clave === estante?.clave
                    return (
                      <button
                        key={e.clave}
                        type="button"
                        aria-current={activo ? 'true' : undefined}
                        onClick={() => elegirEstante(e.clave)}
                        className={`flex min-h-12 items-center justify-between gap-2 rounded-lg px-3 text-left text-[15px] transition-colors ${
                          activo ? 'bg-acento/5 font-semibold text-acento' : 'text-tinta hover:bg-bgsoft'
                        }`}
                      >
                        <span className="min-w-0 truncate">{e.nombre}</span>
                        <AvanceDelEstante estante={e} activo={activo} />
                      </button>
                    )
                  })}
                </nav>
                <label className="mt-1.5 flex items-start gap-2 border-t border-linea px-2.5 pb-1.5 pt-3 text-[13px] text-gris">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0"
                    checked={esconder}
                    onChange={(e) => setEsconderElegido(e.target.checked)}
                  />
                  <span>
                    {textoDeLaCasilla}
                    {esconder && escondidos > 0 && (
                      <span className="block text-xs text-grisclaro">
                        {escondidos === 1 ? '1 escondido' : `${escondidos.toLocaleString('es-CL')} escondidos`}
                      </span>
                    )}
                  </span>
                </label>
              </Card>

              {/* DERECHA: el estante elegido. */}
              <Card className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-3 border-b border-linea p-4">
                  <form onSubmit={escanear} className="min-w-0 flex-1 basis-72">
                    <label className="flex min-h-13 items-center gap-2.5 rounded-xl border-2 border-acento bg-white px-3.5 text-acento focus-within:ring-4 focus-within:ring-acento/15">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M16 8v8" />
                      </svg>
                      <input
                        ref={escanerRef}
                        value={codigo}
                        onChange={(e) => setCodigo(e.target.value)}
                        placeholder="Escanea: cada pasada suma 1"
                        aria-label="Escanea o escribe el código del producto: cada pasada suma 1"
                        autoComplete="off"
                        enterKeyHint="go"
                        autoFocus
                        className="min-h-12 min-w-0 flex-1 bg-transparent text-base text-tinta outline-none placeholder:text-grisclaro focus-visible:outline-none!"
                      />
                    </label>
                  </form>
                  <div role="tablist" aria-label="Qué mostrar" className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-bgsoft p-1">
                    {(
                      [
                        ['faltan', `Faltan ${cuentas.faltan}`],
                        ['contados', `Contados ${cuentas.contados}`],
                        ['no-calzan', `No calzan ${cuentas['no-calzan']}`],
                      ] as const
                    ).map(([valor, texto]) => (
                      <button
                        key={valor}
                        type="button"
                        role="tab"
                        aria-selected={pestana === valor}
                        onClick={() => elegirPestana(valor)}
                        className={`min-h-10 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition ${
                          pestana === valor ? 'bg-white font-semibold text-tinta shadow-sm' : 'text-gris hover:text-tinta'
                        }`}
                      >
                        {texto}
                      </button>
                    ))}
                  </div>
                  <Input
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value)
                      setSiguen(new Set())
                    }}
                    placeholder="Buscar un producto en todo el local"
                    aria-label="Buscar un producto en todo el local"
                    className="basis-full"
                  />
                </div>

                {filaReciente !== undefined && (
                  <div className="border-b border-linea bg-acento/5">
                    <div className="px-4 pt-3 text-xs font-semibold text-acento">Recién escaneado</div>
                    {filaDe(filaReciente, true)}
                  </div>
                )}

                {buscando ? (
                  <CuantosHay calzan={lista.length} total={filas.length} palabras={{ singular: 'producto', plural: 'productos' }} />
                ) : (
                  lista.length > 0 && (
                    <p className="px-4 pb-1 pt-3 text-xs text-gris">
                      {estante?.nombre} · {lista.length === 1 ? '1 producto' : `${lista.length} productos`}
                    </p>
                  )
                )}
                {lista.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-gris">
                    {buscando
                      ? 'Ningún producto calza con esa búsqueda.'
                      : pestana === 'faltan'
                        ? `Ya contaste todo el estante ${estante?.nombre ?? ''}.`
                        : pestana === 'no-calzan'
                          ? 'Todo lo contado calza con el sistema.'
                          : 'Todavía no cuentas nada de este estante.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-linea">{tramo.visibles.map((f) => filaDe(f, false))}</ul>
                )}
                <VerMas tramo={tramo} onClick={tramo.verMas} />

                {/* ABAJO, SIEMPRE A LA VISTA: dónde queda lo contado y el botón de terminar. */}
                <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-linea bg-bgsoft px-4 py-3.5">
                  <div className="min-w-0 text-[13px] text-gris">
                    {seGuardaAca ? (
                      <span>Se guarda solo en este aparato mientras cuentas. Puedes seguir mañana.</span>
                    ) : (
                      <span className="font-medium text-alerta">
                        Este navegador no deja guardar lo contado: termina antes de cerrar la pestaña.
                      </span>
                    )}
                    {vencidasEnTotal > 0 && (
                      <span className="block text-alerta">
                        {vencidasEnTotal === 1 ? '1 producto' : `${vencidasEnTotal} productos`} contados hace más de 7
                        días: vuelve a contarlos.
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {todoParaMandar.lineas.length > delEstanteParaMandar.lineas.length && (
                      <Button variant="ghost" onClick={() => void mandar(null, null)} disabled={guardando !== null}>
                        Guardar todo lo contado ({todoParaMandar.lineas.length.toLocaleString('es-CL')})
                      </Button>
                    )}
                    <Button
                      onClick={() => {
                        if (estante) void mandar(idsDelEstante, estante.nombre)
                      }}
                      disabled={estante === undefined || delEstanteParaMandar.lineas.length === 0 || guardando !== null}
                      className="min-h-12 px-5 text-[15px] font-semibold"
                    >
                      {guardando !== null
                        ? `Guardando ${guardando.hechos} de ${guardando.total}`
                        : estante?.listo
                          ? `${estante.nombre} está listo`
                          : `Terminar ${estante?.nombre ?? 'el estante'} y ajustar stock`}
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {/* SI SE CUENTA EN PAPEL: la planilla de siempre. */}
          {filas.length > 0 && (
            <Card className="mt-4 p-4">
              <div className="text-sm font-semibold">Si cuentas en papel</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  onClick={() =>
                    descargarCsv(
                      'conteo',
                      [
                        { encabezado: 'Estante', valor: (f: Fila) => (f.producto.categoria ?? '').trim() || SIN_CATEGORIA },
                        { encabezado: 'Código', valor: (f: Fila) => f.producto.codigo ?? '' },
                        { encabezado: 'Producto', valor: (f: Fila) => f.producto.nombre },
                        { encabezado: 'Unidad', valor: (f: Fila) => f.producto.unidad },
                        { encabezado: 'Contado', valor: () => '' },
                      ],
                      // Por estante, para recorrer el local con la hoja en la mano.
                      [...filas].sort(
                        (a, b) =>
                          (claveDelEstante(a.producto.categoria) || '~').localeCompare(claveDelEstante(b.producto.categoria) || '~') ||
                          a.producto.nombre.localeCompare(b.producto.nombre),
                      ),
                    )
                  }
                >
                  Bajar planilla para contar
                </Button>
                <Button variant="ghost" onClick={() => archivoRef.current?.click()}>
                  Subir planilla del conteo
                </Button>
                <input
                  ref={archivoRef}
                  type="file"
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const archivo = e.target.files?.[0]
                    e.target.value = ''
                    if (archivo) void subirPlanilla(archivo)
                  }}
                />
                {hayAlgo && (
                  <Button variant="ghost" onClick={() => void empezarDeNuevo()}>
                    Empezar de nuevo
                  </Button>
                )}
              </div>
              <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <span>¿Cuándo contaste lo de la planilla?</span>
                <Input
                  type="datetime-local"
                  value={horaDeLaPlanilla}
                  onChange={(e) => setHoraDeLaPlanilla(e.target.value)}
                  className="w-auto"
                />
              </label>
              <p className="mt-2 text-xs text-gris">
                La planilla lleva una columna "Código" o "Producto" y otra "Contado". Lo que dejes en blanco no se toca.
                Lo que subas queda escrito en su estante, para revisarlo y terminarlo.
              </p>
              {problemasDePlanilla.length > 0 && (
                <div role="alert" className="mt-3 rounded-lg border border-linea p-3 text-sm">
                  <div className="font-medium text-error">
                    {problemasDePlanilla.length === 1
                      ? '1 fila de la planilla no se pudo usar'
                      : `${problemasDePlanilla.length} filas de la planilla no se pudieron usar`}
                  </div>
                  <ul className="mt-1 max-h-32 overflow-auto text-gris">
                    {problemasDePlanilla.slice(0, 50).map((p) => (
                      <li key={`${p.fila}-${p.motivo}`}>
                        Fila {p.fila}: {p.motivo}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  )
}

/** "42 de 85", o "Listo · 120" en verde cuando se contó y se guardó entero. */
function AvanceDelEstante({ estante, activo }: { estante: Estante; activo: boolean }) {
  if (estante.listo) return <span className="shrink-0 text-[13px] font-semibold text-ok">Listo · {estante.total}</span>
  return (
    <span className={`shrink-0 text-[13px] tabular-nums ${activo ? '' : 'text-gris'}`}>
      {estante.contados} de {estante.total}
    </span>
  )
}

/**
 * UNA FILA DEL ESTANTE: nombre, lo que dice el sistema, lo contado con "−" y
 * "+" de 44 px (o "Contar" si todavía no se empieza) y cómo quedó.
 */
function FilaDelConteo({
  fila,
  valor,
  estado,
  destacada,
  enfocar,
  otroEstante,
  onIrAlEstante,
  onCambiar,
  onMover,
  onEmpezar,
  onEnter,
}: {
  fila: Fila
  /** Lo escrito o lo guardado en esta toma; `null` si no se ha contado. */
  valor: string | null
  estado: EstadoDeLaFila
  destacada: boolean
  enfocar: boolean
  /** El nombre del estante de la fila, si no es el que está elegido. */
  otroEstante: string | null
  onIrAlEstante: () => void
  onCambiar: (valor: string) => void
  onMover: (cuanto: number) => void
  onEmpezar: () => void
  /** Enter en la cantidad: lo que llegó de corrido (la ráfaga) y lo que había antes de ella. */
  onEnter: (rafaga: string, antes: string) => void
}) {
  const { producto } = fila
  /**
   * LA RÁFAGA DE LA PISTOLA. Teclea trece dígitos en unos milisegundos; una
   * persona, no. Se guarda lo que llegó de corrido y lo que había antes, para
   * devolver el número si resulta ser un código (sin importar dónde quedó el
   * cursor ni lo que ya estaba escrito).
   */
  const rafaga = useRef({ texto: '', antes: '0', ultima: 0 })
  const nota = notaDePresentaciones(producto)
  const Etiqueta = destacada ? 'div' : 'li'
  return (
    <Etiqueta className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[1fr_6rem_10rem_7.5rem]">
      <div className="min-w-0">
        <div className={`${destacada ? 'text-base font-semibold' : 'text-[15px] font-medium'} break-words`}>{producto.nombre}</div>
        {nota && <div className="text-xs text-grisclaro">{nota}</div>}
        {(fila.apagado || otroEstante !== null) && (
          <div className="text-xs text-gris">
            {fila.apagado && <span className="mr-2 font-medium">Apagado en este local</span>}
            {otroEstante !== null && (
              <button type="button" onClick={onIrAlEstante} className="min-h-6 font-medium text-acento underline">
                Es del estante {otroEstante}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="text-right text-[13px] text-gris">
        Sistema{' '}
        <span className="font-mono tabular-nums text-tinta">{cantidadConUnidad(fila.sistema, producto.unidad)}</span>
      </div>
      <div>
        {valor === null ? (
          <button
            type="button"
            onClick={onEmpezar}
            aria-label={`Contar ${producto.nombre}`}
            className="flex h-[46px] w-full items-center justify-center rounded-lg border border-dashed border-grisclaro/50 text-sm text-grisclaro transition-colors hover:border-acento hover:text-acento"
          >
            Contar
          </button>
        ) : (
          <div
            className={`flex h-[46px] items-center rounded-lg border bg-white focus-within:border-acento focus-within:ring-2 focus-within:ring-acento/20 ${
              destacada ? 'border-acento/30' : 'border-linea'
            }`}
          >
            <button
              type="button"
              aria-label={`Una menos de ${producto.nombre}`}
              onClick={() => onMover(-PASO_DEL_BOTON)}
              className="flex size-11 shrink-0 items-center justify-center text-xl text-tinta hover:text-acento"
            >
              −
            </button>
            <CampoCantidad
              estiloPropio
              aria-label={`Contado de ${producto.nombre}`}
              porUnidad={seCuentaDeAUno(producto.unidad)}
              value={valor}
              onChange={onCambiar}
              autoFocus={enfocar}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onEnter(rafaga.current.texto, rafaga.current.antes)
                  rafaga.current = { texto: '', antes: valor, ultima: 0 }
                  return
                }
                if (e.key.length !== 1) return
                const r = rafaga.current
                if (e.timeStamp - r.ultima > RAFAGA_MS) rafaga.current = { texto: '', antes: valor, ultima: 0 }
                rafaga.current.texto += e.key
                rafaga.current.ultima = e.timeStamp
              }}
              className="h-11 w-full min-w-0 bg-transparent text-center font-mono text-[17px] tabular-nums outline-none focus-visible:outline-none!"
            />
            <button
              type="button"
              aria-label={`Una más de ${producto.nombre}`}
              onClick={() => onMover(PASO_DEL_BOTON)}
              className="flex size-11 shrink-0 items-center justify-center text-xl text-tinta hover:text-acento"
            >
              +
            </button>
          </div>
        )}
      </div>
      <div className="text-right text-[13px]">
        <EstadoEnPalabras estado={estado} unidad={producto.unidad} />
      </div>
    </Etiqueta>
  )
}

function EstadoEnPalabras({ estado, unidad }: { estado: EstadoDeLaFila; unidad: string }) {
  switch (estado.tipo) {
    case 'calza':
      return <span className="font-semibold text-ok">Calza</span>
    case 'guardado':
      return <span className="font-semibold text-ok">Ajustado</span>
    case 'faltan':
    case 'sobran':
      return (
        <span className="font-semibold text-alerta">
          {estado.tipo === 'faltan' ? 'Faltan ' : 'Sobran '}
          <span className="font-mono tabular-nums">{cantidadConUnidad(estado.cuanto, unidad)}</span>
        </span>
      )
    case 'vencido':
      return (
        <span className="font-semibold text-alerta">
          Vuelve a contarlo
          <span className="block text-xs font-normal text-gris">Lo contaste hace más de 7 días</span>
        </span>
      )
    default:
      return <span className="text-gris">Sin contar</span>
  }
}

/** Lo que pasó al guardar, en palabras: cuántos se corrigieron y cuáles no se pudieron. */
function ResultadoDelGuardado({
  resultado,
  nombreDe,
}: {
  resultado: ResultadoDelConteo
  nombreDe: (id: string) => string
}) {
  const conProblema = resultado.lineas.filter((l) => l.estado === 'no-se-pudo' || l.estado === 'sin-ficha')
  const enPlata = diferenciaEnPalabras(resultado.diferencia, clp)
  // Los que más plata movieron, para saber dónde mirar primero.
  const losQueMas = (resultado.diferencia?.productos ?? []).filter((p) => p.plata !== null && p.plata !== 0).slice(0, 5)
  return (
    <Card className="mb-4 p-4">
      <div className="text-sm font-semibold">Conteo guardado</div>
      <p className="mt-1 text-sm text-tinta">
        {resultado.corregidos} {resultado.corregidos === 1 ? 'producto corregido' : 'productos corregidos'},{' '}
        {resultado.coinciden} {resultado.coinciden === 1 ? 'calzaba' : 'calzaban'} con el sistema. Queda anotado en la
        Bitácora.
      </p>
      {/* LA DIFERENCIA EN PLATA (24-10-2026): el servidor la medía, la pantalla no la decía. */}
      {enPlata !== null && (
        <div className={`mt-3 rounded-lg px-3 py-2 text-sm ${enPlata.grande ? 'bg-error/10' : 'bg-bgsoft'}`}>
          <div className="font-medium">{enPlata.titular}</div>
          {enPlata.detalle && <div className="text-gris">{enPlata.detalle}</div>}
          {enPlata.grande && (
            <div className="mt-1">Es una diferencia grande: le avisamos al dueño en la campana.</div>
          )}
          {losQueMas.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {losQueMas.map((p) => (
                <li key={p.productoId} className="flex justify-between gap-3">
                  <span className="text-gris">
                    {p.descripcion} ({p.diferencia > 0 ? `+${p.diferencia}` : p.diferencia})
                  </span>
                  <span className="font-mono tabular-nums">{clp(p.plata ?? 0)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {conProblema.length > 0 && (
        <div role="alert" className="mt-2 text-sm">
          <div className="font-medium text-error">
            {conProblema.length === 1 ? '1 producto no se guardó' : `${conProblema.length} productos no se guardaron`}
          </div>
          <ul className="mt-1 text-gris">
            {conProblema.map((l) => (
              <li key={l.productoId}>
                {nombreDe(l.productoId)}:{' '}
                {l.estado === 'sin-ficha' ? 'no lleva stock en este local.' : (l.mensaje ?? 'no se pudo guardar.')}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-gris">Siguen escritos en su estante: corrígelos y vuelve a terminarlo.</p>
        </div>
      )}
    </Card>
  )
}

/** "2026-10-19T09:30" en la hora del aparato, que es lo que muestra un campo de fecha y hora. */
function horaLocalParaElCampo(fecha: Date): string {
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}T${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`
}
