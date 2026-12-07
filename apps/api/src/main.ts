import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configure } from './application.js';
import { ProductConfig } from './product/config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false, abortOnError: false, logger: ['warn'] });
  configure(app);
  const { port, host } = app.get(ProductConfig);
  await app.listen(port, host);
  console.info(`NaHere API listening on port ${port}`);
}

bootstrap().catch(() => {
  console.error('NaHere API could not start. Check environment settings and port availability.');
  process.exitCode = 1;
});
