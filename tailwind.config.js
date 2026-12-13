/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['Lora', 'Georgia', 'Cambria', '"Times New Roman"', 'Times', 'serif'],
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      gridTemplateRows: {
        7: 'repeat(7, minmax(0, 1fr))',
      },
      colors: {
        border: 'rgb(var(--border) / <alpha-value>)',
        input: 'rgb(var(--input) / <alpha-value>)',
        ring: 'rgb(var(--ring) / <alpha-value>)',
        background: 'rgb(var(--background) / <alpha-value>)',
        foreground: 'rgb(var(--foreground) / <alpha-value>)',
        primary: {
          DEFAULT: 'rgb(var(--primary) / <alpha-value>)',
          foreground: 'rgb(var(--primary-foreground) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'rgb(var(--secondary) / <alpha-value>)',
          foreground: 'rgb(var(--secondary-foreground) / <alpha-value>)',
        },
        destructive: {
          DEFAULT: 'rgb(var(--destructive) / <alpha-value>)',
          foreground: 'rgb(var(--destructive-foreground) / <alpha-value>)',
        },
        muted: {
          DEFAULT: 'rgb(var(--muted) / <alpha-value>)',
          foreground: 'rgb(var(--muted-foreground) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          foreground: 'rgb(var(--accent-foreground) / <alpha-value>)',
          50: 'rgb(var(--color-accent-50) / <alpha-value>)',
          100: 'rgb(var(--color-accent-100) / <alpha-value>)',
          200: 'rgb(var(--color-accent-200) / <alpha-value>)',
          300: 'rgb(var(--color-accent-300) / <alpha-value>)',
          400: 'rgb(var(--color-accent-400) / <alpha-value>)',
          500: 'rgb(var(--color-accent-500) / <alpha-value>)',
          600: 'rgb(var(--color-accent-600) / <alpha-value>)',
          700: 'rgb(var(--color-accent-700) / <alpha-value>)',
          800: 'rgb(var(--color-accent-800) / <alpha-value>)',
          900: 'rgb(var(--color-accent-900) / <alpha-value>)',
        },
        popover: {
          DEFAULT: 'rgb(var(--popover) / <alpha-value>)',
          foreground: 'rgb(var(--popover-foreground) / <alpha-value>)',
        },
        card: {
          DEFAULT: 'rgb(var(--card) / <alpha-value>)',
          foreground: 'rgb(var(--card-foreground) / <alpha-value>)',
        },
        surface: {
          50: 'rgb(var(--color-surface-50) / <alpha-value>)',
          100: 'rgb(var(--color-surface-100) / <alpha-value>)',
          200: 'rgb(var(--color-surface-200) / <alpha-value>)',
          300: 'rgb(var(--color-surface-300) / <alpha-value>)',
          400: 'rgb(var(--color-surface-400) / <alpha-value>)',
          500: 'rgb(var(--color-surface-500) / <alpha-value>)',
          600: 'rgb(var(--color-surface-600) / <alpha-value>)',
          700: 'rgb(var(--color-surface-700) / <alpha-value>)',
          800: 'rgb(var(--color-surface-800) / <alpha-value>)',
          900: 'rgb(var(--color-surface-900) / <alpha-value>)',
          950: 'rgb(var(--color-surface-950) / <alpha-value>)',
        },
        recall: {
          again: 'rgb(var(--recall-again) / <alpha-value>)',
          hard: 'rgb(var(--recall-hard) / <alpha-value>)',
          good: 'rgb(var(--recall-good) / <alpha-value>)',
          easy: 'rgb(var(--recall-easy) / <alpha-value>)',
        },
        status: {
          warning: 'rgb(var(--status-warning) / <alpha-value>)',
        },
        badge: {
          stone: {
            bg: 'rgb(var(--badge-stone-bg) / <alpha-value>)',
            fg: 'rgb(var(--badge-stone-fg) / <alpha-value>)',
            border: 'rgb(var(--badge-stone-border) / <alpha-value>)',
          },
          sand: {
            bg: 'rgb(var(--badge-sand-bg) / <alpha-value>)',
            fg: 'rgb(var(--badge-sand-fg) / <alpha-value>)',
            border: 'rgb(var(--badge-sand-border) / <alpha-value>)',
          },
          slate: {
            bg: 'rgb(var(--badge-slate-bg) / <alpha-value>)',
            fg: 'rgb(var(--badge-slate-fg) / <alpha-value>)',
            border: 'rgb(var(--badge-slate-border) / <alpha-value>)',
          },
          mist: {
            bg: 'rgb(var(--badge-mist-bg) / <alpha-value>)',
            fg: 'rgb(var(--badge-mist-fg) / <alpha-value>)',
            border: 'rgb(var(--badge-mist-border) / <alpha-value>)',
          },
          sage: {
            bg: 'rgb(var(--badge-sage-bg) / <alpha-value>)',
            fg: 'rgb(var(--badge-sage-fg) / <alpha-value>)',
            border: 'rgb(var(--badge-sage-border) / <alpha-value>)',
          },
          pine: {
            bg: 'rgb(var(--badge-pine-bg) / <alpha-value>)',
            fg: 'rgb(var(--badge-pine-fg) / <alpha-value>)',
            border: 'rgb(var(--badge-pine-border) / <alpha-value>)',
          },
        },
      },
    },
  },
  plugins: [],
};
