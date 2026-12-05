import { useState } from 'react'
import { Button, Card } from './ui'
import { toast } from '../lib/toast'

const CLAVE = 'gestio.datos.para.entrar'

interface Datos {
  empresa: string
  correo: string
  usuario: string
}

function leer(): Datos | null {
  try {
    const crudo = localStorage.getItem(CLAVE)
    if (!crudo) return null
    const d = JSON.parse(crudo) as Partial<Datos>
    if (!d.empresa) return null
    return { empresa: d.empresa, correo: d.correo ?? '', usuario: d.usuario ?? 'admin' }
  } catch {
    return null
  }
}

/**
 * ANOTA ESTOS DATOS.
 *
 * Recién creado el negocio, la persona entró sola y está mirando el Resumen.
 * Mañana, en el mostrador, va a tener que escribir de nuevo la empresa (o el
 * correo), el usuario y la clave, y ese es el momento en que más gente se
 * queda afuera: "¿cómo era que se llamaba?". Esta tarjeta se lo dice ahora,
 * mientras lo tiene fresco, y le pide que lo anote donde lo anota todo. Se va
 * cuando ella dice que ya lo hizo, y solo aparece la vez que se creó el negocio.
 */
export function DatosParaEntrar() {
  const [datos, setDatos] = useState<Datos | null>(leer)
  if (datos === null) return null

  const listo = () => {
    localStorage.removeItem(CLAVE)
    setDatos(null)
  }
  const copiar = async () => {
    const texto = [
      `Para entrar a higestio:`,
      `Negocio: ${datos.empresa}`,
      datos.correo ? `Correo: ${datos.correo}` : null,
      `Usuario: ${datos.usuario}`,
      `Clave: la que elegiste al crear el negocio`,
      `Dirección: https://${datos.empresa}.higestio.com`,
    ]
      .filter(Boolean)
      .join('\n')
    try {
      await navigator.clipboard.writeText(texto)
      toast('Copiado. Pégalo en una nota o mándatelo por WhatsApp.')
    } catch {
      toast('No pudimos copiar. Anótalo a mano, son tres datos.', 'error')
    }
  }

  return (
    <Card className="mb-4 border-acento/30 bg-acento/5 p-5">
      <h2 className="font-semibold">Anota estos datos para entrar mañana</h2>
      <p className="mt-1 text-sm leading-relaxed text-gris">
        Es lo único que te vamos a pedir cada vez que entres. Guárdalo donde guardas lo importante.
      </p>
      <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs uppercase tracking-wide text-grisclaro">Negocio</dt>
          <dd className="mt-0.5 text-base font-medium">{datos.empresa}</dd>
        </div>
        {datos.correo && (
          <div>
            <dt className="text-xs uppercase tracking-wide text-grisclaro">Tu correo</dt>
            <dd className="mt-0.5 break-all text-base font-medium">{datos.correo}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs uppercase tracking-wide text-grisclaro">Usuario</dt>
          <dd className="mt-0.5 text-base font-medium">{datos.usuario}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-gris">
        Con tu correo y la clave también entras, sin escribir el negocio. La clave es la
        que elegiste recién; si la pierdes, en Entrar hay un “Olvidé mi clave” que te la manda
        al correo.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="ghost" onClick={() => void copiar()}>
          Copiar los datos
        </Button>
        <Button type="button" onClick={listo}>
          Ya los anoté
        </Button>
      </div>
    </Card>
  )
}
