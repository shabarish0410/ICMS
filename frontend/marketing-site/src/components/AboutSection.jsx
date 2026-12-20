import React from 'react';

export default function AboutSection() {
  const pillars = [
    {
      number: '01',
      title: 'Prototype Development',
      desc: '100% institutionally funded raw materials & fabrication support for building working prototypes for student and faculty inventors.',
      accent: 'cyan'
    },
    {
      number: '02',
      title: 'Innovation Room',
      desc: 'A dedicated 450 sq.ft collaborative space equipped for rapid prototyping, IoT hardware testing, and experimental development.',
      accent: 'orange'
    },
    {
      number: '03',
      title: 'Project & Skill Acceleration',
      desc: 'Structured programs hosting 40+ workshops/events and mentoring teams to successfully complete 100+ innovative tech projects.',
      accent: 'blue'
    }
  ];

  const metrics = [
    { value: '50+',         label: 'Prototypes Built' },
    { value: '100+',        label: 'Projects Completed' },
    { value: '40+',         label: 'Workshops/Events' },
    { value: '450 sq.ft',   label: 'Innovation Room' }
  ];

  const milestones = [
    { year: '2021',    title: 'Facility Inception',     desc: 'Opened a dedicated 450 sq.ft Innovation Room at SBIT campus.' },
    { year: '2023',    title: '50+ Prototypes Milestone', desc: 'Crossed 50+ working prototypes built across engineering streams.' },
    { year: '2025',    title: '100+ Projects Completed', desc: 'Empowered student teams to complete 100+ technical projects and 40+ events.' },
    { year: 'PRESENT', title: 'Global Tech Ecosystem',  desc: 'Active international research alliances, AI labs & VC connects.' }
  ];

  return (
    <section className="about-section" id="about">
      <div className="container">

        {/* Section header */}
        <div className="section-header">
          <div className="section-tag">
            <span className="dot-pulse" />
            About SPARK
          </div>
          <h2 className="section-title metallic-text">
            Pioneering the next era of<br />
            <span className="gradient-spark-text">Deep-Tech & Research</span>
          </h2>
          <p className="section-subtitle">
            Established at Swarna Bharati Institute of Science and Technology (SBIT), SPARK is a premier innovation ecosystem bridging academic research with industry-defining technological breakthroughs.
          </p>
        </div>

        {/* Metric row */}
        <div className="minimal-metrics-grid">
          {metrics.map((m, idx) => (
            <div className="metric-box" key={idx}>
              <h3 className="metric-val">{m.value}</h3>
              <p className="metric-lbl">{m.label}</p>
            </div>
          ))}
        </div>

        {/* Pillars */}
        <div className="minimal-pillars-grid">
          {pillars.map((p, idx) => (
            <div className={`minimal-pillar-card accent-${p.accent}`} key={idx}>
              <div className="pillar-top">
                <span className="pillar-num">{p.number}</span>
              </div>
              <h3 className="pillar-heading">{p.title}</h3>
              <p className="pillar-body">{p.desc}</p>
            </div>
          ))}
        </div>

        {/* Timeline */}
        <div className="minimal-timeline-wrapper">
          <div className="timeline-header-meta">
            <p className="timeline-heading">Growth Progression</p>
            <h3 className="timeline-subheading">SBIT SPARK Milestone Track</h3>
          </div>

          <div className="minimal-timeline-grid">
            {milestones.map((m, idx) => (
              <div className={`timeline-node ${m.year === 'PRESENT' ? 'is-present' : ''}`} key={idx}>
                <div className="node-year-badge">{m.year}</div>
                <div className="node-line"></div>
                <h4 className="node-title">{m.title}</h4>
                <p className="node-desc">{m.desc}</p>
              </div>
            ))}
          </div>
        </div>

      </div>
    </section>
  );
}
