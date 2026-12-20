import Brand from './Brand'
import React, {useState} from 'react';
import {ArrowUpRight, Menu, Moon, Sun, X} from 'lucide-react';

export const social = [
  ['IG', 'Instagram', 'https://www.instagram.com/sbit_innovation_centre'],
  ['YT', 'YouTube', 'https://m.youtube.com/@SBITINNOVATIONCENTRE'],
  ['X', 'X', 'https://x.com/sbit_innovation?s=20']
];

export default function Navbar({activeSection, onOpenLogin}) {
  const [open,setOpen] = useState(false);
  const [dark,setDark] = useState(() => document.documentElement.classList.contains('dark'));
  React.useEffect(() => {
    function sync() {
      let value;
      try { value = localStorage.getItem('theme'); } catch { return; }
      const enabled = value === 'dark' || (value === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', enabled);
      setDark(enabled);
    }
    window.addEventListener('storage',sync);
    window.addEventListener('pageshow',sync);
    return () => {
      window.removeEventListener('storage',sync);
      window.removeEventListener('pageshow',sync);
    };
  },[]);
  function changeTheme() {
    document.documentElement.classList.toggle('dark', !dark);
    setDark(!dark);
    try { localStorage.setItem('theme', dark ? 'light' : 'dark'); } catch { /* Private browsing */ }
  }
  return <>
    <div className="utility"><div className="wrap">
      <span>Welcome to <strong>SBIT Innovation Centre</strong></span>
      <a href="mailto:Head.innovation@sbit.ac.in">Head.innovation@sbit.ac.in</a>
      <span>Khammam, Telangana</span>
    </div></div>
    <header onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
      <div className="wrap nav">
        <a href="#hero" onClick={()=>setOpen(false)}><Brand className="brand" /></a>
        <nav id="links" className={open?'open':''} aria-label="Main navigation">
          {Object.entries({hero:'Home',about:'About',programs:'Programs',gallery:'Gallery',contact:'Contact'}).map(([id,label])=>
            <a key={id} href={'#'+id} aria-current={activeSection===id?'location':undefined} onClick={()=>setOpen(false)}>{label}</a>)}
        </nav>
        <button className="theme-switch" onClick={changeTheme} aria-label={dark?'Switch to light mode':'Switch to dark mode'}>
          {dark?<Sun size={19}/>:<Moon size={19}/>}
        </button>
        <button className="action outline" onClick={onOpenLogin}><ArrowUpRight/> Student portal</button>
        <button className="toggle" aria-controls="links" aria-expanded={open} aria-label={open?'Close menu':'Open menu'} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
      </div>
    </header>
  </>;
}
