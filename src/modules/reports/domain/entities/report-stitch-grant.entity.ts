import { EntityBase } from '@libs/base-classes';
import { DateVO, UuidVO } from '@libs/value-objects';
import { BadRequestException } from '@libs/exceptions';

export const STITCH_CALCULATION_VERSION = 1;
export interface ReportStitchGrantProps {
  reportId: UuidVO;
  userId: UuidVO;
  stitchesNormalized: number;
  calculationVersion: number;
}
export class ReportStitchGrantEntity extends EntityBase<ReportStitchGrantProps> {
  static create(
    props: Omit<ReportStitchGrantProps, 'calculationVersion'>,
    createdAt: DateVO,
  ) {
    return new ReportStitchGrantEntity({
      props: { ...props, calculationVersion: STITCH_CALCULATION_VERSION },
      createdAt,
      updatedAt: createdAt,
    });
  }
  protected validate() {
    if (
      !Number.isSafeInteger(this.props.stitchesNormalized) ||
      this.props.stitchesNormalized <= 0
    ) {
      throw new BadRequestException(
        'Количество начисляемых стежков должно быть положительным целым числом',
      );
    }
    if (
      !Number.isSafeInteger(this.props.calculationVersion) ||
      this.props.calculationVersion <= 0
    ) {
      throw new BadRequestException('Некорректная версия нормализации');
    }
  }
}
