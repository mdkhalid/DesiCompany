import { JobType, JobPayload } from './constants';

export type JobHandler = (payload: JobPayload) => Promise<void> | void;

export interface JobDefinition {
  type: JobType;
  handler: JobHandler;
}
