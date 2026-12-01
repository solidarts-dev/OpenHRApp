
import { useState, useEffect, useCallback } from 'react';
import { hrService } from '../../services/hrService';
import { Attendance, AppConfig, Shift } from '../../types';
import { useToast } from '../../context/ToastContext';
import { mergeCheckOutRemarks } from '../../utils/attendanceUtils';
import { overtimeOffer, dayOffOvertimeOffer, isWorkingDay, shiftEndFor, localYMD, OvertimeOffer } from '../../utils/overtimeOffer';

export const useAttendance = (user: any, onFinish?: () => void) => {
  const { showToast } = useToast();
  const [currentTime, setCurrentTime] = useState(new Date());
  const [activeRecord, setActiveRecord] = useState<Attendance | undefined>(undefined);
  const [appConfig, setAppConfig] = useState<AppConfig | null>(null);
  const [employeeShift, setEmployeeShift] = useState<Shift | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  // Overtime offered after signing out late (shown by OvertimeOfferModal).
  const [overtime, setOvertime] = useState<OvertimeOffer | null>(null);

  // Clock Timer
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const refreshData = useCallback(async () => {
    try {
      // Drain any selfie uploads that were queued after a previous failure
      // (see RC#4 in Others/SCALING_IMPLEMENTATION_LOG.md). Fire-and-forget —
      // this runs in the background and doesn't block the UI.
      hrService.retryPendingSelfies?.().catch(() => { /* handled inside */ });

      // Drain the core check-in sync queue (offline/5xx check-ins that
      // never created a record). See Others/CHECKIN_SYNC_QUEUE_RECORD.md.
      // Fire-and-forget — failures are reclassified + rescheduled inside.
      hrService.drainCheckInQueue?.().catch(() => { /* handled inside */ });

      const [reconciled, config, shift] = await Promise.all([
        hrService.getActiveAttendanceWithReconciliation(user.id),
        hrService.getConfig(),
        hrService.resolveShiftForEmployee(user.id, user.shiftId),
      ]);

      const { active, closedPast } = reconciled;

      // The workday session manager decides which session is still open: today's, or
      // yesterday's before 06:00 (someone signing out late at night). Trust it.
      setActiveRecord(active);
      setAppConfig(config);
      setEmployeeShift(shift);

      // If the workday session manager just closed any past-date sessions
      // as a client-side fallback, surface a one-time, human-readable toast.
      if (closedPast.length > 0) {
        const dates = closedPast.map(s => s.date).join(', ');
        showToast(
          `We auto-closed your forgotten check-out from ${dates}. Please remember to check out at end of day.`,
          'info'
        );
      }
    } catch (e) {
      console.error('Data sync failed', e);
    }
  }, [user.id, user.shiftId, showToast]);

  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      await refreshData();
      setIsLoading(false);
    };
    init();
  }, [refreshData]);

  const submitPunch = async (
    dutyType: 'OFFICE' | 'FACTORY',
    remarks: string,
    location: { lat: number; lng: number; address: string } | null,
    selfieData?: string
  ) => {
    setStatus('loading');
    try {
      const punchTime = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
      // Local date (Zimbabwe), the same day boundary the workday session manager uses.
      const today = localYMD(new Date());

      let offer: OvertimeOffer | null = null;
      if (activeRecord && !activeRecord.checkOut) {
        // Clock Out. Send the full timestamp so a sign-out after midnight is saved
        // on the right day (HH:mm alone would be put on the check-in date).
        const signOutAt = new Date();
        await hrService.updateAttendance(activeRecord.id, {
          checkOut: signOutAt.toISOString(),
          remarks: mergeCheckOutRemarks(activeRecord.remarks, remarks),
        });
        try {
          const allShifts = await hrService.getShifts();
          if (isWorkingDay(activeRecord.date, employeeShift, allShifts, appConfig?.workingDays)) {
            const shiftEnd = shiftEndFor(activeRecord.date, employeeShift, allShifts, appConfig?.officeEndTime);
            offer = overtimeOffer(activeRecord.date, signOutAt, shiftEnd);
          } else {
            // Day off (e.g. Sunday): the whole time worked is overtime.
            offer = dayOffOvertimeOffer(activeRecord.date, activeRecord.checkIn, signOutAt);
          }
        } catch { /* no offer if shifts can't be read; the Overtime page still works */ }
      } else {
        // Clock In
        let punchStatus: Attendance['status'] = 'PRESENT';
        
        // Late Calculation Logic (Strict Mode Enforced)
        // Priority: employee shift > global appConfig
        const shiftStart = employeeShift?.startTime || appConfig?.officeStartTime;
        const shiftGrace = employeeShift?.lateGracePeriod ?? appConfig?.lateGracePeriod ?? 0;

        // No lateness on a day off (e.g. Sunday): there is no shift to be late for.
        let dayOff = false;
        try {
          dayOff = !isWorkingDay(today, employeeShift, await hrService.getShifts(), appConfig?.workingDays);
        } catch { /* treat as a working day */ }

        if (dutyType === 'OFFICE' && shiftStart && !dayOff) {
          const [pH, pM] = punchTime.split(':').map(Number);
          const [sH, sM] = shiftStart.split(':').map(Number);

          const punchMins = pH * 60 + pM;
          const startMins = sH * 60 + sM + shiftGrace;

          if (punchMins > startMins) {
            punchStatus = 'LATE';
          }
        }
        
        await hrService.saveAttendance({
          id: '', 
          employeeId: user.id, 
          employeeName: user.name, 
          date: today,
          checkIn: punchTime, 
          status: punchStatus, 
          location: location ?? undefined,
          selfie: selfieData || undefined,
          remarks: dutyType === 'FACTORY' ? `[FACTORY] ${remarks}` : remarks,
          dutyType: dutyType
        });
      }
      
      setStatus('success');
      await refreshData();

      if (offer) {
        // Worked past the end of the shift: ask about overtime before leaving the screen.
        setOvertime(offer);
        return;
      }

      // Auto-close after success
      setTimeout(() => {
        if (onFinish) onFinish();
      }, 1500);

    } catch (err: any) {
      console.error(err);
      setStatus('idle');
      // The database refuses Office check-ins made away from the office (migration 0058).
      const msg: string = err?.message || '';
      if (msg.includes('CHECKIN_OUTSIDE_OFFICE')) {
        showToast(msg.replace(/^.*CHECKIN_OUTSIDE_OFFICE:\s*/, '') || "You're not at the office. Office check-in only works at the office.", 'warning');
      } else {
        showToast("Failed to submit attendance. Please try again.", "error");
      }
    }
  };

  return {
    currentTime,
    activeRecord,
    appConfig,
    isLoading,
    status,
    submitPunch,
    overtime,
    closeOvertime: () => { setOvertime(null); if (onFinish) onFinish(); },
  };
};
