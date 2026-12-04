// Brand + skins: the ONLY place the product name, skin colors and icons are defined.
// Components read CSS variables (--bg, --accent, ...) and BRAND.series; never hardcode a color.
// To add a skin: add an entry here + icons/<id>.svg, then run dev\brand\export-icons.ps1.
// Token meanings: bg = window, panel = side panel/cards, btn = keys/controls, fg = text,
// muted = secondary text, accent = primary action/highlight, onAccent = text on accent,
// series = graph trace colors (in order).
window.BRAND = {
  product: 'Tenuvah Axiom',
  defaultSkin: 'aurora',
  skins: {
    aurora: {
      name: 'Aurora',
      dark: { bg: '#0B1220', panel: '#111A2E', btn: '#17223A', fg: '#E2E8F0', muted: '#94A3B8', accent: '#22D3EE', onAccent: '#042F38',
        series: ['#22D3EE', '#A78BFA', '#F0ABFC', '#FDE047'] },
      light: { bg: '#F5F8FC', panel: '#FFFFFF', btn: '#E2E9F3', fg: '#0B1220', muted: '#526079', accent: '#0E7490', onAccent: '#FFFFFF',
        series: ['#0E7490', '#7C3AED', '#C026D3', '#A16207'] },
    },
    fluent: {
      name: 'Fluent teal',
      dark: { bg: '#1B1D1F', panel: '#232628', btn: '#2C2F31', fg: '#EDEDED', muted: '#9AA0A3', accent: '#2DD4BF', onAccent: '#042F2B',
        series: ['#2DD4BF', '#F59E0B', '#A78BFA', '#FB7185'] },
      light: { bg: '#F7F8F8', panel: '#FFFFFF', btn: '#E7EAEA', fg: '#1B1D1F', muted: '#5F6668', accent: '#0F766E', onAccent: '#FFFFFF',
        series: ['#0F766E', '#B45309', '#7C3AED', '#E11D48'] },
    },
    scope: {
      name: 'Scope amber',
      dark: { bg: '#121212', panel: '#1A1A1A', btn: '#242424', fg: '#EDEDED', muted: '#9A9A9A', accent: '#FFB020', onAccent: '#1A1200',
        series: ['#FFB020', '#22D3EE', '#A3E635', '#E879F9'] },
      light: { bg: '#FAF8F4', panel: '#FFFFFF', btn: '#ECE7DD', fg: '#1A1A1A', muted: '#66615A', accent: '#B45309', onAccent: '#FFFFFF',
        series: ['#B45309', '#0E7490', '#4D7C0F', '#A21CAF'] },
    },
    indigo: {
      name: 'Indigo ink',
      dark: { bg: '#17172A', panel: '#1E1E35', btn: '#25253D', fg: '#E6E6F0', muted: '#9C9CB8', accent: '#A5ABFF', onAccent: '#17172A',
        series: ['#A5ABFF', '#FF7A59', '#2DD4BF', '#FACC15'] },
      light: { bg: '#F8F8FC', panel: '#FFFFFF', btn: '#E6E6F2', fg: '#17172A', muted: '#5E5E78', accent: '#4F46E5', onAccent: '#FFFFFF',
        series: ['#4F46E5', '#E0552F', '#0D9488', '#A16207'] },
    },
    keystone: {
      name: 'Classic orange',
      dark: { bg: '#2B2A28', panel: '#333230', btn: '#3D3B38', fg: '#EDE9E0', muted: '#A6A196', accent: '#FB8A45', onAccent: '#2B1405',
        series: ['#FB8A45', '#60A5FA', '#34D399', '#C084FC'] },
      light: { bg: '#F5F1E8', panel: '#FFFDF8', btn: '#E6E0D3', fg: '#2B2A28', muted: '#6B665C', accent: '#C2410C', onAccent: '#FFFFFF',
        series: ['#C2410C', '#2563EB', '#059669', '#9333EA'] },
    },
    pcb: {
      name: 'PCB green',
      dark: { bg: '#10231A', panel: '#152D21', btn: '#1C3A2B', fg: '#E4EDE6', muted: '#93A89A', accent: '#E8B06A', onAccent: '#2A1A05',
        series: ['#E8B06A', '#4ADE80', '#60A5FA', '#F472B6'] },
      light: { bg: '#F4F6F1', panel: '#FFFFFF', btn: '#E1E8DE', fg: '#10231A', muted: '#56665B', accent: '#1F7A4D', onAccent: '#FFFFFF',
        series: ['#B45309', '#15803D', '#2563EB', '#DB2777'] },
    },
  },
};
