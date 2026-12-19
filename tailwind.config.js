/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#14241c',
        pine: '#12382c',
        leaf: '#1c7c4a',
        mint: '#e7f6ee',
        gold: '#b6893a',
        sand: '#f3efe6',
        paper: '#f7f5f0',
        line: '#e4ddd0',
      },
      boxShadow: {
        card: '0 1px 2px rgba(20,36,28,.06), 0 10px 28px rgba(20,36,28,.06)',
      },
    },
  },
  plugins: [],
};
