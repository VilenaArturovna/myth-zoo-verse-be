import { ExecutionContext, Injectable } from '@nestjs/common';
import { JwtAccessGuard } from '@modules/auth/guards/jwt-access.guard';

// Reuse the existing strategy for an optional bearer token. No token means a guest;
// a supplied invalid token is still rejected by the existing authentication mechanism.
@Injectable()
export class EmbroideryPhotoReadGuard extends JwtAccessGuard {
  canActivate(context: ExecutionContext) {
    if (!context.switchToHttp().getRequest().headers.authorization) return true;
    return super.canActivate(context);
  }
}
