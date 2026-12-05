import { useEffect, useRef, useState } from 'react'
import { mandarFotoDeFactura } from '../api/fotos-de-facturas'
import { comprasApi, type FotoDeFactura, type FotosDeFacturas as LasFotos } from '../api/proveedores'
import { cuandoLlego } from '../lib/casilla-de-facturas'
import { clp } from '../lib/format'
import { avisosDeLaBandeja, cuadritosDelQr, direccionDelQr, estadoDeLaFoto, nombreDeLaFoto } from '../lib/fotos-de-facturas'
import { imagenDelArchivo, prepararFoto } from '../lib/foto-de-la-hoja'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { useConfirmar } from './Confirmar'
import type { FacturaEnCola } from './FacturaDesdeXml'
import { Badge, Button, Card } from './ui'

/** Mientras alguna se está leyendo, se vuelve a preguntar seguido. */
const CADA_MS_LEYENDO = 4000
/**
 * Sin nada leyéndose, igual se pregunta cada tanto: la foto la manda otro
 * celular y esta pantalla no tiene cómo saberlo. Antes solo se preguntaba con
 * una leyéndose, así que la factura nueva no aparecía hasta recargar.
 */
const CADA_MS_ESPERANDO = 8000

/**
 * LAS FACTURAS QUE LLEGAN POR FOTO, Y EL QR PARA MANDARLAS.
 *
 * El QR es fijo y se imprime para pegarlo junto a la caja: cualquiera del
 * equipo saca la foto cuando llega el camión, sin cuenta, y la factura cae acá.
 * Se revisa con la misma pantalla que el XML y se confirma con el mismo botón.
 */
