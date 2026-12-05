import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import {
  CertificadoSubidoVencidoException,
  CertificadoVenceAntesQueElVigenteException,
} from '../../fiscal.exceptions';

const UN_DIA = 24 * 60 * 60 * 1000;

/**
 * ¿EL CERTIFICADO QUE LLEGA SIRVE PARA REEMPLAZAR AL QUE HAY?
 *
 * Uno vencido no sirve para firmar, y uno que vence antes que el vigente casi
 * siempre es el archivo viejo: antes los dos pisaban al bueno y el negocio
 * quedaba sin firmar, justo al renovar. Lo revisan las dos formas de cargarlo,
 * subiendo el archivo y escribiendo sus datos: si solo lo revisara una, la
 * otra seguía dejando pasar el viejo.
 *
 * Con un día de holgura: dos archivos del mismo trámite pueden diferir en
 * segundos, y eso no es "el viejo de Descargas". Lanza si no sirve.
 */
export function revisarQueSirveParaReemplazar(
  validoHasta: Date,
  actual: CertificadoDigital | null,
  reemplazarAunqueVenzaAntes: boolean | undefined,
  ahora: Date,
): void {
  if (validoHasta.getTime() <= ahora.getTime()) {
    throw new CertificadoSubidoVencidoException(validoHasta, actual !== null);
  }
  if (
    actual !== null &&
    validoHasta.getTime() < actual.notValidAfter.getTime() - UN_DIA &&
    reemplazarAunqueVenzaAntes !== true
  ) {
    throw new CertificadoVenceAntesQueElVigenteException(validoHasta, actual.notValidAfter);
  }
}
