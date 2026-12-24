import { getRequestConfig } from "next-intl/server";
import { getPreferences } from "@/lib/preferences-server";

export default getRequestConfig(async () => {
  const { locale } = await getPreferences();

  return {
    locale,
    timeZone: "Asia/Dhaka",
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
