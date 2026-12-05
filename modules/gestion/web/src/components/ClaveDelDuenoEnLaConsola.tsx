import { useState } from 'react'
import { plataformaApi, type ClaveRepuesta, type NegocioDeLaPlataforma } from '../api/plataforma'
import { textoDeLaClaveRepuesta } from '../lib/clave-repuesta'
import { toast } from '../lib/toast'
import { Button, ErrorBox, Modal } from './ui'

/**
 * REPONER LA CLAVE DEL DUEÑO (29-11-2026, #147 de la lista).
 *
 * Para el dueño que no confirmó su correo y no puede usar "olvidé mi clave":
 * antes se resolvía por SSH. Primero se confirma, después se muestra la clave
 * nueva una sola vez, con un botón para copiar lo que hay que pasarle.
 */
export function DialogoDeClaveDelDueno({
  negocio,
  onClose,
}: {
  negocio: NegocioDeLaPlataforma
  onClose: () => void
}) {
  const [repuesta, setRepuesta] = useState<ClaveRepuesta | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function reponer() {
    setGuardando(true)
    setError(null)
    try {
      setRepuesta(await plataformaApi.reponerClaveDelDueno(negocio.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo poner la clave nueva')
    } finally {
      setGuardando(false)
    }
  }

  async function copiar(datos: ClaveRepuesta) {
    try {
      await navigator.clipboard.writeText(textoDeLaClaveRepuesta({ ...datos, subdominio: negocio.subdominio }))
      toast('Copiado. Mándaselo por un canal que sea suyo.')
    } catch {
      toast('No pudimos copiar. Díctale la dirección, el usuario y la clave.', 'error')
    }
  }

  return (
    <Modal open onClose={onClose} title={`Reponer la clave del dueño de ${negocio.nombre || negocio.subdominio}`}>
      {repuesta === null ? (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed">
            Le vamos a poner una clave nueva al dueño. La de ahora deja de servir y se le cierran las sesiones
            abiertas. Queda anotado en la bitácora del negocio, con tu nombre.
          </p>
          <p className="text-xs leading-relaxed text-gris">
            Antes de hacerlo, confirma que quien te la pide es el dueño. La clave nueva se muestra una sola vez.
          </p>
          {error !== null && <ErrorBox message={error} />}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={() => void reponer()} disabled={guardando}>
              {guardando ? 'Poniendo la clave' : 'Poner una clave nueva'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-gris">
            Pásale estos datos. La clave se muestra solo esta vez, y pídele que la cambie al entrar.
          </p>
          <dl className="space-y-2.5 rounded-xl border border-acento/30 bg-acento/5 p-4 text-sm">
            <Dato etiqueta="Dirección" valor={`${negocio.subdominio}.higestio.com`} />
            <Dato etiqueta="Usuario" valor={repuesta.usuario} />
            <Dato etiqueta="Clave" valor={repuesta.clave} />
          </dl>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => void copiar(repuesta)}>
              Copiar los datos
            </Button>
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <dt className="text-xs uppercase tracking-wide text-grisclaro">{etiqueta}</dt>
      <dd className="min-w-0 break-all font-mono text-base font-medium">{valor}</dd>
    </div>
  )
}
