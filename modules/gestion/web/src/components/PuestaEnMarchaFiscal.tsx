import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { fiscalApi, TIPOS_DTE, type CertificadoLeido, type ResumenFolios } from '../api/fiscal'
import { modulosApi } from '../api/modulos'
import { preparacionFiscalApi, type PreparacionFiscal } from '../api/preparacion-fiscal'
import { Icono } from './Icono'
import { useFetch } from '../lib/useFetch'
import { fecha } from '../lib/format'
import { toast } from '../lib/toast'
import { Button, Card, ErrorBox, Field, Input, Loading, Select } from './ui'
import {
  ComoConseguirCertificado,
  ComoConseguirFolios,
  Desplegable,
  EnlaceDeSoporteSii,
  Flecha,
  FoliosQueTeFaltan,
} from './AyudaSii'
import { QueEsEsto } from './QueEsEsto'
import { useAuth } from '../lib/auth'
import { avisoDeFoliosDeOtroRut, tipoDeDocumentoDelCaf } from '../lib/caf'
import { avisoAntesDePedir, cuantosFolios, leerCantidadDeFolios } from '../lib/pedir-folios'
import {
  estadoDelCertificado,
  fechaDeVencimiento,
  rechazoDelCertificado,
  type CertificadoGuardado,
} from '../lib/certificado'
import { detalleDelError } from '../api/error-con-detalle'
import {
  PASOS_DE_LA_EMISION,
  enlaceAlPaso,
  estadoDeUnPaso,
  idDelPaso,
  listaParaEncender,
  loQueFaltaParaEmitir,
  modulosAlEncenderLaEmision,
  nombreDelPaso,
  numeroDelPaso,
  pasoDeLaDireccion,
  pasoQueToca,
  type EstadoDeUnPaso,
  type LoQueFalta,
  type PasoDeLaEmision,
  type TonoDeLaEmision,
} from '../lib/preparacion-fiscal'
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { CertificacionAnteElSii } from './CertificacionAnteElSii'
import { PedidoAutomaticoDeFolios } from './PedidoAutomaticoDeFolios'
import { CajasInstaladas } from './CajasInstaladas'
import { capturar, detalleDelFallo } from '../lib/analitica'

/**
 * Lo que un negocio necesita para poder emitir de verdad: folios vigentes y
 * certificado. Hasta ahora esto solo se cargaba tocando variables de entorno
 * del servidor, que es lo que impedía dar de alta un cliente sin intervención.
 *
 * Los endpoints ya existían (`GET /fiscal/folios`, `POST /fiscal/cafs/cargar`,
 * `POST /fiscal/certificados`); lo que faltaba era la pantalla.
 */

/** Bajo esto conviene pedir folios nuevos antes de quedarse sin vender. */
const FOLIOS_BAJOS = 50

/**
 * LA PESTAÑA SII, EN EL ORDEN EN QUE SE HACE: datos fiscales, certificado,
 * folios y encender.
 *
 * Antes los folios aparecían antes que el certificado, y pedirlos exige el
 * certificado: el que seguía la pantalla de arriba abajo chocaba en el primer
 * botón. Y encender la emisión estaba en otra pestaña, sin revisar nada, así
 * que se podía encender sin tener con qué emitir.
 *
 * Al lado va la lista de los cuatro pasos con lo que el servidor dice que
 * falta, que se actualiza cada vez que se guarda algo en cualquiera de ellos.
 *
 * `datosFiscales` es la tarjeta del emisor, que vive en Configuración: se pasa
 * como función para poder avisarle a esta pestaña cuando se guarda.
 */
