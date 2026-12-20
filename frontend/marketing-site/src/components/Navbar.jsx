import React, { useState, useEffect } from 'react';

export default function Navbar({ onOpenLogin, activeSection }) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 768) setMobileNavOpen(false);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Lock body scroll when mobile nav open
  useEffect(() => {
    document.body.style.overflow = mobileNavOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileNavOpen]);

  const navLinks = [
    { href: '#about', label: 'About', section: 'about' },
    { href: '#gallery', label: 'Gallery', section: 'gallery' },
  ];

  return (
    <>
      <header className={`navbar-header ${isScrolled ? 'scrolled' : ''}`} id="navbar">
        <div className="nav-inner">

          {/* ── LEFT: Logo block ── */}
          <a href="#hero" className="nav-logo-block" onClick={() => setMobileNavOpen(false)}>
            <img src="/Logo.jpeg" alt="SPARK Innovation Centre" className="nav-logo-img" />

          </a>

          {/* ── CENTER: Nav links (desktop) ── */}
          <nav className="nav-center-links" aria-label="Main navigation">
            {navLinks.map((link) => (
              <a
                key={link.section}
                href={link.href}
                className={`nav-center-link ${activeSection === link.section ? 'active' : ''}`}
              >
                {link.label}
                <span className="nav-link-bar" />
              </a>
            ))}
          </nav>

          {/* ── RIGHT: Socials + Login + Hamburger ── */}
          <div className="nav-right">
            <div className="nav-socials">
              <a href="https://x.com/sbit_innovation?s=20" target="_blank" rel="noopener noreferrer" aria-label="Twitter" className="nav-social-btn">
                <i className="fa-brands fa-x-twitter"></i>
              </a>
              <a href="https://www.instagram.com/sbit_innovation_centre" target="_blank" rel="noopener noreferrer" aria-label="Instagram" className="nav-social-btn">
                <i className="fa-brands fa-instagram"></i>
              </a>
              <a href="https://m.youtube.com/@SBITINNOVATIONCENTRE" target="_blank" rel="noopener noreferrer" aria-label="YouTube" className="nav-social-btn">
                <i className="fa-brands fa-youtube"></i>
              </a>
            </div>

            <div className="nav-divider" aria-hidden="true" />

            <button className="nav-login-btn" onClick={onOpenLogin}>
              <i className="fa-solid fa-screwdriver-wrench"></i>
              <span>Access Portal</span>
            </button>

            {/* Mobile hamburger */}
            <button
              className={`nav-hamburger ${mobileNavOpen ? 'open' : ''}`}
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileNavOpen}
            >
              <span /><span /><span />
            </button>
          </div>
        </div>
      </header>

      {/* ── Mobile drawer ── */}
      <div
        className={`nav-mobile-overlay ${mobileNavOpen ? 'open' : ''}`}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden="true"
      />
      <div className={`nav-mobile-drawer ${mobileNavOpen ? 'open' : ''}`} role="dialog" aria-label="Navigation menu">
        {/* Drawer logo */}
        <div className="drawer-logo-row">
          <img src="/Logo.jpeg" alt="SPARK" className="drawer-logo-img" />
        </div>

        {/* Drawer links */}
        <nav className="drawer-nav">
          {navLinks.map((link) => (
            <a
              key={link.section}
              href={link.href}
              className={`drawer-link ${activeSection === link.section ? 'active' : ''}`}
              onClick={() => setMobileNavOpen(false)}
            >
              <span>{link.label}</span>
              <i className="fa-solid fa-arrow-right"></i>
            </a>
          ))}
        </nav>

        {/* Drawer socials */}
        <div className="drawer-socials">
          <a href="https://x.com/sbit_innovation?s=20" target="_blank" rel="noopener noreferrer" aria-label="Twitter" className="nav-social-btn">
            <i className="fa-brands fa-x-twitter"></i>
          </a>
          <a href="https://www.instagram.com/sbit_innovation_centre" target="_blank" rel="noopener noreferrer" aria-label="Instagram" className="nav-social-btn">
            <i className="fa-brands fa-instagram"></i>
          </a>
          <a href="https://m.youtube.com/@SBITINNOVATIONCENTRE" target="_blank" rel="noopener noreferrer" aria-label="YouTube" className="nav-social-btn">
            <i className="fa-brands fa-youtube"></i>
          </a>
        </div>

        {/* Drawer login */}
        <button
          className="drawer-login-btn"
          onClick={() => { setMobileNavOpen(false); onOpenLogin(); }}
        >
          <i className="fa-solid fa-screwdriver-wrench"></i>
          Access Portal
        </button>
      </div>
    </>
  );
}
