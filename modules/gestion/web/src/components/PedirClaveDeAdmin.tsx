import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from '../lib/toast'
import { Button, Field, Input, Modal } from './ui'

/**
 * LA CLAVE DE UN ADMINISTRADOR, tipeada sobre la pantalla del cajero. Lo
 * delicado se autoriza así y no con el rol de la sesión: el cajero llama al
 * jefe, el jefe la escribe, y nadie cierra ni cambia de usuario.
 *
 * La clave no queda escrita: si falla, se tipea de nuevo. Y no se graba en la
 * analítica (`data-analitica-ocultar`).
 */
export function PedirClaveDeAdmin({
  titulo,
  children,
  verbo,
  onClose,
  onConfirmar,
}: {
  titulo: string
  /** Qué se está autorizando, en palabras. */
  children: ReactNode
  verbo: string
  onClose: () => void
  onConfirmar: (clave: string) => Promise<void>
}) {
  const [clave, setClave] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (enviando || clave === '') return
    setEnviando(true)
    try {
      await onConfirmar(clave)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo confirmar', 'error')
    } finally {
      setClave('')
      setEnviando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={titulo}>
      <form onSubmit={enviar} className="space-y-4" data-analitica-ocultar>
        <div className="text-sm text-gris">{children}</div>
        <Field label="Clave de administrador">
          <Input
            autoFocus
            type="password"
            // "off": es la clave del jefe en el equipo del cajero, y el
            // navegador no tiene que ofrecer guardarla.
            autoComplete="off"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            placeholder="La de un administrador del negocio"
            required
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enviando || clave === ''}>
            {enviando ? 'Confirmando' : verbo}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
