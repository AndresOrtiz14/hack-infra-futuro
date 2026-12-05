import { useState, type ChangeEvent } from 'react'
import { certificacionApi, type Certificacion, type PasoMarcable } from '../api/certificacion'
import { useFetch } from '../lib/useFetch'
import { useAuth } from '../lib/auth'
import { fecha } from '../lib/format'
import { toast } from '../lib/toast'
import {
  ENLACES_DEL_SII,
  NOMBRE_DE_QUIEN,
  PASOS_DE_LA_GUIA,
  desdeCuandoAutorizado,
  esMarcable,
  estadoDelPaso,
  hoyEnChile,
  pasoQueSePuedeDeshacer,
  textoDelEnvio,
  type EstadoDelPaso,
  type PasoDeLaGuia,
} from '../lib/certificacion'
import { EnlaceDeSoporteSii, Flecha } from './AyudaSii'
import { Badge, Button, Card, ErrorBox, Input, Loading } from './ui'

/**
 * AUTORÍZATE ANTE EL SII PARA EMITIR BOLETAS (PRD de la certificación guiada).
 *
 * El SII autoriza a cada negocio, no al sistema, y mientras HiGestio no sea
 * Proveedor Autorizado cada cliente nuevo pasa por un set de pruebas. Esto le
 * muestra al dueño los pasos en orden, quién hace cada uno, el enlace exacto
 * del SII y el botón para contar que ya lo hizo.
 *
 * Va entre el certificado y los folios porque ese es el orden de verdad: el set
 * se firma con el certificado, y sin autorización el SII no entrega folios.
 * Al que ya está autorizado (ya emite boletas de producción) se lo dice en una
 * línea y no le muestra nada más.
 */
