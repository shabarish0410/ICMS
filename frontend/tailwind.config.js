/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#064b91', 50:'#f0f6ff',100:'#dfedff',200:'#bfdcff',300:'#92c5ff',
          400:'#54acff',500:'#0864b3',600:'#064b91',700:'#053e7c',800:'#062e62',900:'#06254a',950:'#031a38',
        },
        primaryHover: "#053e7c",
        'primary-hover': "#053e7c",
        secondary: "#0864b3",
        accent: "#0786ce",
        sidebar: "#0b1930",
        background: "#f5f7fa",
        surface: "#FFFFFF",
        border: "#E2E8F0",
        text: "#132844",
        muted: "#64748B",
        success: "#22C55E",
        warning: "#F59E0B",
        error: "#EF4444",
        brand: {
          indigo: '#6366F1',
          cyan: '#0786ce',
          emerald: '#22C55E',
          amber: '#F59E0B',
          red: '#EF4444',
          blue: '#0864b3',
          purple: '#8B5CF6',
          pink: '#EC4899',
        },
        dark: {
          50: '#f5f7fa',
          100: '#F1F5F9',
          200: '#E2E8F0',
          300: '#CBD5E1',
          400: '#94A3B8',
          500: '#64748B',
          600: '#475569',
          700: '#2d4666',
          750: '#233956',
          800: '#132844',
          850: '#10223b',
          900: '#0b1930',
          950: '#020617',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        heading: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-space-grotesk)', 'monospace'],
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-out forwards',
        'slide-up': 'slideUp 0.5s ease-out forwards',
        'slide-in-right': 'slideInRight 0.3s ease-out forwards',
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'float': 'float 6s ease-in-out infinite',
        'glow': 'glow 2s ease-in-out infinite alternate',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideInRight: {
          '0%': { opacity: '0', transform: 'translateX(20px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        glow: {
          '0%': { boxShadow: '0 0 5px rgba(37, 99, 235, 0.2)' },
          '100%': { boxShadow: '0 0 20px rgba(37, 99, 235, 0.6)' },
        },
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-glass': 'linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0))',
        'gradient-primary': 'linear-gradient(135deg, #064b91, #4F46E5)',
        'gradient-success': 'linear-gradient(135deg, #10B981, #059669)',
        'gradient-danger': 'linear-gradient(135deg, #EF4444, #B91C1C)',
        'gradient-warning': 'linear-gradient(135deg, #F97316, #EA580C)',
      },
    },
  },
  plugins: [
    function ({ addUtilities }) {
      addUtilities({
        '.scrollbar-hide': {
          '-ms-overflow-style': 'none',
          'scrollbar-width': 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        },
      });
    },
  ],
};
