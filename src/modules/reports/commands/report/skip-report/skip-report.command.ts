import { CommandBase } from '@libs/base-classes';

export class SkipReportCommand extends CommandBase<{
  id: string;
  reviewerId: string;
  reviewAssignmentId: string;
}> {}
