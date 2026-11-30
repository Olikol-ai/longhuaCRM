/**
 * Block/section chrome for learners: title + instruction once before questions.
 * Renders nothing when both fields are empty (legacy content without metadata).
 */
export default function LearnerSectionHeader({ title, description }) {
  const safeTitle = String(title || '').trim();
  const safeDescription = String(description || '').trim();
  if (!safeTitle && !safeDescription) return null;

  return (
    <header
      className="rounded-2xl border border-border bg-muted/40 px-4 py-3 sm:px-5 sm:py-4 space-y-1.5"
      data-testid="learner-section-header"
    >
      {safeTitle ? (
        <h2
          className="text-base sm:text-lg font-semibold text-foreground"
          data-testid="learner-section-title"
        >
          {safeTitle}
        </h2>
      ) : null}
      {safeDescription ? (
        <p
          className="text-sm text-muted-foreground whitespace-pre-wrap"
          data-testid="learner-section-description"
        >
          {safeDescription}
        </p>
      ) : null}
    </header>
  );
}
