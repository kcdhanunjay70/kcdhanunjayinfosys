
const MAX_BATCH_SIZE = 25;

export function createCompletionWriter({
  mongo,
  collection,
  observe = () => {}
}) {
  const queues = new Map();

  async function persistBatch(examId, requests) {
    return mongo.withSession(session =>
      session.withTransaction(async () => {
        observe('completionTransactionAttempt', 1);

        const fence = await collection('exams').updateOne(
          { id: examId },
          { $inc: { result_write_revision: 1 } },
          { session }
        );

        if (!fence.matchedCount) {
          return requests.map(() => false);
        }

        const ids = [
          ...new Set(requests.map(r => r.resultId))
        ];

        const existing = await collection('results')
          .find(
            { id: { $in: ids }, exam_id: examId },
            { session, projection: { id: 1 } }
          )
          .toArray();

        const valid = new Set(existing.map(r => r.id));

        const updates = [];
        const completions = [];
        const seen = new Set();

        const outcomes = requests.map(request => {
          if (!valid.has(request.resultId)) return false;

          if (seen.has(request.resultId)) return true;

          seen.add(request.resultId);

          updates.push({
            updateOne: {
              filter: {
                id: request.resultId,
                exam_id: examId
              },
              update: {
                $set: { rank: request.rank }
              }
            }
          });

          completions.push({
            updateOne: {
              filter: {
                'details.id': request.resultId,
                'details.exam_id': examId
              },
              update: {
                $setOnInsert: request.completion
              },
              upsert: true
            }
          });

          return true;
        });

        if (updates.length) {
          const updated = await collection('results')
            .bulkWrite(updates, { session });

          if (updated.matchedCount !== updates.length) {
            throw new Error('Completion result mismatch');
          }

          await collection('completions')
            .bulkWrite(completions, { session });
        }

        return outcomes;
      })
    );
  }

  async function drain(examId, queue) {
    while (queue.length) {
      const batch = queue.splice(0, MAX_BATCH_SIZE);

      observe('completionBatchSize', batch.length);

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

  return (examId, resultId, rank, completion) =>
    new Promise((resolve, reject) => {
      if (!queues.has(examId)) {
        const queue = [];

        queues.set(examId, queue);

        setImmediate(() => void drain(examId, queue));
      }

      queues.get(examId).push({
        resultId,
        rank,
        completion,
        resolve,
        reject
      });
    });
}
