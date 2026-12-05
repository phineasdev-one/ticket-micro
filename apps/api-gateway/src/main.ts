import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SERVICE_PORTS } from '@app/common';
import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createGatewayProxy } from './proxy/proxy.middleware.js';

async function bootstrap() {
  // Keep the request body stream intact for the transparent downstream proxy.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(createGatewayProxy(app.get(JwtService)));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  await app.listen(SERVICE_PORTS.API_GATEWAY);

  console.log(`API Gateway is running on port ${SERVICE_PORTS.API_GATEWAY}`);
}
bootstrap();
