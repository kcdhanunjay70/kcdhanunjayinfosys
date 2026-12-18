// Batch starts for the same exam while retaining the database write fence shared
// with exam locking and question replacement. Requests resolve only after commit.
const MAX_STARTS_PER_TRANSACTION = 25;

export function createExamStarter({ mongo, collection, makeId, previousRrbPaper, usesPreviousRrbPaper, observe = () => {} }) {
  const queues = new Map();

  async function startBatch(examId, requests) {
    let retries = 0;
    return mongo.withSession(session => session.withTransaction(async () => {
      observe('startTransactionAttempt', 1);
      if (retries++ > 0) observe('startTransactionRetry', 1);

      const exam = await collection('exams').findOneAndUpdate(
        { id: examId },
        { $inc: { attempt_start_revision: 1 } },
        { session, returnDocument: 'after' }
      );
      if (!exam) return requests.map(() => ({ status: 409, message: 'Exam changed. Refresh and try again.' }));
      if (exam.is_locked === true) return requests.map(() => ({ status: 423, message: 'This exam is locked for maintenance.' }));

      const now = new Date();
      const userIds = [...new Set(requests.map(request => request.userId))];
      const existing = await collection('sessions').find({
        user_id: { $in: userIds }, exam_id: examId, status: 'active', expires_at: { $gt: now }
      }, { session }).toArray();
      const attempts = new Map();
      for (const attempt of existing) {
        if (!attempts.has(attempt.user_id)) attempts.set(attempt.user_id, attempt);
      }
      const snapshot = existing.some(attempt => usesPreviousRrbPaper(exam, attempt))
        ? await previousRrbPaper(examId, session)
        : null;
      const inserts = [];
      const outcomes = requests.map(({ userId, isAdmin, revision, canStart, validateAccess }) => {
        if (exam.is_archived === true && !isAdmin) {
          return { status: 409, message: 'Exam changed. Refresh and try again.' };
        }
        let attempt = attempts.get(userId);
        const paper = snapshot && usesPreviousRrbPaper(exam, attempt) ? snapshot.exam : exam;
        if (revision !== (paper.question_revision ?? 0)) {
          return { status: 409, message: 'Questions changed. Refresh the exam and try again.' };
        }
        if (!attempt) {
          if (validateAccess) { const failure = validateAccess(exam); if (failure) return failure; } else if (!canStart) return { status: 403, message: 'Payment approval required' };
          attempt = {
            id: makeId(), user_id: userId, exam_id: examId, answers: {}, answer_revision: 0,
            status: 'active', created_at: now, expires_at: new Date(now.getTime() + exam.duration * 60000)
          };
          attempts.set(userId, attempt);
          inserts.push(attempt);
        }
        return { attempt };
      });
      if (inserts.length) await collection('sessions').insertMany(inserts, { session });
      return outcomes;
    }));
  }

  async function drain(examId, queue) {
    while (queue.length) {
      const requests = queue.splice(0, MAX_STARTS_PER_TRANSACTION);
      observe('startBatchSize', requests.length);
      try {
        const outcomes = await startBatch(examId, requests);
        outcomes.forEach((outcome, index) => requests[index].resolve(outcome));
      } catch (error) {
        requests.forEach(request => request.reject(error));
      }
    }
    queues.delete(examId);
  }

  return (examId, request) => new Promise((resolve, reject) => {
    let queue = queues.get(examId);
    if (!queue) {
      queue = [];
      queues.set(examId, queue);
      setImmediate(() => void drain(examId, queue));
    }
    queue.push({ ...request, resolve, reject });
  });
}
