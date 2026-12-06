import React, { useEffect, useState } from 'react';
import { supabase, errText } from '../supabase.js';
import { t } from '../i18n.js';
import { isoDay, addDays, fmtDay } from '../lib/util.js';
import { downloadCsv } from '../lib/csv.js';
import { loadSettings } from '../lib/settings.js';
import { SITE } from '../site.js';
import { money, useHash, go } from '../lib/util.js';
import { TEACHERS, teacherNames } from '../lib/scope.js';
import ClassTeachers from './ClassTeachers.jsx';

// Principal / school admin: whole-school overview, teachers, and school details.
export default function Admin({ ctx, onSettings }) {
  const { query } = useHash();
  const [tab, setTab] = useState(() => query.get('tab') || 'overview');
  const [waiting, setWaiting] = useState(0);
  useEffect(() => { if (query.get('tab')) setTab(query.get('tab')); }, [query.get('tab')]);
  useEffect(() => {
    if (!ctx.profile.is_admin) return;
    supabase.rpc('admin_accounts').then(({ data }) => {
      const n = (data || []).filter((a) => !a.approved).length;
      setWaiting(n);
      if (n && !query.get('tab')) setTab('approvals');
    });
  }, []);
  if (!ctx.profile.is_admin) return <div className="card"><p>{t('Only the school admin can open this page.')}</p></div>;
  return (
    <div className="stack">
      <div className="row between wrap">
        <h2 className="title">{t('School admin')} <span className="ta">· நிர்வாகம்</span></h2>
        <div className="tabs">
          <button className={tab === 'overview' ? 'on' : ''} onClick={() => setTab('overview')}>{t('Overview')}</button>
          <button className={tab === 'approvals' ? 'on' : ''} onClick={() => setTab('approvals')}>{t('Approvals')}{waiting ? ` (${waiting})` : ''}</button>
          <button className={tab === 'staff' ? 'on' : ''} onClick={() => setTab('staff')}>{t('Teachers')}</button>
          <button className={tab === 'subs' ? 'on' : ''} onClick={() => setTab('subs')}>{t('Subscriptions')}</button>
          <button className={tab === 'school' ? 'on' : ''} onClick={() => setTab('school')}>{t('School details')}</button>
          <button onClick={() => go('practice?tab=library')}>{t('Practice games')} ↗</button>
        </div>
      </div>
      {tab === 'overview' && <Overview me={ctx.profile} />}
      {tab === 'approvals' && <Approvals onCount={setWaiting} />}
      {tab === 'staff' && <Staff me={ctx.profile} />}
      {tab === 'subs' && <Subs />}
      {tab === 'school' && <School onSaved={onSettings} />}
    </div>
  );
}

