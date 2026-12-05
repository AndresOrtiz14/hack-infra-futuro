import { useState, type FormEvent } from 'react'
import { usuariosApi } from '../api/usuarios'
import { toast } from '../lib/toast'
import { Button, ErrorBox, Field, Input, Modal } from './ui'

/**
 * El usuario se cambia SU clave, sea o no administrador.
 *
 * Pide la actual, a diferencia del reseteo que hace el dueño sobre otro
 * usuario (pantalla Usuarios): si el cajero deja la
 * sesión abierta y se va, cualquiera podría cambiarle la clave y quedarse con
 * su usuario, que es el que queda firmando las ventas.
 */
export function MiClaveModal({ onClose }: { onClose: () => void }) {
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (nueva !== repetir) {
      setError('Las dos claves no coinciden.')
      return
    }
    setGuardando(true)
    try {
      const { otrasSesionesCerradas } = await usuariosApi.cambiarMiPassword(actual, nueva)
      toast(
        otrasSesionesCerradas
          ? 'Tu clave quedó cambiada. Si tenías la sesión abierta en otro equipo, ahí vas a tener que entrar de nuevo.'
          : 'Tu clave quedó cambiada',
      )
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la clave')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Cambiar mi clave">
      {/* Las claves no se graban, ni tapadas (ver `lib/analitica`). */}
      <form onSubmit={submit} className="space-y-3" data-analitica-ocultar>
        <Field label="Tu clave de ahora">
          <Input
            type="password"
            autoComplete="current-password"
            autoFocus
            value={actual}
            onChange={(e) => setActual(e.target.value)}
            required
          />
        </Field>
        <Field label="Clave nueva">
          <Input
            type="password"
            autoComplete="new-password"
            value={nueva}
            onChange={(e) => setNueva(e.target.value)}
            required
            minLength={8}
          />
        </Field>
        <Field label="Repítela">
          <Input
            type="password"
            autoComplete="new-password"
            value={repetir}
            onChange={(e) => setRepetir(e.target.value)}
            required
            minLength={8}
          />
        </Field>
        <p className="text-xs text-gris">Mínimo 8 caracteres.</p>
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Cambiar mi clave'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

