import { Injectable } from '@nestjs/common';
import { ProveedorFoliosPort, CafSolicitado } from '../../domain/ports/proveedor-folios.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

/**
 * EN EMISIÓN PROPIA NO HAY A QUIÉN PEDIRLE FOLIOS.
 *
 * Los folios los entrega el SII en un archivo CAF que el negocio descarga de
 * su sitio y sube en Configuración, pestaña SII (`CargarCafManualUseCase`). Este
 * adapter existe para que el modo `propio` NO caiga al simulador: el simulador
 * inventa folios, y un folio inventado en emisión real es un documento que el
 * SII no reconoce — se descubre semanas después, con el documento ya entregado.
 *
 * Fallar acá, ruidoso y con el paso siguiente en el mensaje, es la única
 * respuesta correcta.
 */
@Injectable()
export class FoliosManualesAdapter implements ProveedorFoliosPort {
  async solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado> {
    throw new Error(
      `En emisión propia los folios no se piden desde acá: descarga el archivo de folios de ${tipoDte.descripcion()} ` +
        'desde el sitio del SII y súbelo en Configuración, pestaña SII.',
    );
  }
}
