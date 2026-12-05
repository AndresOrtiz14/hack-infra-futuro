import { useEffect, useState } from 'react'
import {
  configApi,
  disponibilidadSubdominio,
  empresaDelSubdominio,
  type DisponibilidadSubdominio,
} from '../api/config'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'
import { Button, Card, Field, Input } from './ui'

/** Lo mismo que exige el servidor, dicho acá para avisar antes de mandar. */
const LARGO_MINIMO = 3

/**
 * LA DIRECCIÓN POR LA QUE SE ENTRA AL NEGOCIO.
 *
 * Existe porque los negocios se renombran: el que se dio de alta como
 * "minimarket" pasa a llamarse "Don Claudio" y su dirección tiene que
 * acompañarlo. Antes esto no se podía hacer sin tocar la base.
 *
 * NO MIGRA NADA, y por eso se puede ofrecer con un botón: adentro del sistema
 * todo cuelga del identificador del negocio, que no cambia. Productos, stock,
 * ventas, caja e historial se quedan donde están.
 *
 * LO QUE SÍ SE ROMPE SE DICE ANTES Y NO DESPUÉS. La dirección vieja deja de
 * existir, y con ella los enlaces de los correos ya enviados. Por eso hay
 * confirmación escrita: es de las pocas acciones del sistema que le cambian la
 * puerta de entrada a todo el que trabaja ahí.
 *
 * Solo para administradores. Un cajero no tiene por qué poder mudarle la
 * dirección al negocio donde trabaja.
 */
export function DireccionDelNegocioCard() {
  const { user } = useAuth()
  const actual = empresaDelSubdominio()
  const [nueva, setNueva] = useState('')
  const [estado, setEstado] = useState<DisponibilidadSubdominio | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [cambiando, setCambiando] = useState(false)
  /** La dirección nueva ya hecha, para poder mandar a la persona hasta allá. */
  const [lista, setLista] = useState<string | null>(null)

  // Se pregunta con una pausa, para no consultar en cada tecla. Mismo criterio
  // que el registro: descubrir al apretar que estaba tomada es hacerle repensar
  // el nombre al final.
  useEffect(() => {
    setEstado(null)
    setConfirmando(false)
    if (nueva.length < LARGO_MINIMO) return
    let vigente = true
    const t = setTimeout(() => {
      disponibilidadSubdominio(nueva)
        .then((e) => vigente && setEstado(e))
        .catch(() => undefined)
    }, 500)
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [nueva])

  if (!user?.esAdmin) return null

  async function cambiar() {
    if (user === null) return
    setCambiando(true)
    try {
      const { hostname } = await configApi.cambiarDireccion(user.tenantId, nueva)
      setLista(hostname)
      toast('Dirección cambiada')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar la dirección', 'error')
    } finally {
      setCambiando(false)
      setConfirmando(false)
    }
  }

  // Ya está hecho: lo único útil ahora es llevarlo a la dirección nueva, porque
  // la que tiene abierta en el navegador dejó de existir.
  if (lista !== null) {
    return (
      <Card className="p-5">
        <h2 className="mb-1 font-semibold">Dirección del negocio</h2>
        <p className="mb-4 text-sm text-gris">
          Listo. Tu negocio ahora se entra por <b>{lista}</b>. La dirección anterior dejó de
          funcionar, así que avísale a quien la tenga guardada.
        </p>
        <a
          href={`https://${lista}`}
          className="inline-block rounded-lg bg-acento px-4 py-2 text-sm font-medium text-white"
        >
          Ir a la dirección nueva
        </a>
      </Card>
    )
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">Dirección del negocio</h2>
      <p className="mb-4 text-xs text-gris">
        Es por donde tú y tu gente entran cada día. Cambiarla no mueve nada de lo que tienes
        adentro: productos, stock, ventas, caja e historial se quedan igual.
      </p>

      {actual !== null && (
        <p className="mb-4 text-sm">
          Hoy entras por <b>{actual}.higestio.com</b>
        </p>
      )}

      <Field label="La dirección nueva">
        <div className="flex items-center gap-2">
          <Input
            value={nueva}
            onChange={(e) => setNueva(e.target.value.trim().toLowerCase())}
            placeholder="Ej.: minegocio"
            disabled={cambiando}
          />
          <span className="shrink-0 text-sm text-grisclaro">.higestio.com</span>
        </div>
      </Field>

      {/* El motivo y no solo un sí o un no: "tomado" se arregla eligiendo otra,
          "reservado" no se arregla nunca, y "invalido" borrando un carácter. */}
      <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
        {estado === 'libre' && <span className="text-ok">Está libre.</span>}
        {estado === 'tomado' && <span className="text-error">Esa dirección ya la tiene otro negocio.</span>}
        {estado === 'reservado' && (
          <span className="text-error">Esa palabra la ocupa la plataforma, elige otra.</span>
        )}
        {estado === 'invalido' && (
          <span className="text-error">Solo minúsculas, números y guiones internos.</span>
        )}
      </p>

      {!confirmando ? (
        <Button onClick={() => setConfirmando(true)} disabled={estado !== 'libre' || cambiando}>
          Cambiar la dirección
        </Button>
      ) : (
        /* LA ADVERTENCIA VA ANTES DE APRETAR, no en un aviso después. Es lo
           único de esta pantalla que le puede dejar a alguien la puerta cerrada
           sin que entienda por qué. */
        <div className="rounded-lg border border-alertalinea bg-alertabg p-3">
          <p className="mb-1 text-sm font-medium">
            Vas a pasar a {nueva}.higestio.com
          </p>
          {/* La advertencia NO puede depender de estar en un subdominio. Si el
              dueño entró por higestio.com con su sesión, `empresaDelSubdominio`
              devuelve null y se quedaba sin ver lo único que de verdad importa
              de esta pantalla. Se dice siempre, y con el nombre cuando se sabe. */}
          <p className="mb-3 text-xs text-gris">
            <b>
              {actual !== null ? `${actual}.higestio.com` : 'La dirección que usan hoy'} dejará de
              funcionar.
            </b>{' '}
            Quien la tenga guardada va a ver que no existe, y los enlaces de los correos que ya
            mandamos también dejan de servir. Lo que tienes adentro no se toca.
          </p>
          <div className="flex gap-2">
            <Button onClick={cambiar} disabled={cambiando}>
              {cambiando ? 'Cambiando' : 'Sí, cambiarla'}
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
