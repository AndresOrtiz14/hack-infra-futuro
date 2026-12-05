import { Link } from 'react-router-dom'
import { guiasApi, type EstadoGuiaElectronica } from '../api/guias'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { avisoDeGuias, estadoAnteElSii, POR_QUE_SALIO_INTERNA } from '../lib/guia-electronica'
import { Badge } from './ui'

/**
 * EL AVISO DE ARRIBA DE DESPACHOS Y TRASPASOS (24-10-2026): si las guías salen
 * internas porque faltan folios de guía, lo dice y lleva a pedirlos.
 */
export function AvisoDeGuiasElectronicas({ estado }: { estado: EstadoGuiaElectronica | null }) {
  const aviso = avisoDeGuias(estado)
  if (aviso === null) return null
  return (
    <div className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-4 text-sm">
      <p className="font-semibold">{aviso.titulo}</p>
      <p className="mt-1 leading-relaxed text-gris">{aviso.texto}</p>
      {aviso.enlace && (
        <Link
          to={aviso.enlace.a}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-acento px-4 text-sm font-medium text-white"
        >
          {aviso.enlace.texto}
        </Link>
      )}
    </div>
  )
}

/**
 * CÓMO VA LA GUÍA DE UN DESPACHO O UN TRASPASO ANTE EL SII, con el papel de la
 * guía electrónica a un toque. Si salió interna y el negocio sí tiene guías
 * electrónicas, dice por qué. Con la emisión apagada o un servidor de antes no
 * pregunta nada.
 */
export function GuiaAnteElSii({
  origenId,
  estado,
  porQueInterna = POR_QUE_SALIO_INTERNA,
}: {
  origenId: string
  estado: EstadoGuiaElectronica | null
  /** Qué se dice cuando esta salió interna y el negocio sí tiene guías electrónicas. */
  porQueInterna?: string
}) {
  const pregunta = estado !== null && estado.motivo !== 'emision_apagada'
  const { data: dte } = useFetch(() => (pregunta ? guiasApi.deUnOrigen(origenId) : Promise.resolve(null)), [origenId, pregunta])
  if (!pregunta) return null
  if (dte === null || dte === undefined) {
    return estado?.electronica ? (
      <div className="mt-1 text-xs text-gris">Guía interna. {porQueInterna}</div>
    ) : null
  }
  const { texto, tono } = estadoAnteElSii(dte)
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <Badge tone={tono}>{texto}</Badge>
      <button
        onClick={() => void guiasApi.abrirPapel(origenId).catch((e: unknown) => toast(e instanceof Error ? e.message : 'No se pudo abrir la guía', 'error'))}
        className="min-h-11 px-1 text-[13px] font-medium text-acento hover:underline"
      >
        Ver la guía del SII
      </button>
    </div>
  )
}
