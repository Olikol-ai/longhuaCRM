import { ChevronDown } from 'lucide-react';
import { Card } from '@/design-system';
import { cn } from '@/lib/utils';

/**
 * Accessible expand/collapse shell for teacher home widgets.
 */
export default function TeacherCollapsibleWidget({
  id,
  title,
  summary,
  open,
  onOpenChange,
  children,
  className,
}) {
  const panelId = `${id}-panel`;
  const buttonId = `${id}-trigger`;

  return (
    <Card className={cn('overflow-hidden shadow-sm border-border/80', className)}>
      <button
        id={buttonId}
        type="button"
        className="w-full text-left p-4 sm:p-5 flex items-start gap-3 min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onOpenChange(!open)}
      >
        <div className="min-w-0 flex-1 space-y-1">{summary}</div>
        <ChevronDown
          className={cn(
            'h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 mt-0.5',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        className={cn(
          'grid transition-[grid-template-rows] duration-300 ease-out',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="overflow-hidden">
          <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-0 border-t border-border/60">
            <p className="sr-only">{title}</p>
            {children}
          </div>
        </div>
      </div>
    </Card>
  );
}
