// PLANTILLA: pendiente de validación de Danilo.
// Barra superior: logo, cambio de lado (pyme / banco), reiniciar la demo y salir.
// Quien no entró a su lado va a /pyme/entrar o /banco/entrar, y la pyme que no contó sus datos, a /pyme/datos. Excepción: la pyme puede abrir
// su ficha como la ve el banco ("Ver lo que ve el banco", con state.vistaPrevia).
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { config } from '../config'
import { useDemo } from '../estado'
import { Logo } from './piezas'
import { Resguardo } from './Resguardo'

export function Marco() {
  const { estado, cambiar, reiniciar } = useDemo()
  // "Pyme" lleva al paso en que va la pyme (así ve el aviso del banco en su perfil).
  const pasoPyme = estado.revisado ? '/pyme/perfil' : '/pyme'
  const { pathname, state } = useLocation()
  const navegar = useNavigate()
  const lado = pathname.startsWith('/pyme') ? 'pyme' : pathname.startsWith('/banco') ? 'banco' : null
  const vistaPrevia = Boolean((state as { vistaPrevia?: boolean } | null)?.vistaPrevia)

  if (lado === 'pyme' && !estado.entro) return <Navigate to="/pyme/entrar" replace />
  if (lado === 'pyme' && !estado.datos) return <Navigate to="/pyme/datos" replace />
  if (lado === 'banco' && !estado.bancoEntro && !vistaPrevia) return <Navigate to="/banco/entrar" replace />

  const salir = () => cambiar(lado === 'pyme' ? { entro: false } : { bancoEntro: false })

  return (
    <>
      <header className="barra">
        <Link to="/" aria-label="Apta, inicio">
          <Logo />
        </Link>
        <nav style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {config.ladoBanco && (
            <span className="lado">
              <Link to={pasoPyme} className={lado === 'pyme' ? 'activo' : ''}>Pyme</Link>
              <Link to="/banco" className={lado === 'banco' ? 'activo' : ''}>Banco</Link>
            </span>
          )}
          <button className="btn btn-fantasma" onClick={() => {
              reiniciar()
              navegar('/')
            }} title="Borra lo que se hizo en la demo">
            Reiniciar demo
          </button>
          {lado && !vistaPrevia && (
            <button className="btn btn-secundario" onClick={salir}>
              Salir
            </button>
          )}
        </nav>
      </header>
      <main key={pathname} className="contenedor pantalla">
        <Resguardo>
          <Outlet />
        </Resguardo>
      </main>
    </>
  )
}
