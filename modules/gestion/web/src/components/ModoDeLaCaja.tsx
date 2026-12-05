import { useState } from 'react'
import { configApi } from '../api/config'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'

/**
 * LA CAJA SIMPLE O CON BANCO Y TARJETAS, ELEGIDA ADENTRO DE LA CAJA (24-10-2026).
 *
 * Era el módulo "Caja completa" de Configuración: el que necesitaba varias
 * cuentas tenía que saber que existía y salir a buscarlo a otra pantalla.
 * Ahora es un ajuste que se cambia acá mismo, al pie de la caja, y solo lo ve
 * el administrador (el servidor tampoco se lo deja a otro). Las dos cajas usan
 * los mismos llamados, así que cambiar de una a otra no descuadra nada.
 */
export function ModoDeLaCaja({ conBanco }: { conBanco: boolean }) {
  const { user, refrescarConfig } = useAuth()
  const [cambiando, setCambiando] = useState(false)
  if (user?.esAdmin !== true) return null

  async function cambiar() {
    setCambiando(true)
    try {
      await configApi.cajaConBanco(!conBanco)
      await refrescarConfig()
      toast(conBanco ? 'Ahora usas la caja simple' : 'Ahora usas la caja con banco y tarjetas')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar la caja', 'error')
      setCambiando(false)
    }
  }

  return (
    <p className="mt-6 text-xs text-grisclaro">
      {conBanco
        ? 'Usas la caja con banco y tarjetas. Si te basta con abrir, sacar plata y cerrar, '
        : '¿Necesitas varias cuentas, pasar plata al banco o conciliar la tarjeta? '}
      <button
        type="button"
        className="underline underline-offset-2 hover:text-tinta disabled:opacity-60"
        disabled={cambiando}
        onClick={() => void cambiar()}
      >
        {cambiando ? 'Cambiando' : conBanco ? 'vuelve a la caja simple' : 'Usa la caja con banco y tarjetas'}
      </button>
      .
    </p>
  )
}
