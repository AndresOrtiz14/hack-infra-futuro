import { useState } from 'react'
import { NOMBRE_DEL_ROLLO, aplicarRollo, rolloGuardado, type Rollo } from '../lib/rollo'
import { toast } from '../lib/toast'
import { Card, Field, Select } from './ui'

/**
 * DE QUÉ ANCHO SALE EL TICKET EN ESTE EQUIPO.
 *
 * El rollo es de la impresora que está en ese mostrador, no del negocio: un
 * local puede tener la de 80 mm en la caja y una angosta de 58 en el otro
 * puesto. Por eso queda guardado en el navegador de este equipo, igual que el
 * tamaño de letra, y no en la configuración del negocio.
 */
export function RolloDeLaImpresoraCard() {
  const [rollo, setRollo] = useState<Rollo>(() => rolloGuardado())

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">Impresión del ticket</h2>
      <p className="mb-4 text-xs text-gris">
        Elige el rollo que tiene la impresora de este equipo. Queda guardado acá, en este computador
        o tablet: en otro puesto se elige una vez.
      </p>
      <Field label="Rollo de la impresora">
        <Select
          value={rollo}
          onChange={(e) => {
            const elegido = e.target.value === '58' ? '58' : '80'
            setRollo(elegido)
            aplicarRollo(elegido)
            toast(`Este equipo imprime en ${elegido} mm`)
          }}
        >
          <option value="80">{NOMBRE_DEL_ROLLO['80']}</option>
          <option value="58">{NOMBRE_DEL_ROLLO['58']}</option>
        </Select>
        <span className="mt-1 block text-xs text-grisclaro">
          Si el papel sale con el total cortado o con la letra achicada, este es el ajuste.
        </span>
      </Field>
    </Card>
  )
}
