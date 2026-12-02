"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

const SmoothScrollMount = dynamic(() => import("./SmoothScrollProvider"), {
  ssr: false,
});

/**
 * Renders page children directly during SSR (avoiding `BAILOUT_TO_CLIENT_SIDE_RENDERING` on root
 * boundaries like `/_not-found`) while mounting Lenis/GSAP smooth-scroll strictly on public routes.
 */
export default function SmoothScrollGate({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const skipSmoothScroll = pathname?.startsWith("/admin") || pathname?.startsWith("/studio");

  return (
    <>
      {children}
      {!skipSmoothScroll ? <SmoothScrollMount /> : null}
    </>
  );
}
