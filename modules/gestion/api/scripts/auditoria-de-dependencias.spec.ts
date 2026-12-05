import { EXCEPCIONES, evaluarAuditoria, Excepcion, informe } from './auditoria-de-dependencias';

/**
 * Los reportes de acá son recortes del JSON real de `npm audit` sobre este repo
 * (11-10-2026), con la misma forma: cada aviso aparece en `via` del paquete
 * vulnerable, y los paquetes que lo arrastran solo lo nombran como texto.
 */
const PROXY_ADDR = {
  severity: 'critical',
  via: [
    {
      name: 'proxy-addr',
      title: 'proxy-addr vulnerable to IP spoofing via IPv4-mapped IPv6 trust subnet',
      url: 'https://github.com/advisories/GHSA-jqcg-44mw-7w3h',
      severity: 'critical',
      range: '>=1.1.0 <2.0.8',
    },
  ],
  fixAvailable: true,
};

const NODE_FORGE = {
  severity: 'high',
  via: [
    {
      name: 'node-forge',
      title:
        'node-forge RSA PKCS#1 v1.5 signature verification accepts extra nested DigestAlgorithm elements',
      url: 'https://github.com/advisories/GHSA-86w9-cpqp-85rv',
      severity: 'high',
      range: '<=1.4.0',
    },
  ],
  fixAvailable: false,
};

const BRACES = {
  severity: 'high',
  via: [
    {
      name: 'braces',
      title:
        'braces vulnerable to stack-exhaustion denial of service through deeply nested patterns',
      url: 'https://github.com/advisories/GHSA-vfj7-8cjw-p6xm',
      severity: 'high',
      range: '<=3.0.3',
    },
  ],
  // Tal cual lo propone npm hoy: bajar tsc-alias a una versión de hace años.
  fixAvailable: { name: 'tsc-alias', version: '1.0.11', isSemVerMajor: true },
};

const MICROMATCH = {
  severity: 'high',
  via: ['braces'],
  fixAvailable: { name: 'jest', version: '30.5.2', isSemVerMajor: true },
};

const SPRINTF = {
  severity: 'moderate',
  via: [
    {
      name: 'sprintf-js',
      title: 'sprintf-js vulnerable to denial of service through unbounded precision specifiers',
      url: 'https://github.com/advisories/GHSA-hp3w-g68c-fv3c',
      severity: 'moderate',
      range: '<=1.1.3',
    },
  ],
  fixAvailable: { name: 'jest', version: '30.5.2', isSemVerMajor: true },
};

const FORGE: Excepcion = {
  aviso: 'GHSA-86w9-cpqp-85rv',
  paquete: 'node-forge',
  motivo: 'solo firmamos',
};
const LLAVES: Excepcion = {
  aviso: 'GHSA-vfj7-8cjw-p6xm',
  paquete: 'braces',
  motivo: 'solo en el build',
};

const reporte = (vulnerabilities: Record<string, unknown>) => ({
  auditReportVersion: 2,
  vulnerabilities,
});

