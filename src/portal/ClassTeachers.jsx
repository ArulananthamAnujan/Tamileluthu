import React, { useState } from 'react';
import { supabase, errText } from '../supabase.js';
import { teacherList } from '../lib/scope.js';
import { t } from '../i18n.js';

// The teachers of one class. The main teacher (who created the class) and the
// school admin add or remove teachers; an added teacher can leave the class.
// The database enforces all of this; the buttons only follow it.
export default function ClassTeachers({ cls, me, admin = false, onChanged, bare = false }) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const list = teacherList(cls);
  const manage = admin || cls.teacher_id === me.id;

  async function add(e) {
    e.preventDefault(); setMsg('');
    if (!email.trim()) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('add_class_teacher', { cid: cls.id, teacher_email: email.trim() });
    setBusy(false);
    if (error) { setMsg(t(errText(error))); return; }
    setEmail(''); setMsg(t('{name} now teaches this class.', { name: data }));
    onChanged?.();
  }
  async function remove(teacher) {
    const self = teacher.id === me.id;
    if (!confirm(self ? t('Leave this class? You will no longer see its students or records.') : t('Remove {name} from this class?', { name: teacher.full_name || t('this teacher') }))) return;
    setMsg('');
    const { error } = await supabase.rpc('remove_class_teacher', { cid: cls.id, tid: teacher.id });
    if (error) { setMsg(t(errText(error))); return; }
    onChanged?.();
  }

  const body = (
    <>
      <ul className="plain">{list.map((x) => (
        <li key={x.id} className="row between wrap">
          <span>
            {x.full_name || '–'}
            {x.id === me.id && <span className="small muted"> ({t('you')})</span>}
            {x.main && <> <span className="tag">{t('main teacher')}</span></>}
          </span>
          {!x.main && (manage || x.id === me.id) && (
            <button className="btn small" onClick={() => remove(x)}>{x.id === me.id ? t('Leave class') : t('Remove')}</button>
          )}
        </li>
      ))}</ul>
      {manage ? (
        <form className="row wrap" onSubmit={add}>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="grow"
            placeholder={t('Teacher’s email')} aria-label={t('Teacher’s email')} autoComplete="off" />
          <button className="btn small primary" disabled={busy}>{t('Add teacher')}</button>
        </form>
      ) : <p className="muted small">{t('Only the main teacher or the school admin can add or remove teachers.')}</p>}
      {msg && <p className="small" role="status">{msg}</p>}
      {manage && <p className="muted small">{t('Added teachers can do everything in this class except rename or delete it. They need a teacher account on the school’s teacher list.')}</p>}
    </>
  );
  if (bare) return body;
  return (
    <section className="card">
      <h3>{t('Teachers of this class')}</h3>
      {body}
    </section>
  );
}
