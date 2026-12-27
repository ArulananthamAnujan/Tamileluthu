import { supabase, supabaseUrl, supabaseKey } from '../supabase.js';

/**
 * Uploads one file to a Supabase Storage bucket and reports progress as it goes.
 * (supabase.storage.upload has no progress events, so this calls the same Storage
 * endpoint with XMLHttpRequest.) Resolves to { error: null } or { error: { message } }.
 */
export async function uploadWithProgress(bucket, path, file, { contentType, onProgress } = {}) {
  const { data } = await supabase.auth.getSession(); // refreshes an expired sign-in first
  const token = data?.session?.access_token;
  if (!token) return { error: { message: 'Please sign in again.' } };
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encoded}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', supabaseKey);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('cache-control', 'max-age=3600');
    xhr.setRequestHeader('Content-Type', contentType || file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded, e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress?.(file.size, file.size); resolve({ error: null }); return; }
      let message = '';
      try { const body = JSON.parse(xhr.responseText); message = body.message || body.error || ''; } catch { /* not JSON */ }
      if (!message && xhr.status === 413) message = 'Payload too large';
      resolve({ error: { message: message || `Upload failed (${xhr.status})`, status: xhr.status } });
    };
    xhr.onerror = () => resolve({ error: { message: 'Failed to fetch' } }); // shown as "check your internet connection"
    xhr.onabort = () => resolve({ error: { message: 'The upload was stopped.' } });
    xhr.send(file);
  });
}
