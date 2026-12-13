import type { OwnerAccess } from "@goodfellow-cms/core";

/**
 * The backend's owner access, telling `setActive` whenever it starts or stops being used, so every screen
 * showing it updates together. A token broker's offers `requestToken()` in place of `applyToken()`, so its
 * owner token is asked for in the broker's own page and never in the admin panel's, which the site's own
 * code may reach.
 */
export function trackedOwnerAccess(
  backend: OwnerAccess,
  active: boolean,
  setActive: (active: boolean) => void,
): OwnerAccess {
  const { requestToken, startRedirect } = backend;
  return {
    tokenLink: backend.tokenLink,
    active,
    problem: backend.problem,
    ...(startRedirect && { startRedirect: (options) => startRedirect.call(backend, options) }),
    ...(requestToken && {
      async requestToken() {
        await requestToken.call(backend);
        setActive(backend.active);
      },
    }),
    async applyToken(token) {
      // Through a broker there's nowhere for a token typed here to go, so it's never taken.
      if (requestToken) throw new Error("The owner token is asked for in the token broker's page.");
      await backend.applyToken(token);
      setActive(true);
    },
    forget() {
      backend.forget();
      setActive(false);
    },
  };
}