function Overview({ me }) {
  const [rows, setRows] = useState(null);
  const [totals, setTotals] = useState({ students: 0, parents: 0 });
  const [move, setMove] = useState({ id: null, email: '' });
  const [msg, setMsg] = useState('');

  async function load() {
    const since = addDays(isoDay(), -30);
    const [c, m, l, a, d] = await Promise.all([
      supabase.from('classes').select(`id, name, join_code, teacher_id, ${TEACHERS}`).order('name'),
      supabase.from('class_members').select('class_id, student_id'),
      supabase.from('parent_links').select('parent_id, student_id'),
      supabase.from('attendance').select('class_id, status').gte('on_date', since),
      supabase.from('activities').select('class_id, on_date').order('on_date', { ascending: false }).limit(1000),
    ]);
    const members = m.data || []; const links = l.data || []; const att = a.data || []; const acts = d.data || [];
    const linked = new Set(links.map((x) => x.student_id));
    setTotals({ students: new Set(members.map((x) => x.student_id)).size, parents: new Set(links.map((x) => x.parent_id)).size });
    setRows((c.data || []).map((cls) => {
      const st = members.filter((x) => x.class_id === cls.id);
      const ca = att.filter((x) => x.class_id === cls.id);
      const present = ca.filter((x) => x.status === 'present' || x.status === 'late').length;
      return {
        ...cls, students: st.length, withParent: st.filter((x) => linked.has(x.student_id)).length,
        rate: ca.length ? Math.round((present / ca.length) * 100) : null,
        lastPost: acts.find((x) => x.class_id === cls.id)?.on_date,
      };
    }));
  }
  useEffect(() => { load(); }, []);

  async function reassign(e) {
    e.preventDefault(); setMsg('');
    const { data, error } = await supabase.rpc('admin_reassign_class', { cid: move.id, teacher_email: move.email });
    if (error) { setMsg(errText(error)); return; }
    setMsg(t('Class moved to {name}.', { name: data })); setMove({ id: move.id, email: '' }); load();
  }
  function exportCsv() {
    downloadCsv(`school-overview-${isoDay()}.csv`, [
      [t('Class'), t('Teachers'), t('Students'), t('With a parent linked'), t('Attendance (30 days)'), t('Last diary post')],
      ...(rows || []).map((r) => [r.name, teacherNames(r).join(', '), r.students, r.withParent, r.rate ?? '', r.lastPost || '']),
    ]);
  }

  if (!rows) return <p className="muted">{t('Loading…')}</p>;
  return (
    <>
      <div className="tiles">
        <div className="tile"><span className="tile-n">{rows.length}</span><span>{t('Classes')}</span></div>
        <div className="tile"><span className="tile-n">{totals.students}</span><span>{t('Students')}</span></div>
        <div className="tile"><span className="tile-n">{totals.parents}</span><span>{t('Parents linked')}</span></div>
        <div className="tile"><span className="tile-n">{rows.filter((r) => r.lastPost && r.lastPost >= addDays(isoDay(), -7)).length}/{rows.length}</span><span>{t('Classes active this week')}</span></div>
      </div>
      <section className="card">
        <div className="row between wrap"><h3>{t('All classes')}</h3><button className="btn small" onClick={exportCsv}>{t('Download CSV')}</button></div>
        {msg && <p className="small" role="status">{msg}</p>}
        <div className="tablewrap">
          <table className="table">
            <thead><tr><th>{t('Class')}</th><th>{t('Teachers')}</th><th className="num">{t('Students')}</th><th className="num">{t('With a parent linked')}</th><th className="num">{t('Attendance (30 days)')}</th><th>{t('Last diary post')}</th><th></th></tr></thead>
            <tbody>{rows.map((r) => (
              <React.Fragment key={r.id}>
                <tr>
                  <td><b>{r.name}</b><div className="small muted">{t('Code')} {r.join_code}</div></td>
                  <td>{teacherNames(r).join(', ') || '–'}</td>
                  <td className="num">{r.students}</td>
                  <td className={'num' + (r.students && r.withParent < r.students ? ' bad' : '')}>{r.withParent}/{r.students}</td>
                  <td className={'num' + (r.rate != null && r.rate < 80 ? ' bad' : '')}>{r.rate == null ? '–' : `${r.rate}%`}</td>
                  <td>{r.lastPost ? fmtDay(r.lastPost) : '–'}</td>
                  <td><button className="btn small" aria-expanded={move.id === r.id} onClick={() => { setMsg(''); setMove(move.id === r.id ? { id: null, email: '' } : { id: r.id, email: '' }); }}>{t('Teachers')}</button></td>
                </tr>
                {move.id === r.id && (
                  <tr><td colSpan={7}>
                    <div className="stack">
                      <ClassTeachers cls={r} me={me} admin bare onChanged={load} />
                      <p className="label">{t('Change main teacher')}</p>
                      <form className="row wrap" onSubmit={reassign}>
                        <input type="email" required value={move.email} onChange={(e) => setMove({ ...move, email: e.target.value })} placeholder={t('New teacher’s email')} className="grow" />
                        <button className="btn small primary">{t('Move class')}</button>
                        <button type="button" className="btn small" onClick={() => setMove({ id: null, email: '' })}>{t('Close')}</button>
                      </form>
                      <p className="muted small">{t('Moving the class makes that teacher its main teacher and takes it away from the current main teacher. Added teachers stay.')}</p>
                    </div>
                  </td></tr>
                )}
              </React.Fragment>
            ))}</tbody>
          </table>
        </div>
        <p className="muted small">{t('As admin you can see every class’s records. Only the class’s teachers write the diary, attendance, marks and reports.')}</p>
      </section>
    </>
  );
}

