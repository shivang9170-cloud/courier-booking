// Shared pieces of the courier screens: the small labelled box (F), the clock, select defaults, a beep for scans and the
// CSV export of a list. Every courier screen is one dense page in the style of the courier software the client knows.
import { useEffect, useState } from 'react';
import dayjs from 'dayjs';

/** one box: a small label over the input; span = columns of 24 */
export function F({ label, span = 3, req, auto, keyBox, ok, children }) {
  return (
    <div className={`cb-f${auto ? ' cb-auto' : ''}${keyBox ? ' cb-key' : ''}${ok ? ' cb-ok' : ''}`} style={{ gridColumn: `span ${span}` }}>
      <label className={req ? 'req' : undefined}>{label}</label>
      {children}
    </div>
  );
}

export function Clock({ render }) {
  const [now, setNow] = useState(dayjs());
  useEffect(() => { const t = setInterval(() => setNow(dayjs()), 1000); return () => clearInterval(t); }, []);
  return render(now);
}

export const sel = (options) => ({ size: 'small', options, showSearch: true, optionFilterProp: 'label', popupMatchSelectWidth: false });
export const upper = (v) => (typeof v === 'string' ? v.toUpperCase() : v);
export const num = (v) => Number(v) || 0;
export const money = (v) => num(v).toFixed(2);
export const auto = { readOnly: true, tabIndex: -1, size: 'small' };

// a scan is heard, not only seen: a short high beep when it is taken, a low double buzz when it is refused
let audio = null;
export function beep(ok = true) {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const play = (freq, at, len) => {
      const o = audio.createOscillator(); const g = audio.createGain();
      o.frequency.value = freq; o.type = ok ? 'sine' : 'square';
      g.gain.setValueAtTime(0.15, audio.currentTime + at);
      o.connect(g); g.connect(audio.destination);
      o.start(audio.currentTime + at); o.stop(audio.currentTime + at + len);
    };
    if (ok) play(1400, 0, 0.08); else { play(220, 0, 0.15); play(220, 0.2, 0.15); }
  } catch { /* no sound on this machine */ }
}

/** a list as a CSV file the browser saves (Export List) */
export function exportCsv(fileName, columns, rows) {
  const cell = (v) => {
    const t = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const text = [columns.map((c) => cell(c.title)), ...rows.map((r) => columns.map((c) => cell(typeof c.value === 'function' ? c.value(r) : r[c.dataIndex])))]
    .map((line) => line.join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${fileName || 'list'}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
