/**
 * Value object: sin identidad, inmutable, igualdad estructural.
 * Las subclases validan en su fábrica `crear(...)` y lanzan una
 * ErrorDeNegocio específico si el valor no es válido.
 */
export abstract class ValueObject<Props extends object> {
  protected readonly props: Readonly<Props>;

  protected constructor(props: Props) {
    this.props = Object.freeze({ ...props });
  }

  equals(otro?: ValueObject<Props> | null): boolean {
    if (otro == null) {
      return false;
    }
    if (otro.constructor !== this.constructor) {
      return false;
    }
    
    // Comparación estructural robusta en lugar de JSON.stringify
    const props1 = this.props as Record<string, any>;
    const props2 = otro.props as Record<string, any>;
    
    const keys1 = Object.keys(props1);
    const keys2 = Object.keys(props2);
    
    if (keys1.length !== keys2.length) return false;
    
    for (const key of keys1) {
      const val1 = props1[key];
      const val2 = props2[key];
      
      if (val1 instanceof ValueObject && val2 instanceof ValueObject) {
        if (!val1.equals(val2)) return false;
      } else if (val1 instanceof Date && val2 instanceof Date) {
        if (val1.getTime() !== val2.getTime()) return false;
      } else if (typeof val1 === 'object' && val1 !== null && typeof val2 === 'object' && val2 !== null) {
        // Fallback para objetos planos anidados o arrays
        if (JSON.stringify(val1) !== JSON.stringify(val2)) return false;
      } else {
        if (val1 !== val2) return false;
      }
    }
    
    return true;
  }
}
