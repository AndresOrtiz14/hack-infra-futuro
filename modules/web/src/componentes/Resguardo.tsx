// PLANTILLA: pendiente de validación de Danilo.
// Si una pantalla falla, se muestra esto en vez de una página en blanco frente al jurado.
import { Component, type ReactNode } from 'react'

export class Resguardo extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('[apta] pantalla con error:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="tarjeta" role="alert">
        <h2 style={{ fontSize: 'var(--text-xl)' }}>Algo no cargó en esta pantalla</h2>
        <p className="nota">{this.state.error.message}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <button className="btn btn-primario" onClick={() => window.location.reload()}>Volver a intentar</button>
          <a className="btn btn-secundario" href="/">Ir al inicio</a>
        </div>
      </div>
    )
  }
}
