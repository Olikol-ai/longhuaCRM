import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ContentLifecycleStatus } from '../enums';

/**
 * Shared guards for draft → published → archived content.
 * Domain rule (docs/assessment): published content is immutable in-place.
 */
@Injectable()
export class AssessmentContentGuard {
  requireFound<T>(entity: T | null | undefined, label: string): T {
    if (!entity) {
      throw new NotFoundException(`${label} not found`);
    }
    return entity;
  }

  /**
   * Only draft content may be mutated in place.
   * Published exams/questions/blocks stay frozen; attempts use snapshots.
   */
  assertDraft(status: ContentLifecycleStatus, label: string): void {
    if (status === ContentLifecycleStatus.Published) {
      throw new ConflictException(
        `${label} is published and cannot be modified`,
      );
    }
    if (status === ContentLifecycleStatus.Archived) {
      throw new ConflictException(
        `${label} is archived and cannot be modified`,
      );
    }
  }

  /** Alias used by authoring services — same draft-only rule. */
  assertEditable(status: ContentLifecycleStatus, label: string): void {
    this.assertDraft(status, label);
  }

  assertCanPublish(status: ContentLifecycleStatus, label: string): void {
    if (status === ContentLifecycleStatus.Published) {
      throw new ConflictException(`${label} is already published`);
    }
    if (status === ContentLifecycleStatus.Archived) {
      throw new ConflictException(`${label} is archived and cannot be published`);
    }
  }

  assertCanArchive(status: ContentLifecycleStatus, label: string): void {
    if (status === ContentLifecycleStatus.Archived) {
      throw new ConflictException(`${label} is already archived`);
    }
  }

  assertNotArchived(status: ContentLifecycleStatus, label: string): void {
    if (status === ContentLifecycleStatus.Archived) {
      throw new ConflictException(`${label} is archived and cannot be modified`);
    }
  }

  assertPublished(status: ContentLifecycleStatus, label: string): void {
    if (status !== ContentLifecycleStatus.Published) {
      throw new ConflictException(`${label} must be published`);
    }
  }
}
