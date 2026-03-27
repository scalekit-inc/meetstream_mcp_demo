import { Scalekit } from '@scalekit-sdk/node';
import { config } from '../config/config.js';
import { logger } from './logger.js';

export const scalekit = new Scalekit(
  config.skEnvUrl,
  config.skClientId,
  config.skClientSecret
);

logger.info('Scalekit SDK initialized:', {
  envUrl: config.skEnvUrl,
  clientId: config.skClientId?.substring(0, 10) + '...'
});
