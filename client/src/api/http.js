import { API } from '../config/runtime.js';
export function getToken() { return localStorage.getItem('is_token'); }
export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${API}${path}`, { ...options, headers });
  } catch (cause) {
    const error = new Error(`Could not reach the InterviewShield API at ${API}. Check the host Wi-Fi/IP, confirm the backend is running, and verify that this device trusts the HTTPS certificate. Browser detail: ${cause?.message || 'network request failed'}`);
    error.code = 'API_NETWORK_ERROR';
    error.cause = cause;
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || `Request failed (${response.status})`); error.status = response.status; error.data = data; throw error; }
  return data;
}
export { API };
