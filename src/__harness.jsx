import { createRoot } from 'react-dom/client'
import './astryx/legacyCompat.css'
import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import '@astryxdesign/theme-neutral/theme.css'
import './appView.css'
import Page from './pages/Boost'
createRoot(document.getElementById('root')).render(<Page/>)
