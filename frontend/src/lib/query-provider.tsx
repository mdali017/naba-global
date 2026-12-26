"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import { SuccessDialog } from "@/components/shared/success-dialog";
import { createQueryClient } from "./query-client";
import type { Success } from "./success";

export function QueryProvider({ children }: { children: ReactNode }) {
  const [success, setSuccess] = useState<Success>();
  const [client] = useState(() => createQueryClient(setSuccess));
  const close = useCallback(() => setSuccess(undefined), []);

  return (
    <QueryClientProvider client={client}>
      {children}
      {success && <SuccessDialog success={success} onClose={close} />}
    </QueryClientProvider>
  );
}
