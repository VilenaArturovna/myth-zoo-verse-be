import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Role } from '@modules/users/types';

@Injectable()
export class ReportReviewerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const role = context.switchToHttp().getRequest().user?.role;
    if (role !== Role.reviewer && role !== Role.admin) {
      throw new ForbiddenException(
        'Проверять отчеты могут только проверяющие и администраторы',
      );
    }
    return true;
  }
}
