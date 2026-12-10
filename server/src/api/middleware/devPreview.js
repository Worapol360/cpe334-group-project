import { config } from '../../config.js';

export const DEV_PREVIEW_HEADER = 'x-dev-client';

export function isDevPreview(req) {
  return config.appEnv !== 'production' && req.get(DEV_PREVIEW_HEADER) === '1';
}
