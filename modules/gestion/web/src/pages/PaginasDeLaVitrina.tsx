import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Aparece } from '../components/Aparece'
import { Flecha, NombreConMarcas, Nuevo } from '../components/BarraDeLaVitrina'
import { Logo } from '../components/Instituciones'
import { SeccionDePrecios, enlaceDeLaVitrina } from '../components/ListaDePrecios'
import {
  ANCHO,
  BarraDeLaPagina,
  Cierre,
  MarcoDeLaVitrina,
  Migas,
  Preguntas,
  SECCION,
  Titular,
  VideoDelSistema,
  botonAzul,
  botonBorde,
} from '../components/PaginaDeContenido'
import { nombreDeLaPagina, useCabezaDeLaVitrina } from '../lib/vitrina/paginas'
import { PAGINAS, rutasDelGrupo } from '../../servidor/metadatos.js'
import {
  DIAS_DE_PRUEBA,
  EQUIPOS_DE_LA_VITRINA,
  LO_QUE_TRAE_HIGESTIO,
  ORGANIZACIONES_DE_LA_VITRINA,
  QUIENES_SOMOS,
  RUBROS_DE_LA_VITRINA,
  enlaceAlRegistro,
  precioChileno,
} from '../lib/landing'
import { ENLACE_DEL_RESTAURANT, PRECIO_DEL_RESTAURANT } from '../lib/restaurantes'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from '../lib/soporte'
import { planillaDeLaPagina } from '../lib/vitrina/planillas'
import { PROVEEDOR } from '../lib/textos-legales'

/**
 * LAS PÁGINAS DE LA VITRINA QUE NO SON DE UN RUBRO NI DE UNA FUNCIÓN
 * (24-11-2026): los índices (/rubros, /producto, /guias, /herramientas), los
 * precios, los convenios y quiénes somos.
 *
 * Antes eran secciones de la portada a las que llevaba la barra. Una sección
 * no se puede indexar ni compartir, y la barra ahora lleva a páginas: cada
 * una con su búsqueda, sus migas y los mismos datos que la portada (los
 * precios, los rubros y los planes salen de `lib/landing.ts`).
 *
 * Van juntas en un solo trozo porque son cortas: el texto de verdad está en
 * las páginas a las que enlazan.
 */

/** El titular de una página índice: las migas, el h1 y su frase. */
function Encabezado({ migas, h1, bajada, children }: { migas: string; h1: string; bajada: string; children?: ReactNode }) {
  return (
    <>
      <Migas pasos={[{ nombre: 'Inicio', a: '/' }, { nombre: migas }]} />
      <section className={`${ANCHO} pb-14 pt-8 lg:pb-16 lg:pt-10`}>
        <h1 className="carga max-w-[22ch] text-[2.4rem] font-bold leading-[1.05] tracking-[-0.04em] text-balance sm:text-[3.1rem]">{h1}</h1>
        <p className="carga mt-6 max-w-2xl text-lg leading-relaxed text-tintasuave sm:text-[19px]" style={{ animationDelay: '100ms' }}>
          {bajada}
        </p>
        {children}
      </section>
    </>
  )
}

/** Una tarjeta que lleva a otra página: el nombre, lo que dice y una flecha. */
function Tarjeta({ a, nombre, texto, lineas }: { a: string; nombre: string; texto: string; lineas?: string[] }) {
  return (
    <Link to={a} className="group flex flex-col border-t-2 border-tintacalida pt-5">
      <span className="inline-flex items-center gap-1.5 text-xl font-bold leading-tight tracking-[-0.02em] group-hover:text-acento">
        {nombre} <Flecha />
      </span>
      <span className="mt-2 text-[15px] leading-relaxed text-tintasuave">{texto}</span>
      {lineas !== undefined && (
        <ul className="mt-4 border-b border-lineapapel text-[15px] leading-snug">
          {lineas.map((l) => (
            <li key={l} className="border-t border-lineapapel py-2.5">
              {l}
            </li>
          ))}
        </ul>
      )}
    </Link>
  )
}

