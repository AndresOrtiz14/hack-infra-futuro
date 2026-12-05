import { randomUUID } from 'node:crypto';
import {
  DemasiadasFotosHoyException,
  ImagenDeFacturaInvalidaException,
  LectorDeFotosApagadoException,
  QrDeFotosNoExisteException,
} from '../../compras.exceptions';
import { FotosDeFacturasRepository, ImagenesDeLaFoto } from '../../domain/repositories/fotos-de-facturas.repository';
import { EnElNegocioPort } from '../ports/en-el-negocio.port';
import { LectorDeFotosPort } from '../ports/lector-de-fotos.port';
import { LeerLaFotoUseCase } from './leer-la-foto.use-case';

/** Un almacén no recibe cuarenta facturas en un día; un QR que se filtró, sí. */
export const FOTOS_POR_DIA = 40;
/** Una hoja en grises a 1.600 px pesa unos 300 KB. */
export const PESO_MAXIMO_DE_LA_IMAGEN = 1_500_000;
const UN_DIA = 24 * 60 * 60 * 1000;

/**
 * LA FOTO QUE LLEGA DESDE EL CELULAR, POR EL QR DEL NEGOCIO.
 *
 * El QR va pegado junto a la caja y no pide sesión: cualquiera del equipo saca
 * la foto cuando llega el camión. Por eso lo que trae la llave del QR es poco:
 * solo deja mandar fotos a ese negocio, con tope por día, y lo que llega queda
 * en la bandeja hasta que alguien con sesión lo revise y lo confirme. Nada
 * entra al stock ni a las deudas sin esa persona.
 *
 * Responde apenas la foto queda guardada; la lectura sigue sola y la bandeja
 * muestra "Leyendo" mientras tanto.
 */
export class RecibirFotoDeFacturaUseCase {
  constructor(
    private readonly fotos: FotosDeFacturasRepository,
    private readonly lector: LectorDeFotosPort,
    private readonly enElNegocio: EnElNegocioPort,
    private readonly leerLaFoto: LeerLaFotoUseCase,
    /** Cómo se deja corriendo la lectura. En las pruebas se espera. */
    private readonly enSegundoPlano: (trabajo: () => Promise<void>) => void = (trabajo) => {
      setImmediate(() => void trabajo().catch(() => undefined));
    },
  ) {}

  /** Para la pantalla del celular: de qué negocio es el QR, antes de abrir la cámara. */
  async deQuienEs(llave: string): Promise<{ negocio: string; encendido: boolean }> {
    const negocio = await this.fotos.negocioDeLaLlave(llave);
    if (negocio === null) throw new QrDeFotosNoExisteException();
    return { negocio: negocio.nombre, encendido: this.lector.encendido() };
  }

  async execute(llave: string, imagenes: ImagenesDeLaFoto, ahora: Date = new Date()): Promise<{ id: string }> {
    if (!this.lector.encendido()) throw new LectorDeFotosApagadoException();
    revisarImagen(imagenes.entera, 'la hoja');
    if ((imagenes.arriba === null) !== (imagenes.abajo === null)) {
      throw new ImagenDeFacturaInvalidaException('llegó una sola mitad');
    }
    if (imagenes.arriba !== null) revisarImagen(imagenes.arriba, 'la mitad de arriba');
    if (imagenes.abajo !== null) revisarImagen(imagenes.abajo, 'la mitad de abajo');

    const negocio = await this.fotos.negocioDeLaLlave(llave);
    if (negocio === null) throw new QrDeFotosNoExisteException();

    return this.enElNegocio.correr(negocio.negocioId, async () => {
      if ((await this.fotos.llegadasDesde(new Date(ahora.getTime() - UN_DIA))) >= FOTOS_POR_DIA) {
        throw new DemasiadasFotosHoyException(FOTOS_POR_DIA);
      }
      const id = randomUUID();
      await this.fotos.guardarNueva(id, imagenes, ahora);
      this.enSegundoPlano(() => this.leerLaFoto.execute(id));
      return { id };
    });
  }
}

/** Solo JPEG, que es lo que arma el celular, y con tope de peso. */
function revisarImagen(imagen: Buffer, cual: string): void {
  if (imagen.length === 0) throw new ImagenDeFacturaInvalidaException(`${cual} llegó vacía`);
  if (imagen.length > PESO_MAXIMO_DE_LA_IMAGEN) throw new ImagenDeFacturaInvalidaException(`${cual} pesa demasiado`);
  if (!(imagen[0] === 0xff && imagen[1] === 0xd8 && imagen[2] === 0xff)) {
    throw new ImagenDeFacturaInvalidaException(`${cual} no es una foto JPEG`);
  }
}
