// Buttons that only count after a while under the finger, because they decide something for everybody. The official app does the same. They
// have their message in "data-hold" instead of "data-send", so a tap does nothing.

const LONG_ENOUGH = 1500; // milliseconds, as in the app and in style.css

/** Calls `onHeld` with such a button as soon as a finger has been down on it for long enough. */
export function watchHolds(onHeld: (button: HTMLElement) => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const follow = (button: HTMLElement | null): void => {
    clearTimeout(timer);
    document.body.toggleAttribute('data-holding', button !== null);
    if (button) timer = setTimeout(() => { if (button.isConnected) onHeld(button); }, LONG_ENOUGH); // it's gone if another screen has come
  };
  document.addEventListener('pointerdown', ({ target }) => follow((target as Element).closest<HTMLElement>('[data-hold]')));
  for (const end of ['pointerup', 'pointercancel'] as const) document.addEventListener(end, () => follow(null));
}