/* ------------------------------------------------------------------ RUBROS */

/**
 * /rubros: UN SISTEMA PARA CADA RUBRO. Los de HiGestio salen de
 * `RUBROS_DE_LA_VITRINA` (los mismos que se eligen al registrarse), y abajo,
 * aparte, la gastronomía, que es otro sistema con su propio precio.
 */
export function IndiceDeRubros() {
  useCabezaDeLaVitrina('/rubros')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Rubros" />}>
      <Encabezado
        migas="Rubros"
        h1="Un sistema de gestión hecho para tu rubro."
        bajada="HiGestio es un software de gestión integral para pymes. Cada rubro parte con lo suyo encendido: lo que vende, cómo lo vende y cómo cierra el día."
      />
      <section className={SECCION}>
        <div className={ANCHO}>
          <Aparece>
            <Titular titulo="Comercio y alimentos." bajada="Con la boleta electrónica al SII, el stock, el fiado y la caja en el mismo sistema." />
          </Aparece>
          <Aparece retraso={100} className="mt-10 grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
            {RUBROS_DE_LA_VITRINA.map((r) =>
              r.pagina !== undefined ? (
                <Tarjeta key={r.codigo} a={r.pagina} nombre={nombreDeLaPagina(r.pagina)} texto={r.dolor} lineas={r.trae.slice(0, 3)} />
              ) : (
                <div key={r.codigo} id={r.codigo} className="flex flex-col border-t-2 border-tintacalida pt-5">
                  <h3 className="text-xl font-bold leading-tight tracking-[-0.02em]">{r.nombre}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-tintasuave">{r.dolor}</p>
                  <ul className="mt-4 border-b border-lineapapel text-[15px] leading-snug">
                    {r.trae.slice(0, 3).map((l) => (
                      <li key={l} className="border-t border-lineapapel py-2.5">
                        {l}
                      </li>
                    ))}
                  </ul>
                  <Link to={enlaceAlRegistro({ rubro: r.codigo })} className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-acento hover:underline">
                    Probar {DIAS_DE_PRUEBA} días gratis <Flecha />
                  </Link>
                </div>
              ),
            )}
          </Aparece>
        </div>
      </section>
      <section className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="Gastronomía." bajada="Para el restaurant y la cafetería hay un sistema aparte, hecho para el servicio a la mesa, con su propio precio." />
          </Aparece>
          <Aparece retraso={100} className="grid gap-x-7 gap-y-10 sm:grid-cols-2">
            <Tarjeta a="/sistema-para-restaurantes" nombre="Restaurant" texto={PAGINAS['/sistema-para-restaurantes'].descripcion} />
            <Tarjeta a="/sistema-para-cafeteria" nombre={nombreDeLaPagina('/sistema-para-cafeteria')} texto={PAGINAS['/sistema-para-cafeteria'].descripcion} />
          </Aparece>
        </div>
      </section>
      <Preguntas
        preguntas={[
          {
            pregunta: '¿Y si mi rubro no está en la lista?',
            respuesta:
              'Si vendes en un mostrador, elige Almacén, minimarket o verdulería al registrarte: trae lo general de cualquier comercio, con la boleta al SII, el stock, el fiado y la caja. Adentro enciendes solo lo que usa tu negocio.',
          },
          {
            pregunta: '¿Qué cambia de un rubro a otro?',
            respuesta:
              'Lo que viene encendido desde el primer día. La botillería parte con la caja y la unidad del mismo producto y el casco del retornable; la panadería, con las horneadas y los encargos. La boleta, el stock y la caja son los mismos para todos.',
          },
          {
            pregunta: '¿El restaurant es el mismo sistema?',
            respuesta:
              'No. El restaurant y la cafetería tienen su propio sistema, hecho para el servicio a la mesa, con su propia cuenta y su propio precio. Lo hace el mismo equipo.',
          },
        ]}
      />
      <Cierre titulo="Prueba HiGestio con tu rubro encendido." bajada={`${DIAS_DE_PRUEBA} días gratis, sin tarjeta y sin permanencia.`} accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }} />
    </MarcoDeLaVitrina>
  )
}

