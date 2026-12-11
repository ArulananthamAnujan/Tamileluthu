import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEssay, ESSAY_SCHEMA, RUBRIC } from '../supabase/functions/check-writing/essay.mjs';
import { readFileSync } from 'node:fs';

// The screen's criterion labels (a .jsx file, so read as text).
const screen = readFileSync(new URL('../src/components/EssayFeedback.jsx', import.meta.url), 'utf8');
const criteria = screen.slice(screen.indexOf('export const CRITERIA'), screen.indexOf('};', screen.indexOf('export const CRITERIA')));

const reply = {
  task: {
    purpose: 'To thank the principal and ask for a Tamil reading corner.',
    audience: 'The school principal',
    register: 'formal',
    tone: 'respectful, grateful and polite',
    feelings: ['gratitude', 'hope', ''],
    points: [
      { point: 'Thank the principal', status: 'covered', comment: '"நன்றி"' },
      { point: 'Explain the need', status: 'nonsense', comment: '' },
      { point: '', status: 'missing', comment: 'dropped: no point' },
    ],
  },
  question_status: 'answered',
  question_feedback: 'Answers both parts.',
  inferred_question: '',
  tone_feeling: {
    tone_found: 'Mostly polite, but one demand: "தாருங்கள்".',
    match: 'partial',
    feelings: [
      { feeling: 'gratitude', status: 'shown', evidence: 'மனமார்ந்த நன்றி', comment: 'Sincere.' },
      { feeling: 'hope', status: 'odd', evidence: '', comment: 'Add a sentence about what the corner will mean.' },
    ],
    slips: [
      { quote: 'இடம் தாருங்கள்', problem: 'Too demanding for a principal.', better: 'இடம் வழங்குமாறு பணிவுடன் கேட்டுக்கொள்கிறேன்' },
      { quote: 'no better wording', problem: 'dropped', better: '' },
    ],
    feedback: 'The principal will feel thanked, but the request sounds like an order.',
  },
  text_type_feedback: 'Add the date.',
  sections: { introduction: { present: true, what_you_wrote: 'x', strengths: ['a'], improvements: ['b'], example: 'c' } },
  rubric: [
    { criterion: 'accuracy', score: 3.6, comment: '' },
    { criterion: 'tone', score: 9, comment: 'too high, clamped' },
    { criterion: 'relevance', score: -2, comment: '' },
    { criterion: 'tone', score: 1, comment: 'duplicate, dropped' },
    { criterion: 'made_up', score: 5, comment: 'unknown, dropped' },
  ],
  overall: 'Well done.',
  next_steps: ['Use பணிவுடன் in requests.'],
  useful_phrases: [{ tamil: 'பணிவுடன் கேட்டுக்கொள்கிறேன்', meaning: 'I humbly request' }, { tamil: '', meaning: 'dropped' }],
};

test('keeps the task, tone and feeling findings, with only known labels', () => {
  const e = cleanEssay(reply);
  assert.equal(e.task.register, 'formal');
  assert.deepEqual(e.task.feelings, ['gratitude', 'hope']);
  assert.deepEqual(e.task.points.map((p) => p.status), ['covered', 'partly']);
  assert.equal(e.tone_feeling.match, 'partial');
  assert.deepEqual(e.tone_feeling.feelings.map((f) => f.status), ['shown', 'weak']);
  assert.equal(e.tone_feeling.slips.length, 1);
  assert.match(e.tone_feeling.slips[0].better, /பணிவுடன்/);
  assert.equal(e.useful_phrases.length, 1);
});

test('marks out of 5 per criterion, in a fixed order, tone included', () => {
  const e = cleanEssay(reply);
  assert.deepEqual(e.rubric.map((r) => [r.criterion, r.score]), [['relevance', 0], ['tone', 5], ['accuracy', 4]]);
  assert.equal(e.total, 9);
  assert.equal(e.max, 15);
});

test('copes with a missing or broken reply', () => {
  for (const bad of [null, {}, { task: 'x', tone_feeling: [], rubric: 'x', sections: null }]) {
    const e = cleanEssay(bad);
    assert.equal(e.question_status, 'no_question');
    assert.equal(e.task.register, '');
    assert.equal(e.tone_feeling.match, '');
    assert.deepEqual(e.rubric, []);
    assert.equal(e.max, 0);
  }
});

test('the schema asks for the task first and every field, and every criterion has a label', () => {
  assert.equal(Object.keys(ESSAY_SCHEMA.properties)[0], 'task');
  const walk = (s) => {
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === 'array') walk(s.items);
  };
  walk(ESSAY_SCHEMA);
  for (const c of RUBRIC) assert.match(criteria, new RegExp(`\\n  ${c}: \\{ en: '[^']+', ta: '[^']+' \\}`), c);
});
