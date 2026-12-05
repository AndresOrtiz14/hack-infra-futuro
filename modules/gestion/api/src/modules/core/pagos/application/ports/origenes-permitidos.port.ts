/**
 * A QUÉ DIRECCIONES SE PUEDE DEVOLVER AL DUEÑO.
 *
 * La vuelta de OAuth termina en una redirección, y una redirección a un origen
 * que diga el pedido es la puerta clásica para mandar a alguien a una página
 * falsa. Solo se vuelve a los orígenes que el despliegue ya acepta para hablar
 * con la API.
 */
export abstract class OrigenesPermitidosPort {
  abstract esPermitido(origen: string): boolean;
}
