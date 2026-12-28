import Image from "next/image";
import { useId } from "react";
import { providerLogos } from "@/lib/provider-logos";

const whiteBackplateProviders = new Set(["first-capital-bank-zambia", "indo-zambia-bank"]);

export function ProviderLogo({ providerKey }: { providerKey?: string | null }) {
  const filterId = useId();
  if (!providerKey || !Object.hasOwn(providerLogos, providerKey)) return null;
  const hasBackplate = whiteBackplateProviders.has(providerKey);

  return (
    <>
      {hasBackplate && (
        <svg className="provider-logo-filter" width="0" height="0" aria-hidden="true">
          <defs>
            <filter id={filterId} colorInterpolationFilters="sRGB">
              <feColorMatrix
                in="SourceGraphic"
                type="matrix"
                values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -.3333 -.3334 -.3333 0 1"
              />
              <feComponentTransfer result="matte">
                <feFuncA type="linear" slope="20" intercept="-.2" />
              </feComponentTransfer>
              <feComposite in="SourceGraphic" in2="matte" operator="in" />
            </filter>
          </defs>
        </svg>
      )}
      <Image
        className="provider-logo"
        src={providerLogos[providerKey]}
        width={120}
        height={120}
        alt=""
        unoptimized
        style={hasBackplate ? { filter: `url(#${filterId})` } : undefined}
      />
    </>
  );
}
