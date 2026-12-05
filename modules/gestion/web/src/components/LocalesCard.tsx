import { useState } from 'react'
import { Link } from 'react-router-dom'
import { sucursalesApi, type Sucursal } from '../api/sucursales'
import { useFetch } from '../lib/useFetch'
import { useSucursal } from '../lib/sucursal'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'
import { confirmacionDeCierre, preguntaAntesDeCerrarLocal } from '../lib/cerrar-un-local'
import { detalleDelError } from '../api/error-con-detalle'
import { useConfirmar } from './Confirmar'
import { avisoAlAbrirOtroLocal } from '../lib/local-de-la-persona'
import { localesSinDireccion } from '../lib/direccion-del-local'
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal } from './ui'
import { PedirClaveDeAdmin } from './PedirClaveDeAdmin'

/**
 * Los locales del negocio: abrir uno nuevo, corregir sus datos y cerrarlo.
 *
 * Cerrar no borra nada: el local deja de aparecer para vender pero conserva su
 * historial, que es lo que el dueño necesita para comparar contra el año
 * pasado. La casa matriz no se cierra: es donde quedó parado todo lo que el
 * negocio hizo antes de tener locales.
 */
/** Dijo que no a la segunda pregunta: no es un error que haya que mostrar. */
const CERRADO_CANCELADO = 'cierre-cancelado'

