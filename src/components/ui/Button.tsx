import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 select-none cursor-pointer touch-manipulation',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-primary/90 active:opacity-90',
        primary:
          'bg-primary text-primary-foreground hover:bg-primary/90 active:opacity-90',
        secondary:
          'bg-card text-foreground border border-border hover:bg-secondary/70 active:bg-secondary',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:opacity-90',
        danger:
          'bg-card text-destructive border border-destructive/30 hover:bg-destructive/10 active:bg-destructive/15',
        outline:
          'border border-border bg-transparent text-foreground hover:bg-secondary/60 active:bg-secondary',
        ghost:
          'hover:bg-secondary/70 hover:text-foreground',
        link:
          'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-11 min-w-[44px] md:h-9 md:min-w-0 px-4 py-2 rounded-xl',
        sm: 'h-11 min-w-[44px] md:h-8 md:min-w-0 rounded-lg px-3 text-xs',
        lg: 'h-12 min-w-[44px] rounded-xl px-6 text-sm font-semibold',
        icon: 'h-11 w-11 md:h-9 md:w-9 p-0 rounded-xl',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
