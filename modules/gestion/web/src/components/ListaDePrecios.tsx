import { Link } from 'react-router-dom'
import { Aparece } from './Aparece'
import { SECCION } from './PaginaDeContenido'
import {
  ADICIONALES_DEL_PLAN,
  bloquesDeLaTabla,
  DIAS_DE_PRUEBA,
  EL_PLAN,
  LO_QUE_NO_TE_COBRAMOS,
  enlaceAlRegistro,
  precioChileno,
} from '../lib/landing'

/*
 * LA LISTA DE PRECIOS, la misma en la portada y en /precios (24-11-2026: se
 * sacó de Landing.tsx para que las dos páginas no puedan decir precios
 * distintos). En /precios va como titular de la página (`titular="h1"`).
 */

/**
 * LOS PRECIOS: UN SOLO PLAN, CON TODO (el "U3" del lienzo, elegido el
 * 09-11-2026, cuando la oferta pasó a un solo plan).
 *
 * Danilo pidió poco texto: el precio por mes y por año lado a lado, un botón,
 * la tabla de lo que trae, los adicionales y lo que no se cobra. Los tamaños y
 * los colores son los del diseño, en computador y en celular. Lo que no está
 * en el diseño (el soporte, el Excel escrito en un párrafo, la explicación del
 * mes gratis) no va en esta sección.
 *
 * El rubro viaja al registro cuando la sección está en la página de un rubro:
 * el que apretó ahí ya dijo qué negocio tiene.
 *
 * EL PRECIO NO SE ANIMA: se muestra entero desde el primer instante. Quien lo
 * lee mientras cambia se lleva un número equivocado.
 */
export function SeccionDePrecios({ rubro, titular = 'h2' }: { rubro: string | null; titular?: 'h1' | 'h2' }) {
  const Encabezado = titular
  return (
    <section id="precios" className={`${SECCION} text-center`}>
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 sm:px-6">
        <Aparece>
          <Encabezado className="text-[34px] font-normal leading-[1.04] tracking-[-0.045em] sm:text-[52px]">
            Un solo plan, con todo.
          </Encabezado>
          <p className="mt-3 text-base leading-[1.55] text-tintasuave sm:mt-[18px] sm:text-lg">
            IVA incluido y sin instalación. {DIAS_DE_PRUEBA} días gratis, sin tarjeta.
          </p>
        </Aparece>
        <div className="mt-11 flex w-full max-w-[720px] flex-col gap-8 sm:mt-[60px] sm:flex-row sm:gap-0">
          <PrecioDelPlan cada="Por mes" monto={EL_PLAN.precio} nota="Sin permanencia" />
          <div className="flex flex-1 border-t border-lineapapel pt-8 sm:border-l sm:border-t-0 sm:pt-0">
            <PrecioDelPlan cada="Por año" monto={EL_PLAN.precioAnual} nota="Dos meses gratis" notaAzul />
          </div>
        </div>
        <Link
          to={enlaceAlRegistro({ rubro })}
          className="mt-6 inline-flex min-h-12 w-full items-center justify-center whitespace-nowrap rounded-full bg-acento px-6 text-[15px] font-medium text-white transition-[filter] hover:brightness-110 sm:mt-10 sm:w-auto"
        >
          Empezar {DIAS_DE_PRUEBA} días gratis
        </Link>
        <h3 className={TITULO_DE_PRECIOS}>Todo esto, por el mismo precio</h3>
        {/* DOS TABLAS Y SE VE UNA: una `<table>` no puede pasar de 3 columnas a 2
            con CSS. La que no se ve queda en `display: none`, y un lector de
            pantalla tampoco la lee. */}
        <TablaDelPlan columnas={2} className="max-w-[358px] sm:hidden" />
        <TablaDelPlan columnas={3} className="hidden max-w-[960px] sm:table" />
        <h3 className={TITULO_DE_PRECIOS}>
          Trae {EL_PLAN.locales} local y {EL_PLAN.usuarios} personas. Si creces, sumas:
        </h3>
        <dl className={LISTA_DE_PUNTOS}>
          {ADICIONALES_DEL_PLAN.map(({ que, precio }) => (
            <LineaConPuntos key={que} izquierda={que} derecha={precioChileno(precio)} />
          ))}
        </dl>
        <p className="mt-[18px] max-w-[540px] text-sm leading-[1.55] text-tintasuave sm:text-[15px]">
          Al mes, también con plan anual.
        </p>
        <h3 className={TITULO_DE_PRECIOS}>Lo que no te cobramos</h3>
        <dl className={LISTA_DE_PUNTOS}>
          {LO_QUE_NO_TE_COBRAMOS.map(({ que, cuanto }) => (
            <LineaConPuntos key={que} izquierda={que} derecha={cuanto} />
          ))}
        </dl>
      </div>
    </section>
  )
}

