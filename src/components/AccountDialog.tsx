import type { ReactNode } from "react";
import { ChevronRight, CreditCard, KeyRound, LogOut, UserRound } from "lucide-react";
import type { Workspace } from "@/lib/types";
import { GoogleMark } from "./AuthDialog";
import { Modal } from "./shared";
import styles from "./AccountDialog.module.css";

export default function AccountDialog({
  user,
  warning,
  busy,
  close,
  pricing,
  recovery,
  signOut,
  erase,
}: {
  user: NonNullable<Workspace["user"]>;
  warning: ReactNode;
  busy: boolean;
  close: () => void;
  pricing: () => void;
  recovery: () => void;
  signOut: () => Promise<void>;
  erase: () => void;
}) {
  const google = user.provider === "google";

  return (
    <Modal title="My account" close={close} className={styles.dialog}>
      {warning}
      <div className={styles.identity}>
        <span className={styles.avatar}>
          {google ? <GoogleMark /> : <UserRound size={21} aria-hidden="true" />}
        </span>
        <div>
          <strong>{google ? "Signed in with Google" : user.username}</strong>
          <span>{google ? "Use Google to recover access." : "Gateleaf account"}</span>
        </div>
      </div>
      <div className={styles.actions}>
        <button type="button" onClick={pricing}>
          <CreditCard size={19} aria-hidden="true" />
          <span>Plans and pricing</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        {!google && (
          <button type="button" onClick={recovery}>
            <KeyRound size={19} aria-hidden="true" />
            <span>Get recovery code</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={styles.sessionActions}>
        <button type="button" className={styles.signOut} disabled={busy} onClick={() => void signOut()}>
          <LogOut size={17} aria-hidden="true" /> Sign out
        </button>
        <button type="button" className={styles.erase} onClick={erase}>Delete account</button>
      </div>
    </Modal>
  );
}
