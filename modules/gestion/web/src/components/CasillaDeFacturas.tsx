import { useState } from 'react'
import { comprasApi, type BandejaDeFacturas, type DocumentoDeLaBandeja } from '../api/proveedores'
import {
  avisoDeVersiones,
  cuandoLlego,
  laDelDocumento,
  marcaDelTimbre,
  nombreDelDocumento,
} from '../lib/casilla-de-facturas'
import { clp } from '../lib/format'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { useConfirmar } from './Confirmar'
import type { FacturaEnCola } from './FacturaDesdeXml'
import { Badge, Button, Card } from './ui'

/**
 * LO QUE LLEGÓ A LA CASILLA DE FACTURAS.
 *
 * Los proveedores mandan sus facturas al correo de la casilla del negocio y
 * aparecen acá solas, sin bajar ni subir nada. Se revisan con la misma pantalla
 * que el XML que se sube a mano y se confirman con un clic.
 *
 * Si no llegó nada, dice cuál es la dirección y cómo conectarla, que es lo único
 * que el negocio tiene que hacer una vez.
 */
export function CasillaDeFacturas({
  recarga,
  onRevisar,
}: {
  /** Cambia cuando hay que volver a pedir la bandeja (al terminar de revisar). */
  recarga: number
  onRevisar: (cola: FacturaEnCola[]) => void
}) {
  const bandejaQ = useFetch<BandejaDeFacturas>(() => comprasApi.bandeja(), [recarga])
  const { confirmar, dialogo } = useConfirmar()
  const [abriendo, setAbriendo] = useState(false)
  const [comoConectarla, setComoConectarla] = useState(false)

  if (bandejaQ.data === null) return null
  const { direccion, puedeRecibir, porRevisar } = bandejaQ.data
  const pendientes = bandejaQ.data.documentos

  async function revisar(documentos: DocumentoDeLaBandeja[]) {
    setAbriendo(true)
    const cola: FacturaEnCola[] = []
    for (const documento of documentos) {
      try {
        const { archivo, nombreArchivo } = await comprasApi.archivoDeLaBandeja(documento.id)
        const { facturas } = await comprasApi.leerXml(archivo)
        for (const factura of laDelDocumento(facturas, documento)) cola.push({ archivo, nombreArchivo, factura })
      } catch (e) {
        toast(`${nombreDelDocumento(documento)}: ${e instanceof Error ? e.message : 'no se pudo abrir'}`, 'error')
      }
    }
    setAbriendo(false)
    if (cola.length > 0) onRevisar(cola)
  }

  async function descartar(documento: DocumentoDeLaBandeja) {
    const sigue = await confirmar({
      titulo: 'Sacar de la bandeja',
      texto: `${nombreDelDocumento(documento)} de ${documento.razonSocialEmisor} deja de aparecer acá. No se carga ni se borra.`,
      boton: 'Sí, sácala',
    })
    if (!sigue) return
    try {
      await comprasApi.descartarDeLaBandeja(documento.id)
      bandejaQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo sacar', 'error')
    }
  }

  if (pendientes.length === 0) {
    if (direccion === null) return null
    // SIN RUT NO ENTRA NADA: la casilla solo guarda lo que viene a nombre del
    // negocio. Decirlo antes de que alguien registre la dirección en el SII y
    // se quede esperando facturas que nunca aparecen.
    if (!puedeRecibir) {
      return (
        <div className="mb-4 rounded-lg border border-linea bg-white px-4 py-3 text-sm text-gris">
          Tus proveedores pueden mandarte las facturas directo a HiGestio. Para eso, anota el RUT de tu negocio en
          Configuración: la casilla solo recibe lo que viene a tu nombre.
        </div>
      )
    }
    return (
      <div className="mb-4 rounded-lg border border-linea bg-white px-4 py-3 text-sm text-gris">
        Tu casilla de facturas es <span className="font-medium text-tinta">{direccion}</span>. Regístrala en el SII
        y las facturas de tus proveedores llegan solas acá.{' '}
        <button
          type="button"
          className="font-medium text-acento underline-offset-2 hover:underline"
          onClick={() => setComoConectarla((v) => !v)}
        >
          {comoConectarla ? 'Ocultar' : 'Cómo'}
        </button>
        {comoConectarla && (
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Entra a sii.cl con el certificado digital del representante legal.</li>
            <li>Factura electrónica, Sistema de Facturación de Mercado, Actualizar datos de la empresa.</li>
            <li>
              En "Mail contacto empresas" pon <span className="font-medium text-tinta">{direccion}</span> y guarda.
            </li>
            <li>
              Algunos proveedores siguen mandando al correo antiguo unos días: esas facturas súbelas con "Subir XML
              de la factura".
            </li>
          </ol>
        )}
      </div>
    )
  }

  return (
    <Card className="mb-4 p-0">
      {dialogo}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linea px-4 py-3">
        <div>
          <div className="font-medium">
            Llegaron a tu casilla{' '}
            <span className="text-gris">· {porRevisar === 1 ? '1 por revisar' : `${porRevisar} por revisar`}</span>
          </div>
          {direccion !== null && <div className="text-xs text-gris">{direccion}</div>}
        </div>
        {pendientes.length > 1 && (
          <Button onClick={() => void revisar(pendientes)} disabled={abriendo}>
            {abriendo ? 'Abriendo' : 'Revisar todas'}
          </Button>
        )}
      </div>
      <ul className="divide-y divide-linea">
        {pendientes.slice(0, 20).map((d) => {
          const marca = marcaDelTimbre(d)
          const versiones = avisoDeVersiones(d)
          return (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium">{d.razonSocialEmisor}</div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gris">
                  <span>
                    {nombreDelDocumento(d)} · {cuandoLlego(d.recibidoEn, new Date())}
                  </span>
                  <Badge tone={marca.tono}>{marca.texto}</Badge>
                </div>
                {versiones !== null && <div className="mt-1 text-xs text-alerta">{versiones}</div>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-sm tabular-nums">{clp(d.montoTotal)}</span>
                <Button variant="ghost" onClick={() => void descartar(d)} disabled={abriendo}>
                  Sacar
                </Button>
                <Button onClick={() => void revisar([d])} disabled={abriendo}>
                  Revisar
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      {porRevisar > 20 && (
        <div className="border-t border-linea px-4 py-2 text-xs text-gris">
          Y {porRevisar - 20} más. Con "Revisar todas" van una detrás de otra.
        </div>
      )}
    </Card>
  )
}
