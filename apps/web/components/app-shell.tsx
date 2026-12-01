"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "./logo";

export interface NavItem { href: string; label: string; badge?: number }

/**
 * Estrutura das áreas de gestão (empresa e plataforma).
 * Computador: barra lateral fixa. Telemóvel: barra no topo com menu ☰ que abre um painel
 * com todas as secções, o utilizador e "Terminar sessão".
 */
export function AppShell({ subtitle, items, userName, userRole, signOut, children }: {
  subtitle: string;
  items: NavItem[];
  userName: string;
  userRole: string;
  signOut: () => Promise<void>;
  children: ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (href: string) => (href === items[0]?.href ? path === href : path.startsWith(href));
  const pending = items.reduce((n, i) => n + (i.badge ?? 0), 0);

  const nav = (
    <nav aria-label="Secções" className="flex flex-col gap-1">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={isActive(item.href) ? "page" : undefined}
          className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition lg:py-2 lg:text-sm ${
            isActive(item.href) ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"}`}>
          {item.label}
          {!!item.badge && <span className="rounded-full bg-brand-500 px-2 text-xs font-bold text-ink-900">{item.badge}</span>}
        </Link>
      ))}
    </nav>
  );

  const account = (
    <div className="border-t border-white/10 pt-4 text-sm">
      <p className="font-medium text-white">{userName || "—"}</p>
      <p className="text-slate-400">{userRole}</p>
      <form action={signOut}>
        <button className="mt-3 w-full rounded-lg border border-white/20 px-3 py-2 text-left font-medium text-slate-200 hover:bg-white/5 hover:text-white lg:w-auto lg:border-0 lg:p-0 lg:underline-offset-4 lg:hover:bg-transparent lg:hover:underline">
          Terminar sessão
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      {/* Telemóvel: barra superior */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-ink-900 px-4 py-3 text-white lg:hidden">
        <Logo />
        <button type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="menu-movel"
          className="relative grid size-11 place-items-center rounded-lg hover:bg-white/10" aria-label="Abrir menu">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          {pending > 0 && <span className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-brand-500" aria-hidden />}
        </button>
      </header>

      {/* Telemóvel: painel do menu */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu" id="menu-movel">
          <button type="button" aria-label="Fechar menu" onClick={() => setOpen(false)} className="absolute inset-0 bg-ink-900/60" />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,85vw)] flex-col gap-6 overflow-y-auto bg-ink-900 p-5 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-brand-400">{subtitle}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fechar menu" className="grid size-10 place-items-center rounded-lg hover:bg-white/10">
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            {nav}
            <div className="mt-auto">{account}</div>
          </div>
        </div>
      )}

      {/* Computador: barra lateral */}
      <aside className="hidden flex-col gap-6 bg-ink-900 p-5 text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:self-start">
        <div>
          <Logo />
          <p className="mt-4 text-sm font-semibold text-brand-400">{subtitle}</p>
        </div>
        {nav}
        <div className="mt-auto">{account}</div>
      </aside>

      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 lg:px-10 lg:py-8">{children}</main>
    </div>
  );
}
