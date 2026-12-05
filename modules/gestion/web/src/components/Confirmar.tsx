import { useCallback, useState, type ReactNode } from 'react'
import { escribioLaPalabra } from '../lib/palabra-escrita'
import { Button, Input, Modal } from './ui'

/**
 * PREGUNTAR ANTES, CON EL CUADRO DE LA APLICACIÓN.
 *
 * `window.confirm` sale en la ventanita del navegador: no respeta el tamaño de
 * letra elegido en el sistema, así que justo el aviso que más importa ("se sacan
 * 15 renglones", "la caja no cuadra") es el que aparece más chico, y encima con
 * el nombre del sitio arriba. Esto pregunta lo mismo con el cuadro de la
 * aplicación, que sí crece con la letra y se lee.
 *
 * Se usa igual que `confirm`, pero con await:
 *
 *   const { confirmar, dialogo } = useConfirmar()
 *   if (!(await confirmar({ texto: '¿Anular la compra?' }))) return
 *   ...
 *   return <>{dialogo}</>
 */
export interface Pregunta {
  titulo?: string
  texto: string
  /** Lo que dice el botón que sigue adelante, con el verbo de lo que pasa ("Sí, anular"). Por defecto "Sí, seguir". */
  boton?: string
  /** `true` cuando lo que sigue borra o anula algo. */
  peligro?: boolean
  /** Lo que dice el botón que vuelve atrás. Por defecto "No, vuelvo". */
  cancelar?: string
  /**
   * `true` cuando lo seguro es volver: el foco (y el Enter) quedan en el botón
   * de volver, no en el de seguir. Para la pregunta que se hace porque algo
   * parece un error de tipeo: el apurado que aprieta Enter revisa, no anota.
   */
  volverEsLoSeguro?: boolean
  /**
   * Una palabra que hay que escribir para seguir, para lo que un clic de más
   * deja mal por mucho tiempo (apagar Boletas y facturas). El botón de seguir
   * queda apagado hasta que esté escrita.
   */
  escribir?: string
}

export function useConfirmar(): {
  confirmar: (pregunta: Pregunta) => Promise<boolean>
  dialogo: ReactNode
} {
  const [pendiente, setPendiente] = useState<{
    pregunta: Pregunta
    responder: (siguio: boolean) => void
  } | null>(null)
  const [escrito, setEscrito] = useState('')

  const confirmar = useCallback(
    (pregunta: Pregunta) =>
      new Promise<boolean>((resolve) => {
        setEscrito('')
        setPendiente({
          pregunta,
          responder: (siguio) => {
            setPendiente(null)
            resolve(siguio)
          },
        })
      }),
    [],
  )

  const falta =
    pendiente?.pregunta.escribir !== undefined && !escribioLaPalabra(escrito, pendiente.pregunta.escribir)

  const dialogo =
    pendiente === null ? null : (
      <Modal
        open
        // Cerrar el cuadro es decir que no: es lo mismo que Cancelar. Y no hay
        // nada que perder: la palabra escrita no se guarda.
        onClose={() => pendiente.responder(false)}
        sinPreguntarAlCerrar
        title={pendiente.pregunta.titulo ?? 'Confirma'}
      >
        <div className="space-y-4">
          <p className="text-sm whitespace-pre-line">{pendiente.pregunta.texto}</p>
          {pendiente.pregunta.escribir !== undefined && (
            <Input
              autoFocus
              aria-label={`Escribe ${pendiente.pregunta.escribir} para seguir`}
              placeholder={pendiente.pregunta.escribir}
              autoComplete="off"
              value={escrito}
              onChange={(e) => setEscrito(e.target.value)}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button
              autoFocus={pendiente.pregunta.volverEsLoSeguro === true && pendiente.pregunta.escribir === undefined}
              variant="ghost"
              onClick={() => pendiente.responder(false)}
            >
              {pendiente.pregunta.cancelar ?? 'No, vuelvo'}
            </Button>
            <Button
              autoFocus={pendiente.pregunta.volverEsLoSeguro !== true}
              variant={pendiente.pregunta.peligro === true ? 'danger' : 'primary'}
              disabled={falta}
              onClick={() => pendiente.responder(true)}
            >
              {pendiente.pregunta.boton ?? 'Sí, seguir'}
            </Button>
          </div>
        </div>
      </Modal>
    )

  return { confirmar, dialogo }
}
