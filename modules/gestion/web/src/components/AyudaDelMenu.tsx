import { useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { contextoDeAyudaActual } from '../lib/contexto-de-ayuda'
import { ICONO_DEL_MENU } from '../lib/menu'
import { CORREO_DE_SOPORTE, enlaceDeSoporte, enlaceDeWhatsappDeSoporte } from '../lib/soporte'
import { Icono } from './Icono'

/**
 * "AYUDA", SIEMPRE A LA VISTA EN EL MENÚ (PRD del onboarding, O6-RF2).
 *
 * Abre el correo ya armado con el negocio, la dirección, el usuario y la
 * pantalla donde estaba: lo que nos sirve para ayudar sin tener que preguntar
 * de vuelta "¿de qué negocio me escribes?".
 *
 * No depende de módulos ni de permisos: el que menos puede ver del sistema es
 * justo el que más la necesita.
 *
 * Con el menú abierto se ve también la dirección, y no es adorno: en el
 * computador de un local muchas veces no hay un programa de correo
 * configurado, el enlace no abre nada, y la persona igual tiene que saber a
 * dónde escribir desde su correo de siempre.
 */
export function AyudaDelMenu({ colapsado }: { colapsado: boolean }) {
  const { user } = useAuth()
  const { pathname, search, hash } = useLocation()
  const contexto = contextoDeAyudaActual({
    pantalla: `${pathname}${search}${hash}`,
    usuario: user?.correo ?? user?.usuarioId,
  })
  const enlace = enlaceDeSoporte(contexto)
  // Por WhatsApp, con el negocio y la pantalla ya escritos (19-10-2026). El
  // usuario no va: el mensaje lo manda la persona desde su teléfono.
  const whatsapp = enlaceDeWhatsappDeSoporte({ ...contexto, usuario: undefined })
  return (
    <>
    <a
      href={enlace}
      data-recorrido="menu-ayuda"
      data-ph-capture-attribute-elemento="menu-ayuda"
      title={`Escribirnos a ${CORREO_DE_SOPORTE}`}
      className={`flex min-h-11 items-center gap-2.5 rounded-lg py-1.5 text-sm text-gris transition-colors duration-150 hover:bg-bgsoft hover:text-tinta ${
        colapsado ? 'justify-center px-2' : 'px-3'
      }`}
    >
      <Icono nombre="ayuda" className={ICONO_DEL_MENU} />
      {colapsado ? (
        <span className="sr-only">Ayuda por correo</span>
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block truncate">Ayuda</span>
          <span className="block truncate text-xs text-grisclaro">{CORREO_DE_SOPORTE}</span>
        </span>
      )}
    </a>
    {whatsapp !== null && (
      <a
        href={whatsapp}
        target="_blank"
        rel="noopener noreferrer"
        data-ph-capture-attribute-elemento="menu-ayuda-whatsapp"
        title="Escribirnos por WhatsApp"
        className={`flex min-h-11 items-center gap-2.5 rounded-lg py-1.5 text-sm text-gris transition-colors duration-150 hover:bg-bgsoft hover:text-tinta ${
          colapsado ? 'justify-center px-2' : 'px-3'
        }`}
      >
        <Icono nombre="ayuda" className={ICONO_DEL_MENU} />
        {colapsado ? (
          <span className="sr-only">Ayuda por WhatsApp</span>
        ) : (
          <span className="block truncate">Ayuda por WhatsApp</span>
        )}
      </a>
    )}
    </>
  )
}
