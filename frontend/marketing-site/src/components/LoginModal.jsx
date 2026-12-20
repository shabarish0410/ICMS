import React, { useState } from 'react';

export default function LoginModal({ isOpen, onClose }) {
  const [activeTab, setActiveTab]     = useState('student');
  const [username, setUsername]       = useState('');
  const [password, setPassword]       = useState('');
  const [department, setDepartment]   = useState('cse');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess]     = useState(false);

  if (!isOpen) return null;

  const tabs = [
    { id: 'student',  label: 'Student',  icon: 'fa-user-graduate' },
    { id: 'faculty',  label: 'Faculty',  icon: 'fa-chalkboard-user' },
    { id: 'founder',  label: 'Startup',  icon: 'fa-lightbulb' },
    { id: 'admin',    label: 'Admin',    icon: 'fa-user-gear' },
  ];

  const placeholders = {
    student: 'e.g. 21SBIT0501 or student@sbit.in',
    faculty: 'e.g. FAC9904 or professor@sbit.ac.in',
    founder: 'e.g. SPARK-ST04 or founder@startup.sbit.in',
    admin:   'e.g. ADMIN-SPARK-01',
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setTimeout(() => {
      setIsSubmitting(false);
      setIsSuccess(true);
      setTimeout(() => {
        setIsSuccess(false);
        onClose();
        alert('Welcome to SPARK SBIT Portal! Session successfully authenticated.');
      }, 1200);
    }, 1500);
  };

  return (
    <div className={`modal-overlay ${isOpen ? 'active' : ''}`} onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>

        {/* Close */}
        <button className="modal-close-btn" onClick={onClose} aria-label="Close">
          <i className="fa-solid fa-xmark"></i>
        </button>

        {/* Header */}
        <div className="modal-header">
          <img src="/Logo.jpeg" alt="SPARK Logo" className="modal-logo" />
          <h3 className="modal-title">SPARK Portal Login</h3>
          <p className="modal-subtitle">Swarna Bharati Institute of Science and Technology</p>
        </div>

        {/* Role tabs */}
        <div className="modal-tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`tab-btn ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Form */}
        <form className="login-form" onSubmit={handleSubmit}>
          <div className="input-group">
            <label htmlFor="username">Roll Number / Email</label>
            <input
              type="text"
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={placeholders[activeTab]}
              required
              autoComplete="username"
            />
          </div>

          <div className="input-group">
            <label htmlFor="password">Password</label>
            <input
              type="password"
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••"
              required
              autoComplete="current-password"
            />
          </div>

          <div className="input-group">
            <label htmlFor="department">Department / Wing</label>
            <select
              id="department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              <option value="cse">Computer Science & Engineering (CSE)</option>
              <option value="ece">Electronics & Communication (ECE)</option>
              <option value="eee">Electrical & Electronics (EEE)</option>
              <option value="mech">Mechanical Engineering</option>
              <option value="ai">AI & Data Science (AI&DS)</option>
              <option value="r-d">SPARK Incubation Cell</option>
            </select>
          </div>

          <div className="form-options">
            <label className="checkbox-container">
              <input type="checkbox" defaultChecked />
              <span style={{ marginLeft: '0.25rem' }}>Remember me</span>
            </label>
            <a href="#forgot" onClick={(e) => e.preventDefault()} className="forgot-link">
              Forgot password?
            </a>
          </div>

          <button
            type="submit"
            className="submit-login-btn"
            disabled={isSubmitting}
            style={isSuccess ? { background: '#10b981' } : {}}
          >
            {isSubmitting ? (
              <><i className="fa-solid fa-spinner fa-spin"></i> Authenticating…</>
            ) : isSuccess ? (
              <><i className="fa-solid fa-circle-check"></i> Access Granted</>
            ) : (
              <><span>Authenticate & Access Portal</span><i className="fa-solid fa-arrow-right-to-bracket"></i></>
            )}
          </button>
        </form>

        {/* Footer link */}
        <div className="modal-footer">
          <p>
            New Student Innovator?{' '}
            <a href="#apply" onClick={(e) => e.preventDefault()}>
              Apply for Incubation Membership
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
