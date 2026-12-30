"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import styles from "./AdminAccess.module.css";

type Access = "checking" | "signed-out" | "denied" | "unavailable" | "admin";

export default function AdminAccess({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
    const [access, setAccess] = useState<Access>("checking");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [accountId, setAccountId] = useState("");

    useEffect(() => {
        let active = true;
        let generation = 0;
        let currentUserId = "";
        let timer: ReturnType<typeof setTimeout> | undefined;
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            const current = ++generation;
            if (timer) clearTimeout(timer);
            if (!session) {
                currentUserId = "";
                setAccess("signed-out");
                setAccountId("");
                return;
            }
            // Revalidate on refresh/focus without discarding an in-progress upload.
            if (currentUserId !== session.user.id) setAccess("checking");
            currentUserId = session.user.id;
            // Do not invoke another Supabase operation inside the auth callback.
            timer = setTimeout(async () => {
                try {
                    const { data, error: checkError } = await supabase.rpc("minton_is_admin");
                    if (!active || generation !== current) return;
                    setAccountId(session.user.id);
                    setAccess(checkError ? "unavailable" : data === true ? "admin" : "denied");
                } catch {
                    if (active && generation === current) setAccess("unavailable");
                }
            }, 0);
        });
        return () => {
            active = false;
            if (timer) clearTimeout(timer);
            subscription.unsubscribe();
        };
    }, []);

    async function signIn(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
            const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
            if (signInError) setError("Sign in failed. Check your email and password.");
        } catch {
            setError("Sign in failed. Check your connection and try again.");
        } finally {
            setPassword("");
            setBusy(false);
        }
    }

    async function signOut() {
        setBusy(true);
        setError("");
        try {
            const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
            if (signOutError) setError("Could not sign out. Try again.");
        } catch {
            setError("Could not sign out. Try again.");
        } finally {
            setBusy(false);
        }
    }

    if (access === "admin") {
        return (
            <div className={compact ? undefined : styles.authenticatedPage}>
                <div className={`${styles.toolbar} max-w-4xl flex justify-end`}>
                    {error && <span role="alert" className="text-sm text-red-300">{error}</span>}
                    <button type="button" onClick={signOut} disabled={busy} className={`${styles.button} rounded-md border border-[#2a3f5f] text-sm text-[#d4a853] disabled:opacity-50`}>Sign out</button>
                </div>
                <div key={accountId}>{children}</div>
            </div>
        );
    }

    if (compact && access === "signed-out") {
        return <div className={`${styles.compactLink} text-right`}><Link href="/dashboard" className="text-sm font-medium text-[#d4a853] hover:underline">Admin sign in</Link></div>;
    }

    return (
        <div className={compact ? styles.compact : styles.page}>
            <section className={`${styles.card} rounded-xl border border-[#2a3f5f] bg-[#162036] text-white`}>
                <h1 className={`${styles.heading} text-xl font-semibold`}>Admin access</h1>
                {access === "checking" && <p role="status" className="text-sm text-gray-400">Checking access…</p>}
                {access === "signed-out" && (
                    <form onSubmit={signIn} className={styles.form}>
                        <div>
                            <label htmlFor="admin-email" className={`${styles.label} block text-sm text-gray-300`}>Email</label>
                            <input id="admin-email" name="email" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required disabled={busy} className={`${styles.input} w-full rounded-md border border-[#2a3f5f] bg-[#0f1829] focus:border-[#d4a853] outline-none`} />
                        </div>
                        <div>
                            <label htmlFor="admin-password" className={`${styles.label} block text-sm text-gray-300`}>Password</label>
                            <input id="admin-password" name="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required disabled={busy} className={`${styles.input} w-full rounded-md border border-[#2a3f5f] bg-[#0f1829] focus:border-[#d4a853] outline-none`} />
                        </div>
                        <button type="submit" disabled={busy} className={`${styles.button} w-full rounded-md bg-[#d4a853] font-semibold text-black disabled:opacity-50`}>{busy ? "Signing in…" : "Sign in"}</button>
                    </form>
                )}
                {(access === "denied" || access === "unavailable") && (
                    <>
                        <p role="alert" className={`${styles.notice} text-sm text-amber-300`}>{access === "denied" ? "This account is not authorized to manage rankings." : "Admin access could not be verified. Import remains locked."}</p>
                        <button type="button" onClick={signOut} disabled={busy} className={`${styles.button} rounded-md border border-[#2a3f5f] text-sm text-[#d4a853] disabled:opacity-50`}>Sign out</button>
                    </>
                )}
                {error && <p role="alert" className={`${styles.error} text-sm text-red-300`}>{error}</p>}
            </section>
        </div>
    );
}
