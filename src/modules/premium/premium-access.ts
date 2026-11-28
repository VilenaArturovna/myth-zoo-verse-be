import { Injectable, Module } from '@nestjs/common';
import { Knex } from 'knex';

// Platform-wide integration point. Replace the provider when subscriptions are connected.
export abstract class PremiumAccess {
  abstract hasPremium(userId: string, trx: Knex.Transaction): Promise<boolean>;
}
@Injectable()
export class FreePremiumAccess extends PremiumAccess {
  async hasPremium(_userId: string, _trx: Knex.Transaction): Promise<boolean> {
    return false;
  }
}
@Module({
  providers: [{ provide: PremiumAccess, useClass: FreePremiumAccess }],
  exports: [PremiumAccess],
})
export class PremiumModule {}
