import { ValidateBy, ValidationOptions } from 'class-validator';

/**
 * LA CANTIDAD DE UN RENGLÓN COMO LA GUARDA LA BASE Y LA RECIBE EL SII
 * (01-12-2026): al menos 0,001 y con 3 decimales como máximo. Una cantidad
 * menor a 0,0005 quedaba guardada en 0,000 y el SII botaba el sobre entero de
 * boletas. El ruido de la cuenta con decimales (0,35 × 3 = 1,0499999999999998)
 * pasa: `LineaVenta` lo redondea a 1,05. La misma regla está en
 * `LineaVenta.validarCantidad`; acá se responde antes de tocar nada.
 */
export function CantidadDelRenglon(opciones?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'cantidadDelRenglon',
      validator: {
        validate: (valor: unknown) => {
          if (typeof valor !== 'number' || !Number.isFinite(valor)) return false;
          const milesimas = Math.round(valor * 1000);
          return milesimas >= 1 && Math.abs(valor * 1000 - milesimas) <= 1e-6;
        },
        defaultMessage: () =>
          'La cantidad tiene que ser al menos 0,001 y tener 3 decimales como máximo (por ejemplo 0,250).',
      },
    },
    opciones,
  );
}
