export const STITCH_KINDS = [
  'Crosses',
  'HalfCrosses',
  'Petits',
  'Beads',
  'Backstitch',
] as const;
export const INITIAL_FIELDS = [
  ...STITCH_KINDS.map((k) => `initial${k}`),
  'initialPercentage',
  'initialMinutes',
];
export const CHARACTERISTIC_FIELDS = [
  'title',
  'designerId',
  'article',
  'technique',
  'description',
  'chartWidth',
  'chartHeight',
  'finishedWidthCm',
  'finishedHeightCm',
  'fabricType',
  'fabricCount',
  'fabricColor',
  'colorCount',
  'threadManufacturer',
  'patternType',
  ...STITCH_KINDS.map((k) => `total${k}`),
] as const;
export const CHANGE_FIELDS = [
  ...CHARACTERISTIC_FIELDS,
  ...INITIAL_FIELDS,
  'notes',
  'visibility',
  'trackingMode',
  'completedAt',
  'isPinned',
  'pinnedPosition',
];
export const PUBLIC_FIELDS = [
  'id',
  ...CHARACTERISTIC_FIELDS,
  'status',
  'startedAt',
  'completedAt',
  'createdAt',
  'updatedAt',
] as const;
export const OWNER_FIELDS = [
  ...PUBLIC_FIELDS,
  ...INITIAL_FIELDS,
  'userId',
  'notes',
  'visibility',
  'isPinned',
  'pinnedPosition',
];
