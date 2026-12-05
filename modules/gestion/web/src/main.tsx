import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { aplicarTamanoDeLetra, tamanoDeLetraGuardado } from './lib/letra'
import { aplicarRollo, rolloGuardado } from './lib/rollo'
import { anotarError, iniciarAnalitica } from './lib/analitica'
import { comoArrancar } from './lib/prerender'
import { haySesionGuardada } from './lib/sesion-guardada'
import { TITULO_DEL_CASCARON } from '../servidor/metadatos.js'

// El tamaño de letra elegido en este equipo, antes de dibujar nada: así la
// pantalla de entrar ya sale grande para quien lo pidió.
aplicarTamanoDeLetra(tamanoDeLetraGuardado())
// Y el rollo de la impresora de este equipo, que decide de qué ancho sale el
// ticket: se aplica acá para que valga también en la primera impresión.
aplicarRollo(rolloGuardado())
// La medición de uso (ver `lib/analitica`): sin `VITE_POSTHOG_KEY` no hace nada,
// y con ella se baja aparte y cuando la página ya terminó de cargar, sin
// demorar la primera pantalla.
void iniciarAnalitica()
// EL TÍTULO DE LA PESTAÑA DEL QUE YA ES CLIENTE. En higestio.com/ el servidor
// manda el título de venta (`servidor/metadatos.js`), que es el de la vitrina;
// con sesión la portada es su Resumen, y la pestaña dice "HiGestio" como
// siempre. Las páginas públicas ponen el suyo al montarse.
if (haySesionGuardada()) document.title = TITULO_DEL_CASCARON

/**
 * Un desajuste entre el HTML del servidor y lo que dibuja React. No se ve
 * roto: React vuelve a dibujar esa parte en el navegador, que es lo de antes
 * del prerenderizado. Se anota, y queda en la consola y en la medición de
 * errores igual que si React lo informara solo.
 */
function avisarErrorRecuperable(error: unknown) {
  anotarError(error)
  if (typeof reportError === 'function') reportError(error)
  else console.error(error)
}

const raiz = document.getElementById('root')!
const aplicacion = (
  <StrictMode>
    <App />
  </StrictMode>
)

// En higestio.com la vitrina, los términos y la privacidad llegan dibujadas
// (ver `lib/prerender`). Sin sesión se hidratan; con sesión se tiran, y con
// ellas la clase que la vitrina le pone a la página, que la vitrina ya no va a
// sacar porque nunca se monta.
switch (comoArrancar({ prerenderizada: raiz.dataset.prerender, haySesion: haySesionGuardada() })) {
  case 'hidratar':
    hydrateRoot(raiz, aplicacion, { onRecoverableError: avisarErrorRecuperable })
    break
  case 'descartar-y-dibujar':
    raiz.replaceChildren()
    delete raiz.dataset.prerender
    document.documentElement.classList.remove('vitrina')
    createRoot(raiz).render(aplicacion)
    break
  case 'dibujar':
    createRoot(raiz).render(aplicacion)
    break
}
