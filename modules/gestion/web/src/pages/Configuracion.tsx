import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  configApi,
  aplicarAcento,
  type Configuracion as Config,
  type Configuracion,
  type DatosNegocioInput,
  type Terminologia,
  type VerificacionRut,
  RUBROS,
} from '../api/config'
import { emisorApi, type Emisor } from '../api/emisor'
import { PuestaEnMarchaFiscal } from '../components/PuestaEnMarchaFiscal'
import { AvisoDelAltaEnElSii } from '../components/AvisoDelAltaEnElSii'
import { BoletasNoAceptadasCard } from '../components/BoletasNoAceptadasCard'
import { LocalesCard } from '../components/LocalesCard'
import { DireccionDelNegocioCard } from '../components/DireccionDelNegocioCard'
import { RubroDelNegocioCard } from '../components/RubroDelNegocioCard'
import { PlanYConsumoCard } from '../components/PlanYConsumoCard'
import { ModulosCard } from '../components/ModulosCard'
import { CircuitoDespachoCard } from '../components/CircuitoDespachoCard'
import { CostoAutomaticoCard } from '../components/CostoAutomaticoCard'
import { TopeDescuentoCard } from '../components/TopeDescuentoCard'
import { FinDelDiaCard } from '../components/FinDelDiaCard'
import { BalanzaCard } from '../components/BalanzaCard'
import { MaquinasPestana } from '../components/MaquinasPestana'
import { RolloDeLaImpresoraCard } from '../components/RolloDeLaImpresoraCard'
import { CajaParaElComputadorCard } from '../components/CajaParaElComputadorCard'
import { MuestraDeColor } from '../components/MuestraDeColor'
import { useFetch } from '../lib/useFetch'
import { PALETA_DE_MARCA } from '../lib/paleta'
import { formatearRut, normalizarRut, pareceDePersona, rutValido } from '../lib/rut'
import {
  ajusteDelEmisor,
  direccionEnUnaLinea,
  fichaDelNegocio,
  loQueFalta,
  rutQueEmite,
} from '../lib/ficha-del-negocio'
import { pestanaDeLaDireccion } from '../lib/pestana-de-la-direccion'
import { fecha } from '../lib/format'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'
import { leerActividades, textoDeActividades } from '../lib/actividades-economicas'
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  Loading,
  PageHeader,
  Select,
} from '../components/ui'

/**
 * CÓMO SE PROBÓ EL RUT, en palabras. Las tres pruebas no valen lo mismo y el
 * comerciante tiene derecho a saber cuál tiene: figurar en un padrón público es
 * bastante menos que haber emitido un documento con su certificado digital.
 */
const COMO_SE_PROBO: Record<'padron_dte' | 'caf' | 'dte_aceptado', string> = {
  padron_dte: 'figura en el registro del SII',
  caf: 'tus folios están a este nombre',
  dte_aceptado: 'emitiste un documento aceptado',
}

/**
 * Los términos editables, con la ayuda de qué renombra cada uno.
 *
 * "Unidad" no está: ninguna pantalla la usa, y cambiarla por "Botella" no
 * cambiaba nada. Ofrecer algo que no hace lo que dice es peor que no
 * ofrecerlo; vuelve el día que una pantalla la muestre.
 */
const TERMINOS: { clave: keyof Terminologia; label: string; ayuda: string }[] = [
  { clave: 'terminoVenta', label: 'Venta', ayuda: 'El menú "Mis ventas" y los totales del Resumen' },
  { clave: 'terminoCliente', label: 'Cliente', ayuda: 'El menú y los títulos de Clientes' },
  { clave: 'terminoProducto', label: 'Producto', ayuda: 'El menú, el buscador de Vender y el catálogo' },
  { clave: 'terminoRemito', label: 'Guía de despacho', ayuda: 'El menú y los títulos de despacho' },
]

