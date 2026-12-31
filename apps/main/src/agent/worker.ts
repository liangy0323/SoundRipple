import { DIRECTOR_ERRORS } from '@/constants';
import { analyzeBlock, suggestSpeaker } from '@/modules/director';
import { reviewContent } from '@/modules/director/content';
import { reviewNoise } from '@/modules/director/cleanup';
import type { ChatConnection, DirectorJob, DirectorMessages } from '@/types';
import { askText } from './providers/text';

process.parentPort.once('message', async (event) => {
  try {
    const { job, config } = event.data as { job: DirectorJob; config: ChatConnection };
    const ask = (messages: DirectorMessages) => askText(config, messages);
    if (job.kind === 'content') {
      const result = await reviewContent(job.input, ask);
      process.parentPort.postMessage({ result });
      return;
    }
    if (job.kind === 'cleanup') {
      const result = await reviewNoise(job.input, ask);
      process.parentPort.postMessage({ result });
      return;
    }
    const result =
      job.kind === 'review'
        ? await suggestSpeaker(job.input, ask)
        : await analyzeBlock(job.input, ask, (activity) => process.parentPort.postMessage({ activity }));
    process.parentPort.postMessage({ result });
  } catch (error) {
    process.parentPort.postMessage({
      error: error instanceof Error && DIRECTOR_ERRORS.has(error.message) ? error.message : 'DIRECTOR_RESPONSE',
    });
  }
});
