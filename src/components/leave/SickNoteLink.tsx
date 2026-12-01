import React, { useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { hrService } from '../../services/hrService';

// Opens the doctor's note attached to a sick leave request in a new tab.
export const SickNoteLink: React.FC<{ path?: string }> = ({ path }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!path) return null;

  const open = async () => {
    setBusy(true);
    setError('');
    // Open the tab first, inside the click, so phones don't block it as a pop-up.
    const tab = window.open('', '_blank');
    try {
      const url = await hrService.getSickNoteUrl(path);
      if (tab) tab.location.href = url; else window.location.href = url;
    } catch (e: any) {
      tab?.close();
      setError(e?.message || 'Could not open the sick note.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-light text-primary text-xs font-semibold hover:opacity-90 disabled:opacity-50"
      >
        {busy ? <RefreshCw size={14} className="animate-spin" /> : <FileText size={14} />} View doctor's note
      </button>
      {error && <p className="text-[11px] font-semibold text-rose-600 mt-1">{error}</p>}
    </div>
  );
};

export default SickNoteLink;
