/**
 * The package editor's GitHub slot: a host that connects projects to GitHub
 * (Vetra Studio) provides the component its GitHub section shows, in place of
 * the plain "Github Repository" field. Without a host the field stays.
 */
import {
  createContext,
  createElement,
  useContext,
  type ComponentType,
  type ReactNode,
} from "react";

/** What a host renders for the package's GitHub section; it gets the address the document holds. */
export type PackageGithubSlot = ComponentType<{ githubUrl: string | null }>;

const PackageGithubSlotContext = createContext<PackageGithubSlot | undefined>(
  undefined,
);

export function PackageGithubSlotProvider({
  slot,
  children,
}: {
  slot: PackageGithubSlot;
  children: ReactNode;
}) {
  return (
    <PackageGithubSlotContext.Provider value={slot}>
      {children}
    </PackageGithubSlotContext.Provider>
  );
}

/** The host's GitHub component, or undefined when the editor has no host for it. */
export function usePackageGithubSlot(): PackageGithubSlot | undefined {
  return useContext(PackageGithubSlotContext);
}

/** Where the editor shows the host's GitHub component (nothing without a host). */
export function PackageGithubSlotOutlet({
  githubUrl,
}: {
  githubUrl: string | null;
}) {
  const slot = useContext(PackageGithubSlotContext);
  return slot ? createElement(slot, { githubUrl }) : null;
}
