# HiGestio — pantallas

Las pantallas de **HiGestio**, el sistema con el que un negocio chico en Chile
vende y emite sus documentos ante el SII. React 19 + Vite + Tailwind.

> ### ¿Es tu primer día en el proyecto?
>
> Andá a **[docs/EMPEZAR-ACA.md](docs/EMPEZAR-ACA.md)**: explica de qué se trata
> el negocio, el vocabulario que se usa acá y cómo dejar todo andando. Después
> seguís con [CONTRIBUTING.md](CONTRIBUTING.md) y con la
> [guía del front](docs/GUIA-FRONTEND.md).

## Levantar

Necesita el backend andando, que vive en `higestio-backend`.

```bash
npm install
npm run dev
```

Queda en `http://localhost:5173`. Los pedidos a `/api` se reenvían solos al
backend en el puerto 3220, así que en desarrollo no hay nada que configurar.

## Comandos

| Comando | Para qué |
|---|---|
| `npm run dev` | Levanta la pantalla con recarga en caliente |
| `npm run build` | Compila. **Es el único que verifica los tipos de verdad** |
| `npm test` | Corre los tests |
| `npm run test:watch` | Los tests, mientras trabajás |
| `npm run lint` | Revisa el estilo del código |

`npx tsc --noEmit` sale en verde aunque haya errores de tipos: es una trampa de
configuración conocida. Usá `npm run build`.

## Documentación

| Doc | Para qué |
|---|---|
| [EMPEZAR-ACA.md](docs/EMPEZAR-ACA.md) | La puerta de entrada: el negocio, el vocabulario y cómo levantar todo |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Cómo se trabaja, y qué no se toca |
| [GUIA-FRONTEND.md](docs/GUIA-FRONTEND.md) | Cómo está armado esto y cómo se agrega algo |
| [REVISION-FRONT.md](docs/REVISION-FRONT.md) | La auditoría del front, de donde salen varios tickets |
| [INSPIRACION-DISENO.md](docs/INSPIRACION-DISENO.md) | Las referencias de diseño, con qué se toma y qué se deja de cada una |

El resto de la documentación (negocio, planes, arquitectura, todo lo del SII)
vive en `higestio-backend`.
