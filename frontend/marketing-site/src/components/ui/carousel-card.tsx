'use client'
import { useState, useEffect, useRef, useCallback } from "react";

export interface CardData {
  id: number;
  imgUrl: string;
  content?: string;
  title?: string;
}

export interface CardProps {
  data: CardData[];
  showCarousel?: boolean;
  cardsPerView?: number;
  autoPlay?: boolean;
  autoPlayInterval?: number;
}

const Card = ({
  data,
  showCarousel = true,
  cardsPerView = 3,
  autoPlay = true,
  autoPlayInterval = 3500,
}: CardProps) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isSingleCard, setIsSingleCard] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Responsive cardsPerView state
  const [currentCardsPerView, setCurrentCardsPerView] = useState(cardsPerView);

  useEffect(() => {
    setIsSingleCard(data?.length === 1);
  }, [data]);

  // Handle responsive resize to adjust cards count on smaller screens
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 640) {
        setCurrentCardsPerView(1);
      } else if (window.innerWidth < 1024) {
        setCurrentCardsPerView(2);
      } else {
        setCurrentCardsPerView(cardsPerView);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [cardsPerView]);

  const cardWidth = 100 / currentCardsPerView;

  const nextSlide = useCallback(() => {
    if (isAnimating || !showCarousel || !data || data.length <= currentCardsPerView) return;

    setIsAnimating(true);
    const nextIndex = (currentIndex + 1) % data.length;

    if (containerRef.current) {
      containerRef.current.style.transition = "transform 600ms cubic-bezier(0.4, 0, 0.2, 1)";
      containerRef.current.style.transform = `translateX(-${cardWidth}%)`;

      setTimeout(() => {
        setCurrentIndex(nextIndex);
        if (containerRef.current) {
          containerRef.current.style.transition = "none";
          containerRef.current.style.transform = "translateX(0)";
          void containerRef.current.offsetWidth;
          setIsAnimating(false);
        }
      }, 600);
    }
  }, [isAnimating, showCarousel, data, currentCardsPerView, currentIndex, cardWidth]);

  const prevSlide = () => {
    if (isAnimating || !showCarousel || !data || data.length <= currentCardsPerView) return;

    setIsAnimating(true);
    const prevIndex = (currentIndex - 1 + data.length) % data.length;

    if (containerRef.current) {
      containerRef.current.style.transition = "none";
      containerRef.current.style.transform = `translateX(-${cardWidth}%)`;
      setCurrentIndex(prevIndex);
      void containerRef.current.offsetWidth;

      containerRef.current.style.transition = "transform 600ms cubic-bezier(0.4, 0, 0.2, 1)";
      containerRef.current.style.transform = "translateX(0)";

      setTimeout(() => {
        setIsAnimating(false);
      }, 600);
    }
  };

  // Auto-play sliding interval
  useEffect(() => {
    if (!autoPlay || isPaused || data?.length <= currentCardsPerView) return;

    const timer = setInterval(() => {
      nextSlide();
    }, autoPlayInterval);

    return () => clearInterval(timer);
  }, [autoPlay, autoPlayInterval, isPaused, nextSlide, data, currentCardsPerView]);

  const getVisibleCards = () => {
    if (!showCarousel || !data) return data || [];

    const visibleCards = [];
    const totalCards = data.length;

    for (let i = 0; i < currentCardsPerView + 1; i++) {
      const index = (currentIndex + i) % totalCards;
      visibleCards.push(data[index]);
    }

    return visibleCards;
  };

  if (!data || data.length === 0) {
    return <div className="text-center text-slate-400 py-8">No gallery items</div>;
  }

  return (
    <div
      className="w-full px-2 md:px-6"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className={`relative ${isSingleCard ? 'max-w-sm mx-auto' : 'w-full'}`}>
        {/* Navigation Controls */}
        {showCarousel && data.length > currentCardsPerView && (
          <>
            <button
              onClick={prevSlide}
              className="absolute -left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 flex items-center justify-center rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-700/60 shadow-lg backdrop-blur-md transition-all cursor-pointer"
              disabled={isAnimating}
              aria-label="Previous slide"
            >
              <i className="fa-solid fa-chevron-left text-xs"></i>
            </button>
            <button
              onClick={nextSlide}
              className="absolute -right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 flex items-center justify-center rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-700/60 shadow-lg backdrop-blur-md transition-all cursor-pointer"
              disabled={isAnimating}
              aria-label="Next slide"
            >
              <i className="fa-solid fa-chevron-right text-xs"></i>
            </button>
          </>
        )}

        {/* Outer Cards Container */}
        <div className="overflow-hidden py-2">
          <div
            ref={containerRef}
            className="flex"
            style={{
              transform: "translateX(0)",
              width: showCarousel ? `${(currentCardsPerView + 1) * 100 / currentCardsPerView}%` : '100%'
            }}
          >
            {getVisibleCards().map((card, idx) => (
              <div
                key={`card-${currentIndex}-${idx}-${card.id}`}
                style={{
                  width: showCarousel ? `${100 / (currentCardsPerView + 1)}%` : `${100 / Math.min(currentCardsPerView, data.length)}%`
                }}
                className="px-2"
              >
                {/* Minimal Card Layout without heavy overlays */}
                <div className="relative overflow-hidden rounded-xl border border-slate-800/80 bg-slate-950/60 backdrop-blur-sm group h-72 flex flex-col">
                  <div className="w-full h-full relative overflow-hidden">
                    <img
                      src={card.imgUrl}
                      alt={card.title || "Gallery photo"}
                      className="w-full h-full object-cover transition-opacity duration-300 group-hover:opacity-90"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Minimal Navigation Indicators */}
        {data.length > currentCardsPerView && (
          <div className="flex justify-center gap-1.5 mt-4">
            {data.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrentIndex(i)}
                className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                  i === currentIndex ? 'w-6 bg-cyan-500' : 'w-1.5 bg-slate-700 hover:bg-slate-500'
                }`}
                aria-label={`Go to slide ${i + 1}`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Card;
