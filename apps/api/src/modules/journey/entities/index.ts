import { JourneyAwardEntity } from './journey-award.entity';
import { JourneyTitleEntity } from './journey-title.entity';

export { JourneyTitleEntity, JourneyAwardEntity };
export type { JourneyAudience } from './journey-title.entity';
export type { JourneySubjectType, JourneyAwardSource } from './journey-award.entity';

export const JOURNEY_ENTITIES = [JourneyTitleEntity, JourneyAwardEntity];

export const JOURNEY_STUDENT_PERIOD = 'lifetime';
