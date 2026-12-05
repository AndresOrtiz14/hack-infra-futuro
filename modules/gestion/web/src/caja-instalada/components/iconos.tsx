/**
 * Los íconos de la caja instalada, los mismos trazos del diseño elegido
 * (`mockups-caja/caja.py`). Línea fina, del color del texto que los rodea.
 */
const TRAZOS = {
  buscar: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  quitar: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  menos: <path d="M6 12h12" />,
  mas: <path d="M12 6v12M6 12h12" />,
  imprimir: (
    <>
      <path d="M7 9V4h10v5" />
      <rect x="4" y="9" width="16" height="8" rx="2" />
      <path d="M7 14h10v6H7z" />
    </>
  ),
  sinnube: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18.5z" />
      <path d="M4 4l16 16" />
    </>
  ),
  // La nube sola: la venta que espera subir (H del diseño).
  nube: <path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18.5z" />,
  persona: (
    <>
      <circle cx="12" cy="8.2" r="3.4" />
      <path d="M5.5 19.8a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  bajar: (
    <>
      <path d="M12 4v11" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  borrar: (
    <>
      <path d="M21 6H9l-6 6 6 6h12z" />
      <path d="m12.5 9.5 5 5M17.5 9.5l-5 5" />
    </>
  ),
  // Pantalla completa: las cuatro esquinas hacia afuera para entrar, hacia adentro para salir.
  agrandar: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  achicar: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />,
  // Cerrar la sesión: la puerta y la flecha hacia afuera.
  salir: (
    <>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 16l-4-4 4-4" />
      <path d="M6 12h10" />
    </>
  ),
  // Las promociones: la etiqueta de precio.
  etiqueta: (
    <>
      <path d="M3.5 12.6V4.6a1.1 1.1 0 0 1 1.1-1.1h8a1.1 1.1 0 0 1 .78.32l7.4 7.4a1.1 1.1 0 0 1 0 1.56l-7.9 7.9a1.1 1.1 0 0 1-1.56 0l-7.5-7.5a1.1 1.1 0 0 1-.32-.78z" />
      <circle cx="8.2" cy="8.2" r="1.5" />
    </>
  ),
  // El modo nocturno: la luna para oscurecer, el sol para volver.
  luna: <path d="M20 14.2A8 8 0 0 1 9.8 4a8 8 0 1 0 10.2 10.2z" />,
  sol: (
    <>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  maquina: (
    <>
      <rect x="6" y="2.5" width="12" height="19" rx="2" />
      <path d="M9 6.5h6v4H9z" />
      <path d="M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h.01M15 17h.01" />
    </>
  ),
} as const

export type NombreDeIcono = keyof typeof TRAZOS

export function Icono({ nombre, tam = 18, className = '' }: { nombre: NombreDeIcono; tam?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={tam}
      height={tam}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
    >
      {TRAZOS[nombre]}
    </svg>
  )
}

/** El logo de verdad: el cuadrado degradado con "hi" y "gestio" al lado. */
/**
 * El logo de la cabecera. Alinea por la línea base: "gestio" y el nombre del
 * negocio que va al lado quedan sobre la misma línea, aunque sean de distinto
 * tamaño; el ícono "hi" se centra aparte (15-11-2026).
 */
export function Logo() {
  return (
    <div className="flex items-baseline gap-2">
      <span className="grid h-7 w-7 self-center place-items-center rounded-lg bg-[linear-gradient(135deg,#00d4ff_0%,#0070f3_100%)] text-sm font-bold leading-none tracking-[-0.03em] text-white">
        hi
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-tinta">gestio</span>
    </div>
  )
}

/** La tecla del atajo dentro de un botón oscuro: "F12", "Enter". */
export function TeclaDelAtajo({ children }: { children: string }) {
  return (
    <span className="rounded-[5px] bg-white/20 px-1.5 py-0.5 font-mono text-xs font-medium text-white">{children}</span>
  )
}
