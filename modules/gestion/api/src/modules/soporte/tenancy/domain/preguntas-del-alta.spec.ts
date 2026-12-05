import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CLAVES_MODULO } from '@shared/domain/catalogo-modulos';
import { ConfiguracionTenant } from './entities/configuracion-tenant.entity';
import { Rubro } from './value-objects/rubro.vo';
import {
  CLAVES_PREGUNTA,
  completarRespuestas,
  modulosDeLasRespuestas,
  planDeLaPregunta,
  PREGUNTAS_DEL_ALTA,
  preguntasParaElFront,
  respuestasMarcadas,
  TIPOS_DEL_ALTA,
  type RespuestasDelAlta,
} from './preguntas-del-alta';

/** Todas en No, para probar una pregunta a la vez. */
function todasEnNo(): RespuestasDelAlta {
  const respuestas = {} as RespuestasDelAlta;
  for (const clave of CLAVES_PREGUNTA) respuestas[clave] = false;
  return respuestas;
}

function pregunta(clave: string) {
  const encontrada = PREGUNTAS_DEL_ALTA.find((p) => p.clave === clave);
  if (encontrada === undefined) throw new Error(`no existe la pregunta ${clave}`);
  return encontrada;
}

describe('Las preguntas del alta', () => {
  it('cada pregunta enciende módulos que existen en el catálogo', () => {
    for (const p of PREGUNTAS_DEL_ALTA) {
      for (const clave of p.modulos) expect(CLAVES_MODULO).toContain(clave);
    }
  });

  it('lo que enciende cada pregunta es lo que aprobó el dueño, con el plan de la tabla', () => {
    const tabla: Record<string, [string[], string]> = {
      emite: [['fiscal', 'notas_credito'], 'inicio'],
      stock: [['inventario'], 'inicio'],
      vencimientos: [['vencimientos'], 'inicio'],
      caja: [['tesoreria'], 'inicio'],
      fiado: [['clientes', 'cuenta_corriente'], 'inicio'],
      facturaANegocios: [['clientes'], 'inicio'],
      gastos: [['gastos'], 'inicio'],
      contador: [['libro_iva'], 'inicio'],
      promociones: [['promociones'], 'inicio'],
      recargas: [['servicios_terceros'], 'inicio'],
      envases: [['envases_retornables'], 'inicio'],
      produce: [['produccion', 'recetas'], 'inicio'],
      encargos: [['encargos'], 'inicio'],
      pedidos: [['pedidos'], 'inicio'],
      guias: [['remitos'], 'inicio'],
      variosLocales: [['traspasos'], 'inicio'],
    };
    expect(PREGUNTAS_DEL_ALTA.map((p) => p.clave)).toEqual(Object.keys(tabla));
    for (const [clave, [modulos, plan]] of Object.entries(tabla)) {
      expect([...pregunta(clave).modulos]).toEqual(modulos);
      expect(planDeLaPregunta(pregunta(clave))).toBe(plan);
    }
  });

  it('lo que deja marcado cada tipo de negocio es la tabla del dueño', () => {
    // S = Sí, N = No, - = no se pregunta. En el orden de CLAVES_PREGUNTA.
    const tabla: Record<string, string> = {
      almacen: 'SSSSSNSSSN--NNNN',
      botilleria: 'SSNSNNSSSNS--SNN',
      panaderia: 'SSNSNSSSNN-SSSSN',
      distribuidora: 'SSSSSSSSNNS--SSN',
      otro: 'SNNSNNSSNNNNNNNN',
    };
    for (const [tipo, fila] of Object.entries(tabla)) {
      const marcadas = TIPOS_DEL_ALTA[tipo as keyof typeof TIPOS_DEL_ALTA].marcadas;
      const escrita = CLAVES_PREGUNTA.map((c) => (marcadas[c] === null ? '-' : marcadas[c] ? 'S' : 'N')).join('');
      expect(`${tipo} ${escrita}`).toBe(`${tipo} ${fila}`);
    }
  });

  it('"Otro" se guarda como almacén', () => {
    expect(TIPOS_DEL_ALTA.otro.rubro).toBe('almacen');
  });

  describe('completar lo que llegó', () => {
    it('lo que falta sale de lo marcado del rubro, y lo que no se pregunta queda en No', () => {
      const respuestas = completarRespuestas('botilleria', { fiado: true });
      expect(respuestas.fiado).toBe(true);
      expect(respuestas.envases).toBe(true); // marcado en la botillería
      expect(respuestas.produce).toBe(false); // no se le pregunta
    });

    it('descarta claves que no existen y valores que no son Sí ni No', () => {
      const respuestas = completarRespuestas('almacen', { inventada: true, fiado: 'si', caja: false });
      expect(respuestas).not.toHaveProperty('inventada');
      expect(respuestas.fiado).toBe(true); // el "si" no vale: queda lo marcado
      expect(respuestas.caja).toBe(false);
    });

    it('sin stock no hay vencimientos, diga lo que diga', () => {
      expect(completarRespuestas('almacen', { stock: false, vencimientos: true }).vencimientos).toBe(false);
    });

    it('algo que no es un objeto cuenta como no haber contestado', () => {
      expect(completarRespuestas('almacen', ['fiado'])).toEqual(respuestasMarcadas('almacen'));
      expect(completarRespuestas('almacen', 'fiado')).toEqual(respuestasMarcadas('almacen'));
    });
  });

  describe('los módulos que encienden', () => {
    it('con todo en No vienen Ventas, Resumen, Configuración, Reportes y la Bitácora', () => {
      expect(modulosDeLasRespuestas(todasEnNo(), 'inicio').sort()).toEqual(
        ['auditoria', 'config', 'dashboard', 'reportes', 'ventas'],
      );
    });

    it('lo que contestó con Sí se enciende: todo viene en el plan único', () => {
      const respuestas = { ...todasEnNo(), promociones: true, produce: true, variosLocales: true };
      expect(modulosDeLasRespuestas(respuestas, 'inicio')).toEqual(
        expect.arrayContaining(['promociones', 'produccion', 'recetas', 'traspasos', 'inventario']),
      );
    });

    it('los pedidos son de un cliente: encienden los Clientes', () => {
      const respuestas = { ...todasEnNo(), pedidos: true };
      expect(modulosDeLasRespuestas(respuestas, 'inicio')).toEqual(expect.arrayContaining(['pedidos', 'clientes']));
    });

    it('emitir enciende las notas al tiro, pero la emisión espera el certificado y los folios', () => {
      const modulos = modulosDeLasRespuestas({ ...todasEnNo(), emite: true }, 'inicio');
      expect(modulos).toContain('notas_credito');
      expect(modulos).not.toContain('fiscal');
    });

    it('decir que no emite no enciende ni las notas', () => {
      expect(modulosDeLasRespuestas(todasEnNo(), 'inicio')).not.toContain('notas_credito');
    });
  });

  it('lo que se le manda al front nombra cada módulo con su nombre y su plan', () => {
    const paraElFront = preguntasParaElFront();
    expect(paraElFront.preguntas).toHaveLength(PREGUNTAS_DEL_ALTA.length);
    expect(paraElFront.tipos.map((t) => t.codigo)).toEqual(['almacen', 'botilleria', 'panaderia', 'distribuidora', 'otro']);
    expect(paraElFront.tipos.find((t) => t.codigo === 'almacen')?.noSePregunta).toEqual(['envases', 'produce']);
    expect(paraElFront.modulos.cuenta_corriente).toEqual({ nombre: 'Fiado', planMinimo: 'inicio', requiere: ['clientes'] });
    expect(paraElFront.modulos.vencimientos.planMinimo).toBe('inicio');
    // Las dependencias también, para poder decir que se encienden solas.
    expect(paraElFront.modulos.clientes.nombre).toBe('Clientes');
    expect(paraElFront.preguntas.find((p) => p.clave === 'variosLocales')?.opciones).toEqual({ si: 'Más de uno', no: 'Uno' });
  });
});

