import React, { useEffect, useMemo, useState } from 'react';
import { Timer, Plus, X, Check, Loader2, AlertTriangle, Clock } from 'lucide-react';
import { overtimeService } from '../services/overtime.service';
import {
  OvertimeRequest, OvertimeStatus, overtimeHours, formatHours, validateOvertime,
  canDecide, approvedHours, todayHarare,
} from '../utils/overtime';
import { useSubscription } from '../context/SubscriptionContext';

interface Props { user: any }

const STATUS_STYLE: Record<OvertimeStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-200',
};
const STATUS_LABEL: Record<OvertimeStatus, string> = {
  PENDING: 'Waiting', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled',
};

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

const StatusPill: React.FC<{ s: OvertimeStatus }> = ({ s }) => (
  <span className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${STATUS_STYLE[s]}`}>{STATUS_LABEL[s]}</span>
);

const label = 'text-[11px] font-semibold text-slate-500 uppercase tracking-widest px-1';
const input = 'w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30';

const Overtime: React.FC<Props> = ({ user }) => {
  const { canPerformAction } = useSubscription();
  const canWrite = canPerformAction('write');

  const [rows, setRows] = useState<OvertimeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ workDate: todayHarare(), startTime: '17:00', endTime: '19:00', reason: '' });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [deciding, setDeciding] = useState<{ row: OvertimeRequest; status: 'APPROVED' | 'REJECTED' } | null>(null);
  const [remarks, setRemarks] = useState('');
  const [decideError, setDecideError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [month, setMonth] = useState(todayHarare().slice(0, 7));

  const refresh = async () => {
    try {
      setLoadError('');
      setRows(await overtimeService.list());
    } catch (e: any) {
      setLoadError(e?.message || 'Could not load overtime.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { refresh(); }, [user.id]);

  const mine = useMemo(() => rows.filter(r => r.employeeId === user.id), [rows, user.id]);
  const toApprove = useMemo(() => rows.filter(r => canDecide(user, r)), [rows, user]);
  const isAdmin = user.role === 'ADMIN' || user.role === 'HR';
  const others = useMemo(() => rows.filter(r => r.employeeId !== user.id), [rows, user.id]);
  const showTeam = isAdmin || others.length > 0;
  const teamMonth = useMemo(() => others.filter(r => r.workDate.startsWith(month)), [others, month]);
  const myMonthHours = approvedHours(mine.filter(r => r.workDate.startsWith(todayHarare().slice(0, 7))));
  const hours = overtimeHours(form.startTime, form.endTime);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateOvertime(form);
    if (err) { setFormError(err); return; }
    setSaving(true);
    setFormError('');
    try {
      await overtimeService.create({ ...form, employeeId: user.id, employeeName: user.name });
      setShowForm(false);
      setForm({ workDate: todayHarare(), startTime: '17:00', endTime: '19:00', reason: '' });
      await refresh();
    } catch (e: any) {
      setFormError(e?.message || 'Could not send your overtime.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDecision = async () => {
    if (!deciding) return;
    if (deciding.status === 'REJECTED' && !remarks.trim()) { setDecideError('Say why you are rejecting it.'); return; }
    setBusyId(deciding.row.id);
    setDecideError('');
    try {
      await overtimeService.decide(deciding.row.id, deciding.status, remarks);
      setDeciding(null);
      setRemarks('');
      await refresh();
    } catch (e: any) {
      setDecideError(e?.message || 'Could not save the decision.');
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (r: OvertimeRequest) => {
    setBusyId(r.id);
    try { await overtimeService.cancel(r.id); await refresh(); }
    catch (e: any) { setLoadError(e?.message || 'Could not cancel.'); }
    finally { setBusyId(null); }
  };

  if (loading) {
    return <div className="h-64 flex items-center justify-center"><Loader2 className="animate-spin text-primary" size={32} /></div>;
  }

  return (
    <div className="space-y-10 pb-20 animate-in fade-in duration-500">
      {loadError && (
        <div className="flex items-center gap-2 p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-sm">
          <AlertTriangle size={18} className="shrink-0" /> {loadError}
        </div>
      )}

      {/* My overtime */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900 flex items-center gap-2"><Timer className="text-primary" size={24} /> Overtime</h1>
            <p className="text-sm text-slate-500 mt-1">Log extra hours you worked. Your manager, HR or an admin approves them.</p>
          </div>
          {canWrite && !showForm && (
            <button onClick={() => { setShowForm(true); setFormError(''); }} className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-primary text-white rounded-2xl text-sm font-semibold shadow-sm hover:bg-primary-hover">
              <Plus size={18} /> Log overtime
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="p-5 bg-white border border-slate-100 rounded-3xl shadow-sm">
            <p className={label}>Approved this month</p>
            <p className="text-3xl font-semibold text-primary mt-2 tabular-nums">{formatHours(myMonthHours)}</p>
          </div>
          <div className="p-5 bg-white border border-slate-100 rounded-3xl shadow-sm">
            <p className={label}>Waiting</p>
            <p className="text-3xl font-semibold text-slate-900 mt-2 tabular-nums">{mine.filter(r => r.status === 'PENDING').length}</p>
          </div>
        </div>

        {showForm && (
          <form onSubmit={submit} className="p-6 bg-white border border-slate-100 rounded-3xl shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Log overtime</h2>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close" className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label htmlFor="ot-date" className={label}>Date worked</label>
                <input id="ot-date" type="date" max={todayHarare()} value={form.workDate} onChange={e => setForm({ ...form, workDate: e.target.value })} className={input} required />
              </div>
              <div className="space-y-1">
                <label htmlFor="ot-start" className={label}>Start time</label>
                <input id="ot-start" type="time" value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} className={input} required />
              </div>
              <div className="space-y-1">
                <label htmlFor="ot-end" className={label}>End time</label>
                <input id="ot-end" type="time" value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} className={input} required />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="ot-reason" className={label}>What was it for?</label>
              <textarea id="ot-reason" rows={3} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} className={input} placeholder="e.g. Finishing the Delta billboard print run" required />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm text-slate-600 flex items-center gap-2">
                <Clock size={16} className="text-primary" />
                Total: <span className="font-semibold text-slate-900 tabular-nums">{formatHours(hours)}</span>
                {form.endTime && form.startTime && form.endTime < form.startTime && <span className="text-slate-500">(past midnight)</span>}
              </p>
              <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-primary text-white rounded-2xl text-sm font-semibold disabled:opacity-60 hover:bg-primary-hover">
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Send for approval
              </button>
            </div>
            {formError && <p className="text-sm font-semibold text-rose-600">{formError}</p>}
          </form>
        )}

        <div className="bg-white border border-slate-100 rounded-3xl shadow-sm overflow-hidden">
          {mine.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">You haven't logged any overtime yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {mine.map(r => (
                <li key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{fmtDate(r.workDate)} · {r.startTime}–{r.endTime} · {formatHours(r.hours)}</p>
                    <p className="text-sm text-slate-600 mt-0.5 break-words">{r.reason}</p>
                    {(r.decidedByName || r.remarks) && r.status !== 'PENDING' && (
                      <p className="text-xs text-slate-500 mt-1">
                        {r.decidedByName && <>By {r.decidedByName}. </>}{r.remarks && <>“{r.remarks}”</>}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusPill s={r.status} />
                    {r.status === 'PENDING' && canWrite && (
                      <button onClick={() => cancel(r)} disabled={busyId === r.id} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Approvals */}
      {(toApprove.length > 0 || showTeam) && (
        <section className="space-y-5 pt-10 border-t border-slate-100">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">To approve</h2>
            <p className="text-sm text-slate-500 mt-1">{isAdmin ? 'Overtime logged by staff in your organization.' : 'Overtime logged by people who report to you.'}</p>
          </div>
          <div className="bg-white border border-slate-100 rounded-3xl shadow-sm overflow-hidden">
            {toApprove.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Nothing waiting for you.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {toApprove.map(r => (
                  <li key={r.id} className="p-5 flex flex-col md:flex-row md:items-center gap-3 justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{r.employeeName}</p>
                      <p className="text-sm text-slate-700">{fmtDate(r.workDate)} · {r.startTime}–{r.endTime} · <span className="font-semibold">{formatHours(r.hours)}</span></p>
                      <p className="text-sm text-slate-600 mt-0.5 break-words">{r.reason}</p>
                    </div>
                    {canWrite && (
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => { setDeciding({ row: r, status: 'REJECTED' }); setRemarks(''); setDecideError(''); }} className="px-4 py-2 rounded-xl border border-rose-200 text-rose-700 text-sm font-semibold hover:bg-rose-50">Reject</button>
                        <button onClick={() => { setDeciding({ row: r, status: 'APPROVED' }); setRemarks(''); setDecideError(''); }} className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-hover">Approve</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {showTeam && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-4">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Team overtime</h3>
                  <p className="text-sm text-slate-500 mt-1">Approved in this month: <span className="font-semibold text-slate-900">{formatHours(approvedHours(teamMonth))}</span></p>
                </div>
                <div className="space-y-1">
                  <label htmlFor="ot-month" className={label}>Month</label>
                  <input id="ot-month" type="month" value={month} onChange={e => setMonth(e.target.value)} className={input} />
                </div>
              </div>
              <div className="bg-white border border-slate-100 rounded-3xl shadow-sm overflow-x-auto">
                {teamMonth.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">No overtime logged in this month.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-widest text-slate-500 border-b border-slate-100">
                        <th className="px-5 py-3 font-semibold">Employee</th>
                        <th className="px-5 py-3 font-semibold">Date</th>
                        <th className="px-5 py-3 font-semibold">Time</th>
                        <th className="px-5 py-3 font-semibold text-right">Hours</th>
                        <th className="px-5 py-3 font-semibold">Status</th>
                        <th className="px-5 py-3 font-semibold">Decided by</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {teamMonth.map(r => (
                        <tr key={r.id} title={r.reason}>
                          <td className="px-5 py-3 font-semibold text-slate-900 whitespace-nowrap">{r.employeeName}</td>
                          <td className="px-5 py-3 text-slate-700 whitespace-nowrap">{fmtDate(r.workDate)}</td>
                          <td className="px-5 py-3 text-slate-700 whitespace-nowrap">{r.startTime}–{r.endTime}</td>
                          <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900">{formatHours(r.hours)}</td>
                          <td className="px-5 py-3"><StatusPill s={r.status} /></td>
                          <td className="px-5 py-3 text-slate-600 whitespace-nowrap">{r.decidedByName || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* Approve / reject dialog */}
      {deciding && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="ot-decide-title" className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-100 p-6 space-y-4">
            <h2 id="ot-decide-title" className="text-lg font-semibold text-slate-900">
              {deciding.status === 'APPROVED' ? 'Approve overtime' : 'Reject overtime'}
            </h2>
            <p className="text-sm text-slate-700">
              <span className="font-semibold">{deciding.row.employeeName}</span>, {fmtDate(deciding.row.workDate)}, {deciding.row.startTime}–{deciding.row.endTime} ({formatHours(deciding.row.hours)})
            </p>
            <p className="text-sm text-slate-600 italic break-words">“{deciding.row.reason}”</p>
            <div className="space-y-1">
              <label htmlFor="ot-remarks" className={label}>{deciding.status === 'REJECTED' ? 'Reason for rejecting (required)' : 'Note (optional)'}</label>
              <textarea id="ot-remarks" rows={3} value={remarks} onChange={e => setRemarks(e.target.value)} className={input} />
            </div>
            {decideError && <p className="text-sm font-semibold text-rose-600">{decideError}</p>}
            <div className="flex flex-col-reverse sm:flex-row gap-3">
              <button onClick={() => setDeciding(null)} className="flex-1 py-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50">Back</button>
              <button onClick={confirmDecision} disabled={busyId === deciding.row.id}
                className={`flex-1 py-3 rounded-xl text-white text-sm font-semibold disabled:opacity-60 ${deciding.status === 'APPROVED' ? 'bg-primary hover:bg-primary-hover' : 'bg-rose-600 hover:bg-rose-700'}`}>
                {busyId === deciding.row.id ? 'Saving…' : deciding.status === 'APPROVED' ? 'Approve' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Overtime;