const TITULO_DE_PRECIOS = 'mt-[52px] text-[21px] font-medium tracking-[-0.02em] sm:text-2xl'
const LISTA_DE_PUNTOS = 'mt-[22px] flex w-full max-w-[480px] flex-col gap-3 font-mono text-sm sm:text-base'

/** Un precio: cada cuánto, el monto grande y una línea debajo. */
function PrecioDelPlan({ cada, monto, nota, notaAzul = false }: { cada: string; monto: number; nota: string; notaAzul?: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center">
      <span className="text-lg font-medium tracking-[-0.02em]">{cada}</span>
      <span className="mt-3.5 text-5xl font-normal leading-none tracking-[-0.045em] sm:text-[60px]">{precioChileno(monto)}</span>
      <span className={`mt-3 text-[15px] leading-normal ${notaAzul ? 'text-acento' : 'text-tintasuave'}`}>{nota}</span>
    </div>
  )
}

/** Lo que trae el plan, en una tabla de verdad: cada grupo es una columna, con su título arriba. */
function TablaDelPlan({ columnas, className }: { columnas: number; className: string }) {
  const celda = 'px-1.5 py-[9px] text-sm sm:px-3 sm:py-[11px] sm:text-base'
  return (
    <table className={`mt-[26px] w-full table-fixed border-collapse ${className}`}>
      {bloquesDeLaTabla(columnas).map((bloque, b) => (
        <tbody key={bloque.titulos[0]}>
          {b > 0 && (
            <tr aria-hidden="true">
              <td colSpan={columnas} className="h-5 sm:h-7" />
            </tr>
          )}
          <tr>
            {bloque.titulos.map((titulo) => (
              <th key={titulo} scope="col" className={`${celda} border-b border-tintacalida font-medium tracking-[-0.02em]`}>
                {titulo}
              </th>
            ))}
          </tr>
          {bloque.filas.map((fila) => (
            <tr key={fila.join('|')}>
              {fila.map((cosa, c) =>
                cosa === null ? (
                  <td key={c} className={celda} />
                ) : (
                  <td key={c} className={`${celda} border-b border-lineapapel text-tintasuave`}>
                    {cosa}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}

/**
 * "Permanencia ········ ninguna": lo de la izquierda, los puntos guía y lo de la
 * derecha, como en la pizarra de un local. Los puntos son adorno: el lector de
 * pantalla lee "Permanencia, ninguna".
 */
function LineaConPuntos({ izquierda, derecha }: { izquierda: string; derecha: string }) {
  // Los puntos van dentro del `<dt>`: entre un `<dt>` y su `<dd>` no puede ir
  // nada más.
  return (
    <div className="flex items-baseline gap-2.5 text-left">
      <dt className="flex flex-1 items-baseline gap-2.5">
        {izquierda}
        <span aria-hidden="true" className="flex-1 -translate-y-1 border-b border-dotted border-tintaligera" />
      </dt>
      <dd className="whitespace-nowrap font-medium tabular-nums">{derecha}</dd>
    </div>
  )
}

/** Un enlace dentro de un texto de la vitrina: se distingue sin gritar. */
export const enlaceDeLaVitrina =
  'font-medium text-tintacalida underline decoration-tintaligera/40 underline-offset-4 transition-colors hover:decoration-tintacalida'
