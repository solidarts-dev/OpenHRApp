import React, { useEffect, useRef, useState } from 'react';
import { Timer, Loader2 } from 'lucide-react';
import { OvertimeOffer, formatDuration } from '../../utils/overtimeOffer';

interface Props {
  offer: OvertimeOffer;
  user: { id: string; name: string };
  onDone: (logged: boolean) => void;
}

const fmtDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Shown after signing out at least 30 minutes after the shift ended. */
const OvertimeOfferModal: React.FC<Props> = ({ offer, user, onDone }) => {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { reasonRef.current?.focus(); }, []);

  const log = async () => {
    if (!reason.trim()) { setError('Say what the overtime was for.'); return; }
    setSaving(true);
    setError('');
    try {
      // Loaded on demand so the check-in screen doesn't pull in the overtime service up front.
      const { overtimeService } = await import('../../services/overtime.service');
      await overtimeService.create({
        employeeId: user.id,
        employeeName: user.name,
        workDate: offer.workDate,
        startTime: offer.startTime,
        endTime: offer.endTime,
        reason,
      });
      onDone(true);
    } catch (e: any) {
      setError(e?.message || 'Could not send your overtime. You can log it on the Overtime page.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ot-offer-title"
        className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-100 p-6 space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary-light text-primary flex items-center justify-center shrink-0">
            <Timer size={20} />
          </div>
          <h2 id="ot-offer-title" className="text-lg font-semibold text-slate-900">Log overtime?</h2>
        </div>

        {offer.dayOff ? (
          <p className="text-sm text-slate-700 leading-relaxed">
            {fmtDate(offer.workDate)} is a day off, so all the time you worked counts as overtime:
            from <span className="font-semibold">{offer.startTime}</span> to <span className="font-semibold">{offer.endTime}</span>
            {offer.nextDay && ' (after midnight)'}, <span className="font-semibold">{formatDuration(offer.minutes)}</span>.
          </p>
        ) : (
          <p className="text-sm text-slate-700 leading-relaxed">
            You signed out at <span className="font-semibold">{offer.endTime}</span>
            {offer.nextDay && ' (after midnight)'}, <span className="font-semibold">{formatDuration(offer.minutes)}</span> after
            your shift ended at <span className="font-semibold">{offer.startTime}</span> on {fmtDate(offer.workDate)}.
          </p>
        )}

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">From</p>
            <p className="text-base font-semibold text-slate-900 tabular-nums">{offer.startTime}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">To</p>
            <p className="text-base font-semibold text-slate-900 tabular-nums">{offer.endTime}</p>
          </div>
          <div className="p-3 rounded-xl bg-primary-light border border-primary-light">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">Total</p>
            <p className="text-base font-semibold text-primary tabular-nums">{formatDuration(offer.minutes)}</p>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="ot-offer-reason" className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest px-1">What was it for?</label>
          <textarea
            id="ot-offer-reason"
            ref={reasonRef}
            rows={3}
            value={reason}
            onChange={e => { setReason(e.target.value); setError(''); }}
            placeholder="e.g. Finishing the Delta billboard print run"
            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <p className="text-xs text-slate-500 px-1">It goes to your manager, HR or an admin for approval.</p>
        </div>

        {error && <p role="alert" className="text-sm font-semibold text-rose-600">{error}</p>}

        <div className="flex flex-col-reverse sm:flex-row gap-3">
          <button type="button" onClick={() => onDone(false)} disabled={saving}
            className="flex-1 py-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            No, thanks
          </button>
          <button type="button" onClick={log} disabled={saving}
            className="flex-1 py-3 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 inline-flex items-center justify-center gap-2">
            {saving && <Loader2 size={16} className="animate-spin" />} Log overtime
          </button>
        </div>
      </div>
    </div>
  );
};

export default OvertimeOfferModal;