export function LocalesCard() {
  const { data, loading, error, reload } = useFetch<Sucursal[]>(() => sucursalesApi.listar())
  const { refrescar } = useSucursal()
  // Abrir y cerrar locales es de un administrador: el servidor lo exige desde
  // el 19-10-2026, así que a los demás no se les ofrece.
  const { user } = useAuth()
  const administra = user?.esAdmin === true
  // El cuadro de la aplicación, no la ventanita del navegador: crece con la
  // letra elegida y no lleva el nombre del sitio arriba.
  const { confirmar, dialogo } = useConfirmar()
  const [editando, setEditando] = useState<Sucursal | null>(null)
  const [abriendo, setAbriendo] = useState(false)
  /**
   * El aviso de asignar el local de cada persona, que aparece al abrir el
   * segundo local (o uno más). Hasta ahí todos trabajaban en el mismo y no
   * había nada que asignar.
   */
  const [aviso, setAviso] = useState<string | null>(null)

  async function recargarTodo() {
    reload()
    await refrescar()
  }

  async function cambiarEstado(local: Sucursal) {
    // Cerrar se pregunta; reabrir no hace falta, no rompe el día de nadie.
    if (
      local.activa &&
      !(await confirmar({ titulo: 'Cerrar el local', texto: preguntaAntesDeCerrarLocal(local.nombre), boton: 'Sí, cerrar', peligro: true }))
    ) {
      return
    }
    try {
      if (local.activa) await cerrarPreguntandoPorLaMercaderia(local)
      else await sucursalesApi.reabrir(local.id)
      toast(local.activa ? 'Local cerrado' : 'Local reabierto')
      await recargarTodo()
    } catch (e) {
      if (e instanceof Error && e.message === CERRADO_CANCELADO) return
      toast(e instanceof Error ? e.message : 'No se pudo cambiar el estado', 'error')
    }
  }

  /**
   * Si al local le queda mercadería, el servidor lo dice con cuánto queda, y se
   * pregunta una segunda vez antes de cerrarlo igual (19-10-2026). Lo mismo si
   * le queda plata en la caja (24-10-2026): el mensaje dice cómo sacarla.
   */
  async function cerrarPreguntandoPorLaMercaderia(local: Sucursal) {
    let confirmado: { aunConStock?: true; aunConPlata?: true } = {}
    // A lo más dos preguntas: la mercadería y la plata.
    for (let vuelta = 0; ; vuelta++) {
      try {
        await sucursalesApi.cerrar(local.id, confirmado)
        return
      } catch (e) {
        const pregunta = confirmacionDeCierre(detalleDelError(e).codigo)
        if (pregunta === null || vuelta >= 2) throw e
        const igual = await confirmar({
          titulo: pregunta.titulo,
          texto: e instanceof Error ? e.message : pregunta.titulo,
          boton: 'Cerrar igual',
          peligro: true,
        })
        if (!igual) throw new Error(CERRADO_CANCELADO)
        confirmado = { ...confirmado, ...pregunta.confirma }
      }
    }
  }

  return (
    <Card className="p-5">
      {dialogo}
      <div className="mb-1 flex items-center justify-between">
        <h2 className="font-semibold">Locales</h2>
        {administra && <Button onClick={() => setAbriendo(true)}>Abrir un local</Button>}
      </div>
      <p className="mb-4 text-xs text-gris">
        Cada local tiene su propio stock, su caja y sus ventas. El catálogo de productos y los
        clientes son del negocio entero.
      </p>

      {aviso !== null && (
        <div className="mb-4 rounded-lg border border-acento/40 bg-acento/5 p-4 text-sm">
          <p className="font-semibold">Asigna el local donde trabaja cada persona</p>
          <p className="mt-1 leading-relaxed text-gris">{aviso}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/usuarios"
              className="inline-flex min-h-11 items-center rounded-lg bg-acento px-4 text-sm font-medium text-white"
            >
              Ir a Usuarios
            </Link>
            <Button variant="ghost" onClick={() => setAviso(null)}>
              Después
            </Button>
          </div>
        </div>
      )}

      {data !== null && localesSinDireccion(data).length > 0 && (
        <div className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-4 text-sm">
          <p className="font-semibold">Completa la dirección y la comuna de cada local</p>
          <p className="mt-1 leading-relaxed text-gris">
            Las boletas y facturas llevan la dirección del local que vende. A{' '}
            {localesSinDireccion(data)
              .map((l) => l.nombre)
              .join(', ')}{' '}
            le falta la dirección o la comuna, y mientras tanto sus documentos salen con la dirección del negocio. Tócalo
            en Editar.
          </p>
        </div>
      )}

      {loading && <Loading />}
      {error !== null && <ErrorBox message={error} />}

      {data !== null && (
        <div className="divide-y divide-linea">
          {data.map((local) => (
            <div key={local.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <div className="text-sm font-medium">
                  {local.nombre}
                  {/* "Local principal" y no "casa matriz", que es la palabra del
                      SII. Sin repetir: si el local ya se llama así, quedaba
                      "Local principal (local principal)". */}
                  {local.esCasaMatriz && local.nombre.toLowerCase() !== 'local principal' && (
                    <span className="text-xs text-gris"> (local principal)</span>
                  )}
                </div>
                <div className="text-xs text-gris">
                  {local.direccion ?? 'Sin dirección'}
                  {local.comuna ? `, ${local.comuna}` : ''}
                  {local.codigoSii !== null && ` · código SII ${local.codigoSii}`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={local.activa ? 'green' : 'gray'}>
                  {local.activa ? 'Abierto' : 'Cerrado'}
                </Badge>
                <Button variant="ghost" onClick={() => setEditando(local)}>
                  Editar
                </Button>
                {/* El local principal no se cierra: es donde vive todo el historial. */}
                {!local.esCasaMatriz && administra && (
                  <Button variant="ghost" onClick={() => void cambiarEstado(local)}>
                    {local.activa ? 'Cerrar' : 'Reabrir'}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {abriendo && (
        <FormularioLocal
          onClose={() => setAbriendo(false)}
          onGuardado={() => {
            setAbriendo(false)
            // Con el local recién abierto, el negocio tiene uno más de los que
            // estaban abiertos en la lista.
            const abiertosAhora = (data ?? []).filter((l) => l.activa).length + 1
            setAviso(avisoAlAbrirOtroLocal(abiertosAhora, data ?? []))
            void recargarTodo()
          }}
        />
      )}
      {editando !== null && (
        <FormularioLocal
          local={editando}
          onClose={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null)
            void recargarTodo()
          }}
        />
      )}
    </Card>
  )
}

function FormularioLocal({
  local,
  onClose,
  onGuardado,
}: {
  local?: Sucursal
  onClose: () => void
  onGuardado: () => void
}) {
  const [nombre, setNombre] = useState(local?.nombre ?? '')
  const [direccion, setDireccion] = useState(local?.direccion ?? '')
  const [comuna, setComuna] = useState(local?.comuna ?? '')
  const [codigoSii, setCodigoSii] = useState(local?.codigoSii ?? '')
  const [horaDeCierre, setHoraDeCierre] = useState(local?.horaDeCierre ?? '')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  /** El código SII lo cambia un administrador o con su clave (24-10-2026). */
  const [pidiendoClave, setPidiendoClave] = useState(false)

  async function guardar(claveAdmin?: string) {
    setGuardando(true)
    setError(null)
    try {
      // Vacío significa "sin dato", y para el backend eso es `null` explícito:
      // mandar '' guardaría una dirección en blanco en vez de borrarla.
      const cuerpo = {
        nombre: nombre.trim(),
        direccion: direccion.trim() === '' ? null : direccion.trim(),
        comuna: comuna.trim() === '' ? null : comuna.trim(),
        codigoSii: codigoSii.trim() === '' ? null : codigoSii.trim(),
      }
      if (local) {
        await sucursalesApi.corregir(local.id, {
          ...cuerpo,
          horaDeCierre: horaDeCierre.trim() === '' ? null : horaDeCierre.trim(),
          ...(claveAdmin !== undefined ? { claveAdmin } : {}),
        })
      } else {
        await sucursalesApi.abrir(cuerpo)
      }
      toast(local ? 'Local actualizado' : 'Local abierto')
      onGuardado()
    } catch (e) {
      // Sin ser administrador, el código SII pide la clave de uno.
      if (claveAdmin === undefined && detalleDelError(e).codigo === 'CODIGO_SII_PIDE_CLAVE') {
        setPidiendoClave(true)
        return
      }
      // Con la clave mala, el cuadro de la clave lo dice y se vuelve a escribir.
      if (claveAdmin !== undefined) throw e
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={local ? 'Editar el local' : 'Abrir un local'}>
      <div className="space-y-3">
        <Field label="Nombre">
          <Input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Local Centro"
            autoFocus
          />
        </Field>
        <Field label="Dirección">
          <Input
            value={direccion}
            onChange={(e) => setDireccion(e.target.value)}
            placeholder="Av. Principal 123"
          />
        </Field>
        <Field label="Comuna">
          <Input value={comuna} onChange={(e) => setComuna(e.target.value)} placeholder="Concepción" />
        </Field>
        <p className="text-xs text-gris">
          {local?.esCasaMatriz
            ? 'En el local principal, las boletas y facturas llevan la dirección de tus datos para el SII.'
            : 'La dirección y la comuna van en las boletas y facturas que emitas desde este local. Si falta una de las dos, salen con la dirección del negocio.'}
        </p>
        <Field label="Código de sucursal del SII">
          <Input
            value={codigoSii}
            onChange={(e) => setCodigoSii(e.target.value)}
            placeholder="Opcional"
          />
        </Field>
        <p className="text-xs text-gris">
          El código de sucursal es el que declaraste ante el SII al inscribir el local. Va en las
          boletas y facturas que emitas desde acá. Si no lo tienes, déjalo vacío.
        </p>
        {local && (
          <>
            <Field label="Hora de cierre del local">
              <Input type="time" value={horaDeCierre} onChange={(e) => setHoraDeCierre(e.target.value)} />
            </Field>
            <p className="text-xs text-gris">
              Si la caja sigue abierta media hora después de esta hora, te llega un aviso. Déjala
              vacía si no quieres el recordatorio.
            </p>
          </>
        )}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || nombre.trim() === ''}>
            {guardando ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </div>
      {pidiendoClave && (
        <PedirClaveDeAdmin
          titulo="Cambiar el código SII"
          verbo="Guardar"
          onClose={() => setPidiendoClave(false)}
          onConfirmar={async (clave) => {
            await guardar(clave)
            setPidiendoClave(false)
          }}
        >
          El código SII va en cada boleta y factura de este local. Para cambiarlo, pídele a un administrador que
          escriba su clave.
        </PedirClaveDeAdmin>
      )}
    </Modal>
  )
}
