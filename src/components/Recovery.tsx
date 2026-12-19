import { useState, type FormEvent } from "react";
import { Modal, download, type App } from "./shared";

export function Recovery({
  app,
  close,
  login,
  initialCode = "",
  warning,
}: {
  app: App;
  close: () => void;
  login: () => void;
  initialCode?: string;
  warning: React.ReactNode;
}) {
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState("");
  const reset = !app.workspace.user;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password"));
    if (reset && password !== form.get("repeat")) {
      setError("The two new passwords don’t match.");
      return;
    }
    setError("");
    const reply = await app.send(
      reset
        ? {
            action: "reset",
            username: String(form.get("username")),
            password,
            code: String(form.get("code")),
          }
        : { action: "recoveryCode", password },
    );
    if (reply?.recoveryCode) setCode(reply.recoveryCode);
  }
  const leave = () => {
    if (!app.busy) (code && reset ? login : close)();
  };
  return (
    <Modal
      title={
        code
          ? "Save your recovery code"
          : reset
            ? "Reset password"
            : "Account recovery"
      }
      close={leave}
    >
      {code ? (
        <>
          {reset && (
            <p>Your password has changed. You’re signed out on all devices.</p>
          )}
          <p>
            Store this one-use code in a password manager or a safe place.
            Anyone with the code and your username can reset your password.
          </p>
          <label>
            New recovery code
            <input
              readOnly
              autoComplete="off"
              onFocus={(e) => e.target.select()}
              value={code}
            />
          </label>
          <p className="muted">
            This code is shown once.{" "}
            {initialCode
              ? "Save it before continuing."
              : "Your previous code has expired."}
          </p>
          <button
            className="border-btn"
            onClick={() =>
              download(
                "Gateleaf-recovery.txt",
                "Gateleaf one-use recovery code\n\n" +
                  code +
                  "\n\nKeep it private and separate from your username.\n",
              )
            }
          >
            Download code
          </button>
          <button className="primary" onClick={leave}>
            {reset ? "Back to sign in" : "Done"}
          </button>
        </>
      ) : (
        <form className="stack" onSubmit={submit}>
          {reset ? (
            <>
              <p>
                Use the one-time code you saved from your account. Without a
                code or your password we can’t restore access to private trips.
              </p>
              <label>
                Username
                <input
                  required
                  name="username"
                  autoComplete="username"
                  minLength={3}
                  maxLength={40}
                />
              </label>
              <label>
                Recovery code
                <input
                  required
                  name="code"
                  autoComplete="off"
                  maxLength={100}
                  spellCheck={false}
                />
              </label>
            </>
          ) : (
            <p>
              Get a one-time code to reset your password if you forget it.
              Creating a new code replaces the old one.
            </p>
          )}
          <label>
            {reset ? "New password" : "Current password"}
            <input
              required
              type="password"
              name="password"
              autoComplete={reset ? "new-password" : "current-password"}
              minLength={10}
              maxLength={128}
            />
          </label>
          {reset && (
            <label>
              Repeat new password
              <input
                required
                type="password"
                name="repeat"
                autoComplete="new-password"
                minLength={10}
                maxLength={128}
              />
            </label>
          )}
          {warning}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={app.busy}>
            {reset ? "Reset password" : "Generate recovery code"}
          </button>
          {reset && (
            <button
              className="link"
              type="button"
              onClick={login}
              disabled={app.busy}
            >
              Back to sign in
            </button>
          )}
        </form>
      )}
    </Modal>
  );
}
