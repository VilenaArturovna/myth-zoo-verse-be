import { CommandBase } from '@libs/base-classes';

export class ApproveReportCommand extends CommandBase<{
  id: string;
  reviewerId: string;
  reviewAssignmentId: string;
}> {}
