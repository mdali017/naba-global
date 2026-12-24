import { useEffect, useState } from "react";

/** The value once it has not changed for a moment, so typing does not ask the API every time. */
export function useDebounced<Value>(value: Value, milliseconds = 400) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), milliseconds);
    return () => clearTimeout(timer);
  }, [value, milliseconds]);
  return settled;
}
