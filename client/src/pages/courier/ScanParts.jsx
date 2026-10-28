// The parts every courier scan screen is made of: the header (title, who, branch, clock), the scan box (scanner or keyboard
// + Enter → the screen's check → beep and a big ✓ / ✗ line), a compact list, and the Export List / Refresh bar.
import { useRef, useState } from 'react';
import { App, Button, Input, Table } from 'antd';
import { errorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { Clock, beep, exportCsv } from './ui.jsx';

export function CourierHead({ title, sub }) {
  const { user } = useAuth();
  return (
    <div className="cb-head">
      <h2>{title}{sub && <span className="cb-sub">{sub}</span>}</h2>
      <div className="cb-who">
        <b>{user.userName ?? user.userId}</b><br />
        {user.currentBranch?.code} · {user.currentBranch?.name} · <Clock render={(now) => now.format('HH:mm:ss')} />
      </div>
    </div>
  );
}

/**
 * The scan box. onScan(code) checks and saves; it returns a line to show (taken) or throws (refused — the error is
 * shown and heard). The box is emptied and keeps the cursor after every scan, so a scanner can go on and on.
 */
export function useScanner(onScan) {
  const { message } = App.useApp();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);   // { ok, text }
  const ref = useRef(null);
  async function scan(raw) {
    const code = String(raw ?? '').trim().toUpperCase();
    if (!code || busy) return;
    setBusy(true);
    try {
      const text = await onScan(code);
      beep(true);
      setResult({ ok: true, text: text || `${code} ✓` });
    } catch (err) {
      beep(false);
      const text = err?.message && !err.response ? err.message : errorMessage(err);
      setResult({ ok: false, text: `${code}: ${text}` });
      message.error(text);
    } finally {
      setBusy(false);
      setValue('');
      setTimeout(() => ref.current?.focus(), 0);
    }
  }
  return { value, setValue, busy, result, setResult, ref, scan, focus: () => ref.current?.focus() };
}

export function ScanBox({ scanner, id, placeholder, disabled }) {
  return (
    <Input id={id} ref={scanner.ref} size="small" className="cb-scan" autoComplete="off" disabled={disabled} placeholder={placeholder}
      value={scanner.value} onChange={(e) => scanner.setValue(e.target.value.toUpperCase())}
      onPressEnter={(e) => { e.preventDefault(); e.stopPropagation(); scanner.scan(scanner.value); }} />
  );
}

export function ScanResult({ scanner }) {
  if (!scanner.result) return null;
  return <div className={`cb-result ${scanner.result.ok ? 'ok' : 'bad'}`}>{scanner.result.ok ? '✓ ' : '✗ '}{scanner.result.text}</div>;
}

/** a compact list; columns as antd Table columns (dataIndex / render) */
export function ScanTable({ columns, rows, rowKey, height = 180, empty = 'Nothing yet', onRow, selectedKey }) {
  return (
    <Table className="cb-table" size="small" bordered pagination={false} rowKey={rowKey} dataSource={rows} columns={columns}
      scroll={{ y: height, x: 'max-content' }} locale={{ emptyText: empty }} onRow={onRow}
      rowClassName={(r) => (selectedKey !== undefined && (typeof rowKey === 'function' ? rowKey(r) : r[rowKey]) === selectedKey ? 'ant-table-row-selected' : '')} />
  );
}

/** Export List (a CSV the browser saves) and Refresh */
export function ExportBar({ fileName, columns, rows, onRefresh }) {
  const [name, setName] = useState(fileName);
  const plain = columns.filter((c) => c.title && (c.dataIndex || c.value));
  return (
    <div className="cb-exportbar">
      <span>File</span>
      <Input size="small" value={name} onChange={(e) => setName(e.target.value)} style={{ width: 140 }} />
      <Button size="small" className="cb-orange" onClick={() => exportCsv(name, plain, rows)} disabled={!rows.length}>Export List</Button>
      {onRefresh && <Button size="small" type="link" onClick={onRefresh} style={{ marginLeft: 'auto' }}>Refresh</Button>}
    </div>
  );
}
