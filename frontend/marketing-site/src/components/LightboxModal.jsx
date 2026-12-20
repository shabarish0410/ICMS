import React, { useState, useEffect } from 'react';

export default function LightboxModal({ item, folder, initialIndex = 0, onClose }) {
  // Support either a folder with multiple photos or a single item object
  const photosList = folder?.photos || (item ? [item] : []);
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  useEffect(() => {
    setCurrentIndex(initialIndex);
  }, [initialIndex, folder, item]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentIndex, photosList.length]);

  if (!photosList || photosList.length === 0) return null;

  const currentPhoto = photosList[currentIndex] || photosList[0];

  const handleNext = (e) => {
    if (e) e.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % photosList.length);
  };

  const handlePrev = (e) => {
    if (e) e.stopPropagation();
    setCurrentIndex((prev) => (prev - 1 + photosList.length) % photosList.length);
  };

  return (
    <div className="lightbox-overlay active" onClick={onClose}>
      <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
        
        {/* Close Button */}
        <button className="lightbox-close" onClick={onClose} aria-label="Close modal">
          <i className="fa-solid fa-xmark"></i>
        </button>

        {/* Side-by-Side Left Navigation Arrow */}
        {photosList.length > 1 && (
          <button className="lightbox-nav-btn prev-btn" onClick={handlePrev} aria-label="Previous image">
            <i className="fa-solid fa-chevron-left"></i>
          </button>
        )}

        {/* High-Res Image Display */}
        <div className="lightbox-image-wrapper">
          <img id="lightbox-img" src={currentPhoto.highRes || currentPhoto.img} alt={currentPhoto.title} />
          {photosList.length > 1 && (
            <span className="lightbox-counter-badge">
              {currentIndex + 1} / {photosList.length}
            </span>
          )}
        </div>

        {/* Side-by-Side Right Navigation Arrow */}
        {photosList.length > 1 && (
          <button className="lightbox-nav-btn next-btn" onClick={handleNext} aria-label="Next image">
            <i className="fa-solid fa-chevron-right"></i>
          </button>
        )}

        {/* Caption at Bottom (Matching User Screenshot) */}
        <div className="lightbox-caption">
          <h3>{currentPhoto.title}</h3>
          <p>{currentPhoto.desc}</p>
        </div>

      </div>
    </div>
  );
}
