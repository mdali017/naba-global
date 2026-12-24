"use client";

import type { ComponentProps } from "react";
import DashboardError from "./(dashboard)/error";

/** Catches what fails before the menu is drawn, such as an unreachable API. */
export default function ErrorPage(props: ComponentProps<typeof DashboardError>) {
  return (
    <main className="mx-auto w-full max-w-360 p-4 sm:p-6">
      <DashboardError {...props} />
    </main>
  );
}
