import React from 'react';
import {ArrowUpRight, Landmark, Award, GraduationCap, Lightbulb, BookOpen} from 'lucide-react';
import {social} from './Navbar';

export default function Hero(){
  return <section id="hero" className="hero">
    <Landmark aria-hidden="true" className="watermark" strokeWidth={0.7}/>
    <div className="hero-copy">
      <div className="intro">
        <p className="kicker">SBIT Innovation Centre</p>
        <h1>Turn your ideas<br/>into working<br/><em>prototypes.</em></h1>
        <a href="/login/" className="action">Open portal <ArrowUpRight/></a>
      </div>
      <div className="figures">
        {[[Lightbulb,'50+','Prototypes'],[GraduationCap,'100+','Projects'],[BookOpen,'40+','Workshops']].map(([Icon,n,title])=>
          <div key={title}><Icon strokeWidth={1.5}/><strong>{n}</strong><small>{title}</small></div>)}
      </div>
    </div>
    <figure>
      <img src="/Gallery/G5.jpg" alt="Students presenting their work at SBIT" fetchPriority="high"/>
      <figcaption><Award size={31}/><div><strong>Since 2021</strong><span>SPARK Innovation Centre</span></div></figcaption>
    </figure>
    <aside className="rail">Follow us <i/>{social.map(([label,name,href])=><a key={label} aria-label={name} href={href}>{label}</a>)}</aside>
  </section>;
}
