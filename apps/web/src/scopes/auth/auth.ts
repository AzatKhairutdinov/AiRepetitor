import { inferAdditionalFields, usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

const optional = { type: "string", required: false } as const;

// Same origin: the Vite dev server proxies /api to the Worker.
export const authClient = createAuthClient({
  // The types of the account fields that the API adds (apps/api/src/scopes/auth/auth.ts).
  plugins: [
    inferAdditionalFields({
      user: { firstName: optional, lastName: optional, phone: optional, country: optional },
    }),
    usernameClient(),
  ],
});
