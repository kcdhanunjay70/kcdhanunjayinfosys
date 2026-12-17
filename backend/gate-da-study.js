// GATE DA-only commercial and review metadata. Unknown categories keep their existing fee.
export const GATE_DA_FREE_SAMPLE_ID = '81fca26e-6865-4193-b42f-8352bdd3ea28';
const normalized = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function isGateDa(exam) {
  const fields = [exam?.type, exam?.subject, exam?.title, exam?.exam].map(normalized);
  if (!fields.some(field => /\bgate\b/.test(field))) return false;
  const da = field => /\b(?:gate (?:\d{4} )?da|da gate|data science (?:and )?(?:artificial intelligence|ai))\b/.test(field) || field === 'da';
  const cs = field => /\b(?:gate (?:\d{4} )?cs[12]?|computer science(?: and information technology)?)\b/.test(field) || /^cs[12]?$/.test(field);
  for (const field of fields) {
    if (da(field) && cs(field)) return false;
    if (da(field)) return true;
    if (cs(field)) return false;
  }
  return false;
}
const priceTable = Object.freeze({
  previous: {regular:49, launch:19, label:'Previous Year Paper'},
  subject: {regular:49, launch:29, label:'Subject-wise Mock Test'},
  full: {regular:99, launch:49, label:'Full-Length Mock Test'},
  advanced: {regular:149, launch:79, label:'Advanced Mock Test'},
});
export function gateDaPricing(exam) {
  if (!isGateDa(exam)) return null;
  if (exam.id === GATE_DA_FREE_SAMPLE_ID) {
    return exam.access_override === true && exam.access_type === 'paid'
      ? null : {kind:'sample', regular:0, launch:0, label:'Sample Mock Exam'};
  }
  const type = normalized(exam.type), title = normalized(exam.title);
  let kind = Object.hasOwn(priceTable, exam.gate_da_kind) ? exam.gate_da_kind : null;
  if (!kind) {
    if (/^gate da 202[456]$/.test(type)) kind = 'previous';
    else if (/\b(?:previous year|past paper|pyq)\b/.test(title)) kind = 'previous';
    else if (/\badvanced\b.*\bmock\b/.test(title)) kind = 'advanced';
    else if (/\b(?:subject wise|topic wise|sectional)\b/.test(title)) kind = 'subject';
    else if (/\b(?:full length|grand)\b.*\bmock\b/.test(title) || (/\bmock\b/.test(title) && Number(exam.question_count) === 65 && Number(exam.total_marks) === 100 && Number(exam.duration) === 180)) kind = 'full';
  }
  return kind ? {kind, ...priceTable[kind]} : null;
}
export const gateExamFee = (exam, existingFee=100) => gateDaPricing(exam)?.launch ?? existingFee;

// Only supplied content is copied. Never manufacture a solution from an answer key.
const clean = (value, max=4000) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const languageValues = source => Object.fromEntries(['en','te','hi'].map(key=>[key,clean(source?.[key])]).filter(([,value])=>value));
export function daStudyFields(question) {
  const result = {};
  for (const key of ['topic','subtopic','difficulty']) {
    const value = clean(question?.[key],120);
    if (value) result[key] = value;
  }
  const solution = {};
  for (const key of ['explanation','steps','formula','concept','alternative']) {
    const raw = question?.solution?.[key];
    const values = languageValues(typeof raw === 'string' ? {en:raw} : raw);
    if (key === 'explanation') {
      for (const [lang,value] of Object.entries(languageValues(question?.explanationTranslations))) if (!values[lang]) values[lang]=value;
      for (const [lang,value] of Object.entries({en:clean(question?.explanation),te:clean(question?.explanationTe ?? question?.explanation_te),hi:clean(question?.explanationHi ?? question?.explanation_hi)})) if (value && !values[lang]) values[lang]=value;
    }
    if (Object.keys(values).length) solution[key] = values;
  }
  if (Object.keys(solution).length) result.solution = solution;
  return result;
}
export function daAnalysis(rows) {
  const summary = {attempted:0, correct:0, wrong:0, skipped:0, marksAwardedAll:0, positiveMarks:0, negativeMarks:0, solutionCount:0, topics:[]};
  const topics = new Map();
  for (const row of rows) {
    if (row.selected !== null && row.selected !== undefined) summary.attempted++;
    if (row.awardAll) summary.marksAwardedAll++;
    else if (['correct','wrong','skipped'].includes(row.status)) summary[row.status]++;
    const roundedMarks = Number(row.awarded)||0;
    const thirdPenalty = -Number(row.marks)/3;
    const marks = row.question_type==='MCQ' && roundedMarks<0 && Math.abs(roundedMarks-thirdPenalty)<0.006 ? thirdPenalty : roundedMarks;
    if (marks >= 0) summary.positiveMarks += marks; else summary.negativeMarks += -marks;
    if (Object.values(row.solution?.explanation || {}).some(Boolean) || row.explanation || row.explanationTe || Object.values(row.explanationTranslations || {}).some(Boolean)) summary.solutionCount++;
    const topic = clean(row.topic,120) || 'Unclassified';
    if (!topics.has(topic)) topics.set(topic,{topic,questions:0,earned:0,maximum:0});
    const entry=topics.get(topic);entry.questions++;entry.earned+=marks;entry.maximum+=Number(row.marks)||0;
  }
  // Questions awarded to everyone are excluded from accuracy.
  const scoredAttempts=summary.correct+summary.wrong;
  summary.accuracy=scoredAttempts?Number((100*summary.correct/scoredAttempts).toFixed(2)):null;
  const round=n=>Number(n.toFixed(2));
  summary.positiveMarks=round(summary.positiveMarks);summary.negativeMarks=round(summary.negativeMarks);
  summary.topics=[...topics.values()].map(row=>({...row,earned:round(row.earned),maximum:round(row.maximum)}));
  return summary;
}
