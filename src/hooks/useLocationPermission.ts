import { useCallback, useEffect, useRef, useState } from 'react';
import { permissionFromError, LocationAccess } from '../utils/locationAccess';

/** Some browsers never answer when the prompt is closed; give up waiting after this. */
const ANSWER_WATCHDOG_MS = 25_000;

/**
 * Location is mandatory for signed-in staff (office check-in depends on it).
 * Asks the browser for permission as soon as the app opens and keeps watching,
 * so turning location off in the browser blocks the app again.
 */
export function useLocationPermission() {
  const [access, setAccess] = useState<LocationAccess>('checking');
  const [attempts, setAttempts] = useState(0);
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = useCallback((next: LocationAccess) => {
    if (watchdog.current) { clearTimeout(watchdog.current); watchdog.current = null; }
    askingRef.current = false;
    setAsking(false);
    setAccess(next);
  }, []);

  /** Ask the browser for the location now (shows its prompt when it is allowed to). */
  const request = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setAccess('unsupported');
      return;
    }
    if (askingRef.current) return;
    askingRef.current = true;
    setAsking(true);
    setAttempts(n => n + 1);
    // If the browser never calls back (prompt closed without an answer), let people try again.
    watchdog.current = setTimeout(() => {
      askingRef.current = false;
      setAsking(false);
      setAccess(a => (a === 'checking' ? 'prompt' : a));
    }, ANSWER_WATCHDOG_MS);
    navigator.geolocation.getCurrentPosition(
      () => finish('granted'),
      (err) => finish(permissionFromError(err?.code)),
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 5 * 60_000 },
    );
  }, [finish]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setAccess('unsupported');
      return;
    }
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const onChange = () => {
      if (!status) return;
      // The browser setting changed: confirm by actually reading the location.
      if (status.state === 'denied') setAccess('denied');
      else request();
    };
    const perms = (navigator as any).permissions;
    if (perms?.query) {
      perms.query({ name: 'geolocation' as PermissionName }).then((s: PermissionStatus) => {
        if (cancelled) return;
        status = s;
        s.addEventListener?.('change', onChange);
        if (s.state === 'granted') setAccess('granted');
        else if (s.state === 'denied') setAccess('denied');
        else setAccess('prompt');
        // Always confirm with a real read; this also shows the prompt when it is needed.
        request();
      }).catch(() => { if (!cancelled) request(); });
    } else {
      request();
    }
    // Re-check when the app comes back to the foreground (e.g. after changing settings).
    const onVisible = () => { if (document.visibilityState === 'visible') request(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      status?.removeEventListener?.('change', onChange);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      if (watchdog.current) clearTimeout(watchdog.current);
    };
  }, [request]);

  return { access, request, asking, attempts };
}
