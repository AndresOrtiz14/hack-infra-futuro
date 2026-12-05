import {
  CATALOGO_MODULOS,
  CLAVES_QUE_SALIERON,
  CLAVES_QUE_SE_JUNTARON,
  GRUPOS_MODULO,
  MODULOS_OFRECIDOS,
  conDependencias,
  moduloDelCatalogo,
  planAlcanza,
  sinDependientes,
  traducirClaveModulo,
  traducirClavesModulo,
} from './catalogo-modulos';

/**
 * Los módulos que encienden un ítem PROPIO en el menú lateral del front
 * (`AppLayout`). Todos los demás viven adentro de otra pantalla y tienen que
 * decir dónde.
 *
 * Está acá, escrita a mano, a propósito: el back no puede leer el menú del
 * front, y sin esta lista un módulo nuevo se agregaría sin que nadie decida si
 * abre pantalla o queda escondido. Al agregar un módulo, o entra acá o lleva
 * `dondeSeVe`.
 */
const CON_ITEM_PROPIO_EN_EL_MENU = [
  'recetas',
  'vencimientos',
  // Desde que el gate del menú se arregló, Fiado se enciende con SU módulo.
  'cuenta_corriente',
  'dashboard',
  'ventas',
  'tesoreria',
  'gastos',
  'reportes',
  'inventario',
  'clientes',
  'promociones',
  'produccion',
  'encargos',
  'pedidos',
  'servicios_terceros',
  'notas_credito',
  'remitos',
  // "Para el contador" tiene su ítem desde el 24-10-2026, cuando bajó a Inicio
  // y dejó de vivir solo adentro de Reportes.
  'libro_iva',
];

/**
 * El catálogo es la pieza que ordena todo lo demás: si sus reglas fallan, la
 * pantalla de configuración deja al negocio con módulos colgando de otros que
 * apagó, o encendiendo cosas que su plan no incluye.
 */
