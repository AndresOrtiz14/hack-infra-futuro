# Módulo: gestion

Claude Code carga este archivo cuando trabajas dentro de esta carpeta. Es lo que los demás leen para usar la gestión sin abrir su código.

- **Dueño**: Danilo
- **Qué hace** (1 frase): la gestión completa de la pyme (ventas, boleta y factura con el SII, caja, fiado, stock, compras, reportes); es HiGestio reciclado entero, con su adaptador fiscal (D-009).
- **Origen**: `HiGestioSaaS/higestio-backend` main `1921981c` → `api/` y `HiGestioSaaS/higestio-frontend` main `2d82d8c` → `web/`, copiados sin historial, sin `docs/` ni `.github/`.
- **Estado**: real, corre en local con un negocio demo; la boleta electrónica va en modo simulado (no se envía nada al SII).

## Lo que expone
Una API HTTP en `http://localhost:3220/api` (Swagger en `/docs`). Lo que más usa la capa de la plata:

| Ruta | Para qué |
|---|---|
| `POST /api/auth/login` | Sesión (cabecera `X-Tenant` con el id del negocio) |
| `GET /api/tenants/por-subdominio/:sub` | Id del negocio a partir de su subdominio |
| `/api/clientes` | Clientes con RUT, contacto y `topeFiado` |
| `GET /api/cuentas-corrientes/deudores`, `/api/cuentas-corrientes/:clienteId` | El fiado: quién debe y los movimientos de su cuenta corriente |
| `/api/cobros`, `/api/cierre-caja`, `/api/cuentas` | Tesorería: cobros, caja y cierres, cuentas bancarias |
| `/api/ventas`, `/api/mostrador` | Ventas: boleta, factura, interno; lo emitido no se toca |

Los eventos de dominio salen por la tabla `outbox_events` (venta emitida, cobro registrado, venta fiada sin permiso…). Los tipos que cruzan módulos se describen en `shared/CONTRATOS.md`.

## Correrlo
```bash
cd modules/gestion/api
docker compose -p hack up -d postgres   # hack-postgres en el puerto 5434, aparte del de HiGestio (5433)
./scripts/bases-hackaton.sh             # crea también la base de fidelizacion
cp .env.example .env                    # cambiar 5433 por 5434 y poner secretos JWT propios
npm ci && npm run migration:run && npm start
npm run semillar:demo                   # negocio demo: empresa, usuario y clave en scripts/semillar-demo.ts
cd ../web && npm ci && npm run dev -- --port 5175   # manda /api al 3220 solo
```

## Depende de
- Módulos: ninguno. Lo usan `plata` (por crear) y `fidelizacion`.
- Sistemas externos, todos opcionales en local: SII (`FISCAL_MODO=simulado`), Flow (`PASARELA_MODO=simulada`), Resend, Mercado Pago Point y TUU.

## Mock
- `FISCAL_MODO=simulado` firma y "envía" boletas sin hablar con el SII; `FISCAL_SIMULADOR_VEREDICTO` elige si el SII las acepta.
- Para emitir boletas desde la web hay que completar Configuración → SII (datos fiscales, certificado, folios); para vender no hace falta (sale comprobante interno).
- Pruebas del adaptador fiscal contra una base aparte:
  `DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5434/gestio_test_1 npx jest --config test/jest-e2e.config.js --runInBand test/emision-guiada.e2e-spec.ts`

## Reglas locales
- Las de `api/CLAUDE.md` siguen valiendo: no tocar `src/modules/core/fiscal/` ni `src/modules/core/ventas/`. La capa nueva les habla por la API y por los eventos.
- Lo nuevo de la hackatón va en su propio módulo, no dentro de `api/src`.
