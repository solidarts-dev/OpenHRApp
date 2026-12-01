import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const create = vi.fn(async () => {});
vi.mock('../services/overtime.service', () => ({ overtimeService: { create } }));

import OvertimeOfferModal from '../components/attendance/OvertimeOfferModal';

const offer = { workDate: '2026-12-01', startTime: '17:00', endTime: '02:00', minutes: 540, nextDay: true };

describe('overtime box at sign-out', () => {
  it('shows the times, needs a reason, then sends it for approval', async () => {
    const onDone = vi.fn();
    render(<OvertimeOfferModal offer={offer} user={{ id: 'e1', name: 'Tadiwa' }} onDone={onDone} />);
    expect(screen.getByText(/after midnight/)).toBeTruthy();
    expect(screen.getAllByText('9 h').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Log overtime/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/what the overtime was for/);
    expect(create).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/What was it for/), { target: { value: 'Print run' } });
    fireEvent.click(screen.getByRole('button', { name: /Log overtime/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      employeeId: 'e1', workDate: '2026-12-01', startTime: '17:00', endTime: '02:00', reason: 'Print run',
    }));
  });

  it('No, thanks closes without logging', () => {
    const onDone = vi.fn();
    create.mockClear();
    render(<OvertimeOfferModal offer={offer} user={{ id: 'e1', name: 'T' }} onDone={onDone} />);
    fireEvent.click(screen.getAllByRole('button', { name: /No, thanks/ })[0]);
    expect(onDone).toHaveBeenCalledWith(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('explains a day off (Sunday)', () => {
    render(<OvertimeOfferModal offer={{ workDate: '2026-12-06', startTime: '09:00', endTime: '15:00', minutes: 360, nextDay: false, dayOff: true }} user={{ id: 'e1', name: 'T' }} onDone={() => {}} />);
    expect(screen.getAllByText(/is a day off/).length).toBeGreaterThan(0);
  });
});