describe('auditoría de dependencias', () => {
  it('un crítico sin excepción la rechaza, igual que `npm audit --audit-level=high`', () => {
    const r = evaluarAuditoria(reporte({ 'proxy-addr': PROXY_ADDR }), []);

    expect(r.aprobada).toBe(false);
    expect(r.bloqueantes).toEqual([
      expect.objectContaining({ paquete: 'proxy-addr', aviso: 'GHSA-jqcg-44mw-7w3h' }),
    ]);
  });

  it('los avisos exceptuados y sin arreglo no la rechazan, y quedan a la vista con su motivo', () => {
    const r = evaluarAuditoria(
      reporte({ 'node-forge': NODE_FORGE, braces: BRACES, micromatch: MICROMATCH }),
      [FORGE, LLAVES],
    );

    expect(r.aprobada).toBe(true);
    expect(r.bloqueantes).toEqual([]);
    expect(r.exceptuados.map((a) => [a.paquete, a.motivo])).toEqual([
      ['node-forge', 'solo firmamos'],
      ['braces', 'solo en el build'],
    ]);
  });

  it('una excepción no tapa los demás avisos: el crítico nuevo la rechaza igual', () => {
    const r = evaluarAuditoria(reporte({ 'node-forge': NODE_FORGE, 'proxy-addr': PROXY_ADDR }), [
      FORGE,
    ]);

    expect(r.aprobada).toBe(false);
    expect(r.bloqueantes.map((a) => a.paquete)).toEqual(['proxy-addr']);
  });

  it('un moderado no la rechaza: el umbral sigue siendo alto', () => {
    const r = evaluarAuditoria(reporte({ 'sprintf-js': SPRINTF }), []);

    expect(r.aprobada).toBe(true);
    expect(r.menores.map((a) => a.paquete)).toEqual(['sprintf-js']);
  });

  it('cuando el aviso exceptuado ya tiene arreglo, la rechaza para que se aplique', () => {
    const r = evaluarAuditoria(reporte({ 'node-forge': { ...NODE_FORGE, fixAvailable: true } }), [
      FORGE,
    ]);

    expect(r.aprobada).toBe(false);
    expect(r.conArreglo).toEqual([{ excepcion: FORGE, arreglo: 'npm audit fix' }]);
  });

  it('también cuenta como arreglo una versión mayor del mismo paquete', () => {
    const conVersionNueva = {
      ...NODE_FORGE,
      fixAvailable: { name: 'node-forge', version: '2.0.0', isSemVerMajor: true },
    };
    const r = evaluarAuditoria(reporte({ 'node-forge': conVersionNueva }), [FORGE]);

    expect(r.aprobada).toBe(false);
    expect(r.conArreglo[0].arreglo).toBe('node-forge@2.0.0 (versión mayor)');
  });

  it('no cuenta como arreglo bajar OTRO paquete, que es lo que npm propone hoy para braces', () => {
    const r = evaluarAuditoria(reporte({ braces: BRACES, micromatch: MICROMATCH }), [LLAVES]);

    expect(r.aprobada).toBe(true);
    expect(r.conArreglo).toEqual([]);
  });

  it('una excepción cuyo aviso ya no aparece la rechaza, para que se borre', () => {
    const r = evaluarAuditoria(reporte({ 'node-forge': NODE_FORGE }), [FORGE, LLAVES]);

    expect(r.aprobada).toBe(false);
    expect(r.sobrantes).toEqual([LLAVES]);
  });

  it('la excepción vale para su paquete, no para otro que tenga el mismo aviso', () => {
    const r = evaluarAuditoria(reporte({ 'node-forge': NODE_FORGE }), [
      { ...FORGE, paquete: 'otro-paquete' },
    ]);

    expect(r.aprobada).toBe(false);
    expect(r.bloqueantes.map((a) => a.paquete)).toEqual(['node-forge']);
  });

  it('si npm no entrega reporte (sin red, registro caído), falla en vez de aprobar', () => {
    const sinRed = {
      error: { code: 'ENOTFOUND', summary: 'request to https://registry.npmjs.org failed' },
    };

    expect(() => evaluarAuditoria(sinRed, [])).toThrow('registry.npmjs.org');
    expect(() => evaluarAuditoria(undefined, [])).toThrow('npm audit no entregó un reporte');
  });

  it('el informe imprime el motivo de cada excepción', () => {
    const r = evaluarAuditoria(reporte({ 'node-forge': NODE_FORGE }), [FORGE]);

    expect(informe(r).join('\n')).toContain('solo firmamos');
  });

  it('cada excepción del repo dice por qué y apunta a un aviso con su identificador', () => {
    for (const e of EXCEPCIONES) {
      expect(e.aviso).toMatch(/^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/);
      expect(e.motivo.length).toBeGreaterThan(80);
    }
  });
});
