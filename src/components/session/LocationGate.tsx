import React from 'react';
import { MapPin, RefreshCw } from 'lucide-react';
import { LocationAccess } from '../../utils/locationAccess';

interface Props {
  access: LocationAccess;
  onAllow: () => void;
  onLogout: () => void;
  /** True while the browser is being asked. */
  asking?: boolean;
  /** How many times the browser has been asked; shows a "still blocked" note after a retry. */
  attempts?: number;
}

/** Full-screen block shown until the browser allows location. */
const LocationGate: React.FC<Props> = ({ access, onAllow, onLogout, asking = false, attempts = 0 }) => {
  const denied = access === 'denied';
  const unsupported = access === 'unsupported';
  const busy = access === 'checking' || asking;

  return (
    <div className="fixed inset-0 z-[110] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="loc-title"
        aria-describedby="loc-desc"
        className="w-full max-w-md bg-white rounded-xl shadow-xl border border-slate-100 p-6 my-auto"
      >
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-lg bg-primary-light text-primary flex items-center justify-center shrink-0">
            <MapPin size={20} />
          </div>
          <h2 id="loc-title" className="text-lg font-semibold text-slate-900">
            {unsupported ? 'Location not available' : 'Turn on location'}
          </h2>
        </div>

        <p id="loc-desc" className="text-sm text-slate-600 leading-relaxed">
          {unsupported
            ? "This browser can't share your location, which Solid Arts HR needs. Open hr.solidarts.co.zw in Chrome or Safari instead."
            : denied
              ? 'Location is blocked for this site. Solid Arts HR needs your location to work, so allow it in your settings and come back.'
              : 'Solid Arts HR needs your location to record attendance. Tap Allow location, then choose Allow when your browser asks.'}
        </p>

        {denied && attempts > 1 && !asking && (
          <p role="status" className="mt-3 text-sm font-semibold text-rose-600">
            Location is still blocked. Check the steps below, then tap Try again.
          </p>
        )}

        {denied && (
          <ol className="mt-4 space-y-2 text-sm text-slate-700 list-decimal pl-5">
            <li><span className="font-semibold">Android (Chrome):</span> tap the icon left of the web address, then Permissions or Site settings &gt; Location &gt; <span className="font-semibold">Allow</span>. Make sure phone Location is on.</li>
            <li><span className="font-semibold">iPhone:</span> Settings &gt; Privacy &amp; Security &gt; Location Services on, then Settings &gt; Apps &gt; Safari (or Chrome) &gt; Location &gt; <span className="font-semibold">Allow</span>.</li>
            <li><span className="font-semibold">Computer:</span> click the icon left of the web address and set Location to <span className="font-semibold">Allow</span>.</li>
          </ol>
        )}

        <div className="mt-6 flex flex-col-reverse sm:flex-row gap-3">
          <button
            type="button"
            onClick={onLogout}
            className="flex-1 py-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Log out
          </button>
          {!unsupported && (
            <button
              type="button"
              onClick={onAllow}
              disabled={busy}
              className="flex-1 py-3 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {busy ? <><RefreshCw size={16} className="animate-spin" /> Checking…</> : denied ? 'Try again' : 'Allow location'}
            </button>
          )}
        </div>

        {denied && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 w-full text-center text-xs font-semibold text-slate-500 underline underline-offset-2 hover:text-slate-700"
          >
            Still stuck? Reload the page
          </button>
        )}
      </div>
    </div>
  );
};

export default LocationGate;
