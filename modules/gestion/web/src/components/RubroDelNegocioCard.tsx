import { useState } from 'react'
import { configApi } from '../api/config'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'
import { nombreDelRubro, queCambiaAlCambiarDeRubro, rubrosParaCambiar } from '../lib/cambio-de-rubro'
import { Button, Card, Field, Select } from './ui'

/**
 * EL RUBRO DEL NEGOCIO, para corregirlo si se eligió mal al registrarse.
 *
 * Cambiarlo no es cosmético: el servidor vuelve a poner las palabras, el color y
 * los módulos que trae el rubro nuevo. Por eso lo que cambia se dice ANTES de
 * apretar, con confirmación, como la dirección. Solo administradores: el backend
 * lo exige igual.
 */
export function RubroDelNegocioCard({ rubro, alCambiar }: { rubro: string; alCambiar: () => void }) {
  const { user, refrescarConfig } = useAuth()
  const [nuevo, setNuevo] = useState(rubro)
  const [confirmando, setConfirmando] = useState(false)
  const [cambiando, setCambiando] = useState(false)

  if (!user?.esAdmin) return null

  const cambios = queCambiaAlCambiarDeRubro(rubro, nuevo)

  async function cambiar() {
    if (user === null) return
    setCambiando(true)
    try {
      await configApi.cambiarRubro(user.tenantId, nuevo)
      // El menú y el color salen de la config de la sesión: sin esto quedaban
      // los del rubro anterior hasta volver a entrar.
      await refrescarConfig()
      alCambiar()
      toast(`Rubro cambiado a ${nombreDelRubro(nuevo).toLowerCase()}`)
      setConfirmando(false)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar el rubro', 'error')
    } finally {
      setCambiando(false)
    }
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">Rubro del negocio</h2>
      <p className="mb-4 text-xs text-gris">
        Si al registrarte elegiste otro, corrígelo acá. Decide los nombres del menú, el color y los
        módulos con que parte el sistema.
      </p>

      <Field label="Rubro">
        <Select
          value={nuevo}
          onChange={(e) => {
            setNuevo(e.target.value)
            setConfirmando(false)
          }}
          disabled={cambiando}
        >
          {rubrosParaCambiar(rubro).map((r) => (
            <option key={r.codigo} value={r.codigo}>
              {r.nombre}
            </option>
          ))}
        </Select>
      </Field>

      {!confirmando || cambios === null ? (
        <Button className="mt-3" onClick={() => setConfirmando(true)} disabled={cambios === null || cambiando}>
          Cambiar el rubro
        </Button>
      ) : (
        <div className="mt-3 rounded-lg border border-alertalinea bg-alertabg p-3">
          <ul className="mb-3 space-y-1 text-xs text-gris">
            {cambios.map((linea, i) => (
              <li key={i} className={i === 0 ? 'text-sm font-medium text-tinta' : undefined}>
                {linea}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button onClick={cambiar} disabled={cambiando}>
              {cambiando ? 'Cambiando' : 'Sí, cambiarlo'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmando(false)} disabled={cambiando}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}