export function FotosDeFacturas({
  recarga,
  onRevisar,
}: {
  recarga: number
  onRevisar: (cola: FacturaEnCola[]) => void
}) {
  const fotosQ = useFetch<LasFotos>(() => comprasApi.fotos(), [recarga])
  const { confirmar, dialogo } = useConfirmar()
  const [abriendo, setAbriendo] = useState<string | null>(null)
  /** Lo que dice el botón mientras sube; null si no está subiendo. */
  const [subiendo, setSubiendo] = useState<string | null>(null)
  const archivoRef = useRef<HTMLInputElement>(null)
  /** Null: lo decide la bandeja. Vacía, el QR se ve de entrada para que se sepa cómo empezar. */
  const [verQrElegido, setVerQr] = useState<boolean | null>(null)

  const leyendo = fotosQ.data?.fotos.some((f) => f.estado === 'leyendo') ?? false
  const encendidoAhora = fotosQ.data?.encendido ?? false
  const recargar = fotosQ.reload
  useEffect(() => {
    if (!encendidoAhora) return
    const reloj = window.setInterval(() => {
      // Con la pestaña escondida no se pregunta: al volver se pregunta al tiro.
      if (document.visibilityState === 'visible') recargar()
    }, leyendo ? CADA_MS_LEYENDO : CADA_MS_ESPERANDO)
    const alVolver = () => {
      if (document.visibilityState === 'visible') recargar()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(reloj)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [encendidoAhora, leyendo, recargar])

  // Avisa lo que llegó o quedó listo desde la última vez que se preguntó.
  const vistas = useRef<Map<string, FotoDeFactura['estado']> | null>(null)
  useEffect(() => {
    const fotos = fotosQ.data?.fotos
    if (fotos === undefined) return
    const antes = vistas.current
    vistas.current = new Map(fotos.map((f) => [f.id, f.estado]))
    if (antes === null) return
    for (const aviso of avisosDeLaBandeja(antes, fotos)) toast(aviso)
  }, [fotosQ.data])

  if (fotosQ.data === null) return null
  const { llave, encendido, fotos } = fotosQ.data
  const direccion = direccionDelQr(window.location.origin, llave)
  const verQr = verQrElegido ?? (encendido && fotos.length === 0)

  async function revisar(foto: FotoDeFactura) {
    setAbriendo(foto.id)
    try {
      const { archivo, facturas } = await comprasApi.fotoLeida(foto.id)
      onRevisar(facturas.map((factura) => ({ archivo, nombreArchivo: `foto-${foto.id}`, factura, fotoId: foto.id })))
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo abrir la foto', 'error')
    } finally {
      setAbriendo(null)
    }
  }

  /** Las fotos elegidas del aparato pasan por lo mismo que las de la cámara y entran por la llave del QR. */
  async function subir(lista: FileList | null) {
    const archivos = lista === null ? [] : [...lista]
    if (archivoRef.current !== null) archivoRef.current.value = ''
    if (archivos.length === 0 || fotosQ.data === null) return
    let mandadas = 0
    try {
      for (const [i, archivo] of archivos.entries()) {
        setSubiendo(archivos.length === 1 ? 'Subiendo' : `Subiendo ${i + 1} de ${archivos.length}`)
        const { fuente, ancho, alto } = await imagenDelArchivo(archivo)
        const foto = await prepararFoto(fuente, ancho, alto)
        URL.revokeObjectURL(foto.vistaPrevia)
        await mandarFotoDeFactura(fotosQ.data.llave, { entera: foto.entera, arriba: foto.arriba, abajo: foto.abajo })
        mandadas += 1
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo subir esa imagen', 'error')
    } finally {
      setSubiendo(null)
      if (mandadas > 0) fotosQ.reload()
    }
  }

  async function sacar(foto: FotoDeFactura) {
    const sigue = await confirmar({
      titulo: 'Sacar de la bandeja',
      texto: `${nombreDeLaFoto(foto)} deja de aparecer acá. No se carga ni se borra.`,
      boton: 'Sí, sácala',
    })
    if (!sigue) return
    try {
      await comprasApi.descartarFoto(foto.id)
      fotosQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo sacar', 'error')
    }
  }

  async function releer(foto: FotoDeFactura) {
    try {
      await comprasApi.volverALeerFoto(foto.id)
      fotosQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo volver a leer', 'error')
    }
  }

  async function cambiarQr() {
    const sigue = await confirmar({
      titulo: 'Cambiar el QR',
      texto: 'El QR que tienes impreso deja de servir y hay que imprimir el nuevo. Úsalo si el QR quedó a la vista de alguien de afuera.',
      boton: 'Sí, cámbialo',
    })
    if (!sigue) return
    try {
      await comprasApi.cambiarQrDeFotos()
      fotosQ.reload()
      toast('QR cambiado. Imprime el nuevo.')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar', 'error')
    }
  }

  return (
    <Card className="mb-4 p-0">
      {dialogo}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linea px-4 py-3">
        <div>
          <div className="font-medium">
            Facturas por foto
            {fotos.length > 0 && (
              <span className="text-gris"> · {fotos.length === 1 ? '1 por revisar' : `${fotos.length} por revisar`}</span>
            )}
          </div>
          <div className="text-xs text-gris">
            {encendido ? (
              <>
                <span className="md:hidden">Saca la foto y la factura llega acá para revisarla.</span>
                <span className="hidden md:inline">Escanea el QR con el celular y saca la foto. La factura aparece acá sola.</span>
              </>
            ) : (
              'La lectura por foto todavía no está encendida.'
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* En el celular no hay QR que escanear: se abre la cámara acá mismo. */}
          {encendido && (
            <a
              href={direccion}
              className="inline-flex min-h-11 items-center rounded-lg bg-acento px-4 text-sm font-semibold text-white md:hidden"
            >
              Sacar la foto
            </a>
          )}
          {/* La foto que ya está en el aparato (la mandaron por WhatsApp, la sacó otro): se sube acá. */}
          {encendido && (
            <>
              <input
                ref={archivoRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                aria-label="Fotos de facturas para subir"
                onChange={(e) => void subir(e.target.files)}
              />
              <Button variant="ghost" onClick={() => archivoRef.current?.click()} disabled={subiendo !== null}>
                {subiendo ?? 'Subir una foto'}
              </Button>
            </>
          )}
          <Button variant="ghost" className="hidden md:inline-flex" onClick={() => setVerQr(!verQr)}>
            {verQr ? 'Ocultar el QR' : 'Ver el QR'}
          </Button>
        </div>
      </div>

      <div className={verQr ? 'grid gap-4 p-4 md:grid-cols-[1fr_auto]' : ''}>
        {fotos.length > 0 && (
          <ul className={`divide-y divide-linea ${verQr ? 'self-start rounded-lg border border-linea' : ''}`}>
            {fotos.map((f) => {
              const estado = estadoDeLaFoto(f)
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className={`font-medium ${f.estado === 'leyendo' ? 'text-gris' : ''}`}>{nombreDeLaFoto(f)}</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gris">
                      <span>
                        {f.folio !== null && `Folio ${f.folio.toLocaleString('es-CL')} · `}
                        {cuandoLlego(f.recibidaEn, new Date())}
                      </span>
                      <Badge tone={estado.tono}>{estado.texto}</Badge>
                    </div>
                    {f.queHacer !== null && <div className="mt-1 text-xs text-alerta">{f.queHacer}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {f.montoTotal !== null && f.estado === 'lista' && (
                      <span className="font-mono text-sm tabular-nums">{clp(f.montoTotal)}</span>
                    )}
                    {f.estado !== 'leyendo' && (
                      <Button variant="ghost" onClick={() => void sacar(f)} disabled={abriendo !== null}>
                        Sacar
                      </Button>
                    )}
                    {f.estado === 'no_se_pudo' && (
                      <Button variant="ghost" onClick={() => void releer(f)}>
                        Volver a leer
                      </Button>
                    )}
                    {f.estado === 'lista' && (
                      <Button onClick={() => void revisar(f)} disabled={abriendo !== null}>
                        {abriendo === f.id ? 'Abriendo' : 'Revisar'}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {verQr && (
          <div className="hidden flex-col items-center gap-2 rounded-lg border border-linea p-4 text-center md:flex md:w-56">
            <CodigoQr texto={direccion} tamano={168} />
            <div className="text-sm font-medium">El QR de tus facturas</div>
            <div className="text-xs text-gris">Pégalo junto a la caja. Solo carga fotos a este negocio.</div>
            <Button variant="ghost" className="w-full" onClick={() => imprimirQr(direccion)}>
              Imprimir el QR
            </Button>
            <button type="button" className="text-xs text-gris underline-offset-2 hover:underline" onClick={() => void cambiarQr()}>
              Cambiar el QR
            </button>
          </div>
        )}
      </div>
    </Card>
  )
}

function CodigoQr({ texto, tamano }: { texto: string; tamano: number }) {
  const cuadritos = cuadritosDelQr(texto)
  const n = cuadritos.length
  const margen = 2
  return (
    <svg
      viewBox={`0 0 ${n + margen * 2} ${n + margen * 2}`}
      width={tamano}
      height={tamano}
      role="img"
      aria-label="Código QR para mandar fotos de facturas"
      shapeRendering="crispEdges"
      className="rounded bg-white"
    >
      <rect width="100%" height="100%" fill="#fff" />
      {cuadritos.flatMap((fila, y) =>
        fila.map((oscuro, x) => (oscuro ? <rect key={`${x}-${y}`} x={x + margen} y={y + margen} width={1} height={1} fill="#000" /> : null)),
      )}
    </svg>
  )
}

/** Una hoja aparte con el QR grande y una línea de qué hacer, para imprimir y pegar. */
function imprimirQr(direccion: string) {
  const ventana = window.open('', '_blank', 'width=600,height=760')
  if (ventana === null) {
    toast('El navegador no dejó abrir la hoja para imprimir', 'error')
    return
  }
  const cuadritos = cuadritosDelQr(direccion)
  const n = cuadritos.length
  const rects = cuadritos
    .flatMap((fila, y) => fila.map((oscuro, x) => (oscuro ? `<rect x="${x + 2}" y="${y + 2}" width="1" height="1"/>` : '')))
    .join('')
  ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QR de facturas</title>
<style>body{font-family:system-ui,sans-serif;text-align:center;padding:48px 24px;color:#111}h1{font-size:28px;margin:0 0 8px}p{font-size:16px;color:#444;margin:0 0 28px}svg{width:320px;height:320px}</style></head>
<body><h1>Facturas de proveedores</h1><p>Cuando llegue el camión, escanea y saca la foto de la factura.</p>
<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>
<script>window.onload=function(){window.print()}</script></body></html>`)
  ventana.document.close()
}
