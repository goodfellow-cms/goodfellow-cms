import type { ComponentConfig } from "@puckeditor/core";

/**
 * Open Source Alternatives' badge, in the HTML they gave for it: free listings
 * carry it on the project's README and its website, and they check for it
 * during review. Keep it exactly as given, since they don't say what their
 * check looks for: rendering it with `SiteLink` and `SiteImage`, as blocks
 * otherwise should, could change its HTML.
 */
const BADGE =
  '<a href="https://www.opensourcealternatives.to"><img src="https://www.opensourcealternatives.to/badge-osa.svg" alt="As seen on Open Source Alternatives"></a>';

export const ListingBadge: ComponentConfig = {
  label: "Open Source Alternatives badge",
  fields: {},
  // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string written here, never content
  render: () => <div className="mt-4" dangerouslySetInnerHTML={{ __html: BADGE }} />,
};
