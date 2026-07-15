import 'reflect-metadata';
import * as cookieParser from 'cookie-parser';
import * as helmet from 'helmet';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');

  // Security headers
  app.use(helmet());

  // CORS configuration
  const isProduction = process.env.NODE_ENV === 'production';
  app.enableCors({
    origin: process.env.CLIENT_URL ?? 'http://localhost:9010',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // Cookie parser
  app.use(cookieParser());

  // Global validation
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  // Swagger documentation (only in non-production)
  if (!isProduction) {
    const config = new DocumentBuilder()
      .setTitle('Undercover API')
      .setDescription('REST API for Undercover realtime game')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  }

  await app.listen(Number(process.env.PORT ?? 9011));
}
void bootstrap();
