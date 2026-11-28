import { ValueObject } from '@libs/base-classes/value-object.base';
import { DomainException } from '@libs/exceptions';

export interface StitchesProps {
  crosses?: number;
  halfCrosses?: number;
  backstitch?: number;
  petits?: number;
  beads?: number;
}

const FIELDS = [
  'crosses',
  'halfCrosses',
  'backstitch',
  'petits',
  'beads',
] as const;
export class StitchesVO extends ValueObject<Required<StitchesProps>> {
  constructor(props: StitchesProps = {}) {
    const values = {} as Required<StitchesProps>;
    for (const field of FIELDS) {
      const value = props[field] === undefined ? 0 : props[field];
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new DomainException(
          `Значение ${field} должно быть неотрицательным целым числом`,
        );
      }
      values[field] = value;
    }
    super(values);
    if (!Number.isSafeInteger(this.calcNormalized())) {
      throw new DomainException('Слишком большое количество стежков');
    }
  }
  static toJSON(vo: StitchesVO): Required<StitchesProps> {
    return { ...vo.props };
  }
  public calcNormalized(): number {
    return Math.ceil(
      this.props.crosses +
        (this.props.halfCrosses + this.props.backstitch) / 2 +
        (this.props.petits + this.props.beads) / 1.5,
    );
  }
  public get crosses() {
    return this.props.crosses;
  }
  public get halfCrosses() {
    return this.props.halfCrosses;
  }
  public get backstitch() {
    return this.props.backstitch;
  }
  public get petits() {
    return this.props.petits;
  }
  public get beads() {
    return this.props.beads;
  }
}
