import { ErrorDeNegocio } from '@shared/error-de-negocio';

/**
 * Base de todo lo que lanza recetas.
 *
 * Las recetas nacieron adentro del restaurant y se quedaron cuando el
 * restaurant salió de HiGestio (19-10-2026): las usa la producción de la
 * panadería y cualquier producto que se arma con otros.
 */
export abstract class ErrorDeRecetas extends ErrorDeNegocio {}

export class RecetaInvalidaException extends ErrorDeRecetas {
  readonly code = 'RECETA_INVALIDA';

  constructor(motivo: string) {
    super(motivo);
  }
}

export class UnidadesIncompatiblesException extends ErrorDeRecetas {
  readonly code = 'UNIDADES_INCOMPATIBLES';

  constructor(de: string, a: string) {
    super(
      `No se puede pasar de ${de} a ${a}: son cosas distintas. El peso se convierte con peso y el volumen con volumen.`,
    );
  }
}

export class RecetaCircularException extends ErrorDeRecetas {
  readonly code = 'RECETA_CIRCULAR';

  constructor(cadena: string[]) {
    super(
      `Esta receta se llama a sí misma dando la vuelta (${cadena.join(' lleva ')}). Saca uno de esos insumos.`,
    );
  }
}

export class ProductoDeLaRecetaNoEncontradoException extends ErrorDeRecetas {
  readonly code = 'PLATO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`Ese producto no existe en el catálogo (${id})`);
  }
}

export class UnidadDesconocidaException extends ErrorDeRecetas {
  readonly code = 'UNIDAD_DESCONOCIDA';

  constructor(de: string, a: string) {
    super(
      `No sé cuánto es "${de}" en "${a}". Escribe la cantidad de la receta en ${a}, o en una unidad que se pueda pasar a ${a} (kilos y gramos, litros y ml, unidades).`,
    );
  }
}

/** La receta no se guarda con una línea cuya unidad no se puede pasar a la del insumo. */
export class RecetaConUnidadQueNoCalzaException extends ErrorDeRecetas {
  readonly code = 'RECETA_CON_UNIDAD_QUE_NO_CALZA';

  constructor(
    readonly insumo: string,
    motivo: string,
  ) {
    super(`${insumo}: ${motivo}`);
  }
}
