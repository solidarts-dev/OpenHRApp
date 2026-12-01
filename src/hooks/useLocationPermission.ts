import { useCallback, useEffect, useRef, useState } from 'react';
import { permissionFromError, LocationAccess } from '../utils/locationAccess';

/**
 * Location is mandatory for signed-in staff (office check-in depends on it).
 * Asks the browser for permission as soon as the app opens and keeps watching,
 * so turning location off in the browser blocks the app again.
 */
export function useLocationPermission() {
  const [access, setAccess] = useState<LocationAccess>('checking');
  const asking = useRef(false);

  const request = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setAccess('unsupported');
      return;
    }
    if (asking.current) return;
    asking.current = true;
    navigator.geolocation.getCurrentPosition(
      () => { asking.current = false; setAccess('granted'); },
      (err) => { asking.current = false; setAccess(permissionFromError(err?.code)); },
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 5 * 60_000 },
    );
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setAccess('unsupported');
      return;
    }
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const onChange = () => {
      if (!status) return;
      if (status.state === 'granted') setAccess('granted');
      else if (status.state === 'denied') setAccess('denied');
      else { setAccess('prompt'); request(); }
    };
    const perms = (navigator as any).permissions;
    if (perms?.query) {
      perms.query({ name: 'geolocation' as PermissionName }).then((s: PermissionStatus) => {
        if (cancelled) return;
        status = s;
        s.addEventListener?.('change', onChange);
        if (s.state === 'granted') setAccess('granted');
        else if (s.state === 'denied') setAccess('denied');
        else { setAccess('prompt'); request(); }
      }).catch(() => { if (!cancelled) request(); });
    } else {
      request();
    }
    // Re-check when the app comes back to the foreground (e.g. after changing settings).
    const onVisible = () => { if (document.visibilityState === 'visible') request(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      status?.removeEventListener?.('change', onChange);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [request]);

  return { access, request };
}
