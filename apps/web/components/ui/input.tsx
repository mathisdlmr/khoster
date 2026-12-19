import { cn } from 'cn';
import type * as React from 'react';

// shadcn/ui input, restyled: card background, 10 px radius, global 3 px focus outline.
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-10 w-full min-w-0 rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-err',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
