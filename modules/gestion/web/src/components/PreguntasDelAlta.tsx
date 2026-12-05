import { useState, type ReactNode } from 'react'
import type { PreguntaDelAlta, PreguntasDelAlta, TipoDeNegocioDelAlta } from '../api/config'
import { DIAS_DE_PRUEBA } from '../lib/landing'
import {
  enPalabras,
  PARTES_CON_UN_LOCAL,
  PREGUNTA_DE_LOCALES,
  resumenDelAlta,
  depende,
  type CargaDeProductos,
  type Respuestas,
} from '../lib/preguntas-del-alta'
import { TextoConCorreo } from './TextoConCorreo'

/**
 * LAS PANTALLAS DE LAS PREGUNTAS DEL ALTA (24-10-2026).
 *
 * Pensadas para alguien de 55 años o más: una pregunta por pantalla, dos
 * botones grandes, la respuesta que deja su tipo de negocio ya marcada, y
 * "Atrás" siempre a mano. Tocar una respuesta pasa a la siguiente: aceptar lo
 * marcado es un toque, y cambiarlo también.
 *
 * El recorrido (qué pantalla sigue, qué se manda) vive en
 * `lib/preguntas-del-alta.ts`, con sus pruebas.
 */

const MARCO =
  'w-full max-w-md rounded-2xl border border-linea bg-white p-8 shadow-[0_12px_40px_rgba(26,34,49,.08)]'

/** La respuesta elegida se ve llena; la otra, con borde. */
function claseDeRespuesta(elegida: boolean): string {
  return `min-h-14 w-full rounded-xl border-2 px-4 py-3 text-lg font-semibold transition-colors ${
    elegida ? 'border-acento bg-acento text-white' : 'border-linea bg-white text-tinta hover:border-acento'
  }`
}

const BOTON_SEGUIR =
  'min-h-12 w-full rounded-lg bg-acento py-3 text-base font-semibold text-white shadow-sm transition-colors hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-grisclaro disabled:shadow-none'

function Marco({ arriba, children, alVolver }: { arriba?: string; children: ReactNode; alVolver: () => void }) {
  return (
    <div className="grid min-h-full place-items-center bg-bgsoft p-6">
      <div className={MARCO}>
        <div className="mb-6 flex items-center justify-between gap-3">
          <div className="text-2xl font-semibold tracking-[-0.02em]">
            hi<span className="text-acento">gestio</span>
          </div>
          {arriba !== undefined && <span className="text-sm text-gris">{arriba}</span>}
        </div>
        {children}
        {/* "Atrás" siempre en el mismo lugar, abajo y a la izquierda. */}
        <button
          type="button"
          onClick={alVolver}
          className="mt-6 min-h-11 rounded-lg px-3 text-[15px] font-medium text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
        >
          Atrás
        </button>
      </div>
    </div>
  )
}

/** Pregunta 0: el tipo de negocio. Deja marcadas las respuestas más comunes. */
export function PantallaDeTipo({
  tipos,
  elegido,
  alElegir,
  alVolver,
}: {
  tipos: TipoDeNegocioDelAlta[]
  elegido: string | null
  alElegir: (codigo: string) => void
  alVolver: () => void
}) {
  return (
    <Marco alVolver={alVolver}>
      <h1 className="text-xl font-semibold leading-snug">¿Qué tipo de negocio tienes?</h1>
      <p className="mb-5 mt-1.5 text-[15px] text-gris">
        Con esto te dejamos marcadas las respuestas más comunes. Si te equivocas, lo cambias después en
        Configuración.
      </p>
      <div className="grid gap-3">
        {tipos.map((tipo) => (
          <button
            key={tipo.codigo}
            type="button"
            aria-pressed={elegido === tipo.codigo}
            onClick={() => alElegir(tipo.codigo)}
            className={`${claseDeRespuesta(elegido === tipo.codigo)} text-left text-base`}
          >
            {tipo.nombre}
          </button>
        ))}
      </div>
    </Marco>
  )
}

