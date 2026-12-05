import { useState, type ChangeEvent, type ReactNode } from 'react'
import {
  certificacionesPlataformaApi,
  type Certificacion,
  type CertificacionesDeLaPlataforma,
  type PasoMarcable,
} from '../api/certificacion'
import type { NegocioDeLaPlataforma } from '../api/plataforma'
import { useFetch } from '../lib/useFetch'
import { fecha } from '../lib/format'
import { toast } from '../lib/toast'
import {
  PASOS_DE_LA_GUIA,
  esMarcable,
  estadoDelPaso,
  pasoQueSePuedeDeshacer,
  textoDelEnvio,
} from '../lib/certificacion'
import {
  ACCIONES_DE_LA_CONSOLA,
  PASOS_EN_LA_CONSOLA,
  enQuePasoVa,
  tituloEnLaConsola,
} from '../lib/certificacion-en-la-consola'
import { Badge, Button, Card, ErrorBox, Loading, Modal } from './ui'

/** Cuántos negocios habilitados pide el SII para ser Proveedor Autorizado de Boleta. */
const META_DEL_SII = 10

/**
 * LAS CERTIFICACIONES EN CURSO, debajo de la tabla de negocios: en qué paso va
 * cada una y la cuenta rumbo a los diez negocios que pide el SII.
 */