export function PuestaEnMarchaFiscal({
  datosFiscales,
}: {
  datosFiscales: (alGuardar: () => void) => ReactNode
}) {
  const { config } = useAuth()
  const preparacionQ = useFetch<PreparacionFiscal>(() => preparacionFiscalApi.consultar())
  const preparacion = preparacionQ.data
  const recargar = preparacionQ.reload
  const encendida = (config?.modulosActivos ?? []).includes('fiscal')

  const location = useLocation()
  const pasoPedido = pasoDeLaDireccion(location.search)

  /**
   * SOLO EL PASO QUE TOCA, ABIERTO. Los cuatro pasos abiertos a la vez, más la
   * autorización y las ayudas, eran 1.300 a 1.500 palabras a la vista con un
   * negocio recién creado (auditoría de comodidad, 16-10-2026): el dueño no
   * sabía por dónde empezar y el botón de cada paso quedaba a tres pantallas.
   * Ahora cada paso es una línea con su estado, y se abre al tocarla.
   *
   * `undefined` mientras el servidor no contesta: todavía no se sabe qué toca.
   */
  const toca = preparacion ? pasoQueToca(preparacion, encendida) : undefined
  const [abiertos, setAbiertos] = useState<Seccion[]>(() => (pasoPedido ? [pasoPedido] : []))
  const [tocaVisto, setTocaVisto] = useState<PasoDeLaEmision | null | undefined>(undefined)
  /**
   * CUANDO CAMBIA LO QUE TOCA, SE ABRE EL QUE SIGUE. Al guardar los datos
   * fiscales se abre el certificado, sin ir a buscarlo. Lo que ya estaba
   * abierto no se cierra solo: en el paso recién terminado está lo que confirma
   * que salió bien (los datos que leímos del certificado, por ejemplo), y
   * cerrárselo en la cara era quitarle la prueba, o lo que estaba escribiendo
   * en otro. Se ajusta durante el render y no en un efecto, para no pintar un
   * cuadro con lo de antes.
   */
  if (toca !== undefined && toca !== tocaVisto) {
    setTocaVisto(toca)
    setAbiertos((antes) => {
      // La primera vez manda la dirección: el que llegó con ?paso=folios quiere los folios.
      if (tocaVisto === undefined) return pasoPedido ? [pasoPedido] : toca ? [toca] : []
      return toca === null || antes.includes(toca) ? antes : [...antes, toca]
    })
  }
  const alternar = (seccion: Seccion) =>
    setAbiertos((antes) => (antes.includes(seccion) ? antes.filter((s) => s !== seccion) : [...antes, seccion]))

  /**
   * LLEGAR PARADO EN EL PASO. Los avisos de otras pantallas ("te falta cargar
   * folios") traen `?paso=folios`, y la persona tiene que caer en los folios, no
   * arriba de la pestaña buscando dónde están. Se repite con cada navegación
   * (`key`), así volver a tocar el mismo enlace vuelve a llevar. Y el paso se
   * abre: llegar a una línea plegada era llegar a medias.
   */
  useEffect(() => {
    if (pasoPedido === null) return
    setAbiertos((antes) => (antes.includes(pasoPedido) ? antes : [...antes, pasoPedido]))
    const bloque = document.getElementById(idDelPaso(pasoPedido))
    bloque?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    bloque?.focus({ preventScroll: true })
  }, [pasoPedido, location.key])

  const paso = (cual: PasoDeLaEmision, contenido: ReactNode) => (
    <Paso
      paso={cual}
      estado={estadoDeUnPaso(preparacion, encendida, cual)}
      abierto={abiertos.includes(cual)}
      alAlternar={() => alternar(cual)}
    >
      {contenido}
    </Paso>
  )

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      {/* Primero en el orden de lectura (en el celular va arriba), a la derecha
          y fija en pantalla grande, para no perderla bajando por las tarjetas. */}
      <aside className="space-y-4 lg:sticky lg:top-0 lg:order-2">
        <GuiaDeLaEmision preparacion={preparacion} error={preparacionQ.error} encendida={encendida} />
      </aside>
      <div className="min-w-0 space-y-2 lg:order-1">
        {paso('emisor', datosFiscales(recargar))}
        {paso(
          'certificado',
          // El certificado y su clave no se graban, ni tapados (ver `lib/analitica`).
          <div data-analitica-ocultar>
            <CertificadoCard alCambiar={recargar} />
          </div>,
        )}
        {/* Entre el certificado y los folios, que es el orden de verdad: el set
            de pruebas se firma con el certificado, y sin la autorización del SII
            no hay folios de boleta. Plegada como los pasos: es solo para la
            boleta, y abierta eran ocho pasos más a la vista. */}
        <section aria-label="Autorización del SII para boletas">
          <CertificacionAnteElSii
            abierta={abiertos.includes('autorizacion')}
            alAlternar={() => alternar('autorizacion')}
          />
        </section>
        {paso(
          'folios',
          <FoliosCard
            alCambiar={recargar}
            sinCertificado={preparacion ? preparacion.certificado !== 'vigente' : false}
          />,
        )}
        {paso(
          'encender',
          <EncenderCard
            encendida={encendida}
            estado={estadoDeUnPaso(preparacion, encendida, 'encender')}
            faltan={preparacion ? loQueFaltaParaEmitir(preparacion) : []}
            alCambiar={recargar}
          />,
        )}
      </div>
    </div>
  )
}

/** Lo que se pliega en la pestaña: los cuatro pasos y la autorización para boletas. */
type Seccion = PasoDeLaEmision | 'autorizacion'

