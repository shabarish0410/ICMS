import React, { useState, useEffect } from 'react';

const photos = [
  'Opening ceremony', 'Student awards', 'Campus gathering', 'Award presentation',
  'Project demonstration', 'The SBIT community', 'Inside the auditorium'
].map((title,i) => ({
  title,
  img: import.meta.env.BASE_URL + 'Gallery/G' + (i+1) + (i<5 ? '.jpg' : '.jpeg')
}));

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short' });
}

export default function GallerySection({ onPreviewFolderPhoto }) {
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
  return <section id="gallery" className="campus-gallery">
    <div className="wrap">
      <p className="kicker">Gallery / SBIT</p>
      <h2>Life at <em>SPARK</em></h2>
      <div className="campus-grid">
        {photos.map(({title,img},index) =>
          <button key={img} onClick={() => onPreviewFolderPhoto({photos},index)}>
            <img src={img} loading="lazy" alt=""/>
            <span>{title} <b aria-hidden="true">↗</b></span>
          </button>
        )}
      </div>
      <h3 className="achievement-heading">Student achievements</h3>
      {loading ? <p role="status">Loading approved achievements…</p>
        : hasError ? <p role="status">Approved achievements are temporarily unavailable.</p>
        : !achievements.length ? <p>No approved achievements yet.</p>
        : <div className="achievement-grid">{achievements.map(item =>
          <article key={item.id}>
            <h4>{item.title}</h4>
            <p>{[item.issuer, formatDate(item.issue_date)].filter(Boolean).join(' · ')}</p>
            {item.description && <p>{item.description}</p>}
          </article>
        )}</div>}
    </div>
  </section>;
}
