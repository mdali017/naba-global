import Link from "next/link";
import type { ComponentProps } from "react";

export function TextLink(props: ComponentProps<typeof Link>) {
  return (
    <Link
      // Tall enough to hit with a finger on phones.
      className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2 hover:no-underline lg:min-h-0"
      {...props}
    />
  );
}
