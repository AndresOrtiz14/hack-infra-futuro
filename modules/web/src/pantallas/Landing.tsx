// PLANTILLA: pendiente de validación de Danilo.
// Landing de Apta en /landing. No reemplaza la portada (/): Danilo decide después si la cambia.
// Va fuera del Marco (sin la barra de la demo) y con su propio CSS (landing.css, todo con prefijo lp-).
// Solo usa hechos del producto: sin cifras de mercado, clientes, testimonios ni bancos como socios.
// Las dos maquetas (el cruce de fuentes y la nota que sube) son ejemplos y lo dicen en pantalla.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../componentes/piezas'
import './landing.css'

const FUENTES_SOLAS = ['Carpeta tributaria', 'Deuda con Tesorería', 'Socios y representantes', 'Sanciones de la CMF']

/** Montos de ejemplo para la maqueta del hero (la tarjeta dice "Ejemplo"). El ancho es el monto sobre el mayor. */
const VENTAS_EJEMPLO = [
  { fuente: 'Declaradas al SII', monto: '$5,5 M', ancho: 100 },
  { fuente: 'En tu sistema de ventas', monto: '$4,6 M', ancho: 84 },
]

const AREAS = [
  { nombre: 'Flujo de caja', antes: 70, despues: 90 },
  { nombre: 'Uso de la plata y capacidad de pago', antes: 84, despues: 84 },
  { nombre: 'Industria y negocio', antes: 88, despues: 88 },
  { nombre: 'Gestión y orden', antes: 86, despues: 86 },
  { nombre: 'Identidad y socios', antes: 94, despues: 94 },
]

const PASOS = [
  {
    titulo: 'Conecta tus datos',
    texto:
      'Conecta tu ERP con nosotros para obtener la lectura de tus ventas, y con tu Clave Tributaria las contrastas con el SII en un parpadeo. No llenas planillas ni subes fotos de boletas.',
  },
  {
    titulo: 'Mira tu revisión gratis',
    texto:
      'Apta cruza tus fuentes y te muestra lo que encontró, con una nota de 0 a 100 y un semáforo. Si algo no cuadra, un agente de voz te pregunta solo por eso.',
  },
  {
    titulo: 'Ordena lo que falta y pide',
    texto:
      'Con la orientación sabes qué te falta, subes cada documento, ves dónde tienes más chance y te llevas tu carpeta lista.',
  },
]

/** Maquetas de "Qué te llevas". Nombres genéricos, sin logos ni instituciones como socios. */
const EN_REGLA = ['Carpeta tributaria', 'Deuda con Tesorería', 'Socios y representantes']
const CREDITOS_EJEMPLO = ['Crédito con garantía FOGAPE', 'Crédito para microempresa', 'Crédito para capital de trabajo']
const CARPETA = [
  { nombre: 'informe.pdf', detalle: 'Tu informe' },
  { nombre: 'datos.xlsx', detalle: 'Tu planilla mes a mes' },
  { nombre: 'documentos/', detalle: 'Lo que subiste' },
]

const HONESTIDAD = [
  {
    titulo: 'Es una guía, no una promesa',
    texto:
      'Apta te orienta según los requisitos públicos de cada crédito. Cada institución decide, y nadie puede asegurarte que te lo den.',
  },
  {
    titulo: 'La lista no se compra',
    texto: 'Los créditos que te mostramos son los que más calzan contigo. No dependen de quién le paga a Apta.',
  },
  {
    titulo: 'Tus datos son tuyos',
    texto: 'Los usamos para armar tu revisión y tu carpeta. No se venden.',
  },
]

