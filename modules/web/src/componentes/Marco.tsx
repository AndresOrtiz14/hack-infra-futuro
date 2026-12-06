// PLANTILLA: pendiente de validación de Danilo.
// Barra superior: logo, cambio de lado (pyme / banco) y reiniciar la demo.
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useDemo } from '../estado'
import { Logo } from './piezas'
import { Resguardo } from './Resguardo'

export function Marco() {
  const { estado, reiniciar } = useDemo()
  // "Pyme" lleva al paso en que va la pyme (así ve el aviso del banco en su perfil).
  const pasoPyme = estado.revisado ? '/pyme/perfil' : '/pyme'
  const { pathname } = useLocation()
  const navegar = useNavigate()
  return (
    <>
      <header className="barra">
        <Link to="/" aria-label="Apta, inicio">
          <Logo />
        </Link>
        <nav style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="lado">
            <Link to={pasoPyme} className={pathname.startsWith('/pyme') ? 'activo' : ''}>Pyme</Link>
            <Link to="/banco" className={pathname.startsWith('/banco') ? 'activo' : ''}>Banco</Link>
          </span>
          <button className="btn btn-fantasma" onClick={() => {
              reiniciar()
              navegar('/')
            }} title="Borra lo que se hizo en la demo">
            Reiniciar demo
          </button>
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