/* ---------------------------------------------------------------- PRODUCTO */

/**
 * /producto: TODO LO QUE TRAE, cada cosa con su página. Es la misma lista de
 * la portada y del menú (`LO_QUE_TRAE_HIGESTIO`), más lo que NO hace, dicho
 * claro: la contabilidad y los sueldos siguen con el contador. "Integral" es
 * el día del negocio entero, no un ERP.
 */
export function IndiceDelProducto() {
  useCabezaDeLaVitrina('/producto')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Producto" />}>
      <Encabezado
        migas="Producto"
        h1="Todo lo que trae HiGestio."
        bajada="Un software de gestión integral para tu pyme: vender, emitir al SII, el stock, las compras, el fiado y la caja, en el mismo sistema. Enciendes solo lo que usa tu negocio."
      >
        <div className="carga mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: '180ms' }}>
          <Link to={enlaceAlRegistro()} className={botonAzul}>
            Prueba gratis
          </Link>
          <Link to="/precios" className={botonBorde}>
            Ver los precios
          </Link>
        </div>
      </Encabezado>
      <section className={SECCION}>
        <div className={ANCHO}>
          <Aparece className="grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
            {LO_QUE_TRAE_HIGESTIO.map((grupo) => (
              <div key={grupo.titulo}>
                <h2 className="border-b-2 border-tintacalida pb-3 text-[15px] font-bold">{grupo.titulo}</h2>
                <ul>
                  {grupo.cosas.map((cosa) => (
                    <li key={cosa.nombre} className="border-b border-lineapapel py-3">
                      <Link to={cosa.enlace ?? '/producto'} className="text-[15px] font-semibold hover:text-acento">
                        <NombreConMarcas nombre={cosa.nombre}>
                          {cosa.nuevo === true && <Nuevo />}
                        </NombreConMarcas>
                      </Link>
                      <span className="mt-0.5 block text-sm leading-snug text-tintasuave">{cosa.que}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Aparece>
        </div>
      </section>
      <section id="contador" className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="Lo que sigue haciendo tu contador." />
          </Aparece>
          <Aparece retraso={100}>
            <p className="text-[1.3rem] leading-snug tracking-[-0.01em] text-balance">
              HiGestio no lleva la contabilidad ni los sueldos. Le deja a tu contador los libros del mes listos para bajar.
            </p>
            <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-tintasuave">
              Integral quiere decir que el día entero del negocio queda en un sistema: lo que vendes, lo que emites al SII, lo que compras, lo que te deben y la caja. La contabilidad, las declaraciones y las remuneraciones las sigue llevando tu contador, con lo que HiGestio le deja ordenado.
            </p>
            <Link to="/para-tu-contador" className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-acento hover:underline">
              Qué le dejamos a tu contador <Flecha />
            </Link>
          </Aparece>
        </div>
      </section>
      <section className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="Funciona con lo que ya tienes." />
          </Aparece>
          <Aparece retraso={100}>
            <ul className="grid border-b border-lineapapel sm:grid-cols-2 sm:gap-x-10">
              {EQUIPOS_DE_LA_VITRINA.map((e) => {
                const pagina = PAGINA_DEL_EQUIPO[e.nombre]
                return (
                  <li key={e.nombre} className="border-t border-lineapapel py-4">
                    {pagina !== undefined ? (
                      <Link to={pagina} className="inline-flex items-center gap-1.5 text-base font-semibold hover:text-acento">
                        {e.nombre} <Flecha />
                      </Link>
                    ) : (
                      <p className="text-base font-semibold">{e.nombre}</p>
                    )}
                    <p className="mt-0.5 text-sm leading-snug text-tintasuave">{e.que}</p>
                  </li>
                )
              })}
            </ul>
          </Aparece>
        </div>
      </section>
      <Cierre titulo="Pruébalo con tu negocio." bajada={`${DIAS_DE_PRUEBA} días gratis, sin tarjeta, sin instalación y sin permanencia.`} accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }} />
    </MarcoDeLaVitrina>
  )
}

/** Los equipos que tienen página propia. */
const PAGINA_DEL_EQUIPO: Record<string, string> = {
  Balanza: '/con-balanza',
  'Máquina de tarjetas': '/con-mercado-pago-point',
  'Caja para Windows y Mac': '/punto-de-venta-sin-internet',
}

/* ------------------------------------------------------------------ GUÍAS */

/**
 * /guias: LAS GUÍAS DEL SII, con su nombre y su descripción de la tabla de
 * metadatos (el texto de cada una se baja recién al abrirla).
 */
export function IndiceDeGuias() {
  useCabezaDeLaVitrina('/guias')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Guías" />}>
      <Encabezado
        migas="Guías"
        h1="Guías del SII para el comercio."
        bajada="Dudas reales del mostrador, respondidas con la norma en la mano. Cada guía dice cuándo se revisó y de dónde sale lo que dice."
      />
      <section className={SECCION}>
        <div className={ANCHO}>
          <Aparece className="grid gap-x-7 gap-y-10 sm:grid-cols-2">
            {rutasDelGrupo('guias').map((ruta) => (
              <Tarjeta key={ruta} a={ruta} nombre={nombreDeLaPagina(ruta)} texto={PAGINAS[ruta].descripcion} />
            ))}
          </Aparece>
        </div>
      </section>
      <Cierre
        titulo="Y que la boleta salga sola."
        bajada="HiGestio emite tus boletas al SII desde la misma caja donde cobras."
        accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }}
      />
    </MarcoDeLaVitrina>
  )
}

