// PLANTILLA: pendiente de validación de Danilo.
// Mapa: / (landing) → /pyme/entrar → /pyme/datos → /pyme → /pyme/revision → /pyme/perfil → /pyme/orientacion
// El banco (/banco/entrar → /banco → /banco/:id) está en pausa: solo existe con config.ladoBanco.
// Entrar y el onboarding van fuera del Marco (sin barra). El Marco manda ahí a quien no entró o no contó sus datos.
import { Navigate, Route, Routes } from 'react-router-dom'
import { Marco } from './componentes/Marco'
import { config } from './config'
import { BancoCartera } from './pantallas/BancoCartera'
import { BancoCliente } from './pantallas/BancoCliente'
import { BancoBuscar } from './pantallas/BancoBuscar'
import { BancoFicha } from './pantallas/BancoFicha'
import { hayModelo } from './datos'
import { BancoEntrar, PymeEntrar } from './pantallas/Entrar'
import { PymeDatos } from './pantallas/PymeDatos'
import { Estilos } from './pantallas/Estilos'
import { Landing } from './pantallas/Landing'
import { Mockups } from './pantallas/Mockups'
import { Portada } from './pantallas/Portada'
import { PymeConectar } from './pantallas/PymeConectar'
import { PymeOrientacion } from './pantallas/PymeOrientacion'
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
      {/* La landing es la portada desde el 06-12 (Danilo: "dale aplícalo"), fuera del Marco. La portada anterior queda en /portada-anterior. */}
      <Route index element={<Landing />} />
      <Route path="landing" element={<Navigate to="/" replace />} />
      {config.ladoBanco && <Route path="banco/entrar" element={<BancoEntrar />} />}
      <Route element={<Marco />}>
        <Route path="portada-anterior" element={<Portada />} />
        <Route path="pyme" element={<PymeConectar />} />
        <Route path="pyme/revision" element={<PymeRevision />} />
        <Route path="pyme/perfil" element={<PymePerfil />} />
        <Route path="pyme/orientacion" element={<PymeOrientacion />} />
        {config.ladoBanco && <Route path="banco" element={<BancoBuscar />} />}
        {config.ladoBanco && <Route path="banco/cartera" element={<BancoCartera />} />}
        {config.ladoBanco && <Route path="banco/cartera/:id" element={<BancoCliente />} />}
        {config.ladoBanco && <Route path="banco/:id" element={<BancoFicha />} />}
        {/* Pantallas de trabajo del equipo: solo en desarrollo, no en el sitio publicado. */}
        {import.meta.env.DEV && <Route path="mockups" element={<Mockups />} />}
        {import.meta.env.DEV && <Route path="estilos" element={<Estilos />} />}
        {/* Payku vuelve aquí después de pagar (PAYKU_URL_RETORNO): sin esta ruta caía en la portada y la pyme
            repetía el formulario y el primer análisis (Danilo, 06-12). La orientación ya muestra lo pagado. */}
        <Route path="pago-listo" element={<Navigate to="/pyme/orientacion" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
