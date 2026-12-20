import React from 'react';
import {ArrowUpRight, Cpu, BookOpen, Users, Award} from 'lucide-react';

const programs=[
  [Cpu,'Prototype development','Build and test a working model with materials and fabrication support from SBIT.'],
  [BookOpen,'Innovation Room','Use our 450 sq. ft. workspace for electronics, IoT experiments and design reviews.'],
  [Users,'Project mentoring','Work with faculty mentors to plan your next experiment and review what you learned.']
];
export default function AboutSection(){
  return <>
    <section className="about wrap" id="about">
      <div className="collage">
        <img src="/Gallery/G2.jpg" alt="Students receiving certificates at SBIT"/>
        <img src="/Gallery/G4.jpg" alt="Students receiving recognition for their work"/>
        <div className="seal"><Award size={30} strokeWidth={1.4}/>SBIT · 2021</div>
      </div>
      <div>
        <p className="kicker">About SPARK</p>
        <h2>Inside the<br/><em>Innovation Room</em></h2>
        <p>At Swarna Bharati Institute of Science and Technology, students and faculty share a space for building, testing and presenting new ideas.</p>
        <blockquote>Bring a sketch, a question or an unfinished project. Our mentors can help you decide what to test next.</blockquote>
        <a className="action outline" href="#gallery">Explore gallery <ArrowUpRight/></a>
      </div>
    </section>
    <section id="programs" className="programs"><div className="wrap">
      <p className="kicker">What we offer</p>
      <h2>Support for every stage<br/>of your <em>project</em></h2>
      <div className="cards">{programs.map(([Icon,title,body])=>
        <article key={title}><Icon size={42} strokeWidth={1.25}/><h3>{title}</h3><p>{body}</p>
          <a className="action outline" href={'mailto:Head.innovation@sbit.ac.in?subject='+encodeURIComponent(title)}>Enquire <ArrowUpRight/></a>
        </article>)}</div>
    </div></section>
    <section className="history wrap">
      <div><p className="kicker">Our history</p><h2>SPARK through<br/>the <em>years</em></h2></div>
      <ol>{[['2021','Innovation Room opens at SBIT'],['2023','Students build more than 50 prototypes'],['2025','Teams complete over 100 projects']].map(([year,text])=>
        <li key={year}><strong>{year}</strong>{text}</li>)}</ol>
    </section>
  </>;
}
