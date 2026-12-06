// PLANTILLA: pendiente de validación de Danilo.
// Barra superior: logo, cambio de lado (pyme / banco) y reiniciar la demo.
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useDemo } from '../estado'
import { Logo } from './piezas'
import { Resguardo } from './Resguardo'

export function Marco() {
  const { reiniciar } = useDemo()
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
            <NavLink to="/pyme" className={({ isActive }) => (isActive ? 'activo' : '')}>Pyme</NavLink>
            <NavLink to="/banco" className={({ isActive }) => (isActive ? 'activo' : '')}>Banco</NavLink>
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
