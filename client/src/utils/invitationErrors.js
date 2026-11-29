export function invitationError(error) {
  if (error?.status === 401) return 'Your sign-in session is no longer valid. Please sign in again to continue.';
  if (error?.status === 404) return 'This invitation is invalid, expired, or revoked.';
  if (error?.status === 409) return error.message || 'This invitation is assigned to another candidate.';
  if (Number.isFinite(error?.status) && error.status >= 500) return 'The interview server could not validate this invitation. Please try again.';
  if (error?.code === 'API_NETWORK_ERROR') return `${error.message} No HTTP invitation response was received. A direct health-check request can confirm server reachability; if that works but this browser request fails, inspect the browser console for a CORS rejection.`;
  if (!Number.isFinite(error?.status)) return `The invitation request failed before an HTTP response was received${error?.message ? `: ${error.message}` : '.'} This may be a server/network/TLS problem or a browser CORS block; check the API health URL and the browser console.`;
  return error.message || 'The invitation could not be validated.';
}
