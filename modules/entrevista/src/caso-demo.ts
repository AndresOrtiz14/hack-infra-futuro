// La pyme de la demo y lo que declaró en la pantalla "Tu pedido". Todo ficticio (regla de Payku).
// La empresa real de la prueba privada (HiGestio y Fapro) nunca va aquí.
import type { Declarado } from './caso-real.ts';

export interface Pedido {
  /** Pesos que pide. */
  monto: number;
  plazoMeses: number;
  /** Para qué es la plata, como lo dijo la pyme. */
  para: string;
  /** `inversion` (máquinas, local) o `capital_de_trabajo`. Ordena los financistas. */
  destino: 'inversion' | 'capital_de_trabajo';
  /** ¿Subió la cotización? Sin ella, el uso de la plata queda como duda. */
  cotizacion: boolean;
}

export interface CasoPyme {
  rut: string;
  empresa: string;
  /** Cómo la saluda el agente. */
  nombre: string;
  /** RUT de quien entró con ClaveÚnica (simulada). */
  quienEntra: string;
  correo: string;
  /** Lo que declaró que vende al mes, con IVA. */
  declaradoMes: number;
  pedido: Pedido;
  /** Fecha fija para que los 12 meses calcen con lo grabado (dic-25 a nov-26). */
  hoy: string;
  /** Valor de la UF de referencia, para las ventas anuales en UF del checklist. */
  valorUf: number;
  /** Subdominio en HiGestio, si la pyme lo conectó. */
  subdominioHigestio?: string;
  /**
   * Si está, las dudas salen del analista (../analista): el modelo de riesgo y nuestras reglas deciden qué hace
   * ruido y el guion se arma en torno a eso. Sin él (la prueba privada), salen del cruce de dudas.ts.
   */
  analista?: { slug: string; rubro: string };
  /**
   * Una empresa real que entró por el onboarding (caso-real.ts): lo que declaró y lo que conectó. Sin esto, es
   * la panadería ficticia o la prueba privada.
   */
  real?: {
    declarado: Declarado;
    /** El SII vía Fapro: la empresa está en la cartera, se probó que es suya y Fapro ya bajó sus datos. */
    fapro: boolean;
    /** RUT que se vinculó con su Clave SII en esta sesión y espera la primera descarga de Fapro. */
    faproVinculando: string | null;
    /** Lo que mostró la conexión con Fapro: se repite si el front vuelve a preguntar. */
    faproResumen: { empresa: string; meses: number; ventasMes: number } | null;
    /** Qué versión de los términos de la conexión con el SII aceptó, y cuándo. */
    terminosSii: { version: string; aceptadoEn: string } | null;
    higestio: { subdominio: string; negocio: string; rut: string | null } | null;
  };
}

export function casoDemo(): CasoPyme {
  return {
    rut: '76.543.210-K',
    empresa: 'Panadería Los Aromos SpA',
    nombre: 'Carla',
    quienEntra: '11.111.111-1',
    correo: 'carla@example.com',
    declaradoMes: 8_000_000,
    pedido: { monto: 15_000_000, plazoMeses: 24, para: 'un segundo horno industrial', destino: 'inversion', cotizacion: false },
    hoy: process.env.HOY_DEMO ?? '2026-12-06',
    valorUf: Number(process.env.VALOR_UF) || 39_500,
    subdominioHigestio: process.env.HIGESTIO_SUBDOMINIO_DEMO ?? 'panaderialosaromos',
    analista: { slug: 'panaderia-los-aromos', rubro: 'panaderia' },
  };
}
