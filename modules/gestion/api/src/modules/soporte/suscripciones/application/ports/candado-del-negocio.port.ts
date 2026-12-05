/**
 * TRABAJAR SOBRE LA SUSCRIPCIÓN DE UN NEGOCIO, DE A UNO Y EN SU CONTEXTO.
 *
 * Dos cosas que acá siempre van juntas:
 *
 * 1. El contexto del negocio. Lo que llega de la pasarela no trae sesión, y sin
 *    contexto los repositorios no saben de quién es la fila.
 * 2. Un candado por negocio. La vuelta de la inscripción repetida (el navegador
 *    que reenvía el formulario) o dos avisos del mismo pago al mismo tiempo
 *    podrían crear dos suscripciones en la pasarela: dos cobros al mes a la
 *    misma tarjeta. Con el candado, el segundo espera y encuentra hecho lo que
 *    hizo el primero.
 *
 * NO SE ANIDA: cada llamada toma su propio candado, así que un trabajo que
 * pide otro candado del mismo negocio adentro se esperaría a sí mismo.
 */
export abstract class CandadoDelNegocioPort {
  abstract conCandado<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T>;
}
