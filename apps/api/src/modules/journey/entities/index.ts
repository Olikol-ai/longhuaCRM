import { JourneyAwardEntity } from './journey-award.entity';
import { JourneyNotificationOutboxEntity } from './journey-notification-outbox.entity';
import { JourneyOfficeVisitEntity } from './journey-office-visit.entity';
import { JourneyStreakEntity } from './journey-streak.entity';
import { JourneyTitleEntity } from './journey-title.entity';
import { LessonScheduleEventEntity } from './lesson-schedule-event.entity';

export {
  JourneyTitleEntity,
  JourneyAwardEntity,
  JourneyStreakEntity,
  JourneyOfficeVisitEntity,
  JourneyNotificationOutboxEntity,
  LessonScheduleEventEntity,
};
export type {
  JourneyAudience,
  JourneyCategory,
  JourneyRarity,
  JourneyMetricKind,
} from './journey-title.entity';
export type { JourneySubjectType, JourneyAwardSource } from './journey-award.entity';
export type { JourneyOutboxStatus } from './journey-notification-outbox.entity';
export type { JourneyOfficeVisitSource } from './journey-office-visit.entity';
export type { LessonScheduleEventType } from './lesson-schedule-event.entity';

export const JOURNEY_ENTITIES = [
  JourneyTitleEntity,
  JourneyAwardEntity,
  JourneyStreakEntity,
  JourneyOfficeVisitEntity,
  JourneyNotificationOutboxEntity,
  LessonScheduleEventEntity,
];

/** Shared period key for lifetime career awards (teachers + students). */
export const JOURNEY_LIFETIME_PERIOD = 'lifetime';
export const JOURNEY_STUDENT_PERIOD = JOURNEY_LIFETIME_PERIOD;
export const JOURNEY_TEACHER_PERIOD = JOURNEY_LIFETIME_PERIOD;
