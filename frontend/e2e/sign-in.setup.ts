import { expect, test as setup } from "@playwright/test";
import { emailOf, password, roles, sessionFile } from "./users";

for (const role of roles) {
  setup(`sign in as ${role}`, async ({ request, baseURL }) => {
    const response = await request.post("/api/v1/auth/login", {
      headers: { Origin: baseURL! },
      data: { email: emailOf(role), password },
    });
    expect(response.status()).toBe(204);
    await request.storageState({ path: sessionFile(role) });
  });
}
