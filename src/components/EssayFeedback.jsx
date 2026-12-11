import React, { useState } from 'react';
import { supabase, errText, fnErrText } from '../supabase.js';
import { t, getLang } from '../i18n.js';
import Icon from './Icon.jsx';

export const CRITERIA = {
  relevance: { en: 'Answering the question', ta: 'வினாவுக்கான பொருத்தம்' },
  tone: { en: 'Tone & feeling', ta: 'உணர்வும் தொனியும்' },
  structure: { en: 'Structure', ta: 'கட்டமைப்பு' },
  accuracy: { en: 'Language accuracy', ta: 'மொழிச் சரிநுட்பம்' },
  vocabulary: { en: 'Vocabulary & expression', ta: 'சொல்வளம்' },
  conventions: { en: 'Text type & register', ta: 'எழுத்து வகை' },
};
export const SECTIONS = [
  ['introduction', 'Introduction', 'முன்னுரை'],
  ['body', 'Body', 'பொருளுரை'],
  ['conclusion', 'Conclusion', 'முடிவுரை'],
];
const STATUS = {
  answered: { cls: 'yes', en: 'Answers the question', ta: 'வினாவுக்கு விடையளிக்கிறது' },
  partly_answered: { cls: 'part', en: 'Partly answers the question', ta: 'வினாவுக்குப் பகுதியளவில் விடையளிக்கிறது' },
  not_answered: { cls: 'no', en: 'Does not answer the question', ta: 'வினாவுக்கு விடையளிக்கவில்லை' },
  no_question: { cls: 'ask', en: 'Question not given', ta: 'வினா தரப்படவில்லை' },
};
const REGISTER = {
  formal: { en: 'Formal', ta: 'முறைசார் நடை' },
  semi_formal: { en: 'Semi-formal', ta: 'அரை முறைசார் நடை' },
  informal: { en: 'Informal, friendly', ta: 'முறைசாரா, நட்பு நடை' },
};
const MATCH = {
  strong: { cls: 'yes', en: 'Tone and feeling suit the task', ta: 'உணர்வும் தொனியும் பொருத்தமானவை' },
  partial: { cls: 'part', en: 'Tone and feeling partly suit the task', ta: 'உணர்வும் தொனியும் பகுதியளவில் பொருத்தமானவை' },
  weak: { cls: 'no', en: 'Tone and feeling do not suit the task yet', ta: 'உணர்வும் தொனியும் இன்னும் பொருந்தவில்லை' },
};
const POINT = { covered: 'Covered', partly: 'Partly', missing: 'Missing' };
const FEEL = { shown: 'Comes through', weak: 'Weak', missing: 'Missing' };
// A heading in both languages; in Tamil mode only the Tamil, so it is not shown twice.
const head = (en, ta) => (getLang() === 'ta' ? ta : `${t(en)} · ${ta}`);
const both = (o) => (getLang() === 'ta' ? `${o.ta} · ${o.en}` : `${o.en} · ${o.ta}`);

export const grade = (pct) => (pct >= 85 ? 'A+' : pct >= 75 ? 'A' : pct >= 65 ? 'B' : pct >= 55 ? 'C' : pct >= 45 ? 'D' : 'E');

