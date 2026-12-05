import { useLocation, useNavigate } from 'react-router-dom'
import { Card } from './ui'
import { destinoDespuesDelSii } from '../lib/preguntas-del-alta'

/**
 * LO PRIMERO QUE VE EL QUE DIJO, AL REGISTRARSE, QUE EMITE CON HIGESTIO.
 *
 * Entra directo a la pestaña SII (decisión del dueño, 24-10-2026), con
 * `?alta=si` o `?alta=excel` en la dirección. Esto le dice qué hacer ahí y le
 * deja la salida a la vista: si no tiene el certificado o los folios a mano, lo
 * hace después, y le queda anotado en el Resumen sin poder descartarlo.
 */
export function AvisoDelAltaEnElSii() {
  const { search } = useLocation()
  const navigate = useNavigate()
  const alta = new URLSearchParams(search).get('alta')
  if (alta === null) return null
  return (
    <Card className="mb-4 p-5">
      <h2 className="text-lg font-semibold">Para emitir tus boletas y facturas</h2>
      <p className="mt-1 text-[15px] leading-relaxed text-gris">
        Carga tus datos, tu certificado digital y tus folios, en ese orden. Si no los tienes a mano, hazlo
        después: te queda anotado en el Resumen, y mientras tanto puedes vender igual.
      </p>
      <button
        type="button"
        onClick={() => navigate(destinoDespuesDelSii(alta))}
        className="mt-3 min-h-11 rounded-lg border border-linea px-4 text-[15px] font-medium transition-colors hover:border-acento hover:text-acento"
      >
        {alta === 'excel' ? 'Lo hago después: subir mi Excel' : 'Lo hago después'}
      </button>
    </Card>
  )
}
