import './zona-horaria';
import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ErrorDeNegocioFilter } from '@shared/infrastructure/nest/error-de-negocio.filter';
import {
  HEADERS_TRANSVERSALES,
  confiarEnElProxy,
  documentarErroresComunes,
  fijarModoFiscal,
  origenesPermitidos,
  publicarSwagger,
} from './main-config';
import { excepcionDeValidacionEnEspanol } from '@shared/infrastructure/nest/validacion-en-espanol';
import { exigirVariablesDeEntorno } from './variables-de-entorno';
import { exigirConfiguracionDePasarela } from '@modules/suscripciones/infrastructure/configuracion/configuracion-de-pasarela';
import { avisoDeZonaHoraria } from './zona-horaria';

async function bootstrap(): Promise<void> {
  // ANTES DE LEVANTAR NADA, y en este orden: primero PRESENCIA, después
  // CONTENIDO.
  //
  // Si en producción falta una variable obligatoria, no se arranca. Un servicio
  // que no levanta se ve en el healthcheck; uno que levanta a medias no se ve
  // nunca. Va primero porque lista TODAS las que faltan de una vez, así quien
  // configura el servicio hace una sola pasada.
  exigirVariablesDeEntorno();

  // Y después, que FISCAL_MODO sea uno de los modos válidos. Un typo caía al
  // simulador en silencio y el negocio vendía sin emitir. Va acá y no en
  // `fiscal.module.ts` porque el arranque es el único momento en que el error
  // se puede ver antes de la primera venta. Y lo deja escrito ya limpio: el
  // módulo fiscal lee la variable tal cual, y con un espacio de más validaba
  // acá y caía al simulador allá.
  fijarModoFiscal();

  // Y lo mismo con la pasarela del cobro: un modo mal escrito, Flow sin sus
  // llaves, o la simulada en producción (que activa planes sin cobrar) no
  // arrancan.
  exigirConfiguracionDePasarela();

  // La hora de Chile ya quedó puesta al importar `./zona-horaria`; si alguien
  // eligió otra con TZ, se respeta, pero se dice: las fechas del DTE salen de
  // la hora local.
  const avisoDeZona = avisoDeZonaHoraria();
  if (avisoDeZona !== null) new Logger('Arranque').warn(avisoDeZona);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    cors: {
      origin: origenesPermitidos(),
      credentials: true,
      // EL PERMISO SE CACHEA UN DÍA, y eso vale plata en el mostrador.
      //
      // Desde que el front vive en otro origen, el navegador pregunta permiso
      // ANTES de cada llamada que no sea trivial: o sea antes de cada venta,
      // cada cobro y cada búsqueda de producto. Son dos viajes en vez de uno, y
      // en el celular del repartidor o en un local con internet malo se siente.
      //
      // Con esto el navegador pregunta una vez por día y después va directo.
      maxAge: 86_400,
    },
  });

  // Detrás del proxy de Railway: sin esto todos comparten la IP del proxy y
  // los topes por minuto del ingreso y del registro son de todos juntos.
  confiarEnElProxy(app);

  // EL IMPORTADOR MANDA HASTA 2.000 FILAS DE UNA. Con todas sus columnas eso
  // son unos 500 KB de JSON, y el tope por defecto de Express es 100 KB: el
  // catálogo entero de una botillería volvía como "entity too large" sin
  // llegar siquiera al caso de uso, y en pantalla se veía como un error
  // genérico. 2 MB alcanza para el archivo más grande que el importador acepta
  // y sigue siendo chico para todo lo demás.
  app.useBodyParser('json', { limit: '2mb' });

  // Cabeceras de seguridad (nosniff, frameguard, HSTS y compañía). La CSP va
  // apagada a propósito: esto sirve una API JSON, no HTML, y la política por
  // defecto rompe la página de Swagger sin proteger nada que acá importe.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: excepcionDeValidacionEnEspanol }),
  );
  app.useGlobalFilters(new ErrorDeNegocioFilter());

  // TODA LA API CUELGA DE /api.
  //
  // Hasta el 14-08-2026 este mismo servicio servía también las pantallas, y por
  // eso no hacía falta CORS: el front le pegaba a su propio dominio. Desde que
  // el front vive en su propio repositorio y su propio servicio, son dos
  // orígenes distintos y hay que declarar cuál se acepta con `CORS_ORIGINS`.
  // Si esa variable no está en producción, el navegador bloquea todo pedido y
  // el síntoma es una pantalla en blanco sin ningún error del servidor.
  //
  // El prefijo se pone ACÁ y no en el módulo a propósito: las suites de
  // integración arman la app por su cuenta y siguen llamando a `/ventas` sin
  // enterarse.
  app.setGlobalPrefix('api', { exclude: ['salud'] });

  if (publicarSwagger()) {
    const config = new DocumentBuilder()
      .setTitle('Gestio API')
      .setDescription('SaaS de gestión para pymes chilenas.')
      .setVersion('1.0.0')
      .addBearerAuth()
      // EL TOKEN NO SE MANDABA NUNCA.
      //
      // `addBearerAuth()` solo REGISTRA el esquema; para que Swagger lo use hay
      // que exigirlo, y eso se hacía con `@ApiBearerAuth()` en cada controller
      // —que lo tenían 3 de 43—. El resultado era que el botón "Authorize"
      // guardaba el token y no lo adjuntaba a ninguna llamada: `/docs` contestaba
      // 401 en casi todo y parecía que la API estaba rota.
      //
      // Pedido acá vale para todas las rutas de una. Las públicas (login, alta
      // del negocio) muestran el candado igual, que es ruido menor: el servidor
      // ignora el header en esas.
      .addSecurityRequirements('bearer')
      .addGlobalParameters(...HEADERS_TRANSVERSALES)
      .build();
    SwaggerModule.setup('docs', app, documentarErroresComunes(SwaggerModule.createDocument(app, config)));
  }

  // 3220 y no 3000: el front le habla a ese puerto y del otro lado no es
  // configurable. Ver `.env.example`.
  const port = Number(process.env.PORT ?? 3220);
  await app.listen(port);

  console.log(
    `Gestio → http://localhost:${port}` +
      (publicarSwagger() ? `  ·  Swagger → http://localhost:${port}/docs` : ''),
  );
}

void bootstrap();
