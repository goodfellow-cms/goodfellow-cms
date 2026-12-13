import { type Config, type Data, resolveAllData } from "@puckeditor/core";
import { useEffect, useState } from "react";

/**
 * `data` with its blocks' `resolveData` run, as preparing a page runs it, for what the editor draws from saved data:
 * blocks such as Code and Entry field fill themselves in there, and render only HTML they made then. Until it's done,
 * the data as it is now: never what an earlier `data` resolved to, such as the synced block chosen before this one.
 */
export function useResolvedData(data: Data, config: Config, metadata: Record<string, unknown>): Data {
  const [resolved, setResolved] = useState<Resolved>();
  useEffect(() => {
    let cancelled = false;
    resolveAllData(data, config, metadata).then(
      (done) => {
        if (!cancelled) setResolved({ data, config, metadata, done: done as Data });
      },
      // A block that can't fill itself in shows what it shows without it, as it did before.
      () => {
        if (!cancelled) setResolved({ data, config, metadata, done: data });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [data, config, metadata]);
  return resolved && resolved.data === data && resolved.config === config && resolved.metadata === metadata
    ? resolved.done
    : data;
}

/** What `data`, with `config` and `metadata`, resolved to. */
interface Resolved {
  data: Data;
  config: Config;
  metadata: Record<string, unknown>;
  done: Data;
}
