import ThemeSwitch from './ThemeSwitch';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

export function SparkLogo() {
  return <Link href="/" className="spark-logo" aria-label="SPARK homepage">
    <img className="dark:hidden" src="/spark-light.webp" width={144} height={57} alt="SPARK Innovation Centre"/>
    <img className="hidden dark:block" src="/Logo.jpeg" width={144} height={56} alt="SPARK Innovation Centre"/>
  </Link>;
}

export default function PortalShell({children, section, photo}: {
  children: ReactNode; section: string; photo: string;
}) {
  return <div className="portal">
    <div className="institution"><span>SBIT Innovation Centre</span><span>Khammam, Telangana</span></div>
    <header><SparkLogo/><ThemeSwitch/><Link href="/" className="campus-link">Visit website <ArrowUpRight size={16}/></Link></header>
    <main>
      <div className="portal-body"><div>
        <p className="eyebrow">{section}</p>
        {children}
      </div></div>
      <aside style={{backgroundImage:'url(/Gallery/'+photo+')'}}>
        <div><strong>SPARK</strong><span>Innovation Centre</span></div>
      </aside>
    </main>
  </div>;
}
