import { JourneyAwardEntity } from './journey-award.entity';
import { JourneyTitleEntity } from './journey-title.entity';

export { JourneyTitleEntity, JourneyAwardEntity };
export type { JourneyAudience } from './journey-title.entity';
export type { JourneySubjectType, JourneyAwardSource } from './journey-award.entity';

export const JOURNEY_ENTITIES = [JourneyTitleEntity, JourneyAwardEntity];

/** Shared period key for lifetime career awards (teachers + students). */
export const JOURNEY_LIFETIME_PERIOD = 'lifetime';
export const JOURNEY_STUDENT_PERIOD = JOURNEY_LIFETIME_PERIOD;
export const JOURNEY_TEACHER_PERIOD = JOURNEY_LIFETIME_PERIOD;
