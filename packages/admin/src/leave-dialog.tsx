import { useEffect, useState } from "react";
import { setLeaveAsker } from "./router.js";
import { useStrings } from "./strings.js";
import { Button, Dialog } from "./ui.js";

/**
 * Asks before leaving a screen with unpublished changes, with buttons that say
 * what each does, in place of the browser's OK and Cancel.
 */
export function LeaveDialog() {
  const t = useStrings();
  const [leave, setLeave] = useState<() => void>();
  useEffect(() => {
    setLeaveAsker((next) => setLeave(() => next));
    return () => setLeaveAsker(undefined);
  }, []);
  if (!leave) return null;
  return (
    <Dialog title={t("unsaved.title")} onClose={() => setLeave(undefined)}>
      <p>{t("unsaved.body")}</p>
      <div className="gfa-dialog-actions">
        <Button
          onClick={(event) => {
            const dialog = event.currentTarget.closest("dialog");
            if (dialog?.open) dialog.close();
            else setLeave(undefined);
          }}
        >
          {t("unsaved.stay")}
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            setLeave(undefined);
            leave();
          }}
        >
          {t("unsaved.leave")}
        </Button>
      </div>
    </Dialog>
  );
}
