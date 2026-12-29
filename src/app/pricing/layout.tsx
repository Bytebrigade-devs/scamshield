import { SiteHeader } from "@/components/site/ModuleNav";

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
