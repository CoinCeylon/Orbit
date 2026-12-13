"use client";
import { useState, type FormEvent } from "react";

export function VerifyForm() {
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = String(new FormData(event.currentTarget).get("token") || "").trim();
    const token = raw.startsWith("http") ? raw.match(/\/verify\/([\w-]{43})\/?$/)?.[1] : raw;
    if (!token || !/^[\w-]{43}$/.test(token)) setError("Enter the receipt code or the complete Orbit receipt link.");
    else location.assign("/verify/" + token);
  }
  return <form onSubmit={submit} className="form-stack">
    <label>Receipt link or code<input autoComplete="off" name="token" maxLength={400} placeholder="Paste the link shared by the member" required /></label>
    <button className="button primary">Check receipt</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
