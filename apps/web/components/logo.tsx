/* eslint-disable @next/next/no-img-element */

/**
 * Logótipo Kando Kids.
 * tone="light" → para fundos escuros (ícone num quadrado branco + texto branco/dourado);
 * tone="dark"  → para fundos claros.
 */
export function Logo({ tone = "light", size = "md", className = "" }: { tone?: "light" | "dark"; size?: "md" | "lg"; className?: string }) {
  const icon = size === "lg" ? "size-14" : "size-9";
  const word = size === "lg" ? "h-8" : "h-[1.15rem]";
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span className={`grid ${icon} shrink-0 place-items-center rounded-xl ${tone === "light" ? "bg-white p-1" : ""}`}>
        <img src="/brand/logo-icon.png" alt="" className="h-full w-full object-contain" />
      </span>
      <img src={tone === "light" ? "/brand/wordmark-light.png" : "/brand/wordmark.png"} alt="Kando Kids" className={`${word} w-auto`} />
    </span>
  );
}

/** Logótipo completo (ícone grande + texto), para fundos claros. */
export function LogoFull({ className = "" }: { className?: string }) {
  return <img src="/brand/logo-full.png" alt="Kando Kids" className={className} />;
}
