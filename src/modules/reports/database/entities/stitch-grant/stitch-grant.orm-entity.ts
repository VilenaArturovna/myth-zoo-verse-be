import { ModelBase, OrmEntityBase } from '@libs/base-classes';
export interface StitchGrantOrmProps {
  id: string;
  reportId: string;
  userId: string;
  stitchesNormalized: number;
  calculationVersion: number;
  createdAt: string;
}
export class StitchGrantOrmEntity
  extends OrmEntityBase<StitchGrantOrmProps>
  implements StitchGrantOrmProps
{
  id: string;
  reportId: string;
  userId: string;
  stitchesNormalized: number;
  calculationVersion: number;
  createdAt: string;
}
export class StitchGrantModel extends ModelBase implements StitchGrantOrmProps {
  reportId: string;
  userId: string;
  stitchesNormalized: number;
  calculationVersion: number;
}
