import { type Config, type Data, resolveAllData } from "@puckeditor/core";
import { useEffect, useState } from "react";

/**
 * `data` with its blocks' `resolveData` run, as preparing a page runs it, for what the editor draws from saved data:
 * blocks such as Code and Entry field fill themselves in there, and render only HTML they made then. Until it's done,
 * the data as it was.
 */
export function useResolvedData(data: Data, config: Config, metadata: Record<string, unknown>): Data {
  const [resolved, setResolved] = useState<Data>(data);
  useEffect(() => {
    let cancelled = false;
    resolveAllData(data, config, metadata).then(
      (done) => {
        if (!cancelled) setResolved(done as Data);
      },
      // A block that can't fill itself in shows what it shows without it, as it did before.
      () => {
        if (!cancelled) setResolved(data);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [data, config, metadata]);
  return resolved;
}
