import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import LocationGate from '../components/session/LocationGate';
import { useLocationPermission } from '../hooks/useLocationPermission';
import { isBlocked } from '../utils/locationAccess';

// A tiny host like MainLayout: gate shown until location is allowed.
const Host: React.FC = () => {
  const { access, request, asking, attempts } = useLocationPermission();
  return isBlocked(access)
    ? <LocationGate access={access} onAllow={request} asking={asking} attempts={attempts} onLogout={() => {}} />
    : <p>App open</p>;
};

let allowed = false;
const getCurrentPosition = vi.fn((ok: PositionCallback, fail: PositionErrorCallback) => {
  if (allowed) ok({ coords: { latitude: -17.8, longitude: 31.0, accuracy: 10 } } as any);
  else fail({ code: 1, message: 'denied' } as any);
});

beforeEach(() => {
  allowed = false;
  getCurrentPosition.mockClear();
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
  Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
});

describe('location gate', () => {
  it('blocks the app when location is refused, and Try again opens it once allowed (no reload needed)', async () => {
    await act(async () => { render(<Host />); });
    expect(screen.getByText('Turn on location')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();

    allowed = true; // person allowed location in their settings
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(screen.getByText('App open')).toBeTruthy();
  });

  it('says it is still blocked after a retry that fails', async () => {
    await act(async () => { render(<Host />); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(screen.getByRole('status').textContent).toMatch(/still blocked/i);
  });

  it('opens straight away when location is already allowed', async () => {
    allowed = true;
    await act(async () => { render(<Host />); });
    expect(screen.getByText('App open')).toBeTruthy();
  });

  it('does not get stuck if the browser never answers', async () => {
    vi.useFakeTimers();
    getCurrentPosition.mockImplementationOnce(() => {}); // prompt closed, no callback
    await act(async () => { render(<Host />); });
    expect((screen.getByRole('button', { name: /Checking/ }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(26_000); });
    expect((screen.getByRole('button', { name: 'Allow location' }) as HTMLButtonElement).disabled).toBe(false);
    vi.useRealTimers();
  });
});
