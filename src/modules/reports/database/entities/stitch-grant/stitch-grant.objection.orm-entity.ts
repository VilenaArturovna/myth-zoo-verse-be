import { CoreTables } from '@libs/tables';
import { StitchGrantModel } from './stitch-grant.orm-entity';
export class StitchGrantObjectionOrmEntity extends StitchGrantModel {
  static tableName = CoreTables.reportStitchGrants;
  static jsonSchema = {
    type: 'object',
    required: [
      'id',
      'reportId',
      'userId',
      'stitchesNormalized',
      'calculationVersion',
      'createdAt',
    ],
    properties: {
      id: { type: 'string', format: 'uuid' },
      reportId: { type: 'string', format: 'uuid' },
      userId: { type: 'string', format: 'uuid' },
      stitchesNormalized: {
        type: 'integer',
        minimum: 1,
        maximum: Number.MAX_SAFE_INTEGER,
      },
      calculationVersion: { type: 'integer', minimum: 1 },
      createdAt: { type: 'string' },
    },
  };
}