const PREGUNTAS = [
  {
    p: '¿Apta me asegura el crédito?',
    r: 'No. Apta es una guía según requisitos públicos. Cada institución decide a quién le presta, y nadie puede asegurarte el crédito. Lo que sí puedes hacer es llegar con todo en orden.',
  },
  {
    p: '¿Qué necesito para empezar?',
    r: 'Tu Clave Tributaria del SII y conectar tu ERP con nosotros (hoy funciona con HiGestio, con un código de conexión). La conexión con el SII se hace a través de Fapro.',
  },
  {
    p: '¿Qué es gratis y qué se paga?',
    r: 'La revisión es gratis: ves lo que encontramos, tu nota, tu semáforo y tus cinco áreas. Si algo no cuadra, aclararlo con el agente de voz también es gratis. La orientación cuesta $10.000 y se paga con Payku.',
  },
  {
    p: '¿Para qué es el agente de voz?',
    r: 'Solo aparece si algo no cuadra entre tus fuentes. Te pregunta por eso y nada más, para que lo expliques con tus palabras.',
  },
  {
    p: '¿Cómo eligen los 3 créditos?',
    r: 'Comparamos tus datos con lo que pide cada crédito en sus requisitos públicos y te mostramos los 3 que más calzan. La lista no depende de quién le paga a Apta.',
  },
  {
    p: '¿Qué pasa con mis datos?',
    r: 'Son tuyos. Los usamos para tu revisión y tu carpeta, y no se venden.',
  },
  {
    p: '¿Apta le manda mi carpeta al banco?',
    r: 'No. La carpeta la descargas o la recibes tú en tu correo, y tú decides dónde la presentas.',
  },
]

