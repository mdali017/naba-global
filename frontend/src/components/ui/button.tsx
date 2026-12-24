import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps } from "react";

const variants = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  secondary: "border border-border bg-surface text-text hover:bg-surface-hover",
  danger: "border border-border bg-surface text-danger hover:bg-danger-soft",
};

type Variant = keyof typeof variants;

const buttonClass = (variant: Variant, className?: string) =>
  clsx(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-center text-sm font-medium transition-colors disabled:opacity-60 lg:min-h-10",
    variants[variant],
    className,
  );

export function Button({
  variant = "primary",
  type = "button",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={buttonClass(variant, className)} {...props} />;
}
