import { BSON } from 'mongodb';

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
  if (question.question_type !== 'NUMERICAL') return labels.includes(answer) ? answer : null;
  if (typeof answer !== 'string' && typeof answer !== 'number') return null;
  const raw = String(answer).trim();
  return /^-?\d{1,15}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? String(Number(raw)) : null;
}

export function questionOutcome(question, answer) {
  const selected = normalizeExamAnswer(question, answer);
  const correctAnswers = question.officialKey?.correctAnswers ??
    (normalizeExamAnswer(question, question.correct_answer) !== null ? [normalizeExamAnswer(question, question.correct_answer)] : []);
  const awardAll = question.officialKey?.awardAll === true;
  const acceptNonnegativeInteger = question.question_type === 'NUMERICAL' &&
    question.officialKey?.acceptNonnegativeInteger === true;
  const accepted = selected !== null &&
    (acceptNonnegativeInteger ? Number(selected) >= 0 : correctAnswers.includes(selected));
  const status = awardAll ? 'correct' : selected === null ? 'skipped' : accepted ? 'correct' : 'wrong';
  return { selected, correctAnswers, status, awardAll, acceptNonnegativeInteger };
}

export function buildExamReview(questions, answers, wrongAnswerPenalty = 0) {
  const counts = { correct: 0, wrong: 0, skipped: 0 };
  const rows = questions.map((q, index) => {
    const { selected, correctAnswers, status, awardAll, acceptNonnegativeInteger } = questionOutcome(q, answers?.[q.id]);
    const marks = Number(q.marks) > 0 ? Number(q.marks) : 1;
    counts[status]++;
    return {
      number: index + 1,
      ...(q.question_type === 'NUMERICAL' && {question_type: 'NUMERICAL'}),
      question: text(q.question),
      options: options(q.options),
      questionTranslations: languageValues(q.questionTranslations, text),
      optionTranslations: languageValues(q.optionTranslations, options),
      questionImages: imagePaths(q.questionImages),
      optionImages: labels.map((_, i) => imagePaths(q.optionImages?.[i])),
      selected,
      correctAnswer: correctAnswers.length === 1 ? correctAnswers[0] : null,
      ...(q.officialKey && { correctAnswers, awardAll }),
      ...(acceptNonnegativeInteger && { acceptNonnegativeInteger }),
      status,
      marks,
      awarded: status === 'correct' ? marks : status === 'wrong' && wrongAnswerPenalty
        ? -Number(wrongAnswerPenalty.toFixed(2)) : 0,
      explanation: text(q.explanation),
    };
  });
  const review = { counts, rows };
  // Leave room below MongoDB's document limit for the rest of the result.
  return BSON.calculateObjectSize(review) <= 8 * 1024 * 1024 ? review : null;
}

export function getOwnedExamReview(results, id, userId) {
  return results.findOne({ id, user_id: userId }, {
    projection: { _id: 0, exam: 1, score: 1, total: 1, percentage: 1, created_at: 1, review: 1 },
  });
}
