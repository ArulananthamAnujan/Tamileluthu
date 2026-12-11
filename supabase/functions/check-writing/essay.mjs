// The examiner's assessment: what the AI is asked to return, and how the reply is
// tidied before it is saved. Kept in plain JavaScript so it can be tested with node.

// Marking criteria, in the order they are shown. Each is marked out of 5.
export const RUBRIC = ['relevance', 'tone', 'structure', 'vocabulary', 'accuracy', 'conventions'];
export const REGISTERS = ['formal', 'semi_formal', 'informal'];
export const POINT_STATUS = ['covered', 'partly', 'missing'];
export const FEELING_STATUS = ['shown', 'weak', 'missing'];
export const TONE_MATCH = ['strong', 'partial', 'weak'];
export const QUESTION_STATUS = ['answered', 'partly_answered', 'not_answered', 'no_question'];

const strings = { type: 'array', items: { type: 'string' } };
const obj = (props) => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });

const SECTION = obj({
  present: { type: 'boolean' },
  what_you_wrote: { type: 'string' },
  strengths: strings,
  improvements: strings,
  example: { type: 'string' },
});

export const ESSAY_SCHEMA = obj({
  // What the question needs, worked out before the writing is judged.
  task: obj({
    purpose: { type: 'string' },
    audience: { type: 'string' },
    register: { type: 'string', enum: REGISTERS },
    tone: { type: 'string' },
    feelings: strings,
    points: {
      type: 'array',
      items: obj({ point: { type: 'string' }, status: { type: 'string', enum: POINT_STATUS }, comment: { type: 'string' } }),
    },
  }),
  question_status: { type: 'string', enum: QUESTION_STATUS },
  question_feedback: { type: 'string' },
  inferred_question: { type: 'string' },
  // Does the writing carry the tone and feelings the task needs?
  tone_feeling: obj({
    tone_found: { type: 'string' },
    match: { type: 'string', enum: TONE_MATCH },
    feelings: {
      type: 'array',
      items: obj({ feeling: { type: 'string' }, status: { type: 'string', enum: FEELING_STATUS }, evidence: { type: 'string' }, comment: { type: 'string' } }),
    },
    slips: {
      type: 'array',
      items: obj({ quote: { type: 'string' }, problem: { type: 'string' }, better: { type: 'string' } }),
    },
    feedback: { type: 'string' },
  }),
  text_type_feedback: { type: 'string' },
  sections: obj({ introduction: SECTION, body: SECTION, conclusion: SECTION }),
  rubric: {
    type: 'array',
    items: obj({ criterion: { type: 'string', enum: RUBRIC }, score: { type: 'integer' }, comment: { type: 'string' } }),
  },
  overall: { type: 'string' },
  next_steps: strings,
  useful_phrases: {
    type: 'array',
    items: obj({ tamil: { type: 'string' }, meaning: { type: 'string' } }),
  },
});

const str = (v, n = 2000) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const list = (v, n = 6, len = 600) => (Array.isArray(v) ? v.map((x) => str(x, len)).filter(Boolean).slice(0, n) : []);
const oneOf = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const rows = (v, n, map, keep) => (Array.isArray(v) ? v.slice(0, n).map((x) => map(x || {})).filter(keep) : []);

// Keep the assessment tidy: scores 0–5, known criteria in a fixed order, known labels, short lists.
export function cleanEssay(e) {
  const section = (x) => ({
    present: Boolean(x?.present), what_you_wrote: str(x?.what_you_wrote, 1200),
    strengths: list(x?.strengths, 4), improvements: list(x?.improvements, 5), example: str(x?.example, 800),
  });
  const seen = new Set();
  const rubric = (Array.isArray(e?.rubric) ? e.rubric : [])
    .filter((r) => RUBRIC.includes(r?.criterion) && !seen.has(r.criterion) && seen.add(r.criterion))
    .map((r) => ({ criterion: r.criterion, score: Math.max(0, Math.min(5, Math.round(Number(r.score) || 0))), comment: str(r.comment, 600) }))
    .sort((a, b) => RUBRIC.indexOf(a.criterion) - RUBRIC.indexOf(b.criterion));
  const t = e?.task || {};
  const task = {
    purpose: str(t.purpose, 600),
    audience: str(t.audience, 600),
    register: oneOf(t.register, REGISTERS, ''),
    tone: str(t.tone, 300),
    feelings: list(t.feelings, 6, 120),
    points: rows(t.points, 8, (p) => ({ point: str(p.point, 400), status: oneOf(p.status, POINT_STATUS, 'partly'), comment: str(p.comment, 600) }), (p) => p.point),
  };
  const f = e?.tone_feeling || {};
  const tone_feeling = {
    tone_found: str(f.tone_found, 800),
    match: oneOf(f.match, TONE_MATCH, ''),
    feelings: rows(f.feelings, 6, (x) => ({ feeling: str(x.feeling, 120), status: oneOf(x.status, FEELING_STATUS, 'weak'), evidence: str(x.evidence, 400), comment: str(x.comment, 600) }), (x) => x.feeling),
    slips: rows(f.slips, 6, (x) => ({ quote: str(x.quote, 400), problem: str(x.problem, 400), better: str(x.better, 600) }), (x) => x.quote && x.better),
    feedback: str(f.feedback, 1500),
  };
  return {
    task,
    question_status: oneOf(e?.question_status, QUESTION_STATUS, 'no_question'),
    question_feedback: str(e?.question_feedback), inferred_question: str(e?.inferred_question, 600),
    tone_feeling,
    text_type_feedback: str(e?.text_type_feedback),
    sections: { introduction: section(e?.sections?.introduction), body: section(e?.sections?.body), conclusion: section(e?.sections?.conclusion) },
    rubric, total: rubric.reduce((a, r) => a + r.score, 0), max: rubric.length * 5,
    overall: str(e?.overall), next_steps: list(e?.next_steps, 6),
    useful_phrases: rows(e?.useful_phrases, 8, (p) => ({ tamil: str(p.tamil, 200), meaning: str(p.meaning, 300) }), (p) => p.tamil),
  };
}
