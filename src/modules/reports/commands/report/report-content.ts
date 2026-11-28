import { BadRequestException } from '@libs/exceptions';
import { PHOTO_FIELDS, ReportPhotoType } from '../../photos/report-photo.type';
import { ReportEntity, StitchesVO } from '@modules/reports/domain';
import { SendToReviewReportRequestDto } from './send-to-review-report/send-to-review-report.request.dto';

// Explicit fields only: client-supplied status, normalized count, owner or word are ignored.
export function applyReportContent(
  report: ReportEntity,
  payload: SendToReviewReportRequestDto,
) {
  const props = report.getCopiedProps();
  for (const type of Object.values(ReportPhotoType)) {
    const field = PHOTO_FIELDS[type];
    if (
      payload[field] !== undefined &&
      (payload[field] ?? null) !== (props[field]?.value ?? null)
    ) {
      throw new BadRequestException(
        'Фотографии изменяются только через API загрузки',
      );
    }
  }
  const previous = StitchesVO.toJSON(report.getCopiedProps().stitchesRaw);
  for (const field of [
    'crosses',
    'halfCrosses',
    'backstitch',
    'petits',
    'beads',
  ] as const) {
    if (payload[field] !== undefined) previous[field] = payload[field];
  }
  report.update({
    userComment: payload.userComment,
    stitchesRaw: new StitchesVO(previous),
  });
}
