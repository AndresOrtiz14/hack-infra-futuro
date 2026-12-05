/**
 * QUIÉN PUEDE LLEVAR EL PEDIDO.
 *
 * Al despachar hay que elegir a la persona que sale con la mercadería, y esa
 * lista la tiene identidad. El que atiende el mostrador no es administrador:
 * `GET /usuarios` está cerrado al dueño (bien cerrado, ahí van correos y
 * permisos), así que la lista le llegaba vacía y no podía despachar nada.
 *
 * Por eso este puerto devuelve LO MÍNIMO —el id y el nombre de la gente
 * activa—, que es lo único que la pantalla de Pedidos necesita.
 */
export interface RepartidorPosible {
  id: string;
  nombre: string;
}

export abstract class RepartidoresPort {
  abstract activos(): Promise<RepartidorPosible[]>;
}
