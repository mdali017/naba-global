"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useContext, useState } from "react";
import { backFrom, followTrail } from "./trail";

const BackContext = createContext<string | undefined>(undefined);

/** Remembers the pages someone came through, for the back button of every page. */
export function BackProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const here = params.size > 0 ? `${pathname}?${params}` : pathname;
  const [trail, setTrail] = useState([here]);
  if (trail.at(-1) !== here) setTrail(followTrail(trail, here));

  return <BackContext value={backFrom(trail)}>{children}</BackContext>;
}

/** The address "back" leads to, or nothing on a start page. */
export const useBackHref = () => useContext(BackContext);
