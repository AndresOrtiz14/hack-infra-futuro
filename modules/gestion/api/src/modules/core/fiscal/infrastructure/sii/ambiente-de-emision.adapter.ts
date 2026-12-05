import { Injectable } from '@nestjs/common';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { SimpleApiConfig } from './simple-api.config';

/**
 * Resuelve el ambiente mirando cómo está configurada la plataforma.
 *
 * SIN SERVICIO CONTRATADO, ES CERTIFICACIÓN. Cuando `FISCAL_MODO` no es
 * `simpleapi` el módulo fiscal corre entero simulado: no sale nada a la red y
 * los folios los inventa un simulador. Llamar a eso "producción" sería mentir
 * en la única columna que existe para no confundir lo de mentira con lo de
 * verdad.
 *
 * Y así, además, `SIMPLEAPI_AMBIENTE` solo se exige cuando de verdad hace
 * falta: en modo simulado no está puesta y pedirla haría fallar el arranque de
 * cualquier instalación que todavía no emite.
 */
@Injectable()
export class AmbienteDeEmisionAdapter extends AmbienteDeEmisionPort {
  constructor(private readonly config: SimpleApiConfig) {
    super();
  }

  actual(): AmbienteSii {
    if (process.env.FISCAL_MODO === 'simpleapi') {
      return AmbienteSii.desdeCodigo(this.config.ambiente);
    }
    if (process.env.FISCAL_MODO === 'propio') {
      // El canal propio habla directo con el SII, así que el ambiente es
      // nuestro: `SII_AMBIENTE=1` es producción y CUALQUIER otra cosa —
      // incluida la variable ausente — es certificación. El default seguro
      // apunta a maullin: un documento de prueba en producción es un problema
      // tributario, uno de producción en certificación es solo un reintento.
      return process.env.SII_AMBIENTE === '1' ? AmbienteSii.PRODUCCION : AmbienteSii.CERTIFICACION;
    }
    return AmbienteSii.CERTIFICACION;
  }
}