/* ------------------------------------------------------------ HERRAMIENTAS */

/**
 * /herramientas: LAS PLANILLAS GRATIS, cada una con su página. Son para el
 * que busca "en Excel" y todavía no compra: se bajan sin registrarse, y la
 * página de cada una termina mostrando cómo se hace lo mismo en HiGestio.
 */
export function IndiceDeHerramientas() {
  useCabezaDeLaVitrina('/herramientas')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina />}>
      <Encabezado
        migas="Herramientas"
        h1="Planillas gratis para tu negocio."
        bajada="El cuadre de caja, el inventario y el cuaderno de fiados, en Excel y listos para usar. Los bajas sin registrarte y son tuyos: los cambias, los imprimes y los compartes."
      />
      <section className={SECCION}>
        <div className={ANCHO}>
          <Aparece className="grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {rutasDelGrupo('herramientas').map((ruta) => (
              <Tarjeta
                key={ruta}
                a={ruta}
                nombre={nombreDeLaPagina(ruta)}
                texto={PAGINAS[ruta].descripcion}
                lineas={planillaDeLaPagina(ruta)?.hojas.map((hoja) => `Hoja ${hoja}`)}
              />
            ))}
          </Aparece>
        </div>
      </section>
      <Preguntas
        preguntas={[
          {
            pregunta: '¿Por qué son gratis?',
            respuesta:
              'Porque hacemos HiGestio, un sistema que lleva la caja, el stock y el fiado solo, y preferimos que nos conozcas resolviéndote algo. Si un día la planilla te queda chica, acá estamos.',
          },
          {
            pregunta: '¿En qué programa se abren?',
            respuesta: 'En Excel, en Google Sheets (las subes a tu Drive) y en Numbers, en el computador o en el celular. Las fórmulas son de las comunes y andan en todos.',
          },
          {
            pregunta: '¿Tengo que dejar mi correo?',
            respuesta: 'No. Las bajas directo, sin registrarte ni dejar ningún dato.',
          },
        ]}
      />
      <Cierre
        titulo="Cuando la planilla te quede chica."
        bajada={`HiGestio lleva la caja, el stock y el fiado mientras vendes, sin anotar nada aparte. ${DIAS_DE_PRUEBA} días gratis, sin tarjeta.`}
        accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }}
      />
    </MarcoDeLaVitrina>
  )
}

/* ---------------------------------------------------------------- PRECIOS */

