import React from 'react';

export default function Footer({ onOpenLogin }) {
  return (
    <footer className="footer-section">
      <div className="container">
        <div className="footer-top">

          {/* Col 1 — Brand */}
          <div className="footer-col brand-col">
            <div className="footer-logo">
              <img src="/Logo.jpeg" alt="SPARK Innovation Centre" />
            </div>
            <p className="footer-about">
              Empowering students to transform ambitious ideas into granted patents, disruptive prototypes, and commercial ventures at Swarna Bharati Institute of Science and Technology.
            </p>

          </div>

          {/* Col 2 — Navigation */}
          <div className="footer-col">
            <h4>Navigation</h4>
            <ul className="footer-links">
              <li><a href="#hero">Home Portal</a></li>
              <li><a href="#about">About SPARK</a></li>
              <li><a href="#gallery">Innovation Gallery</a></li>
              <li>
                <a href="#login" onClick={(e) => { e.preventDefault(); onOpenLogin(); }}>
                  Access Portal
                </a>
              </li>
            </ul>
          </div>

          {/* Col 3 — Contact */}
          <div className="footer-col">
            <h4>SBIT Campus</h4>
            <ul className="contact-info">
              <li>
                <i className="fa-solid fa-location-dot blue-text"></i>
                <span>Swarna Bharati Institute of Science and Technology (SBIT), Pakabanda Street, Khammam, Telangana — 507002</span>
              </li>
              <li>
                <i className="fa-solid fa-envelope orange-text"></i>
                <span>Head.innovation@sbit.ac.in | Principal@sbit.ac.in </span>
              </li>
              <li>
                <i className="fa-solid fa-phone blue-text"></i>
                <span></span>
              </li>
            </ul>
          </div>

        </div>

        {/* Bottom bar */}
        <div className="footer-bottom">
          <p>© 2026 SPARK Innovation Centre — SBIT. All Rights Reserved.</p>
          <div className="footer-bottom-links">
            <a href="#privacy" onClick={(e) => e.preventDefault()}>Privacy Policy</a>
            <span>·</span>
            <a href="#terms" onClick={(e) => e.preventDefault()}>Terms</a>
            <span>·</span>
            <a href="#sbit" onClick={(e) => e.preventDefault()}>SBIT Portal</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