export function ResumenDeCertificaciones({
  negocios,
  abrir,
  version,
}: {
  negocios: NegocioDeLaPlataforma[]
  abrir: (negocio: NegocioDeLaPlataforma) => void
  /** Cambia cuando se cierra un diálogo, para volver a preguntar. */
  version: number
}) {
  const { data, error } = useFetch<CertificacionesDeLaPlataforma>(() => certificacionesPlataformaApi.listar(), [version])
  if (error !== null) return <ErrorBox message={error} />
  if (data === null) return null
  const enCurso = data.certificaciones.filter((c) => c.pasoActual !== 'completa')
  const nombre = (id: string) => negocios.find((n) => n.id === id)

  return (
    <Card className="mt-6 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Certificaciones ante el SII</h2>
        <span className="text-xs text-gris">
          <span className="font-mono tabular-nums text-tinta">{data.negociosQueEmitenBoletas}</span> de {META_DEL_SII}{' '}
          negocios ya emiten boletas por HiGestio, rumbo a Proveedor Autorizado
        </span>
      </div>
      {enCurso.length === 0 ? (
        <p className="mt-2 text-sm text-gris">
          Ningún negocio se está certificando. Cuando un dueño marque su primer paso, aparece acá.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-linea">
          {enCurso.map((c) => {
            const negocio = nombre(c.negocioId)
            return (
              <li key={c.negocioId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium">{negocio?.nombre || negocio?.subdominio || c.negocioId}</span>
                <Badge tone="amber">{tituloEnLaConsola(c.pasoActual)}</Badge>
                <span className="text-xs text-gris">{enQuePasoVa(c.pasoActual)}</span>
                {negocio && (
                  <Button variant="ghost" className="ml-auto" onClick={() => abrir(negocio)}>
                    Abrir
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/**
 * LA CERTIFICACIÓN DE UN NEGOCIO, DESDE LA CONSOLA: los pasos de HiGestio
 * (subir los folios de prueba, mandar los documentos de prueba, preguntar cómo
 * le fue, mandar el informe de folios) y marcar por el dueño lo que cuente por
 * otro lado. Los nombres y lo que hace cada botón viven en
 * `lib/certificacion-en-la-consola`, sin la jerga del SII.
 */
export function DialogoDeCertificacion({ negocio, onClose }: { negocio: NegocioDeLaPlataforma; onClose: () => void }) {
  const consulta = useFetch<Certificacion>(() => certificacionesPlataformaApi.ver(negocio.id), [negocio.id])
  const [ultima, setUltima] = useState<Certificacion | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const c = ultima ?? consulta.data

  async function hacer(accion: string, trabajo: () => Promise<Certificacion>, exito?: string) {
    setOcupado(accion)
    setError(null)
    try {
      setUltima(await trabajo())
      if (exito) toast(exito)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo hacer')
    } finally {
      setOcupado(null)
    }
  }

  async function subirArchivo(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    const texto = await archivo.text()
    await hacer('folios', () => certificacionesPlataformaApi.subirFolios(negocio.id, texto), 'Folios de prueba cargados')
  }

  const titulo = `Certificación SII de ${negocio.nombre || negocio.subdominio}`

  return (
    <Modal open onClose={onClose} title={titulo}>
      {c == null ? (
        consulta.error !== null ? (
          <ErrorBox message={consulta.error} />
        ) : (
          <Loading label="Trayendo la certificación" />
        )
      ) : c.yaAutorizado ? (
        <p className="text-sm text-gris">Este negocio ya emite boletas de producción: el SII ya lo autorizó.</p>
      ) : (
        <div className="space-y-4 text-sm">
          {/* EN CUÁL VA, ARRIBA Y EN PALABRAS. La lista marcaba el paso con una
              etiqueta chica al final de la fila; ahora además se dice antes de
              la lista, y la fila del que toca va resaltada. */}
          <p className="font-medium">
            {c.pasoActual === 'completa'
              ? 'Terminó: el SII ya lo autorizó'
              : `${enQuePasoVa(c.pasoActual)}: ${tituloEnLaConsola(c.pasoActual)}`}
          </p>
          <ol className="space-y-1">
            {PASOS_DE_LA_GUIA.map((paso, i) => {
              const estado = estadoDelPaso(c, paso.id)
              const enConsola = PASOS_EN_LA_CONSOLA[paso.id]
              return (
                <li
                  key={paso.id}
                  aria-current={estado === 'ahora' ? 'step' : undefined}
                  className={`flex flex-wrap items-center gap-2 rounded-lg px-2 py-1 ${
                    estado === 'ahora' ? 'bg-acento/5 ring-1 ring-inset ring-acento/40' : ''
                  }`}
                >
                  <span className="w-4 font-mono text-xs tabular-nums text-gris">{i + 1}</span>
                  <span className={estado === 'ahora' ? 'font-medium' : estado === 'hecho' ? 'text-gris' : 'text-grisclaro'}>
                    {enConsola.titulo}
                  </span>
                  <span className="text-xs text-grisclaro">{enConsola.quien}</span>
                  {estado === 'ahora' && <Badge tone="amber">Ahora</Badge>}
                  {estado === 'hecho' && <Badge tone="green">Listo</Badge>}
                  {estado === 'no_aplica' && <Badge>No le toca</Badge>}
                </li>
              )
            })}
          </ol>

          {c.postuladoEl !== null && (
            <p className="text-xs text-gris">
              Postuló el {fecha(c.postuladoEl)}: esa fecha va en los documentos de prueba, con resolución número 0.
            </p>
          )}

          {c.faltaParaElSet.length > 0 && (
            <p role="alert" className="rounded-lg border border-alertalinea bg-alertabg p-2 text-xs text-tinta">
              Para mandar los documentos de prueba falta {c.faltaParaElSet.join(' y ')}. Lo carga el dueño en la
              pestaña SII.
            </p>
          )}

          <div className="space-y-2 rounded-lg border border-linea p-3">
            <p className="font-medium">Lo que hacemos nosotros</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-gris">
              {c.foliosDePrueba !== null ? (
                <span>
                  Folios de prueba {c.foliosDePrueba.desde} al {c.foliosDePrueba.hasta}, quedan{' '}
                  <span className="font-mono tabular-nums text-tinta">{c.foliosDePrueba.libres}</span> sin usar
                </span>
              ) : (
                <span>Sin folios de prueba todavía.</span>
              )}
            </div>
            <Accion queHace={ACCIONES_DE_LA_CONSOLA.subirFolios.queHace}>
              <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-linea bg-white px-3 text-sm font-medium text-tinta hover:bg-bgsoft">
                {ocupado === 'folios' ? 'Subiendo' : ACCIONES_DE_LA_CONSOLA.subirFolios.boton}
                <input
                  type="file"
                  accept=".xml,text/xml"
                  className="sr-only"
                  disabled={ocupado !== null || c.postuladoEl === null}
                  onChange={(e) => void subirArchivo(e)}
                />
              </label>
            </Accion>

            {c.envios.length > 0 && (
              <ul className="space-y-1 text-xs">
                {c.envios.map((envio, i) => {
                  const dicho = textoDelEnvio(envio)
                  const esElUltimo = i === c.envios.length - 1
                  return (
                    <li key={envio.trackId} className="flex flex-wrap items-center gap-2">
                      <span className="font-mono tabular-nums">{envio.trackId}</span>
                      <span className="text-gris">
                        folios {envio.desde} al {envio.hasta}, el {fecha(envio.enviadoEl)}
                      </span>
                      <Badge tone={dicho.tono}>{dicho.texto}</Badge>
                      {esElUltimo && c.aprobadoEl === null && (
                        <Button
                          variant="ghost"
                          className="ml-auto"
                          disabled={ocupado !== null}
                          onClick={() =>
                            void hacer('consultar', () => certificacionesPlataformaApi.consultarSet(negocio.id))
                          }
                        >
                          {ocupado === 'consultar' ? 'Preguntando' : ACCIONES_DE_LA_CONSOLA.preguntar.boton}
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            {/* El botón destacado es el que toca: con un envío bueno, el
                informe, no volver a mandar (que quema otros cinco folios). */}
            <Accion
              queHace={
                c.envios.length > 0
                  ? ACCIONES_DE_LA_CONSOLA.mandarPruebasOtraVez.queHace
                  : ACCIONES_DE_LA_CONSOLA.mandarPruebas.queHace
              }
            >
              <Button
                variant={c.envioAceptado !== null ? 'ghost' : 'primary'}
                disabled={
                  ocupado !== null ||
                  c.postuladoEl === null ||
                  c.setPedidoEl === null ||
                  (c.foliosDePrueba?.libres ?? 0) < 5 ||
                  c.aprobadoEl !== null
                }
                onClick={() =>
                  void hacer(
                    'emitir',
                    () => certificacionesPlataformaApi.emitirSet(negocio.id),
                    'Documentos de prueba enviados al SII',
                  )
                }
              >
                {ocupado === 'emitir'
                  ? 'Mandando'
                  : c.envios.length > 0
                    ? ACCIONES_DE_LA_CONSOLA.mandarPruebasOtraVez.boton
                    : ACCIONES_DE_LA_CONSOLA.mandarPruebas.boton}
              </Button>
            </Accion>
            <Accion queHace={ACCIONES_DE_LA_CONSOLA.mandarInforme.queHace}>
              <Button
                variant={c.envioAceptado !== null && c.reporte === null ? 'primary' : 'ghost'}
                disabled={ocupado !== null || c.envioAceptado === null || c.reporte !== null}
                onClick={() =>
                  void hacer(
                    'reporte',
                    () => certificacionesPlataformaApi.enviarReporte(negocio.id),
                    'Informe de folios usados enviado',
                  )
                }
              >
                {ocupado === 'reporte' ? 'Mandando' : ACCIONES_DE_LA_CONSOLA.mandarInforme.boton}
              </Button>
            </Accion>
            {c.reporte !== null && (
              <p className="text-xs text-gris">
                Informe enviado el {fecha(c.reporte.enviadoEl)}, seguimiento{' '}
                <span className="font-mono tabular-nums text-tinta">{c.reporte.trackId}</span>.
              </p>
            )}
            {c.envioAceptado !== null && (
              <p className="text-xs text-gris">
                El número que el dueño informa en el SII es el{' '}
                <span className="font-mono tabular-nums text-tinta">{c.envioAceptado.trackId}</span>.
              </p>
            )}
          </div>

          <PasoDelDuenoDesdeLaConsola c={c} negocioId={negocio.id} ocupado={ocupado} hacer={hacer} />

          {error !== null && <ErrorBox message={error} />}
        </div>
      )}
      <div className="flex justify-end pt-3">
        <Button variant="ghost" onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </Modal>
  )
}

/** Marcar por el dueño el paso que toca, o deshacer el último: para cuando lo cuenta por otro lado. */
function PasoDelDuenoDesdeLaConsola({
  c,
  negocioId,
  ocupado,
  hacer,
}: {
  c: Certificacion
  negocioId: string
  ocupado: string | null
  hacer: (accion: string, trabajo: () => Promise<Certificacion>, exito?: string) => Promise<void>
}) {
  const actual = c.pasoActual === 'completa' ? null : PASOS_DE_LA_GUIA.find((p) => p.id === c.pasoActual)
  const deshacer = pasoQueSePuedeDeshacer(c)
  // La postulación lleva fecha, y esa la pone el dueño, que es el que la sabe.
  const marcable = actual && esMarcable(actual.id) && actual.id !== 'postulado' ? actual : null
  if (marcable === null && deshacer === null) return null
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-linea p-3">
      <p className="w-full text-xs text-gris">Marcar por el dueño, si te avisó por otro lado:</p>
      {marcable?.boton && (
        <Button
          variant="ghost"
          disabled={ocupado !== null || (marcable.id === 'desafiliado' && c.usaSistemaGratuito !== true)}
          onClick={() =>
            void hacer('marcar', () => certificacionesPlataformaApi.marcar(negocioId, marcable.id as PasoMarcable))
          }
        >
          Marcar hecho: {PASOS_EN_LA_CONSOLA[marcable.id].titulo.toLowerCase()}
        </Button>
      )}
      {deshacer !== null && (
        <Button
          variant="ghost"
          disabled={ocupado !== null}
          onClick={() => void hacer('deshacer', () => certificacionesPlataformaApi.desmarcar(negocioId, deshacer))}
        >
          Deshacer: {PASOS_EN_LA_CONSOLA[deshacer].titulo.toLowerCase()}
        </Button>
      )}
    </div>
  )
}

/**
 * UN BOTÓN CON LO QUE HACE, en una línea debajo. Los botones de la consola
 * hablan con el SII a nombre del negocio, y el nombre solo no alcanzaba para
 * saber qué pasaba al tocarlo.
 */
function Accion({ queHace, children }: { queHace: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      {children}
      <p className="text-xs leading-relaxed text-gris">{queHace}</p>
    </div>
  )
}
