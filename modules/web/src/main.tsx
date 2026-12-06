// PLANTILLA: pendiente de validación de Danilo.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { config } from './config'
import { ProveedorEstado } from './estado'
import './index.css'

document.documentElement.dataset.tema = config.tema

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorEstado>
        <App />
      </ProveedorEstado>
    </BrowserRouter>
  </StrictMode>,
)