function FoliosCard({
  alCambiar,
  sinCertificado,
}: {
  /** Avisa a la pestaña que cambiaron los folios, para rehacer la lista de pasos. */
  alCambiar: () => void
  /** Sin certificado vigente, el SII no entrega folios: el botón de pedirlos no sirve todavía. */
  sinCertificado: boolean
}) {
  const { data, loading, error, reload } = useFetch<ResumenFolios[]>(() => fiscalApi.folios())
  const [xml, setXml] = useState('')
  const [tipoDte, setTipoDte] = useState(39)
  /** El archivo dijo para qué documento es, así que no hace falta preguntarlo. */
  const [tipoLeidoDelArchivo, setTipoLeidoDelArchivo] = useState(false)
  const [cargando, setCargando] = useState(false)
  /** Por qué no se cargó el archivo. Queda escrito en la tarjeta, como el del pedido. */
  const [errorDeLaCarga, setErrorDeLaCarga] = useState<string | null>(null)
  const { config } = useAuth()

  // Pedir folios al SII desde acá. Tiene su propio documento elegido: el
  // archivo que se sube abajo cambia el suyo solo, y no tiene por qué cambiar
  // lo que se va a pedir.
  const [tipoAPedir, setTipoAPedir] = useState(39)
  const [cantidadAPedir, setCantidadAPedir] = useState('100')
  const [confirmandoPedido, setConfirmandoPedido] = useState(false)
  const [pidiendo, setPidiendo] = useState(false)
  const [errorDelPedido, setErrorDelPedido] = useState<string | null>(null)
  const lectura = leerCantidadDeFolios(cantidadAPedir)
  /** Sube cada vez que entran folios a mano, para que el pedido automático no muestre lo de antes. */
  const [entraronFolios, setEntraronFolios] = useState(0)
  const nombreDelTipoAPedir = TIPOS_DTE.find((t) => t.codigo === tipoAPedir)?.nombre ?? 'ese documento'

  const nombreDelTipo = TIPOS_DTE.find((t) => t.codigo === tipoDte)?.nombre ?? 'ese documento'
  const disponiblesPorTipo = new Map((data ?? []).map((f) => [f.tipoDte, f.foliosDisponibles]))

  const folios = data ?? []
  const sinFolios = !loading && folios.length === 0
  const bajos = folios.filter((f) => f.foliosDisponibles > 0 && f.foliosDisponibles <= FOLIOS_BAJOS)

  /** El CAF del SII es un .xml: se lee en el navegador y se manda su contenido. */
  function tomarArchivo(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    if (!archivo) return
    archivo
      .text()
      .then((contenido) => {
        setXml(contenido)
        setErrorDeLaCarga(null)
        const tipo = tipoDeDocumentoDelCaf(contenido)
        if (tipo !== null) {
          setTipoDte(tipo)
          setTipoLeidoDelArchivo(true)
        } else {
          setTipoLeidoDelArchivo(false)
        }
      })
      .catch(() => toast('No se pudo leer el archivo', 'error'))
  }

  async function pedir() {
    if (lectura.cantidad === null || pidiendo) return
    setPidiendo(true)
    setErrorDelPedido(null)
    try {
      await fiscalApi.pedirFolios(tipoAPedir, lectura.cantidad)
      capturar('sii_paso', { paso: 'folios_pedidos', resultado: 'ok' })
      toast(`Listo: el SII entregó ${cuantosFolios(lectura.cantidad)} de ${nombreDelTipoAPedir.toLowerCase()}.`)
      reload()
      alCambiar()
      setEntraronFolios((n) => n + 1)
    } catch (e) {
      // Queda escrito en la tarjeta y no en un aviso que se va solo: cuando el
      // SII dice que no, el motivo es lo que hay que leer con calma.
      capturar('sii_paso', { paso: 'folios_pedidos', resultado: 'fallo', ...detalleDelFallo(e) })
      setErrorDelPedido(e instanceof Error ? e.message : 'No se pudieron pedir los folios')
    } finally {
      setPidiendo(false)
      setConfirmandoPedido(false)
    }
  }

  async function cargar() {
    if (!xml.trim()) {
      toast('Falta el archivo de folios', 'error')
      return
    }
    setCargando(true)
    setErrorDeLaCarga(null)
    try {
      const respuesta = await fiscalApi.cargarCaf(xml.trim(), tipoDte)
      const deOtroRut = avisoDeFoliosDeOtroRut(respuesta, config?.rutNegocio)
      if (deOtroRut !== null) {
        capturar('sii_paso', { paso: 'folios_archivo', resultado: 'fallo', ...detalleDelFallo('CAF_DE_OTRO_RUT') })
        setErrorDeLaCarga(deOtroRut)
        reload()
        alCambiar()
        return
      }
      capturar('sii_paso', { paso: 'folios_archivo', resultado: 'ok' })
      toast('Archivo de folios subido. Ya tienes folios para emitir.')
      setXml('')
      setTipoLeidoDelArchivo(false)
      reload()
      alCambiar()
      setEntraronFolios((n) => n + 1)
    } catch (e) {
      capturar('sii_paso', { paso: 'folios_archivo', resultado: 'fallo', ...detalleDelFallo(e) })
      // En la tarjeta y no en un aviso que se va solo: "estos folios son de
      // otro RUT" es lo que hay que leer con calma antes de ir al SII.
      setErrorDeLaCarga(e instanceof Error ? e.message : 'No se pudo subir el archivo de folios')
    } finally {
      setCargando(false)
    }
  }

  return (
    <Card className={`p-5 ${sinFolios ? 'border-alertalinea' : ''}`}>
      <p className="mb-4 text-xs text-gris">
        Los folios son los números que el SII te autoriza para emitir. Sin folios no puedes emitir
        documentos.
      </p>

      {loading && <Loading />}
      {error && <ErrorBox message={error} />}

      {/* LOS FOLIOS SON POR DOCUMENTO, y esto es lo que no se sabe hasta que se
          cae. La tabla de abajo muestra lo que YA tiene; un documento del que
          nunca pidió folios no aparece en ninguna parte, así que se entera de
          que le falta el día que un cliente le pide factura en el mostrador.

          Reemplaza al aviso viejo de "no tienes folios cargados", que era
          cierto y no decía cuáles ni para qué sirve cada uno. */}
      {!loading && !error && (
        <FoliosQueTeFaltan
          disponiblesPorTipo={disponiblesPorTipo}
          usaRemitos={config?.modulos.usaRemitos}
          alElegir={(codigo) => {
            setTipoDte(codigo)
            setTipoAPedir(codigo)
            setTipoLeidoDelArchivo(false)
          }}
        />
      )}

      {bajos.length > 0 && (
        <div className="mb-4 rounded-lg bg-alertabg p-3 text-sm text-alerta">
          Te quedan pocos folios de {bajos.map((f) => f.tipoNombre).join(', ')}. Pide más antes de
          quedarte sin poder emitir.
        </div>
      )}

      {folios.length > 0 && (
        <div className="mb-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                <th className="py-2">Documento</th>
                <th className="py-2 text-right">Disponibles</th>
                <th className="py-2 text-right">Vence</th>
              </tr>
            </thead>
            <tbody>
              {folios.map((f) => (
                <tr key={f.tipoDte} className="border-b border-linea last:border-0">
                  <td className="py-2">{f.tipoNombre}</td>
                  <td
                    className={`py-2 text-right font-mono tabular-nums ${
                      f.foliosDisponibles <= FOLIOS_BAJOS ? 'font-medium text-alerta' : ''
                    }`}
                  >
                    {f.foliosDisponibles}
                  </td>
                  <td className="py-2 text-right text-gris">
                    {f.vencimientoMasProximo ? fecha(f.vencimientoMasProximo) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-3 border-t border-linea pt-4">
        <div className="text-sm font-medium">Pedir folios al SII</div>
        <p className="text-xs text-gris">
          HiGestio se los pide al SII con tu certificado digital y los deja cargados. Pide lo que vas a
          usar en dos o tres meses.
        </p>
        {/* EL ORDEN DEL TRÁMITE, DICHO DONDE SE CHOCA. Sin certificado el SII no
            entrega folios, y el botón fallaba con un error del SII que no dice
            eso. Subir un archivo de folios ya descargado sí se puede, y sigue abajo. */}
        {sinCertificado && (
          <p className="rounded-lg border border-linea bg-bgsoft px-3 py-2 text-xs text-gris">
            Primero sube tu certificado digital, en el{' '}
            <EnlaceAlPaso paso="certificado" className="font-medium text-acento hover:underline">
              paso 2
            </EnlaceAlPaso>
            : los folios se piden con él.
          </p>
        )}
        {/* El documento se lleva el ancho: "Boleta electrónica" cortado en dos
            columnas iguales se leía "Boleta electrón". */}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label="Para qué documento">
            <Select
              value={tipoAPedir}
              disabled={pidiendo}
              onChange={(e) => {
                setTipoAPedir(Number(e.target.value))
                setConfirmandoPedido(false)
              }}
            >
              {TIPOS_DTE.map((t) => (
                <option key={t.codigo} value={t.codigo}>
                  {t.nombre}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cuántos">
            <Input
              inputMode="numeric"
              value={cantidadAPedir}
              disabled={pidiendo}
              onChange={(e) => {
                setCantidadAPedir(e.target.value)
                setConfirmandoPedido(false)
              }}
            />
            {lectura.error && <span className="mt-1 block text-xs text-error">{lectura.error}</span>}
          </Field>
        </div>
        {errorDelPedido && <ErrorBox message={errorDelPedido} />}
        {confirmandoPedido && lectura.cantidad !== null ? (
          // EL AVISO VA ANTES Y NO DESPUÉS: el SII asigna el rango al confirmar,
          // y un cero de más es un rango que no se devuelve.
          <div className="rounded-lg border border-alertalinea bg-alertabg p-3 text-sm text-alerta">
            <p>
              {avisoAntesDePedir({
                cantidad: lectura.cantidad,
                nombreDelTipo: nombreDelTipoAPedir,
                rut: config?.rutNegocio,
              })}
            </p>
            {pidiendo && <p className="mt-2 text-xs">Hablando con el SII. Puede tardar hasta un minuto.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={pedir} disabled={pidiendo}>
                {pidiendo ? 'Pidiendo al SII…' : 'Sí, pedirlos'}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmandoPedido(false)} disabled={pidiendo}>
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <Button
            onClick={() => {
              setErrorDelPedido(null)
              setConfirmandoPedido(true)
            }}
            disabled={lectura.cantidad === null || sinCertificado}
          >
            Pedir folios
          </Button>
        )}
      </div>

      {/* Justo después del pedido a mano: es lo mismo, sin tener que acordarse. */}
      <PedidoAutomaticoDeFolios
        sinCertificado={sinCertificado}
        cambiaronLosFolios={entraronFolios}
        alGuardar={() => {
          reload()
          alCambiar()
        }}
      />

      {/* Los folios que apartó cada caja instalada, y anular los de la que se perdió. */}
      <CajasInstaladas />

      <div className="mt-4 space-y-3 border-t border-linea pt-4">
        <div className="text-sm font-medium">O sube un archivo de folios que ya descargaste</div>

        <ComoConseguirFolios
          tipoElegido={tipoDte}
          nombreDelTipo={nombreDelTipo}
          rut={config?.rutNegocio}
        />

        {/* EL ARCHIVO PRIMERO, y el tipo después: el archivo suele contestar por
            los dos. Al revés, el menú se elige a ciegas antes de tener nada. */}
        <Field label="Archivo de folios">
          <Input type="file" accept=".xml,text/xml" onChange={tomarArchivo} />
          <span className="mt-1 block text-xs text-grisclaro">
            {xml ? 'Archivo leído, listo para subir' : 'El .xml que descargas del sitio del SII'}
          </span>
        </Field>
        {tipoLeidoDelArchivo ? (
          <p className="rounded-lg bg-okbg px-3 py-2 text-xs text-ok">
            El archivo dice que es de {nombreDelTipo.toLowerCase()}. No tienes que elegir nada.
          </p>
        ) : (
          <Field label="Para qué documento">
            <Select value={tipoDte} onChange={(e) => setTipoDte(Number(e.target.value))}>
              {TIPOS_DTE.map((t) => (
                <option key={t.codigo} value={t.codigo}>
                  {t.nombre}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {errorDeLaCarga && <ErrorBox message={errorDeLaCarga} />}
        <Button onClick={cargar} disabled={cargando || !xml.trim()}>
          {cargando ? 'Subiendo…' : 'Subir el archivo de folios'}
        </Button>
      </div>
    </Card>
  )
}

function CertificadoCard({ alCambiar }: { alCambiar: () => void }) {
  const [archivo, setArchivo] = useState<{ nombre: string; base64: string } | null>(null)
  const [password, setPassword] = useState('')
  const [verClave, setVerClave] = useState(false)
  const [leyendo, setLeyendo] = useState(false)
  const [leido, setLeido] = useState<CertificadoLeido | null>(null)
  /**
   * Por qué no se registró. Queda escrito en la tarjeta: "este certificado ya
   * venció" no puede ser un aviso que se va solo. Si se puede cambiar igual
   * (vence antes que el que tienes), se pregunta acá mismo.
   */
  const [rechazo, setRechazo] = useState<{ pedirConfirmacion: boolean; mensaje: string } | null>(null)

  /**
   * EL QUE YA ESTÁ GUARDADO, que es lo que faltaba preguntar.
   *
   * Esta tarjeta solo sabía subir certificados, nunca consultar el que ya
   * estaba, así que arrancaba vacía aunque el negocio lo tuviera cargado y
   * andando. Pasó con un cliente real: tenía su certificado hacía semanas y la
   * pantalla lo mostraba como si no existiera. Lo natural es volver a subirlo, y
   * cada subida dejaba otra fila en la base.
   */
  const guardadoQ = useFetch<CertificadoGuardado | null>(() => fiscalApi.certificado())
  // Puede llegar `undefined` y no `null`: un cuerpo vacío no se parsea.
  const guardado = guardadoQ.data ?? null
  const [reemplazando, setReemplazando] = useState(false)

  /**
   * El .pfx es binario: se lee en el navegador y se manda su contenido en
   * base64. No se guarda en ninguna parte del lado del cliente.
   */
  function tomarArchivo(e: ChangeEvent<HTMLInputElement>) {
    const elegido = e.target.files?.[0]
    if (!elegido) return
    setLeido(null)
    setRechazo(null)
    const lector = new FileReader()
    lector.onload = () => {
      const resultado = String(lector.result)
      setArchivo({ nombre: elegido.name, base64: resultado.slice(resultado.indexOf(',') + 1) })
    }
    lector.onerror = () => toast('No se pudo leer el archivo', 'error')
    lector.readAsDataURL(elegido)
  }

  async function leer(reemplazarAunqueVenzaAntes = false) {
    if (archivo === null || password.trim() === '') {
      toast('Elige el archivo y escribe su clave', 'error')
      return
    }
    setLeyendo(true)
    setRechazo(null)
    try {
      const datos = await fiscalApi.leerCertificado(archivo.base64, password, reemplazarAunqueVenzaAntes)
      setLeido(datos)
      // La clave no se conserva EN LA PANTALLA: del lado del servidor
      // queda cifrada, porque hace falta para firmar cada documento.
      setPassword('')
      setReemplazando(false)
      guardadoQ.reload()
      alCambiar()
      capturar('sii_paso', { paso: 'certificado', resultado: 'ok' })
      toast('Certificado registrado')
    } catch (e) {
      capturar('sii_paso', { paso: 'certificado', resultado: 'fallo', ...detalleDelFallo(e) })
      setRechazo(
        rechazoDelCertificado(
          detalleDelError(e).codigo,
          e instanceof Error ? e.message : 'No se pudo leer el certificado',
        ),
      )
    } finally {
      setLeyendo(false)
    }
  }

  return (
    <Card className="p-5">
      {/* LOS DATOS SALEN DEL ARCHIVO. Antes había que abrir el certificado con
          alguna herramienta y copiar el RUT, el número de serie (veinte dígitos
          hexadecimales) y la fecha de vencimiento. Nadie sabe hacer eso solo.
          Eran dos párrafos y un recuadro; queda lo que hace falta para decidir. */}
      <p className="mb-4 text-xs leading-relaxed text-gris">
        Es la firma electrónica con la que se timbran tus documentos. Se compra en una certificadora
        acreditada y va a nombre de una persona, no de la empresa. Súbelo con su clave y leemos por ti
        el RUT, el número de serie y hasta cuándo vale. Queda guardado cifrado y solo se abre para
        firmar.
      </p>

      {guardadoQ.loading && <Loading />}
      {guardadoQ.error !== null && <ErrorBox message={guardadoQ.error} />}

      {/* LO PRIMERO, EL QUE YA ESTÁ. Antes acá no había nada y la tarjeta
          arrancaba en el formulario de subida, así que un negocio con su
          certificado cargado veía exactamente lo mismo que uno que nunca subió
          ninguno. */}
      {leido === null && guardado !== null && !reemplazando && (
        <CertificadoYaCargado
          certificado={guardado}
          onReemplazar={() => {
            setReemplazando(true)
            setArchivo(null)
            setPassword('')
          }}
        />
      )}

      {/* Cómo conseguirlo solo le sirve al que no tiene ninguno. */}
      {leido === null && guardado === null && !guardadoQ.loading && <ComoConseguirCertificado />}

      {leido === null && (guardado === null || reemplazando) ? (
        <div className="space-y-3">
          <Field label="Archivo del certificado (.pfx o .p12)">
            <input
              type="file"
              accept=".pfx,.p12"
              onChange={tomarArchivo}
              className="w-full rounded-lg border border-linea px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-bgsoft file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
            {archivo !== null && (
              <span className="mt-1 block text-xs text-ok">{archivo.nombre}</span>
            )}
          </Field>
          <Field label="Clave del certificado">
            <div className="relative">
              <Input
                type={verClave ? 'text' : 'password'}
                // Es la clave del archivo del certificado, no la de entrar: el
                // navegador no tiene que guardarla ni ofrecerla en el login.
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setVerClave((v) => !v)}
                aria-label={verClave ? 'Ocultar la clave' : 'Ver la clave'}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center text-grisclaro transition-colors hover:text-tinta"
              >
                <Icono nombre={verClave ? 'ojoTachado' : 'ojo'} />
              </button>
            </div>
          </Field>
          {rechazo !== null && !rechazo.pedirConfirmacion && <ErrorBox message={rechazo.mensaje} />}
          {rechazo !== null && rechazo.pedirConfirmacion ? (
            /* VENCE ANTES QUE EL QUE TIENES: casi siempre es el archivo viejo,
               pero puede ser a propósito. Se pregunta acá, sin ventanitas. */
            <div className="rounded-lg border border-alertalinea bg-alertabg p-3 text-sm text-alerta">
              <p>{rechazo.mensaje}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => leer(true)} disabled={leyendo}>
                  {leyendo ? 'Cambiando…' : 'Sí, cambiarlo igual'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setRechazo(null)
                    setReemplazando(false)
                  }}
                  disabled={leyendo}
                >
                  No, dejar el que tengo
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => leer()} disabled={leyendo}>
                {leyendo ? 'Leyendo el certificado…' : 'Leer y registrar'}
              </Button>
              {reemplazando && (
                <button
                  type="button"
                  onClick={() => setReemplazando(false)}
                  className="text-xs font-medium text-gris hover:text-tinta"
                >
                  Dejar el que tengo
                </button>
              )}
            </div>
          )}
        </div>
      ) : leido !== null ? (
        /* LO QUE ENCONTRAMOS, para que lo reconozca de un vistazo: si el nombre
           o el RUT no son los suyos, subió el archivo equivocado. */
        <div className="space-y-2 rounded-xl border border-linea p-4 text-sm">
          <Dato etiqueta="Firma" valor={leido.nombreTitular ?? leido.rutTitular} />
          <Dato etiqueta="RUT de quien firma" valor={leido.rutTitular} />
          {leido.organizacion !== null && <Dato etiqueta="Organización" valor={leido.organizacion} />}
          <Dato etiqueta="Número de serie" valor={leido.serie} />
          <Dato etiqueta="Vence el" valor={fecha(leido.validoHasta)} />
          {leido.autoridad !== null && <Dato etiqueta="Emitido por" valor={leido.autoridad} />}
          <p
            className={`pt-1 text-xs ${leido.diasParaVencer <= 30 ? 'text-alerta' : 'text-gris'}`}
          >
            {leido.diasParaVencer < 0
              ? 'Este certificado ya venció. Con uno vencido el SII rechaza todo.'
              : `Le quedan ${leido.diasParaVencer} días de vigencia.`}
          </p>
          {/* POR QUÉ APARECE UN RUT DE PERSONA. Es la pregunta que se hace
              cualquiera que factura con una empresa: el certificado es de quien
              firma, y la empresa lo autoriza en el SII para firmar a su nombre.
              Sin esta línea, parece un error y no lo es. */}
          {leido.esElRutDelNegocio ? (
            <p className="text-xs text-ok">
              Es el mismo RUT de tu negocio, así que con esto quedó confirmado: el certificado está
              a tu nombre.
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-gris">
              Este RUT es el de la persona que firma, y no tiene por qué ser el de tu empresa. Es lo
              normal: el certificado siempre es personal, y en el SII se autoriza para firmar a
              nombre de la empresa. Los documentos igual salen con el RUT de tu negocio.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setLeido(null)
              setArchivo(null)
            }}
            className="pt-1 text-xs font-medium text-acento"
          >
            Cargar otro certificado
          </button>
        </div>
      ) : null}
    </Card>
  )
}

/**
 * EL CERTIFICADO QUE EL NEGOCIO YA TIENE.
 *
 * Lo que se muestra son los datos con los que él lo reconoce, nunca el archivo
 * ni su clave: adentro está su firma, con la que se emiten documentos
 * tributarios a su nombre, y eso no se le muestra ni a él.
 *
 * El estado va arriba y en color porque es lo único que se mira con apuro: un
 * certificado vencido, o cargado a medias, deja al negocio sin poder emitir el
 * mismo día y sin ningún otro aviso.
 */
function CertificadoYaCargado({
  certificado,
  onReemplazar,
}: {
  certificado: CertificadoGuardado
  onReemplazar: () => void
}) {
  const estado = estadoDelCertificado(certificado)
  const color = { ok: 'text-ok', alerta: 'text-alerta', error: 'text-error' }[estado.tono]
  const borde = { ok: 'border-oklinea', alerta: 'border-alertalinea', error: 'border-errorlinea' }[
    estado.tono
  ]

  return (
    <div className={`mb-4 space-y-2 rounded-xl border p-4 text-sm ${borde}`}>
      <p className={`font-medium ${color}`}>{estado.titulo}</p>
      <p className="text-xs leading-relaxed text-gris">{estado.detalle}</p>
      <div className="space-y-2 pt-1">
        <Dato etiqueta="RUT de quien firma" valor={certificado.rutContribuyente} />
        <Dato etiqueta="Número de serie" valor={certificado.serie} />
        <Dato etiqueta="Vence el" valor={fechaDeVencimiento(certificado)} />
      </div>
      <button type="button" onClick={onReemplazar} className="pt-1 text-xs font-medium text-acento">
        Subir otro certificado
      </button>
    </div>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <span className="text-xs text-gris">{etiqueta}</span>
      <span className="font-medium">{valor}</span>
    </div>
  )
}

/** Cuántos pasos son, contando encenderla. */
const TOTAL_DE_PASOS = PASOS_DE_LA_EMISION.length + 1

const COLOR_DEL_ESTADO: Record<TonoDeLaEmision, string> = {
  ok: 'text-ok',
  alerta: 'text-alerta',
  neutro: 'text-grisclaro',
}

/**
 * UN PASO DE LA PESTAÑA: una línea con su número, su nombre y su estado, que
 * al tocarla abre la tarjeta.
 *
 * La línea es el título del paso (las tarjetas ya no repiten el suyo) y mide
 * 44 px, lo que se toca con el dedo. El id va en la sección y no en la tarjeta,
 * así los enlaces de otras pantallas llegan aunque el paso esté plegado. Recibe
 * el foco al llegar con un enlace, para que el lector de pantalla también llegue.
 */
function Paso({
  paso,
  estado,
  abierto,
  alAlternar,
  children,
}: {
  paso: PasoDeLaEmision
  /** `null` mientras no se sabe. */
  estado: EstadoDeUnPaso | null
  abierto: boolean
  alAlternar: () => void
  children: ReactNode
}) {
  const numero = numeroDelPaso(paso)
  const contenido = `${idDelPaso(paso)}-contenido`
  // El aviso largo del cuarto paso no cabe al lado del nombre: baja de renglón.
  const largo = estado !== null && estado.tono === 'alerta'
  return (
    <section
      id={idDelPaso(paso)}
      tabIndex={-1}
      aria-label={`Paso ${numero} de ${TOTAL_DE_PASOS}: ${nombreDelPaso(paso)}`}
      className="scroll-mt-4 outline-none"
    >
      <button
        type="button"
        onClick={alAlternar}
        aria-expanded={abierto}
        aria-controls={contenido}
        className={`flex min-h-11 w-full items-center gap-2.5 rounded-xl border bg-white px-3 py-2 text-left transition-colors hover:bg-bgsoft ${
          largo ? 'border-alertalinea' : 'border-linea'
        }`}
      >
        <MarcaDelPaso numero={numero} tono={estado?.hecho ? 'ok' : (estado?.tono ?? 'neutro')} />
        <span className={`flex min-w-0 flex-1 ${largo ? 'flex-col' : 'flex-wrap items-baseline gap-x-2'}`}>
          <span className="text-sm font-medium text-tinta">{nombreDelPaso(paso)}</span>
          {estado !== null && (
            <span className={`text-xs ${largo ? 'mt-0.5' : 'ml-auto'} ${COLOR_DEL_ESTADO[estado.tono]}`}>
              {estado.texto}
            </span>
          )}
        </span>
        <Flecha abierta={abierto} />
      </button>
      {abierto && (
        <div id={contenido} className="mt-2 mb-4">
          {/* Las palabras del SII, explicadas al lado de donde se piden (19-10-2026). */}
          {paso === 'certificado' && <QueEsEsto termino="certificado" className="mb-2" />}
          {paso === 'folios' && (
            <div className="mb-2 flex flex-wrap gap-x-4">
              <QueEsEsto termino="folio" />
              <QueEsEsto termino="caf" />
            </div>
          )}
          {children}
        </div>
      )}
    </section>
  )
}

/**
 * El círculo del paso: con un visto solo cuando está hecho de verdad, en ámbar
 * cuando hay algo que no está bien (encendida y sin poder emitir), y con su
 * número mientras falta.
 */
function MarcaDelPaso({ numero, tono }: { numero: number; tono: TonoDeLaEmision }) {
  if (tono === 'ok') {
    return (
      <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-ok text-white">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} className="size-3">
          <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }
  return (
    <span
      aria-hidden
      className={`grid size-5 shrink-0 place-items-center rounded-full border font-mono text-xs font-semibold ${
        tono === 'alerta' ? 'border-alertalinea bg-alertabg text-alerta' : 'border-linea bg-white text-gris'
      }`}
    >
      {numero}
    </span>
  )
}

/**
 * LA LISTA DE LOS CUATRO PASOS, con lo que dice el servidor.
 *
 * Es lo primero que se ve de la pestaña: qué falta, en qué orden y un enlace a
 * cada cosa (que abre el paso). Sin respuesta del servidor no marca nada como
 * listo, y lo dice. Los estados salen de `estadoDeUnPaso`, el mismo que usan
 * las líneas de los pasos: la lista no puede decir "Encendida" con visto
 * mientras el paso dice que no emite.
 *
 * Abajo, plegado, lo de boleta o factura: antes era un recuadro aparte de 150
 * palabras siempre abierto, y solo le sirve a quien todavía no sabe cuál le toca.
 */
function GuiaDeLaEmision({
  preparacion,
  error,
  encendida,
}: {
  preparacion: PreparacionFiscal | null
  error: string | null
  encendida: boolean
}) {
  const pasos: PasoDeLaEmision[] = [...PASOS_DE_LA_EMISION, 'encender']
  const todoListo = encendida && preparacion !== null && listaParaEncender(preparacion)

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Boletas y facturas electrónicas</h2>
      <p className="mt-1 text-xs leading-relaxed text-gris">
        Cuatro pasos, en este orden. Para vender no hace falta ninguno.
      </p>
      <ol className="mt-3 space-y-1">
        {pasos.map((paso) => {
          const estado = estadoDeUnPaso(preparacion, encendida, paso)
          const largo = estado !== null && estado.tono === 'alerta'
          return (
            <li key={paso}>
              <EnlaceAlPaso
                paso={paso}
                className="-mx-2 flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-bgsoft"
              >
                <MarcaDelPaso
                  numero={numeroDelPaso(paso)}
                  tono={estado?.hecho ? 'ok' : (estado?.tono ?? 'neutro')}
                />
                <span className={`flex min-w-0 flex-1 ${largo ? 'flex-col' : 'items-baseline gap-2'}`}>
                  <span className={`flex-1 ${estado?.hecho ? 'text-gris' : 'font-medium text-tinta'}`}>
                    {nombreDelPaso(paso)}
                  </span>
                  {estado !== null && (
                    <span className={`text-xs ${largo ? 'mt-0.5 leading-snug' : ''} ${COLOR_DEL_ESTADO[estado.tono]}`}>
                      {estado.texto}
                    </span>
                  )}
                </span>
              </EnlaceAlPaso>
            </li>
          )
        })}
      </ol>
      {todoListo && (
        <p className="mt-3 rounded-lg bg-okbg px-3 py-2 text-xs text-ok">
          Todo listo: tus ventas salen con su boleta o factura electrónica.
        </p>
      )}
      {error !== null && (
        <p className="mt-3 text-xs leading-relaxed text-gris">
          No pudimos revisar qué te falta. Los pasos igual se pueden hacer.
        </p>
      )}
      <DosCaminos />
    </Card>
  )
}

/**
 * EL ÚLTIMO PASO: ENCENDERLA.
 *
 * Antes se encendía en Módulos, con una casilla, sin revisar nada. Acá se
 * pregunta de nuevo al tocar el botón (lo de la pantalla puede ser de hace un
 * rato), y si falta algo se dice qué y se lleva a cada cosa en vez de encender.
 *
 * Con todo listo pide confirmación: desde ese momento cada venta toma un folio
 * y sale al SII, y eso no es algo que se haga por un toque sin querer.
 */
function EncenderCard({
  encendida,
  estado,
  faltan: faltanAhora,
  alCambiar,
}: {
  encendida: boolean
  /** Cómo está este paso, el mismo de la línea y la lista. */
  estado: EstadoDeUnPaso | null
  /** Lo que falta según la última respuesta del servidor. */
  faltan: LoQueFalta[]
  alCambiar: () => void
}) {
  const { refrescarConfig } = useAuth()
  const [faltan, setFaltan] = useState<LoQueFalta[]>([])
  const [confirmando, setConfirmando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function revisar() {
    if (trabajando) return
    setTrabajando(true)
    setError(null)
    setFaltan([])
    try {
      const fresca = await preparacionFiscalApi.consultar()
      if (listaParaEncender(fresca)) {
        setConfirmando(true)
      } else {
        const pendientes = loQueFaltaParaEmitir(fresca)
        // Qué le faltaba al que quiso encender: es justo donde se traba.
        capturar('sii_paso', { paso: 'encender', resultado: 'faltan_pasos', faltan: pendientes.map((f) => f.paso) })
        if (pendientes.length > 0) setFaltan(pendientes)
        else setError('Todavía no se puede encender. Revisa los pasos de arriba.')
        alCambiar()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos revisar si está todo listo')
    } finally {
      setTrabajando(false)
    }
  }

  async function encender() {
    if (trabajando) return
    setTrabajando(true)
    setError(null)
    try {
      // El estado FINAL de los módulos: lo que ya estaba, más la emisión.
      await modulosApi.definir(modulosAlEncenderLaEmision(await modulosApi.listar()))
      await refrescarConfig()
      setConfirmando(false)
      alCambiar()
      capturar('sii_paso', { paso: 'encender', resultado: 'ok' })
      toast('Listo: la emisión quedó encendida.')
    } catch (e) {
      // EL SERVIDOR TIENE LA ÚLTIMA PALABRA. Si rechazó el encendido, lo que
      // sirve no es su mensaje suelto sino qué falta y dónde se arregla.
      setConfirmando(false)
      capturar('sii_paso', { paso: 'encender', resultado: 'fallo', ...detalleDelFallo(e) })
      const mensaje = e instanceof Error ? e.message : 'No se pudo encender la emisión'
      try {
        const pendientes = loQueFaltaParaEmitir(await preparacionFiscalApi.consultar())
        if (pendientes.length > 0) setFaltan(pendientes)
        else setError(mensaje)
      } catch {
        setError(mensaje)
      }
      alCambiar()
    } finally {
      setTrabajando(false)
    }
  }

  /**
   * ENCENDIDA NO ES LO MISMO QUE EMITIENDO. Decía "La emisión está encendida.
   * Cada venta sale con su boleta" aunque faltaran los datos fiscales, el
   * certificado y los folios: lo que veía el dueño era falso. Con algo
   * pendiente se dice que las ventas quedan sin documento y por dónde seguir.
   */
  if (encendida && estado?.tono === 'alerta') {
    const [primero] = faltanAhora
    return (
      <Card className="border-alertalinea p-5">
        {/* El "Encendida, pero todavía no emite" ya está en la línea de arriba y
            en la lista: acá se dice qué significa para las ventas. */}
        <p className="text-sm font-medium text-alerta">Todavía no sale ningún documento.</p>
        <p className="mt-1 text-xs leading-relaxed text-gris">
          Las ventas se cobran y se guardan, pero quedan sin boleta ni factura electrónica hasta que
          completes lo que falta.
          {primero !== undefined && (
            <>
              {' '}
              Sigue por{' '}
              <EnlaceAlPaso paso={primero.paso} className="font-medium text-acento hover:underline">
                {primero.nombre.toLowerCase()}
              </EnlaceAlPaso>
              .
            </>
          )}
        </p>
      </Card>
    )
  }

  if (encendida) {
    return (
      <Card className="p-5">
        <p className={`text-sm ${estado?.hecho ? 'text-ok' : 'text-tinta'}`}>Está encendida.</p>
        <p className="mt-1 text-xs leading-relaxed text-gris">
          {estado?.hecho ? 'Cada venta sale con su boleta o factura electrónica. ' : ''}Si algún día
          necesitas apagarla, está en la pestaña Módulos, en Boletas y facturas electrónicas.
        </p>
      </Card>
    )
  }

  return (
    <Card className="p-5">
      <p className="mb-4 text-xs leading-relaxed text-gris">
        Con los tres pasos anteriores listos, enciéndela: desde ese momento cada venta sale con su
        boleta o factura electrónica, sin que tengas que hacer nada más.
      </p>
      {faltan.length > 0 && <QueFaltaParaEmitir faltan={faltan} />}
      {error !== null && (
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>
      )}
      {confirmando ? (
        <div className="rounded-lg border border-alertalinea bg-alertabg p-3 text-sm text-alerta">
          <p>
            Desde ahora cada venta toma un folio y se informa al SII. Revisa que tus datos fiscales
            estén bien antes de seguir.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => void encender()} disabled={trabajando}>
              {trabajando ? 'Encendiendo…' : 'Sí, encenderla'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmando(false)} disabled={trabajando}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button onClick={() => void revisar()} disabled={trabajando}>
          {trabajando ? 'Revisando…' : 'Encender la emisión'}
        </Button>
      )}
    </Card>
  )
}

/**
 * QUÉ FALTA PARA ENCENDER, con un enlace a cada cosa.
 *
 * Lo usan el último paso de esta pestaña y la casilla de Módulos: los dos son
 * intentos de encender, y los dos tienen que decir lo mismo.
 */
export function QueFaltaParaEmitir({ faltan }: { faltan: LoQueFalta[] }) {
  return (
    <div role="alert" className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-3 text-sm">
      <p className="font-medium text-alerta">Todavía no se puede encender. Primero completa esto:</p>
      <ul className="mt-2 space-y-2">
        {faltan.map((f) => (
          <li key={f.paso}>
            <EnlaceAlPaso
              paso={f.paso}
              className="font-medium text-tinta underline underline-offset-2 hover:text-acento"
            >
              {f.nombre}
            </EnlaceAlPaso>
            <span className="block text-xs leading-relaxed text-gris">{f.porQue}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * UN ENLACE A UN PASO DE LA PESTAÑA SII, desde cualquier pantalla.
 *
 * Configuración elige la pestaña escuchando el `hashchange`, y un enlace de la
 * aplicación cambia la dirección sin disparar ese aviso: desde Módulos, el
 * enlace cambiaba la dirección y dejaba la pestaña donde estaba. Se lo da a
 * mano después de navegar, sin tocar cómo elige la pestaña Configuración.
 */
export function EnlaceAlPaso({
  paso,
  className,
  children,
}: {
  paso: PasoDeLaEmision
  className?: string
  children: ReactNode
}) {
  return (
    <Link
      to={enlaceAlPaso(paso)}
      className={className}
      onClick={() => setTimeout(() => window.dispatchEvent(new Event('hashchange')), 0)}
    >
      {children}
    </Link>
  )
}

/**
 * LOS DOS CAMINOS, CONTADOS ANTES DE EMPEZAR.
 *
 * Boleta y factura no piden lo mismo. Para la boleta electrónica hay un trámite
 * con el SII antes de la primera, y ese trámite lo hacemos con el comerciante
 * (decisión del 15-09-2026). Para la factura, al que el SII ya autorizó le
 * bastan los pasos de esta pestaña. Sin esto, el de boleta completaba los
 * cuatro pasos y se enteraba al final de que le faltaba lo principal.
 *
 * Plegado y corto desde el 18-10-2026: era un recuadro aparte, siempre abierto,
 * con dos párrafos por camino, y se llevaba la mitad de la vista lateral.
 */
function DosCaminos() {
  return (
    <Desplegable titulo="¿Boleta o factura? No piden lo mismo" className="mt-3">
      <p>
        <span className="font-medium text-tinta">Boleta electrónica.</span> Antes de la primera, el
        SII te tiene que autorizar. Lo tienes en "Autorización del SII para boletas", antes de los
        folios, y la parte difícil la hacemos nosotros.
      </p>
      <p>
        <span className="font-medium text-tinta">Factura electrónica.</span> Si el SII ya te
        autorizó, te bastan los pasos 1 a 3.
      </p>
      <p>
        ¿Dudas?{' '}
        <EnlaceDeSoporteSii asunto="Quiero dar boleta o factura electrónica">
          Escríbenos a {CORREO_DE_SOPORTE}
        </EnlaceDeSoporteSii>
      </p>
    </Desplegable>
  )
}