describe('El negocio nace con lo que contestó', () => {
  const crear = (rubro: Rubro, plan: string, respuestas?: unknown) =>
    ConfiguracionTenant.crear(UniqueEntityId.crear(), rubro, plan, respuestas);

  it('una botillería que fía nace con el fiado, aunque su rubro no lo marque', () => {
    const config = crear(Rubro.BOTILLERIA, 'inicio', { ...respuestasMarcadas('botilleria'), fiado: true });
    expect(config.modulosActivos).toEqual(expect.arrayContaining(['clientes', 'cuenta_corriente']));
  });

  it('un almacén que no lleva caja nace sin la Caja', () => {
    const config = crear(Rubro.ALMACEN, 'inicio', { ...respuestasMarcadas('almacen'), caja: false });
    expect(config.modulosActivos).not.toContain('tesoreria');
  });

  it('guarda lo que contestó, completo', () => {
    const config = crear(Rubro.PANADERIA, 'inicio', { encargos: false });
    expect(config.respuestasDelAlta).toEqual({ ...respuestasMarcadas('panaderia'), encargos: false });
    expect(config.modulosActivos).not.toContain('encargos');
  });

  it('sin respuestas nace con las marcadas de su rubro, y no guarda nada', () => {
    const config = crear(Rubro.PANADERIA, 'inicio');
    expect(config.respuestasDelAlta).toBeNull();
    expect(config.modulosActivos.sort()).toEqual(modulosDeLasRespuestas(respuestasMarcadas('panaderia'), 'inicio').sort());
  });

  it('salir de Pro no vuelve a encender lo que el dueño apagó a mano, y conserva lo demás', () => {
    const config = crear(Rubro.ALMACEN, 'pro', { ...respuestasMarcadas('almacen'), fiado: true, promociones: true });
    expect(config.modulosActivos).toContain('cuenta_corriente');
    // Ya trabajando, apaga el Fiado.
    config.definirModulosActivos(config.modulosActivos.filter((clave) => clave !== 'cuenta_corriente'));

    config.ajustarModulosAlPlan('inicio', 'pro');

    expect(config.modulosActivos).not.toContain('cuenta_corriente');
    expect(config.modulosActivos).toContain('promociones');
  });

  it('pagar el mismo plan no le enciende nada que haya apagado', () => {
    const config = crear(Rubro.ALMACEN, 'inicio', { ...respuestasMarcadas('almacen'), promociones: true });
    config.definirModulosActivos(config.modulosActivos.filter((clave) => clave !== 'promociones'));

    config.ajustarModulosAlPlan('inicio', 'inicio');

    expect(config.modulosActivos).not.toContain('promociones');
  });

  it('cambiar de rubro deja los módulos del rubro nuevo, y se acuerda de si dijo que emite', () => {
    const config = crear(Rubro.ALMACEN, 'inicio', { ...respuestasMarcadas('almacen'), emite: false });
    config.aplicarPresetRubro(Rubro.PANADERIA, 'inicio');

    expect(config.modulosActivos).toEqual(expect.arrayContaining(['produccion', 'encargos']));
    expect(config.respuestasDelAlta).toEqual({ ...respuestasMarcadas('panaderia'), emite: false });
  });
});