// Examiner-style feedback: question check, introduction/body/conclusion, practice mark.
export default function EssayFeedback({ sub, canEdit, onRechecked }) {
  const [copied, setCopied] = useState(false);
  const e = sub.essay;
  const [q, setQ] = useState(sub.question || e?.inferred_question || '');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!e) return null;
  const st = STATUS[e.question_status] || STATUS.no_question;
  const task = e.task;
  const tf = e.tone_feeling;
  const hasTask = task && (task.purpose || task.audience || task.tone || task.feelings?.length || task.points?.length);
  const hasTone = tf && (tf.tone_found || tf.feedback || tf.feelings?.length || tf.slips?.length);
  const tm = MATCH[tf?.match];
  const pct = e.max ? Math.round((e.total / e.max) * 100) : null;

  async function recheck(question) {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('set_question', { sub: sub.id, q: question });
    if (error) { setMsg(t(errText(error))); setBusy(false); return; }
    const { error: fErr } = await supabase.functions.invoke('check-writing', { body: { submission_id: sub.id } });
    if (fErr) setMsg(t(await fnErrText(fErr, 'check-writing')));
    setBusy(false); setEditing(false);
    onRechecked?.();
  }

  return (
    <section className="card essay">
      <div className="essay-head">
        <div>
          <span className="kicker">{head('Examiner’s feedback', 'மதிப்பீட்டாளர் கருத்து')}</span>
          <h3>{t('How your essay is marked')}</h3>
        </div>
        {pct != null && (
          <div className="essay-mark" title={t('Practice mark, not an official exam mark')}>
            <b>{e.total}<small>/{e.max}</small></b>
            <span>{pct}% · {grade(pct)}</span>
          </div>
        )}
      </div>

      <div className={`qcheck ${st.cls}`}>
        <div className="qcheck-top"><b>{both(st)}</b></div>
        {sub.question && <p className="small"><span className="muted">{t('Question')}:</span> <span lang="ta">{sub.question}</span></p>}
        {e.question_feedback && <p>{e.question_feedback}</p>}
        {e.inferred_question && (
          <p className="inferred"><span className="muted small">{sub.question ? t('Your writing seems to answer this question instead:') : t('Your answer reflects this type of question:')}</span><br /><b lang="ta">{e.inferred_question}</b></p>
        )}
        {canEdit && (e.question_status === 'no_question' || e.question_status === 'not_answered' || editing) && (
          editing ? (
            <form className="form" onSubmit={(ev) => { ev.preventDefault(); recheck(q); }}>
              <label className="field">{t('Type the exact question or task you were given')}
                <textarea rows={3} value={q} maxLength={2000} onChange={(ev) => setQ(ev.target.value)} lang="ta" />
              </label>
              <div className="row wrap">
                <button className="btn primary" disabled={busy || !q.trim()}>{busy ? t('Checking…') : t('Save and mark again')}</button>
                <button type="button" className="btn" onClick={() => setEditing(false)}>{t('Cancel')}</button>
              </div>
            </form>
          ) : (
            <div className="row wrap">
              {e.question_status === 'no_question' && e.inferred_question && (
                <button className="btn primary small" disabled={busy} onClick={() => recheck(e.inferred_question)}>
                  <Icon name="check" size={15} stroke={2.4} />{busy ? t('Checking…') : t('Yes, that is my question')}</button>
              )}
              <button className="btn small" onClick={() => { setQ(sub.question || ''); setEditing(true); }}>{t('Enter the real question')}</button>
            </div>
          )
        )}
        {canEdit && !editing && e.question_status !== 'no_question' && e.question_status !== 'not_answered' && (
          <button className="link small" onClick={() => { setQ(sub.question || ''); setEditing(true); }}>{t('Change the question')}</button>
        )}
        {msg && <p className="small" role="status">{msg}</p>}
      </div>

      {hasTask && (
        <div className="essay-block task">
          <h4>{sub.question ? head('What the question asks for', 'வினா எதிர்பார்ப்பவை') : head('What this kind of task asks for', 'இவ்வகை எழுத்துப் பணி எதிர்பார்ப்பவை')}</h4>
          <dl className="task-grid">
            {task.purpose && <><dt>{t('Purpose')}</dt><dd>{task.purpose}</dd></>}
            {task.audience && <><dt>{t('Reader')}</dt><dd>{task.audience}</dd></>}
            {REGISTER[task.register] && <><dt>{t('Register')}</dt><dd>{both(REGISTER[task.register])}</dd></>}
            {task.tone && <><dt>{t('Tone needed')}</dt><dd>{task.tone}</dd></>}
            {task.feelings?.length > 0 && <><dt>{t('Feelings to convey')}</dt><dd className="feel-chips">{task.feelings.map((f, i) => <span key={i} className="chip">{f}</span>)}</dd></>}
          </dl>
          {task.points?.length > 0 && (
            <>
              <p className="label">{t('What the answer must include')}</p>
              <ul className="points">
                {task.points.map((p, i) => (
                  <li key={i}>
                    <span className={`pstat ${p.status}`}>{t(POINT[p.status] || 'Partly')}</span>
                    <span><b>{p.point}</b>{p.comment && <span className="small muted"> — {p.comment}</span>}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {hasTone && (
        <div className={`essay-block tone ${tm?.cls || ''}`}>
          <h4>{head('Tone and feeling', 'உணர்வும் தொனியும்')}</h4>
          {tm && <p className="tmatch"><b>{both(tm)}</b></p>}
          {tf.tone_found && <p><span className="muted small">{t('Tone of your writing')}:</span> {tf.tone_found}</p>}
          {tf.feelings?.length > 0 && (
            <ul className="points feelings">
              {tf.feelings.map((f, i) => (
                <li key={i}>
                  <span className={`pstat ${f.status}`}>{t(FEEL[f.status] || 'Weak')}</span>
                  <span>
                    <b>{f.feeling}</b>
                    {f.evidence && <q lang="ta">{f.evidence}</q>}
                    {f.comment && <span className="small fcomment">{f.comment}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {tf.slips?.length > 0 && (
            <>
              <p className="label">{t('Where the tone slips')}</p>
              <ul className="slips">
                {tf.slips.map((s, i) => (
                  <li key={i}>
                    <span className="slip-quote" lang="ta">{s.quote}</span>
                    {s.problem && <span className="small muted">{s.problem}</span>}
                    <span className="slip-better" lang="ta"><Icon name="arrow" size={14} />{s.better}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {tf.feedback && <p>{tf.feedback}</p>}
        </div>
      )}

      <div className="sections">
        {SECTIONS.map(([k, en, ta]) => {
          const s = e.sections?.[k];
          if (!s) return null;
          return (
            <article key={k} className={'esec' + (s.present ? '' : ' missing')}>
              <h4>{getLang() === 'ta' ? `${ta} · ${en}` : `${en} · ${ta}`}{!s.present && <span className="tag k-announcement">{t('Missing')}</span>}</h4>
              {s.what_you_wrote && <p className="small wyw"><span className="muted">{t('What you wrote')}:</span> {s.what_you_wrote}</p>}
              {s.strengths?.length > 0 && <ul className="good">{s.strengths.map((x, i) => <li key={i}><Icon name="check" size={14} stroke={2.6} />{x}</li>)}</ul>}
              {s.improvements?.length > 0 && <ul className="improve">{s.improvements.map((x, i) => <li key={i}><Icon name="arrow" size={14} />{x}</li>)}</ul>}
              {s.example && <p className="model" lang="ta"><span className="muted small">{t('Model sentence')}:</span><br />{s.example}</p>}
            </article>
          );
        })}
      </div>

      {e.rubric?.length > 0 && (
        <div className="rubric">
          <h4>{head('Marking criteria', 'மதிப்பீட்டு அளவுகோல்கள்')}</h4>
          {e.rubric.map((r) => (
            <div key={r.criterion} className="rrow">
              <span className="rname">{both(CRITERIA[r.criterion] || { en: r.criterion, ta: '' })}</span>
              <span className="rdots" aria-label={`${r.score}/5`}>{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= r.score ? 'on' : ''} />)}</span>
              <b className="rscore">{r.score}/5</b>
              {r.comment && <span className="rcomment small">{r.comment}</span>}
            </div>
          ))}
          <p className="small muted">{t('Practice mark, not an official exam mark')}</p>
        </div>
      )}

      {e.text_type_feedback && <div className="essay-block"><h4>{head('Text type', 'எழுத்து வகை')}</h4><p>{e.text_type_feedback}</p></div>}
      {e.overall && <div className="essay-block"><h4>{head('Overall', 'ஒட்டுமொத்தம்')}</h4><p>{e.overall}</p></div>}
      {e.next_steps?.length > 0 && (
        <div className="essay-block"><h4>{head('Next steps', 'அடுத்த படிகள்')}</h4><ol>{e.next_steps.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
      )}
      {e.rewrite?.text && (
        <div className="essay-block rewrite">
          <div className="row between wrap">
            <h4>{head('Model rewrite', 'மாதிரி மீள்வரைவு')}</h4>
            {canEdit !== false && (
              <button className="btn small noprint" onClick={async () => {
                try { await navigator.clipboard.writeText(e.rewrite.text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* not allowed */ }
              }}>{copied ? t('Copied!') : t('Copy')}</button>
            )}
          </div>
          <p className="small muted">{t('Your own ideas, rewritten the way a top-grade answer in Sri Lankan written Tamil would put them. Compare it with yours, then try rewriting your piece yourself.')}</p>
          <div className="rewrite-text" lang="ta">{e.rewrite.text}</div>
          {e.rewrite.key_changes?.length > 0 && (
            <>
              <p className="label">{t('What was improved')}</p>
              <ol className="small">{e.rewrite.key_changes.map((x, i) => <li key={i}>{x}</li>)}</ol>
            </>
          )}
        </div>
      )}
      {e.useful_phrases?.length > 0 && (
        <div className="essay-block"><h4>{head('Useful phrases', 'பயனுள்ள தொடர்கள்')}</h4>
          <ul className="phrases">{e.useful_phrases.map((p, i) => <li key={i}><b lang="ta">{p.tamil}</b><span className="small muted">{p.meaning}</span></li>)}</ul>
        </div>
      )}
    </section>
  );
}
