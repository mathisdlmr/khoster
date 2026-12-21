import { LoggerModule } from 'nestjs-pino';
import { CONFIG, type Config } from './config';

// JSON logs on stdout (collected by Alloy). userId is added with auth, traceId with OpenTelemetry.
export const loggingModule = LoggerModule.forRootAsync({
  inject: [CONFIG],
  useFactory: (config: Config) => ({
    pinoHttp: {
      level: config.LOG_LEVEL,
      // Never log credentials: bearer tokens, refresh cookie.
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'req.body.value', // secret variables (PUT /api/apps/:id/secrets/:key)
      ],
      autoLogging: {
        ignore: (req) => req.url === '/api/health' || req.url === '/api/health/ready',
      },
    },
  }),
});
