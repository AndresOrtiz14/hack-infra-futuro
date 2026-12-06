// PLANTILLA: pendiente de validación de Danilo.
// Mapa: / → /pyme → /pyme/revision → /pyme/perfil ;  /banco → /banco/:id
import { Navigate, Route, Routes } from 'react-router-dom'
import { Marco } from './componentes/Marco'
import { BancoBuscar } from './pantallas/BancoBuscar'
import { BancoFicha } from './pantallas/BancoFicha'
import { hayModelo } from './datos'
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
