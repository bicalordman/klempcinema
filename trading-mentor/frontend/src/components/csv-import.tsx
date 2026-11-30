'use client';

import { ChangeEvent, FormEvent, useState } from 'react';
import { post } from '@/lib/api';
import type { ImportOutcome } from '@/lib/types';
import { Field, Notice } from './ui';

export const MAX_IMPORT_CHARS = 1_000_000;

export function CsvImport({ onImported }: { onImported: () => void }) {
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ImportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) {
      setError('Soubor je příliš velký (max. 1 MB).');
      return;
    }
    setError(null);
    setFileName(file.name);
    setContent(await file.text());
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!content.trim()) {
      setError('Vlož CSV obsah nebo vyber soubor.');
      return;
    }
    setBusy(true);
    try {
      const out = await post<ImportOutcome>('/journal/import', { plugin: 'generic-csv', content });
      setResult(out);
      if (out.rowsImported > 0) onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import selhal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} aria-label="Import CSV">
      <p className="muted small">
        Obecné CSV s hlavičkou (např. <code>symbol, side, open_time, close_time, open_price, close_price, qty, ticket</code>). Importér rozpozná oddělovač
        <code>,</code> nebo <code>;</code>. Formáty konkrétních brokerů: NOT IMPLEMENTED. Duplicitní řádky (podle ticketu) se přeskočí.
      </p>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {result ? (
        <Notice kind={result.rowsImported > 0 ? 'success' : 'warn'}>
          Importováno {result.rowsImported} z {result.rowsTotal} řádků, přeskočeno {result.rowsSkipped}.
          {result.errors.length > 0 ? (
            <ul className="bullets">
              {result.errors.slice(0, 10).map((e) => (
                <li key={`${e.line}-${e.message}`}>Řádek {e.line}: {e.message}</li>
              ))}
            </ul>
          ) : null}
        </Notice>
      ) : null}
      <Field label="Soubor CSV">
        <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} />
      </Field>
      {fileName ? <p className="muted small">Načteno: {fileName}</p> : null}
      <Field label="Nebo vlož obsah">
        <textarea value={content} onChange={(e) => setContent(e.target.value)} maxLength={MAX_IMPORT_CHARS} style={{ minHeight: 140, fontFamily: 'ui-monospace, monospace' }} />
      </Field>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Importuji…' : 'Importovat'}
      </button>
    </form>
  );
}
