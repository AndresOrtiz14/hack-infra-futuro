import { Link } from 'react-router-dom'
import { tokens } from '../api/client'
import { empresaDelSubdominio } from '../api/config'
import { useAuth } from '../lib/auth'
import { avisoDeCuenta } from '../lib/aviso-de-cuenta'
import { useMiPlan } from '../lib/mi-plan'
import { puedeVer } from '../lib/permisos'
import { Card } from './ui'

/**
 * EL MOSTRADOR CUANDO EL NEGOCIO NO PUEDE VENDER (PRD del onboarding, O2-RF10).
 *
 * Va en lugar del carro. Con la prueba vencida o el negocio suspendido el
 * backend rechaza cada venta, y dejar que el cajero arme una cuenta de veinte
 * productos para que choque al cobrar, con gente esperando, es lo peor que se
 * le puede hacer. Se dice antes, y se dice qué sí se puede hacer: lo vendido no
 * se pierde, y el turno de caja que quedó abierto se puede cerrar igual.
 *
 * Lo que la persona tenía en el carro no se borra acá: el mostrador lo guarda
 * en este equipo (`lib/carrito-guardado.ts`, doce horas) y vuelve a aparecer si
 * el plan se activa dentro de ese plazo.
 */
export function VentaSinPlanVigente() {
  const { user, config } = useAuth()
  const { plan, bloqueo } = useMiPlan()
  const aviso = avisoDeCuenta(plan, {
    esAdmin: !!user?.esAdmin,
    bloqueo,
    negocio: tokens.tenant ?? undefined,
    subdominio: empresaDelSubdominio() ?? undefined,
  })
  const veCaja = puedeVer(user, 'tesoreria', config?.modulosActivos)
  const emiteConSii = (config?.modulosActivos ?? []).includes('fiscal')

  return (
    <div className="mx-auto max-w-lg py-10">
      <Card className="p-6">
        <h1 className="text-xl font-semibold tracking-[-0.01em]">Por ahora no se puede vender</h1>
        <p className="mt-2 text-sm leading-relaxed text-gris">
          {aviso?.texto ??
            'Tu negocio quedó en modo consulta: puedes mirar y bajar todo, pero para vender tienes que activar un plan.'}
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {aviso?.accion ? (
            aviso.accion.correo ? (
              <a
                href={aviso.accion.a}
                className="inline-flex min-h-11 items-center rounded-lg bg-acento px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:brightness-110"
              >
                {aviso.accion.texto}
              </a>
            ) : (
              <Link
                to={aviso.accion.a}
                className="inline-flex min-h-11 items-center rounded-lg bg-acento px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:brightness-110"
              >
                {aviso.accion.texto}
              </Link>
            )
          ) : (
            aviso?.paraElQueNoEsAdmin && <p className="text-sm font-medium text-tinta">{aviso.paraElQueNoEsAdmin}</p>
          )}
        </div>

        <ul className="mt-6 space-y-1.5 border-t border-linea pt-4 text-sm text-gris">
          <li>
            {emiteConSii
              ? 'Lo que ya vendiste sigue guardado, y sus documentos siguen llegando al SII.'
              : 'Lo que ya vendiste sigue guardado.'}
          </li>
          <li>Puedes mirar tus ventas, tus productos y tus reportes, y bajarlos cuando quieras.</li>
          {veCaja && (
            <li>
              Si quedó un turno de caja abierto, lo puedes cerrar igual en{' '}
              <Link to="/caja" className="font-medium text-acento hover:underline">
                Caja
              </Link>
              .
            </li>
          )}
          <li>Si tenías productos cargados en la cuenta, quedan guardados en este equipo por unas horas.</li>
        </ul>
      </Card>
    </div>
  )
}
