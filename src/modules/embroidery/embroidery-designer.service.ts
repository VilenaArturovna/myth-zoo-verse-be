import { BadRequestException, Injectable } from '@nestjs/common';
import { EmbroideryDesignerRepository } from './database/embroidery-designer.repository';
import { DesignerListDto } from './embroidery.dto';
@Injectable()
export class EmbroideryDesignerService {
  constructor(private readonly repository: EmbroideryDesignerRepository) {}
  list(input: DesignerListDto) {
    return this.repository.list(input.q, input.page);
  }
  create(value: string) {
    const name =
      typeof value === 'string'
        ? value.normalize('NFC').trim().replace(/\s+/g, ' ')
        : '';
    if (!name || name.length > 255)
      throw new BadRequestException(
        'Название дизайнера должно содержать от 1 до 255 символов',
      );
    return this.repository.createOrFind(name);
  }
}
