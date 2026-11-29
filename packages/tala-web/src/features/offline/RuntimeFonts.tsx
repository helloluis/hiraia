import localFont from 'next/font/local';
import type {CSSProperties,ReactNode} from 'react';
// The offline entry's heading must render before any material is opened. Next
// emits the original font under /_next/static, within the worker's narrow cache.
const heading=localFont({src:'../../../public/fonts/fraunces-semibold.woff2',weight:'600',display:'swap',adjustFontFallback:false});
export function RuntimeFonts({children}:{children:ReactNode}){
  return <div style={{'--font-display':heading.style.fontFamily} as CSSProperties}>{children}</div>;
}
