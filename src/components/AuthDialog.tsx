import { useState, type FormEvent, type ReactNode } from "react";
import { Modal, spin } from "./shared";
import type { Invitation } from "@/lib/types";
import styles from "./AuthDialog.module.css";

// GL-043: why the dialog opened decides its title and default form. Only an
// explicit sign-in says "Welcome back"; everyone else starts with an account.
export type AuthContext = "signin" | "save" | "join" | "account";
// Listed when tab recovery cannot keep the guest's draft (GL-022).
export const unfinishedDraft = "your unfinished plan and notes";
export type JoinPreview = {
  token: string;
  invitation?: Invitation;
  error?: string;
};

// Google's standard multicolour "G" mark, unmodified (Sign in with Google
// branding guidelines). Shown on a white button with a neutral outline.
export function GoogleMark() {
  return (
    <svg
      className={styles.mark}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

// Google aliases are random ("Traveler+…"), so they are not shown as a name.
export function organizerName(invitation?: Invitation) {
  const name = invitation?.organizer.trim();
  return name && !name.includes("+") ? name : undefined;
}
export function possessive(name: string) {
  return name + (/s$/i.test(name) ? "’" : "’s");
}

export function joinTitle(join?: JoinPreview) {
  const who = organizerName(join?.invitation);
  if (join?.error) return "Join this trip";
  return who ? "Join " + possessive(who) + " trip" : "Join this trip";
}

export function JoinSummary({ invitation }: { invitation: Invitation }) {
  const name = organizerName(invitation);
  const who = name ?? "The organizer";
  return (
    <div className={styles.join}>
      <p>
        {name ? (
          <>
            <strong>{name}</strong> invited you to{" "}
          </>
        ) : (
          "You’re invited to "
        )}
        <strong>{invitation.title}</strong>.
      </p>
      <p>
        {invitation.shares
          ? "You’ll see " +
            (name ? possessive(name) : "the organizer’s") +
            " plan, flights, hotels and itinerary, kept up to date. "
          : who +
            " isn’t sharing trip details right now; you’ll add your own dates. "}
        {who === "The organizer" ? "They see" : who + " sees"} only your
        username and the progress you share. Your documents and checklist stay
        private.
      </p>
    </div>
  );
}

export default function AuthDialog({
  mode,
  context,
  join,
  google,
  busy,
  warning,
  submit,
  switchMode,
  forgot,
  close,
  retryJoin,
}: {
  mode: "login" | "register";
  context: AuthContext;
  join?: JoinPreview;
  google: {
    enabled: boolean;
    pending: boolean;
    cancelling: boolean;
    notice: string;
    inApp: string | null;
    // What a same-tab Google redirect cannot bring back, awaiting a choice.
    losing: string[] | null;
    start: () => void;
    confirmRedirect: () => void;
    cancelRedirect: () => void;
    cancel: () => void;
  };
  busy: boolean;
  warning: ReactNode;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  switchMode: (mode: "login" | "register") => void;
  forgot: () => void;
  close: () => void;
  retryJoin: () => void;
}) {
  const [usernameForm, showUsernameForm] = useState(false);
  const joining = context === "join";
  const who = organizerName(join?.invitation);
  const register = mode === "register";
  const title = joining
    ? joinTitle(join)
    : context === "save"
      ? "Save your trip"
      : register
        ? "Create your account"
        : "Welcome back";
  const intro = joining
    ? register
      ? "Create your account to join."
      : "Sign in to join " + (who ? possessive(who) + " trip." : "this trip.")
    : context === "save"
      ? register
        ? "Create an account to keep this trip private and open it on any device."
        : "Sign in and we’ll save this trip to your account."
      : register
        ? "Save trips privately and review documents with AI."
        : context === "signin"
          ? "Sign in to open your saved trips."
          : "Sign in to save trips and review documents with AI.";
  // New visitors see Google first; the username form is one tap away.
  const formVisible = !google.enabled || !register || usernameForm;
  const expired =
    !!join?.error && /expired|already been used/i.test(join.error);
  // Only a link that can no longer work replaces the form. A busy or offline
  // check still lets the visitor create an account; joining checks again.
  if (joining && expired)
    return (
      <Modal title={title} close={close}>
        <div className="problem" role="alert">
          <span>{join!.error}</span>
        </div>
        <p>
          Invitation links work once, for 24 hours. Ask the person who invited
          you for a new link. You can still plan your own trip.
        </p>
        <button className="primary" onClick={close}>
          Plan my own trip
        </button>
      </Modal>
    );
  const draftLost = !!google.losing?.includes(unfinishedDraft);
  return (
    <Modal title={title} close={close}>
      <p>{intro}</p>
      {joining && join?.invitation && (
        <JoinSummary invitation={join.invitation} />
      )}
      {joining && !join?.invitation && !join?.error && (
        <p role="status">Checking the invitation…</p>
      )}
      {joining && join?.error && (
        <div className="problem" role="alert">
          <span>
            We couldn’t check the invitation just now. You can still create your
            account; joining checks the link again.
          </span>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={retryJoin}
          >
            Try again
          </button>
        </div>
      )}
      {context === "save" && (
        <p className="muted">
          Selected files and unconfirmed notes stay in this tab.
        </p>
      )}
      {!formVisible && warning}
      {google.enabled && (
        <div className="stack small">
          <button
            type="button"
            className={styles.google}
            onClick={google.start}
            disabled={busy || google.pending || !!google.losing}
          >
            {google.pending ? spin : <GoogleMark />}
            <span>Continue with Google</span>
          </button>
          {google.losing ? (
            <div className={styles.redirect} role="alert">
              <strong>Google opens in this tab.</strong>
              <p>
                {draftLost
                  ? "Nothing in this tab is kept while you are away. "
                  : "Your plan and notes come back after you sign in. "}
                These stay only in this tab and would be lost:{" "}
                {google.losing.join(", ")}.
              </p>
              <div className="row wrap">
                <button
                  type="button"
                  className="primary compact"
                  onClick={google.confirmRedirect}
                  disabled={busy}
                >
                  Continue to Google
                </button>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    showUsernameForm(true);
                    google.cancelRedirect();
                  }}
                >
                  Use a username instead
                </button>
              </div>
            </div>
          ) : google.inApp ? (
            <small className="muted">
              You’re in {google.inApp}’s browser, so Google opens in this tab
              and brings you back. If Google says this browser isn’t supported,
              open Gateleaf in Chrome or Safari, or use a username.
            </small>
          ) : (
            !google.pending && (
              <small className="muted">
                Google opens in a new window. Your work stays in this tab.
              </small>
            )
          )}
          {google.notice && <p role="status">{google.notice}</p>}
          {google.pending && (
            <>
              <p role="status">
                Finish signing in with Google, then return here.
              </p>
              <button
                type="button"
                className="link"
                onClick={google.cancel}
                disabled={busy || google.cancelling}
              >
                Cancel Google sign-in
              </button>
            </>
          )}
          {formVisible ? (
            <div className={styles.or} aria-hidden="true">
              <span>or use a username</span>
            </div>
          ) : (
            !google.losing && (
              <button
                type="button"
                className="link"
                disabled={google.pending}
                onClick={() => showUsernameForm(true)}
              >
                Use a username and password instead
              </button>
            )
          )}
        </div>
      )}
      {formVisible && (
        <form onSubmit={submit} className="stack">
          {warning}
          <label>
            Username
            <input
              required
              minLength={3}
              maxLength={40}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="At least 3 characters"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              required
              minLength={10}
              maxLength={128}
              placeholder="At least 10 characters"
              autoComplete={register ? "new-password" : "current-password"}
            />
          </label>
          {register && (
            <div className="stack tiny">
              <label className="check">
                <input
                  type="checkbox"
                  name="offerRecovery"
                  aria-describedby="recovery-note"
                />
                Show my one-time recovery code after sign-up
              </label>
              <small className="muted" id="recovery-note">
                Save this code somewhere safe — it’s the only way to reset your
                password if you forget it. You can also get one later in
                Account.
              </small>
            </div>
          )}
          <button
            className="primary"
            disabled={
              busy ||
              google.pending ||
              (joining && !join?.invitation && !join?.error)
            }
          >
            {busy && spin}
            {register
              ? joining
                ? "Create account and join"
                : "Create account"
              : joining
                ? "Sign in and join"
                : "Sign in"}
          </button>
        </form>
      )}
      {!register && (
        <button className="link" onClick={forgot} disabled={google.pending}>
          Forgot password?
        </button>
      )}
      <button
        className="link"
        disabled={google.pending}
        onClick={() => switchMode(register ? "login" : "register")}
      >
        {register
          ? "Already have an account? Sign in"
          : "New here? Create account"}
      </button>
    </Modal>
  );
}
