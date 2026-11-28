import { EmbroideryProjectStatus } from './types';

// Inject/override this configuration when the service layer is introduced.
// null denotes unlimited; premium entitlement belongs to the platform.
export const EMBROIDERY_LIMITS = {
  freeProjectsPerStatus: {
    [EmbroideryProjectStatus.planned]: 5,
    [EmbroideryProjectStatus.inProgress]: 5,
    [EmbroideryProjectStatus.paused]: 5,
    [EmbroideryProjectStatus.abandoned]: 5,
    [EmbroideryProjectStatus.completed]: null,
  } satisfies Record<EmbroideryProjectStatus, number | null>,
  wishlist: null,
  trashRetentionDays: 30,
} as const;
