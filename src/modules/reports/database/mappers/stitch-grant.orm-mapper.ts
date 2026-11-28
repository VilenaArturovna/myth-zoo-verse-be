import { IOrmMapper } from '@libs/base-classes';
import { DateVO, UuidVO } from '@libs/value-objects';
import { ReportStitchGrantEntity } from '../../domain/entities/report-stitch-grant.entity';
import { StitchGrantOrmEntity } from '../entities/stitch-grant/stitch-grant.orm-entity';

export class StitchGrantOrmMapper implements IOrmMapper<
  ReportStitchGrantEntity,
  StitchGrantOrmEntity
> {
  toOrmEntity(entity: ReportStitchGrantEntity): StitchGrantOrmEntity {
    const p = entity.getCopiedProps();
    return new StitchGrantOrmEntity({
      id: entity.id.value,
      reportId: p.reportId.value,
      userId: p.userId.value,
      stitchesNormalized: p.stitchesNormalized,
      calculationVersion: p.calculationVersion,
      createdAt: entity.createdAt.ISOString,
    });
  }
  toDomainEntity(row: StitchGrantOrmEntity): ReportStitchGrantEntity {
    const createdAt = new DateVO(row.createdAt);
    return new ReportStitchGrantEntity({
      id: new UuidVO(row.id),
      createdAt,
      updatedAt: createdAt,
      props: {
        reportId: new UuidVO(row.reportId),
        userId: new UuidVO(row.userId),
        stitchesNormalized: row.stitchesNormalized,
        calculationVersion: row.calculationVersion,
      },
    });
  }
}
