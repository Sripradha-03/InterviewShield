export function invitationError(error) {
  if (error?.status === 401) return 'Your sign-in session is no longer valid. Please sign in again to continue.';
  if (error?.status === 404) return 'This invitation is invalid, expired, or revoked.';
  if (error?.status === 409) return error.message || 'This invitation is assigned to another candidate.';
  if (Number.isFinite(error?.status) && error.status >= 500) return 'The interview server could not validate this invitation. Please try again.';
  if (!Number.isFinite(error?.status)) return 'The invitation could not be checked because the server could not be reached.';
  return error.message || 'The invitation could not be validated.';
}
