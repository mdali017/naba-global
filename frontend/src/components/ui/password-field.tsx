"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ComponentProps, useState } from "react";
import { TextField } from "./text-field";

type PasswordFieldProps = Omit<ComponentProps<typeof TextField>, "type" | "action">;

export function PasswordField(props: PasswordFieldProps) {
  const t = useTranslations("Login");
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <TextField
      type={visible ? "text" : "password"}
      maxLength={128}
      action={
        <button
          type="button"
          aria-label={t(visible ? "hidePassword" : "showPassword")}
          onClick={() => setVisible(!visible)}
          className="grid size-11 place-items-center rounded-lg text-muted hover:text-text"
        >
          <Icon aria-hidden className="size-5" />
        </button>
      }
      {...props}
    />
  );
}
