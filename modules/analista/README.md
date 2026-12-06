# El analista

Domingo 6 de diciembre, 05:30. Es la pieza entre los datos de la pyme y el agente de voz. Danilo la pidió así: la entrevista es personalizada en torno a lo que hace ruido, y si todo calza no se pide nada.

## Qué hace, paso a paso

1. **Junta los datos.** Los adaptadores (`../senales/`) arman el expediente con el SII (Fapro), Payku, el banco (Fintoc), Croma y el sistema de ventas (HiGestio).
2. **Califica.** Corre el modelo de riesgo de Marco (`modules/riesgo` del repo del equipo, en Python). No toca su carpeta.
3. **Audita que todo cuadre** (`src/auditoria.ts`, solo código). Fuente contra fuente:
   - el sistema de ventas contra el SII, mes a mes;
   - la tarjeta del sistema contra Payku;
   - el efectivo del sistema contra los depósitos del banco;
   - lo cobrado por Payku contra lo que abonó en el banco;
   - lo declarado contra el SII;
   - que los socios sumen 100 %;
   - que quien entra sea representante.

   Lo que no cuadra pasa a ser una duda con los meses que fallan.
4. **Decide qué hace ruido.** Lo decide el código (`src/ruido.ts` y la auditoría), nunca Claude. Entran:
   - las dudas abiertas del modelo (disparadores T1 a T13). No entran la compuerta G1 de una persona natural que entra con su propio RUT, ni un área sin datos para puntuarla ("cobertura", desde el modelo 0.5.1): no son cosas que la pyme aclare conversando;
   - tres reglas nuestras que el modelo todavía no tiene: lo declarado contra el SII (más de 15 % de diferencia), una sanción de la CMF a la empresa, su representante o un socio, y una inversión sin cotización.
5. **Sin ruido,** el informe queda listo, sin entrevista ni documentos. No se llama a Claude.
6. **Con ruido,** Claude escribe el informe y el guion de la entrevista en torno a eso (`src/redactar.ts`). El código revisa lo que vuelve:
   - cada duda tiene que estar, y no puede haber otras;
   - no puede aparecer una cifra que no venga en los datos (entiende millones, mil y por ciento).

   Lo que no pasa la revisión se reemplaza por la plantilla, que escribe el código y se puede leer en voz alta.
7. **El agente de voz** conversa con el guion y marca lo que falta subir. Lo conecta la sesión del agente (`../entrevista/`).
8. **`cerrarEntrevista`** saca la segunda calificación:
   - las dudas del modelo vuelven a él (validada pasa a `dato_aportado` y recalcula con los datos del documento);
   - las de nuestras reglas solo cambian de estado;
   - lo abierto que se cierra con un documento queda en `pendientes`;
   - se vuelve a auditar. El informe queda **listo** solo si todo cuadra o quedó aclarado, no quedan dudas abiertas y no falta nada por subir. Si no, `motivos` dice por qué en simple.

## Cómo se usa

```bash
npm install                                    # @anthropic-ai/sdk y zod, nada más
MODO_CLAUDE=grabado npm run analizar           # la panadería con lo grabado; sin Claude
MODO_CLAUDE=real GRABAR=1 npm run analizar     # con Claude, y guarda lo que escribe para la demo
npm run analizar -- --resultados archivo.json  # además, cierra la entrevista
npm run probar                                 # 12 pruebas, sin red y sin gastar en Claude
npm run tipos                                  # tsc
```

```ts
import { analizar, cerrarEntrevista } from './src/index.ts';

const r = await analizar('76.543.210-K', {
  razonSocial: 'Panadería Los Aromos SpA', slug: 'panaderia-los-aromos', contacto: 'Carla', subdominioHigestio: 'panaderialosaromos',
  declarado: { montoSolicitado: 15_000_000, plazoMeses: 24, destinoFondos: 'inversion', rubro: 'panaderia', ventasMes: 8_000_000, cotizacion: false },
});
r.analisis.requiereEntrevista  // false: todo calza, no se pide nada
r.analisis.guion               // { apertura, dudas, cierre }: cada duda con qué no calza, con qué se cierra y cómo preguntarlo
const fin = await cerrarEntrevista(r, [{ id: 'T10', estado: 'explicada', resumen: 'lo que dijo' } /* … */]);
```

**Claude.** Usa `claude-opus-5-5` con salida estructurada y con `fallbacks: 'default'`: si el modelo se niega por error, la API reintenta con otro.
- **Credenciales:** corre `ant auth login`, o pon `ANTHROPIC_API_KEY` en `analista/.env`.
- **Al 06-12 no había ninguna en el Mac,** así que el guion sale de la plantilla. Si Claude Code avisa que su `/login` vence, renuévalo antes de correr con la key.

## La panadería al 06-12

Con el modelo 0.5.1 (b3b57b8, con el arreglo 8dcc621), 62,9 de 100, tramo medio, amarillo. Con el 0.4.0 daba 63,3. La cifra cambia con cada versión del modelo: `npm run analizar` da la de hoy. **La auditoría cuadra en los 7 controles.** Por ejemplo, en 12 meses:
- el sistema de ventas y el SII dan 94,7 M;
- la tarjeta y Payku, 66,0 M;
- el efectivo es 28,8 M y los depósitos en el banco, 28,7 M;
- Payku abonó el 96,5 % de lo cobrado, después de su comisión.

Hacen ruido cuatro cosas:

| Duda | De dónde | Qué no calza | Se cierra con |
|---|---|---|---|
| T10 | Modelo | Le quedan 0,39 M libres al mes y la cuota sería 0,79 M | Un respaldo de los ingresos nuevos |
| T5 | Modelo | Diciembre y septiembre, más altos que un mes normal | Cartola o libro de ventas |
| Sanción del socio | Regla | Inversiones Del Sur Ltda. aparece en una sanción de la CMF | Los representantes del SII, sin documento |
| Cotización | Regla | Pide 15 M para una inversión sin cotización | La cotización |

- **Lo que ya no pregunta:** la duda de ventas del guion (declara 8 M y Payku dice 5,5 M). El SII, HiGestio y el banco la explican entre sí.
- **Después de la entrevista:** con T10 y T5 explicadas, la sanción validada y la cotización abierta, sale 65,6, tramo medio, verde (desde el arreglo 8dcc621 del modelo). Con el 0.4.0 daba 65,0, verde. La auditoría final dice "todavía no está listo": queda una duda abierta y falta subir un documento.
- **El filtro de Marco pasa igual,** porque la cotización es regla nuestra y su modelo no la mira.
