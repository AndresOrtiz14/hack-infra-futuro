import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from '../lib/soporte'
import { PROVEEDOR, type TextoLegal } from '../lib/textos-legales'
import { fechaDeLaVersion, TERMINOS_VERSION } from '../lib/version-de-los-terminos'
import { TextoConCorreo } from './TextoConCorreo'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../servidor/metadatos.js'
import { esLaPaginaDelServidor } from '../lib/prerender'

/**
 * EL ARMAZÓN DE LOS TÉRMINOS Y DE LA PRIVACIDAD.
 *
 * Son páginas públicas: se abren desde el registro, en otra pestaña, antes de
 * tener cuenta, y desde el pie de la vitrina. Por eso llevan la ropa de la
 * vitrina (blanco, Geist, el cuadrado de marca) y no la del sistema.
 *
 * Arriba de todo, la versión y la fecha: es lo que se guarda con cada negocio
 * al aceptar, y lo que cualquiera tiene que poder mirar para saber qué aceptó.
 *
 * El texto vive en `lib/textos-legales.ts` y no acá: así los precios y los días
 * salen de las mismas constantes que la vitrina, y un test revisa que no se
 * cuelen guiones, voseo ni precios que no son.
 */
export function PaginaLegal({ texto, ruta }: { texto: TextoLegal; ruta: '/terminos' | '/privacidad' }) {
  const { pathname } = useLocation()

  useEffect(() => {
    // El mismo título que el servidor pone en el HTML (`servidor/metadatos.js`).
    // Sale de la ruta de la página y no de la barra: `/Terminos` también abre
    // esta página, y su título es el de `/terminos`.
    document.title = PAGINAS[ruta].titulo
    // El sistema vive en una pantalla que no scrollea; esta página sí, igual
    // que la vitrina. Ver `html.vitrina` en `index.css`.
    document.documentElement.classList.add('vitrina')
    // Arriba de todo al llegar navegando desde otra página. Si llegó dibujada
    // del servidor, la persona pudo haber bajado antes de que arrancara el
    // JavaScript, y eso no se le toca.
    if (!esLaPaginaDelServidor(ruta, document.getElementById('root')?.dataset.prerender, window.history.state?.idx)) {
      window.scrollTo(0, 0)
    }
    return () => {
      document.title = TITULO_DEL_CASCARON
      document.documentElement.classList.remove('vitrina')
    }
  }, [ruta])

  const contexto = { asunto: texto.asuntoDelCorreo }
  const enlaceDeLaCabecera = (activo: boolean) =>
    `rounded-full px-3 py-2 text-sm transition-colors ${
      activo ? 'bg-papelhondo font-medium text-tintacalida' : 'text-tintasuave hover:text-tintacalida'
    }`

  return (
    <div className="min-h-full bg-papel text-tintacalida">
      <header className="border-b border-lineapapel">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between gap-4 px-6">
          <Link to="/" className="flex items-center gap-2.5 text-base font-semibold tracking-[-0.02em]">
            <span aria-hidden className="size-4 rounded-[4px] bg-acento" />
            higestio
          </Link>
          <nav aria-label="Documentos legales" className="flex items-center gap-1">
            <Link
              to="/terminos"
              aria-current={pathname === '/terminos' ? 'page' : undefined}
              className={enlaceDeLaCabecera(pathname === '/terminos')}
            >
              Términos
            </Link>
            <Link
              to="/privacidad"
              aria-current={pathname === '/privacidad' ? 'page' : undefined}
              className={enlaceDeLaCabecera(pathname === '/privacidad')}
            >
              Privacidad
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-6 pb-20 pt-12 lg:pt-16">
        <p className="font-mono text-xs text-tintaligera">
          Versión {TERMINOS_VERSION} · Vigente desde el {fechaDeLaVersion()}
        </p>
        <h1 className="mt-4 text-3xl font-normal leading-[1.05] tracking-[-0.035em] text-balance sm:text-[2.6rem]">
          {texto.titulo}
        </h1>
        <p className="mt-5 text-base leading-relaxed text-tintasuave">
          <TextoConCorreo texto={texto.bajada} contexto={contexto} />
        </p>

        <div className="mt-12 space-y-10">
          {texto.secciones.map((seccion, i) => (
            <section key={seccion.titulo} aria-labelledby={`seccion-${i + 1}`}>
              <h2 id={`seccion-${i + 1}`} className="text-lg font-semibold tracking-[-0.01em]">
                {i + 1}. {seccion.titulo}
              </h2>
              {seccion.bloques.map((bloque, j) =>
                typeof bloque === 'string' ? (
                  <p key={j} className="mt-3 text-[15px] leading-relaxed text-tintasuave">
                    <TextoConCorreo texto={bloque} contexto={contexto} />
                  </p>
                ) : (
                  <ul key={j} className="mt-3 space-y-2">
                    {bloque.map((item) => (
                      <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-tintasuave">
                        <span aria-hidden className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-tintaligera" />
                        <span>
                          <TextoConCorreo texto={item} contexto={contexto} />
                        </span>
                      </li>
                    ))}
                  </ul>
                ),
              )}
            </section>
          ))}
        </div>
      </main>

      <footer className="border-t border-lineapapel py-8">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 text-sm text-tintaligera">
          <span>
            {PROVEEDOR.razonSocial} · RUT {PROVEEDOR.rut} · {PROVEEDOR.domicilio}
          </span>
          <a href={enlaceDeSoporte(contexto)} className="font-medium text-tintasuave hover:text-tintacalida">
            {CORREO_DE_SOPORTE}
          </a>
        </div>
      </footer>
    </div>
  )
}
