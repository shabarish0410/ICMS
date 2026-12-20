import React, { useState, useEffect } from 'react';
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
      const sections = ['hero', 'about', 'programs', 'gallery', 'contact'];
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
