import { BSON } from 'mongodb';
import {daStudyFields} from './gate-da-study.js';

const labels = ['A', 'B', 'C', 'D'];
const text = value => typeof value === 'string' ? value : '';
const languages = ['en', 'te', 'hi'];
const languageValues = (source, convert) => Object.fromEntries(
  languages.filter(lang => source?.[lang] != null).map(lang => [lang, convert(source[lang])])
);
const options = values => labels.map((_, index) => text(values?.[index]));
const imagePaths = values => Array.isArray(values) ? values.filter(value =>
  typeof value === 'string' &&
  /^\/assets\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp|gif)$/i.test(value) &&
  !value.includes('..')
) : [];

export function normalizeExamAnswer(question, answer) {
  if (question.question_type === 'MSQ') {
    if (typeof answer !== 'string' || !/^[A-D]{1,4}$/.test(answer)) return null;
    const selected = [...new Set(answer)].sort().join('');
    return selected.length === answer.length ? selected : null;
  }
  if (question.question_type === 'NAT') {
    if (typeof answer !== 'string' && typeof answer !== 'number') return null;
    const raw = String(answer).trim();
    return raw.length <= 24 && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) && Number.isFinite(Number(raw)) ? raw : null;
  }
  if (question.question_type !== 'NUMERICAL') return labels.includes(answer) ? answer : null;
  if (typeof answer !== 'string' && typeof answer !== 'number') return null;
  const raw = String(answer).trim();
  return /^-?\d{1,15}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? String(Number(raw)) : null;
}

export function questionOutcome(question, answer) {
  const selected = normalizeExamAnswer(question, answer);
  const correctAnswers = question.correctOptions ?? question.officialKey?.correctAnswers ??
    (normalizeExamAnswer(question, question.correct_answer) !== null ? [normalizeExamAnswer(question, question.correct_answer)] : []);
  const awardAll = question.officialKey?.awardAll === true;
  const acceptNonnegativeInteger = question.question_type === 'NUMERICAL' &&
    question.officialKey?.acceptNonnegativeInteger === true;
  let accepted = false;
  if (selected !== null) {
    if (question.question_type === 'MSQ') {
      accepted = question.officialKey ? correctAnswers.includes(selected) : selected === correctAnswers.join('');
    } else if (question.question_type === 'NAT') {
      const range = question.acceptedRange;
      accepted = question.officialKey?.acceptedRanges
        ? question.officialKey.acceptedRanges.some(r =>
            Number(selected) >= Number(r.min) &&
            Number(selected) <= Number(r.max))
        : range ? Number(selected) >= Number(range.min) && Number(selected) <= Number(range.max)
        : Boolean(question.officialKey && correctAnswers.some(value => Number(value) === Number(selected)));
    } else {
      accepted = acceptNonnegativeInteger ? Number(selected) >= 0 : correctAnswers.includes(selected);
    }
  }
  const status = awardAll ? 'correct' : selected === null ? 'skipped' : accepted ? 'correct' : 'wrong';
  return { selected, correctAnswers, status, awardAll, acceptNonnegativeInteger };
}

// Use integral thirds for GATE totals and round only at the display boundary.
export function gateScoreThirds(question, status) {
  if (status === 'correct') return question.marks * 3;
  return status === 'wrong' && question.question_type === 'MCQ' ? -question.marks : 0;
}

export function buildExamReview(questions, answers, wrongAnswerPenalty = 0, gate = false, gateDa = false, questionTimeMs) {
  const counts = { correct: 0, wrong: 0, skipped: 0 };
  const rows = questions.map((q, index) => {
    const { selected, correctAnswers, status, awardAll, acceptNonnegativeInteger } = questionOutcome(q, answers?.[q.id]);
    const marks = Number(q.marks) > 0 ? Number(q.marks) : 1;
    counts[status]++;
    return {
      number: index + 1,
      ...(q.question_type && {question_type: q.question_type}),
      question: text(q.question),
      options: options(q.options),
      questionTranslations: languageValues(q.questionTranslations, text),
      optionTranslations: languageValues(q.optionTranslations, options),
      questionImages: imagePaths(q.questionImages),
      optionImages: labels.map((_, i) => imagePaths(q.optionImages?.[i])),
      selected,
      correctAnswer: correctAnswers.length === 1 ? correctAnswers[0] : null,
      ...(q.officialKey && { correctAnswers, awardAll }),
      ...(q.question_type === 'MSQ' && { correctAnswers }),
      ...(q.question_type === 'NAT' && { acceptedRange: q.acceptedRange }),
      ...(q.question_type === 'NAT' && q.officialKey?.acceptedRanges &&
        { acceptedRanges: q.officialKey.acceptedRanges }),
      ...(acceptNonnegativeInteger && { acceptNonnegativeInteger }),
      status,
      marks,
      awarded: gate ? Number((gateScoreThirds(q, status) / 3).toFixed(2)) : status === 'correct' ? marks : status === 'wrong' && wrongAnswerPenalty
        ? -Number(wrongAnswerPenalty.toFixed(2)) : 0,
      explanation: text(q.explanation),
      ...(gateDa && daStudyFields(q)),
      ...(gateDa && Number.isSafeInteger(questionTimeMs?.[q.id]) && questionTimeMs[q.id]>0 && {spentTimeMs:questionTimeMs[q.id]}),
    };
  });
  const review = { counts, rows };
  // Leave room below MongoDB's document limit for the rest of the result.
  return BSON.calculateObjectSize(review) <= 8 * 1024 * 1024 ? review : null;
}

export function getOwnedExamReview(results, id, userId) {
  return results.findOne({ id, user_id: userId }, {
    projection: { _id: 0, exam: 1, exam_id: 1, score: 1, total: 1, percentage: 1, created_at: 1, review: 1 },
  });
}
