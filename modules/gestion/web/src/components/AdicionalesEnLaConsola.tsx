import { useState } from 'react'
import { plataformaApi, type NegocioDeLaPlataforma } from '../api/plataforma'
import {
  CAMPOS_DE_ADICIONALES,
  adicionalesParaEscribir,
  adicionalesParaMandar,
  cambianLosAdicionales,
  type AdicionalesEscritos,
} from '../lib/adicionales-en-la-consola'
import { toast } from '../lib/toast'
import { Button, ErrorBox, Field, Input, Modal } from './ui'

/**
 * ENCENDER ADICIONALES A MANO (29-11-2026, #157 de la lista).
 *
 * Para el negocio que no tiene suscripción con tarjeta y no los puede comprar
 * desde Mi plan. No cobra nada: el pago se anota aparte, con "Registrar pago".
 * Queda en la bitácora del negocio.
 */
export function DialogoDeAdicionales({
  negocio,
  onClose,
  onHecho,
}: {
  negocio: NegocioDeLaPlataforma
  onClose: () => void
  onHecho: () => void
}) {
  const [escritos, setEscritos] = useState<AdicionalesEscritos>(() => adicionalesParaEscribir(negocio.adicionales))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nuevos = adicionalesParaMandar(escritos)
  const sabeLosDeHoy = negocio.adicionales !== undefined && negocio.adicionales !== null

  async function guardar() {
    if (nuevos === null) return
    setGuardando(true)
    setError(null)
    try {
      await plataformaApi.definirAdicionales(negocio.id, nuevos)
      toast(`${negocio.nombre || negocio.subdominio} quedó con sus adicionales`)
      onHecho()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron guardar los adicionales')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Adicionales de ${negocio.nombre || negocio.subdominio}`}>
      <div className="space-y-3">
        <p className="text-xs leading-relaxed text-gris">
          Lo que pongas acá reemplaza lo que tiene y no cobra nada: el pago se anota aparte, con Registrar pago. Sirve
          para el que paga por transferencia. Queda en la bitácora del negocio.
        </p>
        {!sabeLosDeHoy && (
          <p className="text-xs font-medium text-alerta">
            No sabemos cuántos tiene hoy: revisa antes de guardar, porque esto reemplaza lo que tenga.
          </p>
        )}
        {CAMPOS_DE_ADICIONALES.map((campo) => (
          <Field key={campo.clave} label={campo.nombre}>
            <Input
              inputMode="numeric"
              value={escritos[campo.clave]}
              onChange={(e) => setEscritos((antes) => ({ ...antes, [campo.clave]: e.target.value }))}
            />
          </Field>
        ))}
        {nuevos === null && <p className="text-xs text-alerta">Cada número va de 0 a 999.</p>}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => void guardar()}
            disabled={nuevos === null || guardando || !cambianLosAdicionales(negocio.adicionales, nuevos)}
          >
            {guardando ? 'Guardando' : 'Guardar adicionales'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