export function CertificacionAnteElSii({
  abierta = true,
  alAlternar,
}: {
  /**
   * La pestaña SII la muestra plegada en una línea, como sus pasos: son ocho
   * pasos más y solo le sirven al que va a dar boleta. Sin `alAlternar` va
   * siempre abierta.
   */
  abierta?: boolean
  alAlternar?: () => void
} = {}) {
  const { user } = useAuth()
  const esAdmin = user?.esAdmin === true
  const consulta = useFetch<Certificacion>(() => certificacionApi.consultar())
  /** Lo que devolvió la última acción: evita volver a preguntar después de cada botón. */
  const [ultima, setUltima] = useState<Certificacion | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const c = ultima ?? consulta.data

  async function hacer(accion: string, trabajo: () => Promise<Certificacion>) {
    setOcupado(accion)
    setError(null)
    try {
      setUltima(await trabajo())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos guardarlo. Prueba de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  if (c == null) {
    if (consulta.error !== null) return <ErrorBox message={consulta.error} />
    return (
      <Card className="p-5">
        <Loading label="Revisando tu autorización ante el SII" />
      </Card>
    )
  }

  if (c.yaAutorizado) {
    return (
      <Card className="flex items-center gap-2 p-4 text-sm">
        <Badge tone="green">Autorizado</Badge>
        <span className="text-gris">El SII ya te autorizó para emitir boletas electrónicas.</span>
      </Card>
    )
  }

  if (c.pasoActual === 'completa') {
    return (
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Ya estás autorizado ante el SII</h2>
          <Badge tone="green">Listo</Badge>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-gris">
          Puedes emitir boletas electrónicas {c.declaracionEl ? desdeCuandoAutorizado(c.declaracionEl) : ''}. Lo que
          sigue es pedir tus folios de verdad, en el paso de abajo.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-gris">
          Si recibes pagos con tarjeta, el SII pide además que declares tu modelo de emisión.{' '}
          <a className="font-medium text-acento underline" href={ENLACES_DEL_SII.modeloDeEmision} target="_blank" rel="noopener noreferrer">
            Declararlo en el SII
          </a>
        </p>
      </Card>
    )
  }

  const actual = PASOS_DE_LA_GUIA.findIndex((p) => p.id === c.pasoActual)
  /**
   * LA LÍNEA PLEGADA dice en qué va, para que se note sin abrirla: "va en el
   * paso 3 de 8". Mide 44 px y lleva la flecha, igual que los pasos de la pestaña.
   */
  const linea = alAlternar && (
    <button
      type="button"
      onClick={alAlternar}
      aria-expanded={abierta}
      className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-linea bg-white px-3 py-2 text-left transition-colors hover:bg-bgsoft"
    >
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-medium text-tinta">Autorización del SII para boletas</span>
        <span className="ml-auto text-xs text-grisclaro">
          {actual >= 0 ? `Va en el paso ${actual + 1} de ${PASOS_DE_LA_GUIA.length}` : 'Pendiente'}
        </span>
      </span>
      <Flecha abierta={abierta} />
    </button>
  )
  if (!abierta && linea) return linea

  return (
    <div className={linea ? 'space-y-2 pb-2' : undefined}>
      {linea}
      <GuiaAbierta c={c} esAdmin={esAdmin} ocupado={ocupado} error={error} hacer={hacer} />
    </div>
  )
}

/** La guía entera, con los ocho pasos y el que toca abierto. */
function GuiaAbierta({
  c,
  esAdmin,
  ocupado,
  error,
  hacer,
}: {
  c: Certificacion
  esAdmin: boolean
  ocupado: string | null
  error: string | null
  hacer: (accion: string, trabajo: () => Promise<Certificacion>) => Promise<void>
}) {
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Autorízate ante el SII para emitir boletas</h2>
      <p className="mt-1 text-sm leading-relaxed text-gris">
        El SII autoriza a cada negocio, no al sistema: antes de tu primera boleta electrónica hay que mandarle
        unos documentos de prueba. Los pasos que dicen "Lo haces tú" se hacen en el sitio del SII con la clave
        tributaria del negocio, en unos minutos cada uno. El resto lo hacemos nosotros.
      </p>

      {c.usaSistemaGratuito === null && (
        <PreguntaDelSistemaGratuito
          esAdmin={esAdmin}
          ocupado={ocupado !== null}
          responder={(usa) => void hacer('gratuito', () => certificacionApi.sistemaGratuito(usa))}
        />
      )}

      <ol className="mt-4 space-y-2">
        {PASOS_DE_LA_GUIA.map((paso, indice) => (
          <PasoDeLaCertificacion
            key={paso.id}
            paso={paso}
            numero={indice + 1}
            estado={estadoDelPaso(c, paso.id)}
            c={c}
            esAdmin={esAdmin}
            ocupado={ocupado}
            hacer={hacer}
          />
        ))}
      </ol>

      {error !== null && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}
    </Card>
  )
}

function PreguntaDelSistemaGratuito({
  esAdmin,
  ocupado,
  responder,
}: {
  esAdmin: boolean
  ocupado: boolean
  responder: (usa: boolean) => void
}) {
  return (
    <div className="mt-3 rounded-lg border border-linea bg-bgsoft p-3 text-sm">
      <p className="font-medium">¿Hoy emites tus boletas en el portal gratuito del SII?</p>
      <p className="mt-0.5 text-xs text-gris">De eso depende si al final tienes que desafiliarte de ese portal.</p>
      {esAdmin ? (
        <div className="mt-2 flex gap-2">
          <Button variant="ghost" disabled={ocupado} onClick={() => responder(true)}>
            Sí, emito ahí
          </Button>
          <Button variant="ghost" disabled={ocupado} onClick={() => responder(false)}>
            No
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-gris">Lo contesta un administrador del negocio.</p>
      )}
    </div>
  )
}

const CHIP: Record<EstadoDelPaso, { texto: string; tono: 'green' | 'amber' | 'gray' }> = {
  hecho: { texto: 'Listo', tono: 'green' },
  ahora: { texto: 'Ahora', tono: 'amber' },
  despues: { texto: 'Después', tono: 'gray' },
  no_aplica: { texto: 'No te toca', tono: 'gray' },
}

function PasoDeLaCertificacion({
  paso,
  numero,
  estado,
  c,
  esAdmin,
  ocupado,
  hacer,
}: {
  paso: PasoDeLaGuia
  numero: number
  estado: EstadoDelPaso
  c: Certificacion
  esAdmin: boolean
  ocupado: string | null
  hacer: (accion: string, trabajo: () => Promise<Certificacion>) => Promise<void>
}) {
  const chip = CHIP[estado]
  const deshacible = esAdmin && estado === 'hecho' && pasoQueSePuedeDeshacer(c) === paso.id
  const cuando = fechaDelPaso(c, paso.id)
  return (
    <li
      className={`rounded-lg border p-3 ${
        estado === 'ahora' ? 'border-acento/40 bg-acento/5' : 'border-linea bg-white'
      } ${estado === 'no_aplica' ? 'opacity-60' : ''}`}
      aria-current={estado === 'ahora' ? 'step' : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs tabular-nums text-gris">{numero}</span>
        <span className="text-sm font-medium">{paso.titulo}</span>
        <Badge tone={chip.tono}>{chip.texto}</Badge>
        <span className="text-xs text-gris">{NOMBRE_DE_QUIEN[paso.quien]}</span>
        {estado === 'hecho' && cuando !== null && <span className="text-xs text-grisclaro">el {fecha(cuando)}</span>}
        {deshacible && esMarcable(paso.id) && (
          <button
            type="button"
            className="ml-auto text-xs font-medium text-gris underline hover:text-tinta"
            disabled={ocupado !== null}
            onClick={() => void hacer('deshacer', () => certificacionApi.desmarcar(paso.id as PasoMarcable))}
          >
            Deshacer
          </button>
        )}
      </div>
      {estado === 'ahora' && <QueHacer paso={paso} c={c} esAdmin={esAdmin} ocupado={ocupado} hacer={hacer} />}
    </li>
  )
}

function fechaDelPaso(c: Certificacion, paso: PasoDeLaGuia['id']): string | null {
  switch (paso) {
    case 'postulado':
      return c.postuladoEl
    case 'set_pedido':
      return c.setPedidoEl
    case 'folios_de_prueba':
      return c.foliosDePrueba?.cargadosEl ?? null
    case 'set_emitido':
      return c.reporte?.enviadoEl ?? null
    case 'revision_pedida':
      return c.revisionPedidaEl
    case 'set_aprobado':
      return c.aprobadoEl
    case 'declaracion':
      return c.declaracionEl
    case 'desafiliado':
      return c.desafiliadoEl
  }
}

function QueHacer({
  paso,
  c,
  esAdmin,
  ocupado,
  hacer,
}: {
  paso: PasoDeLaGuia
  c: Certificacion
  esAdmin: boolean
  ocupado: string | null
  hacer: (accion: string, trabajo: () => Promise<Certificacion>) => Promise<void>
}) {
  const [dia, setDia] = useState(() => hoyEnChile())
  const envio = c.envios.at(-1) ?? null

  async function subirArchivo(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    const texto = await archivo.text()
    await hacer('folios', () => certificacionApi.subirFolios(texto))
  }

  async function copiar(numero: string) {
    try {
      await navigator.clipboard.writeText(numero)
      toast('Número copiado. Pégalo en el sitio del SII.')
    } catch {
      toast('No pudimos copiarlo. Anótalo a mano: son diez números.', 'error')
    }
  }

  const marcar = (dato?: string) =>
    void hacer(paso.id, () => certificacionApi.marcar(paso.id as PasoMarcable, dato))

  return (
    <div className="mt-2 space-y-2 pl-5 text-sm">
      <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-gris">
        {paso.queHacer.map((frase) => (
          <li key={frase}>{frase}</li>
        ))}
      </ul>

      {paso.id === 'revision_pedida' && c.envioAceptado !== null && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-linea bg-white p-2">
          <span className="text-xs text-gris">Número de seguimiento</span>
          <span className="font-mono text-base tabular-nums">{c.envioAceptado.trackId}</span>
          <Button variant="ghost" onClick={() => void copiar(c.envioAceptado!.trackId)}>
            Copiar
          </Button>
        </div>
      )}

      {paso.id === 'set_emitido' && (
        <div className="space-y-1 text-xs text-gris">
          {c.faltaParaElSet.length > 0 && (
            <p role="alert" className="rounded-lg border border-alertalinea bg-alertabg p-2 text-tinta">
              Para mandar los documentos de prueba nos falta {c.faltaParaElSet.join(' y ')}. Complétalo arriba, en los pasos 1 y 2 de esta
              pestaña.
            </p>
          )}
          {envio !== null ? (
            <p>
              Último envío, el {fecha(envio.enviadoEl)}: {textoDelEnvio(envio).texto}
            </p>
          ) : (
            <p>Todavía no lo mandamos.</p>
          )}
          <p>
            ¿Apurado?{' '}
            <EnlaceDeSoporteSii asunto="Mi set de pruebas del SII">Escríbenos</EnlaceDeSoporteSii>
          </p>
        </div>
      )}

      {paso.id === 'folios_de_prueba' && c.foliosDePrueba !== null && (
        <p className="text-xs text-gris">
          Quedan {c.foliosDePrueba.libres} folios de prueba sin usar y el set usa 5: pide más y súbelos.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {paso.enlace && (
          <a
            className="inline-flex min-h-11 items-center rounded-lg border border-linea bg-white px-4 text-sm font-medium text-tinta hover:bg-bgsoft"
            href={paso.enlace.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {paso.enlace.texto}
          </a>
        )}

        {esAdmin && paso.id === 'postulado' && (
          <>
            <Input
              type="date"
              aria-label="Día en que postulaste"
              className="w-auto"
              value={dia}
              max={hoyEnChile()}
              onChange={(e) => setDia(e.target.value)}
            />
            <Button disabled={ocupado !== null || dia === ''} onClick={() => marcar(dia)}>
              {ocupado === paso.id ? 'Guardando' : paso.boton}
            </Button>
          </>
        )}

        {esAdmin && paso.id === 'folios_de_prueba' && (
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg bg-acento px-4 text-sm font-medium text-white hover:brightness-110">
            {ocupado === 'folios' ? 'Subiendo' : 'Subir el archivo de folios'}
            <input
              type="file"
              accept=".xml,text/xml"
              className="sr-only"
              disabled={ocupado !== null}
              onChange={(e) => void subirArchivo(e)}
            />
          </label>
        )}

        {esAdmin && paso.boton && paso.id !== 'postulado' && esMarcable(paso.id) && (
          <Button
            disabled={ocupado !== null || (paso.id === 'desafiliado' && c.usaSistemaGratuito === null)}
            onClick={() => marcar()}
          >
            {ocupado === paso.id ? 'Guardando' : paso.boton}
          </Button>
        )}
      </div>

      {!esAdmin && paso.quien === 'tu' && (
        <p className="text-xs text-gris">Lo marca un administrador del negocio cuando esté hecho.</p>
      )}
    </div>
  )
}
