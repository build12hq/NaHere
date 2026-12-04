import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DocumentBuilder,
  SwaggerModule,
} from '@nestjs/swagger';

import helmet from 'helmet';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  app.setGlobalPrefix('api/v1');

  app.enableShutdownHooks();

  app.use(helmet());

  app.enableCors({
    origin: config.get<string>(
      'FRONTEND_URL',
      'http://localhost:3000',
    ),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (config.get('NODE_ENV') !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('NaHere API')
      .setDescription(
        'Intelligent digital addressing infrastructure',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(
      app,
      swaggerConfig,
    );

    SwaggerModule.setup('docs', app, document);
  }

  const port = Number(config.get('PORT', 4000));

  await app.listen(port);

  console.log(`NaHere API: http://localhost:${port}/api/v1`);
  console.log(`NaHere Docs: http://localhost:${port}/docs`);
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});