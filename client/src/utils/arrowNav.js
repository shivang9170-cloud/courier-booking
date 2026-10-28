// Arrow keys move the cursor between the boxes and buttons of a data-entry screen (Booking, Manifest), as in a desktop
// program: ← → ↑ ↓ go to the nearest box / button that way (← / → past the end of a row: the previous / next one).
// In a text box ← / → first move through the text and leave it at its start / end; a multi-line address keeps ↑ / ↓
// inside it until its first / last line. An open drop-down keeps its arrows; a closed one is opened by typing in it.
// Use: <Card onKeyDownCapture={arrowNav}> — capture, so a number box does not step its value on ↑ / ↓ first.
// Inside a popup (Other Charges) the cursor stays in the popup.

const DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** a box / button the cursor may go to */
function usable(el) {
  if (el.disabled || el.offsetParent === null || el.tabIndex < 0) return false;
  if (el.tagName === 'INPUT' && ['hidden', 'radio', 'checkbox'].includes(el.type)) return false;
  if (el.closest('.ant-select-dropdown, .ant-picker-dropdown')) return false;
  if (el.readOnly && !el.closest('.ant-select, .ant-picker')) return false;
  return true;
}

/** the place a box takes on the screen: its whole field (caption + box), grid cell or the element itself */
const placeOf = (el) => (el.closest('.ant-form-item') || el.closest('td') || el).getBoundingClientRect();

/** in a text box: does this arrow leave it (caret at that edge, all of it selected, or empty)? */
function leavesText(el, dir) {
  if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return true;
  const v = el.value ?? '';
  let s; let e;
  try { s = el.selectionStart; e = el.selectionEnd; } catch { return true; }
  if (s === null || s === undefined) return true;
  const all = s === 0 && e === v.length;
  if (dir === 'left') return !v || all || (s === 0 && e === 0);
  if (dir === 'right') return !v || all || (s === v.length && e === v.length);
  if (el.tagName === 'TEXTAREA' && v.includes('\n')) return dir === 'up' ? !v.slice(0, s).includes('\n') : !v.slice(e).includes('\n');
  return true;
}

/** the nearest usable element that way (left / right: on the same row only) */
function nearest(from, list, dir) {
  const a = placeOf(from);
  let best = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = placeOf(el);
    if (b.left === a.left && b.top === a.top && b.width === a.width) continue;   // the same field
    const sameRow = b.top < a.bottom - 2 && b.bottom > a.top + 2;
    const overlapX = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
    let score;
    if (dir === 'right') { if (!sameRow || b.left < a.right - 2) continue; score = b.left - a.right; }
    else if (dir === 'left') { if (!sameRow || b.right > a.left + 2) continue; score = a.left - b.right; }
    else if (dir === 'down') { if (b.top < a.bottom - 2) continue; score = (b.top - a.bottom) + overlapX * 2; }
    else { if (b.bottom > a.top + 2) continue; score = (a.top - b.bottom) + overlapX * 2; }
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

export function arrowNav(e) {
  const dir = DIRS[e.key];
  if (!dir || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const t = e.target;
  if (!(t instanceof HTMLElement) || !t.matches('input, textarea, button')) return;
  // an open drop-down's list keeps its arrows
  if (t.getAttribute('aria-expanded') === 'true') return;
  if (t.closest('.ant-picker') && document.querySelector('.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)')) return;
  if (!leavesText(t, dir)) return;

  const root = t.closest('.ant-modal-content') || e.currentTarget;
  const list = [...root.querySelectorAll('input, textarea, button')].filter(usable);
  let next = nearest(t, list, dir);
  if (!next && (dir === 'left' || dir === 'right')) {
    const i = list.indexOf(t);
    next = list[i + (dir === 'right' ? 1 : -1)];
  }
  if (!next) return;
  e.preventDefault();
  e.stopPropagation();
  next.focus();
  if (next.tagName !== 'BUTTON' && !next.closest('.ant-select') && typeof next.select === 'function') next.select();
}
