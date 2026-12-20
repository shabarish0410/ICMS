import React from 'react';

export default function UnderConstruction({ onBack }) {
  return (
    <div className="construction-container">
      <div className="construction-card">
        {/* Brand Header */}
        <div className="construction-brand">
          <img src="/Logo.jpeg" alt="SPARK Logo" className="construction-logo" />
          <div className="construction-brand-text">
            <span className="construction-brand-name">SPARK</span>
            <span className="construction-brand-sub">Innovation Centre · SBIT</span>
          </div>
        </div>

        {/* Content */}
        <div className="construction-content">
          <div className="construction-badge">
            <span className="construction-badge-dot"></span>
            System Upgrades In Progress
          </div>
          
          <h1 className="construction-title">Portal Under Construction</h1>
          
          <p className="construction-desc">
            We are engineering the next-generation digital ecosystem for student research, patent filing, and startup incubation. The SPARK portal will launch soon.
          </p>

          <div className="construction-progress-bar">
            <div className="construction-progress-fill"></div>
          </div>
          
          <div className="construction-meta-row">
            <div className="construction-meta-item">
              <span className="meta-label">Target Launch</span>
              <span className="meta-value">Q3 2026</span>
            </div>
            <div className="construction-meta-item">
              <span className="meta-label">System Status</span>
              <span className="meta-value">Incubating</span>
            </div>
          </div>

          <button onClick={onBack} className="btn-primary construction-back-btn">
            <i className="fa-solid fa-arrow-left"></i>
            <span>Return to Portal</span>
          </button>
        </div>
      </div>
    </div>
  );
}
