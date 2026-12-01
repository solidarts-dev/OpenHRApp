// Whether the browser lets Solid Arts HR read the device location.
export type LocationAccess = 'checking' | 'prompt' | 'granted' | 'denied' | 'unsupported';

/**
 * Map a GeolocationPositionError code to access. Only code 1 (PERMISSION_DENIED) means the
 * person refused. 2 (no fix yet) and 3 (timeout) mean permission was given, so the app opens;
 * check-in handles a missing fix on its own.
 */
export const permissionFromError = (code: number | undefined): LocationAccess =>
  code === 1 ? 'denied' : 'granted';

/** The app is usable only once location is allowed. */
export const isBlocked = (access: LocationAccess): boolean => access !== 'granted';
