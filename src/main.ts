import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet'
import { EventEmitter } from 'events';
import { AppModule } from './app.module';

// Raise the global default so modules with many DB models don't trigger the warning
EventEmitter.defaultMaxListeners = 50;

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  // CORS — must be before helmet
  app.enableCors({
    origin: ['http://localhost:4200', 'http://localhost:3000', 'https://clozzet.am', 'https://www.clozzet.am'],
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  // Security
  app.use(helmet({ crossOriginResourcePolicy: false }));

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // API prefix. sitemap.xml must stay at the root so crawlers find it.
  app.setGlobalPrefix('api', {
    exclude: ['sitemap.xml'],
  });

  // Swagger Documentation
  const config = new DocumentBuilder()
    .setTitle('CLOZZET API')
    .setDescription('B2B Textile and Apparel Platform API')
    .setVersion('1.0')
    .addTag('auth', 'Authentication endpoints')
    .addTag('users', 'User management')
    .addTag('products', 'Product management')
    .addTag('quotes', 'Quote management')
    .addTag('companies', 'Company management')
    .addTag('services', 'Service management')
    .addTag('testimonials', 'Testimonial management')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Enter JWT token',
        in: 'header',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  const port = configService.get<number>('port') || 3000;
  await app.listen(port);
  
  console.log(`🚀 CLOZZET API is running on: http://localhost:${port}`);
  console.log(`📚 Swagger documentation: http://localhost:${port}/api/docs`);
}
void bootstrap();