const NOTA_ANTES = 92.2
const NOTA_DESPUES = 94.4
const nota1 = (n: number) => n.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function Visto() {
  return (
    <svg className="lp-visto" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M4 9.5l3.2 3.2L14 5.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Maqueta del cruce de fuentes: las dos ventas no cuadran entre sí, el resto está revisado. */
function MaquetaCruce() {
  return (
    <figure className="lp-cruce" aria-labelledby="lp-cruce-titulo">
      <figcaption id="lp-cruce-titulo" className="lp-maqueta-titulo">
        <span>Tu revisión</span>
        <span className="lp-ejemplo">Ejemplo</span>
      </figcaption>
      <ul className="lp-cruce-lista">
        <li className="lp-cruce-par" style={{ ['--i' as string]: 0 }}>
          <p className="lp-cruce-par-titulo">Tus ventas de un mes</p>
          {VENTAS_EJEMPLO.map((v) => (
            <div key={v.fuente} className="lp-venta">
              <span>{v.fuente}</span>
              <b>{v.monto}</b>
              <span className="lp-venta-barra" aria-hidden="true">
                <i style={{ width: `${v.ancho}%` }} />
              </span>
            </div>
          ))}
          <p className="lp-cruce-aviso">
            <b>No cuadran: hay $0,9 M de diferencia.</b> El agente de voz te pregunta solo por esto.
          </p>
        </li>
        {FUENTES_SOLAS.map((f, i) => (
          <li key={f} className="lp-cruce-fila" style={{ ['--i' as string]: i + 1 }}>
            <span>{f}</span>
            <span className="lp-cruce-ok">
              <Visto />
              Revisado
            </span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

/** Maqueta de la nota: la duda es un mes atípico (diciembre). Al subir el documento, la duda se cierra y la nota pasa de 92,2 amarillo a 94,4 verde. */
function MaquetaNota() {
  const [subido, setSubido] = useState(false)
  const [valor, setValor] = useState(NOTA_ANTES)
  const cuadro = useRef(0)

  useEffect(() => {
    const meta = subido ? NOTA_DESPUES : NOTA_ANTES
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (quieto || !subido) {
      setValor(meta)
      return
    }
    const inicio = performance.now()
    const paso = (t: number) => {
      const k = Math.min(1, (t - inicio) / 900)
      const suave = 1 - Math.pow(1 - k, 3)
      setValor(NOTA_ANTES + (NOTA_DESPUES - NOTA_ANTES) * suave)
      if (k < 1) cuadro.current = requestAnimationFrame(paso)
    }
    cuadro.current = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(cuadro.current)
  }, [subido])

  const color = subido ? 'verde' : 'amarillo'
  return (
    <div className="lp-nota" data-color={color}>
      <div className="lp-maqueta-titulo lp-maqueta-titulo-oscuro">
        <span>Tu nota</span>
        <span className="lp-ejemplo">Ejemplo</span>
      </div>

      <div className="lp-nota-cabeza">
        <p className="lp-nota-numero">
          <span aria-hidden="true">{nota1(valor)}</span>
          <span className="lp-solo-lector">{nota1(subido ? NOTA_DESPUES : NOTA_ANTES)}</span>
          <small> de 100</small>
        </p>
        <div className="lp-semaforo">
          <span className="lp-luces" aria-hidden="true">
            <i data-luz="rojo" />
            <i data-luz="amarillo" />
            <i data-luz="verde" />
          </span>
          <span className="lp-semaforo-texto">Semáforo en {color}</span>
        </div>
      </div>

      <ul className="lp-areas">
        {AREAS.map((a) => (
          <li key={a.nombre}>
            <span>{a.nombre}</span>
            <span className="lp-area-barra" aria-hidden="true">
              <i style={{ width: `${subido ? a.despues : a.antes}%` }} />
            </span>
          </li>
        ))}
      </ul>

      <div className="lp-doc">
        <div>
          <p className="lp-doc-titulo">{subido ? 'Diciembre quedó respaldado' : 'Diciembre vendiste más de lo normal'}</p>
          <p className="lp-doc-estado">
            {subido ? 'El documento calza. La duda quedó cerrada.' : 'Sube tu libro de ventas o cartola de ese mes.'}
          </p>
        </div>
        {subido ? (
          <button type="button" className="lp-doc-boton lp-doc-boton-suave" onClick={() => setSubido(false)}>
            Ver de nuevo
          </button>
        ) : (
          <button type="button" className="lp-doc-boton" onClick={() => setSubido(true)}>
            Subir el documento
          </button>
        )}
      </div>
      <p className="lp-solo-lector" aria-live="polite">
        {subido ? 'Tu nota subió de 92,2 a 94,4. Pasaste de amarillo a verde.' : ''}
      </p>
    </div>
  )
}

export function Landing() {
  return (
    <div className="lp">
      <a className="lp-saltar" href="#contenido">
        Saltar al contenido
      </a>

      <header className="lp-barra">
        <div className="lp-ancho lp-barra-dentro">
          <Link to="/landing" aria-label="Apta, inicio">
            <Logo />
          </Link>
          <nav className="lp-nav" aria-label="Secciones">
            <a href="#como-funciona">Cómo funciona</a>
            <a href="#precio">Precio</a>
            <a href="#preguntas">Preguntas</a>
          </nav>
          <Link to="/pyme" className="btn btn-primario lp-btn-barra">
            Empezar
          </Link>
        </div>
      </header>

      <main id="contenido">
        <section className="lp-hero">
          <div className="lp-ancho lp-hero-grilla">
            <div>
              <h1>Tu pyme llega al banco lista para pedir crédito.</h1>
              <p className="lp-bajada">
                Conecta tus datos reales y mira qué tienes en regla y qué te falta antes de pedir. La revisión es gratis.
              </p>
              <div className="lp-acciones">
                <Link to="/pyme" className="btn btn-primario lp-btn-grande">
                  Empezar gratis
                </Link>
                <a href="#como-funciona" className="btn btn-secundario lp-btn-grande">
                  Mira cómo funciona
                </a>
              </div>
              <p className="lp-hero-nota">Conecta tu ERP y tu Clave Tributaria: contrastas tus ventas en un parpadeo.</p>
            </div>
            <MaquetaCruce />
          </div>
        </section>

        <section className="lp-seccion lp-problema lp-gris" aria-labelledby="lp-problema-titulo">
          <div className="lp-ancho lp-problema-grilla">
            <h2 id="lp-problema-titulo">Hoy llegas al banco sin saber cómo te van a ver.</h2>
            <div className="lp-problema-texto">
              <p>
                Te piden papeles que no sabías que necesitabas. Falta uno y tienes que volver otro día. Y nadie te dice
                antes si tus números cuadran.
              </p>
              <p>
                El banco mira lo mismo que ya existe sobre tu negocio: lo que declaraste al SII, lo que vendiste, tus
                deudas, tus socios. Apta te lo muestra a ti primero, para que llegues con todo en orden.
              </p>
            </div>
          </div>
        </section>

        <section id="como-funciona" className="lp-seccion" aria-labelledby="lp-pasos-titulo">
          <div className="lp-ancho">
            <h2 id="lp-pasos-titulo">Cómo funciona</h2>
            <ol className="lp-pasos">
              {PASOS.map((p, i) => (
                <li key={p.titulo}>
                  <span className="lp-paso-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h3>{p.titulo}</h3>
                  <p>{p.texto}</p>
                </li>
              ))}
            </ol>
            <div className="lp-cruza">
              <p className="lp-cruza-titulo">Lo que Apta cruza</p>
              <ul>
                <li>Ventas declaradas al SII</li>
                <li>Ventas de tu sistema</li>
                <li>Carpeta tributaria</li>
                <li>Deuda con Tesorería</li>
                <li>Socios y representantes</li>
                <li>Sanciones de la CMF</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="lp-seccion lp-oscura" aria-labelledby="lp-nota-titulo">
          <div className="lp-ancho lp-nota-grilla">
            <div>
              <h2 id="lp-nota-titulo">Subes el documento y tu nota sube ahí mismo.</h2>
              <p className="lp-oscura-texto">
                Tu nota va de 0 a 100, con un semáforo verde, amarillo o rojo. Se arma con cinco áreas: flujo de caja,
                uso de la plata y capacidad de pago, industria y negocio, gestión y orden, e identidad y socios.
              </p>
              <p className="lp-oscura-texto">
                Cada cosa que falta tiene su espacio para subir el documento. Si calza, la duda se cierra y ves el
                cambio en la misma pantalla. Pruébalo en el ejemplo.
              </p>
            </div>
            <MaquetaNota />
          </div>
        </section>

        <section className="lp-seccion" aria-labelledby="lp-llevas-titulo">
          <div className="lp-ancho">
            <h2 id="lp-llevas-titulo">Qué te llevas con la orientación</h2>
            <p className="lp-texto-suave lp-llevas-bajada">Cuatro cosas concretas para pedir en orden.</p>
            <div className="lp-llevas">
              <article className="lp-panel lp-panel-a">
                <h3>Qué tienes en regla</h3>
                <p>Lo que ya cuadra entre tus fuentes. Eso no lo tienes que volver a revisar.</p>
                <ul className="lp-mini lp-regla">
                  {EN_REGLA.map((r) => (
                    <li key={r}>
                      <Visto />
                      {r}
                    </li>
                  ))}
                </ul>
              </article>

              <article className="lp-panel lp-panel-b">
                <h3>Lo que te falta para pedir en orden</h3>
                <p>
                  Cada punto pendiente trae un espacio para subir el documento. Si calza, la duda se cierra y tu nota
                  sube en la misma pantalla.
                </p>
                <div className="lp-mini lp-falta">
                  <div>
                    <b>Libro de ventas o cartola de diciembre</b>
                    <span>Duda abierta</span>
                  </div>
                  <span className="lp-falta-subir">Subir documento</span>
                </div>
              </article>

              <article className="lp-panel lp-panel-c">
                <h3>Dónde tienes más chance</h3>
                <p>
                  Los 3 créditos que más calzan contigo, como créditos con garantía FOGAPE o de BancoEstado. Con todo
                  lo que pide cada uno y cómo conseguir cada documento.
                </p>
                <ol className="lp-mini lp-ranking">
                  {CREDITOS_EJEMPLO.map((c, i) => (
                    <li key={c}>
                      <span className="lp-ranking-num" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span>
                        <b>{c}</b>
                        <small>Qué pide y cómo conseguir cada documento</small>
                      </span>
                    </li>
                  ))}
                </ol>
              </article>

              <article className="lp-panel lp-panel-d">
                <h3>Tu carpeta</h3>
                <p>Todo junto en un zip, para descargar o recibir en tu correo.</p>
                <div className="lp-mini lp-zip">
                  <p className="lp-zip-nombre">carpeta.zip</p>
                  <ul>
                    {CARPETA.map((c) => (
                      <li key={c.nombre}>
                        <b>{c.nombre}</b>
                        <span>{c.detalle}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            </div>
            <p className="lp-llevas-pie">Las maquetas son ejemplos. Los nombres de los créditos son genéricos.</p>
          </div>
        </section>

        <section id="precio" className="lp-seccion lp-gris" aria-labelledby="lp-precio-titulo">
          <div className="lp-ancho">
            <h2 id="lp-precio-titulo">Precio</h2>
            <p className="lp-texto-suave lp-precio-bajada">Partes gratis. Pagas solo si quieres la orientación.</p>
            <div className="lp-precios">
              <article className="lp-precio">
                <h3>Revisión</h3>
                <p className="lp-precio-valor">Gratis</p>
                <ul>
                  <li>Lo que encontramos al cruzar tus fuentes</li>
                  <li>Tu nota de 0 a 100 con semáforo</li>
                  <li>Tus cinco áreas</li>
                  <li>El agente de voz, si algo no cuadra</li>
                </ul>
                <Link to="/pyme" className="btn btn-secundario">
                  Empezar gratis
                </Link>
              </article>
              <article className="lp-precio lp-precio-pagado">
                <h3>Orientación</h3>
                <p className="lp-precio-valor">$10.000</p>
                <ul>
                  <li>Qué tienes en regla</li>
                  <li>Lo que te falta, con espacio para subir cada documento</li>
                  <li>Los 3 créditos que más calzan contigo</li>
                  <li>Tu carpeta: informe PDF, planilla Excel y tus documentos</li>
                </ul>
                <p className="lp-precio-pago">Se paga con Payku, después de ver tu revisión.</p>
              </article>
            </div>
          </div>
        </section>

        <section className="lp-seccion" aria-labelledby="lp-honestidad-titulo">
          <div className="lp-ancho">
            <h2 id="lp-honestidad-titulo">Lo que Apta te dice de frente</h2>
            <ul className="lp-honestidad">
              {HONESTIDAD.map((h) => (
                <li key={h.titulo}>
                  <h3>{h.titulo}</h3>
                  <p>{h.texto}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="preguntas" className="lp-seccion lp-preguntas-seccion" aria-labelledby="lp-preguntas-titulo">
          <div className="lp-ancho lp-preguntas-grilla">
            <h2 id="lp-preguntas-titulo">Preguntas frecuentes</h2>
            <div className="lp-preguntas">
              {PREGUNTAS.map((q) => (
                <details key={q.p}>
                  <summary>
                    <span>{q.p}</span>
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M5 7.5l5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </summary>
                  <p>{q.r}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-seccion lp-oscura lp-cierre" aria-labelledby="lp-cierre-titulo">
          <div className="lp-ancho">
            <h2 id="lp-cierre-titulo">Antes de ir al banco, mira cómo llegas.</h2>
            <p className="lp-oscura-texto">La revisión es gratis y parte con tus datos reales.</p>
            <Link to="/pyme" className="btn btn-claro lp-btn-grande">
              Empezar gratis
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-pie">
        <div className="lp-ancho lp-pie-dentro">
          <div>
            <Logo />
            <p className="lp-pie-lema">Un producto chileno para pymes.</p>
          </div>
          <p className="lp-pie-aviso">
            Apta es una guía según requisitos públicos. Cada institución decide a quién le presta y nadie puede
            asegurar un crédito. La lista de créditos no depende de quién le paga a Apta. Tus datos son tuyos y no se
            venden.
          </p>
        </div>
      </footer>
    </div>
  )
}
