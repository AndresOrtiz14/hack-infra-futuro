# Shared Kernel (`@shared`)

## Propósito

El núcleo compartido: los bloques de construcción tácticos de DDD que **todos** los módulos reusan. Vive acá lo que es idéntico en cada bounded context: las clases base `Entity` / `AggregateRoot` / `ValueObject` / `UniqueEntityId`, el contrato `DomainEvent`, las excepciones base, y los value objects **transversales** del dominio chileno (`Rut`, `Money`, `TasaIva`, `Email`).

Es un **shared kernel** estricto: `@shared` **no depende de ningún módulo** ni de framework de aplicación (NestJS). Solo usa la stdlib de Node.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Entity | Objeto con identidad propia (`id`) y ciclo de vida; igualdad por id. |
| AggregateRoot | Entidad puerta de entrada a su grafo; registra eventos de dominio. |
| ValueObject | Objeto sin identidad, inmutable, con igualdad estructural. |
| UniqueEntityId | Identidad: UUID v4 generado en el dominio. |
| DomainEvent | Hecho de negocio ya ocurrido (`'venta.emitida'`). |
| ErrorDeNegocio | Base de toda excepción de negocio, con `code` estable. Cada módulo extiende la suya. |
| EventPublisher | Puerto para publicar eventos tras persistir. |
| RUT | Rol Único Tributario chileno (valida módulo 11). |
| Money | CLP, siempre entera (sin centavos). |
| TasaIva | Tasa de IVA chileno: 19% (gravado) o 0% (exento). |

## Agregados y entidades

El shared kernel no tiene agregados de negocio. Aporta las **clases base**:

- **`Entity<Props>`**: Maneja `id` (UniqueEntityId) y `props`. Expone `equals(otra)` por ID.
- **`AggregateRoot<Props>`**: Extiende `Entity`. Agrega `record(event)` y `pullDomainEvents()`.
- **`UniqueEntityId`**: Genera UUID v4.

## Value objects

| VO | Descripción y reglas |
|---|---|
| `Money` | Plata en **CLP entera**. `desdePesos(n)`. Operaciones inmutables (`sumar`, `restar`, `multiplicarPor`). **Admite negativos** (los agregados deciden si un negativo es válido en su contexto). |
| `Rut` | RUT chileno con DV módulo 11. Estricto: sin guion es inválido. Expone `valor` canónico y `formateado`. |
| `TasaIva` | Constantes `IVA_19` y `EXENTO` (códigos string `'19'` / `'0'`). |
| `Email` | Correo normalizado a minúsculas, validación regex básica. |

Base común: `ValueObject<Props>` congela sus props y compara estructuralmente (`JSON.stringify` de las props).

## Invariantes y reglas de negocio

- **RN-01** — Identidad generada en el dominio (UUID v4), no autoincremental de BD.
- **RN-02** — Entidades se comparan por ID; VOs se comparan por estructura.
- **RN-03** — Value Objects son inmutables.
- **RN-04** — `Money` es CLP entera. Operaciones redondean al peso.
- **RN-05** — `Rut` valida dígito verificador módulo 11 de forma estricta.
- **RN-06** — `TasaIva` solo admite `'19'` y `'0'`.
- **RN-08** — `AggregateRoot` registra eventos con `record()`, y aplicación los extrae con `pullDomainEvents()` **después** de persistir (publicar-una-vez).
- **RN-09** — Toda excepción hereda de `ErrorDe<Modulo>`, que hereda de `ErrorDeNegocio`, que hereda de `Error`, con `code` `SCREAMING_SNAKE` estable. Cada módulo es dueño de las suyas en `<modulo>.exceptions.ts`, en su raíz; en `shared` viven solo las que lanza el propio `@shared` (value objects, cofre, contexto de sucursal, correo). Ya no se distingue dominio de aplicación en la jerarquía: no cambiaba nada para quien las atrapa ni para el filtro, y obligaba a elegir entre dos bases al escribir cada una.

## Eventos de dominio

Define el contrato `DomainEvent`: `eventName` (string), `aggregateId` (string), `occurredOn` (Date).

## Repositorios (puertos)

Aporta bases reusables:
- **`EventPublisher`**: Puerto `publish(events)`.
- **`InMemoryEventPublisher`**: Acumula eventos en memoria (para tests).
- **`InMemoryRepository<T>`**: Base de `Map` genérica para testing sin BD.

## Decisiones consolidadas (Antiguas PA resueltas)

1. **`ValueObject.equals`**: Se mantiene la comparación vía `JSON.stringify` para VOs planos por simplicidad. Si surgen VOs anidados complejos, se sobreescribirá en la subclase.
2. **`Money` multi-moneda**: Descartado. `Money` asume exclusivamente CLP.
3. **`Repository<T>` base**: No se forzará una interfaz base de persistencia para evitar acoplar métodos que no todos los agregados necesitan (ej. algunos no tendrán `eliminar`).
4. **Transporte de eventos**: A nivel de infraestructura global (fuera del scope estricto de dominio `@shared`), la implementación de `EventPublisher` será el **Outbox transaccional** apoyado en base de datos.
