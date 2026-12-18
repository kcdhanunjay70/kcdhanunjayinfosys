
const MAX_BATCH_SIZE = 25;

export function createResultWriter({
  mongo,
  collection,
  observe = () => {}
}) {
  const queues = new Map();

  async function persistBatch(examId, requests) {
    return mongo.withSession(session =>
      session.withTransaction(async () => {
        observe('resultTransactionAttempt', 1);

        const fence = await collection('exams').updateOne(
          { id: examId },
          { $inc: { result_write_revision: 1 } },
          { session }
        );

        if (!fence.matchedCount) {
          return requests.map(() => ({
            status: 409,
            message: 'Exam no longer exists'
          }));
        }

        const attemptIds = [
          ...new Set(requests.map(r => r.result.attempt_id))
        ];

        const attempts = await collection('sessions')
          .find({
            id: { $in: attemptIds },
            exam_id: examId,
            status: 'active',
            expires_at: {
              $gte: new Date(Date.now() - 60000)
            }
          }, { session })
          .toArray();

        const existing = await collection('results')
          .find({
            attempt_id: { $in: attemptIds }
          }, { session, projection: { review: 0 } })
          .toArray();

        const active = new Map(
          attempts.map(a => [a.id, a])
        );

        const saved = new Map(
          existing.map(r => [r.attempt_id, r])
        );

        const inserts = [];
        const updates = [];

        const outcomes = requests.map(({ result }) => {
          const previous = saved.get(result.attempt_id);

          if (previous) {
            if (previous.user_id !== result.user_id ||
                previous.exam_id !== examId) {
              return {
                status: 409,
                message: 'Attempt ownership mismatch'
              };
            }

            return {
              alreadySubmitted: true,
              result: previous
            };
          }

          const attempt = active.get(result.attempt_id);

          if (!attempt ||
              attempt.user_id !== result.user_id) {
            return {
              status: 409,
              message: 'Active exam session required'
            };
          }

          inserts.push(result);
          saved.set(result.attempt_id, result);

          updates.push({
            updateOne: {
              filter: {
                id: attempt.id,
                exam_id: examId,
                user_id: result.user_id,
                status: 'active'
              },
              update: {
                $set: {
                  status: 'finished',
                  finished_at: new Date()
                }
              }
            }
          });

          return {
            alreadySubmitted: false,
            result
          };
        });

        if (inserts.length) {
          await collection('results').insertMany(
            inserts, { session }
          );

          const finalized = await collection('sessions')
            .bulkWrite(updates, { session });

          if (finalized.matchedCount !== inserts.length) {
            throw Object.assign(
              new Error('Session finalization conflict'),
              { status: 409 }
            );
          }
        }

        return outcomes;
      })
    );
  }

  async function drain(examId, queue) {
    while (queue.length) {
      const batch = queue.splice(0, MAX_BATCH_SIZE);

      observe('resultBatchSize', batch.length);

      try {
        const outcomes = await persistBatch(examId, batch);

        outcomes.forEach((outcome, index) => {
          batch[index].resolve(outcome);
        });
      } catch (error) {
        batch.forEach(request => request.reject(error));
      }
    }

    queues.delete(examId);
  }

  return (examId, result) => new Promise((resolve, reject) => {
    if (!queues.has(examId)) {
      const queue = [];

      queues.set(examId, queue);

      setImmediate(() => void drain(examId, queue));
    }

    queues.get(examId).push({
      result,
      resolve,
      reject
    });
  });
}
