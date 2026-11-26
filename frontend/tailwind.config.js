/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Microsoft Entra / Azure inspired palette
        portal: {
          header: '#001a33', // Deep navy
          headerBorder: '#002b55',
          sidebar: '#0f172a',
          sidebarHover: '#1e293b',
          azure: '#0078d4', // Microsoft Azure primary blue
          azureHover: '#106ebe',
          azureLight: '#deecf9',
          success: '#107c41',
          warning: '#d83b01',
          danger: '#a80000',
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
      },
      fontFamily: {
        sans: ['Segoe UI', '-apple-system', 'BlinkMacSystemFont', 'Roboto', 'Helvetica Neue', 'sans-serif'],
        mono: ['Consolas', 'Courier New', 'monospace'],
      },
      boxShadow: {
        subtle: '0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px 0 rgba(0, 0, 0, 0.03)',
        card: '0 2px 4px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)',
        elevation: '0 4px 12px rgba(0,0,0,0.12)',
      }
    },
  },
  plugins: [],
}
