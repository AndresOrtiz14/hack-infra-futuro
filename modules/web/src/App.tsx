// PLANTILLA: pendiente de validación de Danilo.
// Mapa: / → /pyme/entrar → /pyme/datos → /pyme → /pyme/revision → /pyme/perfil ;  /banco/entrar → /banco → /banco/:id
// Entrar y el onboarding van fuera del Marco (sin barra). El Marco manda ahí a quien no entró o no contó sus datos.
import { Navigate, Route, Routes } from 'react-router-dom'
import { Marco } from './componentes/Marco'
import { BancoBuscar } from './pantallas/BancoBuscar'
import { BancoFicha } from './pantallas/BancoFicha'
import { hayModelo } from './datos'
import { BancoEntrar, PymeEntrar } from './pantallas/Entrar'
import { PymeDatos } from './pantallas/PymeDatos'
import { Estilos } from './pantallas/Estilos'
import { Mockups } from './pantallas/Mockups'
import { Portada } from './pantallas/Portada'
import { PymeConectar } from './pantallas/PymeConectar'
import { PymePerfil } from './pantallas/PymePerfil'
import { PymeRevision } from './pantallas/PymeRevision'

export function App() {
  if (!hayModelo) {
    return (
      <main className="contenedor">
        <h1>Faltan los datos del modelo</h1>
        <p className="nota">Corre <code>npm run fixtures</code> en <code>modules/web</code> (necesita Python 3).</p>
      </main>
    )
  }
  return (
    <Routes>
      <Route path="pyme/entrar" element={<PymeEntrar />} />
      <Route path="pyme/datos" element={<PymeDatos />} />
      <Route path="banco/entrar" element={<BancoEntrar />} />
      <Route element={<Marco />}>
        <Route index element={<Portada />} />
        <Route path="pyme" element={<PymeConectar />} />
        <Route path="pyme/revision" element={<PymeRevision />} />
        <Route path="pyme/perfil" element={<PymePerfil />} />
        <Route path="banco" element={<BancoBuscar />} />
        <Route path="banco/:id" element={<BancoFicha />} />
        <Route path="mockups" element={<Mockups />} />
        <Route path="estilos" element={<Estilos />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
