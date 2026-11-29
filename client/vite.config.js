import fs from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const certFile = env.HTTPS_CERT_FILE;
  const keyFile = env.HTTPS_KEY_FILE;
  const hasCertificateConfig = command === 'serve' && Boolean(certFile || keyFile);
  if (hasCertificateConfig && (!certFile || !keyFile)) {
    throw new Error('HTTPS_CERT_FILE and HTTPS_KEY_FILE must both be set for Vite HTTPS.');
  }
  if (hasCertificateConfig && (!fs.existsSync(certFile) || !fs.existsSync(keyFile))) {
    throw new Error(`Vite HTTPS certificate files were not found: ${certFile} and ${keyFile}`);
  }
  return {
    plugins: [react()],
    server: {
      host: env.VITE_DEV_HOST || 'localhost',
      port: 5173,
      ...(hasCertificateConfig ? { https: { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) } } : {}),
    },
  };
});
