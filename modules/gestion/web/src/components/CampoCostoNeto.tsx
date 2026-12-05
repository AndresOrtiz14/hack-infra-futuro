import { useEffect, useRef, useState } from 'react'
import { CampoPesos, Field } from './ui'
import { costoParaGuardar } from '../lib/costo-neto'
import { clp } from '../lib/format'
import type { CodigoIla } from '../lib/impuesto-a-las-bebidas'

/**
 * EL COSTO, NETO, CON LA OPCIÓN DE ESCRIBIRLO CON IVA (ver `lib/costo-neto`).
 *
 * `value` y `onChange` son siempre el NETO, que es lo que se guarda. Lo que la
 * persona escribe se queda acá: si marca "lo escribo con IVA", ve lo que tipeó
 * y abajo cuánto queda neto.
 *
 * `codigoIla`: si el producto paga el impuesto a las bebidas, lo escrito con
 * IVA trae también ese impuesto, y la cuenta lo separa (ver `lib/costo-neto`).
 * Si cambian el impuesto después de escribir, se vuelve a calcular.
 */
export function CampoCostoNeto({
  value,
  onChange,
  placeholder,
  codigoIla = null,
}: {
  value: string
  onChange: (neto: string) => void
  placeholder?: string
  codigoIla?: CodigoIla | null
}) {
  const [conIva, setConIva] = useState(false)
  const [escrito, setEscrito] = useState(value)
  const neto = costoParaGuardar(escrito, conIva, codigoIla)

  function cambiar(texto: string, iva: boolean) {
    setEscrito(texto)
    onChange(costoParaGuardar(texto, iva, codigoIla))
  }

  // Elegir el impuesto DESPUÉS de escribir el costo con IVA cambia lo que se
  // guarda: se rehace la cuenta con lo que quedó escrito.
  const ilaAnterior = useRef(codigoIla)
  useEffect(() => {
    if (ilaAnterior.current === codigoIla) return
    ilaAnterior.current = codigoIla
    if (conIva) onChange(costoParaGuardar(escrito, true, codigoIla))
  }, [codigoIla, conIva, escrito, onChange])

  return (
    <Field label="Costo neto (sin IVA)">
      <CampoPesos value={conIva ? escrito : value} onChange={(t) => cambiar(t, conIva)} placeholder={placeholder} />
      <label className="mt-1.5 flex items-center gap-2 text-xs text-gris">
        <input
          type="checkbox"
          checked={conIva}
          onChange={(e) => {
            const marcado = e.target.checked
            setConIva(marcado)
            // Al marcarlo, lo que estaba escrito pasa a leerse con IVA.
            cambiar(conIva ? value : escrito, marcado)
          }}
        />
        {codigoIla
          ? 'Lo escribo con IVA y el impuesto a las bebidas, como viene en la factura'
          : 'Lo escribo con IVA, como viene en la factura'}
      </label>
      {conIva && neto !== '' && (
        <p className="mt-1 text-xs text-gris">
          Se guarda {clp(Number(neto))} neto
          {codigoIla ? ', con el impuesto a las bebidas incluido porque no lo recuperas' : ''}
        </p>
      )}
    </Field>
  )
}
