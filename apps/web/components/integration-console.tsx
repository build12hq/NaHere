'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { AuthSession, Resource } from '@repo/contracts';
import { accountRequest, apiRequest, cookieRequest, setSession } from '@/lib/api';
import catalog from '../../../docs/endpoint-examples.json';
import styles from './reference.module.css';

function samplePath(index: number, address: string | null) {
  const operation = catalog.operations[index]!;
  const parameters: Record<string,string> = { ...catalog.parameters, ...(address && { id: address }) };
  return operation.path.replace(/\{(\w+)\}/g, (_, key: string) => parameters[key] ?? "")
    .replace(/^\//, '') + operation.query;
}

export function IntegrationConsole() {
  const address = useSearchParams().get('address');
  const [fixtures, setFixtures] = useState(false);
  const previewEnabled = process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_NAHERE_FIXTURES === 'true';
  const [index, setIndex] = useState(0);
  const [path, setPath] = useState('');
  const [payload, setPayload] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = catalog.operations[index]!;
  return <section>
    <p>Use synthetic inputs for integration. Replace sample IDs and tokens with values from your development session.</p>
    <form onSubmit={async event => {
      event.preventDefault();
      if (['DELETE','PATCH'].includes(operation.method) && !window.confirm('Apply this change to the entered development resource?')) return;
      if (path.startsWith('/') || path.includes('://') || path.includes('..') || path.includes('\\')) {
        return setResult('Enter a relative API endpoint path.');
      }
      if (previewEnabled && fixtures) return setResult(JSON.stringify(operation.response, null, 2));
      setBusy(true);
      setResult('');
      try {
        const body: unknown = payload.trim() ? JSON.parse(payload) : undefined;
        let response: unknown;
        if (operation.actor.includes('csrf') || operation.actor === 'cookie') {
          const action = operation.path.slice(1);
          response = await cookieRequest(action, body, operation.actor === 'bearer+csrf');
          if (response && typeof response === 'object' && 'data' in response) setSession((response as Resource<AuthSession>).data);
          if (action.includes('logout')) setSession(null);
        } else {
          const send = operation.actor === 'public' ? apiRequest : accountRequest;
          response = await send(path, { method: operation.method, body: body === undefined ? undefined : JSON.stringify(body) });
        }
        setResult(operation.path.startsWith('/auth/') ? 'Session operation successful.' : response === undefined ? '204 No Content' : JSON.stringify(response, null, 2));
      } catch (error) { setResult(error instanceof Error ? error.message : 'Request failed.'); }
      finally { setBusy(false); }
    }}>
      <label>Endpoint<select value={index} onChange={event => {
        const next = Number(event.target.value);
        setIndex(next);
        setPath(samplePath(next, address));
        const body = catalog.operations[next]!.body;
        setPayload(body === null ? '' : JSON.stringify(body, null, 2));
        setResult('');
      }}>{catalog.operations.map((entry, i) => <option key={entry.method + entry.path} value={i}>{entry.method} {entry.path}</option>)}</select></label>
      <p>{operation.action} · {operation.actor}</p>
      <label>Relative path<input value={path} onChange={event => setPath(event.target.value)}/></label>
      <label>Request JSON<textarea rows={8} value={payload} onChange={event => setPayload(event.target.value)}/></label>
      {previewEnabled && <label>Use synthetic fixture response<input type="checkbox" checked={fixtures} onChange={event => setFixtures(event.target.checked)}/></label>}
      <button disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
    </form>
    {result && <pre className={styles.card} role="status">{result}</pre>}
  </section>;
}
