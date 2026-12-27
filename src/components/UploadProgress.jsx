import React, { useEffect } from 'react';
import { t } from '../i18n.js';
import { fmtSize } from '../lib/media.js';

// Progress bar for file uploads: { name, index, count, loaded, total }, or null when idle.
// While it shows, the browser asks before leaving the page, so an upload is not cut off.
export default function UploadProgress({ p }) {
  const active = Boolean(p);
  useEffect(() => {
    if (!active) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
  if (!p) return null;
  const pct = p.total ? Math.min(100, Math.floor((p.loaded / p.total) * 100)) : 0;
  const done = p.total > 0 && p.loaded >= p.total;
  return (
    <div className="card upload-progress" role="status" aria-live="polite">
      <div className="row between up-head">
        <b className="up-name">{done ? t('Saving {name}…', { name: p.name }) : t('Uploading {name}…', { name: p.name })}</b>
        <span className="up-pct">{pct}%</span>
      </div>
      <div className="up-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={p.name}>
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="row between small muted">
        <span>{t('{a} of {b}', { a: fmtSize(p.loaded) || '0 KB', b: fmtSize(p.total) || '0 KB' })}</span>
        {p.count > 1 && <span>{t('File {a} of {b}', { a: p.index, b: p.count })}</span>}
      </div>
      <span className="small muted">{t('Please keep this page open until the upload finishes.')}</span>
    </div>
  );
}
