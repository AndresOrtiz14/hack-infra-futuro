// Barra del panel del banco: nombre, aviso de datos simulados y las dos vistas.
import { NavLink } from 'react-router-dom'

export function NavBanco() {
  return (
    <nav className="nav-banco" aria-label="Panel del banco">
      <strong>Banco Simulado</strong>
      <span className="chip-sim">Datos simulados</span>
      <span className="nav-banco-tabs">
        <NavLink to="/banco/cartera" className={({ isActive }) => (isActive ? 'activa' : '')}>Mi cartera</NavLink>
        <NavLink to="/banco" end className={({ isActive }) => (isActive ? 'activa' : '')}>Pymes que buscan crédito</NavLink>
      </span>
    </nav>
  )
}
