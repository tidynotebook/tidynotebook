/**
 * The one scroll lock of the page. The drawer and the dialogs over it close in
 * any order, so the page scrolls again when the last of them lets go.
 */
let holders = 0;

/** Stops the scroll of the page, and answers the end of it. */
export function lockPageScroll(): () => void {
  holders += 1;
  document.body.style.overflow = 'hidden';
  return () => {
    holders -= 1;
    if (holders === 0) document.body.style.overflow = '';
  };
}