/** Una pregunta de Sí o No. */
export function PantallaDePregunta({
  pregunta,
  numero,
  de,
  respuesta,
  alContestar,
  alVolver,
}: {
  pregunta: PreguntaDelAlta
  numero: number
  de: number
  respuesta: boolean
  alContestar: (valor: boolean) => void
  alVolver: () => void
}) {
  const si = pregunta.opciones?.si ?? 'Sí'
  const no = pregunta.opciones?.no ?? 'No'

  return (
    <Marco arriba={`Pregunta ${numero} de ${de}`} alVolver={alVolver}>
      <h1 className="text-xl font-semibold leading-snug">{pregunta.texto}</h1>
      {pregunta.ayuda !== null && <p className="mt-1.5 text-[15px] leading-relaxed text-gris">{pregunta.ayuda}</p>}
      {/* LOS DOS BOTONES IGUALES (#167 de la lista del 29-11). El que venía
          marcado lo pintaba en azul, y como el tipo de negocio marca Sí en
          unas y No en otras, el azul saltaba de un lado al otro y se apretaba
          como si fuera "seguir". Lo sugerido se dice abajo, en letra chica. */}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <button type="button" aria-pressed={respuesta} onClick={() => alContestar(true)} className={claseDeRespuesta(false)}>
          {si}
        </button>
        <button type="button" aria-pressed={!respuesta} onClick={() => alContestar(false)} className={claseDeRespuesta(false)}>
          {no}
        </button>
      </div>
      <p className="mt-3 text-sm text-gris">Lo más común en tu tipo de negocio: {respuesta ? si : no}.</p>
    </Marco>
  )
}

/** Cómo va a cargar sus productos. "Ya cargados" no se ofrece: no hay de dónde sacarlos. */
export function PantallaDeProductos({
  eleccion,
  alElegir,
  alVolver,
}: {
  eleccion: CargaDeProductos
  alElegir: (eleccion: CargaDeProductos) => void
  alVolver: () => void
}) {
  return (
    <Marco alVolver={alVolver}>
      <h1 className="text-xl font-semibold leading-snug">¿Cómo vas a cargar tus productos?</h1>
      <p className="mb-5 mt-1.5 text-[15px] text-gris">
        Con el nombre y el precio ya puedes vender. El stock, si lo llevas, se suma después.
      </p>
      <div className="grid gap-3">
        <button
          type="button"
          aria-pressed={eleccion === 'yo'}
          onClick={() => alElegir('yo')}
          className={`${claseDeRespuesta(eleccion === 'yo')} text-left text-base`}
        >
          Los cargo yo, de a uno
        </button>
        <button
          type="button"
          aria-pressed={eleccion === 'excel'}
          onClick={() => alElegir('excel')}
          className={`${claseDeRespuesta(eleccion === 'excel')} text-left text-base`}
        >
          Tengo un Excel con mis productos
        </button>
      </div>
      <p className="mt-3 text-sm text-grisclaro">Si tienes un Excel, te llevamos a subirlo apenas entres.</p>
    </Marco>
  )
}

