import {
  BROKER_CONNECT_MESSAGE,
  BROKER_READY_MESSAGE,
  type BrokerAccount,
  type BrokerAddress,
  type BrokerServiceRequest,
  brokerAiFetch,
  brokerOrigin,
  type GitBackend,
  type GitHost,
  remoteBackend,
} from "@goodfellow-cms/core";
import { type ReactNode, useEffect, useState } from "react";
import { forgetAiKeys } from "./ai-settings.js";
import { useStrings } from "./strings.js";
import { ErrorMessage } from "./ui.js";

/** How long the admin panel waits for the broker around it before saying where to open it. */
const CONNECT_TIMEOUT_MS = 10_000;

type GateState =
  | { status: "connecting" }
  /** Opened on its own, or in a page that isn't the broker: it doesn't sign in here. */
  | { status: "elsewhere" }
  | { status: "connected"; backend: GitBackend; account: BrokerAccount; fetch: typeof fetch };

/**
 * Where a site has a token broker, the admin panel signs in to nothing itself:
 * it waits for the broker, which shows it in a frame, to give it a backend on a
 * port, and says where to open it when it's opened anywhere else. Renders its
 * children with that backend once the broker has connected.
 */
export function BrokerGate({
  broker,
  host,
  children,
}: {
  broker: BrokerAddress;
  /** The site's git host, whose sign-in kept here before the broker is forgotten. */
  host?: GitHost;
  children: (backend: GitBackend, account: BrokerAccount & { fetch: typeof fetch }) => ReactNode;
}) {
  const t = useStrings();
  const origin = brokerOrigin(broker);
  const [state, setState] = useState<GateState>({ status: "connecting" });

  useEffect(() => {
    // Tokens and AI keys kept here from before the broker are within the site's pages' reach: forget them. Signing
    // out ends the sign-in at the host where it can, and whatever it couldn't reach, they're forgotten here anyway.
    forgetAiKeys();
    void forgetSignIn(host);
  }, [host]);

  useEffect(() => {
    if (!origin || window.parent === window) {
      setState({ status: "elsewhere" });
      return;
    }
    let services: MessagePort | undefined;
    const onRoute = () => services?.postMessage({ type: "route", hash: location.hash } satisfies BrokerServiceRequest);
    const onMessage = (event: MessageEvent) => {
      // Only the broker, around this page, gives it a backend.
      if (event.source !== window.parent || event.origin !== origin) return;
      const data = event.data as { type?: unknown; account?: BrokerAccount } | null;
      if (data?.type !== BROKER_CONNECT_MESSAGE || !data.account || event.ports.length !== 2) return;
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      const [backendPort, servicesPort] = event.ports as [MessagePort, MessagePort];
      services = servicesPort;
      const account = data.account;
      const fetch = brokerAiFetch(servicesPort);
      onRoute();
      window.addEventListener("hashchange", onRoute);
      void remoteBackend(backendPort).then((backend) => setState({ status: "connected", backend, account, fetch }));
    };
    const timer = setTimeout(() => setState({ status: "elsewhere" }), CONNECT_TIMEOUT_MS);
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: BROKER_READY_MESSAGE }, origin);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("hashchange", onRoute);
    };
  }, [origin]);

  if (state.status === "connecting") return <p className="gfa-screen">{t("signIn.checking")}</p>;
  if (state.status === "elsewhere") {
    return (
      <div className="gfa-sign-in">
        <h1>{t("signIn.title")}</h1>
        {origin ? (
          <>
            <p>{t("broker.elsewhere")}</p>
            <div>
              <a className="gfa-button gfa-button-primary" href={`${origin}/`}>
                {t("broker.open")}
              </a>
            </div>
          </>
        ) : (
          <ErrorMessage message={t("broker.invalid")} />
        )}
      </div>
    );
  }
  return children(state.backend, { ...state.account, fetch: state.fetch });
}

/** How long forgetting a sign-in waits for the host to sign it out before forgetting it all the same. */
export const FORGET_WAIT_MS = 10_000;

/**
 * Signs out of a sign-in kept in this browser from before the site had a token broker, then forgets it whatever
 * happened, since signing out needs the host, which may not answer: once `wait` has passed, it's forgotten, and the
 * host's answer, should it come, still signs it out, since the host read the sign-in before it asked. A restore still
 * running then may renew the sign-in (GitLab does as it restores it): the host saves nothing once it's forgotten
 * (`GitHost.forget()`), however long the rest of the restore takes, and it's forgotten again once that restore
 * settles, however it ends.
 */
export async function forgetSignIn(host: GitHost | undefined, wait = FORGET_WAIT_MS): Promise<void> {
  if (!host) return;
  let settled = false;
  const signedOut = (async () => {
    try {
      await (await host.restore())?.signOut();
    } catch {
      // Forgotten below all the same.
    }
    settled = true;
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([signedOut, new Promise<void>((resolve) => (timer = setTimeout(resolve, wait)))]);
  } finally {
    clearTimeout(timer);
    host.forget?.();
    // Never rejects, so this runs however the restore ended.
    if (!settled) void signedOut.then(() => host.forget?.());
  }
}
