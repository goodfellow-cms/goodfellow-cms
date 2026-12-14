import { SEARCH_ATTRIBUTE } from "@goodfellow-cms/core";
import { classNameField, useParts, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";
import { SEARCH_PARTS } from "./parts.js";
import { SearchBox } from "./search-box.js";

export interface SearchProps {
  label: string;
  placeholder: string;
  noResults: string;
  unavailable: string;
  /** What screen readers hear once results show, with `{count}`. "Pages found: {count}" where it's missing. */
  found?: string;
  className: string;
}

/**
 * A search box for the whole site, which shows results as visitors type. Sites
 * with one get a search index when they're built (with Pagefind), which searches
 * in the visitor's browser, so no search service is needed.
 */
export const Search: ComponentConfig<SearchProps> = withParts(
  {
    label: "Search",
    fields: {
      placeholder: { type: "text", label: "Text in the empty box" },
      label: { type: "text", label: "Name of the box, for screen readers" },
      noResults: { type: "text", label: "When nothing matches ({query} is what was searched for)" },
      unavailable: { type: "text", label: "When search isn't available, such as before the site is built" },
      found: { type: "text", label: "What screen readers hear when results show ({count} is how many)" },
      className: classNameField,
    },
    defaultProps: {
      placeholder: "Search",
      label: "Search this site",
      noResults: "No pages match “{query}”. Try fewer words or check the spelling.",
      unavailable: "Search works on the published site.",
      found: "Pages found: {count}",
      className: "",
    },
    render: ({ className, label, placeholder, noResults, unavailable, found }) => {
      const part = useParts();
      return (
        // The attribute tells builds to index the site; the box works in the browser with `searchScript()`.
        <div className={part("gf-search", "w-full max-w-sm", className)} {...{ [SEARCH_ATTRIBUTE]: "" }}>
          <SearchBox
            label={label}
            placeholder={placeholder}
            noResults={noResults}
            unavailable={unavailable}
            found={found || undefined}
          />
        </div>
      );
    },
  },
  SEARCH_PARTS,
);
