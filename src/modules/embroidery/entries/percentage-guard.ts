import { BadRequestException, Injectable } from '@nestjs/common';
import { Knex } from 'knex';
import { EmbroideryEntryRepository } from './entry.repository';

// Fixed units are 1/10000 of a percentage point. Never add percentages using JS Number.
export function percentageUnits(decimal: string): bigint {
  if (typeof decimal !== 'string' || !/^\d+(\.\d{1,4})?$/.test(decimal))
    throw new Error('Invalid stored exact percentage');
  const [whole, fraction = ''] = decimal.split('.');
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
}
@Injectable()
export class EmbroideryPercentageGuard {
  constructor(private readonly entries: EmbroideryEntryRepository) {}
  // Caller holds the parent project's FOR UPDATE lock through validation AND persistence.
  async assertWithinLimit(
    trx: Knex.Transaction,
    project: { id: string; initialPercentage?: string },
    delta = '0',
    excludeEntryId?: string,
  ) {
    const sum = await this.entries.sumPercentages(
      trx,
      project.id,
      excludeEntryId,
    );
    const total =
      percentageUnits(project.initialPercentage ?? '0') +
      percentageUnits(sum) +
      percentageUnits(delta);
    if (total > 1000000n)
      throw new BadRequestException({
        code: 'EMBROIDERY_PERCENTAGE_LIMIT_EXCEEDED',
        message:
          'Суммарная готовность с учётом начального прогресса не может превышать 100%',
      });
  }
}
