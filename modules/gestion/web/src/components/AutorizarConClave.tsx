import { useState, type FormEvent } from 'react'
import { Button, ErrorBox, Field, Input, Modal } from './ui'

/**
 * LO DELICADO SE AUTORIZA CON LA CLAVE DE UN ADMINISTRADOR, Y CON MOTIVO.
 *
 * Anular una recarga o un depósito de la máquina mal anotado es plata que se
 * va. Nació para el salón del restaurant (que salió de HiGestio) y se quedó
 * porque sirve igual en cualquier pantalla: el encargado escribe su clave sobre
 * esa misma pantalla, sin cerrar nada, y queda en la bitácora quién lo
 * autorizó y por qué.
 *
 * La acción la hace este mismo cuadro: si la clave está mala, el error sale acá
 * y se vuelve a escribir, sin perder el motivo. La clave no se queda en la
 * pantalla: se borra después de cada intento.
 */
export function AutorizarConClave({
  titulo,
  texto,
  motivos,
  boton,
  onAutorizar,
  onClose,
}: {
  titulo: string
  texto: string
  /** Los motivos de siempre, para tocar en vez de escribir. */
  motivos: string[]
  /** El verbo de lo que pasa: "Sacar de la cuenta", "Anular la mesa". */
  boton: string
  onAutorizar: (motivo: string, clave: string) => Promise<void>
  onClose: () => void
}) {
  const [motivo, setMotivo] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (motivo.trim() === '' || clave === '' || enviando) return
    setEnviando(true)
    setError(null)
    try {
      await onAutorizar(motivo.trim(), clave)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo')
    } finally {
      setClave('')
      setEnviando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={titulo}>
      <form onSubmit={(e) => void enviar(e)} className="space-y-3">
        <p className="text-sm">{texto}</p>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-gris">Por qué</span>
          <div className="mb-2 flex flex-wrap gap-2">
            {motivos.map((m) => (
              <Button key={m} type="button" variant={motivo === m ? 'primary' : 'ghost'} onClick={() => setMotivo(m)}>
                {m}
              </Button>
            ))}
          </div>
          <Input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="O escríbelo"
            maxLength={200}
            aria-label="Por qué"
          />
        </div>
        <Field label="Clave de un administrador">
          {/* La clave no se graba en las grabaciones de pantalla (ver `lib/analitica`). */}
          <Input
            type="password"
            data-analitica-ocultar
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            autoComplete="off"
            placeholder="La escribe el encargado"
          />
        </Field>
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            No, vuelvo
          </Button>
          <Button type="submit" variant="danger" disabled={motivo.trim() === '' || clave === '' || enviando}>
            {enviando ? 'Revisando...' : boton}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