/** Lo que quedó encendido, antes de crear el negocio. */
export function PantallaDeResumen({
  datos,
  tipo,
  respuestas,
  creando,
  error,
  alCambiar,
  alCrear,
  alCorregirDatos,
  alVolver,
  verificacion,
  faltaVerificar = false,
}: {
  /** `null` si el servidor no mandó las preguntas: se crea con lo del tipo de negocio. */
  datos: PreguntasDelAlta | null
  tipo: TipoDeNegocioDelAlta | undefined
  respuestas: Respuestas
  creando: boolean
  error: string | null
  alCambiar: (clave: string, valor: boolean) => void
  alCrear: () => void
  /** Vuelve a los datos de la cuenta: lo que el servidor rechaza casi siempre está ahí. */
  alCorregirDatos: () => void
  alVolver: () => void
  /** La casilla del captcha, si hay (#141). Va justo antes del botón. */
  verificacion?: ReactNode
  /** Hay captcha y todavía no se marca: el botón espera. */
  faltaVerificar?: boolean
}) {
  const [verTodas, setVerTodas] = useState(false)
  const resumen = datos === null ? null : resumenDelAlta(datos, respuestas)

  return (
    <Marco alVolver={alVolver}>
      <h1 className="text-xl font-semibold leading-snug">Así queda tu negocio</h1>
      <p className="mt-1.5 text-[15px] text-gris">
        {tipo?.nombre}. Todo esto lo cambias después en Configuración, en la pestaña Módulos.
      </p>

      {resumen === null ? (
        <p className="mt-5 text-[15px] leading-relaxed">
          Empiezas con lo que trae tu tipo de negocio.
        </p>
      ) : (
        <div className="mt-5 grid gap-4 text-[15px] leading-relaxed">
          <div>
            <h2 className="font-semibold">Viene siempre</h2>
            <p className="text-gris">{enPalabras(resumen.siempre.map((m) => m.nombre))}.</p>
          </div>
          {resumen.encendidos.length > 0 && (
            <div>
              <h2 className="font-semibold">Encendiste</h2>
              <ul className="mt-1 grid gap-1">
                {resumen.encendidos.map((m) => (
                  <li key={m.clave}>
                    {m.nombre}
                    {m.nota !== undefined && <span className="block text-sm text-gris">{m.nota}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* Dijo que tiene más de uno, y el plan trae uno: se le dice antes de crear. */}
          {respuestas[PREGUNTA_DE_LOCALES] === true && (
            <div>
              <h2 className="font-semibold">Tus locales</h2>
              <p className="text-gris">
                <TextoConCorreo texto={PARTES_CON_UN_LOCAL} contexto={{ asunto: 'Sumar un local a mi negocio' }} />
              </p>
            </div>
          )}
        </div>
      )}

      {datos !== null && (
        <>
          <button
            type="button"
            aria-expanded={verTodas}
            onClick={() => setVerTodas((v) => !v)}
            className="mt-5 min-h-11 rounded-lg px-3 text-[15px] font-medium text-acento transition-colors hover:bg-bgsoft"
          >
            {verTodas ? 'Ocultar las preguntas' : 'Ver todas las preguntas'}
          </button>
          {verTodas && (
            <ul className="mt-2 grid gap-3">
              {datos.preguntas.map((pregunta) => {
                const valor = respuestas[pregunta.clave] === true
                const sePuede = depende(pregunta, respuestas)
                return (
                  <li key={pregunta.clave} className="rounded-xl border border-linea p-3">
                    <p className="text-[15px] font-medium leading-snug">{pregunta.texto}</p>
                    {!sePuede && (
                      <p className="mt-1 text-sm text-gris">Solo si quieres saber cuánto te queda de cada producto.</p>
                    )}
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!sePuede}
                        aria-pressed={sePuede && valor}
                        onClick={() => alCambiar(pregunta.clave, true)}
                        className={`${claseDeRespuesta(sePuede && valor)} min-h-11 text-base disabled:opacity-50`}
                      >
                        {pregunta.opciones?.si ?? 'Sí'}
                      </button>
                      <button
                        type="button"
                        disabled={!sePuede}
                        aria-pressed={!sePuede || !valor}
                        onClick={() => alCambiar(pregunta.clave, false)}
                        className={`${claseDeRespuesta(!sePuede || !valor)} min-h-11 text-base disabled:opacity-50`}
                      >
                        {pregunta.opciones?.no ?? 'No'}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {error !== null && (
        <div role="alert" className="mt-5 rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm text-error">
          {error}
          {/* La dirección tomada o una clave que no sirve se arreglan en los datos. */}
          <button type="button" onClick={alCorregirDatos} className="mt-1 block min-h-11 font-medium underline">
            Corregir mis datos
          </button>
        </div>
      )}
      {verificacion}
      <button type="button" onClick={alCrear} disabled={creando || faltaVerificar} className={`${BOTON_SEGUIR} mt-5`}>
        {creando ? 'Creando tu negocio' : 'Crear mi negocio'}
      </button>
      <p className="mt-3 text-center text-sm text-grisclaro">Tienes {DIAS_DE_PRUEBA} días de prueba. No te pedimos tarjeta.</p>
    </Marco>
  )
}
