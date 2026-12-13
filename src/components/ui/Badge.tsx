import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors select-none',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-xs',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        destructive:
          'bg-destructive text-destructive-foreground shadow-xs',
        outline:
          'border border-border text-foreground',
        // CEFR levels — calm tonal progression from warm stone to botanical pine
        A1: 'bg-badge-stone-bg text-badge-stone-fg border border-badge-stone-border',
        A2: 'bg-badge-sand-bg text-badge-sand-fg border border-badge-sand-border',
        B1: 'bg-badge-slate-bg text-badge-slate-fg border border-badge-slate-border',
        B2: 'bg-badge-mist-bg text-badge-mist-fg border border-badge-mist-border',
        C1: 'bg-badge-sage-bg text-badge-sage-fg border border-badge-sage-border',
        C2: 'bg-badge-pine-bg text-badge-pine-fg border border-badge-pine-border',
        // Learning Statuses — de-weaponized organic maturation progression
        New: 'bg-badge-stone-bg text-badge-stone-fg border border-badge-stone-border',
        Learning: 'bg-badge-sand-bg text-badge-sand-fg border border-badge-sand-border',
        Familiar: 'bg-badge-slate-bg text-badge-slate-fg border border-badge-slate-border',
        Strong: 'bg-badge-sage-bg text-badge-sage-fg border border-badge-sage-border',
        Mastered: 'bg-badge-pine-bg text-badge-pine-fg border border-badge-pine-border',
        // Psychological Recall Variants
        again: 'bg-recall-again/10 text-recall-again border border-recall-again/25',
        hard: 'bg-recall-hard/10 text-recall-hard border border-recall-hard/25',
        good: 'bg-recall-good/10 text-recall-good border border-recall-good/25',
        easy: 'bg-recall-easy/10 text-recall-easy border border-recall-easy/25',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant = 'default', children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {children}
    </span>
  );
}

export { Badge, badgeVariants };
