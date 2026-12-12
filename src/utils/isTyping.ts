/** True while the person is typing in a form field (an update reload would lose it). */
export const isTyping = (): boolean => {
  const el = typeof document !== 'undefined' ? document.activeElement : null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable ||
    (tag === 'INPUT' && !['button', 'submit', 'checkbox', 'radio', 'range', 'color', 'file'].includes((el as HTMLInputElement).type));
};
