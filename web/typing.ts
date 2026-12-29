// Types in place of the browser, so that there's nothing to undo. When somebody shakes an iPhone after typing, it asks if it should undo that,
// even if the field is gone by then, and the page hears nothing of the shakes meanwhile. But it only undoes what the browser has typed itself.

type Field = Pick<HTMLInputElement, 'value' | 'maxLength' | 'selectionStart' | 'selectionEnd' | 'setRangeText'>;

/** What each of these deletes in front of the cursor: a letter with its accents, a word, or everything. The key does more if it's held for long. */
const DELETED: Readonly<Record<string, RegExp>> = {
  deleteContentBackward: /\P{M}?\p{M}*$/u, deleteWordBackward: /\S*\s*$/, deleteSoftLineBackward: /.*$/, deleteHardLineBackward: /.*$/,
};

/** Only iPhones and iPads undo something when they're shaken, and only their browsers know this style. */
export const undoesWhenShaken = (): boolean => globalThis.CSS?.supports('-webkit-touch-callout', 'none') ?? false;

/** Changes the field as the player wants. Returns false if that's something unusual. Then the browser has to do it. */
export function edit(field: Field, { inputType, data }: Pick<InputEvent, 'inputType' | 'data'>): boolean {
  const { value, maxLength, selectionStart: start, selectionEnd: end } = field;
  if (start === null || end === null) return false;
  if ((inputType === 'insertText' || inputType === 'insertFromPaste') && data !== null) {
    const letters = [...data];
    while (letters.length > 0 && value.length - (end - start) + letters.join('').length > maxLength) letters.pop();
    field.setRangeText(letters.join(''), start, end, 'end');
    return true;
  }
  const deleted = DELETED[inputType];
  if (!deleted) return false;
  field.setRangeText('', start < end ? start : start - deleted.exec(value.slice(0, start))![0].length, end, 'end');
  return true;
}
