import React from 'react';
import TextType from './TextType';

export default function Hero() {
  return (
    <section className="hero-split-section" id="hero">
      {/* Ambient glows */}
      <div className="hero-ambient-blue" aria-hidden="true" />
      <div className="hero-ambient-orange" aria-hidden="true" />

      {/* Left — text content */}
      <div className="hero-half-left">
        <div className="hero-left-content">

          {/* Eyebrow label */}
          <div className="hero-eyebrow">
            <span className="hero-eyebrow-dot" />
            SBIT Innovation Centre
          </div>

          {/* Main heading */}
          <h1 className="hero-title">
            <TextType
              key="hero-igniting"
              as="span"
              className="metallic-text"
              text="Igniting the future of"
              typingSpeed={45}
              pauseDuration={3000}
              showCursor={false}
              loop={false}
            />
            <br />
            <TextType
              key="hero-tech"
              as="span"
              className="blue-spark-text"
              text="Technology & "
              typingSpeed={45}
              initialDelay={1050}
              pauseDuration={3000}
              showCursor={false}
              loop={false}
            />
            <TextType
              key="hero-innovation"
              as="span"
              className="gradient-spark-text"
              text="Innovation"
              typingSpeed={45}
              initialDelay={1635}
              pauseDuration={3000}
              showCursor={false}
              loop={false}
            />
          </h1>

          <p className="hero-description">
            Welcome to <strong>SPARK Innovation Centre at SBIT</strong> — the epicenter for breakthrough student research, deep-tech incubation, patent generation, and next-generation entrepreneurial excellence.
          </p>

          <div className="hero-buttons">
            <a href="#about" className="btn-primary">
              <span>Explore SPARK</span>
              <i className="fa-solid fa-arrow-right"></i>
            </a>
            <a href="#gallery" className="btn-secondary">
              <i className="fa-solid fa-images"></i>
              <span>View Gallery</span>
            </a>
          </div>
        </div>
      </div>

      {/* Right — hero image */}
      <div className="hero-half-right">
        <div className="hero-image-wrapper">
          <img
            src="/background.png"
            alt="SPARK Innovation"
            className="hero-bg-img"
          />
        </div>
      </div>
    </section>
  );
}
