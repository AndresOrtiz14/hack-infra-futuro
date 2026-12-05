/**
 * Correr un pedazo de trabajo DENTRO del contexto de un negocio.
 *
 * Existe para que un barrido multi negocio (el cron que vence las pruebas)
 * pueda abrir el contexto de cada uno sin que la capa de aplicación tenga que
 * importar `TenantContext`, que vive en infraestructura. El caso de uso sabe
 * QUÉ negocios recorrer; cómo se abre el contexto es un detalle de afuera.
 *
 * Sin esto, el aviso de fin de prueba se guardaba en un negocio fantasma: el
 * handler recibía el negocio correcto por parámetro, pero el repositorio
 * estampaba el del contexto, que fuera de todo scope es el centinela.
 */
export abstract class ScopeDeTenantPort {
  abstract ejecutarEn<T>(tenantId: string, trabajo: () => Promise<T>): Promise<T>;
}
