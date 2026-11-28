import { ExceptionBase } from '@libs/base-classes';
import { UnitOfWork, TrxId } from '@libs/unit-of-work';
import { Result } from '@libs/utils';
import { ConflictException } from '@libs/exceptions';
import { CoreTables } from '@libs/tables';
import { UuidVO } from '@libs/value-objects';
import { ReportStitchGrantEntity } from '../../domain/entities/report-stitch-grant.entity';
import { StitchGrantObjectionOrmEntity } from '../entities/stitch-grant/stitch-grant.objection.orm-entity';
import { StitchGrantOrmMapper } from '../mappers/stitch-grant.orm-mapper';

// Append-only journal, sharing the approval transaction, including the SQL statistics increment.
export class StitchGrantsObjectionRepository {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly trxId: TrxId,
  ) {}
  async append(
    entity: ReportStitchGrantEntity,
  ): Promise<Result<void, ExceptionBase>> {
    try {
      await StitchGrantObjectionOrmEntity.query(
        this.unitOfWork.getTrx(this.trxId),
      ).insert(new StitchGrantOrmMapper().toOrmEntity(entity));
      return Result.ok();
    } catch (error) {
      if (error.code === '23505' || error.nativeError?.code === '23505') {
        return Result.fail(
          new ConflictException(
            'Начисление для отчета уже существует; подтверждение отменено',
          ),
        );
      }
      return Result.fail(error);
    }
  }
  async incrementUserTotal(
    userId: UuidVO,
    stitchesNormalized: number,
  ): Promise<Result<void, ExceptionBase>> {
    try {
      if (
        !Number.isSafeInteger(stitchesNormalized) ||
        stitchesNormalized <= 0
      ) {
        throw new ConflictException(
          'Некорректное количество начисляемых стежков',
        );
      }
      const changed = await this.unitOfWork
        .getTrx(this.trxId)(CoreTables.users)
        .where('id', userId.value)
        .increment('totalStitches', stitchesNormalized);
      if (changed !== 1)
        throw new ConflictException(
          'Получатель начисления не найден; подтверждение отменено',
        );
      return Result.ok();
    } catch (error) {
      if (error.code === '22003') {
        return Result.fail(
          new ConflictException(
            'Превышен допустимый размер статистики; подтверждение отменено',
          ),
        );
      }
      return Result.fail(error);
    }
  }
}
