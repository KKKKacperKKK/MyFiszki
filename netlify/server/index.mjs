// Netlify Server: backend API aplikacji (Express). Frontend to statyczne pliki z katalogu dist/.
import { createApp } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';

const settings = loadConfig();
const betaId = '3b4b3b26-4808-4c3a-b134-a80e8ad6b71b';
const identity = 'https://myfiszki-beta.netlify.app/.netlify/identity';
if (process.env.SITE_ID === betaId || process.env.IDENTITY_URL === identity) {
  if ((process.env.SITE_ID && process.env.SITE_ID !== betaId) ||
      process.env.IDENTITY_URL !== identity || !settings.rewardsEnabled ||
      !/^libsql:\/\/myfiszki-beta-[a-z0-9-]+\.turso\.io\/?$/i.test(settings.tursoDatabaseUrl) ||
      !settings.tursoAuthToken || !process.env.NETLIFY && !process.env.NETLIFY_BLOBS_CONTEXT) {
    throw new Error('Niekompletna lub niespójna konfiguracja bety');
  }
}
const { app } = await createApp(settings);

export default app;

// Serwer obsługuje wyłącznie API; resztę adresów serwuje CDN Netlify.
export const config = {
  path: '/api/*',
};
