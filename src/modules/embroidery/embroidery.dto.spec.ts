import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ValidationPipe } from '@nestjs/common';
import {
  CreateEmbroideryProjectDto,
  PatchEmbroideryProjectDto,
  EmbroideryListDto,
  CreateEmbroideryDesignerDto,
} from './embroidery.dto';

describe('Embroidery DTO validation', () => {
  const errors = (type: any, value: object) =>
    validateSync(plainToInstance(type, value));
  it.each([
    { title: '' },
    { title: ' '.repeat(5) },
    { title: 'x'.repeat(256) },
    { status: 'bad' },
    { status: null },
    { designerId: 'no-uuid' },
    { totalCrosses: -1 },
    { totalCrosses: 0.5 },
    { totalBeads: '5' },
    { initialCrosses: null },
    { initialMinutes: -1 },
    { visibility: null },
    { initialPercentage: '100.0001' },
    { initialPercentage: '101' },
    { initialPercentage: 1.2 },
    { fabricCount: '12.12345' },
    { startedAt: '2020-02-30' },
    { startedAt: '2020-01-01T00:00:00Z' },
    { isPinned: 'false' },
  ])('rejects invalid project input %j', (value) => {
    expect(
      errors(CreateEmbroideryProjectDto, {
        title: 'Проект',
        trackingMode: 'stitches',
        ...value,
      }).length,
    ).toBeGreaterThan(0);
  });
  it('preserves NULL plans, exact decimal strings and optional fields', () => {
    expect(
      errors(CreateEmbroideryProjectDto, {
        title: ' Работа ',
        trackingMode: 'percentage',
        totalCrosses: null,
        initialPercentage: '100.0000',
        finishedWidthCm: '12.3456',
      }),
    ).toEqual([]);
  });
  it.each([
    { status: 'planned' },
    { status: null },
    { startedAt: '2020-01-01' },
  ])('rejects history fields through PATCH %j', (value) => {
    expect(errors(PatchEmbroideryProjectDto, value).length).toBeGreaterThan(0);
  });
  it('keeps authentication and storage identifiers out of the validated body', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const input = await pipe.transform(
      {
        title: 'Проект',
        trackingMode: 'stitches',
        userId: 'forged',
        ownerId: 'forged',
        role: 'admin',
        deletedAt: '2020-01-01',
        coverImageKey: 'forged',
      },
      { type: 'body', metatype: CreateEmbroideryProjectDto },
    );
    expect(input).toEqual({ title: 'Проект', trackingMode: 'stitches' });
  });
  it('requires a title, defaults tracking mode on create and does not default it on patch', () => {
    const create = plainToInstance(CreateEmbroideryProjectDto, {
      title: 'Проект',
    });
    expect(validateSync(create)).toEqual([]);
    expect(create.trackingMode).toBe('stitches');
    expect(
      errors(CreateEmbroideryProjectDto, { trackingMode: 'stitches' }).some(
        (e) => e.property === 'title',
      ),
    ).toBe(true);
    expect(errors(PatchEmbroideryProjectDto, { notes: '' })).toEqual([]);
    expect(
      plainToInstance(PatchEmbroideryProjectDto, { notes: '' }).trackingMode,
    ).toBeUndefined();
  });
  it('strictly parses pagination and booleans and limits sort input to the allowlist', () => {
    const dto = plainToInstance(EmbroideryListDto, {
      page: '2',
      onlyStitched: 'false',
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.page).toBe(2);
    expect(dto.onlyStitched).toBe(false);
    for (const input of [
      { page: 0 },
      { limit: 101 },
      { sort: 'notes' },
      { direction: 'desc;drop table users' },
      { onlyStitched: '0' },
      { designerId: 'not-id' },
    ])
      expect(errors(EmbroideryListDto, input).length).toBeGreaterThan(0);
  });
  it('normalizes designer whitespace without blocking legitimate similar names', () => {
    const dto = plainToInstance(CreateEmbroideryDesignerDto, {
      name: '  Риолис   Арт\nстудия ',
    });
    expect(dto.name).toBe('Риолис Арт студия');
    expect(validateSync(dto)).toEqual([]);
  });
});
