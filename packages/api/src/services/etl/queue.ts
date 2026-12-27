import type { MessageBatch, Queue } from '@cloudflare/workers-types';
import type { Env } from '@packrat/api/utils/env-validation';
import { captureApiException } from '@packrat/api/utils/sentry';
import { processCatalogETL } from './processCatalogEtl';
import type { CatalogETLMessage } from './types';

export async function queueCatalogETL({
  queue,
  chunks,
  jobId,
}: {
  queue: Queue;
  chunks: Array<{ objectKey: string; byteStart?: number; byteEnd?: number }>;
  jobId: string;
}): Promise<string> {
  const promises: ReturnType<typeof queue.sendBatch>[] = [];

  const batchSize = 100; // maximum batch size Cloudflare allows
  let batch: { body: CatalogETLMessage }[] = [];

  for (const { objectKey, byteStart, byteEnd } of chunks) {
    if (batch.length === batchSize) {
      promises.push(queue.sendBatch(batch));
      batch = [];
    }

    const message: CatalogETLMessage = {
      data: { objectKey, byteStart, byteEnd },
      timestamp: Date.now(),
      id: jobId,
    };
    batch.push({ body: message });
  }

  if (batch.length > 0) {
    promises.push(queue.sendBatch(batch));
  }

  await Promise.all(promises);

  return jobId;
}

export async function processQueueBatch({
  batch,
  env,
}: {
  batch: MessageBatch<CatalogETLMessage>;
  env: Env;
}): Promise<void> {
  for (const message of batch.messages) {
    try {
      const queueMessage: CatalogETLMessage = message.body;
      await processCatalogETL({
        message: queueMessage,
        env,
      });
    } catch (error) {
      captureApiException({
        error,
        operation: 'etl.processQueueMessage',
        extra: { messageId: message.id, objectKey: message.body.data.objectKey },
      });
    }
  }
}
