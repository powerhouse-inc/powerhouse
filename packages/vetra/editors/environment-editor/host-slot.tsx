/**
 * The Environment editor's host slot: a host that runs Vetra Labs (Vetra
 * Studio) provides the domain environments live under and the component that
 * takes a secret's value. Without a host the editor shows the subdomain alone
 * and says where to set a secret.
 */
import {
  createContext,
  useContext,
  type ComponentType,
  type ReactNode,
} from "react";

export type EnvironmentHost = {
  /** The domain environments are served under; their address is `https://<subdomain>.<labsDomain>`. */
  labsDomain?: string;
  /** Takes the value of one of the environment's secrets; the document never holds it. */
  SecretValueField?: ComponentType<{ environment: string; secret: string }>;
};

const EnvironmentHostContext = createContext<EnvironmentHost>({});

export function EnvironmentHostProvider({
  host,
  children,
}: {
  host: EnvironmentHost;
  children: ReactNode;
}) {
  return (
    <EnvironmentHostContext.Provider value={host}>
      {children}
    </EnvironmentHostContext.Provider>
  );
}

/** The host's slots, or an empty host when the editor has none. */
export function useEnvironmentHost(): EnvironmentHost {
  return useContext(EnvironmentHostContext);
}