/**
 * /precios: LA LISTA DE PRECIOS DE LA PORTADA, como titular de su propia
 * página, más el precio del restaurant. Los números salen de las mismas
 * constantes que cobra el sistema.
 */
export function Precios() {
  useCabezaDeLaVitrina('/precios')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Precios" />}>
      <Migas pasos={[{ nombre: 'Inicio', a: '/' }, { nombre: 'Precios' }]} />
      <SeccionDePrecios rubro={null} titular="h1" />
      {PRECIO_DEL_RESTAURANT !== null && (
        <section className={SECCION}>
          <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
            <Aparece>
              <Titular titulo="Para el restaurant y la cafetería." bajada="Un sistema aparte, hecho para el servicio a la mesa." />
            </Aparece>
            <Aparece retraso={100}>
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono text-[2.4rem] font-semibold leading-none tracking-[-0.03em] tabular-nums">{precioChileno(PRECIO_DEL_RESTAURANT)}</span>
                <span className="text-[15px] text-tintasuave">al mes por local, IVA incluido</span>
              </p>
              <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-tintasuave">
                Con todo adentro: el salón, la cocina, la caja y el cierre. Sin comisión sobre lo que vendes.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <a href={ENLACE_DEL_RESTAURANT} className={botonAzul}>
                  Crear mi restaurant
                </a>
                <Link to="/sistema-para-restaurantes" className={botonBorde}>
                  Ver el sistema para restaurantes
                </Link>
              </div>
            </Aparece>
          </div>
        </section>
      )}
      <Preguntas
        preguntas={[
          {
            pregunta: '¿Cuánto cuesta un sistema de gestión para una pyme?',
            respuesta: 'En HiGestio, lo que ves arriba: un precio al mes con el IVA incluido, sin instalación y sin cobro por boleta. Si pagas el año, son diez meses.',
          },
          {
            pregunta: '¿Qué pasa si tengo más de un local, o más personas?',
            respuesta:
              'Hay un solo plan, con todo, y trae un local y dos personas. Si creces, sumas una sucursal con dos personas, una persona suelta o un pack de tres, desde Configuración, en Plan y locales. Se pagan al mes, también con el plan anual.',
          },
          {
            pregunta: '¿Puedo probar antes de pagar?',
            respuesta: `Sí: ${DIAS_DE_PRUEBA} días gratis, sin tarjeta. Después activas el plan y sigues con todo lo que cargaste.`,
          },
        ]}
      />
    </MarcoDeLaVitrina>
  )
}

/* -------------------------------------------------------------- CONVENIOS */

/** El correo para armar un convenio, con el asunto ya puesto. */
const ENLACE_PARA_UN_CONVENIO = enlaceDeSoporte({ asunto: 'Quiero armar un convenio con HiGestio' })

/**
 * /convenios: PARA QUIEN ACOMPAÑA A NEGOCIOS (24-11-2026, pedido de Danilo):
 * incubadoras, universidades, gremios, municipios y contadores.
 *
 * Lo que se ofrece es lo que Danilo eligió: capacitar a la red y acompañar a
 * cada negocio en la puesta en marcha. Sin precio especial escrito: lo demás
 * se conversa con cada institución, y la página no promete más que eso.
 */
