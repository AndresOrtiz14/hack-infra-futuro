// PLANTILLA: pendiente de validación de Danilo.
// Íconos de línea propios (sin logos de marcas: Payku, Fintoc o el SII necesitan permiso para usar
// su logo). Trazo de 1,75 en currentColor, 24×24.
import type { CodigoFuente } from '../config'

export const TRAZOS: Record<string, string[]> = {
  // SII: documento con líneas y sello
  FA: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 11h5', 'M10 14h5', 'M10 17h3'],
  // Pasarela de pago: tarjeta
  PK: ['M3 6.5h18v11H3z', 'M3 10h18', 'M6.5 14.5h4'],
  // Banco: edificio con columnas
  BANCO: ['M3 9.5 12 4l9 5.5', 'M5 10v7', 'M9.5 10v7', 'M14.5 10v7', 'M19 10v7', 'M3.5 20h17'],
  // Sistema de ventas: boleta
  VENTAS: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 11.5h6', 'M9 15h3'],
  // ERP: capas
  ERP: ['M12 4 3 8.5l9 4.5 9-4.5z', 'M3 12.5l9 4.5 9-4.5', 'M3 16.5l9 4.5 9-4.5'],
  // CMF / alertas: escudo
  CR: ['M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z'],
  KYC: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5'],
  DEC: ['M5 19h14', 'M14.5 4.5l3 3L8 17H5v-3z'],
}

export function Icono({ fuente, tam = 22 }: { fuente: CodigoFuente | string; tam?: number }) {
  const d = TRAZOS[fuente] ?? TRAZOS.DEC
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.map((x) => (
        <path key={x} d={x} />
      ))}
    </svg>
  )
}

/** Ícono dentro de un cuadrado (estilo A de los mockups: borde de 1 px). */
export function IconoFuente({ fuente, estilo = 'borde' }: { fuente: CodigoFuente | string; estilo?: 'borde' | 'negro' | 'letras' }) {
  if (estilo === 'letras') {
    const letras: Record<string, string> = { FA: 'SII', PK: 'PP', BANCO: 'BF', VENTAS: 'SV', ERP: 'ERP', CR: 'CMF' }
    return (
      <span className="icono-fuente icono-letras" aria-hidden>
        {letras[fuente] ?? '·'}
      </span>
    )
  }
  return (
    <span className={`icono-fuente ${estilo === 'negro' ? 'icono-negro' : ''}`} aria-hidden>
      <Icono fuente={fuente} />
    </span>
  )
}
