import Brand from './Brand'
import React from 'react';
import {social} from './Navbar';
export default function Footer(){
  return <footer id="contact"><div className="wrap">
    <div><Brand className="brand" /><p>© 2026 SBIT Innovation Centre</p></div>
    <div><h3>Visit us</h3><p>Swarna Bharati Institute of Science and Technology<br/>Pakabanda Street, Khammam, Telangana 507002</p></div>
    <div><h3>Contact</h3><a href="mailto:Head.innovation@sbit.ac.in">Head.innovation@sbit.ac.in</a><br/>
      <a href="mailto:Principal@sbit.ac.in">Principal@sbit.ac.in</a>
      <p>{social.map(([label,name,href])=><a key={label} href={href}>{name} &nbsp; </a>)}</p>
    </div>
  </div></footer>;
}