export function Convenios() {
  useCabezaDeLaVitrina('/convenios')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Convenios" />}>
      <Encabezado
        migas="Convenios"
        h1="Convenios para incubadoras, universidades y gremios."
        bajada="Si acompañas a negocios, armemos un convenio: capacitamos a tu red y acompañamos a cada negocio en la puesta en marcha, hasta que emita su primera boleta."
      >
        <div className="carga mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: '180ms' }}>
          <a href={ENLACE_PARA_UN_CONVENIO} className={botonAzul}>
            Armemos un convenio
          </a>
        </div>
        <p className="carga mt-4 text-sm text-tintasuave" style={{ animationDelay: '220ms' }}>
          Escríbenos a <span className="font-medium text-tintacalida">{CORREO_DE_SOPORTE}</span>
        </p>
      </Encabezado>

      <section className={SECCION}>
        <div className={`${ANCHO} grid items-center gap-10 lg:grid-cols-2 lg:gap-16`}>
          <Aparece>
            <Titular titulo="Qué incluye un convenio." />
            <ul className="mt-6 border-b border-lineapapel text-[17px] leading-snug">
              <li className="border-t border-lineapapel py-4">
                <strong className="font-semibold">Capacitación para tu red.</strong>{' '}
                <span className="text-tintasuave">Cómo vender, emitir la boleta al SII, llevar el stock y el fiado, y cerrar la caja.</span>
              </li>
              <li className="border-t border-lineapapel py-4">
                <strong className="font-semibold">Puesta en marcha de cada negocio.</strong>{' '}
                <span className="text-tintasuave">Subimos su catálogo desde Excel, dejamos la impresora andando y, si nunca ha emitido, hacemos con él el trámite del SII.</span>
              </li>
              <li className="border-t border-lineapapel py-4">
                <strong className="font-semibold">Lo demás se conversa.</strong>{' '}
                <span className="text-tintasuave">Cada convenio se arma según tu red: cuántos negocios, de qué rubros y en qué fechas.</span>
              </li>
            </ul>
          </Aparece>
          <Aparece retraso={100}>
            <VideoDelSistema codigo="vender-con-boleta" />
          </Aparece>
        </div>
      </section>

      <section className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="Para quién es." />
          </Aparece>
          <Aparece retraso={100}>
            <ul className="grid border-b border-lineapapel text-[17px] leading-snug sm:grid-cols-2 sm:gap-x-10">
              {[
                ['Incubadoras y aceleradoras', 'Para los emprendimientos que acompañas, desde su primera venta.'],
                ['Universidades e institutos', 'Para programas de emprendimiento y para los negocios de sus estudiantes.'],
                ['Gremios y cámaras de comercio', 'Para los almacenes, botillerías y panaderías asociados.'],
                ['Municipios y programas de fomento', 'Para el comercio de barrio de la comuna.'],
                ['Contadores', 'Para los negocios que llevas, con los libros del mes ordenados.'],
              ].map(([quien, para]) => (
                <li key={quien} className="border-t border-lineapapel py-4">
                  <p className="font-semibold">{quien}</p>
                  <p className="mt-1 text-[15px] text-tintasuave">{para}</p>
                </li>
              ))}
            </ul>
          </Aparece>
        </div>
      </section>

      <section className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="Cómo se arma." />
          </Aparece>
          <Aparece retraso={100}>
            <ol className="border-b border-lineapapel text-[17px] leading-snug">
              {[
                `Nos escribes a ${CORREO_DE_SOPORTE} y nos cuentas de tu red.`,
                'Conversamos qué necesita: cuántos negocios, de qué rubros y para cuándo.',
                'Capacitamos a tu red y acompañamos a cada negocio hasta que emita su primera boleta.',
              ].map((paso, i) => (
                <li key={paso} className="flex gap-4 border-t border-lineapapel py-4">
                  <span aria-hidden className="w-6 shrink-0 font-mono text-sm font-semibold text-acento tabular-nums">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span>{paso}</span>
                </li>
              ))}
            </ol>
          </Aparece>
        </div>
      </section>

      {ORGANIZACIONES_DE_LA_VITRINA.length > 0 && (
        <section className="border-t border-lineapapel py-12 text-center">
          <div className={ANCHO}>
            <p className="text-[15px] text-tintasuave">Nos acompañan</p>
            <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-5">
              {ORGANIZACIONES_DE_LA_VITRINA.map((org) => (
                <li key={org.nombre}>
                  <Logo organizacion={org} leible />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <Preguntas
        preguntas={[
          {
            pregunta: '¿Sirve para negocios que nunca han emitido boleta electrónica?',
            respuesta: 'Sí. Si un negocio nunca ha emitido con otro sistema, el SII pide un trámite antes de empezar, y lo hacemos con él como parte de la puesta en marcha.',
          },
          {
            pregunta: '¿Qué rubros atiende HiGestio?',
            respuesta: 'Almacén, minimarket y verdulería, botillería, panadería y distribuidora. El restaurant y la cafetería tienen su propio sistema, del mismo equipo.',
          },
          {
            pregunta: '¿La capacitación es presencial o en línea?',
            respuesta: 'Se acuerda con cada institución, según dónde están los negocios de tu red y cuántos son.',
          },
        ]}
      />
      <section className={`${SECCION} text-center`}>
        <div className={ANCHO}>
          <Aparece>
            <h2 className="mx-auto max-w-[22ch] text-[2.1rem] font-bold leading-[1.05] tracking-[-0.035em] text-balance sm:text-[2.75rem]">Conversemos de tu red.</h2>
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-tintasuave">
              Escríbenos a{' '}
              <a href={ENLACE_PARA_UN_CONVENIO} className={enlaceDeLaVitrina}>
                {CORREO_DE_SOPORTE}
              </a>{' '}
              y te contesta una persona del equipo.
            </p>
          </Aparece>
        </div>
      </section>
    </MarcoDeLaVitrina>
  )
}

/* ---------------------------------------------------------- QUIÉNES SOMOS */

/**
 * /quienes-somos: lo mismo que la sección de la portada, en su página, con
 * la ficha de la empresa y quiénes nos acompañan. Sin fundadores (Danilo los
 * sacó el 02-11-2026).
 */
export function QuienesSomos() {
  useCabezaDeLaVitrina('/quienes-somos')
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Quiénes somos" />}>
      <Encabezado migas="Quiénes somos" h1="Quiénes hacemos HiGestio." bajada={QUIENES_SOMOS[0]} />
      <section className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="Por qué existe." />
          </Aparece>
          <Aparece retraso={100}>
            <p className="text-[1.3rem] leading-snug tracking-[-0.01em] text-balance">{QUIENES_SOMOS[1]}</p>
            <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-tintasuave">
              Hacemos un software de gestión integral para pymes: la venta, la boleta al SII, el stock, las compras, el fiado y la caja en el mismo sistema, con lo de cada rubro encendido. Para el restaurant y la cafetería, el mismo equipo hace un sistema aparte.
            </p>
          </Aparece>
        </div>
      </section>
      <section className={SECCION}>
        <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
          <Aparece>
            <Titular titulo="La empresa." />
          </Aparece>
          <Aparece retraso={100}>
            <dl className="grid border-b border-lineapapel text-[16px] sm:grid-cols-2 sm:gap-x-10">
              {[
                ['Razón social', PROVEEDOR.razonSocial],
                ['RUT', PROVEEDOR.rut],
                ['Domicilio', PROVEEDOR.domicilio],
                ['Correo', CORREO_DE_SOPORTE],
              ].map(([que, valor]) => (
                <div key={que} className="border-t border-lineapapel py-3.5">
                  <dt className="text-sm text-tintasuave">{que}</dt>
                  <dd className="mt-0.5 font-medium">{valor}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
              <Link to="/empresas" className="inline-flex items-center gap-1.5 font-semibold text-acento hover:underline">
                La ficha para empresas <Flecha />
              </Link>
              <Link to="/convenios" className="inline-flex items-center gap-1.5 font-semibold text-acento hover:underline">
                Convenios <Flecha />
              </Link>
            </div>
          </Aparece>
        </div>
      </section>
      {ORGANIZACIONES_DE_LA_VITRINA.length > 0 && (
        <section className="border-t border-lineapapel py-12 text-center">
          <div className={ANCHO}>
            <p className="text-[15px] text-tintasuave">Nos acompañan</p>
            <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-5">
              {ORGANIZACIONES_DE_LA_VITRINA.map((org) => (
                <li key={org.nombre}>
                  <Logo organizacion={org} leible />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
      <Cierre titulo="Tu próxima boleta puede salir de HiGestio." bajada={`${DIAS_DE_PRUEBA} días gratis, sin tarjeta y sin permanencia.`} accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }} />
    </MarcoDeLaVitrina>
  )
}

