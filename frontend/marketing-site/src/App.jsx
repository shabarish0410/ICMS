import React, { useState, useEffect } from 'react';
import Particles from './components/Particles';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import AboutSection from './components/AboutSection';
import GallerySection from './components/GallerySection';
import LightboxModal from './components/LightboxModal';
import Footer from './components/Footer';

export default function App() {
  const [activeLightbox, setActiveLightbox] = useState(null); // { folder, initialIndex, onModalClose }
  const [activeSection, setActiveSection] = useState('hero');

  useEffect(() => {
    const handleScroll = () => {
      const sections = ['hero', 'about', 'gallery'];
      let current = 'hero';

      sections.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          const top = el.offsetTop - 150;
          if (window.scrollY >= top) {
            current = id;
          }
        }
      });

      setActiveSection(current);
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleCloseLightbox = () => {
    if (activeLightbox?.onModalClose) {
      activeLightbox.onModalClose();
    }
    setActiveLightbox(null);
  };

  const openPortal = () => {
    if (window.top) window.top.location.href = '/login/';
  };

  return (
    <div className="app-root">
      {/* Full-Website WebGL Particle Background Animation */}
      <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 1, pointerEvents: 'none' }}>
        <Particles
          particleColors={["#024D91", "#ff5500", "#4d9fff"]}
          particleCount={350}
          particleSpread={10}
          speed={0.3}
          particleBaseSize={150}
          particleHoverFactor={2.5}
          moveParticlesOnHover={true}
          alphaParticles={true}
          disableRotation={false}
          sizeRandomness={1.2}
        />
      </div>
      
      <Navbar onOpenLogin={openPortal} activeSection={activeSection} />

      <main>
        <Hero />
        <AboutSection />
        <GallerySection
          onPreviewFolderPhoto={(folder, index, onModalClose) => {
            setActiveLightbox({ folder, initialIndex: index || 0, onModalClose });
          }}
        />
      </main>

      <Footer onOpenLogin={openPortal} />

      {activeLightbox && (
        <LightboxModal
          folder={activeLightbox.folder}
          initialIndex={activeLightbox.initialIndex}
          onClose={handleCloseLightbox}
        />
      )}
    </div>
  );
}
