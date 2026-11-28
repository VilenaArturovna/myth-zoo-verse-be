import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Knex } from 'knex';
import { UserObjectionOrmEntity } from '@modules/users/database/entities/user/user.objection.orm-entity';
import { PremiumAccess } from '@modules/premium/premium-access';
import { EmbroideryProjectObjectionOrmEntity as Project } from './database/entities';
import { EmbroideryProjectStatus } from './types';
import { EMBROIDERY_LIMITS } from './embroidery.config';

@Injectable()
export class EmbroideryLimitsService {
  constructor(private readonly premium: PremiumAccess) {}
  async lockOwner(userId: string, trx: Knex.Transaction) {
    const user = await UserObjectionOrmEntity.query(trx)
      .select('id')
      .findById(userId)
      .forUpdate();
    if (!user) throw new NotFoundException('Пользователь не найден');
  }
  // Caller must keep this transaction open through insertion/transition.
  // All target statuses use the same owner lock, including concurrent requests on different connections.
  async assertCanEnterStatus(
    userId: string,
    status: EmbroideryProjectStatus,
    trx: Knex.Transaction,
    excludeProjectId?: string,
  ) {
    await this.lockOwner(userId, trx);
    const limit = EMBROIDERY_LIMITS.freeProjectsPerStatus[status];
    if (limit === null || (await this.premium.hasPremium(userId, trx))) return;
    const query = Project.query(trx)
      .where({ userId, status })
      .whereNull('deletedAt');
    if (excludeProjectId) query.whereNot('id', excludeProjectId);
    const count = await query.resultSize();
    if (count >= limit)
      throw new ConflictException({
        code: 'EMBROIDERY_STATUS_LIMIT_REACHED',
        message: `Достигнут лимит: ${limit} проектов в статусе ${status}`,
        status,
        limit,
      });
  }
}
