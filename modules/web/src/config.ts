// PLANTILLA: pendiente de validación de Danilo.
// Lo que depende de las 7 preguntas abiertas de docs/financiamiento/flujo-de-inicio-a-fin.md.
// No lo decide la interfaz: cuando el equipo cierre una pregunta, se cambia aquí y nada más.

export type CodigoFuente = 'FA' | 'PK' | 'BANCO' | 'VENTAS' | 'ERP' | 'CR' | 'KYC' | 'DEC' | 'CALC'

export const config = {
  /** P1 · ¿La entrevista es solo cuando algo no calza o falta (true) o para todas (false)? */
  entrevistaSoloConDudas: true,
  /** P2 · Aclarar dudas con el agente es gratis: entra solo si los documentos no cuadran. Lo pagado es la
   *  orientación sobre la documentación financiera (/pyme/orientacion). Danilo, 06-12. */
  /** El lado del banco (/banco, compartir el perfil, pedidos de un banco) vuelve para la demo (Danilo, 06-12);
   *  estuvo en pausa mientras se terminaba lo de la pyme. Con false se esconde. Danilo, 06-12 en la tarde: se
   *  esconde el botón Banco y el envío del perfil a los bancos; el código sigue, para volver con true. */
  ladoBanco: false,
  /** P3 · ¿El banco ve la ficha sin nombre ni RUT hasta que la pyme acepta? */
  fichaAnonimaHastaAceptar: true,
  /** P6 · Fuentes que la pyme conecta, en orden. Desde el 06-12 se conectan de verdad el SII (Fapro) y el
   *  sistema de ventas (HiGestio), con "Cargar información". Payku y el banco (Fintoc) quedan opcionales. */
  fuentesDelGuion: ['FA', 'VENTAS', 'PK', 'BANCO'] as CodigoFuente[],
  fuentesOpcionales: ['PK', 'BANCO'] as CodigoFuente[],
  /** Si el servidor no responde, ¿se muestran los datos de prueba (la panadería)? Danilo, 06-12: no, la demo
   *  corre con don Claudio. Con false también se esconde la entrevista grabada (es de la panadería). */
  respaldoFicticio: false,
  /** P7 · ¿Puede compartir su perfil con dudas abiertas (se ven como abiertas)? */
  compartirConDudasAbiertas: true,
  /** Montos (en millones) y plazos que la pyme puede elegir. Deben calzar con scripts/generar_fixtures.py. */
  montosM: [5, 10, 15, 20, 25],
  /** Monto que se puede escribir en "Otro", en millones enteros (calza con generar_fixtures.py). */
  montoOtroM: { min: 1, max: 30 },
  plazos: [12, 24, 36],
  /** Estilo visual: 'apta' = el plano de docs/diseno (Danilo, 06-12: sin vidrio), 'neu' = neumorphism. */
  tema: 'apta' as 'neu' | 'apta',
  /** Velocidad de la entrevista grabada (1 = tiempo real). */
  velocidadEntrevista: 1,
  /** Demo rápido (Andrés, 06-12): en /pyme/datos, "Seguir" con la pregunta vacía la rellena con estos datos y
   *  avanza, para no escribir las 14 respuestas frente al jurado. Con null, "Seguir" exige la respuesta.
   *  Es el negocio de prueba `almacenlastresmarias` de modules/senales (ficticio, todo cuadra). */
  datosDeEjemplo: {
    nombre: 'Amaranta Quiroz Belmar',
    rut: '15.432.871-8',
    empresaRut: '77.910.234-3',
    empresaNombre: 'Comercial Las Tres Marias SpA',
    rubro: 'Almacén o minimarket',
    region: 'Biobío',
    desde: 2019,
    ventasMes: 8_000_000,
    medios: ['Efectivo', 'Tarjeta o link de pago', 'Transferencia'],
    registro: 'En un sistema de ventas, como HiGestio',
    paraQue: 'Capital de trabajo',
  } as {
    nombre: string; rut: string; empresaRut: string; empresaNombre: string; rubro: string; region: string; desde: number
    ventasMes: number; medios: string[]; registro: string; paraQue: string
  } | null,
}
