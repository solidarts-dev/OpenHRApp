// Doctor's sick note rules for sick leave (migration 0060 creates the bucket and policies).

export const SICK_NOTE_BUCKET = 'leave-documents';
export const SICK_NOTE_MAX_BYTES = 10 * 1024 * 1024;
export const SICK_NOTE_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';

const ALLOWED = SICK_NOTE_ACCEPT.split(',');

/** True when this leave type needs a doctor's note attached. */
export const needsSickNote = (type: string): boolean => type.toUpperCase() === 'SICK';

/** Returns an error message, or null when the file is fine. */
export const checkSickNoteFile = (file: { type: string; size: number; name: string } | null | undefined): string | null => {
  if (!file) return "Attach your doctor's sick note.";
  const ext = file.name.toLowerCase().split('.').pop() || '';
  const typeOk = ALLOWED.includes(file.type) || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'pdf'].includes(ext);
  if (!typeOk) return 'The sick note must be a photo (JPG, PNG, WEBP, HEIC) or a PDF.';
  if (file.size > SICK_NOTE_MAX_BYTES) return 'The sick note must be 10 MB or smaller.';
  if (file.size === 0) return 'That file is empty. Choose the sick note again.';
  return null;
};
