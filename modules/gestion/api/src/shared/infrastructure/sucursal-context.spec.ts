import { SucursalContext } from './sucursal-context';
import { SinSucursalActivaException } from '@shared/shared.exceptions';

const CENTRO = '11111111-1111-4111-8111-111111111111';
const NORTE = '22222222-2222-4222-8222-222222222222';

/**
 * La asimetría entre leer y escribir es lo que este contexto existe para
 * sostener, así que es lo que más se prueba: escribir exige un local concreto y
 * falla ruidoso si no lo hay; leer admite consolidado y ahí no filtra.
 *
 * El antecedente que lo justifica: `TenantContext` cae a `__default__` fuera de
 * scope, y eso terminó creando un tenant fantasma con datos reales adentro.
 */
describe('SucursalContext', () => {
  describe('operar en un local', () => {
    it('escribir devuelve el local activo', () => {
      SucursalContext.runEn(CENTRO, () => {
        expect(SucursalContext.paraEscribir()).toBe(CENTRO);
      });
    });

    it('leer filtra por ese local', () => {
      SucursalContext.runEn(CENTRO, () => {
        expect(SucursalContext.filtro()).toBe(CENTRO);
      });
    });

    it('los scopes anidados no se pisan', () => {
      SucursalContext.runEn(CENTRO, () => {
        SucursalContext.runEn(NORTE, () => {
          expect(SucursalContext.filtro()).toBe(NORTE);
        });
        expect(SucursalContext.filtro()).toBe(CENTRO);
      });
    });

    it('el scope sobrevive a un await', async () => {
      // Es todo el punto de AsyncLocalStorage: si se perdiera cruzando un
      // await, cada repositorio escribiría en el local equivocado.
      await SucursalContext.runEn(CENTRO, async () => {
        await new Promise((r) => setTimeout(r, 1));
        expect(SucursalContext.paraEscribir()).toBe(CENTRO);
      });
    });
  });

  describe('consolidado: se mira, no se opera', () => {
    it('leer NO filtra', () => {
      SucursalContext.run({ tipo: 'consolidado' }, () => {
        expect(SucursalContext.filtro()).toBeNull();
        expect(SucursalContext.esConsolidado()).toBe(true);
      });
    });

    it('escribir LANZA: una venta no sale del consolidado', () => {
      SucursalContext.run({ tipo: 'consolidado' }, () => {
        expect(() => SucursalContext.paraEscribir('vender')).toThrow(SinSucursalActivaException);
      });
    });

    it('el error dice qué se intentaba hacer', () => {
      // Un mensaje genérico obliga a leer el stack para saber qué se rompió.
      SucursalContext.run({ tipo: 'consolidado' }, () => {
        expect(() => SucursalContext.paraEscribir('descontar stock')).toThrow(/descontar stock/);
      });
    });
  });

  describe('quién puede cambiar de local', () => {
    it('el local ASIGNADO ata: no se puede elegir otro', () => {
      SucursalContext.runEn(CENTRO, () => {
        expect(SucursalContext.puedeElegirLocal()).toBe(false);
      }, true);
    });

    it('el local ELEGIDO no ata: se puede volver al consolidado', () => {
      SucursalContext.runEn(CENTRO, () => {
        expect(SucursalContext.puedeElegirLocal()).toBe(true);
      });
    });

    it('desde el consolidado siempre se puede elegir', () => {
      SucursalContext.run({ tipo: 'consolidado' }, () => {
        expect(SucursalContext.puedeElegirLocal()).toBe(true);
      });
    });
  });

  describe('fuera de todo scope', () => {
    it('escribir LANZA en vez de adivinar un local', () => {
      // Lo contrario de `TenantContext`, que cae a `__default__`. Acá no hay
      // valor razonable: escribir en el local equivocado es plata mal contada.
      expect(() => SucursalContext.paraEscribir('guardar la venta')).toThrow(
        SinSucursalActivaException,
      );
    });

    it('leer no filtra: el poller del outbox ve todos los locales', () => {
      expect(SucursalContext.filtro()).toBeNull();
      expect(SucursalContext.actual()).toBeNull();
    });

    it('no se confunde con consolidado', () => {
      // Los dos no filtran, pero solo uno es una decisión del usuario.
      expect(SucursalContext.esConsolidado()).toBe(false);
    });
  });
});