describe('Catálogo de módulos', () => {
  describe('el catálogo en sí', () => {
    it('son los siete grupos del día, y cada módulo está en uno', () => {
      // Decisión del dueño, 24-10-2026: la pantalla se ordena por lo que el
      // comerciante hace, no por el rubro que usaba cada módulo.
      expect(GRUPOS_MODULO).toEqual(['vender', 'cobrar', 'sii', 'comprar', 'stock', 'reparto', 'mirar']);
      for (const modulo of CATALOGO_MODULOS) {
        expect(GRUPOS_MODULO).toContain(modulo.grupo);
      }
    });

    it('los que se juntaron, juntos, con el nombre nuevo', () => {
      expect(moduloDelCatalogo('notas_credito')?.nombre).toBe('Notas de crédito y débito');
      expect(moduloDelCatalogo('pedidos')?.nombre).toBe('Pedidos y reparto');
      expect(moduloDelCatalogo('libro_iva')?.nombre).toBe('Para el contador');
      expect(moduloDelCatalogo('envases_retornables')?.nombre).toBe('Envases');
      for (const vieja of [...Object.keys(CLAVES_QUE_SE_JUNTARON), ...CLAVES_QUE_SALIERON]) {
        expect(moduloDelCatalogo(vieja)).toBeNull();
      }
    });

    it('todo el catálogo viene en el plan único, y la bitácora sin interruptor', () => {
      // Decisión del 08-11-2026: un solo plan, con todos los módulos.
      for (const modulo of CATALOGO_MODULOS) {
        expect(modulo.planMinimo).toBe('inicio');
      }
      expect(moduloDelCatalogo('auditoria')?.apagable).toBe(false);
    });

    it('no tiene claves repetidas', () => {
      const claves = CATALOGO_MODULOS.map((m) => m.clave);
      expect(new Set(claves).size).toBe(claves.length);
    });

    it('toda dependencia declarada existe', () => {
      // Una dependencia con un typo se ignoraría en silencio y el módulo
      // quedaría sin la protección que se le quiso poner.
      for (const modulo of CATALOGO_MODULOS) {
        for (const requerido of modulo.requiere) {
          expect(moduloDelCatalogo(requerido)).not.toBeNull();
        }
      }
    });

    it('el que no abre un ítem propio del menú dice dónde se ve', () => {
      // ES EL TEST QUE IMPORTA. Quince módulos viven adentro de otra pantalla:
      // el que enciende "Recetas" mira el menú, no ve nada nuevo y cree que el
      // sistema no le hizo caso. Que falle acá obliga a decidirlo al agregar el
      // módulo, que es el único momento en que alguien sabe dónde quedó.
      for (const modulo of CATALOGO_MODULOS) {
        if (CON_ITEM_PROPIO_EN_EL_MENU.includes(modulo.clave)) continue;
        expect(modulo.dondeSeVe ?? '').not.toBe('');
      }
    });

    it('el que sí abre su ítem del menú no repite dónde se ve', () => {
      // Su nombre en el catálogo YA es el del ítem del menú: agregarle un
      // "dónde se ve" sería decirle dos veces lo mismo.
      for (const clave of CON_ITEM_PROPIO_EN_EL_MENU) {
        expect(moduloDelCatalogo(clave)?.dondeSeVe).toBeUndefined();
      }
    });

    it('todo módulo del menú existe en el catálogo', () => {
      // Si no, la lista de arriba envejece en silencio y el test de "dónde se
      // ve" deja de exigir nada sobre un módulo que sí lo necesita.
      for (const clave of CON_ITEM_PROPIO_EN_EL_MENU) {
        expect(moduloDelCatalogo(clave)).not.toBeNull();
      }
    });

    it('lo que no se puede apagar no depende de nada apagable', () => {
      // Si no, el sistema podría quedar sin un módulo obligatorio por la
      // cascada de apagar otro.
      for (const modulo of CATALOGO_MODULOS.filter((m) => !m.apagable)) {
        for (const requerido of modulo.requiere) {
          expect(moduloDelCatalogo(requerido)?.apagable).toBe(false);
        }
      }
    });
  });

  describe('las claves de antes del 24-10-2026', () => {
    it('cada clave que se juntó pasa a una que existe', () => {
      for (const [vieja, deHoy] of Object.entries(CLAVES_QUE_SE_JUNTARON)) {
        expect(moduloDelCatalogo(deHoy)).not.toBeNull();
        expect(traducirClaveModulo(vieja)).toBe(deHoy);
      }
    });

    it('las que salieron se descartan', () => {
      for (const vieja of CLAVES_QUE_SALIERON) {
        expect(traducirClaveModulo(vieja)).toBeNull();
      }
      expect(traducirClavesModulo(['ventas', 'caja_completa', 'restriccion_alcohol'])).toEqual(['ventas']);
    });

    it('lo que se juntó pasa al módulo junto', () => {
      expect(traducirClaveModulo('notas_debito')).toBe('notas_credito');
      expect(traducirClaveModulo('rutas')).toBe('pedidos');
      expect(traducirClaveModulo('dashboard_avanzado')).toBe('reportes');
      expect(traducirClaveModulo('merma')).toBe('inventario');
      expect(traducirClaveModulo('precio_dia')).toBe('inventario');
    });

    it('una clave de hoy, o una que nunca existió, vuelve igual', () => {
      expect(traducirClaveModulo('ventas')).toBe('ventas');
      expect(traducirClaveModulo('modulo-inventado')).toBe('modulo-inventado');
    });

    it('una lista vieja queda sin repetidos', () => {
      expect(traducirClavesModulo(['notas_credito', 'notas_debito', 'merma', 'inventario'])).toEqual([
        'notas_credito',
        'inventario',
      ]);
    });

    it('encender con una clave vieja enciende la de hoy', () => {
      expect(conDependencias(['rutas'])).toEqual(expect.arrayContaining(['pedidos', 'ventas', 'clientes']));
    });

    it('todo lo del catálogo se ofrece: no queda nada a medio construir', () => {
      expect(MODULOS_OFRECIDOS).toHaveLength(CATALOGO_MODULOS.length);
    });
  });

  describe('el techo del plan', () => {
    it('un plan más alto alcanza para lo que pide uno más bajo', () => {
      expect(planAlcanza('pro', 'inicio')).toBe(true);
      expect(planAlcanza('pyme', 'inicio')).toBe(true);
    });

    it('un plan más bajo no alcanza', () => {
      expect(planAlcanza('inicio', 'pyme')).toBe(false);
    });

    it('un plan desconocido no habilita nada', () => {
      // Más seguro que asumir el más alto: un dato raro no puede regalar
      // funcionalidad que no se pagó.
      expect(planAlcanza('vip', 'inicio')).toBe(false);
    });
  });

  describe('encender: se completa lo que falta', () => {
    it('encender notas de crédito enciende ventas', () => {
      // Una nota de crédito es SOBRE una venta: sin ventas es una pantalla que
      // no se puede usar. En vez de rechazarlo, se completa.
      expect(conDependencias(['notas_credito'])).toContain('ventas');
    });

    it('no repite lo que ya estaba', () => {
      const resultado = conDependencias(['ventas', 'notas_credito', 'ventas']);
      expect(resultado.filter((c) => c === 'ventas')).toHaveLength(1);
    });

    it('ignora claves que no existen en vez de romper', () => {
      expect(conDependencias(['ventas', 'modulo-inventado'])).toEqual(['ventas']);
    });
  });

  describe('apagar: se cae lo que colgaba', () => {
    it('apagar ventas apaga las notas de crédito', () => {
      const activos = ['dashboard', 'ventas', 'notas_credito'];
      const sinVentas = activos.filter((c) => c !== 'ventas');

      expect(sinDependientes(sinVentas)).not.toContain('notas_credito');
    });

    it('la cascada es transitiva', () => {
      // clientes → cuenta_corriente. Apagar clientes tiene que llevarse el
      // fiado, aunque nadie lo haya pedido explícitamente.
      const activos = ['dashboard', 'cuenta_corriente'];

      expect(sinDependientes(activos)).toEqual(['dashboard']);
    });

    it('deja intacto lo que no dependía de nada apagado', () => {
      const activos = ['dashboard', 'ventas', 'clientes'];
      expect(sinDependientes(activos).sort()).toEqual(['clientes', 'dashboard', 'ventas']);
    });
  });
});
