// PLANTILLA: pendiente de validación de Danilo.
// Portada: el problema en una línea, 3 cifras con su fuente y la entrada a cada lado.
import { useNavigate } from 'react-router-dom'
import { Contador, Logo } from '../componentes/piezas'
import { config } from '../config'

const CIFRAS = [
  { valor: 1, formato: (n: number) => `${Math.max(1, Math.round(n))} de 2`, texto: 'pymes que piden crédito se cae por llegar con la información desordenada', fuente: 'Gerente de riesgo de un banco grande, dic-2026' },
  { valor: 5, formato: (n: number) => `${Math.round(n)}×`, texto: 'más rechazo a una pyme que a una empresa grande', fuente: 'ELE-7, Min. Economía' },
  { valor: 53.7, formato: (n: number) => `${n.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`, texto: 'de los micro que necesitan crédito ni siquiera lo pide', fuente: 'EME-8 2025, vía Dipres' },
]

export function Portada() {
  const navegar = useNavigate()
  return (
    <section className="portada">
      <div className="aparecer">
        <Logo grande latir />
      </div>
      <h1 className="aparecer" style={{ ['--i' as string]: 1 }}>Tu pyme llega al banco lista para pedir crédito.</h1>
      <p className="bajada aparecer" style={{ ['--i' as string]: 2 }}>
        Juntamos tus datos reales y te decimos qué tienes en regla y qué te falta antes de pedir. Si algo no cuadra, lo aclaras gratis con un agente de voz.
      </p>
      <div className="cifras">
        {CIFRAS.map((c, i) => (
          <div key={c.fuente} className="aparecer" style={{ ['--i' as string]: 3 + i }}>
            <div className="cifra">
              <Contador valor={c.valor} formato={c.formato} ms={1100 + i * 200} />
            </div>
            <div className="cifra-txt">{c.texto}</div>
            <div className="cifra-fuente">{c.fuente}</div>
          </div>
        ))}
      </div>
      <div className="aparecer" style={{ ['--i' as string]: 6, marginTop: 32, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {config.ladoBanco ? (
          <>
            <button className="btn btn-claro" onClick={() => navegar('/pyme')}>Soy una pyme</button>
            <button className="btn btn-oscuro" onClick={() => navegar('/banco')}>Soy un banco</button>
          </>
        ) : (
          <button className="btn btn-primario" onClick={() => navegar('/pyme')}>Empezar</button>
        )}
      </div>
    </section>
  )
}
