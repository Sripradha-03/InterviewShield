const env = import.meta.env || {};
const pageOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
const configuredServerOrigin = env.VITE_SERVER_ORIGIN;
const serverOrigin = configuredServerOrigin ? new URL(configuredServerOrigin).origin : null;
const configuredApi = env.VITE_API_URL || (serverOrigin ? `${serverOrigin}/api` : '/api');
export const API = configuredApi.replace(/\/$/, '');
export const SOCKET_URL = env.VITE_SOCKET_URL || serverOrigin || new URL(API, pageOrigin).origin;
export const FRONTEND_ORIGIN = env.VITE_FRONTEND_ORIGIN || pageOrigin;
const defaultIceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let iceServers = defaultIceServers;
try {
  const configuredIceServers = env.VITE_ICE_SERVERS_JSON;
  const parsedIceServers = configuredIceServers ? JSON.parse(configuredIceServers) : defaultIceServers;
  if (Array.isArray(parsedIceServers)) {
    const valid = parsedIceServers.filter(server => server && (typeof server.urls === 'string' || Array.isArray(server.urls)));
    if (valid.length) iceServers = valid;
  }
} catch { /* Keep the safe public STUN default when the optional JSON is malformed. */ }
export const ICE_SERVERS = iceServers;
