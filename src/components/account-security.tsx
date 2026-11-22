"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, KeyRound, LoaderCircle, Mail, UserRound } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/components/workspace-dialogs";
import type { AppUser } from "@/lib/auth/user";
import styles from "@/components/workspace-settings.module.css";

type AccountChange = "name" | "email" | "password";
type AccountChangeResult = { user: AppUser; message: string };

export function AccountSecurity({ user, onUserUpdated }: { user: AppUser; onUserUpdated: (user: AppUser) => void }) {
  const router = useRouter();
  const [action, setAction] = useState<AccountChange | null>(null);
  const [message, setMessage] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);

  function close() {
    setAction(null);
    trigger.current?.focus();
  }

  return <>
    {user.pendingEmail && <p className={styles.securityMessage} role="status">Pending email: <strong>{user.pendingEmail}</strong>. Check the confirmation links in your inboxes.</p>}
    <div className={styles.accountActions}>
      <button type="button" className="button secondary full-width" onClick={(event) => { trigger.current = event.currentTarget; setMessage(""); setAction("name"); }}><UserRound size={14} /> Change name</button>
      <button type="button" className="button secondary full-width" onClick={(event) => { trigger.current = event.currentTarget; setMessage(""); setAction("email"); }}><Mail size={14} /> Change email</button>
      <button type="button" className="button secondary full-width" onClick={(event) => { trigger.current = event.currentTarget; setMessage(""); setAction("password"); }}><KeyRound size={14} /> Change password</button>
    </div>
    {message && <p className={styles.securityMessage} role="status"><Check size={13} /> {message}</p>}
    {action && <AccountChangeDialog action={action} currentEmail={user.email} currentName={user.fullName} onClose={close} onCompleted={(result) => {
      onUserUpdated(result.user);
      setMessage(result.message);
      close();
      router.refresh();
    }} />}
  </>;
}

function AccountChangeDialog({ action, currentEmail, currentName, onClose, onCompleted }: { action: AccountChange; currentEmail: string; currentName: string; onClose: () => void; onCompleted: (result: AccountChangeResult) => void }) {
  const [fullName, setFullName] = useState(currentName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submissionLock = useRef(false);
  const changingName = action === "name";
  const changingEmail = action === "email";
  const nameUnchanged = changingName && (!fullName.trim() || fullName.trim() === currentName);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current || nameUnchanged) return;
    const form = new FormData(event.currentTarget);
    const currentCredentials = { currentEmail: form.get("currentEmail"), currentPassword };
    const input = changingName
      ? { action, fullName: fullName.trim() }
      : changingEmail
        ? { action, ...currentCredentials, newEmail: form.get("newEmail") }
        : { action, ...currentCredentials, newPassword: form.get("newPassword"), confirmPassword: form.get("confirmPassword") };
    submissionLock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<AccountChangeResult>("/api/account", input);
      onCompleted(result);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Your account could not be updated. Please try again.");
    } finally {
      // Password confirmation is only held in memory and must be re-entered after a failed attempt.
      setCurrentPassword("");
      setBusy(false);
      submissionLock.current = false;
    }
  }

  return <Modal title={changingName ? "Change name" : changingEmail ? "Change email address" : "Change password"} description={changingName ? "Choose the display name shown across your account. This does not change your sign-in details." : "For your security, enter your current email and current password to confirm this change."} onClose={onClose} dismissible={!busy}>
    <form className="form-stack" onSubmit={submit} aria-describedby={error ? "account-change-error" : undefined} aria-busy={busy}>
      <fieldset className={styles.securityFields} disabled={busy}>
        {changingName ? <label>Name<input name="fullName" type="text" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={100} autoFocus /></label> : <>
        <label>Current email<input name="currentEmail" type="email" autoComplete="username" placeholder={currentEmail} required maxLength={254} autoFocus /></label>
        <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required maxLength={128} /></label>
        {changingEmail ? <label>New email<input name="newEmail" type="email" autoComplete="email" required maxLength={254} /></label> : <>
          <label>New password<input name="newPassword" type="password" autoComplete="new-password" placeholder="At least 8 characters" required minLength={8} maxLength={128} /></label>
          <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
        </>}
        </>}
      </fieldset>
      {changingEmail && <p className="fine-print">Supabase may require confirmation at both your current and new email addresses. Your email changes only after the required confirmations.</p>}
      {error && <p id="account-change-error" className="form-error" role="alert">{error}</p>}
      <div className="workspace-dialog-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button primary" disabled={busy || nameUnchanged}>{busy && <LoaderCircle size={14} className="spin" />}{busy ? changingName ? "Saving…" : "Verifying…" : changingName ? "Update name" : changingEmail ? "Update email" : "Update password"}</button></div>
    </form>
  </Modal>;
}