import React from 'react';
import Card from './ui/carousel-card';

const GALLERY_CARDS = [
  {
    id: 1,
    imgUrl: '/Gallery/G1.jpg',
    title: 'AI Medical Diagnostics Patent #889',
    content: 'Published patents and deep-learning radiograph research at SBIT R&D.',
  },
  {
    id: 2,
    imgUrl: '/Gallery/G2.jpg',
    title: 'Smart India Hackathon Grand Victory',
    content: '1st Rank winners at national hackathon prototype sprint.',
  },
  {
    id: 3,
    imgUrl: '/Gallery/G3.jpg',
    title: 'CleanTech & Renewable Energy R&D',
    content: 'Solar-kinetic hybrid module and rapid SLA/FDM 3D printing suites.',
  },
  {
    id: 4,
    imgUrl: '/Gallery/G4.jpg',
    title: 'Annual Student Innovation Exhibition',
    content: 'Faculty and student patent catalog journal and prototype demos.',
  },
  {
    id: 5,
    imgUrl: '/Gallery/G5.jpg',
    title: 'Autonomous Systems & AI Supercluster',
    content: 'NVIDIA GPU compute cluster for training computer vision models.',
  },
  {
    id: 6,
    imgUrl: '/Gallery/G6.jpeg',
    title: 'Hardware & IoT Prototyping',
    content: 'Developing next-generation smart electronics and embedded systems.',
  },
  {
    id: 7,
    imgUrl: '/Gallery/G7.jpeg',
    title: 'Collaborative Research Lab',
    content: 'Students and mentors working together on deep-tech research projects.',
  },
];

export default function GallerySection() {
  return (
    <section className="gallery-section" id="gallery">
      <div className="container">

        {/* Section header */}
        <div className="section-header centered">
          <div className="section-tag">
            <i className="fa-solid fa-images"></i>
            SPARK Gallery Vault
          </div>
          <h2 className="section-title metallic-text">Innovation Showcase</h2>
          <p className="section-subtitle">
            Highlighting published patents, national hackathon victories, and high-performance R&D facilities at SBIT.
          </p>
        </div>

        {/* Carousel */}
        <div className="w-full">
          <Card
            data={GALLERY_CARDS}
            showCarousel={true}
            cardsPerView={3}
            autoPlay={true}
            autoPlayInterval={2500}
          />
        </div>

      </div>
    </section>
  );
}
