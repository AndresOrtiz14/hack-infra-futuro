// Prueba privada con una empresa real (la de prueba de Fapro y HiGestio), solo en el Mac de Danilo.
// Danilo lo autorizó el 06-12: lee Fapro y la API de HiGestio en solo lectura, no queda en el respaldo
// ni en la demo, y el pedido de crédito es inventado. Aquí no hay datos reales: el RUT y el subdominio
// salen del .env de los adaptadores (FAPRO_RUT_PRUEBA, HIGESTIO_SUBDOMINIO_PRUEBA).
// Se prende con `npm run privado`: Fapro, HiGestio y Croma en modo real; Payku y Fintoc en su modo de prueba;
// Claude nunca en real (lo de la empresa real no va a Anthropic: el guion sale de la plantilla).
import { casoDemo } from './caso-demo.ts';
import type { CasoPyme } from './caso-demo.ts';

// En Dokploy (DESPLIEGUE=dokploy, lo pone el Dockerfile) nunca hay prueba privada, aunque alguien ponga CASO=privado.
export const modoPrivado = (): boolean => process.env.CASO === 'privado' && !process.env.DESPLIEGUE;

export function casoPrivado(): CasoPyme {
  const rut = process.env.FAPRO_RUT_PRUEBA;
  if (!rut) throw new Error('Falta FAPRO_RUT_PRUEBA en ../senales/.env para la prueba privada.');
  return {
    rut,
    empresa: process.env.CASO_EMPRESA ?? 'Empresa real de prueba',
    nombre: process.env.CASO_NOMBRE ?? 'Prueba',
    // Persona natural con giro: entra con su propio RUT.
    quienEntra: rut,
    correo: 'prueba@example.com',
    // Inventado: lo que diría que vende al mes.
    declaradoMes: Number(process.env.CASO_DECLARADO_MES) || 6_000_000,
    // Inventado.
    pedido: { monto: 5_000_000, plazoMeses: 18, para: 'renovar las vitrinas refrigeradas', destino: 'inversion', cotizacion: false },
    hoy: process.env.HOY_DEMO ?? new Date().toISOString().slice(0, 10),
    valorUf: Number(process.env.VALOR_UF) || 39_500,
    ...(process.env.HIGESTIO_SUBDOMINIO_PRUEBA ? { subdominioHigestio: process.env.HIGESTIO_SUBDOMINIO_PRUEBA } : {}),
    // Pasa por el analista, como la panadería (pedido de Danilo del 06-12: usar todas las APIs que andan).
    // Sin banco de Fintoc: sus movimientos de prueba son ficticios y se cruzarían con ventas reales.
    analista: { slug: 'privado', rubro: 'minimarket' },
  };
}

/** La pyme con que se abre cada sesión: la panadería ficticia, o la empresa real en la prueba privada. */
export const casoActivo = (): CasoPyme => (modoPrivado() ? casoPrivado() : casoDemo());
