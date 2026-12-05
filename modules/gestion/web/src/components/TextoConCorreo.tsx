import { Fragment } from 'react'
import { contextoDeAyudaActual } from '../lib/contexto-de-ayuda'
import { enlaceDeSoporte, type ContextoDeAyuda } from '../lib/soporte'
import { tramosConCorreo } from '../lib/texto-con-correo'

/**
 * UN TEXTO PLANO CON EL CORREO DE AYUDA TOCABLE.
 *
 * Para los textos que no se escriben en JSX: los mensajes de error, que viajan
 * como `string`, y los textos legales. Donde aparece la dirección, se dibuja un
 * enlace que abre el correo ya armado con el negocio y la pantalla; el resto
 * sale tal cual.
 *
 * Sin `contexto`, lo arma con lo que sabe el navegador en el momento de
 * dibujar, que es justo lo que queremos leer en el correo que llega.
 */
export function TextoConCorreo({ texto, contexto }: { texto: string; contexto?: ContextoDeAyuda }) {
  return (
    <>
      {tramosConCorreo(texto).map((tramo, i) =>
        tramo.tipo === 'correo' ? (
          <a
            key={i}
            href={enlaceDeSoporte(contexto ?? contextoDeAyudaActual())}
            className="font-semibold underline underline-offset-2"
          >
            {tramo.texto}
          </a>
        ) : (
          <Fragment key={i}>{tramo.texto}</Fragment>
        ),
      )}
    </>
  )
}
