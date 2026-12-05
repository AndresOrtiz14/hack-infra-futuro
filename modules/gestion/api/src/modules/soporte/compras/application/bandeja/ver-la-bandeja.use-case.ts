import {
  BandejaDeFacturasRepository,
  DocumentoDeLaBandeja,
} from '../../domain/repositories/bandeja-de-facturas.repository';
import { NegocioDeLaCasillaPort } from '../ports/negocio-de-la-casilla.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';

export interface LaBandeja {
  /** La dirección que el negocio registra en el SII para recibir sus facturas. */
  direccion: string | null;
  /**
   * El negocio tiene su RUT anotado. Sin él la casilla no recibe nada, y la
   * pantalla tiene que decirlo antes de que alguien registre la dirección.
   */
  puedeRecibir: boolean;
  /** Lo que falta revisar, lo más nuevo primero, con tope. */
  documentos: DocumentoDeLaBandeja[];
  /** Cuántos faltan revisar en verdad, aunque se muestren menos. */
  porRevisar: number;
}

const TOPE = 300;

/** Lo que llegó a la casilla y falta revisar, y a qué dirección hay que mandarlo. */
export class VerLaBandejaUseCase {
  constructor(
    private readonly bandeja: BandejaDeFacturasRepository,
    private readonly negocios: NegocioDeLaCasillaPort,
    private readonly rutDelNegocio: RutDelNegocioPort,
  ) {}

  async execute(): Promise<LaBandeja> {
    const [direccion, rut, pendientes] = await Promise.all([
      this.negocios.direccionDelNegocio(),
      this.rutDelNegocio.rut(),
      this.bandeja.porRevisar(TOPE),
    ]);
    return { direccion, puedeRecibir: rut !== null, documentos: pendientes.documentos, porRevisar: pendientes.total };
  }
}