export function Configuracion() {
  const { data, loading, error, reload } = useFetch<Config>(() => configApi.get())
  const [primario, setPrimario] = useState('#0070f3')
  /**
   * El color secundario ya NO se elige en pantalla: no lo usa ninguna vista
   * desde que la aplicación quedó con un solo acento. Se sigue leyendo y
   * mandando tal cual vino, porque el endpoint espera los dos; el día que ese
   * contrato cambie, se va.
   */
  const [secundario, setSecundario] = useState('#00d4ff')
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [terminos, setTerminos] = useState<Terminologia | null>(null)
  const [guardandoTerm, setGuardandoTerm] = useState(false)
  const { refrescarConfig, user } = useAuth()
  const [pestana, setPestana] = useState<Pestana>(() => pestanaDeLaUrl())
  function cambiarPestana(p: Pestana) {
    setPestana(p)
    window.history.replaceState(null, '', `#${p}`)
  }
  useEffect(() => {
    const alCambiar = () => setPestana(pestanaDeLaUrl())
    window.addEventListener('hashchange', alCambiar)
    return () => window.removeEventListener('hashchange', alCambiar)
  }, [])
  // Un enlace a `/configuracion?pestana=plan` tocado estando ya acá (el botón
  // del aviso de arriba) no remonta la pantalla: sin esto no cambiaba de pestaña.
  const { key: navegacion } = useLocation()
  useEffect(() => setPestana(pestanaDeLaUrl()), [navegacion])

  useEffect(() => {
    if (data) {
      setPrimario(data.colorPrimario)
      setSecundario(data.colorSecundario)
      setTerminos(data.terminologia)
    }
  }, [data])

  /** Solo se mandan los que cambiaron: el endpoint es parcial. */
  async function guardarTerminologia() {
    if (!terminos || !data) return
    const cambios: Partial<Terminologia> = {}
    for (const { clave } of TERMINOS) {
      const valor = terminos[clave].trim()
      if (valor && valor !== data.terminologia[clave]) cambios[clave] = valor
    }
    if (Object.keys(cambios).length === 0) {
      toast('No hay cambios que guardar')
      return
    }
    setGuardandoTerm(true)
    try {
      await configApi.terminologia(cambios)
      toast('Terminología actualizada')
      reload()
      // Sin esto el menú sigue con los nombres viejos: la navegación lee la
      // config del contexto de auth, no la de esta pantalla.
      await refrescarConfig()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo guardar la terminología', 'error')
    } finally {
      setGuardandoTerm(false)
    }
  }

  async function guardarColores() {
    setSaveErr(null)
    setSaving(true)
    try {
      await configApi.colores(primario, secundario)
      aplicarAcento(primario)
      reload()
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <Loading />
  if (error) return <ErrorBox message={error} />
  if (!data) return null


  return (
    <div>
      <PageHeader
        title="Configuración"
        subtitle={`Tu negocio es ${RUBROS.find((r) => r.codigo === data.rubro)?.nombre.toLowerCase() ?? data.rubro}. Acá se ajusta cómo trabaja el sistema.`}
      />

      {/*
        POR PESTAÑAS, con lo del negocio primero. Antes era una sola página de
        diez pantallas de largo con ocho botones de guardar, y lo primero que se
        veía era el color de la marca; el RUT del negocio, que es lo que la lista
        de "Para dejar todo andando" manda a cargar, estaba a una pantalla y media.
      */}
      <div role="tablist" aria-label="Secciones de la configuración" className="mb-5 flex flex-wrap gap-1.5 border-b border-linea">
        {/* Máquinas es solo para administradores: conectar una cuenta de cobro
            no es algo que decida quien atiende. El backend lo hace valer igual. */}
        {PESTANAS.filter((p) => p.id !== 'maquinas' || user?.esAdmin).map((p) => (
          <button
            key={p.id}
            role="tab"
            data-recorrido={p.id === 'negocio' ? 'config-negocio' : p.id === 'sii' ? 'config-sii' : undefined}
            data-ph-capture-attribute-elemento={p.id === 'negocio' ? 'config-negocio' : p.id === 'sii' ? 'config-sii' : undefined}
            aria-selected={pestana === p.id}
            onClick={() => cambiarPestana(p.id)}
            className={`-mb-px min-h-11 rounded-t-lg border-b-2 px-4 text-sm font-medium transition-colors ${
              pestana === p.id ? 'border-acento text-tinta' : 'border-transparent text-gris hover:text-tinta'
            }`}
          >
            {p.nombre}
          </button>
        ))}
      </div>

      {/* El RUT, la razón social y el correo los cambia un administrador: el
          servidor lo exige desde el 19-10-2026. */}
      {pestana === 'negocio' && !user?.esAdmin && (
        <p className="mb-4 text-sm text-gris">Los datos del negocio los cambia un administrador. Acá puedes mirarlos.</p>
      )}
      {pestana === 'negocio' && (
        <div className={`grid grid-cols-1 gap-4 lg:grid-cols-2 ${user?.esAdmin ? '' : 'pointer-events-none opacity-60'}`}>
          <NegocioCard />
          <div className="space-y-4">
            <DireccionDelNegocioCard />
            <RubroDelNegocioCard rubro={data.rubro} alCambiar={reload} />
          </div>
        </div>
      )}

      {pestana === 'modulos' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ModulosCard />
          <div className="space-y-4">
            <CircuitoDespachoCard />
            <CostoAutomaticoCard />
            <BalanzaCard />
            <TopeDescuentoCard />
            <FinDelDiaCard />
          </div>
        </div>
      )}

      {/* Los locales van con el plan, como dice la pestaña: el plan dice cuántos
          se pueden abrir, y la pestaña se llamaba "Plan y locales" sin locales. */}
      {pestana === 'plan' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PlanYConsumoCard />
          <LocalesCard />
        </div>
      )}

      {/* En el orden en que se hace: datos fiscales, certificado, folios y
          encender. El orden y la guía viven en PuestaEnMarchaFiscal. */}
      {pestana === 'sii' && (
        <>
          {/* El que recién se registró y dijo que emite: qué hacer acá, y la salida. */}
          <AvisoDelAltaEnElSii />
          {/* Cuando el SII rechazó un envío entero: mandarlas todas de nuevo (punto 2). */}
          <BoletasNoAceptadasCard />
          <PuestaEnMarchaFiscal datosFiscales={(alGuardar) => <EmisorCard alGuardar={alGuardar} />} />
        </>
      )}

      {pestana === 'apariencia' && (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* A TODO EL ANCHO, con la vista previa grande. En media columna la
            pantalla de ejemplo quedaba tan chica que no se entendía qué
            mostraba. El orden es el del trabajo: elegir, mirar y guardar. */}
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-1 font-semibold">Identidad visual</h2>
          <p className="mb-4 text-xs text-gris">
            Un solo color de marca, y tiñe toda la aplicación. Los de la lista están medidos: el
            texto blanco encima se lee en cualquier pantalla, incluso en una tablet con sol.
          </p>

          <div className="max-w-md">
            {/*
              UNA LISTA, NO UN CÍRCULO DE INFINITOS COLORES.
              El selector libre terminaba siempre en uno de dos lugares: un celeste
              que no se lee, o el mismo azul de todos. Con la lista, cualquier
              opción que elija el cliente funciona, y de paso el nombre le dice
              para qué rubro suele quedar bien.
            */}
            <Field label="Color de la marca">
              <Select
                value={primario}
                onChange={(e) => {
                  setPrimario(e.target.value)
                  aplicarAcento(e.target.value)
                }}
              >
                {/* El color que ya tenía cargado, si no es de la lista: cambiarlo
                    en silencio sería pisarle la marca sin avisar. */}
                {!PALETA_DE_MARCA.some((c) => c.hex.toLowerCase() === primario.toLowerCase()) && (
                  <option value={primario}>El que tienes puesto ({primario})</option>
                )}
                {PALETA_DE_MARCA.map((c) => (
                  <option key={c.hex} value={c.hex}>
                    {c.nombre} · {c.sugerido}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {/* CÓMO SE VE: la pantalla de Vender con el color elegido. Un
              cuadrado de color no dice nada; el botón de cobrar sí (ver
              `MuestraDeColor`). */}
          <div className="mt-5">
            <MuestraDeColor />
          </div>

          {saveErr && (
            <div className="mt-3">
              <ErrorBox message={saveErr} />
            </div>
          )}
          <Button className="mt-4" onClick={guardarColores} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar colores'}
          </Button>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 font-semibold">Terminología</h2>
          <p className="mb-4 text-xs text-gris">
            Cómo se llaman las cosas en tu negocio. Se usa en los menús y los títulos; los documentos
            con nombre legal (boleta, factura, nota de crédito) no cambian nunca.
          </p>
          <div className="space-y-3">
            {TERMINOS.map(({ clave, label, ayuda }) => (
              <Field key={clave} label={label}>
                <Input
                  value={terminos?.[clave] ?? ''}
                  onChange={(e) =>
                    setTerminos((prev) => (prev ? { ...prev, [clave]: e.target.value } : prev))
                  }
                />
                <span className="mt-1 block text-xs text-grisclaro">{ayuda}</span>
              </Field>
            ))}
          </div>
          <Button className="mt-4" onClick={guardarTerminologia} disabled={guardandoTerm}>
            {guardandoTerm ? 'Guardando…' : 'Guardar terminología'}
          </Button>
        </Card>

        {/* El rollo de la impresora: es de ESTE equipo y no del negocio, así
            que no tiene botón de guardar; se aplica al elegirlo. */}
        <RolloDeLaImpresoraCard />

        {/* El programa que imprime directo, sin la ventana de imprimir. */}
        <CajaParaElComputadorCard />

      </div>
      )}

      {/* Las máquinas de tarjetas. Se llega directo con `?pestana=maquinas`,
          que es por donde vuelve Mercado Pago después de conectar la cuenta. */}
      {pestana === 'maquinas' &&
        (user?.esAdmin ? (
          <MaquinasPestana />
        ) : (
          <p className="text-sm text-gris">Solo un administrador puede conectar máquinas de tarjetas.</p>
        ))}
    </div>
  )
}

const PESTANAS = [
  { id: 'negocio', nombre: 'Mi negocio' },
  { id: 'modulos', nombre: 'Módulos' },
  { id: 'plan', nombre: 'Plan y locales' },
  { id: 'sii', nombre: 'SII' },
  { id: 'apariencia', nombre: 'Apariencia y palabras' },
  { id: 'maquinas', nombre: 'Máquinas' },
] as const
type Pestana = (typeof PESTANAS)[number]['id']

/**
 * La pestaña vive en el hash de la URL: un enlace a "#sii" abre directo ahí y volver atrás la conserva.
 * Sin hash se lee `?pestana=`, que es por donde vuelve la pasarela de pago (ver `pestanaDeLaDireccion`).
 */
function pestanaDeLaUrl(): Pestana {
  return pestanaDeLaDireccion(
    window.location.hash,
    window.location.search,
    PESTANAS.map((p) => p.id),
    'negocio',
  )
}

/**
 * LOS TOPES QUE VALIDA EL SERVIDOR, para que el campo no deje escribir algo que
 * va a hacer fallar el guardado ENTERO. La dirección viaja en una sola línea
 * ("calle, comuna") contra un tope de 200, así que las dos casillas se reparten
 * esos 200 con la coma y el espacio adentro.
 */
const TOPE_RAZON_SOCIAL = 160
const TOPE_GIRO = 160
const TOPE_CALLE = 150
const TOPE_COMUNA = 48

/**
 * LA ÚNICA FICHA DEL NEGOCIO. Se carga acá y no se vuelve a pedir.
 *
 * El RUT, la razón social, el giro y la dirección se pedían dos veces: acá y
 * otra vez en "Datos fiscales", con un botón para copiarlos de un lado al otro
 * que nadie apretaba. Los dos quedaban distintos, y el que salía impreso era el
 * de "Datos fiscales", así que corregir acá no cambiaba la boleta: se veía
 * arreglado y no lo estaba. Ahora se escriben una sola vez y, cuando ya hay
 * datos fiscales cargados, el guardado corrige también los del papel.
 */
function NegocioCard() {
  const { data, loading, reload } = useFetch<Configuracion>(() => configApi.get())
  /** Los datos de la pestaña SII, para no pedir dos veces lo que ya se cargó ahí. */
  const emisorQ = useFetch<Emisor | null>(() => emisorApi.get())
  const [form, setForm] = useState<DatosNegocioInput>({})
  const [logo, setLogo] = useState<string | null | undefined>(undefined)
  /**
   * El RUT va aparte del resto del formulario porque se muestra formateado
   * (12.345.678-9) y se guarda normalizado. Mezclarlo obligaría a formatear y
   * desformatear en cada tecla.
   */
  const [rut, setRut] = useState('')
  /**
   * LA COMUNA, EN SU PROPIA CASILLA. Sale impresa aparte en la boleta y viaja
   * sola en el XML del SII (`CmnaOrigen`), así que se pregunta sola. Deducirla
   * de lo que venga después de la última coma de la dirección convertía
   * "Los Aromos 450, Tomé, Local 2" en la comuna "Local 2", sin avisar. Va
   * aparte del resto del formulario porque el negocio guarda la dirección en
   * una sola línea y las dos se juntan recién al mandarla.
   */
  const [comuna, setComuna] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  /** La última respuesta del SII, para poder decir las tres cosas distintas. */
  const [verificacion, setVerificacion] = useState<VerificacionRut | null>(null)
  const [comprobando, setComprobando] = useState(false)

  useEffect(() => {
    if (!data) return
    // UN SOLO VALOR POR CAMPO, y manda el que sale impreso. La razón social, el
    // giro y la dirección vienen de los datos fiscales cuando ya están
    // cargados: son los que el SII vio en cada boleta. El RUT siempre de acá,
    // que es el ancla con la que se comprueba el negocio y se acepta el CAF.
    const ficha = fichaDelNegocio(data, emisorQ.data ?? null)
    setForm({
      nombreFantasia: data.nombreFantasia ?? '',
      direccion: ficha.direccion,
      telefono: data.telefonoNegocio ?? '',
      mensajePie: data.mensajePieTicket ?? '',
      razonSocial: ficha.razonSocial,
      giro: ficha.giro,
      email: data.emailNegocio ?? '',
      tipoContribuyente: data.tipoContribuyente ?? 'empresa',
    })
    setRut(ficha.rut === '' ? '' : formatearRut(ficha.rut))
    setComuna(ficha.comuna)
    setLogo(undefined)
    setVerificacion(null)
  }, [data, emisorQ.data])

  /** El logo actual: el recién elegido si lo hay, si no el guardado. */
  const logoVisible = logo !== undefined ? logo : (data?.logo ?? null)

  function elegirLogo(archivo: File) {
    setError(null)
    // 200 KB, el mismo tope que valida el servidor: mejor decirlo acá que
    // subir 3 MB para que lo rechacen.
    if (archivo.size > 140 * 1024) {
      setError('La imagen pesa demasiado. Usa una más chica (hasta 140 KB).')
      return
    }
    const lector = new FileReader()
    lector.onload = () => setLogo(String(lector.result))
    lector.onerror = () => setError('No se pudo leer la imagen')
    lector.readAsDataURL(archivo)
  }

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      // Vacío se manda como null: es "sácalo", no "no lo toques".
      const oNull = (v?: string | null) => (v && v.trim() !== '' ? v.trim() : null)
      // El negocio guarda la dirección en una línea, que es como se lee en el
      // ticket. Las dos casillas se juntan recién acá.
      const calle = (form.direccion ?? '').trim()
      const laComuna = comuna.trim()
      await configApi.negocio({
        nombreFantasia: oNull(form.nombreFantasia),
        direccion: oNull(direccionEnUnaLinea(calle, laComuna)),
        telefono: oNull(form.telefono),
        mensajePie: oNull(form.mensajePie),
        rut: rut.trim() === '' ? null : normalizarRut(rut),
        tipoContribuyente: form.tipoContribuyente ?? null,
        razonSocial: oNull(form.razonSocial),
        giro: oNull(form.giro),
        email: oNull(form.email),
        ...(logo !== undefined ? { logo } : {}),
      })
      /*
        Y LO QUE SALE IMPRESO SE CORRIGE JUNTO.
        La razón social que sale en la boleta vive en los datos fiscales, no
        acá. Antes había que acordarse de ir a copiarla a mano, y el que no se
        acordaba seguía imprimiendo el nombre viejo con la pantalla diciéndole
        que ya lo había arreglado.
      */
      const ajuste = ajusteDelEmisor(
        emisorQ.data ?? null,
        {
          rut: rut.trim() === '' ? '' : (normalizarRut(rut) ?? ''),
          razonSocial: (form.razonSocial ?? '').trim(),
          giro: (form.giro ?? '').trim(),
          direccion: calle,
          comuna: laComuna,
        },
        // NO ES LO MISMO "NO TIENE DATOS FISCALES" QUE "NO PUDIMOS PREGUNTAR".
        // Con un corte de red los dos llegan vacíos, y tratarlos igual deja la
        // boleta saliendo con el nombre viejo y la pantalla diciendo que quedó
        // arreglado.
        emisorQ.error === null && !emisorQ.loading,
      )
      let tambienElPapel = false
      /** Lo que salió mal con lo impreso, para no cantar victoria en verde. */
      let problema: string | null = null
      if (ajuste.estado === 'actualizar') {
        try {
          await emisorApi.guardar(ajuste.emisor)
          emisorQ.reload()
          tambienElPapel = true
        } catch (e) {
          // Lo del negocio YA quedó guardado. Decirle "no se pudo guardar" a
          // secas lo mandaría a escribirlo todo de nuevo.
          problema = `Guardamos los datos del negocio, pero no pudimos corregir los que salen impresos: ${
            e instanceof Error ? e.message : 'no se pudo guardar'
          }. Revísalos en la pestaña SII.`
        }
      }
      if (ajuste.estado === 'faltan_datos') {
        problema = `Los datos que salen impresos quedaron como estaban: falta ${ajuste.falta.join(', ')}.`
      }
      if (ajuste.estado === 'no_se_pudo_revisar') {
        problema =
          'Guardamos los datos del negocio, pero no pudimos revisar los que salen impresos en tus boletas. Vuelve a guardar en un rato.'
      }
      if (problema !== null) setError(problema)
      toast(
        tambienElPapel
          ? 'Datos del negocio guardados, y también los que salen impresos'
          : problema !== null
            ? 'Datos del negocio guardados, pero los que salen impresos quedaron como estaban'
            : 'Datos del negocio guardados',
        problema !== null ? 'error' : 'ok',
      )
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  /** Cada casilla trae su ejemplo, como el RUT, la razón social y la comuna. */
  const campo = (
    clave: keyof DatosNegocioInput,
    label: string,
    { ejemplo, ayuda, tope }: { ejemplo: string; ayuda?: string; tope?: number },
  ) => (
    <Field label={label}>
      <Input
        value={(form[clave] as string) ?? ''}
        maxLength={tope}
        onChange={(e) => setForm((f) => ({ ...f, [clave]: e.target.value }))}
        placeholder={ejemplo}
      />
      {ayuda && <span className="mt-1 block text-xs text-grisclaro">{ayuda}</span>}
    </Field>
  )

  const rutEscrito = rut.trim() !== ''
  const rutMalo = rutEscrito && !rutValido(rut)
  /**
   * El sello del SII vale para el RUT GUARDADO. Mientras se está escribiendo
   * otro, el sello se esconde: seguir mostrándolo al lado de un número distinto
   * diría que el SII confirmó algo que no confirmó.
   */
  const verificadoEl =
    data?.rutVerificadoEl != null && normalizarRut(rut) === data.rutNegocio
      ? data.rutVerificadoEl
      : null
  /** El RUT en pantalla todavía no es el guardado: no hay qué comprobar aún. */
  const rutCambiado = normalizarRut(rut) !== (data?.rutNegocio ?? null)
  /**
   * Ya le preguntamos al SII y todavía no figura. El estado se conserva entre
   * visitas: sin esto, el comerciante entraba al otro día y volvía a ver
   * "todavía sin comprobar", como si nadie estuviera haciendo nada.
   */
  const esperandoAlSii =
    verificadoEl === null && !rutCambiado && (data?.rutConsultadoEl ?? null) !== null
  /** El número parece de un tipo y el comerciante eligió el otro. */
  const deLaPersona = pareceDePersona(rut)
  const tipoNoCuadra =
    deLaPersona !== null && deLaPersona !== (form.tipoContribuyente === 'persona')

  async function comprobarConElSii() {
    setComprobando(true)
    setVerificacion(null)
    try {
      const r = await configApi.verificarRut()
      setVerificacion(r)
      if (r.resultado === 'figura') {
        toast('El SII confirmó tu RUT')
        reload()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo consultar')
    } finally {
      setComprobando(false)
    }
  }

  return (
    <Card className="p-5">
      {/* "EJ.:" EN CADA EJEMPLO DE LOS CAMPOS. En gris claro, "12.345.678-9" y
          "Comercial Los Andes SpA" se veían como datos ya cargados, y el dueño
          creía tener el RUT puesto mientras el Resumen le decía que faltaba. */}
      <h2 className="mb-1 font-semibold">Tu negocio</h2>
      <p className="mb-4 text-xs text-gris">
        Quién eres ante el SII y ante tu cliente. Lo que cargas acá sale impreso en tus boletas y
        no se vuelve a pedir en Datos fiscales.
      </p>

      {loading ? (
        <Loading />
      ) : (
        <div className="space-y-3">
          {/* CON QUÉ RUT FACTURA. En Chile no es un detalle: el que recién parte
              factura con su RUT de persona y una SpA con el de la empresa. Es
              el mismo campo y significan cosas distintas. */}
          <Field label="Facturas como">
            <Select
              value={form.tipoContribuyente ?? 'empresa'}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  tipoContribuyente: e.target.value as 'persona' | 'empresa',
                }))
              }
            >
              <option value="empresa">Empresa, con RUT de la empresa</option>
              <option value="persona">Persona, con mi propio RUT</option>
            </Select>
            {/* EL NÚMERO DICE DE QUÉ TIPO ES. En Chile los RUT de personas van
                por debajo de los 50 millones y los de empresas de ahí para
                arriba. Elegir "Empresa" y escribir el RUT propio es la
                confusión más común del alta, y sin esto no se nota hasta que el
                SII rechaza el primer documento.

                AVISA, NO BLOQUEA: es una convención del SII, no una ley, y
                quien de verdad sabe cuál usa es el dueño. */}
            {tipoNoCuadra && (
              <span className="mt-1 block text-xs text-alerta">
                {form.tipoContribuyente === 'persona'
                  ? 'Ese número parece de una empresa, no de una persona. Revisa cuál de los dos vas a usar para facturar.'
                  : 'Ese número parece de una persona, no de una empresa. Si vas a facturar con tu propio RUT, elige "Persona".'}
              </span>
            )}
          </Field>

          <Field label={form.tipoContribuyente === 'persona' ? 'Tu RUT' : 'RUT de la empresa'}>
            <Input
              value={rut}
              onChange={(e) => setRut(formatearRut(e.target.value))}
              placeholder="Ej.: 12.345.678-9"
              inputMode="text"
              aria-invalid={rutMalo}
            />
            {/* EL DÍGITO SE REVISA MIENTRAS SE ESCRIBE. Uno mal tipeado no se
                nota nunca: la venta sale, el ticket se imprime, y semanas
                después el SII rechaza el sobre entero.

                PERO NO DECIMOS "RUT CORRECTO". El dígito solo prueba que el
                número está bien formado, no que sea de alguien: 12.345.678-5
                cumple la regla y no es de nadie. Quien puede probarlo es el
                SII, aceptando un documento emitido con ese RUT, así que ese
                sello se muestra aparte y con su fecha. */}
            <span
              className={`mt-1 block min-h-[16px] text-xs ${rutMalo ? 'text-error' : 'text-gris'}`}
            >
              {rutMalo
                ? 'Ese RUT no puede existir: revisa el número o el dígito.'
                : rutEscrito
                  ? 'El número está bien escrito.'
                  : ''}
            </span>
            {/* EL SELLO DEL SII. Acá está la diferencia entre "el número está
                bien escrito" y "este RUT es de alguien": lo segundo solo lo
                puede decir el SII, y se le pregunta con el botón. */}
            {/* EL CAMPO VACÍO TAMBIÉN TIENE QUE HABLAR. Antes, quien entraba
                por primera vez veía un campo en blanco y nada que le dijera
                para qué sirve ni si es urgente. Las dos frases que necesita
                son: para qué lo vamos a usar, y qué NO se frena si no lo carga. */}
            {!rutEscrito && (
              <span className="mt-1 block text-xs text-gris">
                Lo necesitas para emitir boletas y facturas. Para vender, cobrar y llevar la
                mercadería no hace falta.
              </span>
            )}
            {rutEscrito && !rutMalo && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {verificadoEl !== null ? (
                  <span className="text-xs text-ok">
                    Confirmado por el SII el {fecha(verificadoEl)}
                    {data?.rutVerificadoPor ? ` (${COMO_SE_PROBO[data.rutVerificadoPor]})` : ''}.
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={comprobarConElSii}
                      disabled={comprobando || rutCambiado}
                      className="rounded-lg border border-linea px-2.5 py-1 text-xs font-medium transition-colors hover:border-acento hover:text-acento disabled:cursor-not-allowed disabled:text-grisclaro disabled:hover:border-linea"
                    >
                      {comprobando
                        ? 'Consultando al SII'
                        : esperandoAlSii
                          ? 'Preguntar de nuevo'
                          : 'Comprobar con el SII'}
                    </button>
                    <span className="text-xs text-gris">
                      {rutCambiado
                        ? 'Guarda el RUT y después lo comprobamos.'
                        : esperandoAlSii
                          ? 'Esperando al SII. Lo revisamos por ti.'
                          : 'Todavía sin comprobar.'}
                    </span>
                  </>
                )}
              </div>
            )}
            {/* LAS TRES RESPUESTAS SE DICEN DISTINTO. "No figura" no es "no
                existe", y "no pudimos preguntar" no es ninguna de las dos. */}
            {verificacion !== null && verificacion.resultado !== 'figura' && (
              <span
                className={`mt-1 block text-xs ${
                  verificacion.resultado === 'no_figura' ? 'text-alerta' : 'text-gris'
                }`}
              >
                {verificacion.resultado === 'no_figura'
                  ? 'El SII todavía no te tiene entre quienes emiten boletas y facturas electrónicas.'
                  : 'No pudimos preguntarle al SII en este momento. Puedes seguir e intentar más tarde.'}
              </span>
            )}
            {/* NO ES UN CALLEJÓN SIN SALIDA, Y HAY QUE DECIRLO.
                El que recién parte no figura porque todavía no pidió la
                autorización al SII: es el caso NORMAL, no un error. Se le dice
                qué falta, que puede trabajar igual mientras tanto, y que no
                tiene que acordarse de nada porque lo revisamos nosotros. */}
            {(verificacion?.resultado === 'no_figura' || esperandoAlSii) && (
              <div className="mt-2 rounded-lg border border-alertalinea bg-alertabg p-3 text-xs leading-relaxed text-tinta">
                {/* En dos frases y no en cuatro párrafos: lo mismo, leído de
                    una pasada antes de llegar al campo siguiente. */}
                <p className="font-semibold">Puedes usar todo el sistema igual: solo queda pendiente emitir boletas y facturas electrónicas.</p>
                <p className="mt-1 text-gris">
                  Para eso pídele al SII la autorización de facturación electrónica con tu clave
                  tributaria (suele tardar unas semanas). Lo revisamos cada semana y te avisamos
                  cuando te reconozca
                  {data?.rutConsultadoEl ? `; la última vez fue el ${fecha(data.rutConsultadoEl)}` : ''}.
                </p>
              </div>
            )}
            {/* EL NOMBRE LEGAL, COMO LO TIENE EL SII. Importa sobre todo con las
                personas: el SII las registra con los apellidos primero y casi
                nadie sabe cómo quedó escrito su propio nombre ahí. El documento
                tiene que salir con ese nombre, así que se ofrece copiarlo. */}
            {verificacion?.razonSocialDifiere === true && verificacion.razonSocialSii !== null && (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-xs text-alerta">
                  Para el SII este RUT es {verificacion.razonSocialSii}.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({ ...f, razonSocial: verificacion.razonSocialSii }))
                  }
                  className="rounded-lg border border-linea px-2.5 py-1 text-xs font-medium transition-colors hover:border-acento hover:text-acento"
                >
                  Usar el nombre del SII
                </button>
              </div>
            )}
          </Field>

          <Field
            label={form.tipoContribuyente === 'persona' ? 'Tu nombre completo' : 'Razón social'}
          >
            <Input
              value={(form.razonSocial as string) ?? ''}
              maxLength={TOPE_RAZON_SOCIAL}
              onChange={(e) => setForm((f) => ({ ...f, razonSocial: e.target.value }))}
              placeholder={
                form.tipoContribuyente === 'persona' ? 'Ej.: Rosa Pérez Soto' : 'Ej.: Comercial Los Andes SpA'
              }
            />
            <span className="mt-1 block text-xs text-grisclaro">
              El nombre legal, como figura en el SII. Puede ser distinto del nombre del local.
            </span>
          </Field>

          {campo('giro', 'Giro', {
            ejemplo: 'Ej.: Venta al por menor de abarrotes',
            ayuda: 'A qué se dedica el negocio, como lo declaraste en el SII',
            tope: TOPE_GIRO,
          })}

          {/* LA DIRECCIÓN, UNA SOLA VEZ Y EN DOS CASILLAS. La misma que sale en
              el ticket y en la boleta. El SII las quiere separadas, así que se
              preguntan separadas: adivinar la comuna cortando la dirección en
              la última coma convertía el número de local en la comuna del XML.
              "Dirección del local" y no "del negocio": al lado hay una tarjeta
              llamada así que es la dirección de internet, no la de la calle. */}
          {campo('direccion', 'Dirección del local', {
            ejemplo: 'Ej.: Los Aromos 450',
            ayuda: 'La calle y el número que declaraste en el SII',
            tope: TOPE_CALLE,
          })}

          <Field label="Comuna">
            <Input
              value={comuna}
              maxLength={TOPE_COMUNA}
              onChange={(e) => setComuna(e.target.value)}
              placeholder="Ej.: Tomé"
            />
            <span className="mt-1 block text-xs text-grisclaro">
              Sale impresa en tus boletas y es la que el SII recibe con cada documento.
            </span>
          </Field>

          <Field label="Correo del negocio">
            <Input
              type="email"
              value={(form.email as string) ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="Ej.: contacto@minegocio.cl"
            />
            <span className="mt-1 block text-xs text-grisclaro">
              A dónde te escribimos, y a dónde tu cliente pide su copia de la boleta.
            </span>
          </Field>

          <div className="border-t border-linea pt-3 text-xs font-medium text-gris">
            Lo que sale en el ticket
          </div>

          {campo('nombreFantasia', 'Nombre del local', {
            ejemplo: 'Ej.: Minimarket Los Andes',
            ayuda: 'Si es distinto de la razón social',
          })}
          {campo('telefono', 'Teléfono', {
            ejemplo: 'Ej.: +56 9 1234 5678',
            ayuda: 'Para que el cliente pueda llamar por un cambio',
          })}
          {campo('mensajePie', 'Mensaje del pie', {
            ejemplo: 'Ej.: Cambios dentro de 30 días con boleta',
            ayuda: 'Sale al final de cada ticket. Si lo dejas vacío, dice "Gracias por tu compra"',
          })}

          <Field label="Logo">
            <div className="flex items-center gap-3">
              {logoVisible && (
                <img
                  src={logoVisible}
                  alt="Logo del negocio"
                  className="h-12 w-auto max-w-[120px] rounded border border-linea object-contain"
                />
              )}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const archivo = e.target.files?.[0]
                  if (archivo) elegirLogo(archivo)
                }}
                className="text-xs text-gris"
              />
              {logoVisible && (
                <button
                  type="button"
                  onClick={() => setLogo(null)}
                  className="text-xs font-medium text-gris hover:text-error"
                >
                  Quitar
                </button>
              )}
            </div>
            <span className="mt-1 block text-xs text-grisclaro">
              Se imprime en blanco y negro, chico. Una imagen simple se ve mejor.
            </span>
          </Field>

          {error && <ErrorBox message={error} />}

          {/* Con un RUT inválido no se manda: el servidor lo va a rechazar
              igual, y hacer el viaje para enterarse es peor que decirlo acá. */}
          {/* PEGADO ABAJO: la tarjeta es larga (RUT, razón social, ticket…) y el
              botón quedaba a una pantalla y media de donde se escribe el RUT. */}
          {/* Con borde y sombra, y pegado al borde de verdad: `main` tiene 16 px
              (32 en pantalla grande) de relleno abajo, y por ese hueco se veía el
              formulario pasar por debajo del botón. */}
          <div className="sticky -bottom-4 -mx-5 -mb-5 mt-2 rounded-b-xl border-t border-linea bg-white px-5 pb-5 pt-3 shadow-[0_-8px_16px_-12px_rgba(26,34,49,.25)] lg:-bottom-8">
            <Button onClick={guardar} disabled={guardando || rutMalo}>
              {guardando ? 'Guardando' : 'Guardar datos del negocio'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

/**
 * Lo que el SII pide ADEMÁS de la ficha del negocio.
 *
 * El RUT, la razón social, el giro y la dirección no están acá a propósito: ya
 * se cargaron una vez en "Tu negocio" y se muestran más arriba como lectura.
 * Pedirlos de nuevo era la forma más rápida de que quedaran distintos en los
 * dos lados, y el que quedaba mal era justo el que va impreso en la boleta.
 */
const CAMPOS_EMISOR: { clave: keyof Emisor; label: string; ayuda?: string }[] = [
  {
    clave: 'actividadEconomica',
    label: 'Código de actividad económica',
    ayuda: 'Las 6 cifras que el SII le dio a tu giro (471100 para almacenes). Salen en tu Carpeta Tributaria. Si tienes varios, sepáralos con coma.',
  },
  {
    clave: 'fechaResolucion',
    label: 'Fecha de la resolución del SII',
    ayuda: 'El día en que el SII te autorizó a emitir, como AAAA-MM-DD (2026-08-15). Sale en la carta de autorización. Si estás en pruebas, deja 0.',
  },
  {
    clave: 'numeroResolucion',
    label: 'Número de la resolución',
    ayuda: 'El número de esa autorización. En pruebas es 0; ya autorizado, el de la carta (muchas veces 80).',
  },
]

const EMISOR_VACIO: Emisor = {
  rut: '',
  razonSocial: '',
  giro: '',
  actividadEconomica: [],
  direccionOrigen: '',
  comunaOrigen: '',
  fechaResolucion: '0',
  numeroResolucion: 0,
}

/**
 * Datos fiscales con los que se emite al SII. Van por negocio, y sin ellos NO
 * SE EMITE NADA.
 *
 * Este comentario decía otra cosa hasta agosto de 2026: que mientras no se
 * cargaran, el sistema emitía con los datos del servidor. Eso describe el
 * comportamiento en desarrollo. En producción no existe ese respaldo, y no
 * existe a propósito: emitir con el RUT de otro contribuyente es un problema
 * fiscal grave y silencioso, porque el documento sale igual. El aviso de la
 * pantalla repetía la misma frase, así que le decíamos al comerciante que sus
 * boletas habían salido a nombre de otro, que es lo más alarmante que se le
 * puede decir, y encima era falso.
 */
function EmisorCard({ alGuardar }: { alGuardar?: () => void }) {
  const { data, loading, error, reload } = useFetch<Emisor | null>(() => emisorApi.get())
  /** Lo que el negocio ya declaró de sí mismo, para no volver a pedirlo. */
  const negocioQ = useFetch<Configuracion>(() => configApi.get())
  const [form, setForm] = useState<Emisor>(EMISOR_VACIO)
  /**
   * Los códigos de actividad tal como se escriben. Van aparte del formulario
   * porque releerlos en cada tecla borraba la coma y pegaba los códigos.
   */
  const [actividadesTexto, setActividadesTexto] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (data) {
      setForm(data)
      setActividadesTexto(textoDeActividades(data.actividadEconomica))
    }
  }, [data])

  /**
   * LA FICHA DEL NEGOCIO, LA MISMA DE "TU NEGOCIO".
   *
   * Acá no se edita: se muestra para que el comerciante vea con qué nombre y
   * con qué RUT van a salir sus documentos. El nombre, el giro, la dirección y
   * la comuna se mandan tal cual al guardar; el RUT no, que tiene su propia
   * regla. El botón "Copiar los datos del negocio" que había antes era un
   * parche sobre la duplicación: mientras nadie lo apretaba, los dos lados
   * decían cosas distintas y el papel salía con la del lado equivocado.
   */
  const ficha = fichaDelNegocio(negocioQ.data, data)
  const falta = loQueFalta(ficha)
  /**
   * EL RUT CON EL QUE SALEN LAS BOLETAS, que es el de los datos fiscales y no
   * el de la ficha. Mientras no haya datos fiscales, el de la ficha es el que
   * se va a usar.
   */
  const rutImpreso = rutQueEmite(data, ficha)
  /**
   * LOS DOS RUT NO COINCIDEN y hay que decirlo, no arreglarlo solos: se emitió
   * con uno y los folios del SII están a ese nombre.
   */
  const rutDistinto =
    ficha.rut !== '' && rutImpreso !== '' && normalizarRut(rutImpreso) !== normalizarRut(ficha.rut)

  /**
   * QUÉ TAN URGENTE ES QUE FALTEN ESTOS DATOS.
   *
   * Con los documentos al SII ya encendidos, faltar los datos fiscales es lo
   * más caro que puede pasar en esta pantalla: cada venta del día se cobra y
   * queda sin documento, y nadie lo nota hasta que pregunta el contador. Con
   * los documentos apagados es una tarea pendiente y nada más, y avisarla en
   * rojo sería asustar al comerciante por algo que él decidió.
   *
   * Es el mismo interruptor que mira el backend para decidir si emite, así que
   * la pantalla y el servidor no pueden quedar diciendo cosas distintas.
   */
  const yaEmite = negocioQ.data?.modulos.emiteConSii ?? false

  /**
   * `cambiarElRut` solo cuando el comerciante apretó el botón que dice con qué
   * número van a salir sus boletas de ahora en adelante. Guardar cualquier otra
   * cosa nunca lo mueve.
   */
  async function guardar(cambiarElRut = false) {
    // El aviso rojo ya dice qué falta, pero el botón se puede apretar igual: un
    // botón apagado sin explicación deja al negocio nuevo sin forma de cargar
    // sus datos fiscales. Acá se dice qué falta y dónde se carga, en vez de
    // hacer el viaje para que el servidor lo rechace entero.
    if (falta.length > 0) {
      toast(
        `Para guardar los datos fiscales falta ${falta.join(', ')}. ${
          falta.length === 1 ? 'Se carga' : 'Se cargan'
        } en Tu negocio.`,
        'error',
      )
      return
    }
    setGuardando(true)
    try {
      // La ficha manda para lo que se escribe una sola vez. El RUT no: ver
      // `rutQueEmite`.
      await emisorApi.guardar({
        ...form,
        rut: cambiarElRut ? ficha.rut : rutImpreso,
        razonSocial: ficha.razonSocial,
        giro: ficha.giro,
        direccionOrigen: ficha.direccion,
        comunaOrigen: ficha.comuna,
      })
      toast(
        cambiarElRut
          ? `Listo. Tus documentos salen desde ahora con el RUT ${formatearRut(ficha.rut)}`
          : 'Datos fiscales guardados',
      )
      reload()
      // La lista de pasos de la pestaña vuelve a preguntar qué falta.
      alGuardar?.()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudieron guardar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Card className={`p-5 ${!loading && !data && yaEmite ? 'border-alertalinea' : ''}`}>
      {/* Sin título propio: en la pestaña SII el paso ya se llama "Datos
          fiscales" en su línea, justo arriba, y repetirlo era leerlo dos veces. */}
      <p className="mb-4 text-xs text-gris">
        Con estos datos se emiten tus boletas y facturas electrónicas. Son los tuyos, no los de HiGestio.
      </p>

      {loading && <Loading />}
      {error && <ErrorBox message={error} />}

      {/*
        LO QUE SALE IMPRESO, COMO LECTURA. Es la misma ficha de "Tu negocio", y
        se escribe allá. Acá se muestra para que el comerciante vea con qué
        nombre y con qué RUT van a salir sus documentos antes de emitirlos.
      */}
      {!loading && (
        <div className="mb-4 rounded-lg border border-linea bg-bgsoft px-3 py-2.5">
          <p className="mb-2 text-xs text-gris">
            Esto es lo que sale impreso en tus boletas y facturas. Se carga en{' '}
            <a href="#negocio" className="font-medium text-acento underline-offset-2 hover:underline">
              Tu negocio
            </a>
            , una sola vez.
          </p>
          <dl className="space-y-1 text-xs">
            {[
              { label: 'RUT', valor: rutImpreso === '' ? '' : formatearRut(rutImpreso) },
              { label: 'Razón social', valor: ficha.razonSocial },
              { label: 'Giro', valor: ficha.giro },
              { label: 'Dirección', valor: ficha.direccion },
              { label: 'Comuna', valor: ficha.comuna },
            ].map(({ label, valor }) => (
              <div key={label} className="flex gap-2">
                <dt className="w-28 shrink-0 text-grisclaro">{label}</dt>
                <dd className={valor === '' ? 'text-alerta' : 'font-medium text-tinta'}>
                  {valor === '' ? 'Falta cargarlo' : valor}
                </dd>
              </div>
            ))}
          </dl>
          {falta.length > 0 && (
            <p className="mt-2 text-xs text-alerta">
              Sin {falta.join(', ')} no se pueden guardar los datos fiscales. Complétalos en{' '}
              <a href="#negocio" className="font-medium underline underline-offset-2">
                Tu negocio
              </a>
              .
            </p>
          )}
          {/* EL RUT NO SE CAMBIA SOLO. Es el que el SII recibe en cada boleta y
              el nombre al que están hechos los folios: si en Tu negocio dice
              otro, se muestra la diferencia y la decisión la toma el dueño. */}
          {rutDistinto && (
            <div className="mt-2 rounded-lg border border-errorlinea bg-errorbg p-3 text-xs leading-relaxed">
              <p className="font-semibold text-error">
                En Tu negocio hay un RUT distinto del que sale en tus boletas.
              </p>
              <p className="mt-1 text-gris">
                Tus documentos salen con {formatearRut(rutImpreso)} y en Tu negocio dice{' '}
                {formatearRut(ficha.rut)}. No lo cambiamos solos: tus folios del SII están a nombre
                del primero, y cambiarlo hace que el SII rechace lo que emitas con los folios que ya
                tienes cargados.
              </p>
              <button
                type="button"
                onClick={() => guardar(true)}
                disabled={guardando}
                className="mt-2 rounded-lg border border-error px-2.5 py-1 font-medium text-error transition-colors hover:bg-white disabled:cursor-not-allowed disabled:text-grisclaro"
              >
                Emitir desde ahora con {formatearRut(ficha.rut)}
              </button>
            </div>
          )}
        </div>
      )}

      {!loading &&
        !data &&
        (yaEmite ? (
          <div className="mb-4 rounded-lg bg-alertabg p-3 text-sm text-alerta">
            Tienes encendidas las boletas y facturas electrónicas, pero todavía no cargaste tus datos fiscales.
            Hasta que los completes no sale ningún documento: las ventas se guardan y se cobran, y
            quedan sin boleta ni factura electrónica.
          </div>
        ) : (
          <div className="mb-4 rounded-lg border border-linea bg-bgsoft p-3 text-sm text-gris">
            Todavía no cargaste tus datos fiscales. Son el primer paso para dar boleta y factura
            electrónica.
          </div>
        ))}

      {!loading && (
        <>
          <div className="space-y-3">
            {CAMPOS_EMISOR.map(({ clave, label, ayuda }) => (
              <Field key={clave} label={label}>
                <Input
                  value={
                    clave === 'actividadEconomica'
                      ? actividadesTexto
                      : String(form[clave] ?? '')
                  }
                  onChange={(e) => {
                    const v = e.target.value
                    if (clave === 'actividadEconomica') setActividadesTexto(v)
                    setForm((prev) => ({
                      ...prev,
                      [clave]:
                        clave === 'actividadEconomica'
                          ? leerActividades(v)
                          : clave === 'numeroResolucion'
                            ? (parseInt(v, 10) || 0)
                            : v,
                    }))
                  }}
                />
                {ayuda && <span className="mt-1 block text-xs text-grisclaro">{ayuda}</span>}
              </Field>
            ))}
          </div>
          {/* El botón nunca se apaga: si falta algo, `guardar` lo dice por su
              nombre y dice dónde se carga. Apagado y mudo, el negocio nuevo se
              quedaba sin forma de cargar sus datos fiscales. */}
          <Button className="mt-4" onClick={() => guardar()} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar datos fiscales'}
          </Button>
        </>
      )}
    </Card>
  )
}
