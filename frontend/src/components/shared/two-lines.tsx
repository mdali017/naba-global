import type { ReactNode } from "react";

/** A name with a smaller second line, as in the first column of a list. */
export function TwoLines({ first, second }: { first: ReactNode; second: ReactNode }) {
  return (
    <>
      <span className="block">{first}</span>
      {second && <span className="block font-normal text-muted">{second}</span>}
    </>
  );
}
