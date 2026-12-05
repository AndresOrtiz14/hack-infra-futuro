import { useState, type FormEvent } from 'react'
import { clientesApi } from '../api/clientes'
import { altaDelCliente, sePuedeGuardarElCliente } from '../lib/cliente-nuevo'
import { toast } from '../lib/toast'
import { Button, CampoRut, Field, Input, Modal } from './ui'

/**
 * EL ALTA DE UN CLIENTE. Vivía en la pantalla de Clientes; desde el 29-11-2026
 * la usa también Vender al fiar, con solo el nombre y el teléfono.
 */
export function NuevoClienteModal({
  open,
  onClose,
  onCreated,
  paraFiar = false,
  nombreInicial = '',
}: {
  open: boolean
  onClose: () => void
  /** El cliente recién guardado: Vender lo deja elegido para fiarle. */
  onCreated: (cliente: { id: string; nombre: string }) => void
  /**
   * EL ALTA DESDE VENDER, AL FIAR (#9 de la lista del 29-11-2026): solo el
   * nombre y el teléfono, para fiarle a un vecino nuevo sin dejar el
   * mostrador. Lo demás se completa después en Clientes.
   */
  paraFiar?: boolean
  /** Lo que ya se escribió en el buscador. */
  nombreInicial?: string
}) {
  const [nombre, setNombre] = useState(nombreInicial)
  const [rut, setRut] = useState('')
  const [telefono, setTelefono] = useState('')
  const [email, setEmail] = useState('')
  const [saving, setSaving] = useState(false)
  /**
   * LOS DATOS DE FACTURA EN EL MISMO PASO. Antes el alta guardaba solo nombre,
   * RUT y contacto, y había que volver a abrir la ficha para la factura.
   */
  const [conFactura, setConFactura] = useState(false)
  const [factura, setFactura] = useState({
    razonSocial: '',
    giro: '',
    direccion: '',
    comuna: '',
    ciudad: '',
  })
  const [notas, setNotas] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!sePuedeGuardarElCliente({ nombre })) return
    setSaving(true)
    try {
      const alta = altaDelCliente({
        nombre,
        rut,
        telefono,
        email,
        notas,
        factura: conFactura ? factura : null,
      })
      const { id } = await clientesApi.crear(alta)
      toast(
        paraFiar
          ? `${alta.nombre} guardado. Ya le puedes fiar.`
          : conFactura
            ? 'Cliente guardado con sus datos de factura.'
            : 'Cliente guardado. Si va a pedir factura, tócalo para completar sus datos.',
      )
      setNombre('')
      setRut('')
      setTelefono('')
      setEmail('')
      setNotas('')
      setConFactura(false)
      setFactura({
        razonSocial: '',
        giro: '',
        direccion: '',
        comuna: '',
        ciudad: '',
      })
      onCreated({ id, nombre: alta.nombre })
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nuevo cliente">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nombre">
          <Input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            required
            minLength={2}
            autoFocus={paraFiar}
          />
        </Field>
        {paraFiar ? (
          <Field label="Teléfono">
            <Input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="opcional, para cobrarle"
            />
          </Field>
        ) : (
          <>
            <Field label="RUT (para factura o fiado)">
              <CampoRut value={rut} onChange={setRut} placeholder="12.345.678-5" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Teléfono">
                <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="opcional" />
              </Field>
              <Field label="Correo">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="opcional" />
              </Field>
            </div>
            <Field label="Notas">
              <Input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="opcional: paga a 30 días" />
            </Field>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={conFactura} onChange={(e) => setConFactura(e.target.checked)} />
              Le voy a hacer factura: anotar sus datos de factura ahora
            </label>
            {conFactura && (
              <div className="space-y-3 rounded-lg border border-linea p-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Razón social">
                    <Input
                      value={factura.razonSocial}
                      onChange={(e) => setFactura({ ...factura, razonSocial: e.target.value })}
                    />
                  </Field>
                  <Field label="Giro">
                    <Input value={factura.giro} onChange={(e) => setFactura({ ...factura, giro: e.target.value })} />
                  </Field>
                </div>
                <Field label="Dirección">
                  <Input
                    value={factura.direccion}
                    onChange={(e) => setFactura({ ...factura, direccion: e.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Comuna">
                    <Input
                      value={factura.comuna}
                      onChange={(e) => setFactura({ ...factura, comuna: e.target.value })}
                    />
                  </Field>
                  <Field label="Ciudad">
                    <Input
                      value={factura.ciudad}
                      onChange={(e) => setFactura({ ...factura, ciudad: e.target.value })}
                      placeholder="opcional"
                    />
                  </Field>
                </div>
              </div>
            )}
          </>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
