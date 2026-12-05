import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card } from './ui'
import { Icono } from './Icono'
import { useAuth } from '../lib/auth'
import { puedeVerLaRuta } from '../lib/permisos'
import {
  descartar,
  leerDescartados,
  pasosPendientes,
  pasosQuePuedeHacer,
  type EstadoDelNegocio,
} from '../lib/primeros-pasos'
import { capturar } from '../lib/analitica'
import { useFetch } from '../lib/useFetch'
import { usuariosApi } from '../api/usuarios'
import { cajaApi } from '../api/caja'
import { puedeVer } from '../lib/permisos'

/** El almacenamiento del navegador, o nada: en algunos modos privados solo tocarlo ya falla. */
function almacenLocal(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * LO QUE VE EL NEGOCIO QUE RECIÉN ENTRA.
 *
 * No hay pantalla de registro ni asistente: el comerciante abre el sistema por
 * primera vez y se encuentra el Resumen vacío, sin nada que le diga por dónde
 * empezar. Esto es esa guía.
 *
 * Es una tarjeta y no un asistente a pantalla completa a propósito: un asistente
 * que tapa todo obliga a terminarlo o a cerrarlo, y el que abre el local un
 * martes a las 8 quiere vender, no completar un formulario. Acá los pasos están
 * a la vista, se hacen cuando se pueden, y la tarjeta desaparece sola cuando no
 * queda ninguno.
 *
 * La lógica de QUÉ falta vive en `lib/primeros-pasos.ts`, con tests.
 */
export function PrimerosPasos({
  estado,
  terminoProducto,
}: {
  estado: EstadoDelNegocio
  terminoProducto: string
}) {
  const { user, config } = useAuth()
  const tenantId = user?.tenantId ?? ''
  const [descartados, setDescartados] = useState<string[]>(() =>
    leerDescartados(almacenLocal(), tenantId),
  )

  // QUIÉN ATIENDE Y SI LA CAJA ESTÁ ABIERTA (19-10-2026). Se preguntan acá y
  // no en el Resumen: son solo de esta guía. Cada uno, solo a quien lo puede
  // preguntar; si no, queda `null` y el paso no se pide.
  const personasQ = useFetch<number | null>(
    () => (user?.esAdmin ? usuariosApi.listar().then((us) => us.filter((u) => u.activo).length) : Promise.resolve(null)),
    [user?.esAdmin],
  )
  const cajaQ = useFetch<boolean | null>(
    () => (puedeVer(user, 'ventas') ? cajaApi.hayTurnoAbierto() : Promise.resolve(null)),
    [user?.usuarioId],
  )
  const pasos = pasosQuePuedeHacer(
    pasosPendientes(
      {
        ...estado,
        emisionDescartada: descartados.includes('emision'),
        personas: personasQ.error === null ? personasQ.data : null,
        personasDescartado: descartados.includes('personas'),
        cajaAbierta: cajaQ.error === null ? cajaQ.data : null,
      },
      terminoProducto,
    ),
    (ruta) => puedeVerLaRuta(user, ruta, config?.modulosActivos),
  )
  // Qué le falta al negocio que recién entra, cada vez que lo ve: así se ve en
  // qué paso se queda la mayoría (ver `lib/analitica`).
  const pendientes = pasos.map((p) => p.clave).join(',')
  useEffect(() => {
    if (pendientes === '') return
    const claves = pendientes.split(',')
    capturar('primeros_pasos_vistos', { pendientes: claves, cantidad: claves.length })
  }, [pendientes])
  if (pasos.length === 0) return null

  return (
    <Card className="mb-4 p-5">
      <h2 className="font-semibold">Para dejar todo andando</h2>
      <p className="mb-4 mt-1 text-xs text-gris">
        Te faltan {pasos.length === 1 ? 'estos datos' : `${pasos.length} cosas`}. Puedes vender
        igual mientras tanto.
      </p>
      <ul className="space-y-2">
        {pasos.map((paso) => (
          <li
            key={paso.clave}
            className="flex flex-wrap items-start gap-3 rounded-xl border border-linea p-3"
          >
            {/* El círculo vacío dice "esto todavía no está" sin escribirlo. */}
            <span
              aria-hidden
              className="mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 border-linea"
            />
            {/* Con un ancho mínimo, para que en el celular el botón baje a otro
                renglón: sin eso el texto se apretaba en una columna de dos palabras. */}
            <div className="min-w-[12rem] flex-1">
              <p className="text-sm font-medium">{paso.titulo}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-gris">{paso.detalle}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {/* LA RESPUESTA "NO". El paso de la emisión es una pregunta, y el
                  que no emite tiene que poder contestarla una vez y no verla
                  más. Se acuerda en este navegador. */}
              {paso.descartable && (
                <button
                  type="button"
                  onClick={() => {
                    capturar('primeros_pasos_descartado', { paso: paso.clave })
                    setDescartados(descartar(almacenLocal(), tenantId, paso.clave))
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
                >
                  {paso.clave === 'emision' ? 'No emito' : paso.clave === 'personas' ? 'Atiendo solo' : 'Descartar'}
                </button>
              )}
              <Link
                to={paso.ruta}
                onClick={() => capturar('primeros_pasos_tocado', { paso: paso.clave })}
                className="flex items-center gap-1 rounded-lg border border-linea px-3 py-1.5 text-xs font-medium transition-colors hover:border-acento hover:text-acento"
              >
                {paso.accion}
                <Icono nombre="salir" className="h-3.5 w-3.5" />
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
