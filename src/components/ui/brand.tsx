export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true" focusable="false">
    <path d="M13 2H35L46 13V35L35 46H13L2 35V13L13 2Z" fill="#111111" stroke="#626262" strokeWidth="1.5" />
    <path d="M15 6H33L42 15V33L33 42H15L6 33V15L15 6Z" stroke="#D4D4D4" strokeOpacity=".16" />
    <path d="M10 32L19 13L28 32M14 25H24" stroke="#D4D4D4" strokeWidth="3" strokeLinecap="square" strokeLinejoin="bevel" />
    <path d="M36 14H29L25 20L36 26L32 33H25" stroke="#F5F5F5" strokeWidth="3" strokeLinecap="square" strokeLinejoin="bevel" />
    <path d="M8 38L40 10" stroke="#D4D4D4" strokeOpacity=".35" strokeWidth="1.25" />
    <path d="M37 9H41V13H37V9Z" fill="#D4D4D4" />
  </svg>;
}

export function BrandLogo() {
  return <><BrandMark className="brand-mark" /><span className="brand-wordmark">Agen<span>Smith</span></span></>;
}