// New student and parent accounts wait here until the admin approves them.
function Approvals({ onCount }) {
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState('');

  async function load() {
    const { data, error } = await supabase.rpc('admin_accounts');
    if (error) { setMsg(errText(error)); setList([]); return; }
    setList(data || []);
    onCount((data || []).filter((a) => !a.approved).length);
  }
  useEffect(() => { load(); }, []);
  async function run(id, fn, args, ok) {
    setBusy(id); setMsg('');
    const { error } = await supabase.rpc(fn, args);
    setBusy('');
    if (error) { setMsg(errText(error)); return; }
    setMsg(ok); load();
  }

  if (!list) return <p className="muted">{t('Loading…')}</p>;
  const waiting = list.filter((a) => !a.approved);
  const q = find.trim().toLowerCase();
  const approved = list.filter((a) => a.approved && (!q || `${a.full_name} ${a.email}`.toLowerCase().includes(q)));
  const role = (r) => t(r === 'parent' ? 'Parent' : 'Student');
  const approveAll = async () => {
    if (!confirm(t('Approve all {n} waiting accounts?', { n: waiting.length }))) return;
    for (const a of waiting) {
      const { error } = await supabase.rpc('admin_set_approved', { uid: a.id, value: true });
      if (error) { setMsg(errText(error)); break; }
    }
    load();
  };

  return (
    <div className="stack">
      {msg && <p className="small" role="status">{msg}</p>}
      <section className="card">
        <div className="row between wrap">
          <h3>{t('Waiting for approval')} ({waiting.length})</h3>
          {waiting.length > 1 && <button className="btn small" onClick={approveAll}>{t('Approve all')}</button>}
        </div>
        {!waiting.length ? <p className="muted">{t('No one is waiting. New student and parent sign-ups will appear here.')}</p> : (
          <div className="tablewrap">
            <table className="table">
              <thead><tr><th>{t('Name')}</th><th>{t('Email')}</th><th>{t('Account')}</th><th>{t('Signed up')}</th><th></th></tr></thead>
              <tbody>{waiting.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.full_name || '–'}</b></td>
                  <td>{a.email}</td>
                  <td>{role(a.role)}</td>
                  <td>{fmtDay(a.created_at.slice(0, 10))}</td>
                  <td><div className="row wrap">
                    <button className="btn small primary" disabled={busy === a.id} onClick={() => run(a.id, 'admin_set_approved', { uid: a.id, value: true }, t('{name} is approved.', { name: a.full_name || a.email }))}>{t('Approve')}</button>
                    <button className="btn small" disabled={busy === a.id} onClick={() => confirm(t('Decline and delete the account for {email}?', { email: a.email })) && run(a.id, 'admin_decline', { uid: a.id }, t('Declined.'))}>{t('Decline')}</button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="muted small">{t('Teachers do not need approval: adding their email under Teachers already allows them. Declining deletes the waiting account.')}</p>
      </section>
      <section className="card">
        <div className="row between wrap">
          <h3>{t('Approved students and parents')} ({list.length - waiting.length})</h3>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Search name or email')} />
        </div>
        {!approved.length ? <p className="muted">{t('No accounts found.')}</p> : (
          <div className="tablewrap">
            <table className="table">
              <thead><tr><th>{t('Name')}</th><th>{t('Email')}</th><th>{t('Account')}</th><th>{t('Classes')} / {t('Children')}</th><th></th></tr></thead>
              <tbody>{approved.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.full_name || '–'}</b></td>
                  <td>{a.email}</td>
                  <td>{role(a.role)}</td>
                  <td className="small">{(a.role === 'parent' ? a.children : a.classes) || '–'}</td>
                  <td><button className="btn small" disabled={busy === a.id} onClick={() => confirm(t('Block {name}? They will not be able to use the site until you approve them again.', { name: a.full_name || a.email })) && run(a.id, 'admin_set_approved', { uid: a.id, value: false }, t('Blocked.'))}>{t('Block')}</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="muted small">{t('A blocked account moves back to the waiting list, where you can approve it again.')}</p>
      </section>
    </div>
  );
}

function Staff({ me }) {
  const [list, setList] = useState(null);
  const [email, setEmail] = useState('');
  const [admin, setAdmin] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    const { data, error } = await supabase.rpc('admin_staff');
    if (error) setMsg(errText(error));
    setList(data || []);
  }
  useEffect(() => { load(); }, []);
  async function run(fn, args, ok) {
    setMsg('');
    const { error } = await supabase.rpc(fn, args);
    if (error) { setMsg(errText(error)); return; }
    setMsg(ok); load();
  }

  return (
    <div className="grid2">
      <section className="card">
        <h3>{t('Teachers')}</h3>
        {msg && <p className="small" role="status">{msg}</p>}
        {!list ? <p className="muted">{t('Loading…')}</p> : (
          <div className="tablewrap">
            <table className="table">
              <thead><tr><th>{t('Email')}</th><th>{t('Name')}</th><th className="num">{t('Classes')}</th><th>{t('Admin')}</th><th></th></tr></thead>
              <tbody>{list.map((s) => (
                <tr key={s.email}>
                  <td>{s.email}</td>
                  <td>{s.full_name || <span className="muted small">{t('Not signed up yet')}</span>}</td>
                  <td className="num">{s.user_id ? s.classes : '–'}</td>
                  <td><input type="checkbox" checked={s.is_admin} disabled={s.user_id === me.id}
                    onChange={(e) => run('admin_set_admin', { target_email: s.email, value: e.target.checked }, t('Saved.'))} aria-label={t('Admin')} /></td>
                  <td>{s.user_id !== me.id && <button className="btn small" onClick={() => confirm(t('Remove {email} from the teacher list?', { email: s.email })) && run('admin_remove_teacher', { old_email: s.email }, t('Removed.'))}>{t('Remove')}</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="muted small">{t('Removing an email stops new teacher sign-ups with it. Move their classes to another teacher first; to delete an existing login completely, use Supabase → Authentication.')}</p>
      </section>
      <aside className="card">
        <h3>{t('Add a teacher')}</h3>
        <form className="form" onSubmit={(e) => { e.preventDefault(); run('admin_add_teacher', { new_email: email, make_admin: admin }, t('Added. They can now create a Teacher account with this email.')); setEmail(''); setAdmin(false); }}>
          <label className="field">{t('Email')}<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="row small check"><input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> {t('Also make them a school admin')}</label>
          <button className="btn primary">{t('Add teacher')}</button>
        </form>
      </aside>
    </div>
  );
}

const IMG = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function School({ onSaved }) {
  const [f, setF] = useState(null);
  const [files, setFiles] = useState({ logo: null, hero: null });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.from('school_settings').select('*').eq('id', 1).maybeSingle().then(({ data }) => setF(data || {}));
  }, []);
  if (!f) return <p className="muted">{t('Loading…')}</p>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function upload(file) {
    const ext = IMG[file.type];
    if (!ext) throw new Error(t('Use a JPG, PNG or WebP image.'));
    if (file.size > 5 * 1024 * 1024) throw new Error(t('Images must be under 5 MB.'));
    const path = `${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('branding').upload(path, file, { contentType: file.type });
    if (error) throw error;
    return path;
  }
  async function save(e) {
    e.preventDefault(); setMsg(''); setBusy(true);
    try {
      const row = {
        school_name: (f.school_name || '').trim(), school_name_ta: (f.school_name_ta || '').trim(), tagline: (f.tagline || '').trim(),
        about: (f.about || '').trim(), contact_email: (f.contact_email || '').trim() || null, contact_phone: (f.contact_phone || '').trim() || null,
        address: (f.address || '').trim() || null, whatsapp_url: (f.whatsapp_url || '').trim() || null,
        logo_path: f.logo_path || null, hero_path: f.hero_path || null, updated_at: new Date().toISOString(),
      };
      // Optional writing-check limits (0 = no limit); only once that migration has been applied.
      if (f.tamil_standard !== undefined) row.tamil_standard = f.tamil_standard;
      if (f.check_limit_hour !== undefined) {
        for (const k of ['check_limit_hour', 'check_limit_day', 'check_limit_per_writing']) row[k] = Math.max(0, Math.floor(Number(f[k]) || 0));
      }
      if (row.whatsapp_url && !/^https:\/\/(chat\.whatsapp\.com|wa\.me|whatsapp\.com)\//i.test(row.whatsapp_url)) throw new Error(t('The WhatsApp link should start with https://chat.whatsapp.com/'));
      if (files.logo) row.logo_path = await upload(files.logo);
      if (files.hero) row.hero_path = await upload(files.hero);
      const { error } = await supabase.from('school_settings').update(row).eq('id', 1);
      if (error) throw error;
      const old = [files.logo && f.logo_path, files.hero && f.hero_path].filter(Boolean);
      if (old.length) await supabase.storage.from('branding').remove(old);
      setF({ ...f, ...row }); setFiles({ logo: null, hero: null });
      await loadSettings(); onSaved?.();
      setMsg(t('Saved. The website now shows these details.'));
    } catch (e2) { setMsg(errText(e2)); }
    setBusy(false);
  }

  return (
    <form className="grid2" onSubmit={save}>
      <section className="card form">
        <h3>{t('School details')}</h3>
        <label className="field">{t('School name (English)')}<input value={f.school_name || ''} onChange={set('school_name')} maxLength={120} placeholder={t('Leave empty to show no school name')} /></label>
        <label className="field">{t('School name (Tamil)')}<input value={f.school_name_ta || ''} onChange={set('school_name_ta')} maxLength={120} placeholder="தமிழ்ப் பள்ளி" /></label>
        <label className="field">{t('Short welcome line (home page)')}<textarea rows={2} value={f.tagline || ''} onChange={set('tagline')} maxLength={400} /></label>
        <label className="field">{t('About the school')}<textarea rows={5} value={f.about || ''} onChange={set('about')} maxLength={3000} placeholder={t('When and where classes run, year levels, history of the school…')} /></label>
        <div className="row wrap">
          <label className="field grow">{t('Contact email')}<input type="email" value={f.contact_email || ''} onChange={set('contact_email')} /></label>
          <label className="field grow">{t('Contact phone')}<input value={f.contact_phone || ''} onChange={set('contact_phone')} maxLength={40} /></label>
        </div>
        <label className="field">{t('Address (where classes are held)')}<input value={f.address || ''} onChange={set('address')} maxLength={300} /></label>
        <label className="field">{t('WhatsApp group invite link')}<input value={f.whatsapp_url || ''} onChange={set('whatsapp_url')} placeholder="https://chat.whatsapp.com/…" /></label>
        {f.tamil_standard !== undefined && (
          <label className="field">{t('Marking standard for written Tamil')}
            <select value={f.tamil_standard} onChange={set('tamil_standard')}>
              <option value="sri_lankan">{t('Sri Lankan written Tamil (default)')}</option>
              <option value="indian">{t('Tamil Nadu (Indian) written Tamil')}</option>
              <option value="international">{t('Both accepted equally')}</option>
            </select>
          </label>
        )}
        {f.check_limit_hour !== undefined && (
          <fieldset className="limits">
            <legend>{t('Writing check limits per person (0 = no limit)')}</legend>
            <div className="row wrap">
              <label className="field">{t('Per hour')}<input type="number" min="0" value={f.check_limit_hour ?? 0} onChange={set('check_limit_hour')} /></label>
              <label className="field">{t('Per day')}<input type="number" min="0" value={f.check_limit_day ?? 0} onChange={set('check_limit_day')} /></label>
              <label className="field">{t('Retries per piece of writing')}<input type="number" min="0" value={f.check_limit_per_writing ?? 0} onChange={set('check_limit_per_writing')} /></label>
            </div>
            <p className="small muted">{t('Every check is paid for on your AI models account. Leave these at 0 for no limit; set them only if checks are being wasted. You can also set a monthly spending cap in your AI models account.')}</p>
          </fieldset>
        )}
      </section>
      <aside className="stack">
        <section className="card form">
          <h3>{t('Logo and photo')}</h3>
          <div className="brandprev">
            <span className="logo-mark big">{files.logo ? <img src={URL.createObjectURL(files.logo)} alt="" /> : SITE.logoUrl ? <img src={SITE.logoUrl} alt="" /> : 'அ'}</span>
            <label className="field grow">{t('Logo (square, JPG/PNG)')}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFiles({ ...files, logo: e.target.files?.[0] || null })} /></label>
          </div>
          {(files.hero || SITE.heroUrl) && <img className="heroprev" src={files.hero ? URL.createObjectURL(files.hero) : SITE.heroUrl} alt="" />}
          <label className="field">{t('School photo for the home page (wide, JPG)')}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFiles({ ...files, hero: e.target.files?.[0] || null })} /></label>
          <p className="muted small">{t('Only use photos where every family has agreed to their child appearing online.')}</p>
        </section>
        {msg && <p className="card notice small" role="status">{msg}</p>}
        <button className="btn primary big" disabled={busy}>{busy ? t('Saving…') : t('Save school details')}</button>
      </aside>
    </form>
  );
}

function Subs() {
  const [f, setF] = useState(null);
  const [plans, setPlans] = useState(null);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [grant, setGrant] = useState({ id: null, months: 1, memo: '', plan: '' });

  async function load() {
    const [st, pl, students, subs, members] = await Promise.all([
      supabase.from('school_settings').select('sub_required, sub_currency, sub_trial_checks').eq('id', 1).maybeSingle(),
      supabase.from('sub_plans').select('*').order('sort').order('price_cents'),
      supabase.from('profiles').select('id, full_name').eq('role', 'student').order('full_name'),
      supabase.from('subscriptions').select('*'),
      supabase.from('class_members').select('student_id, classes(name)'),
    ]);
    if (st.error || pl.error) { setMsg(t('Run the subscription plans database update (20261111000000_subscription_plans.sql) first.')); setF({}); setPlans([]); setRows([]); return; }
    setF(st.data);
    setPlans((pl.data || []).map((p) => ({ ...p, price: (p.price_cents / 100).toFixed(2) })));
    const bySub = Object.fromEntries((subs.data || []).map((x) => [x.student_id, x]));
    const cls = {};
    (members.data || []).forEach((m) => { if (m.classes) (cls[m.student_id] ||= []).push(m.classes.name); });
    setRows((students.data || []).map((p) => ({ ...p, sub: bySub[p.id], classes: (cls[p.id] || []).join(', ') })));
  }
  useEffect(() => { load(); }, []);

  async function saveSettings(e) {
    e.preventDefault(); setMsg('');
    const { error } = await supabase.from('school_settings').update({
      sub_required: Boolean(f.sub_required), sub_currency: (f.sub_currency || 'aud').toLowerCase(),
      sub_trial_checks: Math.max(0, Math.floor(Number(f.sub_trial_checks) || 0)), updated_at: new Date().toISOString(),
    }).eq('id', 1);
    setMsg(error ? errText(error) : t('Saved.'));
  }
  const setPlan = (i, k, v) => setPlans(plans.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  async function savePlan(p) {
    setMsg('');
    const cents = Math.round(Number(p.price) * 100);
    const n = Math.floor(Number(p.checks_per_month));
    if (!p.name.trim()) { setMsg(t('Give the plan a name.')); return; }
    if (!(cents >= 50)) { setMsg(t('The monthly price must be at least 0.50.')); return; }
    if (!(n >= 1)) { setMsg(t('A plan needs at least 1 check a month.')); return; }
    const row = { name: p.name.trim(), name_ta: (p.name_ta || '').trim(), checks_per_month: n, price_cents: cents,
      active: Boolean(p.active), sort: Number(p.sort) || 0, updated_at: new Date().toISOString() };
    const { error } = p.isNew
      ? await supabase.from('sub_plans').insert({ id: p.id, ...row })
      : await supabase.from('sub_plans').update(row).eq('id', p.id);
    if (error) { setMsg(errText(error)); return; }
    setMsg(t('Plan saved. New subscriptions use it; families already subscribed keep the price and checks they signed up for.'));
    load();
  }
  function addPlan() {
    setPlans([...plans, { id: `plan-${Date.now().toString(36)}`, name: '', name_ta: '', checks_per_month: 10, price: '', active: true,
      sort: plans.length + 1, isNew: true }]);
  }
  async function giveAccess(e) {
    e.preventDefault(); setMsg('');
    const months = Number(grant.months);
    const { data, error } = await supabase.rpc('admin_grant_plan', { sid: grant.id, plan: grant.plan || null, months, memo: grant.memo });
    if (error) { setMsg(errText(error)); return; }
    setMsg(months ? t('Access given until {date}.', { date: fmtDay(String(data).slice(0, 10)) }) : t('Access removed.'));
    setGrant({ id: null, months: 1, memo: '', plan: '' }); load();
  }

  if (!f || !rows || !plans) return <p className="muted">{t('Loading…')}</p>;
  const cur = f.sub_currency || 'aud';
  const now = new Date().toISOString();
  const isActive = (s) => s && ['active', 'manual', 'past_due'].includes(s.status) && (!s.current_period_end || s.current_period_end > now);
  const active = rows.filter((r) => isActive(r.sub));
  const cardRows = active.filter((r) => r.sub.status !== 'manual');
  const planById = Object.fromEntries(plans.map((p) => [p.id, p]));
  const income = cardRows.reduce((sum, r) => sum + (planById[r.sub.plan_id]?.price_cents || 0), 0);
  const shown = rows.filter((r) => !q || `${r.full_name} ${r.classes}`.toLowerCase().includes(q.toLowerCase()));
  const firstPlan = plans.find((p) => p.active && !p.isNew)?.id || '';

  return (
    <div className="stack">
      <div className="tiles">
        <div className="tile"><span className="tile-n">{active.length}/{rows.length}</span><span>{t('Students with access')}</span></div>
        <div className="tile"><span className="tile-n">{cardRows.length}</span><span>{t('Paying by card')}</span></div>
        <div className="tile"><span className="tile-n">{active.length - cardRows.length}</span><span>{t('Paid at school')}</span></div>
        <div className="tile"><span className="tile-n">{income ? money(income, cur) : '0'}</span><span>{t('Card income per month (approx.)')}</span></div>
      </div>
      {msg && <p className="card notice small" role="status">{msg}</p>}

      <section className="card">
        <div className="row between wrap"><h3>{t('Plans')}</h3><button className="btn small" onClick={addPlan}>+ {t('Add a plan')}</button></div>
        <div className="tablewrap"><table className="table">
          <thead><tr><th>{t('Name')}</th><th>{t('Name (Tamil)')}</th><th className="num">{t('Checks a month')}</th><th className="num">{t('Price a month')} ({cur.toUpperCase()})</th><th className="num">{t('Per check')}</th><th>{t('Shown')}</th><th></th></tr></thead>
          <tbody>{plans.map((p, i) => (
            <tr key={p.id}>
              <td><input value={p.name} maxLength={60} onChange={(e) => setPlan(i, 'name', e.target.value)} style={{ width: '8em' }} aria-label={t('Name')} /></td>
              <td><input value={p.name_ta || ''} maxLength={60} onChange={(e) => setPlan(i, 'name_ta', e.target.value)} style={{ width: '8em' }} aria-label={t('Name (Tamil)')} /></td>
              <td className="num"><input type="number" min="1" value={p.checks_per_month} onChange={(e) => setPlan(i, 'checks_per_month', e.target.value)} style={{ width: '5em' }} aria-label={t('Checks a month')} /></td>
              <td className="num"><input type="number" min="0.5" step="0.5" value={p.price} onChange={(e) => setPlan(i, 'price', e.target.value)} style={{ width: '7.5em' }} aria-label={t('Price a month')} /></td>
              <td className="num small muted">{Number(p.price) > 0 && Number(p.checks_per_month) > 0 ? money(Math.round((Number(p.price) * 100) / Number(p.checks_per_month)), cur) : '–'}</td>
              <td><input type="checkbox" checked={Boolean(p.active)} onChange={(e) => setPlan(i, 'active', e.target.checked)} aria-label={t('Shown')} /></td>
              <td><button className="btn small primary" onClick={() => savePlan(p)}>{t('Save')}</button></td>
            </tr>
          ))}</tbody>
        </table></div>
        <p className="muted small">{t('Families choose one of the shown plans. Untick “Shown” to stop offering a plan; families already on it keep it. Price and check changes apply to new subscriptions only.')}</p>
      </section>

      <div className="grid2">
        <section className="card">
          <div className="row between wrap"><h3>{t('Students')}</h3>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by student name')} aria-label={t('Search by student name')} /></div>
          <div className="tablewrap"><table className="table">
            <thead><tr><th>{t('Student')}</th><th>{t('Status')}</th><th>{t('Plan')}</th><th>{t('Until')}</th><th></th></tr></thead>
            <tbody>{shown.map((r) => {
              const s = r.sub; const on = isActive(s); const pl = planById[s?.plan_id];
              return (
                <React.Fragment key={r.id}>
                  <tr>
                    <td>{r.full_name}<div className="small muted">{r.classes}</div></td>
                    <td>{!s ? <span className="status">{t('Not subscribed')}</span>
                      : on ? <span className="status s-checked">{s.status === 'manual' ? t('Paid at school') : s.status === 'past_due' ? t('Payment problem') : t('Card')}</span>
                      : <span className="status s-error">{t('Ended')}</span>}{s?.note ? <div className="small muted">{s.note}</div> : null}</td>
                    <td className="small">{on && pl ? `${pl.name} · ${s.checks_per_month || pl.checks_per_month}` : '–'}</td>
                    <td>{s?.current_period_end ? fmtDay(s.current_period_end.slice(0, 10)) : '–'}</td>
                    <td><button className="btn small" onClick={() => setGrant({ id: r.id, months: 1, memo: '', plan: (on && s.plan_id) || firstPlan })}>{t('Give access')}</button></td>
                  </tr>
                  {grant.id === r.id && (
                    <tr><td colSpan={5}>
                      <form className="row wrap" onSubmit={giveAccess}>
                        <label className="row small">{t('Plan')}
                          <select value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value })}>
                            {plans.filter((p) => !p.isNew).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.checks_per_month} · {money(p.price_cents, cur)}</option>)}
                          </select>
                        </label>
                        <label className="row small">{t('Months')}<input type="number" min="0" max="24" value={grant.months} onChange={(e) => setGrant({ ...grant, months: e.target.value })} style={{ width: '5em' }} /></label>
                        <input value={grant.memo} maxLength={200} onChange={(e) => setGrant({ ...grant, memo: e.target.value })} placeholder={t('Note, e.g. Cash, receipt 104')} className="grow" />
                        <button className="btn small primary">{Number(grant.months) ? t('Give access') : t('Remove access')}</button>
                        <button type="button" className="btn small" onClick={() => setGrant({ id: null, months: 1, memo: '', plan: '' })}>{t('Cancel')}</button>
                      </form>
                      <p className="small muted">{t('For families who pay the school directly. The plan’s checks reset every month. 0 months removes access given by hand (card subscriptions are cancelled by the family or in Stripe).')}</p>
                    </td></tr>
                  )}
                </React.Fragment>
              );
            })}</tbody>
          </table></div>
        </section>
        <form className="card form" onSubmit={saveSettings}>
          <h3>{t('Settings')}</h3>
          <label className="row small check"><input type="checkbox" checked={Boolean(f.sub_required)} onChange={(e) => setF({ ...f, sub_required: e.target.checked })} /> {t('Students need a subscription to use the writing checker')}</label>
          <label className="field">{t('Currency')}<input value={f.sub_currency || 'aud'} maxLength={3} onChange={(e) => setF({ ...f, sub_currency: e.target.value })} style={{ width: '5em', textTransform: 'uppercase' }} /></label>
          <label className="field">{t('Free trial checks for new students')}<input type="number" min="0" value={f.sub_trial_checks ?? 0} onChange={(e) => setF({ ...f, sub_trial_checks: e.target.value })} style={{ width: '7em' }} /></label>
          <button className="btn primary">{t('Save')}</button>
          <p className="small muted">{t('Teachers never pay. Homework, attendance, marks and reports stay free for every family; only the AI writing checker needs a subscription.')}</p>
        </form>
      </div>
    </div>
  );
}
