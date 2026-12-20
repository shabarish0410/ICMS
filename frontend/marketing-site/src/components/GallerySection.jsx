import React, { useEffect, useState } from 'react';
import Card from './ui/carousel-card';

const GALLERY_CARDS = [
  { id: 'static-1', imgUrl: '/Gallery/G1.jpg', title: 'AI Medical Diagnostics Patent #889', content: 'Published patents and deep-learning radiograph research at SBIT R&D.' },
  { id: 'static-2', imgUrl: '/Gallery/G2.jpg', title: 'Smart India Hackathon Grand Victory', content: '1st Rank winners at national hackathon prototype sprint.' },
  { id: 'static-3', imgUrl: '/Gallery/G3.jpg', title: 'CleanTech & Renewable Energy R&D', content: 'Solar-kinetic hybrid module and rapid SLA/FDM 3D printing suites.' },
  { id: 'static-4', imgUrl: '/Gallery/G4.jpg', title: 'Annual Student Innovation Exhibition', content: 'Faculty and student patent catalog journal and prototype demos.' },
  { id: 'static-5', imgUrl: '/Gallery/G5.jpg', title: 'Autonomous Systems & AI Supercluster', content: 'NVIDIA GPU compute cluster for training computer vision models.' },
  { id: 'static-6', imgUrl: '/Gallery/G6.jpeg', title: 'Hardware & IoT Prototyping', content: 'Developing next-generation smart electronics and embedded systems.' },
  { id: 'static-7', imgUrl: '/Gallery/G7.jpeg', title: 'Collaborative Research Lab', content: 'Students and mentors working together on deep-tech research projects.' },
];

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
}

export default function GallerySection() {
  const [achievements, setAchievements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/achievements/public/approved?limit=12', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Unable to load approved achievements');
        return response.json();
      })
      .then((data) => {
        setAchievements(Array.isArray(data) ? data : []);
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setHasError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  return (
    <section className="gallery-section" id="gallery">
      <div className="container">
        <div className="section-header centered">
          <div className="section-tag">
            <i className="fa-solid fa-images" aria-hidden="true"></i>
            SPARK Gallery Vault
          </div>
          <h2 className="section-title metallic-text">Innovation Showcase</h2>
          <p className="section-subtitle">
            Highlighting published patents, national hackathon victories, and high-performance R&amp;D facilities at SBIT.
          </p>
        </div>

        <div className="w-full mb-16">
          <Card
            data={GALLERY_CARDS}
            showCarousel={true}
            cardsPerView={3}
            autoPlay={true}
            autoPlayInterval={2500}
          />
        </div>

        <div className="section-header centered mt-12">
          <div className="section-tag">
            <i className="fa-solid fa-circle-check" aria-hidden="true"></i>
            Admin-Approved Achievements
          </div>
          <h3 className="section-title metallic-text">Student Achievements</h3>
          <p className="section-subtitle">
            Recognizing student achievements reviewed and approved by the SPARK administration team.
          </p>
        </div>

        {loading ? (
          <p className="text-center text-slate-400 py-8" role="status">Loading approved achievements…</p>
        ) : hasError ? (
          <p className="text-center text-slate-400 py-8" role="status">
            The achievement showcase is temporarily unavailable.
          </p>
        ) : achievements.length === 0 ? (
          <p className="text-center text-slate-400 py-8" role="status">
            No achievements have been approved for the showcase yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {achievements.map((achievement) => (
              <article
                key={achievement.id}
                className="rounded-2xl border border-white/10 bg-white/[0.035] p-6 backdrop-blur-sm"
              >
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-4">
                  <i className="fa-solid fa-circle-check" aria-hidden="true"></i>
                  Admin approved
                </div>
                <h3 className="text-xl font-semibold text-white mb-2">{achievement.title}</h3>
                {achievement.issuer && (
                  <p className="text-sm text-sky-300 mb-3">{achievement.issuer}</p>
                )}
                {achievement.description && (
                  <p className="text-sm leading-relaxed text-slate-300">{achievement.description}</p>
                )}
                {formatDate(achievement.issue_date) && (
                  <p className="text-xs text-slate-500 mt-5">{formatDate(achievement.issue_date)}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
