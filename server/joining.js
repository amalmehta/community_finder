'use strict';
/* community_finder — joining: what someone writes before they can see other
 * members, and the rules that decide whether it will do.
 *
 * Nobody reads these by hand. What can be told from the words is told here,
 * and each refusal says what to change: too short, the same words over and
 * over, the same answer twice, one already written by somebody else, or a
 * link or phone number where an answer should be.
 */

const QUESTIONS = [
  { id: 'hoping', ask: 'What are you hoping to find here?',
    hint: 'Two or three walking friends near me. I moved in spring and work from home.' },
  { id: 'bring', ask: 'What would you bring to a group?',
    hint: 'I turn up, I cook, and I do not mind being the one who books the table.' }
];

const FREE_TIMES = [
  { id: 'weekday-days', label: 'Weekday daytimes' },
  { id: 'weekday-evenings', label: 'Weekday evenings' },
  { id: 'saturdays', label: 'Saturdays' },
  { id: 'sundays', label: 'Sundays' }
];

const GROUND_RULES = [
  'Turn up when you say you will.',
  'Tell people as soon as you know you can’t.',
  'Be yourself: your own name, your own face, your own words.'
];

const ANSWER = { min: 40, max: 300, words: 6 };

// Intl.Segmenter finds the words in languages that do not put spaces between
// them, where splitting on spaces would call a good answer one word long.
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
function wordsOf(text) {
  return Array.from(segmenter.segment(String(text).toLowerCase().normalize('NFKC')))
    .filter((s) => s.isWordLike).map((s) => s.segment);
}

function runsOf(words) {
  const out = new Set();
  for (let i = 0; i + 3 <= words.length; i++) out.add(words.slice(i, i + 3).join(' '));
  return out;
}

/** What sameText compares: the words, and their runs of three. One letter is
 *  one word in scripts written without spaces. A plain pattern, not the
 *  segmenter above, because an answer is held against every other member's. */
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]|[\p{L}\p{N}\p{M}]+/gu;
const split = (text) => String(text).toLowerCase().normalize('NFKC').match(WORD) || [];
function printOf(text) {
  const words = split(text);
  return { words, has: new Set(words), all: words.join(' '), runs: runsOf(words) };
}
function samePrint(x, text) {
  const words = split(text);
  if (!x.words.length || !words.length) return false;
  // Nearly every pair ends here: two texts that share most of their runs
  // share at least half the words of the shorter one.
  let common = 0;
  for (const w of words) if (x.has.has(w)) common++;
  if (common < Math.min(x.words.length, words.length) / 2) return false;
  if (x.all === words.join(' ')) return true;
  const runs = runsOf(words);
  if (x.runs.size < 4 || runs.size < 4) return false;
  let shared = 0;
  x.runs.forEach((r) => { if (runs.has(r)) shared++; });
  return shared / Math.min(x.runs.size, runs.size) >= 0.7;
}
/** Whether two texts are the same but for a word or two: most of their runs
 *  of three words are shared. */
function sameText(a, b) { return samePrint(printOf(a), b); }

const CONTACT = /https?:|www\.|\b[\w.-]+@[\w-]+\.|(?:\+?\d[\s().-]?){9,}/i;

/** What is wrong with an answer, in words to show them, or null. */
function answerProblem(text, { other = '', others = [] } = {}) {
  const t = String(text || '').trim();
  if (t.length < ANSWER.min) return `A little more than that: ${ANSWER.min} characters or more, so people can tell who you are.`;
  if (t.length > ANSWER.max) return `Keep it under ${ANSWER.max} characters.`;
  if (CONTACT.test(t)) return 'Leave out links, email addresses and phone numbers. You can share those once you are talking.';
  const words = wordsOf(t), different = new Set(words).size;
  if (words.length < ANSWER.words || different < ANSWER.words - 1 || different < words.length * 0.4 || /(.)\1{5,}/u.test(t)) {
    return 'That repeats itself. Say it in a sentence or two of your own.';
  }
  if (other && sameText(t, other)) return 'That is the same as your other answer. These are two different questions.';
  const mine = printOf(t);
  if (others.some((o) => samePrint(mine, o))) return 'That reads the same as another member’s answer. Say it in your own words.';
  return null;
}

module.exports = { QUESTIONS, FREE_TIMES, GROUND_RULES, ANSWER, answerProblem, sameText };
