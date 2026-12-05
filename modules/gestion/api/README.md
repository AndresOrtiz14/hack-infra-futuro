# Gestio

**SaaS de gestión para pymes chilenas** — ventas, cobros, inventario, compras y **emisión de
documentos tributarios electrónicos (DTE) ante el SII**, multi-rubro y multi-tenant.

> ### ¿Es tu primer día en el proyecto?
>
> No sigas leyendo este archivo. Andá a **[docs/EMPEZAR-ACA.md](docs/EMPEZAR-ACA.md)**:
> explica de qué se trata el negocio, el vocabulario que se usa acá y cómo dejar
> todo andando en tu máquina. Después seguís con
> [CONTRIBUTING.md](CONTRIBUTING.md) y con la guía del lado que te toque,
> [guía del backend](docs/GUIA-BACKEND.md).
>
> Lo de abajo es la ficha técnica del proyecto, no una introducción.

![node](https://img.shields.io/badge/node-%E2%89%A522-informational)
![typescript](https://img.shields.io/badge/TypeScript-strict-blue)
![nestjs](https://img.shields.io/badge/NestJS-11-e0234e)

## Qué es

Gestio es un ERP tipo SaaS hecho en **NestJS + TypeScript** con **DDD explícito** (bounded
contexts, agregados, value objects, eventos de dominio) y arquitectura hexagonal. El backend vive
acá. Las pantallas, hechas en React, viven en el repositorio `higestio-frontend`.

## Estado actual

- ✅ **Dominio DDD completo** — 11 bounded contexts + núcleo compartido (shared kernel), con
  agregados, value objects, eventos de dominio e invariantes, todos testeados.
- ✅ **API REST con NestJS**, documentada con Swagger (`/docs`).
- ✅ **Persistencia Postgres real vía TypeORM** en todos los contextos, con migraciones, outbox
  transaccional y locks de concurrencia verificados. Los repositorios in-memory siguen existiendo,
  pero solo como dobles para los tests unitarios.
- ✅ **Multi-tenant** por `AsyncLocalStorage` + middleware, con `tenant_id` indexado en cada tabla.
- ✅ **Fiscal (SII)**: el dominio modela el circuito real de emisión (DTE, folios, CAF, firma
  digital). `FISCAL_MODO` elige el canal: **`propio`** (emisión directa contra el SII),
  **`simpleapi`** (proveedor externo) o **`simulado`** (nada sale a la red; es el de tests y
  desarrollo). Ver `docs/arquitectura.md` → sección "Dominio fiscal".

## Stack

| Capa | Elección |
|---|---|
| Lenguaje | TypeScript (modo `strict`), Node ≥ 22 |
| Framework | **NestJS 11** |
| Persistencia | **PostgreSQL + TypeORM** en todos los contextos; in-memory solo como doble de test |
| Multi-tenant | `AsyncLocalStorage` por request + columna `tenant_id` indexada |
| API | REST + Swagger (`/docs`) |
| Fiscal (SII) | Puerto `EmisorDtePort`; adapters `propio` (directo al SII) y `simpleapi`, + simulador para tests/demo |
| Tests | Jest + ts-jest |

## Estructura del repo

```
higestio-backend/
├── src/
│   ├── shared/                     núcleo compartido (@shared): bloques DDD + VOs chilenos
│   │   ├── domain/                    Entity · AggregateRoot · ValueObject · UniqueEntityId
│   │   │   ├── value-objects/         Rut · Money (CLP) · TasaIva (19%/exento) · Email
│   │   │   ├── domain-event.ts        contrato DomainEvent
│   │   │   └── domain-exception.ts    base con `code` estable
│   │   ├── application/               EventPublisher (puerto)
│   │   ├── infrastructure/            InMemoryRepository · DomainEventBus · outbox transaccional
│   │   └── spec.md                    contrato del núcleo compartido
│   └── modules/
│       ├── core/
│       │   ├── ventas/                 Venta · NotaCredito · NotaDebito
│       │   ├── fiscal/                 DocumentoTributario (DTE) · Caf · CertificadoDigital
│       │   ├── pagos/                  cobro con terminal (TUU · Mercado Pago)
│       │   └── restaurant/             Mesa · Comanda · Menu · Receta
│       ├── soporte/
│       │   ├── tenancy/                Tenant · ConfiguracionTenant · CodigoInvitacion
│       │   ├── identidad/              Usuario · RegistroAuditoria
│       │   ├── clientes/               Cliente (+ Consumidor Final)
│       │   ├── catalogo/               Producto · PrecioCliente
│       │   ├── inventario/             StockProducto · MovimientoStock
│       │   ├── despacho/               Remito (Guía de Despacho / DTE 52)
│       │   ├── tesoreria/              Cobro · Cuenta · CierreCaja
│       │   ├── compras/                Proveedor · FacturaCompra · Gasto · CategoriaGasto
│       │   └── suscripciones/          el cobro del plan (pasarela Flow)
│       └── generico/
│           ├── notificaciones/         Notificacion
│           └── codigos-barras/         diccionario EAN (semilla en `data/`)
│
│           (y adentro de CADA módulo, siempre lo mismo)
│           ├── domain/                 entities · value-objects · events · exceptions · repositories · ports
│           ├── application/            *.use-case.ts (+ exceptions)
│           ├── infrastructure/         persistence (TypeORM; in-memory como doble) · controllers HTTP
│           └── spec.md                 el contrato del módulo (10 secciones)
├── data/                           semilla de códigos de barras (ODbL, ver su LEEME)
├── scripts/                        utilidades de operación y los esquemas XSD del SII
├── docs/
│   └── arquitectura.md             documento único de referencia técnica: arquitectura
│                                    transversal, dominio ventas, dominio fiscal, guía E2E,
│                                    deuda técnica
├── package.json · tsconfig.json · jest.config.js · docker-compose.yml
```

Cada módulo respeta la regla de dependencia `infrastructure → application → domain`; **el dominio
no importa framework** (solo `@shared` y la stdlib). Detalle completo en
[`docs/arquitectura.md`](docs/arquitectura.md).

## Cómo correr

Requiere **Node ≥ 22** y Postgres (ver `docker-compose.yml`): la persistencia es TypeORM en todos
los módulos. Las migraciones **no corren solas en local**: después de `npm install`, corré
`npm run migration:run`.

```bash
npm install              # dependencias
docker compose up -d     # Postgres para ventas/fiscal (opcional si solo corrés tests)
npm run start             # Levanta el servidor NestJS — API REST + Swagger en /docs
npm run start:watch       # con watch
npm test                  # corre los tests (jest, no type-checkea)
npm run typecheck         # tsc --noEmit (strict) — obligatorio antes de confiar en un cambio
npm run test:cov          # tests con cobertura
```

## Documentación

- [`docs/arquitectura.md`](docs/arquitectura.md) — documento único de referencia técnica:
  arquitectura transversal (hexagonal, multi-tenancy, bus de eventos, outbox, persistencia),
  dominio ventas, dominio fiscal completo, guía end-to-end de emisión de DTE, y deuda técnica
  consolidada.

### Contrato de cada módulo (`spec.md`)

Cada módulo documenta su contrato con 10 secciones fijas (dominio, VOs, reglas de negocio con
explicación completa, eventos, casos de uso, preguntas abiertas):

- Núcleo compartido: [`src/shared/spec.md`](src/shared/spec.md)
- Core: [ventas](src/modules/core/ventas/spec.md) ·
  [fiscal](src/modules/core/fiscal/spec.md) ·
  [pagos](src/modules/core/pagos/spec.md)
- Soporte: [tenancy](src/modules/soporte/tenancy/spec.md) ·
  [identidad](src/modules/soporte/identidad/spec.md) ·
  [clientes](src/modules/soporte/clientes/spec.md) ·
  [catalogo](src/modules/soporte/catalogo/spec.md) ·
  [inventario](src/modules/soporte/inventario/spec.md) ·
  [despacho](src/modules/soporte/despacho/spec.md) ·
  [tesoreria](src/modules/soporte/tesoreria/spec.md) ·
  [compras](src/modules/soporte/compras/spec.md) ·
  [suscripciones](src/modules/soporte/suscripciones/spec.md)
- Genérico: [notificaciones](src/modules/generico/notificaciones/spec.md).
  `codigos-barras` todavía no tiene el suyo.

## Convenciones en una línea

- **Dominio en español.**
- **Fábricas** `crear()` (valida + eventos) y `desdePersistencia()` (rehidrata sin validar).
- **Excepciones con `code`** estable en `SCREAMING_SNAKE` (no `Result`/`Either`).
- **Plata siempre `Money`** (CLP entera); **reloj por parámetro** (nunca `new Date()` en una regla).
- **Repositorios y puertos = `abstract class`** (es el tipo Y el token de DI, sin `@Inject`);
  `interface` solo para formas de datos. Adaptadores en `infrastructure/`.
- **Eventos**: el agregado `record()`ea; la aplicación `publish()` **tras** persistir.
- **Tests colocados** junto al código que ejercitan.

Detalle con ejemplos reales en [`docs/arquitectura.md`](docs/arquitectura.md).
