import { useState, type ChangeEvent, type ReactNode } from 'react'
import { tokens } from '../api/client'
import { empresaDelSubdominio } from '../api/config'
import {
  FILAS_POR_PEDIDO,
  avisoDeCostosQueCambian,
  casillaDeLosCostos,
  faltaLaColumna,
  mandarEnPartes,
  plantillaEnCsv,
  plantillaEnExcel,
  prepararFilas,
  revisar,
  type FilaPreparada,
  type Plantilla,
  type Preparadas,
  type ResumenDeCarga,
  type Revision,
} from '../lib/carga-inicial'
import { descargarArchivo } from '../lib/exportar'
import { leerPlanilla } from '../lib/planilla'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from '../lib/soporte'
import { Button, ErrorBox, Loading, Modal } from './ui'
import { capturar, detalleDelFallo, useEventoAlAbrir } from '../lib/analitica'

/**
 * SUBIR LA LISTA DESDE UN EXCEL: bajar la plantilla, llenarla, subirla y
 * confirmar.
 *
 * Es el gancho de la migración y lo usa un comerciante con prisa, así que tres
 * reglas mandan:
 *
 * 1. NADA SE GUARDA SIN VER ANTES QUÉ VA A PASAR. El archivo se manda primero en
 *    simulación, que contesta lo mismo que la importación sin escribir nada: se
 *    muestra cuántos se crean, cuántos se actualizan y cuáles no entran y por
 *    qué. Recién ahí aparece "Subir N productos".
 * 2. LA PLANTILLA SE BAJA SIEMPRE. Con el catálogo vacío, que es justo cuando
 *    más se necesita, "Bajar a Excel" estaba apagado.
 * 3. LAS FILAS SE NOMBRAN COMO EN SU EXCEL. "Fila 12" es la fila 12 de su hoja.
 *
 * Sirve para productos y para clientes: lo que cambia entre los dos viene por
 * props, y las reglas viven en `lib/carga-inicial.ts`, con tests.
 */
export interface CargaDesdePlanillaProps<F> {
  titulo: string
  /** Cómo se llama lo que se carga: "producto" y "productos". */
  cosas: { singular: string; plural: string }
  plantilla: Plantilla
  /** Los títulos que se aceptan para la columna del nombre, normalizados. */
  columnasDelNombre: readonly string[]
  /** El título de esa columna en la plantilla, para decir cuál falta. */
  tituloDelNombre: string
  /** Lo que va en el paso "llénala": qué es obligatorio y qué más entiende. */
  instrucciones: ReactNode
  preparar: (celdas: Record<string, string>) => FilaPreparada<F>
  simular: (filas: F[]) => Promise<ResumenDeCarga>
  /** `conservarCostos`: lo que se eligió en la casilla de los costos (solo productos). */
  importar: (filas: F[], opciones: { conservarCostos: boolean }) => Promise<ResumenDeCarga>
  /** Una nota para la vista previa según lo que se va a mandar (dónde queda el stock, por ejemplo). */
  notaDeLaVistaPrevia?: (filas: F[]) => ReactNode
  /** Cómo se llama la pantalla en el correo de ayuda. */
  pantalla: string
  onClose: () => void
  onImportado: () => void
}

type Etapa<F> =
  | { es: 'elegir'; error: string | null }
  | { es: 'revisando'; listas: number; total: number }
  | {
      es: 'vista-previa'
      archivo: string
      preparadas: Preparadas<F>
      revision: Revision
      errorAlImportar: string | null
    }
  | { es: 'importando'; listas: number; total: number }
  | { es: 'listo'; revision: Revision }

const NADA: ResumenDeCarga = { creados: 0, actualizados: 0, errores: 0, filas: [] }

const miles = (n: number) => n.toLocaleString('es-CL')

