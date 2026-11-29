const configuredApi = import.meta.env.VITE_API_URL || '/api';
export const API = configuredApi.replace(/\/$/, '');
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || new URL(API, window.location.origin).origin;
export const FRONTEND_ORIGIN = import.meta.env.VITE_FRONTEND_ORIGIN || window.location.origin;
const defaultIceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let iceServers = defaultIceServers;
try {
  const configuredIceServers = import.meta.env.VITE_ICE_SERVERS_JSON;
  const parsedIceServers = configuredIceServers ? JSON.parse(configuredIceServers) : defaultIceServers;
  if (Array.isArray(parsedIceServers)) {
    const valid = parsedIceServers.filter(server => server && (typeof server.urls === 'string' || Array.isArray(server.urls)));
    if (valid.length) iceServers = valid;
  }
} catch { /* Keep the safe public STUN default when the optional JSON is malformed. */ }
export const ICE_SERVERS = iceServers;
