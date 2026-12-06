import { readFileSync } from 'node:fs';

export const groupIIMock01Id = '81c06d5c-340a-4947-8a43-058ceb1b09c1';
const notes = JSON.parse(readFileSync(new URL('./group-ii-mock-01-review-te.json', import.meta.url), 'utf8'));

export function addGroupIIMock01Feedback(review, questions, wrongAnswerPenalty = 0) {
  if (!review) return [];
  const sections = new Map();
  for (const [index, row] of review.rows.entries()) {
    const question = questions[index];
    const title = question.sectionHeading || question.section || 'General Studies and Mental Ability';
    if (!sections.has(title)) {
      sections.set(title, { title, translations: question.sectionHeadingTranslations, score: 0, total: 0 });
    }
    const section = sections.get(title);
    section.score += row.status === 'wrong' ? -wrongAnswerPenalty : row.awarded;
    section.total += row.marks;

    if (row.status !== 'wrong') continue;
    const note = Object.hasOwn(notes, row.question) ? notes[row.question] : undefined;
    const correctText = row.options['ABCD'.indexOf(row.correctAnswer)];
    if (note && note.answer === correctText) {
      row.explanationTe = note.te;
      if (note.source) row.explanationSource = note.source;
    }
  }
  return [...sections.values()].map(section => ({ ...section, score: Number(section.score.toFixed(2)) }));
}
