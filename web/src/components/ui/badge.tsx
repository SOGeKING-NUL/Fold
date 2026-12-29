import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        expense: "bg-tomato/15 text-tomato-lift border-tomato/35",
        income: "bg-leaf/15 text-leaf-lift border-leaf/35",
        investment: "bg-peri/20 text-peri-lift border-peri/40",
        transfer: "bg-mustard/15 text-mustard border-mustard/35",
        default: "bg-cream/5 text-cream-soft border-night-line",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
