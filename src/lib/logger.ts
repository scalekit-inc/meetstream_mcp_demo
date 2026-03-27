import winston from 'winston';
import { config } from '../config/config.js';

export const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ level, message, timestamp, ...meta }) => {
      let logMessage = `[${timestamp}] ${level.toUpperCase()}: ${message}`;

      if (Object.keys(meta).length > 0) {
        logMessage += '\n' + JSON.stringify(meta, null, 2);
      }

      return logMessage;
    })
  ),
  transports: [
    new winston.transports.Console(),
  ],
});
