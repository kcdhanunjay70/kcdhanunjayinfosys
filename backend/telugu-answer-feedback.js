import { readFileSync } from 'node:fs';

const notes = JSON.parse(readFileSync(new URL('./group-ii-mock-01-review-te.json', import.meta.url), 'utf8'));
const trilingualNotes = JSON.parse(readFileSync(new URL('./group-ii-review-trilingual.json', import.meta.url), 'utf8'));

export function addTrilingualAnswerFeedback(review) {
  for (const row of review.rows) {
    if (row.status !== 'wrong' || !Object.hasOwn(trilingualNotes, row.question)) continue;
    const note = trilingualNotes[row.question];
    if (note.answer === row.options['ABCD'.indexOf(row.correctAnswer)]) {
      row.explanationTranslations = note.translations;
      if (note.source) row.explanationSource = note.source;
    }
  }
}

export function addTeluguAnswerFeedback(review, questions) {
  if (!review) return;
  for (const [index, row] of review.rows.entries()) {
    if (row.status !== 'wrong') continue;
    const question = questions[index];
    const savedExplanation = question.explanationTe?.trim();
    if (savedExplanation) {
      row.explanationTe = savedExplanation;
      continue;
    }
    const note = Object.hasOwn(notes, row.question) ? notes[row.question] : undefined;
    const correctText = row.options['ABCD'.indexOf(row.correctAnswer)];
    if (note && note.answer === correctText) {
      row.explanationTe = note.te;
      if (note.source) row.explanationSource = note.source;
    } else if (/\p{Script=Telugu}/u.test(row.explanation)) {
      row.explanationTe = row.explanation;
    }
  }
}
