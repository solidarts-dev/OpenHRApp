import { describe, it, expect } from 'vitest';
import { checkSickNoteFile, needsSickNote } from '../utils/sickNote';

describe("doctor's sick note", () => {
  it('is only needed for sick leave', () => {
    expect(needsSickNote('SICK')).toBe(true);
    expect(needsSickNote('ANNUAL')).toBe(false);
  });
  it('accepts photos and PDFs up to 10 MB', () => {
    expect(checkSickNoteFile({ name: 'note.jpg', type: 'image/jpeg', size: 200_000 })).toBeNull();
    expect(checkSickNoteFile({ name: 'note.pdf', type: 'application/pdf', size: 2_000_000 })).toBeNull();
    expect(checkSickNoteFile({ name: 'IMG_1.HEIC', type: '', size: 2_000_000 })).toBeNull();
  });
  it('rejects missing, wrong type, empty and too large files', () => {
    expect(checkSickNoteFile(null)).toMatch(/Attach/);
    expect(checkSickNoteFile({ name: 'note.docx', type: 'application/msword', size: 1000 })).toMatch(/photo/);
    expect(checkSickNoteFile({ name: 'note.jpg', type: 'image/jpeg', size: 0 })).toMatch(/empty/);
    expect(checkSickNoteFile({ name: 'note.jpg', type: 'image/jpeg', size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
  });
});