export function CargaDesdePlanilla<F>({
  titulo,
  cosas,
  plantilla,
  columnasDelNombre,
  tituloDelNombre,
  instrucciones,
  preparar,
  simular,
  importar,
  notaDeLaVistaPrevia,
  pantalla,
  onClose,
  onImportado,
}: CargaDesdePlanillaProps<F>) {
  const [etapa, setEtapa] = useState<Etapa<F>>({ es: 'elegir', error: null })
  const [bajando, setBajando] = useState(false)
  /** "Dejar los costos como están": parte marcada cada vez que la vista previa la ofrece. */
  const [conservarCostos, setConservarCostos] = useState(true)
  // El embudo de la carga para la medición de uso: cuántas filas, nunca cuáles
  // (ver `lib/analitica`). La pantalla dice si son productos o clientes.
  useEventoAlAbrir('planilla_abierta')

  async function bajarPlantilla() {
    capturar('planilla_plantilla_bajada')
    setBajando(true)
    try {
      descargarArchivo(await plantillaEnExcel(plantilla), `${plantilla.nombreDelArchivo}.xlsx`)
    } catch {
      // Si el .xlsx no se pudo armar (la conexión se cortó al bajar la parte que
      // lo escribe), la misma plantilla en CSV, que Excel abre igual.
      descargarArchivo(
        new Blob([plantillaEnCsv(plantilla)], { type: 'text/csv;charset=utf-8;' }),
        `${plantilla.nombreDelArchivo}.csv`,
      )
    } finally {
      setBajando(false)
    }
  }

  async function subir(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    // Se limpia para que elegir el mismo archivo otra vez (ya corregido) vuelva a leerlo.
    e.target.value = ''
    if (!archivo) return
    setEtapa({ es: 'revisando', listas: 0, total: 0 })
    try {
      const leida = await leerPlanilla(archivo)
      if (leida.filas.length === 0) {
        capturar('planilla_fallida', { paso: 'leer', codigo: 'SIN_FILAS' })
        setEtapa({
          es: 'elegir',
          error: `El archivo no tiene filas. La primera fila son los títulos, y debajo van tus ${cosas.plural}.`,
        })
        return
      }
      if (faltaLaColumna(leida, columnasDelNombre)) {
        capturar('planilla_fallida', { paso: 'leer', codigo: 'FALTA_LA_COLUMNA' })
        setEtapa({
          es: 'elegir',
          error: `No encontramos la columna "${tituloDelNombre}". La primera fila tiene que traer los títulos, como en la plantilla.`,
        })
        return
      }
      const preparadas = prepararFilas(leida, plantilla, preparar)
      const total = preparadas.enviar.length
      const simulado =
        total === 0
          ? NADA
          : await mandarEnPartes(
              preparadas.enviar.map((e) => e.fila),
              simular,
              (listas) => setEtapa({ es: 'revisando', listas, total }),
            )
      const revision = revisar(preparadas, simulado)
      capturar('planilla_revisada', {
        filas: total,
        se_crean: revision.seCrean,
        se_actualizan: revision.seActualizan,
        no_entran: revision.problemas.length,
      })
      setConservarCostos(casillaDeLosCostos(revision, cosas)?.marcadaAlEmpezar ?? false)
      setEtapa({
        es: 'vista-previa',
        archivo: archivo.name,
        preparadas,
        revision,
        errorAlImportar: null,
      })
    } catch (error) {
      capturar('planilla_fallida', { paso: 'leer', ...detalleDelFallo(error) })
      setEtapa({ es: 'elegir', error: error instanceof Error ? error.message : 'No pudimos leer el archivo' })
    }
  }

  async function confirmar() {
    if (etapa.es !== 'vista-previa') return
    const previa = etapa
    const total = previa.preparadas.enviar.length
    setEtapa({ es: 'importando', listas: 0, total })
    try {
      const dejarLosCostos = conservarCostos && casillaDeLosCostos(previa.revision, cosas) !== null
      const resumen = await mandarEnPartes(
        previa.preparadas.enviar.map((e) => e.fila),
        (filas) => importar(filas, { conservarCostos: dejarLosCostos }),
        (listas) => setEtapa({ es: 'importando', listas, total }),
      )
      const revision = revisar(previa.preparadas, resumen)
      capturar('planilla_importada', {
        creados: revision.seCrean,
        actualizados: revision.seActualizan,
        no_entraron: revision.problemas.length,
      })
      setEtapa({ es: 'listo', revision })
    } catch (error) {
      capturar('planilla_fallida', { paso: 'importar', ...detalleDelFallo(error) })
      // NO SE REINTENTA SOLO. Puede haber entrado una parte: se dice, y subir el
      // mismo archivo otra vez completa lo que falta sin repetir nada.
      const motivo = (error instanceof Error ? error.message : 'algo falló al subir').replace(/\.?\s*$/, '.')
      setEtapa({
        ...previa,
        errorAlImportar: `No pudimos terminar de subir tu lista: ${motivo} Lo que alcanzó a entrar quedó cargado; si vuelves a subir el mismo archivo, se completa sin repetir nada.`,
      })
    } finally {
      onImportado()
    }
  }

  const ayuda = enlaceDeSoporte({
    negocio: tokens.tenant || undefined,
    subdominio: empresaDelSubdominio() ?? undefined,
    pantalla,
    asunto: `Quiero que suban mi lista de ${cosas.plural}`,
  })

  return (
    <Modal
      open
      // Mientras sube no se cierra: la persona no sabría cómo terminó.
      onClose={etapa.es === 'importando' ? () => undefined : onClose}
      title={titulo}
      ancho="lg"
      // Acá no se escribe nada: se elige un archivo. Tras subirlo, cerrar
      // decía "Vas a perder lo que escribiste" sin que hubiera nada que perder (#162).
      sinPreguntarAlCerrar
    >
      {etapa.es === 'elegir' && (
        <div className="space-y-4">
          <ol className="space-y-4">
            <PasoDeLaCarga numero={1} titulo="Baja la plantilla">
              <p>
                Trae los títulos y dos filas de ejemplo. Si ya tienes tu lista en Excel, basta con que
                la primera fila tenga esos mismos títulos.
              </p>
              <Button
                type="button"
                variant="ghost"
                className="mt-2"
                onClick={() => void bajarPlantilla()}
                disabled={bajando}
              >
                {bajando ? 'Armando la plantilla…' : 'Bajar la plantilla'}
              </Button>
            </PasoDeLaCarga>
            <PasoDeLaCarga numero={2} titulo={`Llénala con tus ${cosas.plural}`}>
              {instrucciones}
            </PasoDeLaCarga>
            <PasoDeLaCarga numero={3} titulo="Súbela acá">
              <input
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => void subir(e)}
                aria-label="Archivo Excel o CSV"
                className="mt-1 w-full rounded-lg border border-linea px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-bgsoft file:px-3 file:py-1.5 file:text-sm file:font-medium"
              />
              <p className="mt-1">
                Excel (.xlsx) o CSV. Antes de guardar nada te mostramos qué va a pasar.
              </p>
            </PasoDeLaCarga>
          </ol>
          {etapa.error !== null && <ErrorBox message={etapa.error} />}
          <p className="border-t border-linea pt-3 text-xs leading-relaxed text-gris">
            ¿Vienes de otro sistema y prefieres que lo hagamos nosotros?{' '}
            <a href={ayuda} className="font-medium text-acento hover:underline">
              Mándanos tu Excel a {CORREO_DE_SOPORTE}
            </a>{' '}
            y lo subimos por ti.
          </p>
          <div className="flex justify-end">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {etapa.es === 'revisando' && (
        <Loading
          label={
            etapa.total > FILAS_POR_PEDIDO
              ? `Revisando tu archivo: ${miles(etapa.listas)} de ${miles(etapa.total)}`
              : 'Revisando tu archivo'
          }
        />
      )}

      {etapa.es === 'vista-previa' && (
        <div className="space-y-4">
          <p className="text-sm text-gris">
            Revisamos <span className="font-medium text-tinta">{etapa.archivo}</span>. Todavía no se
            guardó nada.
          </p>
          <Cifras
            revision={etapa.revision}
            etiquetas={['Se crean', 'Se actualizan', 'No entran']}
          />
          {etapa.revision.ejemplos > 0 && (
            <p className="text-xs text-gris">
              {etapa.revision.ejemplos === 1
                ? 'Dejamos afuera una fila de ejemplo de la plantilla.'
                : `Dejamos afuera las ${etapa.revision.ejemplos} filas de ejemplo de la plantilla.`}
            </p>
          )}
          {notaDeLaVistaPrevia?.(etapa.preparadas.enviar.map((e) => e.fila))}
          {(() => {
            const aviso = avisoDeCostosQueCambian(etapa.revision.cambianDeCosto, cosas)
            const casilla = casillaDeLosCostos(etapa.revision, cosas)
            return aviso === null ? null : (
              <div className="space-y-2 rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-xs leading-relaxed text-alerta">
                <p>{aviso}</p>
                {casilla !== null && (
                  <label className="flex items-start gap-2 text-sm font-medium text-tinta">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={conservarCostos}
                      onChange={(e) => setConservarCostos(e.target.checked)}
                    />
                    <span>{casilla.texto}</span>
                  </label>
                )}
              </div>
            )
          })()}
          <Detalle revision={etapa.revision} antes />
          {etapa.errorAlImportar !== null && <ErrorBox message={etapa.errorAlImportar} />}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setEtapa({ es: 'elegir', error: null })}>
              Elegir otro archivo
            </Button>
            {(() => {
              const n = etapa.revision.seCrean + etapa.revision.seActualizan
              return (
                <Button onClick={() => void confirmar()} disabled={n === 0}>
                  {n === 0
                    ? 'No hay nada que subir'
                    : `Subir ${miles(n)} ${n === 1 ? cosas.singular : cosas.plural}`}
                </Button>
              )
            })()}
          </div>
        </div>
      )}

      {etapa.es === 'importando' && (
        <Loading
          label={
            etapa.total > FILAS_POR_PEDIDO
              ? `Subiendo ${miles(etapa.listas)} de ${miles(etapa.total)}. No cierres esta ventana.`
              : `Subiendo ${miles(etapa.total)} ${etapa.total === 1 ? cosas.singular : cosas.plural}. No cierres esta ventana.`
          }
        />
      )}

      {etapa.es === 'listo' && (
        <div className="space-y-4">
          <p className="text-sm font-medium text-ok">Listo, tu lista quedó cargada.</p>
          <Cifras revision={etapa.revision} etiquetas={['Cargados', 'Actualizados', 'No entraron']} />
          <Detalle revision={etapa.revision} antes={false} />
          <div className="flex justify-end">
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Un paso numerado: es un trámite con orden, y el número lo dice sin explicarlo. */
function PasoDeLaCarga({ numero, titulo, children }: { numero: number; titulo: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-bgsoft font-mono text-xs font-semibold text-gris">
        {numero}
      </span>
      <div className="min-w-0 flex-1 text-xs leading-relaxed text-gris">
        <p className="text-sm font-medium text-tinta">{titulo}</p>
        {children}
      </div>
    </li>
  )
}

function Cifras({ revision, etiquetas }: { revision: Revision; etiquetas: [string, string, string] }) {
  const valores = [revision.seCrean, revision.seActualizan, revision.problemas.length]
  return (
    <div className="grid grid-cols-3 gap-3 rounded-xl border border-linea p-3">
      {valores.map((valor, i) => (
        <div key={etiquetas[i]}>
          <div className="text-xs text-gris">{etiquetas[i]}</div>
          <div
            className={`font-mono text-xl font-medium tabular-nums ${i === 2 && valor > 0 ? 'text-error' : ''}`}
          >
            {miles(valor)}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Las filas que no entran y las que entran con aviso, cada una con su fila de la hoja. */
function Detalle({ revision, antes }: { revision: Revision; antes: boolean }) {
  return (
    <>
      {revision.problemas.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-tinta">
            {antes ? 'Estas filas no se van a cargar:' : 'Estas filas no se cargaron:'}
          </p>
          <ListaDeFilas
            filas={revision.problemas.map((p) => ({ numero: p.numero, nombre: p.nombre, texto: p.motivo }))}
            tono="error"
          />
          <p className="text-xs leading-relaxed text-gris">
            {antes
              ? 'Puedes subir el resto ahora y corregir estas en tu archivo después: al subirlo de nuevo, lo que ya entró se actualiza sin repetirse.'
              : 'Corrige solo estas filas en tu archivo y vuelve a subirlo: lo que ya entró no se repite.'}
          </p>
        </div>
      )}
      {revision.avisos.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-tinta">
            {antes ? 'Estas se cargan, pero conviene que las mires:' : 'Estas se cargaron con un aviso:'}
          </p>
          <ListaDeFilas
            filas={revision.avisos.map((a) => ({ numero: a.numero, nombre: a.nombre, texto: a.aviso }))}
            tono="gris"
          />
        </div>
      )}
    </>
  )
}

function ListaDeFilas({
  filas,
  tono,
}: {
  filas: { numero: number; nombre: string; texto: string }[]
  tono: 'error' | 'gris'
}) {
  return (
    <div className="max-h-56 divide-y divide-linea overflow-y-auto rounded-lg border border-linea">
      {filas.map((f, i) => (
        <div key={`${f.numero}-${i}`} className="px-3 py-2 text-sm">
          <span className="font-mono text-xs tabular-nums text-gris">fila {f.numero}</span> {f.nombre}
          <div className={`text-xs ${tono === 'error' ? 'text-error' : 'text-gris'}`}>{f.texto}</div>
        </div>
      ))}
    </div>
  )
}
