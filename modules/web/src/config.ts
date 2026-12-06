// PLANTILLA: pendiente de validación de Danilo.
// Lo que depende de las 7 preguntas abiertas de docs/financiamiento/flujo-de-inicio-a-fin.md.
// No lo decide la interfaz: cuando el equipo cierre una pregunta, se cambia aquí y nada más.

export type CodigoFuente = 'FA' | 'PK' | 'BANCO' | 'VENTAS' | 'ERP' | 'CR' | 'KYC' | 'DEC' | 'CALC'

export const config = {
  /** P1 · ¿La entrevista es solo cuando algo no calza o falta (true) o para todas (false)? */
  entrevistaSoloConDudas: true,
  /** P2 · ¿Se muestra que aclarar dudas con el agente es pagado? */
  mostrarAgentePagado: false,
  /** P3 · ¿El banco ve la ficha sin nombre ni RUT hasta que la pyme acepta? */
  fichaAnonimaHastaAceptar: true,
  /** P6 · Fuentes que la pyme conecta, en orden. 'BANCO' (Fintoc) no está en el modelo de Marco: sus datos son de ejemplo. */
  fuentesDelGuion: ['FA', 'PK', 'BANCO', 'VENTAS', 'ERP'] as CodigoFuente[],
  /** P7 · ¿Puede compartir su perfil con dudas abiertas (se ven como abiertas)? */
  compartirConDudasAbiertas: true,
  /** Montos (en millones) y plazos que la pyme puede elegir. Deben calzar con scripts/generar_fixtures.py. */
  montosM: [5, 10, 15, 20, 25],
  /** Monto que se puede escribir en "Otro", en millones enteros (calza con generar_fixtures.py). */
  montoOtroM: { min: 1, max: 30 },
  plazos: [12, 24, 36],
  /** Estilo visual: 'neu' = neumorphism con botones glass (elegido en /estilos), 'apta' = el de docs/diseno. */
  tema: 'neu' as 'neu' | 'apta',
  /** Fondo con destellos de color detrás de toda la app (pedido por Danilo). */
  fondoDestellos: true,
  /** Velocidad de la entrevista grabada (1 = tiempo real). */
  velocidadEntrevista: 1,
}
